/**
 * Post-process per-domain idmaps to populate the `byEnsembl` table from
 * the HGNC complete-set. The Rust aggregator currently doesn't carry the
 * ENSG mapping into the emitted idmap (a small gap — this script is the
 * stopgap until the Rust side learns to read it directly).
 *
 * Reads:  data/cache/hgnc/2026-05/hgnc_complete_set.txt
 * Writes: src/data/idmap.<domain>.v2024-06.json (in-place)
 *
 * Run with:  node scripts/patch-ensembl-idmap.mjs
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.dirname(ROOT);

const HGNC_PATH = path.join(
  REPO,
  "data/cache/hgnc/2026-05/hgnc_complete_set.txt",
);

if (!fs.existsSync(HGNC_PATH)) {
  console.error(`✗ HGNC file missing: ${HGNC_PATH}`);
  console.error("  Run `make fetch-upstream` first.");
  process.exit(1);
}

// Parse the HGNC TSV header.
const raw = fs.readFileSync(HGNC_PATH, "utf8");
const lines = raw.split("\n");
const header = lines[0].split("\t");
const ixSymbol = header.indexOf("symbol");
const ixEnsg = header.indexOf("ensembl_gene_id");
const ixAlias = header.indexOf("alias_symbol");
const ixPrev = header.indexOf("prev_symbol");

if (ixSymbol < 0 || ixEnsg < 0) {
  console.error("✗ HGNC header missing 'symbol' or 'ensembl_gene_id' column");
  process.exit(1);
}

// Build symbol → ENSG map (and alias/prev → ENSG via the same row).
const symbolToEnsg = new Map();
const aliasToEnsg = new Map();
for (let i = 1; i < lines.length; i++) {
  const row = lines[i].split("\t");
  const symbol = row[ixSymbol]?.trim();
  const ensg = row[ixEnsg]?.trim();
  if (!symbol || !ensg || !ensg.startsWith("ENSG")) continue;
  symbolToEnsg.set(symbol.toUpperCase(), ensg);

  for (const aliasField of [row[ixAlias], row[ixPrev]]) {
    if (!aliasField) continue;
    for (const a of aliasField.replace(/^"|"$/g, "").split("|")) {
      const at = a.trim().toUpperCase();
      if (at) aliasToEnsg.set(at, ensg);
    }
  }
}
console.log(
  `→ parsed HGNC: ${symbolToEnsg.size} symbol→ENSG, ${aliasToEnsg.size} alias→ENSG`,
);

// Patch each domain's idmap.
const DOMAINS = ["longevity", "cancer", "rare-disease"];
let totalAdded = 0;
for (const domain of DOMAINS) {
  const idmapPath = path.join(
    REPO,
    `src/data/idmap.${domain}.v2024-06.json`,
  );
  if (!fs.existsSync(idmapPath)) {
    console.warn(`⚠ ${domain}: idmap missing at ${idmapPath} — skipping`);
    continue;
  }
  const idmap = JSON.parse(fs.readFileSync(idmapPath, "utf8"));
  const bySymbol = idmap.bySymbol || {};
  const byEnsembl = { ...(idmap.byEnsembl || {}) };
  let added = 0;
  for (const symbol of Object.keys(bySymbol)) {
    const ensg =
      symbolToEnsg.get(symbol) ?? aliasToEnsg.get(symbol) ?? null;
    if (ensg && !byEnsembl[ensg]) {
      byEnsembl[ensg] = symbol;
      // Also update bySymbol.<sym>.ensg if absent (informational).
      if (!bySymbol[symbol].ensg) bySymbol[symbol].ensg = ensg;
      added += 1;
    }
  }
  idmap.byEnsembl = byEnsembl;
  fs.writeFileSync(idmapPath, JSON.stringify(idmap, null, 2) + "\n");
  console.log(
    `✓ ${domain}: ${added} new ENSG mappings · byEnsembl now has ${Object.keys(byEnsembl).length} entries`,
  );
  totalAdded += added;
}
console.log(`\n→ total ENSG entries added: ${totalAdded}`);
