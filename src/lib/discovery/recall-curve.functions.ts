/**
 * Dynamic recall@K curves — the schema-driven counterpart to partner's
 * Figure 1 / Figure 3 (precision@rank vs L3 / Jaccard / Adamic-Adar / ESM /
 * Gated NN).
 *
 * For each scorer in the registry, we sweep K across the requested rank
 * cutoffs and compute the held-out recall — fraction of new edges in the
 * eval snapshot that appear in the scorer's top-K candidates per target.
 *
 * Held-out = `eval edges` − `train edges`. Targets default to all proteins
 * in the train snapshot that gain ≥1 new partner.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { getAllSymbols, getPair, loadDataset } from "@/data/proteins";
import { listScorers } from "@/lib/models/registry";
import type { Domain, Metric } from "@/data/proteins.schema";

const DEFAULT_K = [10, 25, 50, 100, 200, 500, 1000];

export const computeRecallCurves = createServerFn({ method: "POST" })
  .inputValidator((input: { domain?: Domain; kValues?: number[] }) =>
    z
      .object({
        domain: z.enum(["longevity", "cancer", "rare-disease"]).optional(),
        kValues: z.array(z.number().int().min(1).max(5000)).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const domain = data.domain ?? "longevity";
    const kValues = (data.kValues ?? DEFAULT_K).slice().sort((a, b) => a - b);

    const pair = getPair(domain);
    if (!pair) throw new Error(`No dataset pair for ${domain}`);
    const train = loadDataset(pair.trainVersion);
    const evalSnap = loadDataset(pair.evalVersion);

    const trainKey = new Set(train.edges.map((e) => `${e.a}__${e.b}`));
    const heldOutByTarget = new Map<string, Set<string>>();
    for (const e of evalSnap.edges) {
      if (trainKey.has(`${e.a}__${e.b}`)) continue;
      for (const [t, partner] of [
        [e.a, e.b],
        [e.b, e.a],
      ] as const) {
        if (!heldOutByTarget.has(t)) heldOutByTarget.set(t, new Set());
        heldOutByTarget.get(t)!.add(partner);
      }
    }

    // Targets with ≥1 newly-added partner — only these contribute to the
    // recall curve (anything else has no recoverable signal).
    const targets = [...heldOutByTarget.keys()].sort();
    const totalHeldOut = targets.reduce(
      (s, t) => s + heldOutByTarget.get(t)!.size,
      0,
    );

    const scorers = listScorers();
    const allSymbols = getAllSymbols(pair.trainVersion);
    const series: Array<{
      metric: Metric;
      label: string;
      family: string;
      status: string;
      points: Array<{ k: number; recall: number }>;
    }> = [];

    for (const scorer of scorers) {
      const recoveredAtK = new Map<number, number>();
      for (const k of kValues) recoveredAtK.set(k, 0);

      for (const target of targets) {
        const newPartners = heldOutByTarget.get(target)!;
        const known = new Set<string>();
        for (const e of train.edges) {
          if (e.a === target) known.add(e.b);
          else if (e.b === target) known.add(e.a);
        }
        const candidates = allSymbols.filter(
          (s) => s !== target && !known.has(s),
        );
        const scores = await scorer.scoreEdges({
          target,
          candidates,
          snapshot: train,
        });
        scores.sort((a, b) => b.score - a.score);
        const ranked = scores.map((s) => s.candidate);
        for (const k of kValues) {
          const top = new Set(ranked.slice(0, k));
          let hits = 0;
          for (const p of newPartners) if (top.has(p)) hits += 1;
          recoveredAtK.set(k, (recoveredAtK.get(k) ?? 0) + hits);
        }
      }

      const points = kValues.map((k) => ({
        k,
        recall: totalHeldOut > 0 ? (recoveredAtK.get(k) ?? 0) / totalHeldOut : 0,
      }));
      series.push({
        metric: scorer.id,
        label: scorer.label,
        family: scorer.family,
        status: scorer.meta.status,
        points,
      });
    }

    return {
      domain,
      kValues,
      totalHeldOut,
      targetCount: targets.length,
      candidateCountAvg: targets.length === 0 ? 0 : allSymbols.length - 1,
      series,
    };
  });
