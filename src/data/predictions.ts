/**
 * Predictions accessor — surfaces GNRE / GFlowNet / Ensemble scores
 * produced by the offline training pipeline (`scripts/training/run-all.sh`)
 * and baked into `src/data/predictions.<domain>.v<version>.json` by
 * `ppi aggregate --with-models`. Internal JSON key for GNRE stays `rlm`
 * for backwards compat with already-spliced predictions + model artifacts.
 *
 * Vite picks up whichever predictions files happen to be present at build
 * time. If none exist (no model training has been run), the maps are empty
 * and the scorers cleanly report `no-scores-in-snapshot`.
 */
import type { Metric } from "./proteins.schema";

export interface PredictionsFile {
  version: string;
  domain: string;
  bundleSchema: string;
  scorers: Partial<Record<Metric | "ensembleLogistic", Record<string, number>>>;
  ensembleWeights?: Partial<Record<Metric, number>>;
  ensembleBias?: number;
}

// Static import that Vite resolves at build time. New files appear after a
// `vite build` (or HMR pickup in dev).
const modules = import.meta.glob<{ default: PredictionsFile }>(
  "./predictions.*.json",
  { eager: true },
);

const PREDICTIONS = new Map<string, PredictionsFile>();
for (const mod of Object.values(modules)) {
  const file = ((mod as unknown) as { default?: PredictionsFile }).default ??
    ((mod as unknown) as PredictionsFile);
  if (file && file.version) PREDICTIONS.set(file.version, file);
}

export function getPredictions(version: string): PredictionsFile | undefined {
  return PREDICTIONS.get(version);
}

export function predictionsHaveScorer(version: string, scorer: Metric): boolean {
  const file = PREDICTIONS.get(version);
  return Boolean(file?.scorers?.[scorer]);
}

/** Look up `score(target, candidate)` from the bundled predictions file.
 *  Returns `undefined` if the file or scorer is missing for this version. */
export function scoreFromPredictions(
  version: string,
  scorer: Metric,
  target: string,
  candidate: string,
): number | undefined {
  const file = PREDICTIONS.get(version);
  const map = file?.scorers?.[scorer];
  if (!map) return undefined;
  return map[`${target}__${candidate}`] ?? map[`${candidate}__${target}`];
}

/** All `(candidate, score)` pairs for a target. Used by discoverCandidates
 *  to rank non-known partners by an offline-trained scorer. */
export function predictionsForTarget(
  version: string,
  scorer: Metric,
  target: string,
): Map<string, number> {
  const file = PREDICTIONS.get(version);
  const map = file?.scorers?.[scorer];
  const out = new Map<string, number>();
  if (!map) return out;
  const prefix = `${target}__`;
  const suffix = `__${target}`;
  for (const [key, val] of Object.entries(map)) {
    if (key.startsWith(prefix)) out.set(key.slice(prefix.length), val);
    else if (key.endsWith(suffix)) out.set(key.slice(0, key.length - suffix.length), val);
  }
  return out;
}

export function availablePredictionVersions(): string[] {
  return [...PREDICTIONS.keys()];
}
