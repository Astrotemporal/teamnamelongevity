use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;

use anyhow::{Context, Result};
use chrono::Utc;
use clap::{Parser, Subcommand};
use ppi_invariants::{
    check_all, sha256_file, verify, Generator, InputKind, ProofBundle, ProofBundleBuilder,
    ProofInput, ProofInvariantIssue, ProofOutput, VerifyOutcome,
};
use ppi_schema::{DatasetManifest, Domain, ManifestPair};
use ppi_sources::{
    enrich_with_huri, parse_hgnc, parse_huri, synthesize_from_seed, EnrichmentReport, HgncIndex,
    SynthOptions, Synthesis, HGNC_URL, HURI_URL,
};
use tracing_subscriber::EnvFilter;

#[derive(Parser, Debug)]
#[command(name = "ppi", version, about = "PPI snapshot aggregator")]
struct Cli {
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand, Debug)]
enum Cmd {
    /// Aggregate the configured sources into a versioned ProteinDataset
    /// + IdMap snapshot, plus a proof bundle that records every input/output.
    Aggregate {
        /// One of: longevity, cancer, rare-disease.
        #[arg(long, default_value = "longevity")]
        domain: String,
        /// Override seed JSON path. Defaults to `data/seed/<domain>-seed.json`.
        #[arg(long)]
        seed: Option<PathBuf>,
        #[arg(long, default_value = "src/data")]
        out: PathBuf,
        /// Path to the manifest to update after a successful publish.
        #[arg(long, default_value = "src/data/datasets.manifest.json")]
        manifest: PathBuf,
        /// Path to the extraction script that produced the seed (recorded
        /// in the proof bundle for full audit).
        #[arg(long, default_value = "scripts/extract-longevity-seed.mjs")]
        extraction_script: PathBuf,
        /// Override `generatedAt` for byte-identical reproduction. Defaults
        /// to current UTC. Reproduce scripts pass the value recorded in the
        /// existing proof bundle.
        #[arg(long)]
        generated_at: Option<String>,
        /// Merge HuRI HI-union edges into the snapshot, via HGNC for
        /// Ensembl→symbol resolution. Requires both caches to be present
        /// (run `scripts/fetch-upstream.sh` if missing).
        #[arg(long)]
        with_huri: bool,
        #[arg(long, default_value = "data/cache/huri/HI-union/HI-union.tsv")]
        huri_cache: PathBuf,
        #[arg(long, default_value = "data/cache/hgnc/2026-05/hgnc_complete_set.txt")]
        hgnc_cache: PathBuf,
        /// Splice trained-model scores (data/models/{rlm,gflownet,ensemble}/scores.<model>.<version>.json)
        /// into each edge's `scores` map. Skips silently if a given model
        /// file is absent — partial signal is still useful.
        #[arg(long)]
        with_models: bool,
        #[arg(long, default_value = "data/models")]
        models_dir: PathBuf,
    },
    /// Verify a published snapshot against its proof bundle. No network;
    /// pure re-hash of every input + output.
    Verify {
        /// Path to the proof bundle JSON. If omitted, derives from --version.
        #[arg(long)]
        proof: Option<PathBuf>,
        /// Convenience: looks up `src/data/proof.<domain>.<version-stripped>.json`.
        #[arg(long)]
        version: Option<String>,
        #[arg(long, default_value = "src/data")]
        snapshots_dir: PathBuf,
    },
}

fn init_tracing() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .with_target(false)
        .init();
}

#[tokio::main]
async fn main() -> Result<()> {
    init_tracing();
    let cli = Cli::parse();
    match cli.cmd {
        Cmd::Aggregate {
            domain,
            seed,
            out,
            manifest,
            extraction_script,
            generated_at,
            with_huri,
            huri_cache,
            hgnc_cache,
            with_models,
            models_dir,
        } => {
            let seed_path = seed.unwrap_or_else(|| PathBuf::from(format!("data/seed/{domain}-seed.json")));
            aggregate(
                &domain,
                &seed_path,
                &out,
                &manifest,
                &extraction_script,
                generated_at.as_deref(),
                if with_huri {
                    Some(UpstreamSources {
                        huri_cache: &huri_cache,
                        hgnc_cache: &hgnc_cache,
                    })
                } else {
                    None
                },
                if with_models {
                    Some(&models_dir)
                } else {
                    None
                },
            )
        }
        Cmd::Verify {
            proof,
            version,
            snapshots_dir,
        } => verify_cmd(proof, version, &snapshots_dir),
    }
}

