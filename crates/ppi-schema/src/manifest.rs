//! Dataset manifest — `src/data/datasets.manifest.json`.

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

use crate::dataset::Domain;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestPair {
    pub domain: Domain,
    pub train_version: String,
    pub train_path: String,
    pub eval_version: String,
    pub eval_path: String,
    pub idmap_path: String,
    pub generated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ManifestRecipeRef {
    pub id: String,
    pub path: String,
    pub domain: Domain,
    pub version: String,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct DatasetManifest {
    pub current: IndexMap<Domain, String>,
    pub pairs: Vec<ManifestPair>,
    pub recipes: Vec<ManifestRecipeRef>,
}
