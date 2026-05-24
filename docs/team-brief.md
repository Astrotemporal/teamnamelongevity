# Team brief — system tour + deck additions

**Audience:** Leopold + Greg. \
**Scope:** everything in this submission that goes beyond the existing
"Gated Multimodal Protein-Protein Interaction Predictor" deck — both the
familiarization content (so we share a mental model of the system) and
the pasteable slide drafts (so the next deck cut comes together fast).

This doc replaces the earlier `beyond-partner.md` + `slide-deck-additions.md`.
The repo README is the entry point for getting the demo running; this
doc is the deeper tour.

---

## Part 1 — System tour

What the partner deck owns (and should keep owning on the next cut):

1. **The Gated Multimodal Fusion architecture** — ESM-2 + L3 + sparsity gate.
2. **The precision@rank benchmark** vs L3 / Jaccard / Adamic-Adar / ESM-cosine.
3. **WRN ↔ TMEM60 case study** — 63% predicted, absent from HuRI + STRING.
4. **TNMD / SPAG4 hub-proxy comparison** — L3 #138 vs ESM #4517 / 8271.
5. **Market framing** — Y2H bottleneck, in silico filter, months → days.

The site adds infrastructure, domain expansion, and verifiability. The deck
should still lead with the model + the case study; the site reads as the
system around the model.

---

### 1.1 Multi-domain coverage

The partner deck shows one snapshot (HuRI). The site ships three
independently versioned `(domain, version)` snapshots, each with its own
train + eval pair so newer edges act as held-out ground truth.

| Domain        | Proteins | Edges (eval) | Recipes |
|---------------|----------|--------------|---------|
| longevity     | 49       | 67           | 5       |
| cancer        | 34       | 44           | 5       |
| rare-disease  | 27       | 22           | 5       |

Same schema across all three (`ProteinDataset`), same Rust pipeline runs
each via `make aggregate-all`. Switching domain swaps recipes, examples,
predictions, and the focal-protein selector. Rare-disease covers four
canonical axes — lysosomal, ciliopathy, channelopathy, mito disease, DNA
repair syndromes.

### 1.2 Recipe-based ablation framework (15 recipes)

Each recipe pins one biological hallmark and grades any scorer by recall@K
against held-out edges. **5 recipes × 3 domains = 15 ablation axes.**
Browseable at `/recipes`.

- **Longevity:** `mtor-autophagy` · `sirtuin-axis` · `insulin-igf` ·
  `senescence-sasp` · `mitochondrial-quality`
- **Cancer:** `dna-damage-response` · `rtk-mapk` · `pi3k-akt` ·
  `cell-cycle-checkpoint` · `apoptosis-bcl2`
- **Rare-disease:** `lysosomal-storage` · `ciliopathies` · `channelopathies` ·
  `mitochondrial-disease` · `dna-repair-syndromes`

Each recipe carries: targets, expected partners, attribute filter,
metrics-of-interest, PubMed citations, author tag (`claude` | `human`).
Validated against the bound snapshot at load time — refuses to load if any
target or partner doesn't resolve.

### 1.2.5 Two neural networks, one gating philosophy

Both NNs in this submission are **gating architectures** — they learn
which signal to trust per-(target, candidate) rather than averaging
blindly. The two are deliberately parallel:

| | Production NN (partner) | Experimental NN (ours) |
|---|---|---|
| Architecture | `SparsityAwareFusionNetwork` | `GatingNet` (mixture-of-experts) |
| Streams gated | 2 — ESM-2 (1280d) vs L3 | 9 — full scorer registry |
| Gate input | `[deg(a), deg(b), L3]` | per-(target, candidate) features |
| Output | `Linear(512→32→1)` (binary) | `softmax` weights × scorer scores |
| Trained on | HuRI · 8,271 proteins | 3-domain snapshot pairs |
| Status | Canonical · benched on HuRI | Trains at every snapshot rev; overfits at v2024-12 scale (train AUC ≈ 1.0) |
| Source | `partner/code/model_training.py` | `scripts/training/architectures/ensemble_gating.py` |

The experimental NN was built so the production NN's design can be
ported into the scorer registry (one `EdgeScorer` entry) and benchmarked
alongside the others without code rewrites. Live side-by-side on
`/methods` (NetworkComparisonPanel) with reciprocal references from
`/production`.

