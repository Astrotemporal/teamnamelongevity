//! HGNC complete_set parser.
//!
//! Source: <https://storage.googleapis.com/public-download-files/hgnc/tsv/tsv/hgnc_complete_set.txt>
//!
//! Format: tab-separated; the column we care about set —
//! `symbol`, `alias_symbol`, `prev_symbol` (both pipe-separated), `ensembl_gene_id`,
//! `uniprot_ids` (pipe-separated). Column positions are looked up from the
//! header so the parser survives column reordering.

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::Path;

use thiserror::Error;

pub const HGNC_URL: &str =
    "https://storage.googleapis.com/public-download-files/hgnc/tsv/tsv/hgnc_complete_set.txt";

#[derive(Debug, Error)]
pub enum HgncError {
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    #[error("HGNC file empty (no header)")]
    Empty,
    #[error("HGNC header missing column `{0}`")]
    MissingColumn(&'static str),
}

#[derive(Debug, Clone)]
pub struct HgncEntry {
    pub symbol: String,
    pub ensembl_gene_id: Option<String>,
    pub uniprot_ids: Vec<String>,
    pub aliases: Vec<String>,
    pub prev_symbols: Vec<String>,
}

#[derive(Debug, Clone, Default)]
pub struct HgncIndex {
    /// canonical symbol → full entry
    pub by_symbol: HashMap<String, HgncEntry>,
    /// Ensembl gene id (without version suffix) → canonical symbol
    pub by_ensembl: HashMap<String, String>,
    /// UniProt accession → canonical symbol
    pub by_uniprot: HashMap<String, String>,
    /// upper-cased alias / previous symbol → canonical symbol
    pub aliases: HashMap<String, String>,
}

impl HgncIndex {
    pub fn entries(&self) -> usize {
        self.by_symbol.len()
    }
}

pub fn parse_hgnc(path: &Path) -> Result<HgncIndex, HgncError> {
    let file = File::open(path)?;
    let reader = BufReader::new(file);
    let mut lines = reader.lines();

    let header = lines.next().ok_or(HgncError::Empty)??;
    let cols: Vec<&str> = header.split('\t').collect();
    let find = |name: &'static str| {
        cols.iter()
            .position(|&c| c == name)
            .ok_or(HgncError::MissingColumn(name))
    };
    let col_symbol = find("symbol")?;
    let col_alias = find("alias_symbol")?;
    let col_prev = find("prev_symbol")?;
    let col_ensg = find("ensembl_gene_id")?;
    let col_uniprot = find("uniprot_ids")?;
    let max_col = [col_symbol, col_alias, col_prev, col_ensg, col_uniprot]
        .into_iter()
        .max()
        .unwrap();

    let mut index = HgncIndex::default();

    for line in lines {
        let line = line?;
        if line.is_empty() {
            continue;
        }
        let fields: Vec<&str> = line.split('\t').collect();
        if fields.len() <= max_col {
            continue;
        }
        let symbol = fields[col_symbol].trim();
        if symbol.is_empty() {
            continue;
        }

        let ensg = fields[col_ensg].trim();
        let aliases = parse_pipe_list(fields[col_alias]);
        let prev = parse_pipe_list(fields[col_prev]);
        let uniprots = parse_pipe_list(fields[col_uniprot]);

        for alias in &aliases {
            index
                .aliases
                .insert(alias.to_ascii_uppercase(), symbol.to_string());
        }
        for p in &prev {
            index
                .aliases
                .insert(p.to_ascii_uppercase(), symbol.to_string());
        }
        if !ensg.is_empty() {
            index.by_ensembl.insert(ensg.to_string(), symbol.to_string());
        }
        for u in &uniprots {
            index.by_uniprot.insert(u.to_string(), symbol.to_string());
        }

        index.by_symbol.insert(
            symbol.to_string(),
            HgncEntry {
                symbol: symbol.to_string(),
                ensembl_gene_id: if ensg.is_empty() {
                    None
                } else {
                    Some(ensg.to_string())
                },
                uniprot_ids: uniprots,
                aliases,
                prev_symbols: prev,
            },
        );
    }

    Ok(index)
}

fn parse_pipe_list(raw: &str) -> Vec<String> {
    let trimmed = raw.trim().trim_matches('"');
    if trimmed.is_empty() {
        return Vec::new();
    }
    trimmed
        .split('|')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect()
}
