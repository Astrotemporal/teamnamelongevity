//! Deterministic CSR adjacency for an undirected, simple PPI graph.

use indexmap::IndexMap;
use thiserror::Error;

#[derive(Debug, Clone)]
pub struct Adjacency {
    symbols: Vec<String>,
    symbol_to_idx: IndexMap<String, u32>,
    row_ptr: Vec<u32>,
    col_idx: Vec<u32>,
}

#[derive(Debug, Error)]
pub enum BuildError {
    #[error("edge references a symbol not in the universe: {0}")]
    UnknownSymbol(String),
}

impl Adjacency {
    /// Build a CSR adjacency from `symbols` (the node universe) and `edges`
    /// (undirected pairs). Self-loops are dropped; duplicate edges collapse
    /// to one. Symbols are sorted alphabetically and neighbor lists are
    /// sorted by index so the structure is byte-identical across runs.
    pub fn from_edges<S, A, B>(
        symbols: impl IntoIterator<Item = S>,
        edges: impl IntoIterator<Item = (A, B)>,
    ) -> Result<Self, BuildError>
    where
        S: AsRef<str>,
        A: AsRef<str>,
        B: AsRef<str>,
    {
        let mut syms: Vec<String> = symbols.into_iter().map(|s| s.as_ref().to_string()).collect();
        syms.sort();
        syms.dedup();

        let mut symbol_to_idx: IndexMap<String, u32> = IndexMap::with_capacity(syms.len());
        for (i, s) in syms.iter().enumerate() {
            symbol_to_idx.insert(s.clone(), i as u32);
        }

        let n = syms.len();
        let mut neighbors: Vec<Vec<u32>> = (0..n).map(|_| Vec::new()).collect();
        for (a, b) in edges {
            let ai = symbol_to_idx
                .get(a.as_ref())
                .copied()
                .ok_or_else(|| BuildError::UnknownSymbol(a.as_ref().to_string()))?;
            let bi = symbol_to_idx
                .get(b.as_ref())
                .copied()
                .ok_or_else(|| BuildError::UnknownSymbol(b.as_ref().to_string()))?;
            if ai == bi {
                continue;
            }
            neighbors[ai as usize].push(bi);
            neighbors[bi as usize].push(ai);
        }

        for ns in neighbors.iter_mut() {
            ns.sort();
            ns.dedup();
        }

        let mut row_ptr = Vec::with_capacity(n + 1);
        let mut col_idx = Vec::new();
        row_ptr.push(0);
        for ns in &neighbors {
            col_idx.extend(ns.iter().copied());
            row_ptr.push(col_idx.len() as u32);
        }

        Ok(Self {
            symbols: syms,
            symbol_to_idx,
            row_ptr,
            col_idx,
        })
    }

    pub fn n(&self) -> u32 {
        self.symbols.len() as u32
    }

    pub fn edge_count(&self) -> u64 {
        (self.col_idx.len() as u64) / 2
    }

    pub fn degree(&self, i: u32) -> u32 {
        self.row_ptr[i as usize + 1] - self.row_ptr[i as usize]
    }

    pub fn neighbors(&self, i: u32) -> &[u32] {
        let start = self.row_ptr[i as usize] as usize;
        let end = self.row_ptr[i as usize + 1] as usize;
        &self.col_idx[start..end]
    }

    pub fn idx(&self, sym: &str) -> Option<u32> {
        self.symbol_to_idx.get(sym).copied()
    }

    pub fn symbol(&self, i: u32) -> &str {
        &self.symbols[i as usize]
    }

    pub fn symbols(&self) -> &[String] {
        &self.symbols
    }
}
