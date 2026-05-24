//! `ppi-server` — thin axum HTTP service over the committed JSON snapshots.
//!
//! Design constraints (this iteration):
//! - **No database.** All state loads from `src/data/*.json` at boot. New
//!   snapshots are picked up on restart, not at runtime.
//! - **Read-mostly.** GETs serve raw snapshots + computed neighborhoods.
//!   The single POST (`/api/score`) is pure-CPU topology scoring; no writes.
//! - **CORS-open for local dev.** Tightens up the moment we add auth.
//!
//! Endpoints:
//! - `GET  /api/health`                                      → liveness probe
//! - `GET  /api/snapshots`                                   → all (domain, version) pairs
//! - `GET  /api/snapshots/:domain/:version/proteins`         → ProteinDataset JSON
//! - `GET  /api/snapshots/:domain/:version/idmap`            → IdMap JSON
//! - `GET  /api/snapshots/:domain/:version/recipes`          → recipes filtered to domain
//! - `GET  /api/snapshots/:domain/:version/predictions`      → predictions JSON (if emitted)
//! - `GET  /api/snapshots/:domain/:version/proof`            → proof bundle
//! - `GET  /api/snapshots/:domain/:version/edges.csv`        → all edges as CSV
//! - `GET  /api/neighborhood/:domain/:version/:symbol?hops=2`→ k-hop subgraph as Subnetwork
//! - `POST /api/resolve`     `{ id, kind?, domain }`         → resolved identifier
//! - `POST /api/score`       `{ target, candidates[], metric, domain }` → ranked candidates
//!
//! ## Expansion pathway (NOT in this iteration)
//!
//! 1. **Database backing.** Lift the in-memory `AppState` to a Postgres /
//!    Supabase store keyed by (domain, version). Lets us serve more
//!    snapshots than fit in RAM and lets new snapshots show up without
//!    process restart. Add migrations under `crates/ppi-server/migrations/`.
//!
//! 2. **Live ML inference.** Add `POST /api/score-live { model, target, candidate }`
//!    that calls out to a Python sidecar serving the RLM / GFlowNet checkpoints
//!    (over a Unix socket or gRPC). Cache hits in a persistent KV.
//!
//! 3. **Auth + rate-limiting.** Bearer-token middleware (read `PPI_API_KEYS`
//!    env), per-key quota via tower-governor. Different read/write/score
//!    scopes (free reads, throttled scoring, paid live inference).
//!
//! 4. **Custom snapshots.** Authenticated users POST their own seed JSON;
//!    server runs the aggregator (currently in `ppi-cli`) and persists the
//!    result. Surface their proof bundle under `/api/snapshots/:user/...`.
//!
//! 5. **WebSocket streaming.** Subscribe to long-running queries (whole-
//!    proteome scoring, multi-recipe sweeps) instead of polling.
//!
//! 6. **Federated novelty ledger.** Persist Europe PMC hit counts in the
//!    DB so a fleet of ppi-server replicas shares the cache. Eject stale
//!    entries on a TTL.
//!
//! See `docs/server/expansion.md` once written for the full roadmap.

use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use anyhow::{Context, Result};
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use clap::Parser;
use indexmap::IndexMap;
use ppi_ids::{resolve_identifier, ResolveOptions};
use ppi_schema::{
    DatasetManifest, Domain, IdKind, IdMap, ProteinDataset, ProteinEdge, ProteinRecord,
    ProteinScores,
};
use ppi_topology::{score_candidates, Adjacency, TopologyKind};
use serde::{Deserialize, Serialize};
use tower_http::cors::CorsLayer;
use tower_http::trace::TraceLayer;
use tracing::info;
use tracing_subscriber::EnvFilter;

#[derive(Parser, Debug)]
#[command(name = "ppi-server", version)]
struct Cli {
    /// Repo-relative path to src/data (where snapshots live).
    #[arg(long, default_value = "src/data")]
    data: PathBuf,

    /// HTTP bind address.
    #[arg(long, default_value = "127.0.0.1:3000")]
    bind: SocketAddr,
}

#[derive(Clone)]
struct AppState {
    snapshots: Arc<IndexMap<(Domain, String), Snapshot>>,
    manifest: Arc<DatasetManifest>,
}