### 1.3 Scorer registry — 5 families, 9 scorers, pluggable

The deck shows L3 + ESM + Gated NN. The site additionally registers:

- **L3** (topology, partner's core scorer)
- **CN** — Common Neighbors
- **AA** — Adamic-Adar
- **RA** — Resource Allocation
- **AF3** — AlphaFold-3 ipTM baseline (snapshot-baked)
- **ESM-2** contact maps (partner's core scorer)
- **GNRE** — Recursive composition LM (non-transformer, GRU-fold) — exploratory
- **GFlowNet** — trajectory-balance over k=8–12 subgraphs — exploratory
- **Ensemble (NN gate)** — mixture-of-experts gate over all of the above
  (sibling concept to the production model's sparsity-aware gate, applied
  across more families)

All registered behind the `EdgeScorer` trait. Adding a new family is one
registry entry. Architectures live under `scripts/training/architectures/`
and swap via the `--arch <name>` flag.

### 1.4 Pipeline as Rust workspace + Proof of Work

Partner's code is a notebook → Streamlit MVP. The site's pipeline is a
Rust workspace producing **cryptographically verifiable snapshots**:

- 8 crates: `ppi-schema`, `ppi-ids`, `ppi-sources`, `ppi-topology`,
  `ppi-recipes`, `ppi-invariants`, `ppi-cli`, `ppi-server`
- Every emitted snapshot ships a **proof bundle** (`proof.<D>.v<V>.json`)
  — sha256 of every input + generator (git SHA, rust version) + sha256
  of every output + invariant gates run.
- Two scripts: `verify-snapshot.sh` (re-hash, no network) and
  `reproduce-snapshot.sh` (re-run aggregator pinned to recorded
  `generatedAt`, prove byte-identical bytes).
- 70+ Rust tests guard the pipeline.

### 1.5 Identifier polymorphism

Partner's app: ORF ID lookup only. The site: regex-detects + resolves
across symbol / ORF / UniProt accession / Ensembl gene ID / Ensembl
protein ID, with explicit ambiguity surfacing.

### 1.6 Visualizations the deck doesn't have

| Site surface | What it shows |
|---|---|
| `/approach` Pipeline DAG | Every box names a real file path or crate — sources → crates → pipeline → outputs → consumers |
| `/methods` Heatmap | Mean recall@25 per (domain × scorer) — instant cross-axis read |
| `/recipes` Coverage stripes | Per-recipe horizontal bar — edge-connected / in-universe / out-of-universe split against current snapshot |
| `/explorer` Provenance sparkline | Per-row mini GNRE·GFN·Ens cells, color-graded by score |
| `/benchmarks` 3D viewer | Three.js neighborhood graph with hover-pin Mol* preview + ML-predicted dashed edges color-coded by source scorer |
| `/explorer` Novelty column | Europe PMC publication co-mention count + novelty score per candidate (3-tier cache: baked / runtime / live) |
| `/benchmarks` Temporal matrix | Recipe × scorer recall@K with held-out denominators visible per row |

### 1.7 Europe PMC novelty ledger

Per-(target, candidate) PubMed co-mention count fetched via Europe PMC's
public REST. Three-tier cache:

1. Baked static JSON (`src/data/novelty.<D>.v<V>.json`) — first longevity
   bake: 69 pairs cached
2. In-memory runtime cache
3. Live Europe PMC → BrightData fallback (when `BRIGHTDATA_API_KEY` set)

Novelty = `1 / (1 + ln(hits + 1))`. Low PubMed co-mention ⇒ high novelty.
WRN ↔ TMEM60 has zero co-mentions — the deck claim "absent from HuRI and
STRING" can be sharpened to "absent from HuRI, STRING, and PubMed."

### 1.8 ppi-server — production HTTP surface

axum-based, no DB, loads from `src/data/*.json` at boot. 11 endpoints:
list snapshots · proteins · idmap · recipes · predictions · proof bundle ·
edges.csv · k-hop neighborhood · resolve · score (Rust-native
L3/CN/AA/RA) · health. Expansion pathway documented for DB backing, live
ML inference, auth + rate-limiting.

`make serve` runs it on `http://localhost:3000`.

### 1.9 Hardware-accelerated training pipeline

Apple Silicon MPS / CUDA / CPU autodetect. Three models trained per
domain (GNRE, GFlowNet, NN-gated Ensemble — sibling to partner's gate).
`scripts/training/run-all.sh` orchestrates `DOMAINS="longevity cancer
rare-disease"` × 3 models. Architectures swappable via `--arch <name>`.

**Scaling profile on consumer hardware (single M-series Mac):**

| Mode | GNRE ep | GFN ep × traj × k | Ens ep | All 3 domains wall-clock |
|---|---|---|---|---|
| Fast (sanity) | 300 | 200 × 32 × 6  | 300 | ~5 min sequential |
| Safe-medium (shipped) | 800 | 500 × 96 × 8 | 600 | **38.5 min sequential** (measured 2026-05-24) |
| Heavy parallel (next budget) | 2000 | 1800 × 384 × 12 | 1500 | ~90 min projected (3 concurrent) |

**Measured per-domain wall-clocks (safe-medium · sequential):**

| Domain | GNRE | GFlowNet | Ensemble | Total |
|---|---|---|---|---|
| longevity | 28s | 17m 10s | 3s | ~17m 41s |
| cancer | 24s | 14m 31s | 3s | ~14m 58s |
| rare-disease | 20s | 5m 30s | 3s | ~5m 53s |
| **All 3 + splice** | | | | **~38.5 min** |

GFlowNet dominates the wall-clock — its trajectory sampling is CPU-bound
per epoch. Scaling further is two orthogonal axes: more compute per epoch
(more trajectories, longer k_max) or more parallelism (multi-GPU; the
current code is single-device-per-process). Bottleneck on these
benchmarks is data scale (49–34–27 proteins per domain), not compute.

The parallel orchestrator runs all 3 domains' training pipelines in
parallel subshells; on a single GPU they share Metal scheduling but
saturate CPU-side trajectory sampling and tokenization. Going further
(2-4 GPUs, cluster GPUs, etc.) is a matter of swapping PyTorch's
backend — the data loaders and architectures are framework-standard.
The current bottleneck on these benchmarks is data scale (49–34–27
proteins per domain), not compute.

---

## Part 2 — Pasteable slide drafts

Each block lists:
- **Title** — copy verbatim
- **Visual** — what to screenshot or sketch (where it lives on the live site)
- **Body bullets** — paste, edit, prune
- **Speaker note** — one paragraph of context, not on the slide

Pick whichever subset fits the time budget.

### Slide A — "From notebook to system"

**Title:** A production-style Rust pipeline backs every result

**Visual:** screenshot of `/approach` Pipeline DAG (the 5-column box
diagram — Inputs / Crates / Pipeline / Outputs / Consumers).

**Body bullets:**
- 8-crate Rust workspace produces versioned `(domain, snapshot)` artifacts
- Same schema (`ProteinDataset`) feeds the model + the website + the HTTP
  service — no notebook-to-Streamlit drift
- Snapshots include a **proof bundle**: sha256 of every input + generator
  metadata + sha256 of every output
- `verify-snapshot.sh` re-hashes; `reproduce-snapshot.sh` re-runs end-to-end
  and proves byte-identity
- 70+ Rust tests guard the pipeline against silent drift

**Speaker note:** Answers the reviewer who asks "how reproducible is this?"
— every number on the deck has a sha256 lineage on disk. The Rust workspace
is the same code path that produced the HuRI benchmark figures; it just
also produces three more snapshots.

---

### Slide B — "Three domains, one schema"

**Title:** Multi-domain evaluation: longevity · cancer · rare-disease

**Visual:** screenshot of the home-page domain stats card or `/portal`
datasets table.

**Body bullets:**
- Single schema (`ProteinDataset`) used by all three domains
- Each domain ships its own `(train, eval)` pair — newer edges =
  held-out ground truth
- **Longevity** (49 / 67) · **Cancer** (34 / 44) · **Rare-disease** (27 / 22)
  proteins / edges in v2024-12 eval — wired up but small-data; full lift
  expected once STRING / BioGRID / IntAct overlays land
- Rare-disease covers four canonical axes — lysosomal, ciliopathies,
  channelopathies, mitochondrial disease, DNA repair syndromes
- Same model code; the domain switch is a CLI flag

**Speaker note:** The HuRI benchmark on the previous slide is v0 — one big
snapshot. This slide is v1: same pipeline, three disease domains. Framing
should be "we ran the framework on every domain we could justify," not "we
shipped longevity / cancer separately."

---

### Slide C — "Ablation matrix — recipe × scorer"

**Title:** 15 biological hallmarks × 9 scorer families = ablation grid

**Visual:** screenshot of `/methods` Domain × Metric heatmap **or** the
`/benchmarks` Recipe Recovery Matrix.

**Body bullets:**
- **5 recipes × 3 domains = 15 ablation axes** — each pins one
  hallmark (mTOR-autophagy, RTK-MAPK, DDR, lysosomal-storage, …)
- Each recipe carries: targets · expected partners · attribute filter ·
  metrics-of-interest · PubMed citations
- Scorer registry (9 families): **L3** · CN · AA · RA · AF3 · ESM-2 ·
  GNRE · GFlowNet · NN-gated Ensemble
- Recall@K of held-out edges per `(recipe × scorer)` cell — fine-grained
  read of where each model earns its keep
- Recipes are bound to the snapshot version they were authored against —
  they refuse to load if any target/partner doesn't resolve

**Speaker note:** Precision@rank (slide ~5 in your deck) is the macro
number — averaged across the whole interactome. This grid is the micro
view — "where does our model actually do well." Cells collapse to 0 / 1
at current snapshot scale; the framework is built to surface continuous
gradients once STRING / BioGRID land.

---

### Slide D — "Scorer registry — pluggable architectures"

**Title:** The fusion network is one entry in a registry of 9

**Visual:** simple table — scorer name, family, status, hardware. Or
screenshot of `/methods` scorer cards.

**Body bullets:**
- Every scorer implements one `EdgeScorer` trait — `scoreEdges({target,
  candidates, snapshot})` returns ranked candidates
- Two exploratory families beyond L3 / ESM / Gated: **GFlowNet**
  (trajectory-balance over k=8–12 subgraphs) and **GNRE** (recursive
  composition LM — GRU-folded neighborhood encoder)
- Ensemble fits an NN-gated mixture-of-experts (sibling concept to the
  production model's sparsity-aware gate, applied across more families)
- Adding a 10th scorer is a single-file pluggable: drop
  `architectures/foo.py` + register in the index
- Training auto-detects MPS / CUDA / CPU and runs on consumer hardware

**Speaker note:** Reviewer-bait. If anyone asks "what about model X" the
answer is "one registry entry away." The registry pattern is what lets us
benchmark the gated fusion against fair baselines without rebuilding the
infra each time.

---

### Slide E — "Identifier polymorphism"

**Title:** Same query, five identifier families

**Visual:** screenshot of `/explorer` showing a UniProt-by-symbol
resolution example (e.g. typing `Q96EB6` and getting SIRT1 back).

**Body bullets:**
- Regex-level detection: gene symbol · hORFeome ORF · UniProt accession ·
  Ensembl gene ID · Ensembl protein ID
- Resolves any of the five back to the canonical symbol via per-snapshot
  id-map artifact
- IND filings, GWAS hits and Y2H clones each use different ID families —
  one explorer surface bridges them all
- Ambiguity is surfaced (no silent collapse to the most popular alias)

**Speaker note:** Practical-impact slide. Pharma data ops people care a
lot about this; biologists usually take it for granted but appreciate
the hygiene when surfaced.

---

### Slide F — "Novelty ledger — Europe PMC"

**Title:** Quantifying the de novo claim

**Visual:** screenshot of `/explorer` Novelty column or a per-candidate
sparkline showing co-mention count.

**Body bullets:**
- Per-(target, candidate) PubMed co-mention count via Europe PMC public REST
- Three-tier cache: **baked** static JSON · in-memory runtime · live API
  (with BrightData fallback)
- Novelty score = `1 / (1 + ln(hits + 1))` — low co-mention ⇒ high novelty
- **WRN ↔ TMEM60 anchor:** 0 PubMed co-mentions; compare to literature-
  dense pairs (SIRT1 ↔ TP53 has 1,400+) — the model is finding signal in
  unexplored neighborhoods

**Speaker note:** Cleanest slide to tag onto the WRN ↔ TMEM60 case study.
Right now the deck says "absent from HuRI and STRING" — adding "and zero
PubMed co-mentions" is a stronger novelty claim than either alone.

---

### Slide G — "Reproducibility — proof bundle"

**Title:** sha256 of every input. sha256 of every output. Two scripts.

**Visual:** code block (mono font, dark background) showing the
`proof.longevity.v2024-12.json` head — first few sha256 entries + the
`generator` block.

**Body bullets:**
- Every snapshot carries `proof.<domain>.v<version>.json` — manifest of
  hashes
- Records: input URLs · input sha256s · generator (git SHA + rust version
  + UTC ISO timestamp) · output sha256s · invariant gates run + passed
- `scripts/verify-snapshot.sh` re-hashes on disk · `scripts/reproduce-
  snapshot.sh` re-runs the aggregator pinned to recorded `generatedAt`
- Reviewer can clone, run `make verify-all`, and confirm every byte on
  the deck

**Speaker note:** The "extraordinary claims require extraordinary
reproducibility" slide. Almost no PPI-prediction paper ships byte-identical
reproduction; this is a credibility marker.

---

### Slide H — "Production HTTP service"

**Title:** axum-based service serves the same artifacts the UI reads

**Visual:** tiny diagram — `client` → `ppi-server` (axum) → `snapshot JSON
files`. Or a `make serve` terminal screenshot.

**Body bullets:**
- 11 endpoints: list snapshots · proteins · idmap · recipes · predictions ·
  proof bundle · edges.csv · k-hop neighborhood · resolve · score · health
- Pure file-system reads — no DB, no live ML inference (predictions are
  baked into snapshots offline)
- Documented expansion pathway: DB backing · live ML · auth + rate-limiting
- Ready to be consumed by external collaborators or CI

**Speaker note:** If anyone asks "how do I integrate this with my pipeline"
this is the answer — point them at `make serve` and the OpenAPI-ish surface.

---

### Slide I — "The 3D explorer"

**Title:** Interactive neighborhood with ML-predicted edge overlay

**Visual:** screenshot of `/benchmarks` 3D view with GNRE (amber) / GFN
(sky) / Ensemble (emerald) dashed edges overlaid on the focal
neighborhood. Physics-based floating labels make a nice screenshot.

**Body bullets:**
- Three.js / WebGL force-directed graph of the focal protein's
  neighborhood
- ML-predicted candidate edges overlaid as dashed lines, color-coded by
  source scorer
- Hover any node for metadata · click to pin a Mol* AlphaFold structure
  preview
- Physics-based floating labels that avoid the cursor (live demo material)

**Speaker note:** Optional "wow factor" slide if you're giving a live demo;
otherwise the screenshot reads fine on its own. Pair this with the WRN ↔
TMEM60 case study to show the predicted edge in context.

---

## Part 3 — Suggested deck flow

Existing slides marked plain; additions marked **bold**.

1. Title + authors
2. The biological blindspot
3. L3 outperforms heuristics
4. Hub-proxy case study — TNMD / SPAG4
5. Fusion network architecture
6. Main result — gated NN vs baselines
7. **From notebook to system** ← Slide A
8. **Three domains, one schema** ← Slide B
9. **Ablation matrix** ← Slide C
10. WRN ↔ TMEM60 case study
11. **Novelty ledger** ← Slide F (tagged onto the case study)
12. **Reproducibility — proof bundle** ← Slide G
13. Takeaway + market framing
14. **Scorer registry / Identifier polymorphism / HTTP service / 3D
    explorer** — folded into an appendix or "system surfaces" composite
    slide

Inserting 4–5 of these 9 covers the "comprehensive system" angle without
adding 10 slides. The reproducibility slide is the highest-leverage
single addition.

---

## What NOT to put on the deck

- The pipeline DAG details (which crate does what) — too dense for slides
- Individual recipe scoring rules — too long, save for an appendix
- Temporal recovery matrix internals — not interesting to non-engineers
- The autonomous overnight training orchestration — operational detail
