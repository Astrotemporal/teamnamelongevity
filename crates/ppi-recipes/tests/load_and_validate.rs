//! End-to-end: load the committed `src/data/recipes.json` and validate it
//! against a hand-built longevity snapshot covering exactly the symbols the
//! recipes reference. Also covers the unhappy paths.

use indexmap::IndexMap;
use ppi_recipes::{get_recipe, parse_recipes, validate, IssueKind};
use ppi_schema::{
    AttributeKey, DatasetVersion, Domain, IdMap, IdMapEntry, ProteinDataset, ProteinRecord,
    ProteinSource, SourceId, SourceStatus,
};

const RECIPES_JSON: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../src/data/recipes.json"
));

fn record(symbol: &str, attrs: &[AttributeKey]) -> ProteinRecord {
    ProteinRecord {
        symbol: symbol.to_string(),
        uniprot: None,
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
            status: Some(SourceStatus::Ok),
            note: None,
        }],
        external_ids: None,
        domain_relevance: None,
        first_seen: None,
        extras: None,
    }
}

/// Hand-build a longevity snapshot containing every symbol the v1 recipes
/// reference, with the attributes used by their `attributeFilter` sets.
fn longevity_fixture() -> (ProteinDataset, IdMap) {
    use AttributeKey::*;
    let proteins = vec![
        record("MTOR", &[Kinase, Signaling, LongevityAssociated]),
        record("ULK1", &[Kinase, Autophagy]),
        record("RPTOR", &[Scaffold, Signaling]),
        record("RICTOR", &[Scaffold, Signaling]),
        record("TSC1", &[Scaffold, Signaling, TumorSuppressor]),
        record("TSC2", &[Scaffold, Signaling, TumorSuppressor]),
        record("RHEB", &[Signaling]),
        record("ATG13", &[Autophagy]),
        record("PRKAA1", &[Kinase, Signaling]),
        record("EIF4EBP1", &[Signaling]),
        record("SIRT1", &[Deacetylase, LongevityAssociated]),
        record("SIRT3", &[Deacetylase, Metabolic]),
        record("TP53", &[TranscriptionFactor, TumorSuppressor, Ddr, CgcTier1]),
        record("FOXO3", &[TranscriptionFactor, LongevityAssociated]),
        record("FOXO1", &[TranscriptionFactor]),
        record("EP300", &[Acetyltransferase, Coactivator]),
        record("HDAC1", &[Deacetylase, Corepressor]),
        record("PGC1A", &[Coactivator, Metabolic]),
        record("NFKB1", &[TranscriptionFactor]),
        record("AKT1", &[Kinase, Signaling]),
        record("PIK3CA", &[Kinase, Signaling]),
        record("IRS1", &[Signaling]),
        record("IGF1R", &[Receptor, Kinase]),
        record("PTEN", &[Phosphatase, TumorSuppressor]),
        record("CDKN1A", &[Senescence, TumorSuppressor]),
        record("CDKN1B", &[Senescence, TumorSuppressor]),
        record("CCND1", &[Senescence, Oncogene]),
        record("RB1", &[TumorSuppressor, CgcTier1]),
        record("SOD2", &[Metabolic]),
        record("CAT", &[Metabolic]),
        record("BNIP3", &[Autophagy]),
        record("PPARG", &[Metabolic]),
    ];

    let attributes_vocabulary: Vec<AttributeKey> = {
        let mut seen = std::collections::HashSet::new();
        let mut out: Vec<AttributeKey> = Vec::new();
        for p in &proteins {
            for &a in &p.attributes {
                if seen.insert(a) {
                    out.push(a);
                }
            }
        }
        out
    };

    let protein_count = proteins.len() as u32;
    let dataset = ProteinDataset {
        domain: Domain::Longevity,
        dataset_version: DatasetVersion {
            label: "longevity@2024-12".to_string(),
            snapshot_date: "2024-12-01".to_string(),
            sources: vec![SourceId::Intact],
        },
        eval_companion: None,
        proteins: proteins.clone(),
        edges: Vec::new(),
        attributes_vocabulary,
        protein_count,
        generated_at: "2024-12-01T00:00:00Z".to_string(),
    };

    let mut by_symbol: IndexMap<String, IdMapEntry> = IndexMap::new();
    for p in &proteins {
        by_symbol.insert(
            p.symbol.clone(),
            IdMapEntry {
                uniprot: None,
                orf_ids: None,
                ensg: None,
                aliases: None,
            },
        );
    }
    let idmap = IdMap {
        version: "longevity@2024-12".to_string(),
        snapshot_date: "2024-12-01".to_string(),
        domain: Domain::Longevity,
        by_symbol,
        by_orf: IndexMap::new(),
        by_uniprot: IndexMap::new(),
        by_ensembl: IndexMap::new(),
        aliases: IndexMap::new(),
    };

    (dataset, idmap)
}

