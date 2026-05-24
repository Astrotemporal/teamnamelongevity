/**
 * Project a `ProteinDataset` slice into the legacy `Subnetwork` shape that
 * `MolStarViewer` + `SigmaGraph` consume. Kept narrow + viewer-facing: we
 * pull the focal protein, its direct neighbors, and edges between them only.
 *
 * Why this exists: the viewers were built against the curated mock subnetworks
 * (src/data/networks.ts). The explorer holds the new schema-driven snapshots.
 * Rather than rewrite the viewers, we adapt at the boundary.
 */
import type { Subnetwork, NodeData, EdgeData } from "@/data/networks";
import type { ProteinDataset } from "@/data/proteins.schema";

export function projectSubnetwork(
  snapshot: ProteinDataset,
  focal: string,
): Subnetwork | undefined {
  const focalRecord = snapshot.proteins.find((p) => p.symbol === focal);
  if (!focalRecord) return undefined;

  const neighborSet = new Set<string>([focal]);
  for (const e of snapshot.edges) {
    if (e.a === focal) neighborSet.add(e.b);
    else if (e.b === focal) neighborSet.add(e.a);
  }

  const proteinsBySym = new Map(snapshot.proteins.map((p) => [p.symbol, p]));
  const nodes: NodeData[] = [...neighborSet].sort().map((sym) => ({
    id: sym,
    label: sym,
    role: proteinsBySym.get(sym)?.attributes?.[0],
    focal: sym === focal,
  }));

  const edges: EdgeData[] = [];
  for (const e of snapshot.edges) {
    if (!neighborSet.has(e.a) || !neighborSet.has(e.b)) continue;
    edges.push({
      source: e.a,
      target: e.b,
      scores: {
        l3: e.scores?.l3 ?? 0,
        af3: e.scores?.af3 ?? 0,
        esm: e.scores?.esm ?? 0,
      },
      experimental: (e.sources?.length ?? 0) > 0,
    });
  }

  const longevity = focalRecord.domainRelevance?.longevity;

  return {
    id: focal.toLowerCase(),
    focal,
    title: `${focal} — neighborhood (${snapshot.datasetVersion.label})`,
    context:
      `Direct partners in the current snapshot. ${edges.length} edge${edges.length === 1 ? "" : "s"} between ${nodes.length} node${nodes.length === 1 ? "" : "s"}.`,
    longevity,
    nodes,
    edges,
  };
}
