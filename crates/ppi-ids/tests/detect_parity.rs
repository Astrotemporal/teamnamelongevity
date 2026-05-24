//! Parity with `src/lib/ids/__tests__/identifier.test.ts` plus extended coverage.

use ppi_ids::detect_id_kind;
use ppi_schema::IdKind;

#[test]
fn ts_smoke_cases_match() {
    let cases: &[(&str, IdKind)] = &[
        ("SIRT1", IdKind::Symbol),
        ("FOXO3", IdKind::Symbol),
        ("hORF12345", IdKind::Orf),
        ("ORF999", IdKind::Orf),
        ("5934", IdKind::Orf),
        ("Q96EB6", IdKind::Uniprot),
        ("P04637", IdKind::Uniprot),
        ("ENSG00000142208", IdKind::EnsemblGene),
        ("ENSP00000312345.1", IdKind::EnsemblProtein),
        ("", IdKind::Unknown),
    ];
    for (input, expected) in cases {
        let got = detect_id_kind(input);
        assert_eq!(
            got, *expected,
            "detect_id_kind({input:?}) = {got:?}, expected {expected:?}"
        );
    }
}

#[test]
fn case_insensitive_orf() {
    for raw in ["horf555", "Horf555", "ORF42", "horf12345"] {
        assert_eq!(detect_id_kind(raw), IdKind::Orf, "{raw}");
    }
}

#[test]
fn whitespace_is_trimmed() {
    assert_eq!(detect_id_kind("  SIRT1  "), IdKind::Symbol);
    assert_eq!(detect_id_kind("\tQ96EB6\n"), IdKind::Uniprot);
    assert_eq!(detect_id_kind("   "), IdKind::Unknown);
}

#[test]
fn bare_two_digit_is_not_orf() {
    // BARE_DIGITS_RE requires ≥3 digits.
    assert_eq!(detect_id_kind("42"), IdKind::Unknown);
    assert_eq!(detect_id_kind("123"), IdKind::Orf);
    assert_eq!(detect_id_kind("1234567"), IdKind::Orf);
    assert_eq!(detect_id_kind("12345678"), IdKind::Unknown); // > 7 digits
}

#[test]
fn ensembl_versioned_suffix() {
    assert_eq!(detect_id_kind("ENSG00000142208"), IdKind::EnsemblGene);
    assert_eq!(detect_id_kind("ENSG00000142208.12"), IdKind::EnsemblGene);
    assert_eq!(detect_id_kind("ENSP00000099999"), IdKind::EnsemblProtein);
    assert_eq!(detect_id_kind("ENSP00000099999.3"), IdKind::EnsemblProtein);
    // Wrong digit count falls through to SYMBOL_RE (the spec's permissive fallback).
    assert_eq!(detect_id_kind("ENSG00000"), IdKind::Symbol);
}

#[test]
fn uniprot_both_patterns() {
    // Pattern A: [OPQ][0-9][A-Z0-9]{3}[0-9]
    for raw in ["Q96EB6", "P04637", "O75143", "P49815"] {
        assert_eq!(detect_id_kind(raw), IdKind::Uniprot, "{raw}");
    }
    // Pattern B: [A-NR-Z][0-9]([A-Z][A-Z0-9]{2}[0-9]){1,2}
    for raw in ["A0A1B2", "A0A1B2C3D4"] {
        assert_eq!(detect_id_kind(raw), IdKind::Uniprot, "{raw}");
    }
    // Not UniProt — but matches SYMBOL_RE as the catch-all fallback.
    assert_eq!(detect_id_kind("Z123"), IdKind::Symbol);
}

#[test]
fn genuinely_unknown_inputs() {
    // Things that fail SYMBOL_RE too — leading digit / punctuation / whitespace inside.
    for raw in ["@", "123abc", "abc def", "-LEADING", ".", "$$$"] {
        assert_eq!(detect_id_kind(raw), IdKind::Unknown, "{raw}");
    }
}

#[test]
fn lowercase_symbol_is_uppercased_before_match() {
    assert_eq!(detect_id_kind("sirt1"), IdKind::Symbol);
    assert_eq!(detect_id_kind("Mtor"), IdKind::Symbol);
}

#[test]
fn symbol_max_length_boundary() {
    // SYMBOL_RE is `^[A-Z][A-Z0-9-]{0,15}$` → 1..=16 chars
    assert_eq!(detect_id_kind("A"), IdKind::Symbol);
    assert_eq!(detect_id_kind("ABCDEFGHIJKLMNOP"), IdKind::Symbol); // 16 chars
    assert_eq!(detect_id_kind("ABCDEFGHIJKLMNOPQ"), IdKind::Unknown); // 17
}
