import Graph from "graphology";
import { density } from "graphology-metrics/graph";
import { degreeCentrality } from "graphology-metrics/centrality/degree";
import betweennessCentrality from "graphology-metrics/centrality/betweenness";
import closenessCentrality from "graphology-metrics/centrality/closeness";
import type { Method, Subnetwork } from "@/data/networks";

export interface TopologyMetrics {
  nodes: number;
  edges: number;
  density: number;
  avgDegree: number;
  /** Focal-protein centrality scores, normalized */
  focal: {
    degree: number;
    betweenness: number;
    closeness: number;
  } | null;
  /** Top 5 nodes by degree */
  hubs: { id: string; degree: number }[];
}

export function computeMetrics(
  network: Subnetwork,
  method: Method,
  threshold: number,
): TopologyMetrics {
  const g = new Graph({ multi: false, type: "undirected" });
  for (const n of network.nodes) g.addNode(n.id);
  for (const e of network.edges) {
    if (e.scores[method] < threshold) continue;
    if (!g.hasNode(e.source) || !g.hasNode(e.target)) continue;
    if (!g.hasEdge(e.source, e.target)) g.addEdge(e.source, e.target);
  }

  const nodes = g.order;
  const edges = g.size;
  const avgDegree = nodes ? (2 * edges) / nodes : 0;

  // graphology-metrics centrality fns can throw on empty graphs; guard.
  let deg: Record<string, number> = {};
  let bet: Record<string, number> = {};
  let clo: Record<string, number> = {};
  if (edges > 0) {
    try {
      deg = degreeCentrality(g);
      bet = betweennessCentrality(g, { normalized: true });
      clo = closenessCentrality(g);
    } catch {
      // fall through with empty maps
    }
  }

  const focalNode = network.nodes.find((n) => n.focal);
  const focal = focalNode
    ? {
        degree: deg[focalNode.id] ?? 0,
        betweenness: bet[focalNode.id] ?? 0,
        closeness: clo[focalNode.id] ?? 0,
      }
    : null;

  const hubs = Object.entries(deg)
    .map(([id, d]) => ({ id, degree: d }))
    .sort((a, b) => b.degree - a.degree)
    .slice(0, 5);

  return {
    nodes,
    edges,
    density: edges ? density(g) : 0,
    avgDegree,
    focal,
    hubs,
  };
}
