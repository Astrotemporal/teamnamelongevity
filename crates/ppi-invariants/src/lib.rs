//! `ppi-invariants` — pre-publish gates + derived-doc proof bundle.
//!
//! Every new typed primitive in `ppi-schema` pairs a gate here so that
//! structural drift surfaces at the publish boundary rather than corrupting
//! downstream snapshots. Failures are collected (not panic) so a publisher
//! can produce one report per run.
//!
//! The companion `proof` module emits the audit trail that lets a downstream
//! consumer verify a published snapshot byte-for-byte.

pub mod proof;
pub use proof::{
    sha256_file, verify, Generator, InputKind, ProofBundle, ProofBundleBuilder, ProofInput,
    ProofInvariantIssue, ProofOutput, VerifyIssue, VerifyIssueKind, VerifyOutcome, VerifyReport,
    BUNDLE_SCHEMA,
};

use std::collections::{BTreeMap, HashSet};

use ppi_schema::{IdMap, ProteinDataset};
use sha2::{Digest, Sha256};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InvariantKind {
    EdgeEndpointMissing,
    EdgeNotLexSorted,
    DuplicateEdge,
    SelfEdge,
    ProteinHasNoSource,
    DuplicateProteinSymbol,
    AttributeNotInVocabulary,
    ProteinCountMismatch,
    IdmapSymbolNotInProteins,
    IdmapByUniprotRoundtripBroken,
    IdmapByOrfRoundtripBroken,
    IdmapByEnsemblRoundtripBroken,
    IdmapDomainMismatch,
}

#[derive(Debug, Clone)]
pub struct Invariant {
    pub kind: InvariantKind,
    pub detail: String,
}

impl Invariant {
    fn new(kind: InvariantKind, detail: impl Into<String>) -> Self {
        Self {
            kind,
            detail: detail.into(),
        }
    }
}

/// Run every dataset-level invariant. Empty vec = clean.
pub fn check_dataset(dataset: &ProteinDataset) -> Vec<Invariant> {
    let mut out = Vec::new();

    // proteinCount must match the actual array length.
    if dataset.protein_count as usize != dataset.proteins.len() {
        out.push(Invariant::new(
            InvariantKind::ProteinCountMismatch,
            format!(
                "protein_count = {} but proteins.len() = {}",
                dataset.protein_count,
                dataset.proteins.len()
            ),
        ));
    }

    // Per-protein gates.
    let mut symbol_seen: BTreeMap<&str, usize> = BTreeMap::new();
    let vocab: HashSet<_> = dataset.attributes_vocabulary.iter().copied().collect();

    for (i, p) in dataset.proteins.iter().enumerate() {
        if let Some(prev) = symbol_seen.insert(p.symbol.as_str(), i) {
            out.push(Invariant::new(
                InvariantKind::DuplicateProteinSymbol,
                format!("symbol `{}` appears at index {prev} and {i}", p.symbol),
            ));
        }
        if p.sources.is_empty() {
            out.push(Invariant::new(
                InvariantKind::ProteinHasNoSource,
                format!("protein `{}` has empty sources[]", p.symbol),
            ));
        }
        for attr in &p.attributes {
            if !vocab.contains(attr) {
                out.push(Invariant::new(
                    InvariantKind::AttributeNotInVocabulary,
                    format!(
                        "protein `{}` uses attribute {attr:?} not in attributes_vocabulary",
                        p.symbol
                    ),
                ));
            }
        }
    }

    let symbols: HashSet<&str> = symbol_seen.keys().copied().collect();

    // Edge gates.
    let mut edge_seen: HashSet<(&str, &str)> = HashSet::with_capacity(dataset.edges.len());
    for (i, e) in dataset.edges.iter().enumerate() {
        if e.a == e.b {
            out.push(Invariant::new(
                InvariantKind::SelfEdge,
                format!("edge[{i}] is a self-loop on `{}`", e.a),
            ));
        }
        if e.a.as_str() > e.b.as_str() {
            out.push(Invariant::new(
                InvariantKind::EdgeNotLexSorted,
                format!("edge[{i}] (`{}`, `{}`) violates a <= b", e.a, e.b),
            ));
        }
        if !symbols.contains(e.a.as_str()) {
            out.push(Invariant::new(
                InvariantKind::EdgeEndpointMissing,
                format!("edge[{i}].a = `{}` not in proteins[]", e.a),
            ));
        }
        if !symbols.contains(e.b.as_str()) {
            out.push(Invariant::new(
                InvariantKind::EdgeEndpointMissing,
                format!("edge[{i}].b = `{}` not in proteins[]", e.b),
            ));
        }
        let key = (e.a.as_str(), e.b.as_str());
        if !edge_seen.insert(key) {
            out.push(Invariant::new(
                InvariantKind::DuplicateEdge,
                format!("edge[{i}] (`{}`, `{}`) is a duplicate", e.a, e.b),
            ));
        }
    }

    out
}

