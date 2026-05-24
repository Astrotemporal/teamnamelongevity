/**
 * Discovery — given a target protein, score candidate partners with the
 * chosen metric and surface the top ones NOT already present in the
 * snapshot (i.e. the "discoveries" the model proposes).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  currentVersionFor,
  getAllSymbols,
  getEdgesAsOf,
  loadDataset,
} from "@/data/proteins";
import { getRecipe } from "@/data/recipes";
import { resolveIdentifier } from "@/lib/ids/identifier";
import { getScorer } from "@/lib/models/registry";
import type { Metric } from "@/data/proteins.schema";

const MetricSchema = z.enum([
  "l3", "cn", "aa", "ra", "af3", "esm", "rlm", "gflownet", "ensemble",
]);

export const discoverCandidates = createServerFn({ method: "POST" })
  .inputValidator((input: {
    id: string;
    kind?: string;
    orf?: string;
    metric: Metric;
    domain?: "longevity" | "cancer" | "rare-disease";
    version?: string;
    recipeId?: string;
    topK?: number;
  }) =>
    z
      .object({
        id: z.string().min(1).max(64),
        kind: z.string().optional(),
        orf: z.string().optional(),
        metric: MetricSchema,
        domain: z.enum(["longevity", "cancer", "rare-disease"]).optional(),
        version: z.string().optional(),
        recipeId: z.string().optional(),
        topK: z.number().int().min(1).max(200).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const domain = data.domain ?? "longevity";
    const version = data.version ?? currentVersionFor(domain);
    if (!version) {
      return { ok: false as const, error: `No snapshot for ${domain}` };
    }

    const resolved = resolveIdentifier(data.id, {
      version,
      hint: data.kind as never,
    });
    if (!resolved.canonicalSymbol) {
      return { ok: false as const, error: "Could not resolve identifier" };
    }

    const snapshot = loadDataset(version);
    const scorer = getScorer(data.metric);
    if (!scorer) {
      return { ok: false as const, error: `Unknown metric: ${data.metric}` };
    }

    const targetSymbol = resolved.canonicalSymbol;

    // Hard-validate the resolved symbol against the snapshot's universe — the
    // identifier resolver returns an upper-cased fallback for unknown strings,
    // which would otherwise silently produce an empty results table.
    const knownSymbols = new Set(snapshot.proteins.map((p) => p.symbol));
    if (!knownSymbols.has(targetSymbol)) {
      // Cross-domain check: if the symbol IS in another curated snapshot,
      // tell the user which one so they can switch. Beats a flat "not in
      // snapshot" — useful especially for ENSG inputs that resolve to a
      // symbol that happens to live in a sibling domain.
      const otherDomains: Array<"longevity" | "cancer" | "rare-disease"> =
        (["longevity", "cancer", "rare-disease"] as const).filter(
          (d) => d !== domain,
        );
      let foundInDomain: string | null = null;
      for (const d of otherDomains) {
        const v2 = currentVersionFor(d);
        if (!v2) continue;
        try {
          const ds2 = loadDataset(v2);
          if (ds2.proteins.some((p) => p.symbol === targetSymbol)) {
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
            ? `${resolved.raw} → ${targetSymbol}`
            : `Symbol ${targetSymbol}`;
        error = `${label} is not in the ${domain} snapshot, but IS in the ${foundInDomain} snapshot — switch to ${foundInDomain} above and try again.`;
      } else if (looksUnmappedEnsg) {
        error =
          `${resolved.raw} is not in the current id-map. Try a gene symbol ` +
          `(e.g. SIRT1, MTOR), an ORF ID (e.g. hORF94006), or run ` +
          `\`make patch-ensembl\` to widen the ENSG → symbol coverage.`;
      } else if (isEnsemblShape || isUniprotShape) {
        error =
          `${resolved.raw} → ${targetSymbol}, but ${targetSymbol} ` +
          `is not in any curated snapshot (longevity / cancer / rare-disease). ` +
          `Add it to data/seed/<domain>.seed.json + \`make aggregate-<domain>\` ` +
          `to include it.`;
      } else {
        error = `Symbol "${data.id}" (resolved to ${targetSymbol}) is not in the ${domain} ${version} snapshot. Use one of the suggested examples or pick a different domain.`;
      }
      return {
        ok: false as const,
        error,
        resolved,
        availableExamples: [...knownSymbols].slice(0, 8),
        suggestDomain: foundInDomain,
      };
    }
    const targetOrf = data.orf ?? resolved.selectedOrf;

    // Candidates = all proteins minus self and minus already-known partners
    // in the snapshot. The whole point is to surface non-recorded edges.
    const knownPartners = new Set(
      getEdgesAsOf(version, { symbol: targetSymbol, orf: targetOrf }).map((e) =>
        e.a === targetSymbol ? e.b : e.a,
      ),
    );

    let candidates = getAllSymbols(version).filter(
      (s) => s !== targetSymbol && !knownPartners.has(s),
    );

    // Recipe filter — narrow to proteins with matching attributes.
    const recipe = data.recipeId ? getRecipe(data.recipeId) : undefined;
    if (recipe && recipe.attributeFilter.length > 0) {
      const filterSet = new Set(recipe.attributeFilter);
      candidates = candidates.filter((sym) => {
        const p = snapshot.proteins.find((x) => x.symbol === sym);
        return p?.attributes.some((a) => filterSet.has(a));
      });
    }

    const scores = await scorer.scoreEdges({
      target: targetSymbol,
      targetOrf,
      candidates,
      snapshot,
    });
    scores.sort((a, b) => b.score - a.score);
    const topK = data.topK ?? 25;

    return {
      ok: true as const,
      target: targetSymbol,
      targetOrf,
      resolved,
      metric: data.metric,
      version,
      scorerStatus: scorer.meta.status,
      scorerNote: scorer.meta.statusNote,
      knownPartnerCount: knownPartners.size,
      candidates: scores.slice(0, topK),
      recipe: recipe?.id,
    };
  });