struct Snapshot {
    dataset: ProteinDataset,
    idmap: IdMap,
    proof_raw: Option<serde_json::Value>,
    predictions_raw: Option<serde_json::Value>,
    adj: Adjacency,
}

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info,tower_http=debug")),
        )
        .init();

    let cli = Cli::parse();
    let state = load_state(&cli.data).await?;
    info!(snapshots = state.snapshots.len(), "loaded snapshots");

    let app = Router::new()
        .route("/api/health", get(health))
        .route("/api/snapshots", get(list_snapshots))
        .route("/api/snapshots/{domain}/{version}/proteins", get(get_proteins))
        .route("/api/snapshots/{domain}/{version}/idmap", get(get_idmap))
        .route("/api/snapshots/{domain}/{version}/recipes", get(get_recipes_for_domain))
        .route("/api/snapshots/{domain}/{version}/predictions", get(get_predictions))
        .route("/api/snapshots/{domain}/{version}/proof", get(get_proof))
        .route("/api/snapshots/{domain}/{version}/edges.csv", get(get_edges_csv))
        .route("/api/neighborhood/{domain}/{version}/{symbol}", get(get_neighborhood))
        .route("/api/resolve", post(post_resolve))
        .route("/api/score", post(post_score))
        .with_state(state)
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http());

    info!(addr = %cli.bind, "ppi-server listening");
    let listener = tokio::net::TcpListener::bind(&cli.bind).await?;
    axum::serve(listener, app).await?;
    Ok(())
}

async fn load_state(data_dir: &std::path::Path) -> Result<AppState> {
    let manifest_path = data_dir.join("datasets.manifest.json");
    let manifest_raw = tokio::fs::read_to_string(&manifest_path)
        .await
        .with_context(|| format!("reading manifest at {}", manifest_path.display()))?;
    let manifest: DatasetManifest = serde_json::from_str(&manifest_raw)?;

    let mut snapshots: IndexMap<(Domain, String), Snapshot> = IndexMap::new();
    for pair in &manifest.pairs {
        for (version, path) in [
            (pair.train_version.clone(), &pair.train_path),
            (pair.eval_version.clone(), &pair.eval_path),
        ] {
            let proteins_path = data_dir
                .parent()
                .map(|p| p.parent().unwrap_or(p))
                .map(|root| root.join(path))
                .unwrap_or_else(|| PathBuf::from(path));
            let dataset_raw = tokio::fs::read_to_string(&proteins_path)
                .await
                .with_context(|| format!("reading proteins file {}", proteins_path.display()))?;
            let dataset: ProteinDataset = serde_json::from_str(&dataset_raw)?;

            // IdMap (train-stamped; shared with eval per manifest convention).
            let idmap_path = data_dir
                .parent()
                .map(|p| p.parent().unwrap_or(p))
                .map(|root| root.join(&pair.idmap_path))
                .unwrap_or_else(|| PathBuf::from(&pair.idmap_path));
            let idmap_raw = tokio::fs::read_to_string(&idmap_path)
                .await
                .with_context(|| format!("reading idmap {}", idmap_path.display()))?;
            let idmap: IdMap = serde_json::from_str(&idmap_raw)?;

            // Adjacency for fast scoring + neighborhood queries.
            let symbols: Vec<String> = dataset.proteins.iter().map(|p| p.symbol.clone()).collect();
            let edges_pairs: Vec<(String, String)> = dataset
                .edges
                .iter()
                .map(|e| (e.a.clone(), e.b.clone()))
                .collect();
            let adj = Adjacency::from_edges(symbols, edges_pairs)?;

            // Sibling proof bundle + predictions, if present.
            let proof_path = data_dir.join(format!("proof.{}.v2024-06.json", pair.domain.as_str()));
            let proof_raw: Option<serde_json::Value> = tokio::fs::read_to_string(&proof_path)
                .await
                .ok()
                .and_then(|s| serde_json::from_str(&s).ok());
            let predictions_path = data_dir.join(format!("predictions.{}.v2024-06.json", pair.domain.as_str()));
            let predictions_raw: Option<serde_json::Value> = tokio::fs::read_to_string(&predictions_path)
                .await
                .ok()
                .and_then(|s| serde_json::from_str(&s).ok());

            snapshots.insert(
                (dataset.domain, version),
                Snapshot {
                    dataset,
                    idmap,
                    proof_raw,
                    predictions_raw,
                    adj,
                },
            );
        }
    }

    Ok(AppState {
        snapshots: Arc::new(snapshots),
        manifest: Arc::new(manifest),
    })
}

// ----------------------------------------------------- handlers ------------

async fn health() -> &'static str {
    "ok"
}

#[derive(Serialize)]
struct SnapshotSummary {
    domain: String,
    version: String,
    proteins: usize,
    edges: usize,
    has_predictions: bool,
    has_proof: bool,
}

