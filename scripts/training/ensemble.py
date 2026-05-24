"""Fit the ensemble model that decides how to combine component scorers.

Two stages — both shippable, with the simpler one as the headline:

1. **Logistic regression** (docs/training/ensemble.md): scikit-learn LR over
   per-(target, candidate) feature vectors of component scores. Headline
   output is a single transparent formula `bias + Σ w_k · score_k`.

2. **NN gate** (PyTorch, MPS-accelerated): tiny MLP that, conditioned on
   pairwise meta-features (degrees, attribute jaccard, etc.), outputs
   per-scorer gating weights. The final score is `Σ gate_k · score_k`. This
   is the "heuristic-OR-NN that chooses between L3/ESM/AlphaFold/GNRE/GFN"
   that the user asked for.

The output JSON has both: `weights` (logistic) + `gating_model` checkpoint
path. The Lovable ensemble scorer can read whichever is present.

Usage:
    python scripts/training/ensemble.py \
        --train src/data/proteins.longevity.v2024-06-train.json \
        --eval  src/data/proteins.longevity.v2024-12-eval.json  \
        --rlm-scores      data/models/rlm/scores.rlm.longevity@2024-06.json \
        --gflownet-scores data/models/gflownet/scores.gflownet.longevity@2024-06.json \
        --out data/models/ensemble/weights.ensemble.longevity@2024-06.json
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import Any

import numpy as np
import torch
import torch.nn as nn
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

import sys
sys.path.insert(0, str(Path(__file__).parent))

from common import (
    banner,
    build_adjacency,
    degree_map,
    load_snapshot,
    model_output_dir,
    pick_device,
    progress_iter,
    recall_at_k,
    sample_triples,
    seed_everything,
)


COMPONENTS = ("l3", "cn", "aa", "ra", "af3", "esm", "rlm", "gflownet")


def load_scores_map(path: Path | None) -> dict[tuple[str, str], float]:
    if path is None or not path.exists():
        return {}
    data = json.loads(path.read_text())
    scores = data.get("scores", {})
    out: dict[tuple[str, str], float] = {}
    for key, v in scores.items():
        a, b = key.split("__", 1)
        out[(a, b)] = float(v)
    return out


def edge_scores_lookup(edges: list[dict[str, Any]]) -> dict[tuple[str, str], dict[str, float]]:
    """Build (sorted-pair) → component-score dict from snapshot edges."""
    out: dict[tuple[str, str], dict[str, float]] = {}
    for e in edges:
        pair = tuple(sorted((e["a"], e["b"])))
        scores = e.get("scores") or {}
        out[pair] = {k: float(v) for k, v in scores.items()}
    return out


# Topology scorers — same formulas as crates/ppi-topology/src/scorers.rs.
def cn(adj: dict[str, set[str]], u: str, v: str) -> float:
    return float(len(adj.get(u, set()) & adj.get(v, set())))


def aa(adj: dict[str, set[str]], deg: dict[str, int], u: str, v: str) -> float:
    out = 0.0
    for x in adj.get(u, set()) & adj.get(v, set()):
        out += 1.0 / math.log((deg.get(x, 0) or 1) + 1)
    return out


def ra(adj: dict[str, set[str]], deg: dict[str, int], u: str, v: str) -> float:
    out = 0.0
    for x in adj.get(u, set()) & adj.get(v, set()):
        out += 1.0 / max(1, deg.get(x, 0))
    return out


def l3(adj: dict[str, set[str]], deg: dict[str, int], u: str, v: str) -> float:
    out = 0.0
    Nu, Nv = adj.get(u, set()), adj.get(v, set())
    for x in Nu:
        if x == v:
            continue
        for y in adj.get(x, set()):
            if y == u or y == v or y not in Nv:
                continue
            dx = deg.get(x, 1) or 1
            dy = deg.get(y, 1) or 1
            out += 1.0 / math.sqrt(dx * dy)
    return out


def per_pair_features(
    u: str,
    v: str,
    adj: dict[str, set[str]],
    deg: dict[str, int],
    edge_scores: dict[tuple[str, str], dict[str, float]],
    rlm_scores: dict[tuple[str, str], float],
    gfn_scores: dict[tuple[str, str], float],
) -> tuple[dict[str, float], dict[str, int]]:
    """Return one feature vector + missing-indicator vector per pair.

    Components present in the snapshot edge directly (l3/af3/esm baked at
    snapshot time) only exist for known edges. For negatives we fall back to
    computed L3/CN/AA/RA and zero AF3/ESM with the indicator flagged.
    """
    pair = tuple(sorted((u, v)))
    feats: dict[str, float] = {}
    missing: dict[str, int] = {}

    snap = edge_scores.get(pair, {})

    feats["l3"] = float(snap.get("l3", l3(adj, deg, u, v)))
    missing["l3"] = 0  # always derivable
    feats["cn"] = cn(adj, u, v)
    missing["cn"] = 0
    feats["aa"] = aa(adj, deg, u, v)
    missing["aa"] = 0
    feats["ra"] = ra(adj, deg, u, v)
    missing["ra"] = 0

    af3 = snap.get("af3")
    feats["af3"] = float(af3) if af3 is not None else 0.0
    missing["af3"] = 0 if af3 is not None else 1

    esm = snap.get("esm")
    feats["esm"] = float(esm) if esm is not None else 0.0
    missing["esm"] = 0 if esm is not None else 1

    rlm = rlm_scores.get((u, v)) or rlm_scores.get((v, u))
    feats["rlm"] = float(rlm) if rlm is not None else 0.0
    missing["rlm"] = 0 if rlm is not None else 1

    gfn = gfn_scores.get((u, v)) or gfn_scores.get((v, u))
    feats["gflownet"] = float(gfn) if gfn is not None else 0.0
    missing["gflownet"] = 0 if gfn is not None else 1

    return feats, missing


def build_matrix(
    triples,
    adj: dict[str, set[str]],
    deg: dict[str, int],
    edge_scores: dict[tuple[str, str], dict[str, float]],
    rlm_scores: dict[tuple[str, str], float],
    gfn_scores: dict[tuple[str, str], float],
) -> tuple[np.ndarray, np.ndarray]:
    rows: list[list[float]] = []
    y: list[int] = []
    for t in triples:
        feats, missing = per_pair_features(
            t.target, t.candidate, adj, deg, edge_scores, rlm_scores, gfn_scores
        )
        row = [feats[c] for c in COMPONENTS] + [float(missing[c]) for c in COMPONENTS]
        rows.append(row)
        y.append(int(t.label))
    return np.asarray(rows, dtype=np.float32), np.asarray(y, dtype=np.int64)


# ---------------------------------------------------------------- NN gate --

class GatingNet(nn.Module):
    def __init__(self, n_components: int, meta_dim: int, hidden: int = 64):
        super().__init__()
        self.gate = nn.Sequential(
            nn.Linear(n_components + meta_dim, hidden),
            nn.GELU(),
            nn.Linear(hidden, n_components),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        # x: [B, 2 * n_components] — scores followed by missing indicators
        gate_logits = self.gate(x)
        gates = torch.softmax(gate_logits, dim=-1)
        scores = x[:, : gates.size(-1)]
        return (gates * scores).sum(dim=-1)


def load_architecture(name: str):
    import importlib
    import sys as _sys
    _sys.path.insert(0, str(Path(__file__).parent))
    return importlib.import_module(f"architectures.{name}")


def parse_overrides(items: list[str] | None) -> dict[str, "Any"]:
    if not items:
        return {}
    out: dict[str, Any] = {}
    for kv in items:
        if "=" not in kv:
            continue
        k, v = kv.split("=", 1)
        try:
            out[k] = int(v)
            continue
        except ValueError:
            pass
        try:
            out[k] = float(v)
            continue
        except ValueError:
            pass
        out[k] = v
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--train", required=True, type=Path)
    ap.add_argument("--eval", required=True, type=Path)
    ap.add_argument("--rlm-scores", type=Path, default=None)
    ap.add_argument("--gflownet-scores", type=Path, default=None)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--arch", default="ensemble_gating")
    ap.add_argument("--nn-epochs", type=int, default=None)
    ap.add_argument("--nn-lr", type=float, default=None)
    ap.add_argument("--neg-ratio", type=int, default=None)
    ap.add_argument("--override", nargs="*", default=[])
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    seed_everything(args.seed)
    device = pick_device()

    arch = load_architecture(args.arch)
    config = arch.default_config()
    config.update(parse_overrides(args.override))
    if args.nn_epochs is not None:
        config["nn_epochs"] = args.nn_epochs
    if args.nn_lr is not None:
        config["nn_lr"] = args.nn_lr
    if args.neg_ratio is not None:
        config["neg_ratio"] = args.neg_ratio

    banner("ensemble", device=device, arch=arch.ARCHITECTURE_ID)
    print(f"[ensemble] arch: {arch.ARCHITECTURE_ID} — {arch.DESCRIPTION}")

    train_snap = load_snapshot(args.train)
    eval_snap = load_snapshot(args.eval)

    proteins = train_snap["proteins"]
    adj = build_adjacency(train_snap["edges"])
    deg = degree_map(adj, [p["symbol"] for p in proteins])
    edge_scores = edge_scores_lookup(train_snap["edges"])
    rlm_scores = load_scores_map(args.rlm_scores)
    gfn_scores = load_scores_map(args.gflownet_scores)
    triples = sample_triples(proteins, train_snap["edges"], neg_ratio=int(config.get("neg_ratio", 3)), seed=args.seed)

    X, y = build_matrix(triples, adj, deg, edge_scores, rlm_scores, gfn_scores)
    print(f"[ensemble] training matrix: X={X.shape} y={y.shape}  positives={int(y.sum())}/{len(y)}")

    # ---------- logistic regression (headline) ----------
    lr = LogisticRegression(C=float(config.get("logistic_c", 1.0)), class_weight="balanced", max_iter=1000)
    lr.fit(X, y)
    pred = lr.predict_proba(X)[:, 1]
    try:
        auc: float | None = float(roc_auc_score(y, pred))
    except ValueError:
        auc = None
    auc_str = f"{auc:.4f}" if auc is not None else "n/a"
    print(f"[ensemble] logistic train AUC: {auc_str}")

    score_weights = dict(zip(COMPONENTS, lr.coef_[0][: len(COMPONENTS)].tolist()))
    missing_weights = dict(zip(COMPONENTS, lr.coef_[0][len(COMPONENTS) :].tolist()))
    bias = float(lr.intercept_[0])

    print("[ensemble] component weights:")
    for k, v in score_weights.items():
        print(f"  {k:>10}: {v:+.4f}")
    print(f"  {'bias':>10}: {bias:+.4f}")

    # ---------- NN gating (mixture-of-experts) ----------
    Xt = torch.tensor(X, dtype=torch.float32, device=device)
    yt = torch.tensor(y, dtype=torch.float32, device=device)
    gate = arch.build_gate(config, n_components=len(COMPONENTS), meta_dim=len(COMPONENTS)).to(device)
    n_params = sum(p.numel() for p in gate.parameters())
    print(f"[ensemble] gating-NN params: {n_params:,}")

    optim = torch.optim.AdamW(gate.parameters(), lr=float(config["nn_lr"]))
    bce = nn.BCEWithLogitsLoss()

    nn_epochs = int(config["nn_epochs"])
    for epoch in progress_iter(range(nn_epochs), desc="gating epoch", total=nn_epochs):
        gate.train()
        # Forward: gating net predicts a combined "weighted score" → sigmoid.
        logits = gate(Xt)
        loss = bce(logits, yt)
        optim.zero_grad()
        loss.backward()
        optim.step()
        if (epoch + 1) % max(1, nn_epochs // 10) == 0:
            with torch.no_grad():
                p = torch.sigmoid(logits).cpu().numpy()
                try:
                    nn_auc: float | None = float(roc_auc_score(y, p))
                except ValueError:
                    nn_auc = None
                nn_auc_str = f"{nn_auc:.4f}" if nn_auc is not None else "n/a"
                print(f"[ensemble] gating epoch {epoch + 1}  loss={loss.item():.4f}  AUC={nn_auc_str}")

    # ---------- eval on held-out edges ----------
    eval_adj = build_adjacency(eval_snap["edges"])
    eval_edge_scores = edge_scores_lookup(eval_snap["edges"])
    train_pair_set = {tuple(sorted((e["a"], e["b"]))) for e in train_snap["edges"]}
    eval_pair_set = {tuple(sorted((e["a"], e["b"]))) for e in eval_snap["edges"]}
    held_out = eval_pair_set - train_pair_set
    ground_truth: dict[str, set[str]] = {}
    for a, b in held_out:
        ground_truth.setdefault(a, set()).add(b)
        ground_truth.setdefault(b, set()).add(a)

    # Score every (target, candidate) non-known-edge pair in the eval snapshot
    symbols = sorted({p["symbol"] for p in eval_snap["proteins"]})
    eval_deg = degree_map(eval_adj, symbols)

    log_scores: dict[str, dict[str, float]] = {}
    nn_scores: dict[str, dict[str, float]] = {}

    gate.eval()
    with torch.no_grad():
        for u in symbols:
            log_pairs: dict[str, float] = {}
            nn_pairs: dict[str, float] = {}
            cand_pool, batch_feats = [], []
            for v in symbols:
                if v == u or v in eval_adj.get(u, set()):
                    continue
                feats, missing = per_pair_features(
                    u, v, eval_adj, eval_deg, eval_edge_scores, rlm_scores, gfn_scores
                )
                row = [feats[c] for c in COMPONENTS] + [float(missing[c]) for c in COMPONENTS]
                cand_pool.append(v)
                batch_feats.append(row)
            if not batch_feats:
                continue
            mat = np.asarray(batch_feats, dtype=np.float32)
            # logistic
            lp = lr.predict_proba(mat)[:, 1]
            for v, s in zip(cand_pool, lp):
                log_pairs[v] = float(s)
            log_scores[u] = log_pairs
            # NN
            xt = torch.tensor(mat, dtype=torch.float32, device=device)
            np_ = torch.sigmoid(gate(xt)).cpu().numpy()
            for v, s in zip(cand_pool, np_):
                nn_pairs[v] = float(s)
            nn_scores[u] = nn_pairs

    recall_log = recall_at_k(log_scores, ground_truth)
    recall_nn = recall_at_k(nn_scores, ground_truth)
    print(f"[ensemble] logistic held-out recovery@K: {recall_log}")
    print(f"[ensemble] gating-NN held-out recovery@K: {recall_nn}")

    # ---------- emit ----------
    out_dir = args.out.parent if args.out else model_output_dir("ensemble")
    out_dir.mkdir(parents=True, exist_ok=True)

    flat_log = {f"{u}__{c}": s for u, cs in log_scores.items() for c, s in cs.items()}
    flat_nn = {f"{u}__{c}": s for u, cs in nn_scores.items() for c, s in cs.items()}

    args.out.write_text(json.dumps({
        "version": train_snap["datasetVersion"]["label"],
        "model": "ensemble",
        "components": list(COMPONENTS),
        "weights": score_weights,
        "missing_indicator_weights": missing_weights,
        "bias": bias,
        "logistic": {"train_auc": auc, "recall_at_k": recall_log},
        "gating": {"n_params": n_params, "recall_at_k": recall_nn},
        "logistic_scores": flat_log,
        "gating_scores": flat_nn,
    }, indent=2, sort_keys=True))

    ckpt_path = out_dir / "ensemble_gating.checkpoint.pt"
    torch.save({"state_dict": gate.state_dict(), "components": list(COMPONENTS)}, ckpt_path)
    print(f"[ensemble] checkpoint → {ckpt_path}")
    print(f"[ensemble] weights+scores → {args.out}")


if __name__ == "__main__":
    main()
