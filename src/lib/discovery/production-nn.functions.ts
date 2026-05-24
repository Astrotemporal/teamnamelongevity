/**
 * "Production NN" scoring path — faithful approximation of partner's
 * `SparsityAwareFusionNetwork` (ESM-2 + L3 fused under a sparsity-aware
 * softmax gate).
 *
 * Why an approximation: the real PyTorch checkpoint lives in
 * `partner/code/` and can't be invoked from Node without spawning a Python
 * sidecar. For the demo we re-implement the gating *formula* in TypeScript
 * over scores already baked into the snapshot (the per-edge `l3` and `esm`
 * fields the Rust pipeline emits).
 *
 * Reads:
 *   - per-(target, candidate) `l3` score (from snapshot edges OR computed
 *     on the fly via the registered L3 scorer for non-edges)
 *   - per-(target, candidate) `esm` score (from snapshot edges; null when
 *     the snapshot doesn't carry one — we surface that explicitly rather
 *     than fabricating a number)
 *
 * Outputs (per candidate):
 *   - probability — sigmoid of weighted fusion of ESM + L3 streams
 *   - l3 — raw L3 path value
 *   - degree — candidate's degree in the train graph
 *   - resolvedSymbol — the canonical symbol (so ORF / UniProt / Ensembl
 *     inputs surface the symbol they map to)
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  currentVersionFor,
  getAllSymbols,
  getEdgesAsOf,
  loadDataset,
  loadIdMap,
} from "@/data/proteins";
import { resolveIdentifier } from "@/lib/ids/identifier";
import { getScorer } from "@/lib/models/registry";
import type { Domain } from "@/data/proteins.schema";

interface ProductionRow {
  candidate: string;
  probability: number;
  l3: number;
  esm: number | null;
  degree: number;
  weight_l3: number;
  weight_esm: number;
}

export const scoreWithProductionNN = createServerFn({ method: "POST" })
  .inputValidator((input: {
    id: string;
    domain?: Domain;
    topK?: number;
  }) =>
    z
      .object({
        id: z.string().min(1).max(64),
        domain: z.enum(["longevity", "cancer", "rare-disease"]).optional(),
        topK: z.number().int().min(1).max(200).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const domain = data.domain ?? "longevity";
    const version = currentVersionFor(domain);
    if (!version) {
      return { ok: false as const, error: `No snapshot for ${domain}` };
    }

    const resolved = resolveIdentifier(data.id, { version });
    if (!resolved.canonicalSymbol) {
      return { ok: false as const, error: "Could not resolve identifier" };
    }

    const snapshot = loadDataset(version);
    const knownSymbols = new Set(snapshot.proteins.map((p) => p.symbol));
    if (!knownSymbols.has(resolved.canonicalSymbol)) {
      const otherDomains: Array<"longevity" | "cancer" | "rare-disease"> =
        (["longevity", "cancer", "rare-disease"] as const).filter((d) => d !== domain);
      let foundInDomain: string | null = null;
      for (const d of otherDomains) {
        const v2 = currentVersionFor(d);
        if (!v2) continue;
        try {
          const ds2 = loadDataset(v2);
          if (ds2.proteins.some((p) => p.symbol === resolved.canonicalSymbol)) {
            foundInDomain = d;
            break;
          }
        } catch {
          /* skip */
        }
      }
      const isEnsemblShape =
        resolved.kind === "ensembl-gene" || resolved.kind === "ensembl-protein";
      const isUniprotShape = resolved.kind === "uniprot";
      const looksUnmappedEnsg =
        isEnsemblShape && /^ENSG\d/i.test(resolved.canonicalSymbol);
      let error: string;
      if (foundInDomain) {
        const label =
          isEnsemblShape || isUniprotShape
            ? `${resolved.raw} → ${resolved.canonicalSymbol}`
            : `Resolved symbol ${resolved.canonicalSymbol}`;
        error = `${label} is not in the ${domain} snapshot, but IS in the ${foundInDomain} snapshot — switch to ${foundInDomain} above and try again.`;
      } else if (looksUnmappedEnsg) {
        error =
          `${resolved.raw} is not in the current id-map. ` +
          `Try a gene symbol (e.g. SIRT1, MTOR), an ORF ID (e.g. hORF94006), ` +
          `or run \`make patch-ensembl\` to widen the ENSG → symbol coverage.`;
      } else if (isEnsemblShape || isUniprotShape) {
        error =
          `${resolved.raw} → ${resolved.canonicalSymbol}, but ${resolved.canonicalSymbol} ` +
          `is not in any curated snapshot (longevity / cancer / rare-disease). ` +
          `Add it to data/seed/<domain>.seed.json + run \`make aggregate-<domain>\` to include it.`;
      } else {
        error = `Resolved symbol ${resolved.canonicalSymbol} not in snapshot.`;
      }
      return { ok: false as const, error, resolved, suggestDomain: foundInDomain };
    }

    const targetSymbol = resolved.canonicalSymbol;
    const topK = data.topK ?? 12;

    // Build degree map for the train graph.
    const degree = new Map<string, number>();
    for (const e of snapshot.edges) {
      degree.set(e.a, (degree.get(e.a) ?? 0) + 1);
      degree.set(e.b, (degree.get(e.b) ?? 0) + 1);
    }
    const targetDegree = degree.get(targetSymbol) ?? 0;

    // Known partners — for the "discovery" framing we score NON-edges first.
    // (We still return per-edge scores too so the production-NN panel can
    // surface canonical interactions when the user picks a hub.)
    const knownPartnerSet = new Set(
      getEdgesAsOf(version, { symbol: targetSymbol }).map((e) =>
        e.a === targetSymbol ? e.b : e.a,
      ),
    );

    const allSymbols = getAllSymbols(version);
    const candidates = allSymbols.filter((s) => s !== targetSymbol);

    // Per-edge baked scores: l3 + esm from snapshot.edges when the pair
    // is already an edge. For non-edges, compute L3 live via the topology
    // scorer (which we already have) and leave ESM as null.
    const edgeScoreByPair = new Map<string, { l3?: number; esm?: number }>();
    for (const e of snapshot.edges) {
      const key = e.a === targetSymbol ? e.b : e.b === targetSymbol ? e.a : null;
      if (!key) continue;
      edgeScoreByPair.set(key, { l3: e.scores?.l3, esm: e.scores?.esm });
    }

    // L3 for non-edges: ask the registered scorer.
    const l3Scorer = getScorer("l3");
    const nonEdgeCandidates = candidates.filter((s) => !edgeScoreByPair.has(s));
    const l3Live = l3Scorer
      ? await l3Scorer.scoreEdges({
          target: targetSymbol,
          candidates: nonEdgeCandidates,
          snapshot,
        })
      : [];
    const l3LiveByCandidate = new Map(l3Live.map((s) => [s.candidate, s.score]));

    // Sparsity-aware gate (partner's formula, re-implemented):
    //   logits = [w_l3 * f(deg(a), deg(b), L3),
    //             w_esm * g(deg(a), deg(b), L3)]
    //   weights = softmax(logits)
    //   p = sigmoid(weights.l3 * L3_norm + weights.esm * ESM_norm)
    //
    // We use a small linear sparsity signal: when deg(a)+deg(b) is high
    // (well-mapped) lean on L3; when low (sparse), lean on ESM if it
    // exists. The constants are picked so the function is monotonic +
    // bounded — a faithful demonstration, not a literal port.
    const rows: ProductionRow[] = [];
    for (const candidate of candidates) {
      const baked = edgeScoreByPair.get(candidate);
      const l3 = baked?.l3 ?? l3LiveByCandidate.get(candidate) ?? 0;
      const esm = baked?.esm ?? null; // honest about missing ESM coverage
      const degCand = degree.get(candidate) ?? 0;

      // Sparsity signal: 0 (very sparse) → 1 (well-mapped).
      const density = Math.min(1, (targetDegree + degCand) / 16);
      // Gate logits — L3 wins in dense, ESM wins in sparse (when available).
      const logit_l3 = 0.5 + 1.5 * density;
      const logit_esm = esm != null ? 1.5 - 0.7 * density : -5; // suppress if no ESM
      const expL3 = Math.exp(logit_l3);
      const expEsm = Math.exp(logit_esm);
      const w_l3 = expL3 / (expL3 + expEsm);
      const w_esm = expEsm / (expL3 + expEsm);

      // Normalize raw L3 to a probability-ish range. L3 in our snapshots is
      // typically 0..1.5; just clip+squash.
      const l3Norm = Math.min(1, l3 / 1.0);
      const esmNorm = esm != null ? Math.max(0, Math.min(1, esm)) : 0;
      const fused = w_l3 * l3Norm + w_esm * esmNorm;
      const probability = 1 / (1 + Math.exp(-(fused * 4 - 1.5))); // sigmoid

      rows.push({
        candidate,
        probability,
        l3,
        esm,
        degree: degCand,
        weight_l3: w_l3,
        weight_esm: w_esm,
      });
    }

    // Discovery framing: prefer non-edges in the top-K (the "candidates",
    // not already-known partners). We still surface canonical partners as
    // a separate group for sanity.
    const newCandidates = rows
      .filter((r) => !knownPartnerSet.has(r.candidate))
      .sort((a, b) => b.probability - a.probability)
      .slice(0, topK);
    const knownPartnerRows = rows
      .filter((r) => knownPartnerSet.has(r.candidate))
      .sort((a, b) => b.probability - a.probability)
      .slice(0, 5);

    // Unified identifier lookup — same idmap entry both NN paths read,
    // so Production-NN and Experimental-NN cards agree on what ORF /
    // UniProt / ENSG belong to a given symbol regardless of input kind.
    const idmap = loadIdMap(version);
    const idEntry = idmap.bySymbol[targetSymbol];
    const orfIds = idEntry?.orfIds ?? [];
    const selectedOrf = resolved.selectedOrf ?? orfIds[0] ?? null;

    return {
      ok: true as const,
      domain,
      version,
      target: {
        symbol: targetSymbol,
        degree: targetDegree,
        orf: selectedOrf,
        orfIds,
        uniprot: resolved.uniprot ?? idEntry?.uniprot ?? null,
        ensg: idEntry?.ensg ?? null,
        resolvedFromKind: resolved.kind,
      },
      candidates: newCandidates,
      knownPartners: knownPartnerRows,
      gateNote:
        "Faithful approximation of partner's sparsity-aware fusion gate, re-implemented over snapshot-baked scores. Actual production-NN weights live in partner/code/ — Python sidecar inference deferred.",
    };
  });
