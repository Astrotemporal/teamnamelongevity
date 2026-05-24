"""Shared utilities for the offline training scripts.

Convention: every script in this directory imports `common`, picks a torch
device via `pick_device()`, loads snapshots via `load_snapshot()`, and emits
its scores into `data/models/<name>/<filename>.json`.
"""
from __future__ import annotations

import json
import math
import os
import random
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable


REPO_ROOT = Path(__file__).resolve().parent.parent.parent


# ---------------------------------------------------------------- device --

def pick_device() -> "torch.device":
    """Prefer MPS (Apple Silicon) → CUDA → CPU. Fall back gracefully when
    a particular backend isn't available."""
    import torch

    if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        # Enable CPU fallback so unsupported ops don't kill the run.
        os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
        return torch.device("mps")
    if torch.cuda.is_available():
        return torch.device("cuda")
    return torch.device("cpu")


def device_name(device: "torch.device") -> str:
    import torch
    if device.type == "mps":
        return "Apple Silicon (Metal Performance Shaders)"
    if device.type == "cuda":
        return f"CUDA: {torch.cuda.get_device_name(device)}"
    return "CPU"


# ----------------------------------------------------------- snapshot IO --

def load_snapshot(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text())


def build_adjacency(edges: Iterable[dict[str, Any]]) -> dict[str, set[str]]:
    adj: dict[str, set[str]] = {}
    for e in edges:
        adj.setdefault(e["a"], set()).add(e["b"])
        adj.setdefault(e["b"], set()).add(e["a"])
    return adj


def degree_map(adj: dict[str, set[str]], symbols: Iterable[str]) -> dict[str, int]:
    return {s: len(adj.get(s, set())) for s in symbols}


# ----------------------------------------------------- attribute vocab idx --

def attribute_vocab(snap: dict[str, Any]) -> list[str]:
    return list(snap.get("attributesVocabulary", []))


def attribute_index(vocab: list[str]) -> dict[str, int]:
    return {a: i for i, a in enumerate(vocab)}


def attribute_vector(attrs: list[str], idx: dict[str, int]) -> list[float]:
    v = [0.0] * len(idx)
    for a in attrs:
        if a in idx:
            v[idx[a]] = 1.0
    return v


# ----------------------------------------------- (target, candidate) sets --

@dataclass
class Triple:
    """A training example for any edge-scoring model."""
    target: str
    candidate: str
    label: int  # 1 = known edge, 0 = degree-matched negative


def sample_triples(
    proteins: list[dict[str, Any]],
    edges: list[dict[str, Any]],
    neg_ratio: int = 3,
    seed: int = 42,
) -> list[Triple]:
    """Mirror the recipe in docs/training/rlm.md — for each positive (u, v)
    draw `neg_ratio` non-neighbors of u with degree closest to deg(v)."""
    rng = random.Random(seed)
    adj = build_adjacency(edges)
    symbols = [p["symbol"] for p in proteins]
    deg = degree_map(adj, symbols)

    out: list[Triple] = []
    for e in edges:
        u, v = e["a"], e["b"]
        out.append(Triple(u, v, 1))

        d_v = deg.get(v, 1)
        non_neigh = [s for s in symbols if s != u and s not in adj.get(u, set())]
        non_neigh.sort(key=lambda s: abs(deg.get(s, 0) - d_v))
        pool = non_neigh[: max(neg_ratio * 8, neg_ratio)]
        for neg in rng.sample(pool, min(neg_ratio, len(pool))):
            out.append(Triple(u, neg, 0))

    rng.shuffle(out)
    return out


# -------------------------------------------------------- evaluation @ K --

def recall_at_k(
    target_scores: dict[str, dict[str, float]],
    ground_truth: dict[str, set[str]],
    ks: tuple[int, ...] = (10, 25, 50, 100),
) -> dict[int, float | None]:
    """For each target with at least one ground-truth partner, compute the
    fraction of partners ranked in the top-K. Average across targets.

    Returns `None` (→ JSON null) for every K when there is no overlap between
    ground truth and the score map — avoids `NaN` literals in the emitted
    JSON, which the strict-JSON Rust consumer rejects.
    """
    out = {k: 0.0 for k in ks}
    n = 0
    for target, partners in ground_truth.items():
        if not partners:
            continue
        scores = target_scores.get(target, {})
        if not scores:
            continue
        ranked = sorted(scores.items(), key=lambda x: -x[1])
        n += 1
        for k in ks:
            top = {s for s, _ in ranked[:k]}
            out[k] += len(top & partners) / max(1, len(partners))
    if n == 0:
        return {k: None for k in ks}
    return {k: out[k] / n for k in ks}


# ----------------------------------------------------- output path helper --

def model_output_dir(name: str) -> Path:
    p = REPO_ROOT / "data" / "models" / name
    p.mkdir(parents=True, exist_ok=True)
    return p


# -------------------------------------------------------- seed everything --

def seed_everything(seed: int = 42) -> None:
    random.seed(seed)
    try:
        import numpy as np
        np.random.seed(seed)
    except ImportError:
        pass
    try:
        import torch
        torch.manual_seed(seed)
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(seed)
    except ImportError:
        pass


# ---------------------------------------------------------------- logging --

def banner(name: str, *, device: "torch.device | None" = None, **kv) -> None:
    parts = [f"[{name}]"]
    if device is not None:
        parts.append(f"device={device_name(device)}")
    for k, v in kv.items():
        parts.append(f"{k}={v}")
    print(" ".join(parts), file=sys.stderr)


def progress_iter(it, desc: str, total: int | None = None):
    """Wrap with tqdm if available, otherwise return the iterator as-is."""
    try:
        from tqdm import tqdm  # type: ignore
        return tqdm(it, desc=desc, total=total, dynamic_ncols=True)
    except ImportError:
        return it


# --------------------------- composite math helpers used by GFlowNet/etc --

def mean_l3_of_edges(edges: list[dict[str, Any]], in_set: set[tuple[str, str]]) -> float:
    if not in_set:
        return 0.0
    total, n = 0.0, 0
    for e in edges:
        pair = tuple(sorted((e["a"], e["b"])))
        if pair in in_set:
            l3 = (e.get("scores") or {}).get("l3")
            if l3 is not None:
                total += float(l3)
                n += 1
    return total / max(1, n)


def density(num_nodes: int, num_edges: int) -> float:
    if num_nodes <= 1:
        return 0.0
    return (2.0 * num_edges) / (num_nodes * (num_nodes - 1))


def attribute_coherence(
    proteins_in_set: list[dict[str, Any]],
    recipe_filter: set[str],
) -> float:
    if not proteins_in_set or not recipe_filter:
        return 0.0
    union: set[str] = set()
    for p in proteins_in_set:
        union.update(p.get("attributes", []))
    if not union:
        return 0.0
    inter = len(union & recipe_filter)
    return inter / float(len(union | recipe_filter))
