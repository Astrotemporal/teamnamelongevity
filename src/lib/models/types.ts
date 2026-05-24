/**
 * Shared interface every edge-scoring model implements. New models register
 * in `registry.ts` — Discoveries / Recovery / MetaModel iterate the registry,
 * never branching on `id`.
 */
import type { Metric, ProteinDataset } from "@/data/proteins.schema";

/** Per-model evidence shape. Must remain JSON-serializable (server fns). */
export interface ScorerEvidence {
  /** GFlowNet subgraph node list */
  subgraph?: string[];
  /** GFlowNet sampled flow value */
  flow?: number;
  /** Free-form note string from the model */
  note?: string;
  /**
   * For ensemble/meta scorers: the per-component score that fed into the
   * gated/linear fusion for this (target, candidate). Lets the UI show what
   * each underlying model thought before the gate combined them.
   */
  componentScores?: Record<string, number>;
}

export interface EdgeScore {
  candidate: string;
  score: number;
  evidence?: ScorerEvidence;
  latencyMs?: number;
}

export interface EdgeScorerInput {
  target: string;
  targetOrf?: string;
  candidates: string[];
  snapshot: ProteinDataset;
}

export type ScorerFamily =
  | "topology"
  | "structure"
  | "sequence"
  | "recursive-lm"
  | "generative"
  | "meta";

export type ScorerStatus = "ready" | "pending" | "no-scores-in-snapshot";

export interface EdgeScorerMeta {
  version: string;
  trainedOn: string;
  checkpoint?: string;
  status: ScorerStatus;
  /** Human-readable note shown when status !== "ready". */
  statusNote?: string;
}

export interface EdgeScorer {
  id: Metric;
  family: ScorerFamily;
  label: string;
  meta: EdgeScorerMeta;
  scoreEdges(input: EdgeScorerInput): Promise<EdgeScore[]>;
}