#[test]
fn loads_committed_recipes() {
    let file = parse_recipes(RECIPES_JSON).expect("parse");
    // v1 has 5 longevity + 5 cancer + 5 rare-disease = 15 total.
    assert_eq!(file.recipes.len(), 15);
    assert!(get_recipe(&file, "mtor-autophagy").is_some());
    assert!(get_recipe(&file, "sirtuin-axis").is_some());
    assert!(get_recipe(&file, "dna-damage-response").is_some());
    assert!(get_recipe(&file, "ciliopathies").is_some());
    // Domain distribution
    use ppi_schema::Domain;
    let longevity = file
        .recipes
        .iter()
        .filter(|r| r.domain == Domain::Longevity)
        .count();
    let cancer = file
        .recipes
        .iter()
        .filter(|r| r.domain == Domain::Cancer)
        .count();
    let rare = file
        .recipes
        .iter()
        .filter(|r| r.domain == Domain::RareDisease)
        .count();
    assert_eq!((longevity, cancer, rare), (5, 5, 5));
}

#[test]
fn longevity_recipes_validate_against_longevity_snapshot() {
    let file = parse_recipes(RECIPES_JSON).expect("parse");
    let (dataset, idmap) = longevity_fixture();

    // Filter to longevity recipes; cancer + rare-disease recipes reference
    // symbols (FGFR3, BLM, ...) that aren't in the longevity universe, which
    // is correct behaviour — recipes validate against THEIR domain's snapshot.
    let longevity_only = ppi_schema::RecipesFile {
        version: file.version.clone(),
        generated_at: file.generated_at.clone(),
        recipes: file
            .recipes
            .into_iter()
            .filter(|r| r.domain == ppi_schema::Domain::Longevity)
            .collect(),
    };

    let issues = validate(&longevity_only, &dataset, &idmap);
    assert!(
        issues.is_empty(),
        "longevity recipes should validate clean against longevity fixture, got: {issues:#?}"
    );
}

#[test]
fn unresolved_target_is_reported() {
    let mut file = parse_recipes(RECIPES_JSON).expect("parse");
    // Inject a bogus target.
    file.recipes[0].targets.push(ppi_schema::RecipeTarget {
        symbol: "ZZZ_NOT_REAL".to_string(),
        preferred_orf: None,
        rationale: None,
    });

    let (dataset, idmap) = longevity_fixture();
    let issues = validate(&file, &dataset, &idmap);
    assert!(issues
        .iter()
        .any(|i| i.kind == IssueKind::UnresolvedTargetSymbol
            && i.detail.contains("ZZZ_NOT_REAL")));
}

#[test]
fn attribute_outside_vocab_is_reported() {
    let mut file = parse_recipes(RECIPES_JSON).expect("parse");
    // Inject an attribute that's not in any fixture record.
    file.recipes[0]
        .attribute_filter
        .push(AttributeKey::Ciliopathy);

    let (dataset, idmap) = longevity_fixture();
    let issues = validate(&file, &dataset, &idmap);
    assert!(issues
        .iter()
        .any(|i| i.kind == IssueKind::AttributeOutsideVocabulary));
}

#[test]
fn preferred_orf_missing_is_reported() {
    let mut file = parse_recipes(RECIPES_JSON).expect("parse");
    file.recipes[0].targets[0].preferred_orf = Some("hORF99999999".to_string());

    let (dataset, idmap) = longevity_fixture();
    let issues = validate(&file, &dataset, &idmap);
    assert!(issues
        .iter()
        .any(|i| i.kind == IssueKind::PreferredOrfMissing
            && i.detail.contains("hORF99999999")));
}

#[test]
fn unresolved_expected_partner_is_reported() {
    let mut file = parse_recipes(RECIPES_JSON).expect("parse");
    file.recipes[0]
        .expected_partners
        .push("BOGUS_PARTNER".to_string());

    let (dataset, idmap) = longevity_fixture();
    let issues = validate(&file, &dataset, &idmap);
    assert!(issues
        .iter()
        .any(|i| i.kind == IssueKind::UnresolvedExpectedPartner
            && i.detail.contains("BOGUS_PARTNER")));
}
