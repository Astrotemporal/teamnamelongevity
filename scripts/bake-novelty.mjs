/**
 * Bake the publication-novelty cache for every (target, candidate) pair in
 * every domain's snapshot — writes src/data/novelty.<domain>.v<version>.json
 * which the Lovable runtime imports via Vite at build time.
 *
 * Strategy:
 *   - For each domain (longevity, cancer, rare-disease):
 *     - Load the train snapshot's edges; the universe = its proteins.
 *     - For each recipe target, fetch novelty against the top-N candidate
 *       partners surfaced by the snapshot (degree-ordered).
 *   - Europe PMC's public REST is unauthenticated; we pace at ~3 req/sec to
 *     stay polite. If BRIGHTDATA_API_KEY is set in env, we fall back to it
 *     when a direct query fails (rate-limited).
 *
 * Output schema (one file per snapshot):
 *   {
 *     "version": "longevity@2024-06",
 *     "domain":  "longevity",
 *     "fetchedAt": "ISO",
 *     "source":  "europepmc",
 *     "pairs":   { "A__B": { "hits": N, "novelty": F }, ... }   // A < B
 *   }
 *
 * Usage:
 *   node scripts/bake-novelty.mjs                # all 3 domains, top-32 candidates per target
 *   node scripts/bake-novelty.mjs longevity      # just one domain
 *   TOP_N=64 node scripts/bake-novelty.mjs       # widen candidate scope
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

const DOMAINS_ARG = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const DOMAINS = DOMAINS_ARG.length > 0 ? DOMAINS_ARG : ["longevity", "cancer", "rare-disease"];
const TOP_N = Number(process.env.TOP_N ?? 32);
const DELAY_MS = Number(process.env.DELAY_MS ?? 350);
const EPMC = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";
const BRIGHTDATA_KEY = process.env.BRIGHTDATA_API_KEY;

function noveltyFromHits(hits) {
  return 1 / (1 + Math.log1p(hits));
}

function pairKey(a, b) {
  return a < b ? `${a}__${b}` : `${b}__${a}`;
}

async function queryEPMC(target, candidate) {
  const query = `(${target} AND ${candidate})`;
  const url = `${EPMC}?query=${encodeURIComponent(query)}&format=json&resultType=lite&pageSize=1`;
  const r = await fetch(url, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(`europepmc ${r.status}`);
  const j = await r.json();
  return Number(j.hitCount) || 0;
}

async function queryBrightData(target, candidate) {
  if (!BRIGHTDATA_KEY) throw new Error("no key");
  const zone = process.env.BRIGHTDATA_ZONE ?? "web_unlocker";
  const url = `${EPMC}?query=${encodeURIComponent(`(${target} AND ${candidate})`)}&format=json&resultType=lite&pageSize=1`;
  const r = await fetch("https://api.brightdata.com/request", {
    method: "POST",
    headers: { Authorization: `Bearer ${BRIGHTDATA_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ zone, url, format: "raw" }),
  });
  if (!r.ok) throw new Error(`brightdata ${r.status}`);
  const txt = await r.text();
  const j = JSON.parse(txt);
  return Number(j.hitCount) || 0;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function loadJSON(p) {
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

async function bakeDomain(domain) {
  const manifestPath = path.join(root, "src/data/datasets.manifest.json");
  const manifest = loadJSON(manifestPath);
  const pair = manifest.pairs.find((p) => p.domain === domain);
  if (!pair) {
    console.error(`[${domain}] no pair in manifest; skipping`);
    return;
  }

  const snapshot = loadJSON(path.join(root, pair.trainPath));
  const recipesFile = loadJSON(path.join(root, "src/data/recipes.json"));
  const recipes = recipesFile.recipes.filter((r) => r.domain === domain);

  // Degree-ordered candidate pool (universe minus self minus already-edge-neighbors).
  const symbols = snapshot.proteins.map((p) => p.symbol);
  const deg = new Map();
  for (const e of snapshot.edges) {
    deg.set(e.a, (deg.get(e.a) ?? 0) + 1);
    deg.set(e.b, (deg.get(e.b) ?? 0) + 1);
  }
  const adj = new Map();
  for (const e of snapshot.edges) {
    if (!adj.has(e.a)) adj.set(e.a, new Set());
    if (!adj.has(e.b)) adj.set(e.b, new Set());
    adj.get(e.a).add(e.b);
    adj.get(e.b).add(e.a);
  }

  // Collect (target, candidate) pairs from recipe targets + their expected
  // partners + top-degree symbols. Skip self + existing edges.
  const targets = new Set();
  for (const r of recipes) {
    for (const t of r.targets) targets.add(t.symbol);
  }
  // Also include 3 highest-degree hubs as targets so the cache is useful
  // beyond just recipe targets.
  const topHubs = [...symbols].sort((a, b) => (deg.get(b) ?? 0) - (deg.get(a) ?? 0)).slice(0, 3);
  for (const h of topHubs) targets.add(h);

  const pairs = new Map(); // key → {hits, novelty}
  const work = [];
  for (const target of targets) {
    const candidates = symbols
      .filter((s) => s !== target && !(adj.get(target)?.has(s) ?? false))
      .sort((a, b) => (deg.get(b) ?? 0) - (deg.get(a) ?? 0))
      .slice(0, TOP_N);
    for (const cand of candidates) {
      const k = pairKey(target, cand);
      if (!pairs.has(k) && !work.some((w) => w.key === k)) {
        work.push({ key: k, target, candidate: cand });
      }
    }
  }

  console.error(`[${domain}] ${work.length} pairs to bake (${targets.size} targets × ≤${TOP_N})`);
  let source = "europepmc";
  let done = 0;
  for (const w of work) {
    try {
      const hits = await queryEPMC(w.target, w.candidate);
      pairs.set(w.key, { hits, novelty: noveltyFromHits(hits) });
    } catch (e) {
      if (BRIGHTDATA_KEY) {
        try {
          const hits = await queryBrightData(w.target, w.candidate);
          pairs.set(w.key, { hits, novelty: noveltyFromHits(hits) });
          source = "brightdata";
        } catch (e2) {
          console.error(`[${domain}] ${w.key}: ${e2.message}; skipping`);
        }
      } else {
        console.error(`[${domain}] ${w.key}: ${e.message}; skipping`);
      }
    }
    done += 1;
    if (done % 25 === 0) {
      console.error(`[${domain}]   ${done}/${work.length} pairs done (cache=${pairs.size})`);
    }
    await sleep(DELAY_MS);
  }

  const out = {
    version: pair.trainVersion,
    domain,
    fetchedAt: new Date().toISOString(),
    source,
    pairs: Object.fromEntries(pairs.entries()),
  };

  const tail = pair.trainVersion.split("@")[1];
  const outPath = path.join(root, `src/data/novelty.${domain}.v${tail}.json`);
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n");
  console.error(`[${domain}] wrote ${outPath} — ${pairs.size} pairs`);
}

for (const d of DOMAINS) {
  console.error(`=== ${d} ===`);
  await bakeDomain(d);
}

console.error("done.");
