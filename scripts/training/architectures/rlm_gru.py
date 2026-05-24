"""GNRE-GRU — default Graph-Neighborhood Recursive Encoder architecture.

Self features ⊕ GRU fold over top-K neighbors → projection MLP → sigmoid
dot-product head. No attention. ≤ 5M params at the default config.

Naming note: previously called "RLM-GRU" / "Recursive LM". Renamed to
"GNRE" (graph-neighborhood recursive encoder) to disambiguate from the
unrelated Zhang/Kraska/Khattab 2025 "Recursive Language Models"
(arXiv:2512.24601) — that paper is an LLM long-context decomposition
method, not what this module does. "Recursive" here is the Socher-2011-
style recursive-composition sense (folding a structured neighborhood
into a vector via a GRU). Internal id `rlm` is preserved for backwards
compat with spliced predictions JSONs + already-trained checkpoints
under data/models/rlm/.

To swap in a new GNRE architecture:
    1. Create `architectures/gnre_<your_name>.py` (or keep `rlm_*` prefix
       — the driver still recognizes both).
    2. Implement the same surface (see `architectures/__init__.py` docstring).
    3. `python rlm.py --arch <your_name>` and you're live.
"""

from __future__ import annotations

from typing import Any

import torch
import torch.nn as nn
from torch.utils.data import Dataset


ARCHITECTURE_ID = "gnre-gru-v1"
DESCRIPTION = "GNRE (graph-neighborhood recursive encoder) — GRU-folded neighborhood + sigmoid dot-product head; ~145K params at default config."
MAX_NEIGHBORS = 32


def default_config() -> dict[str, Any]:
    return {
        "embed_dim": 64,
        "hidden_dim": 128,
        "max_neighbors": MAX_NEIGHBORS,
        "epochs": 500,
        "lr": 3e-4,
        "batch_size": 512,
        "neg_ratio": 3,
    }


# ---------------------------------------------------------- model ----------

class RLM(nn.Module):
    def __init__(self, n_symbols: int, n_attrs: int, embed_dim: int = 64, hidden_dim: int = 128):
        super().__init__()
        self.sym_emb = nn.Embedding(n_symbols, embed_dim)
        self.attr_proj = nn.Linear(n_attrs, embed_dim)
        gru_in = embed_dim * 2
        self.gru = nn.GRU(gru_in, hidden_dim, batch_first=True)
        self.proj = nn.Sequential(
            nn.Linear(gru_in + hidden_dim, hidden_dim),
            nn.ReLU(),
            nn.Linear(hidden_dim, embed_dim),
        )

    def encode(self, sym_idx, attr_vec, neigh_sym, neigh_attr, mask):
        h_self = torch.cat([self.sym_emb(sym_idx), self.attr_proj(attr_vec)], dim=-1)
        n_sym_emb = self.sym_emb(neigh_sym)
        n_attr_emb = self.attr_proj(neigh_attr)
        n_seq = torch.cat([n_sym_emb, n_attr_emb], dim=-1)
        n_seq = n_seq * mask.unsqueeze(-1)
        _, h_n = self.gru(n_seq)
        h_n = h_n.squeeze(0)
        return self.proj(torch.cat([h_self, h_n], dim=-1))

    def forward(self, u_pack, v_pack):
        z_u = self.encode(*u_pack)
        z_v = self.encode(*v_pack)
        return (z_u * z_v).sum(dim=-1)


def build_model(config: dict[str, Any], n_symbols: int, n_attrs: int) -> RLM:
    return RLM(
        n_symbols=n_symbols,
        n_attrs=n_attrs,
        embed_dim=int(config.get("embed_dim", 64)),
        hidden_dim=int(config.get("hidden_dim", 128)),
    )


# ---------------------------------------------------------- dataset --------

def topk_neighbors(adj: dict[str, set[str]], deg: dict[str, int], sym: str, k: int = MAX_NEIGHBORS) -> list[str]:
    return sorted(adj.get(sym, set()), key=lambda n: -deg.get(n, 0))[:k]


class TripleDataset(Dataset):
    def __init__(
        self,
        triples,
        sym_to_idx: dict[str, int],
        attr_idx: dict[str, int],
        proteins_by_sym: dict[str, dict[str, Any]],
        adj: dict[str, set[str]],
        deg: dict[str, int],
        max_neighbors: int = MAX_NEIGHBORS,
    ):
        self.triples = triples
        self.sym_to_idx = sym_to_idx
        self.attr_idx = attr_idx
        self.proteins_by_sym = proteins_by_sym
        self.adj = adj
        self.deg = deg
        self.max_neighbors = max_neighbors

    def __len__(self) -> int:
        return len(self.triples)

    def encode_symbol(self, sym: str):
        sym_idx = self.sym_to_idx.get(sym, 0)
        attrs = self.proteins_by_sym.get(sym, {}).get("attributes", []) or []
        attr_vec = _attr_vec(attrs, self.attr_idx)
        neighbors = topk_neighbors(self.adj, self.deg, sym, self.max_neighbors)
        neigh_sym = [self.sym_to_idx.get(n, 0) for n in neighbors]
        neigh_attr = [
            _attr_vec(self.proteins_by_sym.get(n, {}).get("attributes", []) or [], self.attr_idx)
            for n in neighbors
        ]
        n_real = len(neigh_sym)
        while len(neigh_sym) < self.max_neighbors:
            neigh_sym.append(0)
            neigh_attr.append([0.0] * len(self.attr_idx))
        mask = [1.0] * n_real + [0.0] * (self.max_neighbors - n_real)
        return sym_idx, attr_vec, neigh_sym, neigh_attr, mask

    def __getitem__(self, i):
        t = self.triples[i]
        return self.encode_symbol(t.target), self.encode_symbol(t.candidate), t.label


def _attr_vec(attrs: list[str], idx: dict[str, int]) -> list[float]:
    v = [0.0] * len(idx)
    for a in attrs:
        if a in idx:
            v[idx[a]] = 1.0
    return v


def collate(batch):
    us, vs, labels = zip(*batch)

    def stack(side):
        return (
            torch.tensor([x[0] for x in side], dtype=torch.long),
            torch.tensor([x[1] for x in side], dtype=torch.float32),
            torch.tensor([x[2] for x in side], dtype=torch.long),
            torch.tensor([x[3] for x in side], dtype=torch.float32),
            torch.tensor([x[4] for x in side], dtype=torch.float32),
        )

    return stack(us), stack(vs), torch.tensor(labels, dtype=torch.float32)