/// Cross-check that the idmap projection agrees with the dataset.
pub fn check_idmap(idmap: &IdMap, dataset: &ProteinDataset) -> Vec<Invariant> {
    let mut out = Vec::new();

    if idmap.domain != dataset.domain {
        out.push(Invariant::new(
            InvariantKind::IdmapDomainMismatch,
            format!(
                "idmap.domain = {:?} but dataset.domain = {:?}",
                idmap.domain, dataset.domain
            ),
        ));
    }

    let dataset_symbols: HashSet<&str> =
        dataset.proteins.iter().map(|p| p.symbol.as_str()).collect();

    for sym in idmap.by_symbol.keys() {
        if !dataset_symbols.contains(sym.as_str()) {
            out.push(Invariant::new(
                InvariantKind::IdmapSymbolNotInProteins,
                format!("idmap.by_symbol key `{sym}` not in dataset proteins"),
            ));
        }
    }

    // byUniprot[uniprot] == symbol where bySymbol[symbol].uniprot == Some(uniprot)
    for (sym, entry) in &idmap.by_symbol {
        if let Some(acc) = entry.uniprot.as_deref() {
            match idmap.by_uniprot.get(acc) {
                Some(back) if back == sym => {}
                Some(other) => out.push(Invariant::new(
                    InvariantKind::IdmapByUniprotRoundtripBroken,
                    format!(
                        "by_uniprot[`{acc}`] = `{other}` but by_symbol[`{sym}`].uniprot = `{acc}`"
                    ),
                )),
                None => out.push(Invariant::new(
                    InvariantKind::IdmapByUniprotRoundtripBroken,
                    format!("by_uniprot missing `{acc}` (from by_symbol[`{sym}`])"),
                )),
            }
        }
    }

    // byOrf[orf] == symbol where bySymbol[symbol].orf_ids contains orf
    for (sym, entry) in &idmap.by_symbol {
        if let Some(orf_ids) = entry.orf_ids.as_ref() {
            for orf in orf_ids {
                match idmap.by_orf.get(orf) {
                    Some(back) if back == sym => {}
                    Some(other) => out.push(Invariant::new(
                        InvariantKind::IdmapByOrfRoundtripBroken,
                        format!(
                            "by_orf[`{orf}`] = `{other}` but by_symbol[`{sym}`].orf_ids contains it"
                        ),
                    )),
                    None => out.push(Invariant::new(
                        InvariantKind::IdmapByOrfRoundtripBroken,
                        format!("by_orf missing `{orf}` (from by_symbol[`{sym}`])"),
                    )),
                }
            }
        }
    }

    // byEnsembl: each Ensembl-keyed value must agree with bySymbol entries
    for (ensembl, sym) in &idmap.by_ensembl {
        match idmap.by_symbol.get(sym) {
            Some(entry) => {
                let matches_g = entry.ensg.as_deref() == Some(ensembl.as_str());
                // ENSP is dataset.proteins.external_ids.ensp, not on IdMapEntry; tolerate.
                if !matches_g {
                    if let Some(p) = dataset.proteins.iter().find(|p| p.symbol == *sym) {
                        let p_ensp = p
                            .external_ids
                            .as_ref()
                            .and_then(|x| x.ensp.as_deref())
                            == Some(ensembl.as_str());
                        if !p_ensp {
                            out.push(Invariant::new(
                                InvariantKind::IdmapByEnsemblRoundtripBroken,
                                format!(
                                    "by_ensembl[`{ensembl}`] -> `{sym}` but neither ensg nor ensp matches"
                                ),
                            ));
                        }
                    } else {
                        out.push(Invariant::new(
                            InvariantKind::IdmapByEnsemblRoundtripBroken,
                            format!("by_ensembl[`{ensembl}`] -> `{sym}` which is not in proteins"),
                        ));
                    }
                }
            }
            None => out.push(Invariant::new(
                InvariantKind::IdmapByEnsemblRoundtripBroken,
                format!("by_ensembl[`{ensembl}`] -> `{sym}` which is not in idmap.by_symbol"),
            )),
        }
    }

    out
}

/// Run every gate against (dataset, idmap). Useful when you want one
/// report covering both surfaces.
pub fn check_all(dataset: &ProteinDataset, idmap: &IdMap) -> Vec<Invariant> {
    let mut out = check_dataset(dataset);
    out.extend(check_idmap(idmap, dataset));
    out
}

/// SHA-256 of the supplied JSON bytes, hex-encoded. The pipeline records
/// this hash in the manifest so a downstream consumer can verify they're
/// looking at the bytes the publisher signed off on.
pub fn canonical_sha256(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}