struct UpstreamSources<'a> {
    huri_cache: &'a Path,
    hgnc_cache: &'a Path,
}

/// Per-domain default training/eval dates + held-out drop fraction. Tunable;
/// these are the v1 numbers picked to match how the seed data is shaped.
fn domain_preset(domain: &str) -> Result<(&'static str, &'static str, f64)> {
    match domain {
        "longevity" => Ok(("2024-06-15", "2024-12-01", 0.18)),
        "cancer" => Ok(("2024-06-15", "2024-12-01", 0.15)),
        "rare-disease" => Ok(("2024-06-15", "2024-12-01", 0.10)),
        other => anyhow::bail!(
            "domain `{other}` not supported (expected longevity / cancer / rare-disease)"
        ),
    }
}

fn aggregate(
    domain: &str,
    seed_path: &Path,
    out_dir: &Path,
    manifest_path: &Path,
    extraction_script: &Path,
    generated_at: Option<&str>,
    upstream: Option<UpstreamSources<'_>>,
    models_dir: Option<&Path>,
) -> Result<()> {
    let (train_date, eval_date, train_drop_fraction) = domain_preset(domain)?;

    let train_label = format!("{domain}@2024-06");
    let eval_label = format!("{domain}@2024-12");

    let repo_root = std::env::current_dir()?;
    let now = generated_at
        .map(str::to_string)
        .unwrap_or_else(|| Utc::now().to_rfc3339());

    let opts = SynthOptions {
        train_label: &train_label,
        train_date,
        eval_label: &eval_label,
        eval_date,
        eval_companion_label: &eval_label,
        train_drop_fraction,
        generated_at: &now,
    };
    tracing::info!(domain, ?seed_path, "synthesizing snapshots from seed");
    let mut synth: Synthesis = synthesize_from_seed(seed_path, opts)
        .context("seed synthesis failed")?;

    tracing::info!(
        train_proteins = synth.train.proteins.len(),
        train_edges = synth.train.edges.len(),
        eval_proteins = synth.eval.proteins.len(),
        eval_edges = synth.eval.edges.len(),
        "synthesis complete"
    );

    let mut upstream_inputs: Vec<ProofInput> = Vec::new();
    if let Some(up) = &upstream {
        let (hgnc_index, huri_edges) = load_upstream(up, &repo_root, &mut upstream_inputs)?;
        let train_report = enrich_with_huri(&mut synth.train, &huri_edges, &hgnc_index);
        let eval_report = enrich_with_huri(&mut synth.eval, &huri_edges, &hgnc_index);
        log_enrichment("train", &train_report);
        log_enrichment("eval", &eval_report);
        tracing::info!(
            train_edges = synth.train.edges.len(),
            eval_edges = synth.eval.edges.len(),
            "post-merge edge counts"
        );
    }

    // ---- invariants ----
    let mut invariant_failures: Vec<ProofInvariantIssue> = Vec::new();
    for issue in check_all(&synth.train, &synth.idmap) {
        invariant_failures.push(ProofInvariantIssue {
            kind: format!("train::{:?}", issue.kind),
            detail: issue.detail,
        });
    }
    for issue in check_all(&synth.eval, &synth.idmap) {
        invariant_failures.push(ProofInvariantIssue {
            kind: format!("eval::{:?}", issue.kind),
            detail: issue.detail,
        });
    }
    if !invariant_failures.is_empty() {
        for f in &invariant_failures {
            tracing::error!(kind = %f.kind, detail = %f.detail, "invariant failed");
        }
        anyhow::bail!(
            "{} invariant failures — refusing to publish (run `ppi verify` after fixing)",
            invariant_failures.len()
        );
    }

    // ---- model-score splice (optional) ----
    let mut model_inputs: Vec<ProofInput> = Vec::new();
    let mut predictions_path: Option<PathBuf> = None;
    if let Some(dir) = models_dir {
        let report = splice_model_scores(
            dir,
            &train_label,
            &mut synth,
            &repo_root,
            &mut model_inputs,
        )?;
        tracing::info!(
            train_edges_with_rlm = report.train_rlm,
            eval_edges_with_rlm = report.eval_rlm,
            train_edges_with_gflownet = report.train_gflownet,
            eval_edges_with_gflownet = report.eval_gflownet,
            train_edges_with_ensemble = report.train_ensemble,
            eval_edges_with_ensemble = report.eval_ensemble,
            "model-score splice complete"
        );

        // Emit consolidated predictions JSON for Lovable runtime consumption.
        let out = emit_predictions(domain, dir, &train_label)?;
        if out.is_some() {
            let path = out_dir.join(format!("predictions.{domain}.v2024-06.json"));
            write_canonical_json(&path, &out.unwrap())?;
            predictions_path = Some(path);
        }
    }

    // ---- output paths ----
    std::fs::create_dir_all(out_dir)
        .with_context(|| format!("creating {}", out_dir.display()))?;
    let train_path = out_dir.join(format!("proteins.{domain}.v2024-06-train.json"));
    let eval_path = out_dir.join(format!("proteins.{domain}.v2024-12-eval.json"));
    let idmap_path = out_dir.join(format!("idmap.{domain}.v2024-06.json"));
    let proof_path = out_dir.join(format!("proof.{domain}.v2024-06.json"));

    write_canonical_json(&train_path, &synth.train)?;
    write_canonical_json(&eval_path, &synth.eval)?;
    write_canonical_json(&idmap_path, &synth.idmap)?;

    // ---- proof bundle ----
    let mut builder = ProofBundleBuilder::new();

    let (seed_sha, seed_bytes) = sha256_file(seed_path)?;
    let script_full = if extraction_script.is_absolute() {
        extraction_script.to_path_buf()
    } else {
        repo_root.join(extraction_script)
    };
    let script_sha = sha256_file(&script_full).ok().map(|(s, _)| s);

    builder.record_input(ProofInput {
        source: "seed".to_string(),
        kind: InputKind::SynthesisPort,
        local_path: rel_to_repo(seed_path, &repo_root),
        sha256: seed_sha,
        bytes: seed_bytes,
        url: None,
        downloaded_at: None,
        extraction_script: Some(rel_to_repo(extraction_script, &repo_root)),
        extraction_script_sha256: script_sha,
    });
    for inp in upstream_inputs {
        builder.record_input(inp);
    }
    for inp in model_inputs {
        builder.record_input(inp);
    }

    let (train_sha, train_bytes) = sha256_file(&train_path)?;
    builder.record_output(ProofOutput {
        path: rel_to_repo(&train_path, &repo_root),
        schema_name: "ProteinDataset".to_string(),
        sha256: train_sha,
        bytes: train_bytes,
    });
    let (eval_sha, eval_bytes) = sha256_file(&eval_path)?;
    builder.record_output(ProofOutput {
        path: rel_to_repo(&eval_path, &repo_root),
        schema_name: "ProteinDataset".to_string(),
        sha256: eval_sha,
        bytes: eval_bytes,
    });
    let (idmap_sha, idmap_bytes) = sha256_file(&idmap_path)?;
    builder.record_output(ProofOutput {
        path: rel_to_repo(&idmap_path, &repo_root),
        schema_name: "IdMap".to_string(),
        sha256: idmap_sha,
        bytes: idmap_bytes,
    });
    if let Some(p) = &predictions_path {
        let (sha, bytes) = sha256_file(p)?;
        builder.record_output(ProofOutput {
            path: rel_to_repo(p, &repo_root),
            schema_name: "PredictionsFile".to_string(),
            sha256: sha,
            bytes,
        });
    }

    let bundle = builder.finalize(
        train_label.clone(),
        domain_enum(domain)?,
        train_date.to_string(),
        now.clone(),
        Generator {
            tool: "ppi-cli".to_string(),
            version: env!("CARGO_PKG_VERSION").to_string(),
            git_sha: git_sha(&repo_root),
            rust_version: rust_version(),
        },
        invariant_failures.is_empty(),
        invariant_failures,
    );
    write_canonical_json(&proof_path, &bundle)?;

    // ---- update manifest ----
    update_manifest(
        domain,
        domain_enum(domain)?,
        &train_label,
        &eval_label,
        manifest_path,
        &train_path,
        &eval_path,
        &idmap_path,
        &now,
    )?;

    tracing::info!(
        train = %train_path.display(),
        eval = %eval_path.display(),
        idmap = %idmap_path.display(),
        proof = %proof_path.display(),
        "publish complete"
    );
    Ok(())
}

