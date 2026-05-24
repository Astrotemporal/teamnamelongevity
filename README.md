# Team Name Pending — Gated Multimodal PPI Predictor

A sparsity-aware AI system for discovering hidden protein-protein
interactions (PPIs), turning incomplete biological networks into
actionable drug-discovery leads.

This repository contains:

- **The production model** — a gated multimodal fusion network
  (ESM-2 + L3 topology + dynamic sparsity gate) trained on the Human
  Reference Interactome (HuRI). Source under `partner/code/`. Headline
  result: outperforms each individual signal in precision@rank.
- **The experimental system** around it — a Rust pipeline that produces
  versioned, cryptographically-verifiable PPI snapshots across three
  disease domains (longevity, cancer, rare disease); a 9-scorer registry;
  15 biological ablation recipes; a Europe-PMC-backed novelty ledger;
  and a TanStack-Start web UI rendering everything.
- **The deck-ready docs** — `docs/team-brief.md` (system overview + slide
  drafts) and `docs/one-pager.typ` (single-page project brief in Typst).

Authors: **Leopold Bilder** (UCLA + Northwestern) ·
**Gregory Sinaga** (UCLA).

---

## Quickstart — one command

```bash
make demo
```

That installs node deps, then starts the Vite dev server. Open
<http://localhost:8080> (Vite auto-picks the next free port — watch the
terminal banner).

The demo ships with **pre-baked snapshots** under `src/data/`, so nothing
needs to be re-aggregated or re-trained to view results. Trained model
scores are already spliced into the published snapshots.

### What to look at

| Route          | What it shows                                                                  |
|----------------|--------------------------------------------------------------------------------|
| `/`            | Hero with primary CTA into the production model + experimental wedge           |
| `/production`  | Canonical write-up — gated fusion, precision@rank, WRN ↔ TMEM60                |
| `/approach`    | Pipeline DAG — every box names a real file path or crate                       |
| `/methods`     | 9-scorer registry · domain × scorer recall@25 heatmap                          |
| `/benchmarks`  | Side-by-side L3 / AF3 / ESM-2 comparison · 3D viewer · temporal recovery matrix |
| `/recipes`     | 15 ablation recipes (5 per domain) — coverage stripes vs current snapshot      |
| `/explorer`    | Schema-driven protein search · ML overlay · Europe PMC novelty                 |
| `/clinical`    | 4 pilot framings (longevity, cancer, rare-disease, multi-domain)               |
| `/portal`      | Dataset / proof-bundle listing                                                 |

---

## Prerequisites

`make demo` only needs **Node ≥ 18** and **npm** (or bun). Everything else
is optional and only required if you re-train models or re-aggregate
snapshots from upstream sources.

### Optional env vars

Copy `.env.example` to `.env` if you want either of these:

| Key | Enables |
|---|---|
| `BRIGHTDATA_API_KEY` | Live novelty-ledger lookups for pairs not in the baked Europe-PMC cache |
| `ANTHROPIC_API_KEY` | Interactive Claude-authored recipe drafting on `/recipes` |

Both are optional — the demo runs and renders fine without them.

