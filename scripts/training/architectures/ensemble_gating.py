"""Ensemble-Gating — default architecture for the NN-gated ensemble.

Mixture-of-experts: an MLP gate over (scores, missing-indicators) emits
softmax weights per component, the final score is the gated weighted sum.

To swap in a new ensemble architecture:
    1. Create `architectures/ensemble_<your_name>.py`.
    2. Implement `build_gate(config, n_components, meta_dim) -> nn.Module`
       whose forward(x) takes [B, n_components + meta_dim] and emits [B] scores.
    3. `python ensemble.py --arch ensemble_<your_name>` and you're live.
"""

from __future__ import annotations

from typing import Any

import torch
import torch.nn as nn


ARCHITECTURE_ID = "ensemble-gating-v1"
DESCRIPTION = "MLP gate → softmax weights over component scores; ~1.6K params."


def default_config() -> dict[str, Any]:
    return {
        "hidden": 64,
        "nn_epochs": 500,
        "nn_lr": 1e-3,
        "neg_ratio": 3,
        "logistic_c": 1.0,
    }


class GatingNet(nn.Module):
    def __init__(self, n_components: int, meta_dim: int, hidden: int = 64):
        super().__init__()
        self.gate = nn.Sequential(
            nn.Linear(n_components + meta_dim, hidden),
            nn.GELU(),
            nn.Linear(hidden, n_components),
        )
        self.n_components = n_components

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        # x: [B, 2 * n_components] — scores followed by missing indicators.
        gate_logits = self.gate(x)
        gates = torch.softmax(gate_logits, dim=-1)
        scores = x[:, : self.n_components]
        return (gates * scores).sum(dim=-1)


def build_gate(config: dict[str, Any], n_components: int, meta_dim: int) -> GatingNet:
    return GatingNet(n_components, meta_dim, hidden=int(config.get("hidden", 64)))
