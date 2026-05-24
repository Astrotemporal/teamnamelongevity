//! Identifier polymorphism types. Mirrors `src/lib/ids/identifier.ts`.
//!
//! Detection logic lives in the `ppi-ids` crate; this module only owns the
//! shared serializable types so the dataset emit path and the resolver path
//! agree on the wire format.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum IdKind {
    Symbol,
    Orf,
    Uniprot,
    EnsemblGene,
    EnsemblProtein,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Ambiguity {
    pub candidates: Vec<ResolvedIdentifier>,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedIdentifier {
    pub raw: String,
    pub kind: IdKind,
    pub canonical_symbol: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uniprot: Option<String>,
    pub orf_ids: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub selected_orf: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ambiguous: Option<Ambiguity>,
}

impl ResolvedIdentifier {
    pub fn empty(raw: impl Into<String>) -> Self {
        let raw = raw.into();
        Self {
            canonical_symbol: raw.to_uppercase(),
            raw,
            kind: IdKind::Unknown,
            uniprot: None,
            orf_ids: Vec::new(),
            selected_orf: None,
            ambiguous: None,
        }
    }
}
