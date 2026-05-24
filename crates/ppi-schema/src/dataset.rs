//! `ProteinDataset` and its constituent types. Mirror of `proteins.schema.ts`.

use serde::{Deserialize, Serialize};

/// Disease/biology domain a dataset is scoped to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Domain {
    Longevity,
    Cancer,
    RareDisease,
}

impl Domain {
    pub fn as_str(self) -> &'static str {
        match self {
            Domain::Longevity => "longevity",
            Domain::Cancer => "cancer",
            Domain::RareDisease => "rare-disease",
        }
    }
}

/// Scoring/metric identifiers across topology, structure, sequence, recursive-LM,
/// generative and meta families.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Metric {
    L3,
    Cn,
    Aa,
    Ra,
    Af3,
    Esm,
    Rlm,
    Gflownet,
    Ensemble,
}

/// Upstream-source identifier (matches the TS `SourceId` union exactly).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SourceId {
    Intact,
    Biogrid,
    String,
    Huri,
    Mint,
    Reactome,
    Uniprot,
    Alphafold,
    Cosmic,
    Oncokb,
    Orphanet,
    Orphadata,
    Omim,
    Clinvar,
    Repo4eu,
    Hgnc,
    Ensembl,
    Horfeome,
}

/// Controlled attribute vocabulary. Anything not listed lives in
/// `ProteinRecord::extras` to keep the schema tight.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AttributeKey {
    // Pan-domain
    Kinase,
    Phosphatase,
    TranscriptionFactor,
    Deacetylase,
    Acetyltransferase,
    #[serde(rename = "e3-ligase")]
    E3Ligase,
    Scaffold,
    Receptor,
    Coactivator,
    Corepressor,
    Metabolic,
    Signaling,
    Ddr,
    Apoptosis,
    Autophagy,
    Senescence,
    LongevityAssociated,
    // Cancer
    Driver,
    Oncogene,
    TumorSuppressor,
    #[serde(rename = "cgc-tier1")]
    CgcTier1,
    #[serde(rename = "cgc-tier2")]
    CgcTier2,
    // Rare disease
    Mendelian,
    Lysosomal,
    Ciliopathy,
    Channelopathy,
    MitochondrialDisease,
    UltraRare,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SourceStatus {
    Ok,
    Skipped,
    Stale,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ProteinSource {
    pub id: SourceId,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<SourceStatus>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProteinPartner {
    pub symbol: String,
    /// Evidence categories: e.g. "Y2H", "AP-MS", "coimmuno", "computational".
    pub evidence_types: Vec<String>,
    pub sources: Vec<SourceId>,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProteinStructure {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alphafold_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pdb_ids: Option<Vec<String>>,
    /// Residue length of the canonical sequence.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub length: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct ProteinScores {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub l3: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cn: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aa: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ra: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub af3: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub esm: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rlm: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gflownet: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ensemble: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct ExternalIds {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ensg: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ensp: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hgnc: Option<String>,
}

/// `Partial<Record<Domain, string>>` projection. Each key uses the same
/// kebab-case spelling as `Domain` so the JSON matches the TS exactly.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub struct DomainRelevance {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub longevity: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cancer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rare_disease: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProteinRecord {
    pub symbol: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uniprot: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aliases: Option<Vec<String>>,
    /// hORFeome v8.1 ORF IDs. One protein → N ORFs (isoforms/clones).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub orf_ids: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub organism: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub short_description: Option<String>,
    pub attributes: Vec<AttributeKey>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub structure: Option<ProteinStructure>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub partners: Option<Vec<ProteinPartner>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scores: Option<ProteinScores>,
    pub sources: Vec<ProteinSource>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub external_ids: Option<ExternalIds>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub domain_relevance: Option<DomainRelevance>,
    /// First snapshot this record appears in (ISO date).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first_seen: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extras: Option<serde_json::Value>,
}

/// Undirected, deduped, lex-sorted edge.
/// `orf_pairs` is set when the underlying assay tested specific ORFs.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProteinEdge {
    pub a: String,
    pub b: String,
    pub sources: Vec<SourceId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first_seen: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub orf_pairs: Option<Vec<(String, String)>>,
    /// Per-metric scores baked into the snapshot (when available offline).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scores: Option<ProteinScores>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DatasetVersion {
    pub label: String,
    pub snapshot_date: String,
    pub sources: Vec<SourceId>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProteinDataset {
    pub domain: Domain,
    pub dataset_version: DatasetVersion,
    /// For train snapshots, the eval snapshot version they pair with.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub eval_companion: Option<String>,
    pub proteins: Vec<ProteinRecord>,
    pub edges: Vec<ProteinEdge>,
    pub attributes_vocabulary: Vec<AttributeKey>,
    pub protein_count: u32,
    pub generated_at: String,
}
