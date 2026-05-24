"""Train a GFlowNet edge-scoring model with pluggable policy architecture.

Default arch (`gflownet_mlp`) ships forward/backward MLP policies + trajectory-
balance loss. Drop a new `architectures/gflownet_<name>.py` to swap in a
different policy family — see `architectures/__init__.py` for the contract.

Hardware: MPS → CUDA → CPU autodetect.

Usage:
    python scripts/training/gflownet.py \
        --train src/data/proteins.longevity.v2024-06-train.json \
        --eval  src/data/proteins.longevity.v2024-12-eval.json \
        --recipes src/data/recipes.json \
        --out data/models/gflownet/scores.gflownet.longevity@2024-06.json \
        [--arch gflownet_mlp] [--override k_max=12 trajectories=128]
"""
from __future__ import annotations

import argparse
import importlib
import json
import sys
from pathlib import Path
from typing import Any

import torch
import torch.nn as nn

sys.path.insert(0, str(Path(__file__).parent))

from common import (  # noqa: E402
    attribute_index,
    attribute_vocab,
    banner,
    build_adjacency,
    degree_map,
    load_snapshot,
    pick_device,
    progress_iter,
    recall_at_k,
    seed_everything,
)


def load_architecture(name: str):
    return importlib.import_module(f"architectures.{name}")


