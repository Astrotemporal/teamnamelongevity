# GNRE — Recursive (non-transformer) edge model

Tiny composition-based scorer. Trained offline; scores are baked into each
snapshot under `edges[].scores.rlm` and `proteins[].scores.rlm`. The app
never trains in-browser.

## Inputs

For each (target, candidate) pair from the train snapshot:
- 30-aa N-terminus sequence snippet for each protein (UniProt).
- Attribute multi-hot vector (`AttributeKey`).
- Neighbor-symbol bag (truncated to top-32 by degree).

Labels: `1` if the edge exists in the train snapshot, `0` for sampled negatives.
Negatives are **degree-matched** at 3:1 — for each positive `(u, v)`, draw three
non-neighbors of `u` with degree close to `v`.

## Model

Recursive composition over the neighborhood (no self-attention):
```
h_u  = embed(seq_u) ⊕ embed(attr_u)
h_Nu = fold( [h_x for x in N(u) trunc 32], cell=GRU )   # recursive folding
z_u  = mlp(concat(h_u, h_Nu))
p(u, v) = sigmoid( <z_u, z_v> )
```
Target budget: ≤ 5M params. Loss: BCE. Optimizer: AdamW, lr 3e-4, batch 512.

## Evaluation

On the eval snapshot, for every recipe target, rank all non-neighbor candidates
by p. Report recall@{10, 25, 50, 100}. Compare against `l3`, `cn`, `aa`, `ra`,
`af3`, `esm` — all loaded from snapshot scores.

## Output

Per `(version, target, candidate)` score → write back into the snapshot's edge
and protein score maps. Bump the snapshot `label` (`@2025-03` etc.) and update
`datasets.manifest.json`. No app change required — `rlmScorer` reads the
snapshot directly.

## Live-inference fallback (optional)

If the snapshot doesn't carry GNRE scores for a target, the app can call out:

- `RLM_INFERENCE_URL` — `POST { target, candidates[], snapshotVersion }` → `EdgeScore[]`.
- `RLM_API_KEY` — bearer token.

Results are cached in a Lovable Cloud table `rlm_scores(version, target, candidate, score)`.
