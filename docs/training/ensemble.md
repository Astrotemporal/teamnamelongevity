# Ensemble — logistic combination of component scorers

The shipped ensemble is a linear-in-logit combination of every registered
component (L3, CN, AA, RA, AF3, ESM, GNRE, GFlowNet). NN gating is reserved
for v2 — we want the headline number to be a single transparent formula.

## Training pipeline (~50 lines)

1. Load the train snapshot (`proteins.<domain>.train.json`).
2. For each recipe target, enumerate (positive, negative) candidate pairs as in
   `docs/training/rlm.md`.
3. Build the feature matrix `X[i, k] = score_k(target_i, candidate_i)` for
   each component `k`. Missing component → 0 and a "missing" indicator column.
4. Fit `sklearn.linear_model.LogisticRegression(C=1.0, class_weight="balanced")`.
5. Emit the coefficient vector as `ensemble.weights.<version>.json`:
   ```json
   { "version": "...", "weights": { "l3": 0.42, "af3": 0.31, "esm": 0.18, "rlm": 0.06, "gflownet": 0.03 }, "bias": -1.7 }
   ```
6. The app loads the weights JSON; `makeEnsembleScorer` consumes it.

## Evaluation

Same matrix as RLM/GFlowNet: recall@K per recipe on the eval snapshot. The
headline strip on `/benchmarks` is the mean ensemble rank across all recipes.

## Honest caveat (must appear in UI)

> Ensemble weights are fit on the train snapshot; recovery is measured on the
> held-out eval snapshot. GNRE and GFlowNet contribute only on recipes where
> their snapshot scores are present.
