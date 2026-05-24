//! End-to-end resolve tests using a hand-built IdMap. The aggregator-produced
//! IdMaps are tested separately through `ppi-invariants` once they exist.

use indexmap::IndexMap;
use ppi_ids::{resolve_identifier, ResolveOptions};
use ppi_schema::{Domain, IdKind, IdMap, IdMapEntry};

fn fixture() -> IdMap {
    let mut by_symbol = IndexMap::new();
    by_symbol.insert(
        "SIRT1".to_string(),
        IdMapEntry {
            uniprot: Some("Q96EB6".to_string()),
            orf_ids: Some(vec!["hORF12345".to_string()]),
            ensg: Some("ENSG00000096717".to_string()),
            aliases: Some(vec!["SIR2L1".to_string()]),
        },
    );
    by_symbol.insert(
        "MTOR".to_string(),
        IdMapEntry {
            uniprot: Some("P42345".to_string()),
            orf_ids: Some(vec!["hORF42".to_string()]),
            ensg: Some("ENSG00000198793".to_string()),
            aliases: Some(vec!["FRAP1".to_string()]),
        },
    );

    let mut by_orf = IndexMap::new();
    by_orf.insert("hORF12345".to_string(), "SIRT1".to_string());
    by_orf.insert("hORF42".to_string(), "MTOR".to_string());

    let mut by_uniprot = IndexMap::new();
    by_uniprot.insert("Q96EB6".to_string(), "SIRT1".to_string());
    by_uniprot.insert("P42345".to_string(), "MTOR".to_string());

    let mut by_ensembl = IndexMap::new();
    by_ensembl.insert("ENSG00000096717".to_string(), "SIRT1".to_string());
    by_ensembl.insert("ENSG00000198793".to_string(), "MTOR".to_string());

    let mut aliases = IndexMap::new();
    aliases.insert("SIR2L1".to_string(), "SIRT1".to_string());
    aliases.insert("FRAP1".to_string(), "MTOR".to_string());

    IdMap {
        version: "test@2024-12".to_string(),
        snapshot_date: "2024-12-01".to_string(),
        domain: Domain::Longevity,
        by_symbol,
        by_orf,
        by_uniprot,
        by_ensembl,
        aliases,
    }
}

#[test]
fn symbol_direct_hit() {
    let map = fixture();
    let r = resolve_identifier("SIRT1", &map, ResolveOptions::default());
    assert_eq!(r.kind, IdKind::Symbol);
    assert_eq!(r.canonical_symbol, "SIRT1");
    assert_eq!(r.uniprot.as_deref(), Some("Q96EB6"));
    assert_eq!(r.orf_ids, vec!["hORF12345".to_string()]);
}

#[test]
fn symbol_lowercase_normalizes() {
    let map = fixture();
    let r = resolve_identifier("sirt1", &map, ResolveOptions::default());
    assert_eq!(r.canonical_symbol, "SIRT1");
    assert_eq!(r.uniprot.as_deref(), Some("Q96EB6"));
}

#[test]
fn symbol_alias_resolves_to_canonical() {
    let map = fixture();
    let r = resolve_identifier("SIR2L1", &map, ResolveOptions::default());
    assert_eq!(r.kind, IdKind::Symbol);
    assert_eq!(r.canonical_symbol, "SIRT1");
}

#[test]
fn unknown_symbol_returns_uppercased_kind_symbol() {
    let map = fixture();
    let r = resolve_identifier("XXX123", &map, ResolveOptions::default());
    assert_eq!(r.kind, IdKind::Symbol);
    assert_eq!(r.canonical_symbol, "XXX123");
    assert!(r.uniprot.is_none());
    assert!(r.orf_ids.is_empty());
}

#[test]
fn orf_normalizes_and_resolves() {
    let map = fixture();
    let r = resolve_identifier("hORF12345", &map, ResolveOptions::default());
    assert_eq!(r.kind, IdKind::Orf);
    assert_eq!(r.canonical_symbol, "SIRT1");
    assert_eq!(r.selected_orf.as_deref(), Some("hORF12345"));
}

#[test]
fn bare_digits_become_orf_then_resolve() {
    let map = fixture();
    let r = resolve_identifier("42", &map, ResolveOptions::default());
    // 2 digits → BARE_DIGITS_RE fails → kind unknown
    assert_eq!(r.kind, IdKind::Unknown);

    let r = resolve_identifier("42", &map, ResolveOptions { hint: Some(IdKind::Orf) });
    // With explicit ORF hint, normalize_orf yields "hORF42" → resolves to MTOR
    assert_eq!(r.kind, IdKind::Orf);
    assert_eq!(r.canonical_symbol, "MTOR");
    assert_eq!(r.selected_orf.as_deref(), Some("hORF42"));
}

#[test]
fn uniprot_resolves() {
    let map = fixture();
    let r = resolve_identifier("Q96EB6", &map, ResolveOptions::default());
    assert_eq!(r.kind, IdKind::Uniprot);
    assert_eq!(r.canonical_symbol, "SIRT1");
    assert_eq!(r.uniprot.as_deref(), Some("Q96EB6"));
}

#[test]
fn ensembl_strips_version_suffix() {
    let map = fixture();
    let r = resolve_identifier("ENSG00000096717.5", &map, ResolveOptions::default());
    assert_eq!(r.kind, IdKind::EnsemblGene);
    assert_eq!(r.canonical_symbol, "SIRT1");
}

#[test]
fn empty_input_is_empty_unknown() {
    let map = fixture();
    let r = resolve_identifier("", &map, ResolveOptions::default());
    assert_eq!(r.kind, IdKind::Unknown);
    assert_eq!(r.canonical_symbol, "");
    assert!(r.orf_ids.is_empty());
}

#[test]
fn hint_overrides_detection() {
    let map = fixture();
    // "SIRT1" auto-detects as symbol; force it through the orf branch.
    let r = resolve_identifier(
        "SIRT1",
        &map,
        ResolveOptions {
            hint: Some(IdKind::Orf),
        },
    );
    assert_eq!(r.kind, IdKind::Orf);
    // No ORF matches "hORF" + extracted-digits (none in "SIRT1" → "hORF").
    // The TS reference falls back to `raw_owned` for canonical_symbol when
    // byOrf misses; we do the same.
    assert_eq!(r.canonical_symbol, "SIRT1");
}
