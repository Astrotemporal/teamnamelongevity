/**
 * Dynamic hub-proxy ranking — the schema-driven counterpart to partner's
 * Figure 2 in /production (L3 vs ESM "where does a known disease PPI land
 * in the ranked candidate list").
 *
 * For a focal protein and a chosen known partner (defaults to the highest-
 * degree partner in the train snapshot), we ask every scorer "where does
 * this partner appear when you rank all candidates?" Returns rank +
 * percentile so the bar chart can show position-in-list explicitly.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { getAllSymbols, getPair, loadDataset } from "@/data/proteins";
import { listScorers } from "@/lib/models/registry";
import type { Domain } from "@/data/proteins.schema";

export const computeHubRanking = createServerFn({ method: "POST" })
  .inputValidator((input: { domain?: Domain; focal: string; partner?: string }) =>
    z
      .object({
        domain: z.enum(["longevity", "cancer", "rare-disease"]).optional(),
        focal: z.string().min(1),
        partner: z.string().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const domain = data.domain ?? "longevity";
    const pair = getPair(domain);
    if (!pair) throw new Error(`No dataset pair for ${domain}`);
    const evalSnap = loadDataset(pair.evalVersion);
    const train = loadDataset(pair.trainVersion);

    if (!evalSnap.proteins.some((p) => p.symbol === data.focal)) {
      throw new Error(`focal ${data.focal} not in ${domain} eval snapshot`);
    }

    // Pick a partner — explicit, or the highest-degree partner of focal in
    // the eval snapshot that is NOT already a train edge (so it's actually
    // a held-out signal to rank).
    let partner = data.partner;
    if (!partner) {
      const trainPartners = new Set<string>();
      for (const e of train.edges) {
        if (e.a === data.focal) trainPartners.add(e.b);
        else if (e.b === data.focal) trainPartners.add(e.a);
      }
      const candidates: string[] = [];
      for (const e of evalSnap.edges) {
        if (e.a === data.focal && !trainPartners.has(e.b)) candidates.push(e.b);
        else if (e.b === data.focal && !trainPartners.has(e.a))
          candidates.push(e.a);
      }
      if (candidates.length === 0) {
        // Fall back: any eval partner (even if also in train) — the bars
        // then show "where does this canonical interactor rank?"
        for (const e of evalSnap.edges) {
          if (e.a === data.focal) candidates.push(e.b);
          else if (e.b === data.focal) candidates.push(e.a);
        }
      }
      // Pick the partner with the highest degree (proxy for biological hub).
      const degree = new Map<string, number>();
      for (const e of evalSnap.edges) {
        degree.set(e.a, (degree.get(e.a) ?? 0) + 1);
        degree.set(e.b, (degree.get(e.b) ?? 0) + 1);
      }
      candidates.sort((a, b) => (degree.get(b) ?? 0) - (degree.get(a) ?? 0));
      partner = candidates[0];
    }
    if (!partner) {
      throw new Error(`no partner found for focal=${data.focal} in ${domain}`);
    }

    // Score every candidate symbol via each registered scorer; find the
    // partner's rank in the sorted score list.
    const all = getAllSymbols(pair.trainVersion);
    const candidatePool = all.filter((s) => s !== data.focal);
    const trainPartners = new Set<string>();
    for (const e of train.edges) {
      if (e.a === data.focal) trainPartners.add(e.b);
      else if (e.b === data.focal) trainPartners.add(e.a);
    }
    // Important: keep `partner` in the candidate set even if it's a known
    // train partner. Otherwise the scorer ranking can't find it and every
    // bar collapses to 0% (visible symptom: empty chart for focals whose
    // held-out partners are empty, like PKD1/LAMP1/OPA1 in rare-disease).
    const candidates = candidatePool.filter(
      (s) => !trainPartners.has(s) || s === partner,
    );

    const scorers = listScorers();
    const rankings: Array<{
      metric: string;
      family: string;
      rank: number; // 1-indexed
      total: number;
      percentile: number; // 0-100, higher = better (closer to top)
      score: number;
      status: string;
    }> = [];

    for (const scorer of scorers) {
      const scores = await scorer.scoreEdges({
        target: data.focal,
        candidates,
        snapshot: train,
      });
      scores.sort((a, b) => b.score - a.score);
      const idx = scores.findIndex((s) => s.candidate === partner);
      const rank = idx >= 0 ? idx + 1 : scores.length;
      const total = scores.length;
      const percentile = total > 0 ? ((total - rank) / total) * 100 : 0;
      rankings.push({
        metric: scorer.id,
        family: scorer.family,
        rank,
        total,
        percentile,
        score: idx >= 0 ? scores[idx].score : 0,
        status: scorer.meta.status,
      });
    }

    return {
      domain,
      focal: data.focal,
      partner,
      candidatePoolSize: candidates.length,
      rankings,
    };
  });
