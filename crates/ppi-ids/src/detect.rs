//! Pure-regex identifier detection. Direct mirror of `detectIdKind` in
//! `src/lib/ids/identifier.ts`. The auto-detect is regex-level only — when
//! the bound `IdMap` holds multiple matches the resolver surfaces them
//! rather than silently picking one.

use once_cell::sync::Lazy;
use ppi_schema::IdKind;
use regex::Regex;

// Anchored, ASCII-only. `(?i)` flag mirrors TS `/i` on `ORF_RE`.
static ORF_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)^h?ORF\d+$").unwrap());
static BARE_DIGITS_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^\d{3,7}$").unwrap());
static UNIPROT_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(
        r"^[OPQ][0-9][A-Z0-9]{3}[0-9]$|^[A-NR-Z][0-9]([A-Z][A-Z0-9]{2}[0-9]){1,2}$",
    )
    .unwrap()
});
static ENSG_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^ENSG\d{11}(\.\d+)?$").unwrap());
static ENSP_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^ENSP\d{11}(\.\d+)?$").unwrap());
static SYMBOL_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^[A-Z][A-Z0-9-]{0,15}$").unwrap());

/// Best-effort identifier-kind detection from a raw user input. Order matches
/// the TS reference exactly — keep them in lockstep.
pub fn detect_id_kind(raw: &str) -> IdKind {
    let s = raw.trim();
    if s.is_empty() {
        return IdKind::Unknown;
    }
    if ORF_RE.is_match(s) {
        return IdKind::Orf;
    }
    let upper = s.to_ascii_uppercase();
    if ENSG_RE.is_match(&upper) {
        return IdKind::EnsemblGene;
    }
    if ENSP_RE.is_match(&upper) {
        return IdKind::EnsemblProtein;
    }
    if UNIPROT_RE.is_match(&upper) {
        return IdKind::Uniprot;
    }
    if BARE_DIGITS_RE.is_match(s) {
        // Treated as ORF; resolver decides ambiguity against the idmap.
        return IdKind::Orf;
    }
    if SYMBOL_RE.is_match(&upper) {
        return IdKind::Symbol;
    }
    IdKind::Unknown
}

/// Normalize an ORF token to the canonical `hORF<digits>` form.
pub fn normalize_orf(raw: &str) -> String {
    let s = raw.trim();
    let digits: String = s.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() {
        s.to_string()
    } else {
        format!("hORF{digits}")
    }
}
