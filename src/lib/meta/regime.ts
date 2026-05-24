import type { EdgeData, Method } from "@/data/networks";

export type Regime = "topology" | "structure" | "sequence" | "abstain";

export interface RegimeChoice {
  regime: Regime;
  /** The winning method's score, in [0, 1] */
  confidence: number;
  /** The method that won (undefined for 'abstain') */
  method?: Method;
}

const METHOD_BY_REGIME: Record<Exclude<Regime, "abstain">, Method> = {
  topology: "l3",
  structure: "af3",
  sequence: "esm",
};

const REGIME_BY_METHOD: Record<Method, Exclude<Regime, "abstain">> = {
  l3: "topology",
  af3: "structure",
  esm: "sequence",
};

/**
 * Placeholder gating heuristic. The real meta-model will be a small NN
 * trained on L3 + AlphaFold 3 + ESM-2 outputs (plus features from any
 * experimental models we ship). For now we pick the regime whose method
 * scores the edge highest, abstaining when no method clears τ.
 */
export function pickRegime(edge: EdgeData, tau = 0.5): RegimeChoice {
  let best: { method: Method; score: number } | null = null;
  for (const [m, s] of Object.entries(edge.scores) as [Method, number][]) {
    if (!best || s > best.score) best = { method: m, score: s };
  }
  if (!best || best.score < tau) {
    return { regime: "abstain", confidence: best ? best.score : 0 };
  }
  return {
    regime: REGIME_BY_METHOD[best.method],
    confidence: best.score,
    method: best.method,
  };
}

export const REGIME_COLORS: Record<Regime, string> = {
  topology: "#BE123C", // crimson (matches accent)
  structure: "#1D4ED8", // blue
  sequence: "#15803D", // green
  abstain: "rgba(148, 163, 184, 0.35)",
};

export const REGIME_LABELS: Record<Regime, string> = {
  topology: "Topology (L3)",
  structure: "Structure (AF3)",
  sequence: "Sequence (ESM-2)",
  abstain: "Abstain",
};

export { METHOD_BY_REGIME };
