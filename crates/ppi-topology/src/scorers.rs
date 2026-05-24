//! Pairwise topology scorers + a `score_candidates` convenience that mirrors
//! the TS `topology.ts` API including its post-hoc min-max normalization.

use crate::adjacency::Adjacency;

#[inline]
fn contains_sorted(slice: &[u32], x: u32) -> bool {
    slice.binary_search(&x).is_ok()
}

pub fn score_l3(adj: &Adjacency, u: u32, v: u32) -> f64 {
    if u == v {
        return 0.0;
    }
    let nu = adj.neighbors(u);
    let nv = adj.neighbors(v);
    let mut sum = 0.0_f64;
    for &x in nu {
        if x == v {
            continue;
        }
        for &y in adj.neighbors(x) {
            if y == u || y == v {
                continue;
            }
            if !contains_sorted(nv, y) {
                continue;
            }
            let dx = adj.degree(x) as f64;
            let dy = adj.degree(y) as f64;
            sum += 1.0 / (dx * dy).sqrt();
        }
    }
    sum
}

pub fn score_cn(adj: &Adjacency, u: u32, v: u32) -> f64 {
    if u == v {
        return 0.0;
    }
    let nu = adj.neighbors(u);
    let nv = adj.neighbors(v);
    let mut s = 0.0_f64;
    for &x in nu {
        if contains_sorted(nv, x) {
            s += 1.0;
        }
    }
    s
}

pub fn score_aa(adj: &Adjacency, u: u32, v: u32) -> f64 {
    if u == v {
        return 0.0;
    }
    let nu = adj.neighbors(u);
    let nv = adj.neighbors(v);
    let mut s = 0.0_f64;
    for &x in nu {
        if contains_sorted(nv, x) {
            let d = (adj.degree(x) as f64) + 1.0;
            s += 1.0 / d.ln();
        }
    }
    s
}

pub fn score_ra(adj: &Adjacency, u: u32, v: u32) -> f64 {
    if u == v {
        return 0.0;
    }
    let nu = adj.neighbors(u);
    let nv = adj.neighbors(v);
    let mut s = 0.0_f64;
    for &x in nu {
        if contains_sorted(nv, x) {
            let d = adj.degree(x).max(1) as f64;
            s += 1.0 / d;
        }
    }
    s
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TopologyKind {
    L3,
    Cn,
    Aa,
    Ra,
}

pub fn score_one(adj: &Adjacency, u: u32, v: u32, kind: TopologyKind) -> f64 {
    match kind {
        TopologyKind::L3 => score_l3(adj, u, v),
        TopologyKind::Cn => score_cn(adj, u, v),
        TopologyKind::Aa => score_aa(adj, u, v),
        TopologyKind::Ra => score_ra(adj, u, v),
    }
}

/// Score `candidates` against `target` and min-max normalize to [0, 1].
/// Mirrors the TS `topology.ts` scoreEdges semantics exactly.
pub fn score_candidates(
    adj: &Adjacency,
    target: u32,
    candidates: &[u32],
    kind: TopologyKind,
) -> Vec<f64> {
    let mut out: Vec<f64> = candidates
        .iter()
        .map(|&c| score_one(adj, target, c, kind))
        .collect();
    min_max_normalize(&mut out);
    out
}

/// `max := max(0, max(scores))`. If `max > 0` divide each by it; otherwise leave
/// alone. Matches the TS `Math.max(0, ...out.map(...))` convention.
pub fn min_max_normalize(scores: &mut [f64]) {
    let max = scores.iter().copied().fold(0.0_f64, f64::max);
    if max > 0.0 {
        for s in scores.iter_mut() {
            *s /= max;
        }
    }
}
