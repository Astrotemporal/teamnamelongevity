/**
 * Single source of truth for all edge scorers. Add a model = one entry.
 * Order here drives the order in the UI dropdowns.
 */
import type { Metric } from "@/data/proteins.schema";
import type { EdgeScorer } from "./types";
import { l3Scorer, cnScorer, aaScorer, raScorer } from "./topology";
import { af3Scorer, esmScorer, rlmScorer, gflownetScorer } from "./snapshot-scorers";
import { makeEnsembleScorer } from "./ensemble";

const components: EdgeScorer[] = [
  l3Scorer,
  cnScorer,
  aaScorer,
  raScorer,
  af3Scorer,
  esmScorer,
  rlmScorer,
  gflownetScorer,
];

export const SCORERS: EdgeScorer[] = [...components, makeEnsembleScorer(components)];

export function getScorer(id: Metric): EdgeScorer | undefined {
  return SCORERS.find((s) => s.id === id);
}

export function listScorers(): EdgeScorer[] {
  return SCORERS;
}