def parse_overrides(items: list[str] | None) -> dict[str, Any]:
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
    ap.add_argument("--recipes", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--arch", default="gflownet_mlp")
    ap.add_argument("--epochs", type=int, default=None)
    ap.add_argument("--lr", type=float, default=None)
    ap.add_argument("--trajectories", type=int, default=None, help="K per target per epoch")
    ap.add_argument("--k-max", type=int, default=None, help="max subgraph size")
    ap.add_argument("--override", nargs="*", default=[])
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    seed_everything(args.seed)
    device = pick_device()

    arch = load_architecture(args.arch)
    config = arch.default_config()
    config.update(parse_overrides(args.override))
    if args.epochs is not None:
        config["epochs"] = args.epochs
    if args.lr is not None:
        config["lr"] = args.lr
    if args.trajectories is not None:
        config["trajectories"] = args.trajectories
    if args.k_max is not None:
        config["k_max"] = args.k_max

    banner(
        "gflownet",
        device=device,
        arch=arch.ARCHITECTURE_ID,
        epochs=config["epochs"],
        K=config["trajectories"],
        k_max=config["k_max"],
    )
    print(f"[gflownet] arch: {arch.ARCHITECTURE_ID} — {arch.DESCRIPTION}")

    train_snap = load_snapshot(args.train)
    eval_snap = load_snapshot(args.eval)
    recipes = json.loads(args.recipes.read_text())["recipes"]

    proteins_by_sym = {p["symbol"]: p for p in train_snap["proteins"]}
    symbols = sorted(proteins_by_sym.keys())
    vocab = attribute_vocab(train_snap)
    attr_idx = attribute_index(vocab)
    adj = build_adjacency(train_snap["edges"])
    deg = degree_map(adj, symbols)
    edges = train_snap["edges"]

    recipe_targets: list[tuple[str, set[str]]] = []
    for r in recipes:
        rf = set(r.get("attributeFilter", []))
        for t in r["targets"]:
            sym = t["symbol"]
            if sym in proteins_by_sym:
                recipe_targets.append((sym, rf))
    if not recipe_targets:
        recipe_targets = [(s, set()) for s in symbols]

    in_dim = 4 + len(attr_idx)
    forward_pi, backward_pi = arch.build_policies(config, in_dim)
    forward_pi.to(device)
    backward_pi.to(device)
    log_Z = nn.Parameter(torch.zeros(1, device=device))

    params = list(forward_pi.parameters()) + list(backward_pi.parameters()) + [log_Z]
    n_params = sum(p.numel() for p in params)
    print(f"[gflownet] policy params: {n_params:,}")
    optim = torch.optim.AdamW(params, lr=config["lr"])

    rng = arch.make_rng(args.seed)
    reward_weights = tuple(config.get("reward_weights", (1.0, 0.5, 0.5)))

    for epoch in progress_iter(range(config["epochs"]), desc="gflownet epoch", total=config["epochs"]):
        forward_pi.train()
        backward_pi.train()
        total_loss, n_traj = 0.0, 0
        rng.shuffle(recipe_targets)
        for target, recipe_filter in recipe_targets:
            for _ in range(config["trajectories"] // max(1, len(recipe_targets)) + 1):
                sg, log_pf, log_pb, r = arch.rollout(
                    target,
                    proteins_by_sym,
                    adj,
                    deg,
                    edges,
                    forward_pi,
                    backward_pi,
                    attr_idx,
                    recipe_filter,
                    device,
                    k_max=config["k_max"],
                    reward_weights=reward_weights,
                )
                if not log_pf:
                    continue
                loss = arch.trajectory_balance_loss(log_Z, log_pf, log_pb, r)
                optim.zero_grad()
                loss.backward()
                optim.step()
                total_loss += float(loss.item())
                n_traj += 1
        if (epoch + 1) % max(1, config["epochs"] // 10) == 0:
            print(
                f"[gflownet] epoch {epoch + 1}/{config['epochs']}  "
                f"mean_loss={total_loss / max(1, n_traj):.4f}  log_Z={log_Z.item():.3f}"
            )

    # Inference
    forward_pi.eval()
    backward_pi.eval()
    target_scores: dict[str, dict[str, float]] = {}
    evidence: dict[str, dict[str, dict[str, Any]]] = {}
    eval_adj = build_adjacency(eval_snap["edges"])

    with torch.no_grad():
        for target, recipe_filter in recipe_targets:
            counts: dict[str, float] = {}
            best_subgraph: dict[str, tuple[float, list[str]]] = {}
            for _ in range(config["trajectories"]):
                sg, _, _, r = arch.rollout(
                    target,
                    proteins_by_sym,
                    adj,
                    deg,
                    edges,
                    forward_pi,
                    backward_pi,
                    attr_idx,
                    recipe_filter,
                    device,
                    k_max=config["k_max"],
                    reward_weights=reward_weights,
                )
                for c in sg:
                    if c == target:
                        continue
                    counts[c] = counts.get(c, 0.0) + r
                    prev = best_subgraph.get(c)
                    if prev is None or r > prev[0]:
                        best_subgraph[c] = (r, sorted(sg))
            z = sum(counts.values()) or 1.0
            target_scores[target] = {
                c: v / z
                for c, v in counts.items()
                if c not in eval_adj.get(target, set()) or True
            }
            evidence[target] = {
                c: {"flow": best_subgraph[c][0], "subgraph": best_subgraph[c][1]}
                for c in best_subgraph
            }

    train_pair_set = {tuple(sorted((e["a"], e["b"]))) for e in train_snap["edges"]}
    eval_pair_set = {tuple(sorted((e["a"], e["b"]))) for e in eval_snap["edges"]}
    held_out = eval_pair_set - train_pair_set
    ground_truth: dict[str, set[str]] = {}
    for a, b in held_out:
        ground_truth.setdefault(a, set()).add(b)
        ground_truth.setdefault(b, set()).add(a)
    recall = recall_at_k(target_scores, ground_truth)
    print(f"[gflownet] held-out recovery@K (n_held_out_edges={len(held_out)}): {recall}")

    args.out.parent.mkdir(parents=True, exist_ok=True)
    flat = {f"{u}__{c}": s for u, cs in target_scores.items() for c, s in cs.items()}
    args.out.write_text(json.dumps({
        "version": train_snap["datasetVersion"]["label"],
        "model": "gflownet",
        "architecture": arch.ARCHITECTURE_ID,
        "architectureDescription": arch.DESCRIPTION,
        "config": config,
        "n_params": n_params,
        "recall_at_k": recall,
        "scores": flat,
        "evidence": evidence,
    }, indent=2, sort_keys=True))

    ckpt_path = args.out.parent / "gflownet.checkpoint.pt"
    torch.save({
        "forward_state_dict": forward_pi.state_dict(),
        "backward_state_dict": backward_pi.state_dict(),
        "log_Z": log_Z.detach().cpu(),
        "config": config,
        "architecture": arch.ARCHITECTURE_ID,
    }, ckpt_path)

    print(f"[gflownet] checkpoint → {ckpt_path}")
    print(f"[gflownet] scores     → {args.out}")
    print(f"[gflownet] {len(flat)} (target, candidate) pairs scored")


if __name__ == "__main__":
    main()
