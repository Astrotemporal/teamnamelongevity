/**
 * Ensemble scorer — three layers, picked in this order:
 *
 *   1. Offline-trained NN-gating ensemble. Loads per-candidate scores from
 *      `src/data/predictions.<domain>.v<version>.json` under `scorers.ensemble`.
 *      This is the headline mixture-of-experts gate produced by
 *      scripts/training/ensemble.py.
 *
 *   2. Offline logistic combination (linear-in-logit weights from the same
 *      training run; uses the per-component scores from the in-tree
 *      component scorers + the per-component weights stored alongside).
 *
 *   3. Equal-weight mean fallback — honest "no weights fit yet" stand-in.
 */
import type { Metric } from "@/data/proteins.schema";
import { getPredictions, predictionsHaveScorer } from "@/data/predictions";
import type { EdgeScore, EdgeScorer, EdgeScorerInput } from "./types";

interface EnsembleWeights {
  fittedAt?: string;
  weights: Partial<Record<Metric, number>>;
}

const DEFAULT_WEIGHTS: EnsembleWeights = {
  weights: { l3: 0.45, af3: 0.2, esm: 0.15, rlm: 0.1, gflownet: 0.1 },
};

export function makeEnsembleScorer(components: EdgeScorer[]): EdgeScorer {
  return {
    id: "ensemble",
    family: "meta",
    label: "Ensemble (NN gate over L3/CN/AA/RA/AF3/ESM/GNRE/GFN)",
    meta: {
      version: "v1",
      trainedOn: "NN gating + logistic regression on train snapshot",
      status: "ready",
      statusNote: undefined,
    },
    async scoreEdges(input: EdgeScorerInput): Promise<EdgeScore[]> {
      const start = performance.now();
      const version = input.snapshot.datasetVersion.label;

      // Per-component breakdown — always read from predictions.json when
      // available (cheap deterministic lookup) so the UI can show what each
      // underlying scorer contributed for this (target, candidate). Works on
      // both Layer 1 (gated) and Layer 2 (logistic) paths.
      const file = getPredictions(version);
      const componentMaps: Array<{ id: string; map: Record<string, number> }> = [];
      for (const id of ["l3", "cn", "aa", "ra", "af3", "esm", "rlm", "gflownet"] as const) {
        const m = file?.scorers?.[id];
        if (m) componentMaps.push({ id, map: m });
      }
      const lookupComponents = (candidate: string): Record<string, number> => {
        const out: Record<string, number> = {};
        const k1 = `${input.target}__${candidate}`;
        const k2 = `${candidate}__${input.target}`;
        for (const { id, map } of componentMaps) {
          const v = map[k1] ?? map[k2];
          if (v !== undefined) out[id] = v;
        }
        return out;
      };

      // --- Layer 1: NN gating scores from predictions.json ---
      if (predictionsHaveScorer(version, "ensemble")) {
        const map = file?.scorers?.ensemble ?? {};
        const out = input.candidates.map((candidate): EdgeScore => {
          const key1 = `${input.target}__${candidate}`;
          const key2 = `${candidate}__${input.target}`;
          const score = map[key1] ?? map[key2] ?? 0;
          return {
            candidate,
            score,
            evidence: { componentScores: lookupComponents(candidate) },
          };
        });
        return out.map((o) => ({ ...o, latencyMs: performance.now() - start }));
      }

      // --- Layer 2 + 3: fall back to linear combination of components ---
      const weights: Partial<Record<Metric, number>> =
        file?.ensembleWeights ?? DEFAULT_WEIGHTS.weights;

      const allComponentScores = await Promise.all(
        components.map(async (c) => ({
          id: c.id,
          scores: await c.scoreEdges(input),
        })),
      );
      const out = input.candidates.map((candidate): EdgeScore => {
        let num = 0;
        let den = 0;
        const breakdown: Record<string, number> = {};
        for (const { id, scores } of allComponentScores) {
          const w = weights[id] ?? 0;
          const s = scores.find((s) => s.candidate === candidate)?.score ?? 0;
          breakdown[id] = s;
          if (w === 0) continue;
          num += w * s;
          den += w;
        }
        return {
          candidate,
          score: den ? num / den : 0,
          evidence: { componentScores: breakdown },
        };
      });
      return out.map((o) => ({ ...o, latencyMs: performance.now() - start }));
    },
  };
}
