//! `ppi-ids` — identifier polymorphism (symbol/ORF/UniProt/Ensembl).
//!
//! Mirrors `src/lib/ids/identifier.ts`. Detection is pure regex
//! (no I/O); resolution reads a per-snapshot `IdMap` produced by the
//! aggregator. The same test fixtures cover both sides.

pub mod detect;
pub mod resolve;

pub use detect::{detect_id_kind, normalize_orf};
pub use resolve::{resolve_identifier, ResolveOptions};