| For | What you need |
|---|---|
| **Web UI only** (default demo path) | Node 18+ · npm |
| Re-build / verify Rust pipeline | + Rust toolchain (1.78+) via [rustup](https://rustup.rs/) |
| Retrain models | + Python 3.11+ · `pip install -r scripts/training/requirements.txt` |
| Live AlphaFold viewer in 3D pane | + internet (loads Mol* + AlphaFold from CDN) |

If you have any of those installed but hit a missing-dep error, every
target has a separate `make <name>` entry — see `make help`.

---

## Verifying the science (optional)

Every published snapshot ships a proof bundle (sha256 of every input +
generator metadata + sha256 of every output). Two scripts confirm the
bytes:

```bash
make verify-all     # re-hash every file; no network
make reproduce-all  # re-run the aggregator pinned to recorded timestamps
```

This requires a Rust toolchain (`cargo`); `make verify-all` needs no
network access since it just re-hashes what's on disk.

---

## Re-training the experimental scorers

The three exploratory scorers (GNRE, GFlowNet, NN-gated Ensemble) ship
with trained artifacts under `data/models/`. To retrain everything from
scratch:

```bash
make train-deps              # one-time pip install (PyTorch + tqdm + numpy)
make train-all-domains       # all 3 domains × 3 models, sequential
```

### Per-model targets (when you only need one)

| Target | What it produces | Notes |
|---|---|---|
| `make train-rlm`       | `data/models/rlm/<version>.pt`       | GNRE — graph-neighborhood recursive encoder (GRU + sigmoid dot head, ~145k params; internal filesystem path stays `rlm/` for compat) |
| `make train-gflownet`  | `data/models/gflownet/<version>.pt`  | Trajectory-balance MLP, ~11k params, ~17 min/domain |
| `make train-ensemble`  | `data/models/ensemble/<version>.json` | Logistic + NN-gating fit — **requires** rlm + gflownet artifacts |
| `make train-overnight` | All three for the default `VERSION` (`longevity@2024-06`) | Sequential GNRE → GFN → Ensemble |
| `make train-all-domains` | All three, all three domains | What the demo ships |
| `make ship-all`        | Aggregate every domain → train every model → re-splice scores into snapshots → re-verify proof bundle | Full end-to-end |

### Env-var knobs

The training scripts honor a handful of env vars; the most useful ones:

```bash
DOMAINS="longevity"          ./scripts/training/run-all.sh   # subset of domains
RLM_EPOCHS=200               make train-rlm                  # shorter dev run
GFLOWNET_EPOCHS=50           make train-gflownet
RLM_BATCH_SIZE=1024          make train-rlm                  # MPS memory permitting
RLM_LR=1e-4 GFLOWNET_LR=3e-4 make train-overnight
```

Wall-clock on a single M-series Mac (measured 2026-05-24):

| Domain        | GNRE  | GFlowNet | Ensemble | Total      |
|---------------|------|----------|----------|------------|
| longevity     | 28s  | 17m 10s  | 3s       | ~17m 41s   |
| cancer        | 24s  | 14m 31s  | 3s       | ~14m 58s   |
| rare-disease  | 20s  | 5m 30s   | 3s       | ~5m 53s    |
| All 3, sequential | — | —     | —        | **~38.5 min** |

GFlowNet trajectory sampling is the bottleneck; running domains in
parallel (one subshell per domain) cuts wall-time roughly in half.

The production model (`partner/code/`) trains separately — see
`partner/code/README.md` if you want to reproduce that checkpoint.

---

## Expanding the infrastructure

### Add a new disease domain

1. Drop seed JSON into `data/seed/<domain>.seed.json` (use an existing
   seed as the template — the schema is mirrored in
   `crates/ppi-schema/src/lib.rs`).
2. Add the domain key + label to `crates/ppi-cli/src/main.rs` and to the
   `DOMAINS` list in `scripts/training/run-all.sh`.
3. Aggregate: `make aggregate-<domain>` (or `make aggregate-with-huri`
   if you want HuRI/HGNC enrichment).
4. Train: `DOMAINS="<domain>" ./scripts/training/run-all.sh` (or
   `make train-all-domains` to refresh every domain).
5. Re-splice + re-verify: `cargo run --quiet --bin ppi -- aggregate
   --domain <domain> --with-models && make verify-all`.

### Add a new scorer to the registry

Implement the `EdgeScorer` interface (`src/lib/models/types.ts`) and
register it in `src/lib/models/registry.ts`. The Discoveries / Recovery
/ MetaModel UIs iterate the registry — no per-scorer branching needed.
For an offline-trained scorer, add its training script under
`scripts/training/architectures/<name>/` and have it write to
`data/models/<name>/<version>.pt`; the snapshot aggregator picks it up
on the next `make ship-all`.

### Widen the ENSG → symbol coverage

The shipped per-snapshot `byEnsembl` only contains entries for proteins
already in the curated snapshots (~110 each). For broader resolution
(e.g. `ENSG00000165370 → GPR101`), run:

```bash
make patch-ensembl
```

That runs two scripts: `scripts/patch-ensembl-idmap.mjs` (per-snapshot
overrides) **and** `scripts/build-universal-ensg-map.mjs` (writes
`src/data/ensembl_universal.json`, the ~42k-entry HGNC ENSG → symbol
fallback the identifier resolver consults). Requires
`data/cache/hgnc/<date>/hgnc_complete_set.txt` on disk — `make
fetch-upstream` will fetch it.

### Refresh upstream caches

```bash
make fetch-upstream    # HuRI · STRING v12.0 · HGNC; skips if present
```

---

## Deploying the website

The front-end is TanStack Start running on Cloudflare Workers (Vite +
`@cloudflare/vite-plugin`). Workers config lives in `wrangler.jsonc`;
the server entry point is `src/server.ts`.

### Local production preview (Cloudflare runtime)

```bash
make deploy-preview        # vite build + wrangler dev
```

### Deploy to Cloudflare Workers

```bash
npx wrangler login         # one-time
make deploy                # vite build + wrangler deploy
```

Update `wrangler.jsonc` `name` field if you want a different Worker
name; the default is `tanstack-start-app`.

### Static zip for offline review / hackathon submission

```bash
make deploy-zip            # writes dist-zip/teamnamelongevity-<timestamp>.zip
```

The zip contains the built static bundle. Open `dist/index.html` after
unzipping, or serve it with any static file server.

---

## Repo layout

```
.
├── partner/code/           # Production gated multimodal model + Streamlit MVP
├── crates/                 # Rust workspace: schema · ids · sources · topology
│                           #   recipes · invariants · cli · server (8 crates)
├── src/                    # TanStack Start (React 19 + Vite) front-end
│   └── data/               # Published versioned snapshots (3 domains × 2 versions)
├── scripts/training/       # PyTorch training pipelines + architecture registry
├── scripts/                # bake-novelty, verify-snapshot, reproduce-snapshot, …
├── data/                   # Trained model artifacts (committed); cache (gitignored)
├── docs/                   # team-brief.md, one-pager.typ, aggregator brief, etc.
├── Makefile                # `make help` to list every convenience target
└── README.md               # this file
```

---

## Pointers if something doesn't work

- **Vite port in use** — Vite falls through to the next free port; check
  the terminal banner for the actual URL.
- **`cargo: command not found`** — only needed for `make verify-*` /
  `make aggregate-*` / `make serve`; the dev server works without it.
- **Python module errors** during training — `make train-deps` installs
  pinned versions into the current Python env.
- **3D viewer blank** — needs WebGL 2; modern Chrome, Safari, Firefox
  all work.

---

## Authors + scope

- **Leopold Bilder** — UCLA, Northwestern. Production model author
  (`partner/code/`).
- **Gregory Sinaga** — UCLA. Experimental system around the model
  (everything else).

This is a hackathon submission. The production model is the main
scientific claim; the surrounding system is engineering scaffolding
that makes the claim reproducible end-to-end + extends it across
domains.

See `docs/team-brief.md` for a full system tour + pasteable slide
drafts; `docs/one-pager.typ` for the rendered project brief.
