//! Each invariant gets a positive case (passes) and a negative case (trips).

use indexmap::IndexMap;
use ppi_invariants::{canonical_sha256, check_all, check_dataset, check_idmap, InvariantKind};
use ppi_schema::{
    AttributeKey, DatasetVersion, Domain, IdMap, IdMapEntry, ProteinDataset, ProteinEdge,
    ProteinRecord, ProteinSource, SourceId,
};

fn record(symbol: &str, attrs: &[AttributeKey], uniprot: Option<&str>) -> ProteinRecord {
    ProteinRecord {
        symbol: symbol.to_string(),
        uniprot: uniprot.map(str::to_string),
        name: None,
        aliases: None,
        orf_ids: None,
        organism: None,
        short_description: None,
        attributes: attrs.to_vec(),
        structure: None,
        partners: None,
        scores: None,
        sources: vec![ProteinSource {
            id: SourceId::Intact,
            status: None,
            note: None,
        }],
        external_ids: None,
        domain_relevance: None,
        first_seen: None,
        extras: None,
    }
}

fn edge(a: &str, b: &str) -> ProteinEdge {
    ProteinEdge {
        a: a.to_string(),
        b: b.to_string(),
        sources: vec![SourceId::Intact],
        first_seen: None,
        orf_pairs: None,
        scores: None,
    }
}

fn happy_dataset() -> ProteinDataset {
    let proteins = vec![
        record("AKT1", &[AttributeKey::Kinase], Some("P31749")),
        record("MTOR", &[AttributeKey::Kinase], Some("P42345")),
        record("SIRT1", &[AttributeKey::Deacetylase], Some("Q96EB6")),
        record("TP53", &[AttributeKey::TumorSuppressor], Some("P04637")),
    ];
    let edges = vec![edge("AKT1", "MTOR"), edge("AKT1", "SIRT1"), edge("MTOR", "TP53")];
    let attributes_vocabulary = vec![
        AttributeKey::Kinase,
        AttributeKey::Deacetylase,
        AttributeKey::TumorSuppressor,
    ];
    let protein_count = proteins.len() as u32;
    ProteinDataset {
        domain: Domain::Longevity,
        dataset_version: DatasetVersion {
            label: "longevity@2024-12".into(),
            snapshot_date: "2024-12-01".into(),
            sources: vec![SourceId::Intact],
        },
        eval_companion: None,
        proteins,
        edges,
        attributes_vocabulary,
        protein_count,
        generated_at: "2024-12-01T00:00:00Z".into(),
    }
}

fn happy_idmap(dataset: &ProteinDataset) -> IdMap {
    let mut by_symbol = IndexMap::new();
    let mut by_uniprot = IndexMap::new();
    for p in &dataset.proteins {
        by_symbol.insert(
            p.symbol.clone(),
            IdMapEntry {
                uniprot: p.uniprot.clone(),
                orf_ids: None,
                ensg: None,
                aliases: None,
            },
        );
        if let Some(u) = &p.uniprot {
            by_uniprot.insert(u.clone(), p.symbol.clone());
        }
    }
    IdMap {
        version: dataset.dataset_version.label.clone(),
        snapshot_date: dataset.dataset_version.snapshot_date.clone(),
        domain: dataset.domain,
        by_symbol,
        by_orf: IndexMap::new(),
        by_uniprot,
        by_ensembl: IndexMap::new(),
        aliases: IndexMap::new(),
    }
}

#[test]
fn happy_path_is_clean() {
    let ds = happy_dataset();
    let id = happy_idmap(&ds);
    let issues = check_all(&ds, &id);
    assert!(issues.is_empty(), "happy path should have no issues: {issues:#?}");
}

#[test]
fn protein_count_mismatch() {
    let mut ds = happy_dataset();
    ds.protein_count = 999;
    let issues = check_dataset(&ds);
    assert!(issues
        .iter()
        .any(|i| i.kind == InvariantKind::ProteinCountMismatch));
}

#[test]
fn duplicate_symbol() {
    let mut ds = happy_dataset();
    ds.proteins.push(record("AKT1", &[AttributeKey::Kinase], Some("P31749")));
    ds.protein_count = ds.proteins.len() as u32;
    let issues = check_dataset(&ds);
    assert!(issues
        .iter()
        .any(|i| i.kind == InvariantKind::DuplicateProteinSymbol));
}

