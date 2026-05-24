"""GFlowNet-MLP — default architecture for the trajectory-balance GFlowNet.

Forward / backward policies are tiny MLPs over `(node-degree, attribute
multi-hot, recipe-coherence)` features. Trajectory state is a bag-of-nodes
multi-hot. ~11K params at default config.

Paper-to-code mapping (so the citations on /methods stay literal, not
decorative):

  * **Bengio et al. 2021** — "GFlowNet Foundations" (NeurIPS) —
    arXiv:2106.04399. Establishes the generative flow network formulation:
    forward + backward policies P_F / P_B over a DAG of state additions,
    trained so the marginal sampling distribution is proportional to the
    terminal reward. Our `PolicyMLP` (forward + backward instances built by
    `build_policies`) and the rollout convention in `rollout()`
    (incrementally grow a subgraph by sampling actions from P_F) come
    directly from this formulation.

  * **Malkin et al. 2022** — "Trajectory Balance: Improved credit
    assignment in GFlowNets" (NeurIPS) — arXiv:2201.13259. Replaces
    Bengio's detailed-balance objective with the per-trajectory loss
    `(log Z + Σ log P_F − Σ log P_B − log R)²` — implemented verbatim in
    `trajectory_balance_loss()` below. The trainable `log_Z` partition
    function is passed in by the training driver.

Reward `_reward()` is task-specific to PPI subgraph rooting (mean-L3 ·
attribute-coherence · density mixture); this is the user-supplied reward
function the GFlowNet machinery learns to match — not part of either
paper, but the *shape* the papers expect (positive real-valued, returned
once at terminal state).

To swap in a new GFlowNet architecture:
    1. Create `architectures/gflownet_<your_name>.py`.
    2. Match the surface used by `gflownet.py` (build_policies + rollout +
       state_features + valid_actions + reward).
    3. `python gflownet.py --arch gflownet_<your_name>` and you're live.
"""

from __future__ import annotations

import math
import random
from typing import Any

import torch
import torch.nn as nn
import torch.nn.functional as F


ARCHITECTURE_ID = "gflownet-mlp-v1"
DESCRIPTION = "MLP forward/backward policies over bag-of-symbols state + TB loss."

STOP_TOKEN = "__STOP__"


def default_config() -> dict[str, Any]:
    return {
        "policy_hidden": 64,
        "k_max": 8,
        "epochs": 1000,
        "lr": 1e-3,
        "trajectories": 64,
        "reward_weights": [1.0, 0.5, 0.5],  # mean_l3, attr_coherence, density
    }


class PolicyMLP(nn.Module):
    def __init__(self, in_dim: int, hidden: int = 64):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(in_dim, hidden),
            nn.GELU(),
            nn.Linear(hidden, hidden),
            nn.GELU(),
            nn.Linear(hidden, 1),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net(x).squeeze(-1)


def build_policies(config: dict[str, Any], in_dim: int):
    hidden = int(config.get("policy_hidden", 64))
    return PolicyMLP(in_dim, hidden), PolicyMLP(in_dim, hidden)


def state_features(
    subgraph: set[str],
    candidate: str,
    deg: dict[str, int],
    proteins_by_sym: dict[str, dict[str, Any]],
    attr_idx: dict[str, int],
    recipe_filter: set[str],
) -> list[float]:
    cand_deg = deg.get(candidate, 0)
    sub_size = len(subgraph)
    cand_attrs = set(proteins_by_sym.get(candidate, {}).get("attributes", []) or [])
    attr_vec = [0.0] * len(attr_idx)
    for a in cand_attrs:
        if a in attr_idx:
            attr_vec[attr_idx[a]] = 1.0
    in_recipe = 1.0 if (cand_attrs & recipe_filter) else 0.0
    return [
        math.log1p(cand_deg),
        math.log1p(sub_size),
        float(candidate in subgraph),
        in_recipe,
        *attr_vec,
    ]


def valid_actions(subgraph: set[str], adj: dict[str, set[str]]) -> list[str]:
    cands: set[str] = set()
    for u in subgraph:
        cands.update(adj.get(u, set()))
    cands -= subgraph
    return sorted(cands)


