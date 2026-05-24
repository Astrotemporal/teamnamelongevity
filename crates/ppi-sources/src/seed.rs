//! Seed source — port of the in-memory synthesis from `src/data/proteins.ts`.
//!
//! Reads `data/seed/longevity-seed.json` (produced by
//! `scripts/extract-longevity-seed.mjs` from the canonical TS files) and
//! produces a `ProteinDataset` + matching `IdMap` byte-compatible with what
//! the Lovable runtime was previously synthesizing in-memory.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use indexmap::IndexMap;
use ppi_schema::{
    AttributeKey, DatasetVersion, Domain, IdMap, IdMapEntry, ProteinDataset, ProteinEdge,
    ProteinRecord, ProteinScores, ProteinSource, ProteinStructure, SourceId, SourceStatus,
};
use serde::Deserialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum SynthError {
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("seed JSON parse error: {0}")]
    Parse(#[from] serde_json::Error),
    #[error("invalid seed: {0}")]
    Invalid(String),
}

#[derive(Debug, Deserialize)]
struct SeedFile {
    domain: Domain,
    #[serde(default)]
    #[allow(dead_code)]
    description: Option<String>,
    symbols: Vec<String>,
    uniprot: BTreeMap<String, String>,
    attributes: BTreeMap<String, Vec<AttributeKey>>,
    edges: Vec<SeedEdge>,
}

#[derive(Debug, Deserialize)]
struct SeedEdge {
    a: String,
    b: String,
    l3: f64,
    af3: f64,
    esm: f64,
    #[allow(dead_code)]
    #[serde(default)]
    experimental: bool,
}

#[derive(Debug, Clone)]
pub struct Synthesis {
    pub train: ProteinDataset,
    pub eval: ProteinDataset,
    /// IdMap is keyed to the train version per the manifest convention; same
    /// symbol → uniprot / orf mappings for both snapshots.
    pub idmap: IdMap,
}

/// Compatibility alias for the original longevity-only public name.
pub type LongevitySynthesis = Synthesis;

#[derive(Debug, Clone)]
pub struct SynthOptions<'a> {
    pub train_label: &'a str,
    pub train_date: &'a str,
    pub eval_label: &'a str,
    pub eval_date: &'a str,
    pub eval_companion_label: &'a str,
    /// Fraction (0..1) of lowest-L3 edges to drop from the train snapshot so
    /// the eval snapshot acts as held-out ground truth.
    pub train_drop_fraction: f64,
    pub generated_at: &'a str,
}

/// Synthesize a domain's train + eval snapshots from a seed JSON. The seed's
/// `domain` field drives the output's `ProteinDataset.domain` — caller doesn't
/// dictate it; the seed is the source of truth.
pub fn synthesize_from_seed(
    seed_path: &Path,
    opts: SynthOptions,
) -> Result<Synthesis, SynthError> {
    let raw = fs::read_to_string(seed_path)?;
    let seed: SeedFile = serde_json::from_str(&raw)?;
    let domain = seed.domain;

    let mut symbols = seed.symbols.clone();
    symbols.sort();
    symbols.dedup();

    let seed_sources: Vec<ProteinSource> = [
        SourceId::Huri,
        SourceId::Biogrid,
        SourceId::Intact,
        SourceId::Uniprot,
        SourceId::Alphafold,
    ]
    .into_iter()
    .map(|id| ProteinSource {
        id,
        status: Some(SourceStatus::Ok),
        note: None,
    })
    .collect();

    let edge_seed_sources: Vec<SourceId> =
        vec![SourceId::Huri, SourceId::Biogrid, SourceId::Intact];

    let proteins: Vec<ProteinRecord> = symbols
        .iter()
        .map(|sym| {
            let uniprot = seed.uniprot.get(sym).cloned();
            let orf = seed_orf_for(sym);
            let attrs = seed.attributes.get(sym).cloned().unwrap_or_default();
            let structure = uniprot.as_ref().map(|u| ProteinStructure {
                alphafold_url: Some(format!("https://alphafold.ebi.ac.uk/entry/{u}")),
                pdb_ids: None,
                length: None,
            });
            ProteinRecord {
                symbol: sym.clone(),
                uniprot,
                name: Some(sym.clone()),
                aliases: Some(Vec::new()),
                orf_ids: Some(vec![orf]),
                organism: Some("Homo sapiens".to_string()),
                short_description: None,
                attributes: attrs,
                structure,
                partners: None,
                scores: Some(ProteinScores::default()),
                sources: seed_sources.clone(),
                external_ids: None,
                domain_relevance: None,
                first_seen: Some(opts.train_date.to_string()),
                extras: None,
            }
        })
        .collect();

    // Build edges with baked l3/af3/esm scores carried over from the seed.
    let mut edges: Vec<ProteinEdge> = seed
        .edges
        .iter()
        .map(|e| {
            let (a, b) = if e.a <= e.b {
                (e.a.clone(), e.b.clone())
            } else {
                (e.b.clone(), e.a.clone())
            };
            let orf_pair = (seed_orf_for(&a), seed_orf_for(&b));
            ProteinEdge {
                a,
                b,
                sources: edge_seed_sources.clone(),
                first_seen: Some(opts.eval_date.to_string()),
                orf_pairs: Some(vec![orf_pair]),
                scores: Some(ProteinScores {
                    l3: Some(e.l3),
                    af3: Some(e.af3),
                    esm: Some(e.esm),
                    ..Default::default()
                }),
            }
        })
        .collect();

    edges.sort_by(|x, y| (x.a.as_str(), x.b.as_str()).cmp(&(y.a.as_str(), y.b.as_str())));

    let attributes_vocabulary = build_attributes_vocabulary(&proteins);

    let eval_dataset = ProteinDataset {
        domain,
        dataset_version: DatasetVersion {
            label: opts.eval_label.to_string(),
            snapshot_date: opts.eval_date.to_string(),
            sources: vec![
                SourceId::Huri,
                SourceId::Biogrid,
                SourceId::Intact,
                SourceId::Uniprot,
                SourceId::Alphafold,
            ],
        },
        eval_companion: None,
        proteins: proteins.clone(),
        edges: edges.clone(),
        attributes_vocabulary: attributes_vocabulary.clone(),
        protein_count: proteins.len() as u32,
        generated_at: opts.generated_at.to_string(),
    };

    // Train snapshot = eval minus the lowest-L3-fraction edges, so newer
    // additions in eval can serve as held-out ground truth.
    let train_edges = if opts.train_drop_fraction > 0.0 {
        let mut sorted = edges.clone();
        sorted.sort_by(|a, b| {
            let la = a.scores.as_ref().and_then(|s| s.l3).unwrap_or(0.0);
            let lb = b.scores.as_ref().and_then(|s| s.l3).unwrap_or(0.0);
            la.partial_cmp(&lb).unwrap_or(std::cmp::Ordering::Equal)
        });
        let drop_count = ((sorted.len() as f64) * opts.train_drop_fraction).floor() as usize;
        let dropped: std::collections::HashSet<(String, String)> = sorted
            .into_iter()
            .take(drop_count)
            .map(|e| (e.a, e.b))
            .collect();
        edges
            .iter()
            .filter(|e| !dropped.contains(&(e.a.clone(), e.b.clone())))
            .cloned()
            .map(|mut e| {
                e.first_seen = Some(opts.train_date.to_string());
                e
            })
            .collect::<Vec<_>>()
    } else {
        edges
            .iter()
            .cloned()
            .map(|mut e| {
                e.first_seen = Some(opts.train_date.to_string());
                e
            })
            .collect::<Vec<_>>()
    };

    let train_dataset = ProteinDataset {
        domain,
        dataset_version: DatasetVersion {
            label: opts.train_label.to_string(),
            snapshot_date: opts.train_date.to_string(),
            sources: vec![
                SourceId::Huri,
                SourceId::Biogrid,
                SourceId::Intact,
                SourceId::Uniprot,
                SourceId::Alphafold,
            ],
        },
        eval_companion: Some(opts.eval_companion_label.to_string()),
        proteins,
        edges: train_edges,
        attributes_vocabulary,
        protein_count: eval_dataset.proteins.len() as u32,
        generated_at: opts.generated_at.to_string(),
    };

    let idmap = build_idmap(&train_dataset, opts.train_label);

    Ok(Synthesis {
        train: train_dataset,
        eval: eval_dataset,
        idmap,
    })
}

