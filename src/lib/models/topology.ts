/**
 * Topology scorers — pure-graph predictors derived from snapshot adjacency.
 * L3 / CN / AA / RA are classical link-prediction scores. They're the
 * "always available" baseline — they only need the edge list.
 */
import type { EdgeScore, EdgeScorer, EdgeScorerInput } from "./types";

function neighborhood(snapshot: EdgeScorerInput["snapshot"], sym: string): Set<string> {
  const out = new Set<string>();
  for (const e of snapshot.edges) {
    if (e.a === sym) out.add(e.b);
    else if (e.b === sym) out.add(e.a);
  }
  return out;
}

function degreeMap(snapshot: EdgeScorerInput["snapshot"]): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of snapshot.edges) {
    m.set(e.a, (m.get(e.a) ?? 0) + 1);
    m.set(e.b, (m.get(e.b) ?? 0) + 1);
  }
  return m;
}

function buildAdj(snapshot: EdgeScorerInput["snapshot"]): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  for (const e of snapshot.edges) {
    if (!adj.has(e.a)) adj.set(e.a, new Set());
    if (!adj.has(e.b)) adj.set(e.b, new Set());
    adj.get(e.a)!.add(e.b);
    adj.get(e.b)!.add(e.a);
  }
  return adj;
}

function scoreL3(adj: Map<string, Set<string>>, deg: Map<string, number>, u: string, v: string): number {
  // L3(u, v) = Σ over length-3 paths u-x-y-v of 1 / sqrt(deg(x) * deg(y))
  const Nu = adj.get(u);
  const Nv = adj.get(v);
  if (!Nu || !Nv) return 0;
  let sum = 0;
  for (const x of Nu) {
    if (x === v) continue;
    const Nx = adj.get(x);
    if (!Nx) continue;
    for (const y of Nx) {
      if (y === u || y === v) continue;
      if (!Nv.has(y)) continue;
      const dx = deg.get(x) ?? 1;
      const dy = deg.get(y) ?? 1;
      sum += 1 / Math.sqrt(dx * dy);
    }
  }
  return sum;
}

function makeTopologyScorer(
  id: "l3" | "cn" | "aa" | "ra",
  label: string,
): EdgeScorer {
  return {
    id,
    family: "topology",
    label,
    meta: { version: "v1", trainedOn: "snapshot-adjacency", status: "ready" },
    async scoreEdges({ target, candidates, snapshot }: EdgeScorerInput): Promise<EdgeScore[]> {
      const start = performance.now();
      const adj = buildAdj(snapshot);
      const deg = degreeMap(snapshot);
      const Nu = adj.get(target) ?? new Set<string>();
      const out = candidates.map((c): EdgeScore => {
        const Nv = adj.get(c) ?? new Set<string>();
        let s = 0;
        if (id === "cn" || id === "aa" || id === "ra") {
          for (const x of Nu) {
            if (!Nv.has(x)) continue;
            if (id === "cn") s += 1;
            else if (id === "aa") s += 1 / Math.log((deg.get(x) ?? 2) + 1);
            else s += 1 / (deg.get(x) ?? 1);
          }
        } else {
          s = scoreL3(adj, deg, target, c);
        }
        return { candidate: c, score: s };
      });
      // Min-max normalize so scores are comparable across metrics.
      const max = Math.max(0, ...out.map((o) => o.score));
      if (max > 0) out.forEach((o) => (o.score = o.score / max));
      const latencyMs = performance.now() - start;
      return out.map((o) => ({ ...o, latencyMs }));
    },
  };
}

export const l3Scorer = makeTopologyScorer("l3", "L3 (length-3 paths)");
export const cnScorer = makeTopologyScorer("cn", "Common Neighbors");
export const aaScorer = makeTopologyScorer("aa", "Adamic–Adar");
export const raScorer = makeTopologyScorer("ra", "Resource Allocation");
