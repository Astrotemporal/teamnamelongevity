"""Train an edge-scoring model from the GNRE family.

GNRE = graph-neighborhood recursive encoder (renamed from "RLM" / "recursive
LM" to disambiguate from the unrelated Zhang/Kraska/Khattab 2025 long-
context decomposition paper that shares the acronym). Filename + internal
class name + Makefile target stay as `rlm` for backwards compat with
shipped checkpoints and predictions JSONs.

The model architecture is pluggable — pass `--arch <name>` where `<name>` is
the filename (without `.py`) of a module under `architectures/`. The default
is `rlm_gru` (GRU-folded neighborhood; see `architectures/rlm_gru.py`). To
add a new architecture, drop a new module that exposes the same surface
documented in `architectures/__init__.py`.

Hardware: MPS → CUDA → CPU autodetect.

Usage:
    python scripts/training/rlm.py \
        --train src/data/proteins.longevity.v2024-06-train.json \
        --eval  src/data/proteins.longevity.v2024-12-eval.json  \
        --recipes src/data/recipes.json \
        --out data/models/rlm/scores.rlm.longevity@2024-06.json \
        [--arch rlm_gru] [--override embed_dim=128 hidden_dim=256 lr=1e-4]
"""
from __future__ import annotations

import argparse
import importlib
import json
import math
import sys
from pathlib import Path
from typing import Any

import torch
import torch.nn as nn
from torch.utils.data import DataLoader

sys.path.insert(0, str(Path(__file__).parent))

from common import (  # noqa: E402
    attribute_index,
    attribute_vector,
    attribute_vocab,
    banner,
    build_adjacency,
    degree_map,
    load_snapshot,
    pick_device,
    progress_iter,
    recall_at_k,
    sample_triples,
    seed_everything,
)


def load_architecture(name: str):
    return importlib.import_module(f"architectures.{name}")


def parse_overrides(items: list[str] | None) -> dict[str, Any]:
    """`--override key=value key2=value2` → {"key": parsed, ...}."""
    if not items:
        return {}
    out: dict[str, Any] = {}
    for kv in items:
        if "=" not in kv:
            continue
        k, v = kv.split("=", 1)
        # Try int, then float, else string.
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


