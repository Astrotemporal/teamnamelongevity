/**
 * Build a `Subnetwork` from the schema-driven snapshot for a focal protein.
 *
 * Distinct from `projectSubnetwork` (which is k=1 and used by the explorer):
 * this one walks k-hops out from focal so the benchmark surface shows the
 * same kind of dense neighborhood the curated `SUBNETWORKS` used to show.
 *
 * Why this exists: `/benchmarks` used to import hand-curated subnetworks from
 * `src/data/networks.ts`. Refactoring (task #29) makes the page schema-driven:
 * the only hand-curated element is the focal-protein roster + editorial copy
 * (`src/data/focals.ts`). Per-edge scores, neighborhood, partners — all come
 * from the snapshot the Rust aggregator emitted.
 */
import { currentVersionFor, loadDataset } from "@/data/proteins";
import type { Subnetwork, NodeData, EdgeData } from "@/data/networks";
import type { Domain, ProteinDataset } from "@/data/proteins.schema";

interface SelectOptions {
  /** Hops out from the focal protein. Defaults to 2 so the panel matches the
   *  density of the legacy curated networks. */
  hops?: number;
  /** Cap the total neighborhood size so the 3D viewer + comparison surface
   *  don't blow up on dense focal proteins. Defaults to 24. */
  maxNodes?: number;
}

export function selectFocalNetwork(
  focal: string,
  domain: Domain,
  options: SelectOptions = {},
): Subnetwork | undefined {
  const version = currentVersionFor(domain);
  if (!version) return undefined;
  const snapshot = loadDataset(version);
  return buildNetwork(snapshot, focal, options);
}

/** Internal — exposed for tests + composition. */
export function buildNetwork(
  snapshot: ProteinDataset,
  focal: string,
  options: SelectOptions = {},
): Subnetwork | undefined {
  const focalRecord = snapshot.proteins.find((p) => p.symbol === focal);
  if (!focalRecord) return undefined;

  const hops = options.hops ?? 2;
  const maxNodes = options.maxNodes ?? 24;

  // BFS to `hops` depth.
  const distance = new Map<string, number>([[focal, 0]]);
  const frontier: string[] = [focal];
  while (frontier.length > 0) {
    const sym = frontier.shift()!;
    const d = distance.get(sym)!;
    if (d >= hops) continue;
    for (const e of snapshot.edges) {
      const other = e.a === sym ? e.b : e.b === sym ? e.a : undefined;
      if (!other) continue;
      if (distance.has(other)) continue;
      distance.set(other, d + 1);
      frontier.push(other);
      if (distance.size >= maxNodes) break;
    }
    if (distance.size >= maxNodes) break;
  }

  const proteinsBySym = new Map(snapshot.proteins.map((p) => [p.symbol, p]));
  const memberSet = new Set(distance.keys());

  // Build nodes ordered by (focal first, then by distance, then by symbol)
  const nodes: NodeData[] = [...distance.keys()]
    .sort((a, b) => {
      if (a === focal) return -1;
      if (b === focal) return 1;
      const da = distance.get(a)!;
      const db = distance.get(b)!;
      if (da !== db) return da - db;
      return a.localeCompare(b);
    })
    .map((sym) => ({
      id: sym,
      label: sym,
      role: pickRole(proteinsBySym.get(sym)?.attributes ?? []),
      focal: sym === focal,
    }));

  // Edges restricted to the member set. Per-method scores come from the
  // snapshot's `scores` map when populated by the aggregator's --with-models pass;
  // otherwise default to 0 (rendered as a thin line, no false signal).
  const edges: EdgeData[] = [];
  for (const e of snapshot.edges) {
    if (!memberSet.has(e.a) || !memberSet.has(e.b)) continue;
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

  return {
    id: focal.toLowerCase(),
    focal,
    title: `${focal} — ${snapshot.domain} neighborhood (${snapshot.datasetVersion.label})`,
    context: `${edges.length} edge${edges.length === 1 ? "" : "s"} across ${nodes.length} node${nodes.length === 1 ? "" : "s"} · k=${hops}-hop from focal in current eval snapshot.`,
    longevity: focalRecord.domainRelevance?.[snapshot.domain],
    nodes,
    edges,
  };
}

/** Prefer a concrete biology role attribute (kinase, deacetylase, etc.) over
 *  the more abstract ones (signaling, ddr, mendelian, etc.) — the comparison
 *  surface uses this as a single-line per-node descriptor. */
const ROLE_PREFERENCE = [
  "kinase",
  "phosphatase",
  "deacetylase",
  "acetyltransferase",
  "transcription-factor",
  "e3-ligase",
  "receptor",
  "scaffold",
  "coactivator",
  "corepressor",
  "driver",
  "oncogene",
  "tumor-suppressor",
  "mendelian",
  "lysosomal",
  "ciliopathy",
  "channelopathy",
  "mitochondrial-disease",
];

function pickRole(attrs: string[]): string | undefined {
  for (const k of ROLE_PREFERENCE) if (attrs.includes(k)) return k;
  return attrs[0];
}
