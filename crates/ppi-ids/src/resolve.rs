//! Resolver — looks a detected identifier up in a snapshot `IdMap` and
//! returns the canonical-symbol view. Mirrors `resolveIdentifier` in
//! `src/lib/ids/identifier.ts`.

use ppi_schema::{IdKind, IdMap, ResolvedIdentifier};

use crate::detect::{detect_id_kind, normalize_orf};

#[derive(Debug, Clone, Default)]
pub struct ResolveOptions {
    /// Override the regex-based kind detection.
    pub hint: Option<IdKind>,
}

/// Resolve `raw` against `idmap`. The function is pure (no I/O); callers
/// load the snapshot's idmap once and pass it through.
pub fn resolve_identifier(
    raw: &str,
    idmap: &IdMap,
    opts: ResolveOptions,
) -> ResolvedIdentifier {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return ResolvedIdentifier::empty("");
    }

    let kind = match opts.hint {
        Some(h) if h != IdKind::Unknown => h,
        _ => detect_id_kind(trimmed),
    };

    let raw_owned = trimmed.to_string();

    match kind {
        IdKind::Symbol => {
            let upper = trimmed.to_ascii_uppercase();
            if let Some(entry) = idmap.by_symbol.get(&upper) {
                return ResolvedIdentifier {
                    raw: raw_owned,
                    kind: IdKind::Symbol,
                    canonical_symbol: upper,
                    uniprot: entry.uniprot.clone(),
                    orf_ids: entry.orf_ids.clone().unwrap_or_default(),
                    selected_orf: None,
                    ambiguous: None,
                };
            }
            if let Some(canonical) = idmap.aliases.get(&upper) {
                let entry = idmap.by_symbol.get(canonical);
                return ResolvedIdentifier {
                    raw: raw_owned,
                    kind: IdKind::Symbol,
                    canonical_symbol: canonical.clone(),
                    uniprot: entry.and_then(|e| e.uniprot.clone()),
                    orf_ids: entry
                        .and_then(|e| e.orf_ids.clone())
                        .unwrap_or_default(),
                    selected_orf: None,
                    ambiguous: None,
                };
            }
            ResolvedIdentifier {
                raw: raw_owned,
                kind: IdKind::Symbol,
                canonical_symbol: upper,
                uniprot: None,
                orf_ids: Vec::new(),
                selected_orf: None,
                ambiguous: None,
            }
        }
        IdKind::Orf => {
            let norm = normalize_orf(trimmed);
            let Some(sym) = idmap.by_orf.get(&norm) else {
                return ResolvedIdentifier {
                    raw: raw_owned.clone(),
                    kind: IdKind::Orf,
                    canonical_symbol: raw_owned,
                    uniprot: None,
                    orf_ids: Vec::new(),
                    selected_orf: None,
                    ambiguous: None,
                };
            };
            let entry = idmap.by_symbol.get(sym);
            ResolvedIdentifier {
                raw: raw_owned,
                kind: IdKind::Orf,
                canonical_symbol: sym.clone(),
                uniprot: entry.and_then(|e| e.uniprot.clone()),
                orf_ids: entry
                    .and_then(|e| e.orf_ids.clone())
                    .unwrap_or_else(|| vec![norm.clone()]),
                selected_orf: Some(norm),
                ambiguous: None,
            }
        }
        IdKind::Uniprot => {
            let acc = trimmed.to_ascii_uppercase();
            let Some(sym) = idmap.by_uniprot.get(&acc) else {
                return ResolvedIdentifier {
                    raw: raw_owned,
                    kind: IdKind::Uniprot,
                    canonical_symbol: acc,
                    uniprot: None,
                    orf_ids: Vec::new(),
                    selected_orf: None,
                    ambiguous: None,
                };
            };
            let entry = idmap.by_symbol.get(sym);
            ResolvedIdentifier {
                raw: raw_owned,
                kind: IdKind::Uniprot,
                canonical_symbol: sym.clone(),
                uniprot: Some(acc),
                orf_ids: entry
                    .and_then(|e| e.orf_ids.clone())
                    .unwrap_or_default(),
                selected_orf: None,
                ambiguous: None,
            }
        }
        IdKind::EnsemblGene | IdKind::EnsemblProtein => {
            let upper = trimmed.to_ascii_uppercase();
            let e = upper.split('.').next().unwrap_or(&upper).to_string();
            let Some(sym) = idmap.by_ensembl.get(&e) else {
                return ResolvedIdentifier {
                    raw: raw_owned,
                    kind,
                    canonical_symbol: e,
                    uniprot: None,
                    orf_ids: Vec::new(),
                    selected_orf: None,
                    ambiguous: None,
                };
            };
            let entry = idmap.by_symbol.get(sym);
            ResolvedIdentifier {
                raw: raw_owned,
                kind,
                canonical_symbol: sym.clone(),
                uniprot: entry.and_then(|e| e.uniprot.clone()),
                orf_ids: entry
                    .and_then(|e| e.orf_ids.clone())
                    .unwrap_or_default(),
                selected_orf: None,
                ambiguous: None,
            }
        }
        IdKind::Unknown => ResolvedIdentifier {
            raw: raw_owned.clone(),
            kind: IdKind::Unknown,
            canonical_symbol: raw_owned.to_ascii_uppercase(),
            uniprot: None,
            orf_ids: Vec::new(),
            selected_orf: None,
            ambiguous: None,
        },
    }
}
