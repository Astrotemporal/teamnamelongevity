//! `ppi-schema` — byte-faithful Rust mirror of the Lovable TS data contract.
//!
//! The canonical TypeScript definitions live at:
//! - `src/data/proteins.schema.ts`
//! - `src/data/recipes.schema.ts`
//! - `src/lib/ids/identifier.ts`
//!
//! Round-trip fixtures (in `tests/`) load committed JSON written from the TS
//! side and verify semantic + (where feasible) byte-identical re-serialization,
//! so drift fails CI rather than corrupting snapshots downstream.

pub mod dataset;
pub mod identifier;
pub mod idmap;
pub mod manifest;
pub mod recipes;

pub use dataset::*;
pub use identifier::*;
pub use idmap::*;
pub use manifest::*;
pub use recipes::*;