fn verify_cmd(
    proof: Option<PathBuf>,
    version: Option<String>,
    snapshots_dir: &Path,
) -> Result<()> {
    let proof_path = match (proof, version) {
        (Some(p), _) => p,
        (None, Some(v)) => {
            // v = "longevity@2024-06" → proof.longevity.v2024-06.json
            let (dom, tail) = v
                .split_once('@')
                .context("--version must look like `longevity@2024-06`")?;
            snapshots_dir.join(format!("proof.{dom}.v{tail}.json"))
        }
        (None, None) => anyhow::bail!("either --proof or --version is required"),
    };
    let raw = std::fs::read_to_string(&proof_path)
        .with_context(|| format!("reading {}", proof_path.display()))?;
    let bundle: ProofBundle = serde_json::from_str(&raw)?;
    let repo_root = std::env::current_dir()?;
    let report = verify(&bundle, &repo_root);

    tracing::info!(
        proof = %proof_path.display(),
        inputs_checked = report.inputs_checked,
        outputs_checked = report.outputs_checked,
        outcome = ?report.outcome,
        "verify done"
    );
    for issue in &report.issues {
        tracing::error!(kind = ?issue.kind, path = %issue.path, detail = %issue.detail, "verify issue");
    }
    if report.outcome != VerifyOutcome::Pass {
        anyhow::bail!("verify failed with {} issue(s)", report.issues.len());
    }
    Ok(())
}

