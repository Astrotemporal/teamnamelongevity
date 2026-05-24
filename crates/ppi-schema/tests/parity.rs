//! Parity tests against the Lovable-committed JSON fixtures.
//!
//! Each test:
//! 1. Loads the canonical TS-written JSON.
//! 2. Deserializes into the Rust schema (proves field/enum coverage).
//! 3. Re-serializes via serde_json.
//! 4. Re-deserializes the re-serialized output and asserts struct equality
//!    (proves round-trip is information-preserving).
//!
//! We deliberately don't check byte-identity against the TS-written file
//! because TS `JSON.stringify` cosmetic choices (e.g. trailing newline,
//! key ordering) are out of scope for the contract; semantic equality is
//! what matters downstream.

use ppi_schema::{DatasetManifest, Domain, RecipeAuthor, RecipesFile};

const RECIPES_JSON: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../src/data/recipes.json"
));

const MANIFEST_JSON: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../src/data/datasets.manifest.json"
));

#[test]
fn recipes_fixture_round_trips() {
    let parsed: RecipesFile =
        serde_json::from_str(RECIPES_JSON).expect("recipes.json must deserialize");

    // v1 has 15 recipes total (5 per domain × 3 domains).
    assert_eq!(parsed.recipes.len(), 15);
    assert_eq!(parsed.version, "v1@2024-12");
    assert!(parsed
        .recipes
        .iter()
        .all(|r| r.generated_by == RecipeAuthor::Claude));
    let longevity_count = parsed
        .recipes
        .iter()
        .filter(|r| r.domain == Domain::Longevity)
        .count();
    let cancer_count = parsed
        .recipes
        .iter()
        .filter(|r| r.domain == Domain::Cancer)
        .count();
    let rare_count = parsed
        .recipes
        .iter()
        .filter(|r| r.domain == Domain::RareDisease)
        .count();
    assert_eq!((longevity_count, cancer_count, rare_count), (5, 5, 5));

    let reserialized = serde_json::to_string(&parsed).expect("reserialize");
    let round_tripped: RecipesFile =
        serde_json::from_str(&reserialized).expect("reserialized recipes deserialize");
    assert_eq!(parsed, round_tripped, "recipes round-trip must be lossless");
}

#[test]
fn manifest_fixture_round_trips() {
    let parsed: DatasetManifest =
        serde_json::from_str(MANIFEST_JSON).expect("datasets.manifest.json must deserialize");

    assert!(
        parsed.current.contains_key(&Domain::Longevity),
        "manifest.current must include longevity"
    );
    assert_eq!(parsed.pairs.len(), 3, "all 3 domain pairs present");
    let domains: std::collections::HashSet<_> = parsed.pairs.iter().map(|p| p.domain).collect();
    assert!(domains.contains(&Domain::Longevity));
    assert!(domains.contains(&Domain::Cancer));
    assert!(domains.contains(&Domain::RareDisease));
    assert_eq!(parsed.recipes.len(), 1);

    let reserialized = serde_json::to_string(&parsed).expect("reserialize");
    let round_tripped: DatasetManifest =
        serde_json::from_str(&reserialized).expect("reserialized manifest deserialize");
    assert_eq!(parsed, round_tripped, "manifest round-trip must be lossless");
}

#[test]
fn known_recipe_ids_present() {
    let parsed: RecipesFile = serde_json::from_str(RECIPES_JSON).unwrap();
    let ids: Vec<&str> = parsed.recipes.iter().map(|r| r.id.as_str()).collect();
    for expected in [
        "mtor-autophagy",
        "sirtuin-axis",
        "insulin-igf",
        "senescence-sasp",
        "mitochondrial-quality",
    ] {
        assert!(
            ids.contains(&expected),
            "recipe id `{expected}` must be present, got {ids:?}"
        );
    }
}
