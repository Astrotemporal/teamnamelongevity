//! Hand-derived scorer tests on tiny graphs. Each pair is verified by
//! independent calculation in the test comments — if a number changes,
//! treat it as a real algorithmic drift.

use ppi_topology::{score_aa, score_candidates, score_cn, score_l3, score_ra, Adjacency, TopologyKind};

/// Triangle plus a pendant: A-B, A-C, B-C, C-D
///   deg(A) = 2, deg(B) = 2, deg(C) = 3, deg(D) = 1
fn triangle_pendant() -> Adjacency {
    Adjacency::from_edges(
        ["A", "B", "C", "D"],
        [("A", "B"), ("A", "C"), ("B", "C"), ("C", "D")],
    )
    .unwrap()
}

/// 4-node path: A - B - C - D
fn path() -> Adjacency {
    Adjacency::from_edges(
        ["A", "B", "C", "D"],
        [("A", "B"), ("B", "C"), ("C", "D")],
    )
    .unwrap()
}

fn idx(adj: &Adjacency, s: &str) -> u32 {
    adj.idx(s).expect("symbol must exist")
}

const EPS: f64 = 1e-12;

fn approx(a: f64, b: f64) {
    assert!(
        (a - b).abs() < EPS,
        "expected ~{b}, got {a} (diff {})",
        (a - b).abs()
    );
}

#[test]
fn cn_basic() {
    let g = triangle_pendant();
    let (a, b, c, d) = (idx(&g, "A"), idx(&g, "B"), idx(&g, "C"), idx(&g, "D"));

    // CN(A, B) = |{B, C} ∩ {A, C}| = |{C}| = 1
    approx(score_cn(&g, a, b), 1.0);
    // CN(A, D) = |{B, C} ∩ {C}| = 1
    approx(score_cn(&g, a, d), 1.0);
    // CN(A, A) = 0 (self-loop guard)
    approx(score_cn(&g, a, a), 0.0);
    // CN(B, D) = |{A, C} ∩ {C}| = 1
    approx(score_cn(&g, b, d), 1.0);
    // CN unaffected by direction
    approx(score_cn(&g, b, a), 1.0);
    let _ = c;
}

#[test]
fn aa_basic() {
    let g = triangle_pendant();
    let a = idx(&g, "A");
    let d = idx(&g, "D");

    // AA(A, D): shared neighbor = {C}, deg(C) = 3 → 1 / ln(3 + 1) = 1 / ln 4
    let expected = 1.0 / (4.0_f64).ln();
    approx(score_aa(&g, a, d), expected);
}

#[test]
fn ra_basic() {
    let g = triangle_pendant();
    let a = idx(&g, "A");
    let d = idx(&g, "D");

    // RA(A, D): shared neighbor = {C}, deg(C) = 3 → 1 / 3
    approx(score_ra(&g, a, d), 1.0 / 3.0);
}

#[test]
fn l3_path_graph() {
    let g = path();
    let a = idx(&g, "A");
    let d = idx(&g, "D");

    // L3(A, D): only path is A-B-C-D
    //   x = B (∈ N(A)), y = C (∈ N(D)), and B-C exists. deg(B)=deg(C)=2.
    //   sum = 1 / sqrt(2 * 2) = 0.5
    approx(score_l3(&g, a, d), 0.5);
}

#[test]
fn l3_triangle_pendant() {
    let g = triangle_pendant();
    let a = idx(&g, "A");
    let d = idx(&g, "D");

    // L3(A, D): N(A) = {B, C}.
    // For x = B (deg 2): N(B) = {A, C}. y = C (∈ N(D)). y != A, != D. ✓ → 1/sqrt(2*3)
    // For x = C (deg 3): can't continue (x == D's-only-neighbor's reverse won't apply
    //   because we need y ∈ N(D) = {C}, but y != v = D and y ∈ N(C) = {A, B, D}.
    //   Only y = C would satisfy ∈ N(D), but C is x itself — and we need y from N(x).
    //   N(x=C) = {A, B, D}. None of these are C. y must be in N(D) = {C}. So nothing.
    // → total = 1/sqrt(6)
    let expected = 1.0 / 6.0_f64.sqrt();
    approx(score_l3(&g, a, d), expected);
}

#[test]
fn min_max_normalization_applied_to_candidates() {
    let g = triangle_pendant();
    let a = idx(&g, "A");
    let cands = vec![idx(&g, "B"), idx(&g, "C"), idx(&g, "D")];

    let scored = score_candidates(&g, a, &cands, TopologyKind::Cn);
    let max = scored.iter().copied().fold(0.0_f64, f64::max);
    assert!((max - 1.0).abs() < EPS, "max should be 1.0 after normalize");
    assert!(scored.iter().all(|&s| (0.0..=1.0).contains(&s)));
}

#[test]
fn all_zero_scores_stay_zero_after_normalize() {
    // Two disconnected nodes - shared neighbors are empty.
    let g = Adjacency::from_edges(["X", "Y"], Vec::<(&str, &str)>::new()).unwrap();
    let x = idx(&g, "X");
    let y = idx(&g, "Y");
    let scored = score_candidates(&g, x, &[y], TopologyKind::Cn);
    assert_eq!(scored, vec![0.0]);
}

#[test]
fn adjacency_is_deterministic_across_input_order() {
    let g1 = Adjacency::from_edges(
        ["B", "A", "C"],
        [("B", "C"), ("A", "C"), ("A", "B")],
    )
    .unwrap();
    let g2 = Adjacency::from_edges(
        ["A", "B", "C"],
        [("A", "B"), ("A", "C"), ("B", "C")],
    )
    .unwrap();

    // Same node ordering (alphabetical)
    assert_eq!(g1.symbols(), g2.symbols());
    // Same degree sequence
    for i in 0..g1.n() {
        assert_eq!(g1.degree(i), g2.degree(i), "degree mismatch at {i}");
        assert_eq!(g1.neighbors(i), g2.neighbors(i), "neighbors mismatch at {i}");
    }
}

#[test]
fn self_loops_are_dropped() {
    let g = Adjacency::from_edges(
        ["A", "B"],
        [("A", "A"), ("A", "B"), ("B", "B")],
    )
    .unwrap();
    assert_eq!(g.edge_count(), 1);
    assert_eq!(g.degree(0), 1);
    assert_eq!(g.degree(1), 1);
}

#[test]
fn duplicate_edges_collapse() {
    let g = Adjacency::from_edges(
        ["A", "B"],
        [("A", "B"), ("B", "A"), ("A", "B")],
    )
    .unwrap();
    assert_eq!(g.edge_count(), 1);
}

#[test]
fn unknown_symbol_in_edge_errors() {
    let err = Adjacency::from_edges(["A", "B"], [("A", "C")]).unwrap_err();
    assert!(err.to_string().contains("not in the universe"));
}