/// Backward-compatible alias for the longevity-only entry point.
pub fn synthesize_longevity(
    seed_path: &Path,
    opts: SynthOptions,
) -> Result<Synthesis, SynthError> {
    synthesize_from_seed(seed_path, opts)
}

fn build_attributes_vocabulary(proteins: &[ProteinRecord]) -> Vec<AttributeKey> {
    let mut seen: std::collections::HashSet<AttributeKey> = std::collections::HashSet::new();
    let mut out: Vec<AttributeKey> = Vec::new();
    // Stable order: walk protein record list in order, walk each protein's
    // attributes in order, dedupe via the seen set.
    for p in proteins {
        for &a in &p.attributes {
            if seen.insert(a) {
                out.push(a);
            }
        }
    }
    out.sort_by_key(|a| {
        // Sort by the serde wire-format spelling for byte-stable JSON output.
        serde_json::to_string(a).unwrap_or_default()
    });
    out
}

fn build_idmap(dataset: &ProteinDataset, version_label: &str) -> IdMap {
    let mut by_symbol: IndexMap<String, IdMapEntry> = IndexMap::new();
    let mut by_orf: IndexMap<String, String> = IndexMap::new();
    let mut by_uniprot: IndexMap<String, String> = IndexMap::new();

    for p in &dataset.proteins {
        by_symbol.insert(
            p.symbol.clone(),
            IdMapEntry {
                uniprot: p.uniprot.clone(),
                orf_ids: p.orf_ids.clone(),
                ensg: p.external_ids.as_ref().and_then(|x| x.ensg.clone()),
                aliases: p.aliases.clone(),
            },
        );
        if let Some(orfs) = &p.orf_ids {
            for orf in orfs {
                by_orf.insert(orf.clone(), p.symbol.clone());
            }
        }
        if let Some(u) = &p.uniprot {
            by_uniprot.insert(u.clone(), p.symbol.clone());
        }
    }

    IdMap {
        version: version_label.to_string(),
        snapshot_date: dataset.dataset_version.snapshot_date.clone(),
        domain: dataset.domain,
        by_symbol,
        by_orf,
        by_uniprot,
        by_ensembl: IndexMap::new(),
        aliases: IndexMap::new(),
    }
}

/// djb2 string hash → `hORF<10000..99999>`. Byte-compatible with the TS
/// `seedOrfFor` in `src/data/proteins.ts` for ASCII inputs.
pub fn seed_orf_for(symbol: &str) -> String {
    let mut h: u32 = 5381;
    for ch in symbol.chars() {
        h = h
            .wrapping_shl(5)
            .wrapping_add(h)
            .wrapping_add(ch as u32);
    }
    format!("hORF{}", h % 90_000 + 10_000)
}
