//! Pin-down tests for the wire-format spelling of every enum variant that
//! flows through JSON. If anyone renames a variant or forgets a `#[serde(rename)]`,
//! these fail loudly.

use ppi_schema::{
    AttributeKey, Domain, IdKind, Metric, RecipeAuthor, SourceId, SourceStatus,
};

fn ser<T: serde::Serialize>(v: &T) -> String {
    serde_json::to_string(v).unwrap()
}

#[test]
fn domain_wire_strings() {
    assert_eq!(ser(&Domain::Longevity), "\"longevity\"");
    assert_eq!(ser(&Domain::Cancer), "\"cancer\"");
    assert_eq!(ser(&Domain::RareDisease), "\"rare-disease\"");
}

#[test]
fn metric_wire_strings() {
    let metrics = [
        (Metric::L3, "l3"),
        (Metric::Cn, "cn"),
        (Metric::Aa, "aa"),
        (Metric::Ra, "ra"),
        (Metric::Af3, "af3"),
        (Metric::Esm, "esm"),
        (Metric::Rlm, "rlm"),
        (Metric::Gflownet, "gflownet"),
        (Metric::Ensemble, "ensemble"),
    ];
    for (m, expected) in metrics {
        assert_eq!(ser(&m), format!("\"{expected}\""));
    }
}

#[test]
fn source_id_wire_strings() {
    // Spot-check the ones whose Rust spelling diverges from the wire spelling.
    assert_eq!(ser(&SourceId::Intact), "\"intact\"");
    assert_eq!(ser(&SourceId::Biogrid), "\"biogrid\"");
    assert_eq!(ser(&SourceId::Huri), "\"huri\"");
    assert_eq!(ser(&SourceId::Alphafold), "\"alphafold\"");
    assert_eq!(ser(&SourceId::Cosmic), "\"cosmic\"");
    assert_eq!(ser(&SourceId::Orphanet), "\"orphanet\"");
    assert_eq!(ser(&SourceId::Clinvar), "\"clinvar\"");
    assert_eq!(ser(&SourceId::Repo4eu), "\"repo4eu\"");
    assert_eq!(ser(&SourceId::Horfeome), "\"horfeome\"");
}

#[test]
fn attribute_key_wire_strings() {
    let cases = [
        (AttributeKey::Kinase, "kinase"),
        (AttributeKey::TranscriptionFactor, "transcription-factor"),
        (AttributeKey::E3Ligase, "e3-ligase"),
        (AttributeKey::LongevityAssociated, "longevity-associated"),
        (AttributeKey::TumorSuppressor, "tumor-suppressor"),
        (AttributeKey::CgcTier1, "cgc-tier1"),
        (AttributeKey::CgcTier2, "cgc-tier2"),
        (AttributeKey::MitochondrialDisease, "mitochondrial-disease"),
        (AttributeKey::UltraRare, "ultra-rare"),
    ];
    for (a, expected) in cases {
        assert_eq!(ser(&a), format!("\"{expected}\""), "AttributeKey::{a:?}");
    }
}

#[test]
fn id_kind_wire_strings() {
    let cases = [
        (IdKind::Symbol, "symbol"),
        (IdKind::Orf, "orf"),
        (IdKind::Uniprot, "uniprot"),
        (IdKind::EnsemblGene, "ensembl-gene"),
        (IdKind::EnsemblProtein, "ensembl-protein"),
        (IdKind::Unknown, "unknown"),
    ];
    for (k, expected) in cases {
        assert_eq!(ser(&k), format!("\"{expected}\""));
    }
}

#[test]
fn source_status_wire_strings() {
    assert_eq!(ser(&SourceStatus::Ok), "\"ok\"");
    assert_eq!(ser(&SourceStatus::Skipped), "\"skipped\"");
    assert_eq!(ser(&SourceStatus::Stale), "\"stale\"");
}

#[test]
fn recipe_author_wire_strings() {
    assert_eq!(ser(&RecipeAuthor::Claude), "\"claude\"");
    assert_eq!(ser(&RecipeAuthor::Human), "\"human\"");
}