@torch.no_grad()
def score_all_pairs(
    arch,
    model: nn.Module,
    symbols: list[str],
    sym_to_idx: dict[str, int],
    attr_idx: dict[str, int],
    proteins_by_sym: dict[str, dict[str, Any]],
    adj: dict[str, set[str]],
    deg: dict[str, int],
    device: torch.device,
) -> dict[str, dict[str, float]]:
    """Emit p(u, v) for every (target, candidate) where candidate ∉ N(u)."""
    model.eval()

    def encode_one(sym: str):
        attrs = proteins_by_sym.get(sym, {}).get("attributes", []) or []
        attr_vec = attribute_vector(list(attrs), attr_idx)
        neighbors = arch.topk_neighbors(adj, deg, sym, arch.MAX_NEIGHBORS)
        neigh_sym = [sym_to_idx.get(n, 0) for n in neighbors]
        neigh_attr = [
            attribute_vector(proteins_by_sym.get(n, {}).get("attributes", []) or [], attr_idx)
            for n in neighbors
        ]
        n_real = len(neigh_sym)
        while len(neigh_sym) < arch.MAX_NEIGHBORS:
            neigh_sym.append(0)
            neigh_attr.append([0.0] * len(attr_idx))
        mask = [1.0] * n_real + [0.0] * (arch.MAX_NEIGHBORS - n_real)
        return (
            torch.tensor(sym_to_idx.get(sym, 0), dtype=torch.long, device=device).unsqueeze(0),
            torch.tensor(attr_vec, dtype=torch.float32, device=device).unsqueeze(0),
            torch.tensor(neigh_sym, dtype=torch.long, device=device).unsqueeze(0),
            torch.tensor(neigh_attr, dtype=torch.float32, device=device).unsqueeze(0),
            torch.tensor(mask, dtype=torch.float32, device=device).unsqueeze(0),
        )

    encodings = {s: model.encode(*encode_one(s)).squeeze(0) for s in symbols}

    out: dict[str, dict[str, float]] = {}
    for u in symbols:
        u_emb = encodings[u]
        scores: dict[str, float] = {}
        for v in symbols:
            if v == u or v in adj.get(u, set()):
                continue
            logit = (u_emb * encodings[v]).sum().item()
            scores[v] = 1.0 / (1.0 + math.exp(-logit))
        out[u] = scores
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--train", required=True, type=Path)
    ap.add_argument("--eval", required=True, type=Path)
    ap.add_argument("--recipes", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--arch", default="rlm_gru", help="architecture module name under architectures/")
    ap.add_argument("--epochs", type=int, default=None, help="override config.epochs")
    ap.add_argument("--lr", type=float, default=None, help="override config.lr")
    ap.add_argument("--batch-size", type=int, default=None, help="override config.batch_size")
    ap.add_argument("--neg-ratio", type=int, default=None, help="override config.neg_ratio")
    ap.add_argument(
        "--override",
        nargs="*",
        default=[],
        help="arbitrary config overrides as key=value (e.g. embed_dim=128)",
    )
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    seed_everything(args.seed)
    device = pick_device()

    arch = load_architecture(args.arch)
    config = arch.default_config()
    config.update(parse_overrides(args.override))
    # Flag-level overrides take precedence over --override.
    if args.epochs is not None:
        config["epochs"] = args.epochs
    if args.lr is not None:
        config["lr"] = args.lr
    if args.batch_size is not None:
        config["batch_size"] = args.batch_size
    if args.neg_ratio is not None:
        config["neg_ratio"] = args.neg_ratio

    banner(
        "rlm",
        device=device,
        arch=arch.ARCHITECTURE_ID,
        epochs=config["epochs"],
        lr=config["lr"],
        batch_size=config["batch_size"],
    )
    print(f"[rlm] arch: {arch.ARCHITECTURE_ID} — {arch.DESCRIPTION}")

    train_snap = load_snapshot(args.train)
    eval_snap = load_snapshot(args.eval)
    _ = json.loads(args.recipes.read_text())  # recipe-conditioned eval is v2

    proteins = train_snap["proteins"]
    proteins_by_sym = {p["symbol"]: p for p in proteins}
    symbols = sorted(proteins_by_sym.keys())
    sym_to_idx = {s: i + 1 for i, s in enumerate(symbols)}
    vocab = attribute_vocab(train_snap)
    attr_idx = attribute_index(vocab)

    adj = build_adjacency(train_snap["edges"])
    deg = degree_map(adj, symbols)
    triples = sample_triples(proteins, train_snap["edges"], neg_ratio=config["neg_ratio"], seed=args.seed)

    ds = arch.TripleDataset(triples, sym_to_idx, attr_idx, proteins_by_sym, adj, deg, max_neighbors=arch.MAX_NEIGHBORS)
    loader = DataLoader(ds, batch_size=min(config["batch_size"], max(1, len(ds))), shuffle=True, collate_fn=arch.collate)

    model = arch.build_model(config, n_symbols=len(symbols) + 1, n_attrs=max(1, len(vocab))).to(device)
    n_params = sum(p.numel() for p in model.parameters())
    print(f"[rlm] model params: {n_params:,}")

    optim = torch.optim.AdamW(model.parameters(), lr=config["lr"])
    bce = nn.BCEWithLogitsLoss()

    for epoch in progress_iter(range(config["epochs"]), desc="rlm epoch", total=config["epochs"]):
        model.train()
        total_loss, n_batches = 0.0, 0
        for (u_pack, v_pack, y) in loader:
            u_pack = tuple(t.to(device) for t in u_pack)
            v_pack = tuple(t.to(device) for t in v_pack)
            y = y.to(device)
            logits = model(u_pack, v_pack)
            loss = bce(logits, y)
            optim.zero_grad()
            loss.backward()
            optim.step()
            total_loss += loss.item()
            n_batches += 1
        if (epoch + 1) % max(1, config["epochs"] // 10) == 0:
            print(f"[rlm] epoch {epoch + 1}/{config['epochs']}  loss={total_loss / max(1, n_batches):.4f}")

    # Eval against held-out
    eval_proteins_by_sym = {p["symbol"]: p for p in eval_snap["proteins"]}
    eval_adj = build_adjacency(eval_snap["edges"])
    eval_symbols = sorted(eval_proteins_by_sym.keys())
    eval_deg = degree_map(eval_adj, eval_symbols)
    target_scores = score_all_pairs(
        arch, model, eval_symbols, sym_to_idx, attr_idx, eval_proteins_by_sym, eval_adj, eval_deg, device
    )

    train_pair_set = {tuple(sorted((e["a"], e["b"]))) for e in train_snap["edges"]}
    eval_pair_set = {tuple(sorted((e["a"], e["b"]))) for e in eval_snap["edges"]}
    held_out = eval_pair_set - train_pair_set
    ground_truth: dict[str, set[str]] = {}
    for a, b in held_out:
        ground_truth.setdefault(a, set()).add(b)
        ground_truth.setdefault(b, set()).add(a)
    recall = recall_at_k(target_scores, ground_truth)
    print(f"[rlm] held-out recovery@K (n_held_out_edges={len(held_out)}): {recall}")

    args.out.parent.mkdir(parents=True, exist_ok=True)
    flat = {f"{u}__{c}": s for u, cs in target_scores.items() for c, s in cs.items()}
    args.out.write_text(json.dumps({
        "version": train_snap["datasetVersion"]["label"],
        "model": "rlm",
        "architecture": arch.ARCHITECTURE_ID,
        "architectureDescription": arch.DESCRIPTION,
        "config": config,
        "n_params": n_params,
        "recall_at_k": recall,
        "scores": flat,
    }, indent=2, sort_keys=True))

    ckpt_path = args.out.parent / "rlm.checkpoint.pt"
    torch.save({
        "state_dict": model.state_dict(),
        "sym_to_idx": sym_to_idx,
        "attr_idx": attr_idx,
        "vocab": vocab,
        "config": config,
        "architecture": arch.ARCHITECTURE_ID,
    }, ckpt_path)

    print(f"[rlm] checkpoint → {ckpt_path}")
    print(f"[rlm] scores     → {args.out}")
    print(f"[rlm] {len(flat)} (target, candidate) pairs scored")


if __name__ == "__main__":
    main()
