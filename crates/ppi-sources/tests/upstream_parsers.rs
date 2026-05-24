//! Parser tests against the locally-cached upstream files (gitignored).
//! Skipped when caches aren't present, so a clean checkout never fails CI
//! on these — clones that want full coverage run the download scripts first.

use std::path::PathBuf;

use ppi_sources::{parse_hgnc, parse_huri};

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf()
}

#[test]
fn hgnc_parser_reads_cached_file() {
    let path = repo_root().join("data/cache/hgnc/2026-05/hgnc_complete_set.txt");
    let Ok(idx) = parse_hgnc(&path) else {
        eprintln!("skipping: HGNC cache not present");
        return;
    };
    assert!(
        idx.entries() > 30_000,
        "HGNC should have tens of thousands of approved symbols, got {}",
        idx.entries()
    );
    // Spot-check well-known mappings.
    assert!(idx.by_symbol.contains_key("SIRT1"));
    let sirt1 = &idx.by_symbol["SIRT1"];
    assert_eq!(sirt1.ensembl_gene_id.as_deref(), Some("ENSG00000096717"));
    assert!(idx.by_ensembl.contains_key("ENSG00000096717"));
    assert_eq!(idx.by_ensembl["ENSG00000096717"], "SIRT1");
    // SIR2L1 is a historical alias for SIRT1.
    assert_eq!(idx.aliases.get("SIR2L1").map(String::as_str), Some("SIRT1"));
}

#[test]
fn huri_parser_reads_cached_file() {
    let path = repo_root().join("data/cache/huri/HI-union/HI-union.tsv");
    let Ok(edges) = parse_huri(&path) else {
        eprintln!("skipping: HuRI cache not present");
        return;
    };
    assert!(
        edges.len() > 40_000,
        "HuRI HI-union has ~50K edges, got {}",
        edges.len()
    );
    // Deduplication: same edge never appears twice.
    let dedup: std::collections::HashSet<_> = edges.iter().cloned().collect();
    assert_eq!(dedup.len(), edges.len(), "edges must be deduplicated");
    // Lex-sorting: a <= b for every edge.
    for (a, b) in &edges {
        assert!(a <= b, "edges must be lex-sorted: ({a}, {b})");
    }
}

#[test]
fn merge_enriches_overlapping_edges_with_huri_source() {
    use indexmap::IndexMap;
    use ppi_schema::{
        AttributeKey, DatasetVersion, Domain, ProteinDataset, ProteinEdge, ProteinRecord,
        ProteinSource, SourceId, SourceStatus,
    };
    use ppi_sources::{enrich_with_huri, HgncIndex};

    let _ = IndexMap::<String, String>::new(); // silence unused warning if IndexMap path drifts

    fn record(sym: &str) -> ProteinRecord {
        ProteinRecord {
            symbol: sym.to_string(),
            uniprot: None,
            name: None,
            aliases: None,
            orf_ids: None,
            organism: None,
            short_description: None,
            attributes: vec![AttributeKey::Kinase],
            structure: None,
            partners: None,
            scores: None,
            sources: vec![ProteinSource {
                id: SourceId::Intact,
                status: Some(SourceStatus::Ok),
                note: None,
            }],
            external_ids: None,
            domain_relevance: None,
            first_seen: None,
            extras: None,
        }
    }

    let proteins = vec![record("SIRT1"), record("MTOR"), record("FOXO3")];
    let edges = vec![ProteinEdge {
        a: "MTOR".to_string(),
        b: "SIRT1".to_string(),
        sources: vec![SourceId::Intact],
        first_seen: None,
        orf_pairs: None,
        scores: None,
    }];

    let mut ds = ProteinDataset {
        domain: Domain::Longevity,
        dataset_version: DatasetVersion {
            label: "test@2024-12".into(),
            snapshot_date: "2024-12-01".into(),
            sources: vec![SourceId::Intact],
        },
        eval_companion: None,
        proteins,
        edges,
        attributes_vocabulary: vec![AttributeKey::Kinase],
        protein_count: 3,
        generated_at: "2024-12-01T00:00:00Z".into(),
    };

    // Hand-roll an HGNC index covering the 3 symbols.
    let mut hgnc = HgncIndex::default();
    hgnc.by_ensembl
        .insert("ENSG_MTOR".to_string(), "MTOR".to_string());
    hgnc.by_ensembl
        .insert("ENSG_SIRT1".to_string(), "SIRT1".to_string());
    hgnc.by_ensembl
        .insert("ENSG_FOXO3".to_string(), "FOXO3".to_string());
    hgnc.by_ensembl
        .insert("ENSG_UNKNOWN".to_string(), "GHOST".to_string());

    let huri_edges = vec![
        // Overlaps existing MTOR-SIRT1 → enrichment
        ("ENSG_MTOR".to_string(), "ENSG_SIRT1".to_string()),
        // New edge FOXO3-SIRT1 within universe → addition
        ("ENSG_FOXO3".to_string(), "ENSG_SIRT1".to_string()),
        // Outside universe → skipped
        ("ENSG_MTOR".to_string(), "ENSG_UNKNOWN".to_string()),
        // Unmappable ENSG → unmapped counter
        ("ENSG_UNKNOWN_2".to_string(), "ENSG_MTOR".to_string()),
    ];

    let report = enrich_with_huri(&mut ds, &huri_edges, &hgnc);
    assert_eq!(report.edges_enriched, 1);
    assert_eq!(report.edges_added, 1);
    assert_eq!(report.edges_skipped_outside_universe, 1);
    assert_eq!(report.ensembl_pairs_unmapped, 1);

    // The original MTOR-SIRT1 edge now carries both Intact and HuRI.
    let mtor_sirt1 = ds
        .edges
        .iter()
        .find(|e| e.a == "MTOR" && e.b == "SIRT1")
        .unwrap();
    assert!(mtor_sirt1.sources.contains(&SourceId::Intact));
    assert!(mtor_sirt1.sources.contains(&SourceId::Huri));

    // FOXO3-SIRT1 was added.
    assert!(ds.edges.iter().any(|e| e.a == "FOXO3" && e.b == "SIRT1"));
}
