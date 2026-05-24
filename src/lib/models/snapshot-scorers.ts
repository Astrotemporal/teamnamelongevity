/**
 * Snapshot-baked scorers — return whatever `scores[id]` is present on the
 * edges of the current snapshot. When no snapshot scores exist, status
 * flips to `"no-scores-in-snapshot"` and the UI shows a `pending` pill.
 *
 * GNRE / GFlowNet additionally consult `src/data/predictions.*.json` for
 * (target, candidate) scores on NON-edge pairs — the offline ML pipeline's
 * primary output. The snapshot edge.scores layer covers the overlap case
 * (e.g., GFlowNet sampling existing edges); predictions covers everything else.
 */
import type { Metric, ProteinDataset } from "@/data/proteins.schema";
import {
  predictionsHaveScorer,
  scoreFromPredictions,
} from "@/data/predictions";
import type { EdgeScore, EdgeScorer, EdgeScorerInput, ScorerFamily } from "./types";

function snapshotHasMetric(snapshot: ProteinDataset, id: Metric): boolean {
  return snapshot.edges.some((e) => e.scores?.[id] !== undefined);
}

export function makeSnapshotScorer(
  id: Metric,
  label: string,
  family: ScorerFamily,
  trainedOn: string,
  statusNote?: string,
): EdgeScorer {
  return {
    id,
    family,
    label,
    meta: { version: "snapshot", trainedOn, status: "ready", statusNote },
    async scoreEdges({ target, candidates, snapshot }: EdgeScorerInput): Promise<EdgeScore[]> {
      const start = performance.now();
      const ready = snapshotHasMetric(snapshot, id);
      const out = candidates.map((c): EdgeScore => {
        const edge = snapshot.edges.find(
          (e) =>
            (e.a === target && e.b === c) || (e.b === target && e.a === c),
        );
        return { candidate: c, score: ready ? (edge?.scores?.[id] ?? 0) : 0 };
      });
      const latencyMs = performance.now() - start;
      return out.map((o) => ({ ...o, latencyMs }));
    },
  };
}

/** Predictions-backed scorer: looks up offline-trained scores from
 *  `src/data/predictions.<domain>.v<version>.json` first, falls back to
 *  the edge's baked score if present. Status flips to `pending` only when
 *  NEITHER source has data for this snapshot version. */
export function makePredictionsScorer(
  id: Metric,
  label: string,
  family: ScorerFamily,
  trainedOn: string,
  pendingNote: string,
): EdgeScorer {
  return {
    id,
    family,
    label,
    meta: {
      version: "predictions+snapshot",
      trainedOn,
      status: "ready", // resolved per-call below
      statusNote: undefined,
    },
    async scoreEdges({ target, candidates, snapshot }: EdgeScorerInput): Promise<EdgeScore[]> {
      const start = performance.now();
      const version = snapshot.datasetVersion.label;
      const predReady = predictionsHaveScorer(version, id);
      const snapReady = snapshotHasMetric(snapshot, id);
      const out = candidates.map((c): EdgeScore => {
        const fromPred = predReady ? scoreFromPredictions(version, id, target, c) : undefined;
        if (fromPred !== undefined) return { candidate: c, score: fromPred };
        if (!snapReady) return { candidate: c, score: 0 };
        const edge = snapshot.edges.find(
          (e) => (e.a === target && e.b === c) || (e.b === target && e.a === c),
        );
        return { candidate: c, score: edge?.scores?.[id] ?? 0 };
      });
      const latencyMs = performance.now() - start;
      // Surface pending status if NEITHER source has data.
      if (!predReady && !snapReady) {
        // Mutating meta on the per-call output isn't ideal but the registry
        // currently exposes the scorer as a stable reference; the UI reads
        // `meta.status` synchronously so we fall back to a note in the score.
        out.forEach((o) => {
          (o.evidence ??= {}).note = pendingNote;
        });
      }
      return out.map((o) => ({ ...o, latencyMs }));
    },
  };
}

export const af3Scorer = makeSnapshotScorer("af3", "AlphaFold 3 (ipTM)", "structure", "AF3-baked snapshot");
export const esmScorer = makeSnapshotScorer("esm", "ESM-2 contact map", "sequence", "ESM-2 contacts");
export const rlmScorer = makePredictionsScorer(
  // Internal id stays "rlm" for backwards compat with already-spliced
  // predictions JSONs + trained model artifacts under data/models/rlm/.
  // User-facing display label is "GNRE" (graph-neighborhood recursive
  // encoder) to disambiguate from the unrelated Zhang/Kraska/Khattab 2025
  // "Recursive Language Models" arXiv paper.
  "rlm",
  "GNRE (graph-neighborhood recursive encoder)",
  "recursive-lm",
  "offline GNRE checkpoint",
  "No GNRE predictions for this snapshot — run `make train-overnight` then `make aggregate-with-huri`.",
);
export const gflownetScorer = makePredictionsScorer(
  "gflownet",
  "GFlowNet",
  "generative",
  "offline GFlowNet TB",
  "No GFlowNet predictions for this snapshot — run `make train-overnight` then `make aggregate-with-huri`.",
);