#[test]
fn protein_without_source() {
    let mut ds = happy_dataset();
    ds.proteins[0].sources.clear();
    let issues = check_dataset(&ds);
    assert!(issues
        .iter()
        .any(|i| i.kind == InvariantKind::ProteinHasNoSource));
}

#[test]
fn attribute_outside_vocab() {
    let mut ds = happy_dataset();
    ds.proteins[0].attributes.push(AttributeKey::Ciliopathy);
    let issues = check_dataset(&ds);
    assert!(issues
        .iter()
        .any(|i| i.kind == InvariantKind::AttributeNotInVocabulary));
}

#[test]
fn edge_endpoint_missing() {
    let mut ds = happy_dataset();
    ds.edges.push(edge("AKT1", "GHOST_PROTEIN"));
    let issues = check_dataset(&ds);
    assert!(issues
        .iter()
        .any(|i| i.kind == InvariantKind::EdgeEndpointMissing));
}

#[test]
fn edge_not_lex_sorted() {
    let mut ds = happy_dataset();
    ds.edges.push(edge("ZED1", "AKT1")); // ZED1 > AKT1 lex-wise
    ds.proteins.push(record("ZED1", &[AttributeKey::Kinase], None));
    ds.protein_count = ds.proteins.len() as u32;
    let issues = check_dataset(&ds);
    assert!(issues
        .iter()
        .any(|i| i.kind == InvariantKind::EdgeNotLexSorted));
}

#[test]
fn self_edge_caught() {
    let mut ds = happy_dataset();
    ds.edges.push(edge("AKT1", "AKT1"));
    let issues = check_dataset(&ds);
    assert!(issues.iter().any(|i| i.kind == InvariantKind::SelfEdge));
}

#[test]
fn duplicate_edge_caught() {
    let mut ds = happy_dataset();
    ds.edges.push(edge("AKT1", "MTOR")); // already exists
    let issues = check_dataset(&ds);
    assert!(issues
        .iter()
        .any(|i| i.kind == InvariantKind::DuplicateEdge));
}

#[test]
fn idmap_domain_mismatch() {
    let ds = happy_dataset();
    let mut id = happy_idmap(&ds);
    id.domain = Domain::Cancer;
    let issues = check_idmap(&id, &ds);
    assert!(issues
        .iter()
        .any(|i| i.kind == InvariantKind::IdmapDomainMismatch));
}

#[test]
fn idmap_symbol_not_in_proteins() {
    let ds = happy_dataset();
    let mut id = happy_idmap(&ds);
    id.by_symbol.insert(
        "GHOST".to_string(),
        IdMapEntry {
            uniprot: None,
            orf_ids: None,
            ensg: None,
            aliases: None,
        },
    );
    let issues = check_idmap(&id, &ds);
    assert!(issues
        .iter()
        .any(|i| i.kind == InvariantKind::IdmapSymbolNotInProteins));
}

#[test]
fn idmap_uniprot_roundtrip_broken() {
    let ds = happy_dataset();
    let mut id = happy_idmap(&ds);
    // Point the reverse map at the wrong symbol.
    id.by_uniprot.insert("P31749".to_string(), "MTOR".to_string());
    let issues = check_idmap(&id, &ds);
    assert!(issues
        .iter()
        .any(|i| i.kind == InvariantKind::IdmapByUniprotRoundtripBroken));
}

#[test]
fn idmap_orf_roundtrip_broken() {
    let ds = happy_dataset();
    let mut id = happy_idmap(&ds);
    // Add an ORF to a symbol but no entry in by_orf.
    id.by_symbol.get_mut("AKT1").unwrap().orf_ids =
        Some(vec!["hORF11111".to_string()]);
    let issues = check_idmap(&id, &ds);
    assert!(issues
        .iter()
        .any(|i| i.kind == InvariantKind::IdmapByOrfRoundtripBroken));
}

#[test]
fn canonical_sha256_is_deterministic() {
    let a = canonical_sha256(b"hello world");
    let b = canonical_sha256(b"hello world");
    assert_eq!(a, b);
    assert_ne!(a, canonical_sha256(b"hello worl"));
    // Known value for "hello world"
    assert_eq!(
        a,
        "b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9"
    );
}
