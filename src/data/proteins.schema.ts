/**
 * Versioned interactome substrate — the contract the offline aggregator
 * (see docs/pipeline/aggregator-brief.md) produces and the app loads.
 *
 * Two snapshots per domain (train + eval) so newer additions in eval can
 * serve as held-out ground truth for temporal recovery.
 */

export type Domain = "longevity" | "cancer" | "rare-disease";

export type Metric =
  | "l3"
  | "cn"
  | "aa"
  | "ra"
  | "af3"
  | "esm"
  | "rlm"
  | "gflownet"
  | "ensemble";

export type SourceId =
  | "intact"
  | "biogrid"
  | "string"
  | "huri"
  | "mint"
  | "reactome"
  | "uniprot"
  | "alphafold"
  | "cosmic"
  | "oncokb"
  | "orphanet"
  | "orphadata"
  | "omim"
  | "clinvar"
  | "repo4eu"
  | "hgnc"
  | "ensembl"
  | "horfeome";

/**
 * Controlled attribute vocabulary. The aggregator extends this list per
 * domain — anything not listed here lives in `extras` to keep the schema
 * tight.
 */
export type AttributeKey =
  // Pan-domain
  | "kinase"
  | "phosphatase"
  | "transcription-factor"
  | "deacetylase"
  | "acetyltransferase"
  | "e3-ligase"
  | "scaffold"
  | "receptor"
  | "coactivator"
  | "corepressor"
  | "metabolic"
  | "signaling"
  | "ddr"
  | "apoptosis"
  | "autophagy"
  | "senescence"
  | "longevity-associated"
  // Cancer
  | "driver"
  | "oncogene"
  | "tumor-suppressor"
  | "cgc-tier1"
  | "cgc-tier2"
  // Rare disease
  | "mendelian"
  | "lysosomal"
  | "ciliopathy"
  | "channelopathy"
  | "mitochondrial-disease"
  | "ultra-rare";

export interface ProteinSource {
  id: SourceId;
  status?: "ok" | "skipped" | "stale";
  note?: string;
}

export interface ProteinPartner {
  symbol: string;
  /** Evidence categories: e.g. "Y2H", "AP-MS", "coimmuno", "computational". */
  evidenceTypes: string[];
  sources: SourceId[];
}

export interface ProteinStructure {
  alphafoldUrl?: string;
  pdbIds?: string[];
  /** Residue length of canonical sequence. */
  length?: number;
}

export interface ProteinScores {
  l3?: number;
  cn?: number;
  aa?: number;
  ra?: number;
  af3?: number;
  esm?: number;
  rlm?: number;
  gflownet?: number;
  ensemble?: number;
}

export interface ProteinRecord {
  symbol: string;
  uniprot?: string;
  name?: string;
  aliases?: string[];
  /** hORFeome v8.1 ORF IDs. One protein → N ORFs (isoforms/clones). */
  orfIds?: string[];
  organism?: string;
  shortDescription?: string;
  attributes: AttributeKey[];
  structure?: ProteinStructure;
  partners?: ProteinPartner[];
  scores?: ProteinScores;
  sources: ProteinSource[];
  externalIds?: {
    ensg?: string;
    ensp?: string;
    hgnc?: string;
  };
  domainRelevance?: Partial<Record<Domain, string>>;
  /** First snapshot this record appears in (ISO date). Drives temporal recovery. */
  firstSeen?: string;
  extras?: Record<string, unknown>;
}

/**
 * Undirected, deduped, lex-sorted edge.
 * `orfPairs` is set when the underlying assay tested specific ORFs (e.g. HuRI Y2H).
 */
export interface ProteinEdge {
  a: string;
  b: string;
  sources: SourceId[];
  firstSeen?: string;
  orfPairs?: [string, string][];
  /** Optional per-metric scores baked into the snapshot (when available offline). */
  scores?: ProteinScores;
}

export interface DatasetVersion {
  label: string;
  snapshotDate: string;
  sources: SourceId[];
}

export interface ProteinDataset {
  domain: Domain;
  datasetVersion: DatasetVersion;
  /** For train snapshots, the eval snapshot version they pair with. */
  evalCompanion?: string;
  proteins: ProteinRecord[];
  edges: ProteinEdge[];
  attributesVocabulary: AttributeKey[];
  proteinCount: number;
  generatedAt: string;
}

// ---------- Identifier-map artifact ----------

export interface IdMapEntry {
  uniprot?: string;
  orfIds?: string[];
  ensg?: string;
  aliases?: string[];
}

export interface IdMap {
  version: string;
  snapshotDate: string;
  domain: Domain;
  bySymbol: Record<string, IdMapEntry>;
  byOrf: Record<string, string>;
  byUniprot: Record<string, string>;
  byEnsembl: Record<string, string>;
  /** alias → canonical symbol */
  aliases: Record<string, string>;
}

// ---------- Manifest ----------

export interface ManifestPair {
  domain: Domain;
  trainVersion: string;
  trainPath: string;
  evalVersion: string;
  evalPath: string;
  idmapPath: string;
  generatedAt: string;
}

export interface ManifestRecipeRef {
  id: string;
  path: string;
  domain: Domain;
  version: string;
}

export interface DatasetManifest {
  current: Partial<Record<Domain, string>>;
  pairs: ManifestPair[];
  recipes: ManifestRecipeRef[];
}
