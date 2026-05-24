/**
 * Build the universal ENSG → symbol fallback map from the HGNC
 * complete-set. Lets the identifier resolver answer "what is ENSG…?" for
 * the full HGNC universe (~45k entries) rather than just the proteins in
 * a given curated snapshot.
 *
 * Reads:  data/cache/hgnc/2026-05/hgnc_complete_set.txt
 * Writes: src/data/ensembl_universal.json
 *
 * Run with:  node scripts/build-universal-ensg-map.mjs
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.dirname(ROOT);

const HGNC_PATH = path.join(REPO, "data/cache/hgnc/2026-05/hgnc_complete_set.txt");

if (!fs.existsSync(HGNC_PATH)) {
  console.error(`✗ HGNC file missing: ${HGNC_PATH}`);
  console.error("  Run `make fetch-upstream` first.");
  process.exit(1);
}

const raw = fs.readFileSync(HGNC_PATH, "utf8");
const lines = raw.split("\n");
const header = lines[0].split("\t");
const ixSymbol = header.indexOf("symbol");
const ixEnsg = header.indexOf("ensembl_gene_id");
if (ixSymbol < 0 || ixEnsg < 0) {
  console.error("✗ HGNC header missing 'symbol' or 'ensembl_gene_id'");
  process.exit(1);
}

// One-shot ENSG → symbol map. Keeps the JSON compact (no nested objects).
const byEnsembl = {};
let count = 0;
for (let i = 1; i < lines.length; i++) {
  const row = lines[i].split("\t");
  const symbol = row[ixSymbol]?.trim();
  const ensg = row[ixEnsg]?.trim();
  if (!symbol || !ensg || !ensg.startsWith("ENSG")) continue;
  if (byEnsembl[ensg]) continue; // first wins
  byEnsembl[ensg] = symbol.toUpperCase();
  count += 1;
}

const outPath = path.join(REPO, "src/data/ensembl_universal.json");
const payload = {
  source: "HGNC complete_set 2026-05",
  generatedAt: new Date().toISOString(),
  count,
  byEnsembl,
};
fs.writeFileSync(outPath, JSON.stringify(payload));
const sizeKb = (fs.statSync(outPath).size / 1024).toFixed(1);
console.log(`✓ wrote ${outPath} — ${count} ENSG→symbol entries (${sizeKb} KB)`);
