// Extracts the longevity seed (symbols, edges, uniprot map, KNOWN_ATTRIBUTES)
// from the existing src/data/{networks,uniprot,proteins}.ts files using regex
// parsers. Run once: `node scripts/extract-longevity-seed.mjs`
//
// Output: data/seed/longevity-seed.json — consumed by `ppi-sources::seed`.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

const networks = fs.readFileSync(path.join(root, "src/data/networks.ts"), "utf8");
const uniprot = fs.readFileSync(path.join(root, "src/data/uniprot.ts"), "utf8");
const proteins = fs.readFileSync(path.join(root, "src/data/proteins.ts"), "utf8");

// --- 1. UNIPROT_BY_SYMBOL ----------------------------------------------------
// Lines like:   SIRT1: "Q96EB6",
const uniprotMap = {};
{
  const m = uniprot.match(/UNIPROT_BY_SYMBOL\s*:\s*Record<string,\s*string>\s*=\s*\{([\s\S]*?)\};/);
  if (!m) throw new Error("UNIPROT_BY_SYMBOL not found");
  const body = m[1];
  for (const line of body.split("\n")) {
    const km = line.match(/^\s*([A-Za-z0-9_-]+)\s*:\s*"([^"]+)"\s*,?\s*(?:\/\/.*)?$/);
    if (km) uniprotMap[km[1]] = km[2];
  }
}

// --- 2. KNOWN_ATTRIBUTES (inlined; originally in proteins.ts before the
// runtime swap to JSON imports). Extended to cover cancer-network proteins
// pulled from src/data/networks.ts (FGFR3 + TP53 subnetworks).
const _ = proteins; // keep the file load for any future inspection
const attributesMap = {
  // longevity axis
  SIRT1: ["deacetylase", "longevity-associated", "metabolic"],
  SIRT3: ["deacetylase", "metabolic"],
  FOXO3: ["transcription-factor", "longevity-associated"],
  FOXO1: ["transcription-factor"],
  MTOR: ["kinase", "signaling", "longevity-associated"],
  RPTOR: ["scaffold", "signaling"],
  RICTOR: ["scaffold", "signaling"],
  AKT1: ["kinase", "signaling"],
  PIK3CA: ["kinase", "signaling", "driver", "oncogene"],
  PTEN: ["phosphatase", "tumor-suppressor"],
  TP53: ["transcription-factor", "tumor-suppressor", "ddr", "cgc-tier1"],
  MDM2: ["e3-ligase", "oncogene"],
  BRCA1: ["ddr", "tumor-suppressor", "cgc-tier1"],
  ATM: ["kinase", "ddr"],
  ATR: ["kinase", "ddr"],
  CHEK1: ["kinase", "ddr"],
  CHEK2: ["kinase", "ddr"],
  EP300: ["acetyltransferase", "coactivator"],
  HDAC1: ["deacetylase", "corepressor"],
  KAT2B: ["acetyltransferase"],
  NCOR1: ["corepressor"],
  PRKAA1: ["kinase", "metabolic", "signaling"],
  TSC1: ["scaffold", "signaling", "tumor-suppressor"],
  TSC2: ["scaffold", "signaling", "tumor-suppressor"],
  RHEB: ["signaling"],
  ULK1: ["kinase", "autophagy"],
  ATG13: ["autophagy"],
  ATG12: ["autophagy"],
  BNIP3: ["autophagy", "apoptosis"],
  CDKN1A: ["senescence"],
  CDKN1B: ["senescence"],
  BAX: ["apoptosis"],
  BBC3: ["apoptosis"],
  BCL2L11: ["apoptosis"],
  SOD2: ["metabolic"],
  CAT: ["metabolic"],
  PGC1A: ["coactivator", "metabolic"],
  CLOCK: ["transcription-factor"],
  ARNTL: ["transcription-factor"],
  FGFR3: ["receptor", "kinase", "driver", "oncogene"],
  MYC: ["transcription-factor", "oncogene", "cgc-tier1"],
  RB1: ["tumor-suppressor", "cgc-tier1"],
  CCND1: ["oncogene", "senescence"],
  // cancer-network extensions (RTK-MAPK + DDR)
  TACC3: ["scaffold"],
  FGF1: ["signaling"],
  FGF2: ["signaling"],
  FGF9: ["signaling"],
  FRS2: ["signaling"],
  GRB2: ["signaling"],
  SOS1: ["signaling"],
  HRAS: ["signaling", "oncogene"],
  MAPK1: ["kinase", "signaling"],
  MAP2K1: ["kinase", "signaling"],
  STAT1: ["transcription-factor", "signaling"],
  STAT3: ["transcription-factor", "signaling", "oncogene"],
  PLCG1: ["signaling"],
  MDM4: ["e3-ligase"],
  USP7: ["e3-ligase"],
};

