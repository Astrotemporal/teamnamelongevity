//! Recipes — `src/data/recipes.schema.ts` + `src/data/recipes.json`.
//!
//! A recipe is a curated bundle of (targets, expected partners, attribute
//! filter, scoring lens) tied to one disease/hallmark. Recipes are the rows
//! of the ablation matrix.

use serde::{Deserialize, Serialize};

use crate::dataset::{AttributeKey, Domain, Metric};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecipeTarget {
    pub symbol: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preferred_orf: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rationale: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RecipeCitation {
    pub label: String,
    pub url: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RecipeAuthor {
    Claude,
    Human,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProteinRecipe {
    pub id: String,
    pub domain: Domain,
    pub title: String,
    pub summary: String,
    pub rationale: String,
    pub targets: Vec<RecipeTarget>,
    pub expected_partners: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub decoys: Option<Vec<String>>,
    pub attribute_filter: Vec<AttributeKey>,
    pub metrics_of_interest: Vec<Metric>,
    pub citations: Vec<RecipeCitation>,
    pub generated_by: RecipeAuthor,
    pub generated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecipesFile {
    pub version: String,
    pub generated_at: String,
    pub recipes: Vec<ProteinRecipe>,
}
