/**
 * Dataset accessors. The contract is `ProteinDataset` / `IdMap` from
 * `proteins.schema.ts`.
 *
 * Snapshots are produced offline by the Rust pipeline at the repo root
 * (`cargo run --bin ppi -- aggregate ...`) and committed under `src/data/`.
 * This module is a thin layer that resolves a `version` string to the
 * imported JSON; no in-memory synthesis happens at runtime any more.
 *
 * To produce / verify snapshots, see:
 *   - `crates/ppi-cli` (Rust aggregator + verifier)
 *   - `scripts/verify-snapshot.sh`
 *   - `scripts/reproduce-snapshot.sh`
 *   - `docs/pipeline/aggregator-brief.md`
 */

import type {
  DatasetManifest,
  Domain,
  IdMap,
  ProteinDataset,
  ProteinEdge,
  ProteinRecord,
} from "./proteins.schema";

import manifestRaw from "./datasets.manifest.json";
import longevityTrain from "./proteins.longevity.v2024-06-train.json";
import longevityEval from "./proteins.longevity.v2024-12-eval.json";
import longevityIdMap from "./idmap.longevity.v2024-06.json";
import cancerTrain from "./proteins.cancer.v2024-06-train.json";
import cancerEval from "./proteins.cancer.v2024-12-eval.json";
import cancerIdMap from "./idmap.cancer.v2024-06.json";
import rareDiseaseTrain from "./proteins.rare-disease.v2024-06-train.json";
import rareDiseaseEval from "./proteins.rare-disease.v2024-12-eval.json";
import rareDiseaseIdMap from "./idmap.rare-disease.v2024-06.json";

export const MANIFEST = manifestRaw as DatasetManifest;

// JSON imports infer as open structural types; the schema's tuple/enum
// narrowing (e.g. `orfPairs: [string, string][]`) is enforced by the Rust
// pipeline's `ppi-invariants` gates at publish time, so we trust the cast.
const DATASETS: Record<string, ProteinDataset> = {
  "longevity@2024-06": longevityTrain as unknown as ProteinDataset,
  "longevity@2024-12": longevityEval as unknown as ProteinDataset,
  "cancer@2024-06": cancerTrain as unknown as ProteinDataset,
  "cancer@2024-12": cancerEval as unknown as ProteinDataset,
  "rare-disease@2024-06": rareDiseaseTrain as unknown as ProteinDataset,
  "rare-disease@2024-12": rareDiseaseEval as unknown as ProteinDataset,
};

const IDMAPS: Record<string, IdMap> = {
  // Train + eval share the train-stamped id-map (per manifest convention —
  // the eval snapshot adds edges but no new proteins / aliases).
  "longevity@2024-06": longevityIdMap as unknown as IdMap,
  "longevity@2024-12": longevityIdMap as unknown as IdMap,
  "cancer@2024-06": cancerIdMap as unknown as IdMap,
  "cancer@2024-12": cancerIdMap as unknown as IdMap,
  "rare-disease@2024-06": rareDiseaseIdMap as unknown as IdMap,
  "rare-disease@2024-12": rareDiseaseIdMap as unknown as IdMap,
};

export function loadDataset(version: string): ProteinDataset {
  const ds = DATASETS[version];
  if (!ds) throw new Error(`Unknown dataset version: ${version}`);
  return ds;
}

export function loadIdMap(version: string): IdMap {
  const m = IDMAPS[version];
  if (!m) throw new Error(`Unknown id-map version: ${version}`);
  return m;
}

export function currentVersionFor(domain: Domain): string | undefined {
  return MANIFEST.current[domain];
}

export function getPair(domain: Domain) {
  return MANIFEST.pairs.find((p) => p.domain === domain);
}

// ---------- Adjacency helpers ----------

/** Edges adjacent to a symbol; optionally restricted to a specific ORF. */
export function getEdgesAsOf(
  version: string,
  opts: { symbol: string; orf?: string },
): ProteinEdge[] {
  const ds = loadDataset(version);
  const sym = opts.symbol;
  return ds.edges.filter((e) => {
    if (e.a !== sym && e.b !== sym) return false;
    if (!opts.orf) return true;
    if (!e.orfPairs || e.orfPairs.length === 0) return true; // fall back to symbol-scoped
    return e.orfPairs.some((pair) => pair.includes(opts.orf!));
  });
}

export function getProtein(version: string, symbol: string): ProteinRecord | undefined {
  return loadDataset(version).proteins.find((p) => p.symbol === symbol);
}

export function getAllSymbols(version: string): string[] {
  return loadDataset(version).proteins.map((p) => p.symbol);
}