def rollout(
    target: str,
    proteins_by_sym: dict[str, dict[str, Any]],
    adj: dict[str, set[str]],
    deg: dict[str, int],
    edges: list[dict[str, Any]],
    forward_pi: PolicyMLP,
    backward_pi: PolicyMLP,
    attr_idx: dict[str, int],
    recipe_filter: set[str],
    device: torch.device,
    k_max: int = 8,
    reward_weights: tuple[float, float, float] = (1.0, 0.5, 0.5),
):
    """Sample one forward trajectory under the current policy."""
    sg = {target}
    log_pf, log_pb = [], []
    while True:
        cands = valid_actions(sg, adj)
        if not cands or len(sg) >= k_max:
            break
        actions = cands + [STOP_TOKEN]
        feats = []
        for c in actions:
            if c == STOP_TOKEN:
                feats.append([math.log1p(0), math.log1p(len(sg)), 0.0, 0.0] + [0.0] * len(attr_idx))
            else:
                feats.append(state_features(sg, c, deg, proteins_by_sym, attr_idx, recipe_filter))
        x = torch.tensor(feats, dtype=torch.float32, device=device)
        logits = forward_pi(x)
        probs = F.softmax(logits, dim=0)
        action_idx = int(torch.multinomial(probs, 1).item())
        log_pf.append(torch.log(probs[action_idx] + 1e-12))
        chosen = actions[action_idx]
        if chosen == STOP_TOKEN:
            break
        sg_new = sg | {chosen}
        removable = sorted(s for s in sg_new if s != target)
        if removable:
            feats_b = [
                state_features(sg_new - {r}, r, deg, proteins_by_sym, attr_idx, recipe_filter)
                for r in removable
            ]
            xb = torch.tensor(feats_b, dtype=torch.float32, device=device)
            logits_b = backward_pi(xb)
            probs_b = F.softmax(logits_b, dim=0)
            idx_chosen = removable.index(chosen)
            log_pb.append(torch.log(probs_b[idx_chosen] + 1e-12))
        sg = sg_new

    r = _reward(sg, edges, proteins_by_sym, recipe_filter, reward_weights)
    return sg, log_pf, log_pb, r


def _reward(
    subgraph: set[str],
    edges: list[dict[str, Any]],
    proteins_by_sym: dict[str, dict[str, Any]],
    recipe_filter: set[str],
    weights: tuple[float, float, float],
) -> float:
    eset = {
        tuple(sorted((e["a"], e["b"])))
        for e in edges
        if e["a"] in subgraph and e["b"] in subgraph
    }
    if not eset:
        return 1e-6 + math.exp(0.0)
    total_l3, n_l3 = 0.0, 0
    for e in edges:
        pair = tuple(sorted((e["a"], e["b"])))
        if pair in eset:
            l3 = (e.get("scores") or {}).get("l3")
            if l3 is not None:
                total_l3 += float(l3)
                n_l3 += 1
    mean_l3 = total_l3 / max(1, n_l3)

    union_attrs: set[str] = set()
    for s in subgraph:
        union_attrs.update(proteins_by_sym.get(s, {}).get("attributes", []) or [])
    coh = (
        len(union_attrs & recipe_filter) / float(len(union_attrs | recipe_filter))
        if union_attrs and recipe_filter
        else 0.0
    )

    n = len(subgraph)
    density = (2.0 * len(eset)) / (n * (n - 1)) if n > 1 else 0.0

    w1, w2, w3 = weights
    return math.exp(w1 * mean_l3 + w2 * coh + w3 * density) + 1e-6


def trajectory_balance_loss(
    log_Z: torch.Tensor,
    log_pf_steps: list[torch.Tensor],
    log_pb_steps: list[torch.Tensor],
    reward_val: float,
) -> torch.Tensor:
    """Malkin et al. 2022 (arXiv:2201.13259) Trajectory Balance objective.

    Loss = (log Z + Σ_t log P_F(s_t→s_{t+1}) − Σ_t log P_B(s_{t+1}→s_t) − log R(x))²

    Squaring penalises both over- and under-flow in either direction;
    `log_Z` is a learned scalar partition-function estimate trained jointly.
    """
    sum_pf = (
        torch.stack(log_pf_steps).sum() if log_pf_steps else torch.tensor(0.0, device=log_Z.device)
    )
    sum_pb = (
        torch.stack(log_pb_steps).sum() if log_pb_steps else torch.tensor(0.0, device=log_Z.device)
    )
    log_R = torch.tensor(math.log(reward_val), dtype=torch.float32, device=log_Z.device)
    inner = log_Z + sum_pf - sum_pb - log_R
    return inner.pow(2)


# Shared RNG helper so config-controlled seeding flows through.
def make_rng(seed: int) -> random.Random:
    return random.Random(seed)
