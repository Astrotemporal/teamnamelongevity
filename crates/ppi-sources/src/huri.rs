//! HuRI HI-union parser.
//!
//! Source: <http://www.interactome-atlas.org/data/HI-union.tsv>
//!
//! Format: 2-column TSV of Ensembl gene IDs (e.g. `ENSG00000000005<TAB>ENSG00000061656`).
//! Translation to gene symbols requires an `HgncIndex` (`by_ensembl`).

use std::collections::HashSet;
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::Path;

use thiserror::Error;

pub const HURI_URL: &str = "https://www.interactome-atlas.org/data/HI-union.tsv";

#[derive(Debug, Error)]
pub enum HuriError {
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
}

/// Read all undirected, deduplicated, lex-sorted Ensembl-gene-id edges from
/// a HuRI HI-union TSV.
pub fn parse_huri(path: &Path) -> Result<Vec<(String, String)>, HuriError> {
    let file = File::open(path)?;
    let reader = BufReader::new(file);

    let mut seen: HashSet<(String, String)> = HashSet::new();
    let mut edges: Vec<(String, String)> = Vec::new();
    for line in reader.lines() {
        let line = line?;
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let mut iter = line.split('\t');
        let a = iter.next().map(str::trim).unwrap_or("");
        let b = iter.next().map(str::trim).unwrap_or("");
        if a.is_empty() || b.is_empty() || a == b {
            continue;
        }
        let (a, b) = if a <= b {
            (a.to_string(), b.to_string())
        } else {
            (b.to_string(), a.to_string())
        };
        if seen.insert((a.clone(), b.clone())) {
            edges.push((a, b));
        }
    }
    edges.sort();
    Ok(edges)
}
