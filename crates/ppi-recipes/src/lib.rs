//! `ppi-recipes` — recipe loader matching `src/data/recipes.schema.ts`.
//!
//! Recipes are Claude-authored ablation-axis bundles (curated targets +
//! expected partners + attribute filter + scoring lens). The loader reads
//! and parses the JSON; `validate()` checks that every reference resolves
//! against a bound `ProteinDataset` + `IdMap`. Unresolved references are
//! reported as `RecipeIssue`s — callers decide whether to publish or block.

use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::Path;

use ppi_ids::{resolve_identifier, ResolveOptions};
use ppi_schema::{AttributeKey, IdMap, ProteinDataset, ProteinRecipe, RecipesFile};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum LoadError {
    #[error("io error reading recipes file: {0}")]
    Io(#[from] io::Error),
    #[error("recipes JSON parse error: {0}")]
    Parse(#[from] serde_json::Error),
}

pub fn load_recipes(path: impl AsRef<Path>) -> Result<RecipesFile, LoadError> {
    let s = fs::read_to_string(path)?;
    parse_recipes(&s)
}

pub fn parse_recipes(json: &str) -> Result<RecipesFile, LoadError> {
    Ok(serde_json::from_str(json)?)
}

pub fn get_recipe<'a>(file: &'a RecipesFile, id: &str) -> Option<&'a ProteinRecipe> {
    file.recipes.iter().find(|r| r.id == id)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IssueKind {
    UnresolvedTargetSymbol,
    PreferredOrfMissing,
    UnresolvedExpectedPartner,
    UnresolvedDecoy,
    AttributeOutsideVocabulary,
}

#[derive(Debug, Clone)]
pub struct RecipeIssue {
    pub recipe_id: String,
    pub kind: IssueKind,
    pub detail: String,
}

/// Validate every recipe in `file` against `dataset` + `idmap`. Returns the
/// list of issues — empty Vec means everything resolves. Callers decide
/// whether issues are fatal.
pub fn validate(
    file: &RecipesFile,
    dataset: &ProteinDataset,
    idmap: &IdMap,
) -> Vec<RecipeIssue> {
    let symbols: HashSet<&str> = dataset.proteins.iter().map(|p| p.symbol.as_str()).collect();
    let vocab: HashSet<AttributeKey> = dataset.attributes_vocabulary.iter().copied().collect();

    let mut issues = Vec::new();
    for recipe in &file.recipes {
        check_symbol_set(
            recipe,
            recipe.targets.iter().map(|t| t.symbol.as_str()),
            IssueKind::UnresolvedTargetSymbol,
            idmap,
            &symbols,
            &mut issues,
        );

        for t in &recipe.targets {
            if let Some(orf) = &t.preferred_orf {
                if !idmap.by_orf.contains_key(orf) {
                    issues.push(RecipeIssue {
                        recipe_id: recipe.id.clone(),
                        kind: IssueKind::PreferredOrfMissing,
                        detail: format!("preferredOrf `{orf}` (target `{}`) not in idmap", t.symbol),
                    });
                }
            }
        }

        check_symbol_set(
            recipe,
            recipe.expected_partners.iter().map(String::as_str),
            IssueKind::UnresolvedExpectedPartner,
            idmap,
            &symbols,
            &mut issues,
        );

        if let Some(decoys) = &recipe.decoys {
            check_symbol_set(
                recipe,
                decoys.iter().map(String::as_str),
                IssueKind::UnresolvedDecoy,
                idmap,
                &symbols,
                &mut issues,
            );
        }

        for &attr in &recipe.attribute_filter {
            if !vocab.contains(&attr) {
                issues.push(RecipeIssue {
                    recipe_id: recipe.id.clone(),
                    kind: IssueKind::AttributeOutsideVocabulary,
                    detail: format!("{attr:?} not in dataset attributesVocabulary"),
                });
            }
        }
    }
    issues
}

fn check_symbol_set<'a>(
    recipe: &ProteinRecipe,
    raws: impl Iterator<Item = &'a str>,
    kind: IssueKind,
    idmap: &IdMap,
    known_symbols: &HashSet<&str>,
    issues: &mut Vec<RecipeIssue>,
) {
    for raw in raws {
        let resolved = resolve_identifier(raw, idmap, ResolveOptions::default());
        if !known_symbols.contains(resolved.canonical_symbol.as_str()) {
            issues.push(RecipeIssue {
                recipe_id: recipe.id.clone(),
                kind,
                detail: format!(
                    "`{raw}` resolved to `{}` but no such symbol in dataset",
                    resolved.canonical_symbol
                ),
            });
        }
    }
}
