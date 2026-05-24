//! `ppi-topology` — link-prediction scorers on CSR adjacency.
//!
//! Mirrors the algorithms in `src/lib/models/topology.ts`:
//! - `L3(u, v) = Σ over length-3 paths u-x-y-v of 1 / sqrt(deg(x) · deg(y))`
//! - `CN(u, v) = |N(u) ∩ N(v)|`
//! - `AA(u, v) = Σ_{x ∈ N(u) ∩ N(v)} 1 / ln(deg(x) + 1)`
//! - `RA(u, v) = Σ_{x ∈ N(u) ∩ N(v)} 1 / deg(x)`
//!
//! `score_candidates` min-max normalizes the returned vector to [0, 1] —
//! same convention as the TS implementation so cross-platform parity holds.

pub mod adjacency;
pub mod scorers;

pub use adjacency::{Adjacency, BuildError};
pub use scorers::{
    min_max_normalize, score_aa, score_candidates, score_cn, score_l3, score_one, score_ra,
    TopologyKind,
};