async fn list_snapshots(State(s): State<AppState>) -> Json<Vec<SnapshotSummary>> {
    let mut out: Vec<SnapshotSummary> = s
        .snapshots
        .iter()
        .map(|((domain, version), snap)| SnapshotSummary {
            domain: domain.as_str().to_string(),
            version: version.clone(),
            proteins: snap.dataset.proteins.len(),
            edges: snap.dataset.edges.len(),
            has_predictions: snap.predictions_raw.is_some(),
            has_proof: snap.proof_raw.is_some(),
        })
        .collect();
    out.sort_by(|a, b| (a.domain.as_str(), a.version.as_str()).cmp(&(b.domain.as_str(), b.version.as_str())));
    Json(out)
}

fn lookup<'a>(state: &'a AppState, domain: &str, version: &str) -> Result<&'a Snapshot, ApiError> {
    let d = parse_domain(domain)?;
    state
        .snapshots
        .get(&(d, version.to_string()))
        .ok_or_else(|| ApiError::not_found(format!("no snapshot {domain}@{version}")))
}

fn parse_domain(s: &str) -> Result<Domain, ApiError> {
    serde_json::from_value::<Domain>(serde_json::Value::String(s.to_string()))
        .map_err(|_| ApiError::bad_request(format!("unknown domain `{s}`")))
}

async fn get_proteins(
    State(state): State<AppState>,
    Path((domain, version)): Path<(String, String)>,
) -> Result<Json<ProteinDataset>, ApiError> {
    let snap = lookup(&state, &domain, &version)?;
    Ok(Json(snap.dataset.clone()))
}

async fn get_idmap(
    State(state): State<AppState>,
    Path((domain, version)): Path<(String, String)>,
) -> Result<Json<IdMap>, ApiError> {
    let snap = lookup(&state, &domain, &version)?;
    Ok(Json(snap.idmap.clone()))
}

async fn get_recipes_for_domain(
    State(state): State<AppState>,
    Path((domain, _version)): Path<(String, String)>,
) -> Result<Json<serde_json::Value>, ApiError> {
    // Recipes aren't per-version yet; read the manifest's recipes file once.
    let _d = parse_domain(&domain)?;
    let recipes_ref = state
        .manifest
        .recipes
        .iter()
        .find(|r| r.domain.as_str() == domain.as_str());
    let Some(refr) = recipes_ref else {
        return Err(ApiError::not_found(format!("no recipes for {domain}")));
    };
    let raw = tokio::fs::read_to_string(&refr.path).await.map_err(|e| {
        ApiError::internal(format!("reading recipes file: {e}"))
    })?;
    let v: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|e| ApiError::internal(format!("parsing recipes: {e}")))?;
    Ok(Json(v))
}

async fn get_predictions(
    State(state): State<AppState>,
    Path((domain, version)): Path<(String, String)>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let snap = lookup(&state, &domain, &version)?;
    snap.predictions_raw
        .clone()
        .map(Json)
        .ok_or_else(|| ApiError::not_found(format!("no predictions for {domain}@{version}")))
}

async fn get_proof(
    State(state): State<AppState>,
    Path((domain, version)): Path<(String, String)>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let snap = lookup(&state, &domain, &version)?;
    snap.proof_raw
        .clone()
        .map(Json)
        .ok_or_else(|| ApiError::not_found(format!("no proof bundle for {domain}@{version}")))
}