fn write_canonical_json<T: serde::Serialize>(path: &Path, value: &T) -> Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let mut s = serde_json::to_string_pretty(value)?;
    s.push('\n');
    std::fs::write(path, s).with_context(|| format!("writing {}", path.display()))?;
    Ok(())
}

fn rel_to_repo(path: &Path, repo_root: &Path) -> String {
    let abs = if path.is_absolute() {
        path.to_path_buf()
    } else {
        repo_root.join(path)
    };
    let stripped = abs.strip_prefix(repo_root).unwrap_or(&abs);
    stripped.to_string_lossy().replace('\\', "/")
}

fn git_sha(repo_root: &Path) -> Option<String> {
    let out = Command::new("git")
        .args(["rev-parse", "HEAD"])
        .current_dir(repo_root)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    Some(String::from_utf8(out.stdout).ok()?.trim().to_string())
}

fn rust_version() -> Option<String> {
    let out = Command::new("rustc").arg("-V").output().ok()?;
    if !out.status.success() {
        return None;
    }
    Some(String::from_utf8(out.stdout).ok()?.trim().to_string())
}

#[allow(clippy::too_many_arguments)]
fn update_manifest(
    _domain_str: &str,
    domain: Domain,
    train_label: &str,
    eval_label: &str,
    manifest_path: &Path,
    train_path: &Path,
    eval_path: &Path,
    idmap_path: &Path,
    generated_at: &str,
) -> Result<()> {
    let raw = std::fs::read_to_string(manifest_path)
        .with_context(|| format!("reading manifest {}", manifest_path.display()))?;
    let mut manifest: DatasetManifest = serde_json::from_str(&raw)?;

    manifest.current.insert(domain, train_label.to_string());

    let entry = ManifestPair {
        domain,
        train_version: train_label.to_string(),
        train_path: rel_clean(train_path),
        eval_version: eval_label.to_string(),
        eval_path: rel_clean(eval_path),
        idmap_path: rel_clean(idmap_path),
        generated_at: generated_at.to_string(),
    };
    let mut found = false;
    for p in manifest.pairs.iter_mut() {
        if p.domain == domain {
            *p = entry.clone();
            found = true;
            break;
        }
    }
    if !found {
        manifest.pairs.push(entry);
    }

    write_canonical_json(manifest_path, &manifest)
}

fn domain_enum(domain: &str) -> Result<Domain> {
    Ok(match domain {
        "longevity" => Domain::Longevity,
        "cancer" => Domain::Cancer,
        "rare-disease" => Domain::RareDisease,
        other => anyhow::bail!("unknown domain `{other}`"),
    })
}

// ---------------------------- model-score splice ----------------------------

#[derive(Default, Debug)]
struct SpliceReport {
    train_rlm: u32,
    eval_rlm: u32,
    train_gflownet: u32,
    eval_gflownet: u32,
    train_ensemble: u32,
    eval_ensemble: u32,
}

