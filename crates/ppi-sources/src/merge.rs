//! Merge upstream source contributions into an existing `ProteinDataset`.
//!
//! The dataset's protein universe stays fixed (set by the seed); only edges
//! and per-edge provenance can grow. Edges from upstream sources that land
//! within the universe either:
//!   * **enrich** an existing edge (adding the new `SourceId` to its `sources[]`)
//!   * **add** a new edge (lex-sorted, source = the new `SourceId` only)
//!
//! Edges falling outside the universe are silently skipped (we don't expand
//! the universe at merge time — that's the seed's job).

use std::collections::{HashMap, HashSet};

use ppi_schema::{ProteinDataset, ProteinEdge, SourceId};

use crate::hgnc::HgncIndex;

#[derive(Debug, Default, Clone)]
pub struct EnrichmentReport {
    pub edges_added: u32,
    pub edges_enriched: u32,
    pub edges_skipped_outside_universe: u32,
    pub ensembl_pairs_unmapped: u32,
}

/// Translate HuRI Ensembl-gene-id edges to symbol-keyed edges via HGNC, then
/// merge into `dataset`. In-place mutation; returns a report so callers can
/// log / surface in the proof bundle.
pub fn enrich_with_huri(
    dataset: &mut ProteinDataset,
    huri_edges: &[(String, String)],
    hgnc: &HgncIndex,
) -> EnrichmentReport {
    let mut report = EnrichmentReport::default();

    let universe: HashSet<String> =
        dataset.proteins.iter().map(|p| p.symbol.clone()).collect();

    // Index existing edges for O(1) lookup.
    let mut by_pair: HashMap<(String, String), usize> = HashMap::new();
    for (i, e) in dataset.edges.iter().enumerate() {
        by_pair.insert((e.a.clone(), e.b.clone()), i);
    }

    for (ensg_a, ensg_b) in huri_edges {
        let sym_a = hgnc.by_ensembl.get(ensg_a);
        let sym_b = hgnc.by_ensembl.get(ensg_b);
        let (Some(a), Some(b)) = (sym_a, sym_b) else {
            report.ensembl_pairs_unmapped += 1;
            continue;
        };

        if !universe.contains(a) || !universe.contains(b) {
            report.edges_skipped_outside_universe += 1;
            continue;
        }
        if a == b {
            continue;
        }

        let (a, b) = if a <= b {
            (a.clone(), b.clone())
        } else {
            (b.clone(), a.clone())
        };

        match by_pair.get(&(a.clone(), b.clone())) {
            Some(&idx) => {
                if !dataset.edges[idx].sources.contains(&SourceId::Huri) {
                    dataset.edges[idx].sources.push(SourceId::Huri);
                    report.edges_enriched += 1;
                }
            }
            None => {
                let new_edge = ProteinEdge {
                    a: a.clone(),
                    b: b.clone(),
                    sources: vec![SourceId::Huri],
                    first_seen: Some(dataset.dataset_version.snapshot_date.clone()),
                    orf_pairs: None,
                    scores: None,
                };
                by_pair.insert((a, b), dataset.edges.len());
                dataset.edges.push(new_edge);
                report.edges_added += 1;
            }
        }
    }

    // Re-sort + dedupe sources within each edge for determinism.
    for e in dataset.edges.iter_mut() {
        e.sources.sort_by_key(|s| serde_json::to_string(s).unwrap_or_default());
        e.sources.dedup();
    }
    dataset.edges.sort_by(|x, y| {
        (x.a.as_str(), x.b.as_str()).cmp(&(y.a.as_str(), y.b.as_str()))
    });

    report
}
