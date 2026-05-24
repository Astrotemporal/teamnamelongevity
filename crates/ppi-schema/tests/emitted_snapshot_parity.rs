//! Loads the LIVE emitted longevity snapshots (proteins + idmap + proof bundle)
//! back into the Rust schema. If `ppi aggregate` has run, these files exist
//! at the manifest's declared paths and must round-trip cleanly.
//!
//! Skipped automatically when the files aren't present (clean checkout
//! before any aggregate run).

use std::path::PathBuf;

use ppi_schema::{Domain, IdMap, ProteinDataset};

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf()
}

#[test]
fn live_longevity_train_snapshot_parses_if_present() {
    let path = repo_root().join("src/data/proteins.longevity.v2024-06-train.json");
    let Ok(raw) = std::fs::read_to_string(&path) else {
        eprintln!("skipping: {} not present", path.display());
        return;
    };
    let ds: ProteinDataset = serde_json::from_str(&raw).expect("train parses");
    assert_eq!(ds.domain, Domain::Longevity);
    assert!(!ds.proteins.is_empty());
    assert!(!ds.edges.is_empty());
    assert_eq!(ds.proteins.len() as u32, ds.protein_count);
    assert!(ds.eval_companion.is_some(), "train must declare an eval companion");
}

#[test]
fn live_longevity_eval_snapshot_parses_if_present() {
    let path = repo_root().join("src/data/proteins.longevity.v2024-12-eval.json");
    let Ok(raw) = std::fs::read_to_string(&path) else {
        eprintln!("skipping: {} not present", path.display());
        return;
    };
    let ds: ProteinDataset = serde_json::from_str(&raw).expect("eval parses");
    assert_eq!(ds.domain, Domain::Longevity);
    assert!(ds.eval_companion.is_none(), "eval has no further companion");
    assert!(
        ds.edges.len() >= ds.proteins.len() / 2,
        "eval should be edge-dense"
    );
}

#[test]
fn live_longevity_idmap_parses_if_present() {
    let path = repo_root().join("src/data/idmap.longevity.v2024-06.json");
    let Ok(raw) = std::fs::read_to_string(&path) else {
        eprintln!("skipping: {} not present", path.display());
        return;
    };
    let idmap: IdMap = serde_json::from_str(&raw).expect("idmap parses");
    assert_eq!(idmap.domain, Domain::Longevity);
    assert!(!idmap.by_symbol.is_empty());
    assert!(!idmap.by_orf.is_empty());
    assert!(!idmap.by_uniprot.is_empty());
    // by_orf round-trip
    for (sym, entry) in &idmap.by_symbol {
        if let Some(orfs) = &entry.orf_ids {
            for orf in orfs {
                assert_eq!(
                    idmap.by_orf.get(orf),
                    Some(sym),
                    "by_orf[{orf}] should round-trip to {sym}"
                );
            }
        }
    }
}
