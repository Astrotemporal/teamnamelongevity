//! `IdMap` — symbol ↔ ORF ↔ UniProt ↔ Ensembl resolution artifact.
//!
//! Insertion order is preserved via `IndexMap` so a deterministic walk on
//! the aggregator side produces deterministic output on disk.

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

use crate::dataset::Domain;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IdMapEntry {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uniprot: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub orf_ids: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ensg: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aliases: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IdMap {
    pub version: String,
    pub snapshot_date: String,
    pub domain: Domain,
    pub by_symbol: IndexMap<String, IdMapEntry>,
    pub by_orf: IndexMap<String, String>,
    pub by_uniprot: IndexMap<String, String>,
    pub by_ensembl: IndexMap<String, String>,
    /// `alias → canonical symbol`
    pub aliases: IndexMap<String, String>,
}