fn model_artifact_path(models_dir: &Path, model: &str, version_label: &str) -> PathBuf {
    // Ensemble's file is `weights.ensemble.*.json`; RLM + GFlowNet use `scores.<model>.*.json`.
    let filename = if model == "ensemble" {
        format!("weights.{model}.{version_label}.json")
    } else {
        format!("scores.{model}.{version_label}.json")
    };
    models_dir.join(model).join(filename)
}

fn model_scores_key(model: &str) -> &'static str {
    // Ensemble file exposes both logistic_scores + gating_scores; we prefer
    // gating_scores (the NN mixture-of-experts) as the headline ensemble pick.
    if model == "ensemble" {
        "gating_scores"
    } else {
        "scores"
    }
}

fn splice_model_scores(
    models_dir: &Path,
    version_label: &str,
    synth: &mut Synthesis,
    repo_root: &Path,
    proof_inputs: &mut Vec<ProofInput>,
) -> Result<SpliceReport> {
    let mut report = SpliceReport::default();

    for model in ["rlm", "gflownet", "ensemble"] {
        let path = model_artifact_path(models_dir, model, version_label);
        if !path.exists() {
            tracing::info!(model, path = %path.display(), "model score file not present — skipping");
            continue;
        }
        let raw = std::fs::read_to_string(&path)
            .with_context(|| format!("reading model scores at {}", path.display()))?;
        let json: serde_json::Value = serde_json::from_str(&raw)?;
        let Some(scores) = json
            .get(model_scores_key(model))
            .and_then(|v| v.as_object())
        else {
            tracing::warn!(model, "model file has no scores object — skipping");
            continue;
        };

        let mut lookup: HashMap<(String, String), f64> = HashMap::new();
        for (k, v) in scores.iter() {
            let Some(val) = v.as_f64() else { continue };
            let Some((a, b)) = k.split_once("__") else { continue };
            let key = if a <= b {
                (a.to_string(), b.to_string())
            } else {
                (b.to_string(), a.to_string())
            };
            lookup.insert(key, val);
        }

        let train_count = apply_scores_for(model, &mut synth.train.edges, &lookup);
        let eval_count = apply_scores_for(model, &mut synth.eval.edges, &lookup);
        match model {
            "rlm" => {
                report.train_rlm = train_count;
                report.eval_rlm = eval_count;
            }
            "gflownet" => {
                report.train_gflownet = train_count;
                report.eval_gflownet = eval_count;
            }
            "ensemble" => {
                report.train_ensemble = train_count;
                report.eval_ensemble = eval_count;
            }
            _ => {}
        }

        let (sha, bytes) = sha256_file(&path)?;
        proof_inputs.push(ProofInput {
            source: model.to_string(),
            kind: InputKind::LocalReference,
            local_path: rel_to_repo(&path, repo_root),
            sha256: sha,
            bytes,
            url: None,
            downloaded_at: None,
            extraction_script: None,
            extraction_script_sha256: None,
        });
    }

    // Re-sort edges for stable output after mutation.
    synth
        .train
        .edges
        .sort_by(|x, y| (x.a.as_str(), x.b.as_str()).cmp(&(y.a.as_str(), y.b.as_str())));
    synth
        .eval
        .edges
        .sort_by(|x, y| (x.a.as_str(), x.b.as_str()).cmp(&(y.a.as_str(), y.b.as_str())));

    Ok(report)
}

/// Consolidate per-model score maps into one Lovable-importable JSON. Returns
/// `None` if no model files exist at all (nothing to emit).
fn emit_predictions(
    domain: &str,
    models_dir: &Path,
    version_label: &str,
) -> Result<Option<serde_json::Value>> {
    use serde_json::{Map, Value};

    let mut payload: Map<String, Value> = Map::new();
    payload.insert("version".into(), Value::String(version_label.to_string()));
    payload.insert("domain".into(), Value::String(domain.to_string()));
    payload.insert(
        "bundleSchema".into(),
        Value::String("predictions-v1".to_string()),
    );

    let mut found_any = false;
    let mut scorers: Map<String, Value> = Map::new();

    for model in ["rlm", "gflownet", "ensemble"] {
        let path = model_artifact_path(models_dir, model, version_label);
        if !path.exists() {
            continue;
        }
        let raw = std::fs::read_to_string(&path)?;
        let json: Value = serde_json::from_str(&raw)?;
        if let Some(scores) = json.get(model_scores_key(model)) {
            scorers.insert(model.to_string(), scores.clone());
            found_any = true;
        }
        // Also expose the logistic baseline alongside the gating headline.
        if model == "ensemble" {
            if let Some(logistic) = json.get("logistic_scores") {
                scorers.insert("ensembleLogistic".to_string(), logistic.clone());
            }
            if let Some(weights) = json.get("weights") {
                payload.insert("ensembleWeights".into(), weights.clone());
            }
            if let Some(bias) = json.get("bias") {
                payload.insert("ensembleBias".into(), bias.clone());
            }
        }
    }

    if !found_any {
        return Ok(None);
    }
    payload.insert("scorers".into(), Value::Object(scorers));
    Ok(Some(Value::Object(payload)))
}