async fn get_edges_csv(
    State(state): State<AppState>,
    Path((domain, version)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    let snap = lookup(&state, &domain, &version)?;
    let mut buf = Vec::with_capacity(snap.dataset.edges.len() * 64);
    {
        let mut w = csv::Writer::from_writer(&mut buf);
        w.write_record([
            "a", "b", "sources", "first_seen",
            "score_l3", "score_cn", "score_aa", "score_ra",
            "score_af3", "score_esm", "score_rlm", "score_gflownet", "score_ensemble",
        ])
        .map_err(api_csv_err)?;
        for e in &snap.dataset.edges {
            let sources = e
                .sources
                .iter()
                .map(|s| serde_json::to_string(s).unwrap_or_default().trim_matches('"').to_string())
                .collect::<Vec<_>>()
                .join("|");
            let scores = e.scores.as_ref().cloned().unwrap_or_default();
            w.write_record([
                &e.a,
                &e.b,
                &sources,
                e.first_seen.as_deref().unwrap_or(""),
                &fmt_opt(scores.l3),
                &fmt_opt(scores.cn),
                &fmt_opt(scores.aa),
                &fmt_opt(scores.ra),
                &fmt_opt(scores.af3),
                &fmt_opt(scores.esm),
                &fmt_opt(scores.rlm),
                &fmt_opt(scores.gflownet),
                &fmt_opt(scores.ensemble),
            ])
            .map_err(api_csv_err)?;
        }
        w.flush().map_err(|e| ApiError::internal(e.to_string()))?;
    }
    let body = String::from_utf8(buf).map_err(|e| ApiError::internal(e.to_string()))?;
    Ok(([(axum::http::header::CONTENT_TYPE, "text/csv; charset=utf-8")], body).into_response())
}

fn fmt_opt(v: Option<f64>) -> String {
    v.map(|x| format!("{x:.6}")).unwrap_or_default()
}

fn api_csv_err(e: csv::Error) -> ApiError {
    ApiError::internal(e.to_string())
}

#[derive(Deserialize)]
struct NeighborhoodQuery {
    /// Number of BFS hops from `symbol`. Default 2; max 4.
    #[serde(default = "default_hops")]
    hops: u32,
}

fn default_hops() -> u32 {
    2
}

#[derive(Serialize)]
struct NeighborhoodResponse {
    target: String,
    hops: u32,
    nodes: Vec<NodeOut>,
    edges: Vec<EdgeOut>,
}

#[derive(Serialize)]
struct NodeOut {
    symbol: String,
    uniprot: Option<String>,
    attributes: Vec<String>,
    focal: bool,
}

#[derive(Serialize)]
struct EdgeOut {
    a: String,
    b: String,
    sources: Vec<String>,
    scores: Option<ProteinScores>,
}

async fn get_neighborhood(
    State(state): State<AppState>,
    Path((domain, version, symbol)): Path<(String, String, String)>,
    Query(q): Query<NeighborhoodQuery>,
) -> Result<Json<NeighborhoodResponse>, ApiError> {
    let snap = lookup(&state, &domain, &version)?;
    let hops = q.hops.min(4).max(1);
    let Some(target_idx) = snap.adj.idx(&symbol) else {
        return Err(ApiError::not_found(format!("symbol `{symbol}` not in {domain}@{version}")));
    };

    // BFS to `hops`
    let mut frontier: Vec<u32> = vec![target_idx];
    let mut seen: HashMap<u32, u32> = HashMap::new(); // node_idx → depth
    seen.insert(target_idx, 0);
    for depth in 1..=hops {
        let mut next: Vec<u32> = Vec::new();
        for &node in &frontier {
            for &n in snap.adj.neighbors(node) {
                if !seen.contains_key(&n) {
                    seen.insert(n, depth);
                    next.push(n);
                }
            }
        }
        frontier = next;
    }

    let node_idxs: Vec<u32> = seen.keys().copied().collect();
    let node_set: std::collections::HashSet<u32> = seen.keys().copied().collect();
    let symbol_for = |i: u32| snap.adj.symbol(i).to_string();

    let proteins_by_sym: HashMap<&str, &ProteinRecord> = snap
        .dataset
        .proteins
        .iter()
        .map(|p| (p.symbol.as_str(), p))
        .collect();

    let nodes: Vec<NodeOut> = node_idxs
        .iter()
        .map(|&i| {
            let sym = symbol_for(i);
            let rec = proteins_by_sym.get(sym.as_str()).copied();
            NodeOut {
                focal: i == target_idx,
                uniprot: rec.and_then(|r| r.uniprot.clone()),
                attributes: rec
                    .map(|r| {
                        r.attributes
                            .iter()
                            .map(|a| serde_json::to_string(a).unwrap_or_default().trim_matches('"').to_string())
                            .collect()
                    })
                    .unwrap_or_default(),
                symbol: sym,
            }
        })
        .collect();

    let edges: Vec<EdgeOut> = snap
        .dataset
        .edges
        .iter()
        .filter(|e| {
            snap.adj
                .idx(&e.a)
                .zip(snap.adj.idx(&e.b))
                .map(|(ai, bi)| node_set.contains(&ai) && node_set.contains(&bi))
                .unwrap_or(false)
        })
        .map(|e: &ProteinEdge| EdgeOut {
            a: e.a.clone(),
            b: e.b.clone(),
            sources: e
                .sources
                .iter()
                .map(|s| serde_json::to_string(s).unwrap_or_default().trim_matches('"').to_string())
                .collect(),
            scores: e.scores.clone(),
        })
        .collect();

    Ok(Json(NeighborhoodResponse {
        target: symbol,
        hops,
        nodes,
        edges,
    }))
}

#[derive(Deserialize)]
struct ResolveBody {
    id: String,
    #[serde(default)]
    kind: Option<String>,
    domain: String,
    #[serde(default)]
    version: Option<String>,
}

async fn post_resolve(
    State(state): State<AppState>,
    Json(body): Json<ResolveBody>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let version = body
        .version
        .or_else(|| {
            let d = parse_domain(&body.domain).ok()?;
            state.manifest.current.get(&d).cloned()
        })
        .ok_or_else(|| ApiError::bad_request(format!("no current version for {}", body.domain)))?;
    let snap = lookup(&state, &body.domain, &version)?;
    let hint = body.kind.as_deref().and_then(|k| {
        serde_json::from_value::<IdKind>(serde_json::Value::String(k.to_string())).ok()
    });
    let resolved = resolve_identifier(&body.id, &snap.idmap, ResolveOptions { hint });
    Ok(Json(serde_json::json!({
        "ok": true,
        "version": version,
        "domain": body.domain,
        "resolved": resolved,
    })))
}

#[derive(Deserialize)]
struct ScoreBody {
    target: String,
    candidates: Option<Vec<String>>,
    /// `l3`, `cn`, `aa`, `ra` — topology only in this iteration. ML scorers
    /// come from `/api/snapshots/.../predictions`.
    #[serde(default = "default_metric")]
    metric: String,
    domain: String,
    #[serde(default)]
    version: Option<String>,
    #[serde(default = "default_top_k")]
    top_k: usize,
}

fn default_metric() -> String {
    "l3".into()
}
fn default_top_k() -> usize {
    25
}

async fn post_score(
    State(state): State<AppState>,
    Json(body): Json<ScoreBody>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let version = body
        .version
        .clone()
        .or_else(|| {
            let d = parse_domain(&body.domain).ok()?;
            state.manifest.current.get(&d).cloned()
        })
        .ok_or_else(|| ApiError::bad_request(format!("no current version for {}", body.domain)))?;
    let snap = lookup(&state, &body.domain, &version)?;
    let kind = match body.metric.as_str() {
        "l3" => TopologyKind::L3,
        "cn" => TopologyKind::Cn,
        "aa" => TopologyKind::Aa,
        "ra" => TopologyKind::Ra,
        other => return Err(ApiError::bad_request(format!("metric `{other}` not served — topology only here; use /api/snapshots/.../predictions for ML scorers"))),
    };
    let Some(target_idx) = snap.adj.idx(&body.target) else {
        return Err(ApiError::not_found(format!("target `{}` not in {}@{version}", body.target, body.domain)));
    };

    let candidates: Vec<u32> = match body.candidates.as_ref() {
        Some(syms) => syms
            .iter()
            .filter_map(|s| snap.adj.idx(s))
            .collect(),
        None => (0..snap.adj.n())
            .filter(|&i| i != target_idx && !snap.adj.neighbors(target_idx).contains(&i))
            .collect(),
    };

    let scores = score_candidates(&snap.adj, target_idx, &candidates, kind);
    let mut ranked: Vec<(String, f64)> = candidates
        .iter()
        .zip(scores.iter())
        .map(|(&i, &s)| (snap.adj.symbol(i).to_string(), s))
        .collect();
    ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    ranked.truncate(body.top_k);

    Ok(Json(serde_json::json!({
        "ok": true,
        "version": version,
        "domain": body.domain,
        "target": body.target,
        "metric": body.metric,
        "candidates": ranked.into_iter().map(|(c, s)| serde_json::json!({"candidate": c, "score": s})).collect::<Vec<_>>(),
    })))
}

// ----------------------------------------------------- errors -------------

#[derive(Debug)]
struct ApiError {
    code: StatusCode,
    message: String,
}

impl ApiError {
    fn not_found(message: impl Into<String>) -> Self {
        Self { code: StatusCode::NOT_FOUND, message: message.into() }
    }
    fn bad_request(message: impl Into<String>) -> Self {
        Self { code: StatusCode::BAD_REQUEST, message: message.into() }
    }
    fn internal(message: impl Into<String>) -> Self {
        Self { code: StatusCode::INTERNAL_SERVER_ERROR, message: message.into() }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.code, Json(serde_json::json!({"ok": false, "error": self.message}))).into_response()
    }
}

impl From<ppi_topology::BuildError> for ApiError {
    fn from(e: ppi_topology::BuildError) -> Self {
        ApiError::internal(e.to_string())
    }
}
