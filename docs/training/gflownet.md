# GFlowNet over the interactome

Samples diverse, high-flow k-hop subgraphs rooted at a target protein. Per-
candidate scores are the marginal flow through that candidate across sampled
trajectories. Evidence (`subgraph[]`, `flow`) is surfaced to `MetaModelPanel`
so the chosen motif can be overlaid on the graph view.

## State / action

- **State**: partial subgraph rooted at `target` (set of nodes + induced edges).
- **Action**: add a neighbor of any node already in the subgraph; STOP action when
  subgraph size reaches `k_max` (default 8).
- **Forward / backward policies**: tiny MLPs over `(node-degree, attribute multi-hot,
  recipe-attribute coherence)` features.

## Reward

```
R(G) = w1 * mean_L3(edges(G))
     + w2 * attribute_coherence(G, recipe.attributeFilter)
     + w3 * density(G)
     - w4 * |unsourced_edges(G)|
```
Weights `w*` fit per domain. Reward is computed offline on the train snapshot.

## Loss

Trajectory-balance (TB):
```
L_TB = ( log Z + Σ log P_F(s_t → s_{t+1}) - log R(G) - Σ log P_B(s_{t+1} → s_t) )^2
```
Optimizer: AdamW lr 1e-3, K = 64 trajectories per target per step.

## Inference / scoring

Per target, sample K = 64 trajectories. For each candidate `c`, marginal score
is the fraction of trajectories whose terminal subgraph contains `c`, weighted
by `R(G)`. Persist as `scores.gflownet` on edges + as `evidence.{subgraph, flow}`
on a side table for the meta-model overlay.

## Output

Snapshot bump with `scores.gflownet` populated; `gflownetScorer` reads directly.
Optional live endpoint mirrors GNRE: `GFLOWNET_INFERENCE_URL`, `GFLOWNET_API_KEY`.
