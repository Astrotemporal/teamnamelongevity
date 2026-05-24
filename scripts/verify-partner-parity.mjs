/**
 * Verify partner parity for ENSG00000165370 (GPR101) against the Production-NN scoring path.
 *
 * Usage:
 *   node scripts/verify-partner-parity.mjs
 *
 * Environment:
 *   PPI_DEV_URL     Dev server endpoint (default: http://localhost:8080)
 *   PROB_TOLERANCE  Probability deviation tolerance (default: 0.05)
 *   L3_TOLERANCE    L3 path value tolerance (default: 0.5)
 *
 * Exit codes:
 *   0 — All rows within tolerance, or target symbol not in any curated snapshot (skip).
 *   1 — Verification failed; deviations exceed tolerance.
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.dirname(ROOT);

const FIXTURE_PATH = path.join(REPO, "data/fixtures/partner_ensg00000165370_top10.json");
const ENSEMBL_MAP_PATH = path.join(REPO, "src/data/ensembl_universal.json");

// Tolerances
const PROB_TOLERANCE = parseFloat(process.env.PROB_TOLERANCE ?? "0.05");
const L3_TOLERANCE = parseFloat(process.env.L3_TOLERANCE ?? "0.5");

// Dev server
const DEV_URL = (process.env.PPI_DEV_URL ?? "http://localhost:8080").replace(/\/$/, "");

// Load the fixture
if (!fs.existsSync(FIXTURE_PATH)) {
  console.error(`✗ Fixture not found: ${FIXTURE_PATH}`);
  process.exit(1);
}

const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
const fixtureInputEnsg = fixture.query.input;
const fixtureInputSymbol = fixture.query.resolves_to_symbol;

console.log(`Partner reference fixture for ${fixtureInputEnsg} → ${fixtureInputSymbol}`);

// Load the universal ENSG → symbol map
if (!fs.existsSync(ENSEMBL_MAP_PATH)) {
  console.error(`✗ Ensembl universal map not found: ${ENSEMBL_MAP_PATH}`);
  console.error("  Run `make patch-ensembl` first.");
  process.exit(1);
}

const ensmblMapData = JSON.parse(fs.readFileSync(ENSEMBL_MAP_PATH, "utf8"));
const ensgToSymbol = ensmblMapData.byEnsembl;

// Resolve the fixture input ENSG to a symbol
const inputSymbol = ensgToSymbol[fixtureInputEnsg];
if (!inputSymbol) {
  console.error(`✗ Could not resolve ${fixtureInputEnsg} in universal map.`);
  process.exit(1);
}

if (inputSymbol !== fixtureInputSymbol) {
  console.warn(
    `⚠ Symbol mismatch: fixture says ${fixtureInputSymbol}, but map says ${inputSymbol}`
  );
}

// Check if the symbol is in any curated snapshot
const domains = ["longevity", "cancer", "rare-disease"];
const snapshotsByDomain = {};

for (const domain of domains) {
  const snapshotPath = path.join(
    REPO,
    `src/data/proteins.${domain}.v2024-06-train.json`
  );
  if (!fs.existsSync(snapshotPath)) {
    continue;
  }
  const snapshot = JSON.parse(fs.readFileSync(snapshotPath, "utf8"));
  snapshotsByDomain[domain] = snapshot;
}

let foundInDomain = null;
for (const [domain, snapshot] of Object.entries(snapshotsByDomain)) {
  const hasSymbol = snapshot.proteins.some((p) => p.symbol === inputSymbol);
  if (hasSymbol) {
    foundInDomain = domain;
    break;
  }
}

if (!foundInDomain) {
  console.log(
    `⊘ skipping live comparison: ${inputSymbol} (${fixtureInputEnsg}) is not in any curated snapshot`
  );
  console.log(
    `  once added to data/seed/<domain>.seed.json + make aggregate-<domain>, re-run this script.`
  );
  process.exit(0);
}

console.log(`Found ${inputSymbol} in ${foundInDomain} snapshot. Fetching Production-NN scores...`);

// Invoke the Production-NN server function
const serverFnUrl = `${DEV_URL}/_server.moduleEntry?fn=scoreWithProductionNN`;

let ourResult;
try {
  const response = await fetch(serverFnUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: fixtureInputEnsg,
      domain: foundInDomain,
      topK: 10,
    }),
  });

  if (!response.ok) {
    console.error(`✗ Server returned ${response.status}`);
    const text = await response.text();
    console.error("Response:", text);
    process.exit(1);
  }

  const data = await response.json();
  if (!data.ok) {
    console.error(`✗ Server error: ${data.error}`);
    process.exit(1);
  }

  ourResult = data;
} catch (err) {
  console.error(`✗ Failed to invoke Production-NN: ${err.message}`);
  console.error(`  Is the dev server running at ${DEV_URL}?`);
  console.error(`  Start with: make dev`);
  process.exit(1);
}

console.log(`✓ Got ${ourResult.candidates.length} candidates from our Production-NN.`);

// Build a comparison table
console.log("\nComparison Table (Partner vs Our Scores):");
console.log(
  "rank | partner_ensg → symbol | partner_prob | our_prob | Δprob | partner_l3 | our_l3 | Δl3 | partner_deg | our_deg | Δdeg"
);
console.log(
  "-".repeat(
    120
  )
);

const partnerCandidates = fixture.top_partners;
let allWithinTolerance = true;
let maxProbDelta = 0;
let maxL3Delta = 0;

for (let i = 0; i < partnerCandidates.length; i++) {
  const partner = partnerCandidates[i];
  const partnerEnsg = partner.candidate_ensg;
  const partnerSymbol = ensgToSymbol[partnerEnsg];

  if (!partnerSymbol) {
    console.log(
      `${i.toString().padStart(2)} | ${partnerEnsg} → UNKNOWN | [symbol not in map] | — | — | — | — | — | — | —`
    );
    allWithinTolerance = false;
    continue;
  }

  // Find our result for this symbol
  const ourCandidate = ourResult.candidates.find((c) => c.candidate === partnerSymbol);

  if (!ourCandidate) {
    console.log(
      `${i.toString().padStart(2)} | ${partnerEnsg} → ${partnerSymbol.padEnd(15)} | ${partner.interaction_probability.toFixed(4)} | MISSING | — | ${partner.l3_path_value.toFixed(2)} | — | — | ${partner.candidate_degree.toString().padStart(2)} | — | —`
    );
    allWithinTolerance = false;
    continue;
  }

  const probDelta = Math.abs(partner.interaction_probability - ourCandidate.probability);
  const l3Delta = Math.abs(partner.l3_path_value - ourCandidate.l3);
  const degDelta = partner.candidate_degree - ourCandidate.degree;

  maxProbDelta = Math.max(maxProbDelta, probDelta);
  maxL3Delta = Math.max(maxL3Delta, l3Delta);

  const probOk = probDelta <= PROB_TOLERANCE;
  const l3Ok = l3Delta <= L3_TOLERANCE;
  const degMatch = degDelta === 0;

  const probMark = probOk ? "✓" : "✗";
  const l3Mark = l3Ok ? "✓" : "✗";
  const degMark = degMatch ? "✓" : "✗";

  if (!probOk || !l3Ok || !degMatch) {
    allWithinTolerance = false;
  }

  console.log(
    `${i.toString().padStart(2)} | ${partnerEnsg} → ${partnerSymbol.padEnd(15)} | ${partner.interaction_probability.toFixed(4)} | ${ourCandidate.probability.toFixed(4)} | ${probMark} ${probDelta.toFixed(4)} | ${partner.l3_path_value.toFixed(2)} | ${ourCandidate.l3.toFixed(2)} | ${l3Mark} ${l3Delta.toFixed(2)} | ${partner.candidate_degree.toString().padStart(2)} | ${ourCandidate.degree.toString().padStart(2)} | ${degMark} ${degDelta > 0 ? "+" : ""}${degDelta}`
  );
}

// Summary
console.log("\nSummary:");
console.log(`  Max probability deviation:  ${maxProbDelta.toFixed(4)} (tolerance: ±${PROB_TOLERANCE})`);
console.log(`  Max L3 path deviation:      ${maxL3Delta.toFixed(2)} (tolerance: ±${L3_TOLERANCE})`);

if (allWithinTolerance) {
  console.log(`✓ All rows within tolerance. Parity verified.`);
  process.exit(0);
} else {
  console.log(
    `✗ One or more rows exceed tolerance. Parity verification FAILED.`
  );
  process.exit(1);
}
