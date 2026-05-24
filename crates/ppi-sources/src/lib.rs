//! `ppi-sources` — upstream connector + cache layer.
//!
//! For the first slice, the only source is `seed` — a faithful port of the
//! in-memory synthesis previously living in `src/data/proteins.ts`, reading
//! a JSON extract of `src/data/{networks,uniprot,proteins}.ts`. Real upstream
//! connectors (IntAct PSI-MITAB, BioGRID tab3, STRING v12.0 links, HuRI
//! HI-union TSV, HGNC, UniProt) ship as additional modules once their
//! parsers exist; they all conform to the same `Source` shape.
//!
//! Every connector must record its inputs in the `ProofBundleBuilder` so the
//! emitted snapshot's proof bundle is complete.

pub mod hgnc;
pub mod huri;
pub mod merge;
pub mod seed;

pub use hgnc::{parse_hgnc, HgncEntry, HgncError, HgncIndex, HGNC_URL};
pub use huri::{parse_huri, HuriError, HURI_URL};
pub use merge::{enrich_with_huri, EnrichmentReport};
pub use seed::{
    seed_orf_for, synthesize_from_seed, synthesize_longevity, LongevitySynthesis, SynthError,
    SynthOptions, Synthesis,
};