// --- 3. SUBNETWORKS — extract sirt1, foxo3, mtor only ------------------------
function extractSubnetwork(name) {
  const re = new RegExp(`const\\s+${name}\\s*:\\s*Subnetwork\\s*=\\s*\\{([\\s\\S]*?)\\n\\};`);
  const m = networks.match(re);
  if (!m) throw new Error(`subnetwork ${name} not found`);
  const body = m[1];

  // nodes block
  const nodesRe = /nodes:\s*\[([\s\S]*?)\],\s*\n\s*edges:/;
  const nm = body.match(nodesRe);
  if (!nm) throw new Error(`${name}: nodes block not found`);
  const nodeIds = [];
  for (const om of nm[1].matchAll(/\{\s*id:\s*"([^"]+)"/g)) nodeIds.push(om[1]);

  // edges block — slice from `edges: [` to the last `]` in the body.
  const idx = body.indexOf("edges:");
  if (idx < 0) throw new Error(`${name}: edges field not found`);
  const after = body.slice(idx);
  const openBracket = after.indexOf("[");
  const closeBracket = after.lastIndexOf("]");
  if (openBracket < 0 || closeBracket < 0) throw new Error(`${name}: edges block malformed`);
  const edgesBody = after.slice(openBracket + 1, closeBracket);

  const edges = [];
  for (const e of edgesBody.matchAll(
    /mk\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*(true|false))?\s*\)/g,
  )) {
    edges.push({
      source: e[1],
      target: e[2],
      l3: parseFloat(e[3]),
      af3: parseFloat(e[4]),
      esm: parseFloat(e[5]),
      experimental: e[6] === "true",
    });
  }
  return { nodes: nodeIds, edges };
}

function buildSeed(domain, subnetIds, description) {
  const nets = subnetIds.map((id) => ({ id, ...extractSubnetwork(id) }));
  const symbolSet = new Set();
  for (const n of nets) for (const s of n.nodes) symbolSet.add(s);
  const symbols = [...symbolSet].sort();

  const edgeMap = new Map();
  for (const n of nets) {
    for (const e of n.edges) {
      const [a, b] = [e.source, e.target].sort();
      const key = `${a}__${b}`;
      if (edgeMap.has(key)) continue;
      edgeMap.set(key, { a, b, l3: e.l3, af3: e.af3, esm: e.esm, experimental: e.experimental });
    }
  }
  const edges = [...edgeMap.values()].sort((x, y) =>
    `${x.a}__${x.b}`.localeCompare(`${y.a}__${y.b}`),
  );

  const attributes = {};
  const uniprotForSymbols = {};
  for (const s of symbols) {
    if (attributesMap[s]) attributes[s] = attributesMap[s];
    if (uniprotMap[s]) uniprotForSymbols[s] = uniprotMap[s];
  }

  return {
    domain,
    description,
    symbols,
    uniprot: uniprotForSymbols,
    attributes,
    edges,
  };
}

function writeSeed(domain, payload) {
  const outPath = path.join(root, `data/seed/${domain}-seed.json`);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2) + "\n");
  console.error(
    `wrote ${outPath} — ${payload.symbols.length} symbols, ${payload.edges.length} edges`,
  );
}

// Longevity: SIRT1 / FOXO3 / MTOR axes.
writeSeed(
  "longevity",
  buildSeed(
    "longevity",
    ["sirt1", "foxo3", "mtor"],
    "Seed extracted from src/data/networks.ts longevity subnetworks (sirt1+foxo3+mtor), deduplicated + lex-sorted. Edge scores l3/af3/esm are hand-curated mock values carried over from the prior in-memory synthesis.",
  ),
);

// Cancer: FGFR3 (RTK/MAPK pilot) + TP53 (DDR positive control).
writeSeed(
  "cancer",
  buildSeed(
    "cancer",
    ["fgfr3", "tp53"],
    "Seed extracted from src/data/networks.ts cancer subnetworks (fgfr3 RTK-MAPK + tp53 DDR positive-control). Edge scores l3/af3/esm carried over from the seed; protein attributes will gain CGC-tier / driver labels once COSMIC overlays land.",
  ),
);