fn apply_scores_for(
    model: &str,
    edges: &mut [ppi_schema::ProteinEdge],
    lookup: &HashMap<(String, String), f64>,
) -> u32 {
    let mut count = 0u32;
    for e in edges.iter_mut() {
        let key = if e.a <= e.b {
            (e.a.clone(), e.b.clone())
        } else {
            (e.b.clone(), e.a.clone())
        };
        if let Some(&v) = lookup.get(&key) {
            let scores = e.scores.get_or_insert_with(Default::default);
            match model {
                "rlm" => scores.rlm = Some(v),
                "gflownet" => scores.gflownet = Some(v),
                "ensemble" => scores.ensemble = Some(v),
                _ => {}
            }
            count += 1;
        }
    }
    count
}

fn rel_clean(path: &Path) -> String {
    // Stored manifest paths are repo-relative POSIX strings.
    let s = path.to_string_lossy().replace('\\', "/");
    s.trim_start_matches("./").to_string()
}

fn load_upstream(
    up: &UpstreamSources<'_>,
    repo_root: &Path,
    proof_inputs: &mut Vec<ProofInput>,
) -> Result<(HgncIndex, Vec<(String, String)>)> {
    tracing::info!(hgnc = %up.hgnc_cache.display(), "parsing HGNC");
    let hgnc = parse_hgnc(up.hgnc_cache)
        .with_context(|| format!("parsing HGNC at {}", up.hgnc_cache.display()))?;
    tracing::info!(entries = hgnc.entries(), "HGNC loaded");

    tracing::info!(huri = %up.huri_cache.display(), "parsing HuRI HI-union");
    let huri = parse_huri(up.huri_cache)
        .with_context(|| format!("parsing HuRI at {}", up.huri_cache.display()))?;
    tracing::info!(edges = huri.len(), "HuRI loaded");

    let (hgnc_sha, hgnc_bytes) = sha256_file(up.hgnc_cache)?;
    let (huri_sha, huri_bytes) = sha256_file(up.huri_cache)?;

    let hgnc_mtime = mtime_iso(up.hgnc_cache);
    let huri_mtime = mtime_iso(up.huri_cache);

    proof_inputs.push(ProofInput {
        source: "hgnc".to_string(),
        kind: InputKind::UpstreamDownload,
        local_path: rel_to_repo(up.hgnc_cache, repo_root),
        sha256: hgnc_sha,
        bytes: hgnc_bytes,
        url: Some(HGNC_URL.to_string()),
        downloaded_at: hgnc_mtime,
        extraction_script: None,
        extraction_script_sha256: None,
    });
    proof_inputs.push(ProofInput {
        source: "huri".to_string(),
        kind: InputKind::UpstreamDownload,
        local_path: rel_to_repo(up.huri_cache, repo_root),
        sha256: huri_sha,
        bytes: huri_bytes,
        url: Some(HURI_URL.to_string()),
        downloaded_at: huri_mtime,
        extraction_script: None,
        extraction_script_sha256: None,
    });

    Ok((hgnc, huri))
}

fn mtime_iso(path: &Path) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?;
    let datetime: chrono::DateTime<chrono::Utc> = modified.into();
    Some(datetime.to_rfc3339())
}

fn log_enrichment(name: &str, r: &EnrichmentReport) {
    tracing::info!(
        scope = %name,
        edges_added = r.edges_added,
        edges_enriched = r.edges_enriched,
        edges_skipped_outside_universe = r.edges_skipped_outside_universe,
        ensembl_pairs_unmapped = r.ensembl_pairs_unmapped,
        "HuRI enrichment report"
    );
}
