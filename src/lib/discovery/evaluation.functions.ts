/**
 * Evaluation — temporal recovery. Score candidate edges with the chosen
 * metric on the TRAIN snapshot, then measure how many of the top-K
 * predictions appear as new edges in the EVAL snapshot.
 *
 * This is the "held-out ground truth" measurement: the train snapshot is
 * intentionally older, the eval snapshot contains the additions, and a good
 * model should rank those additions highly.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { getAllSymbols, getPair, loadDataset } from "@/data/proteins";
import { getRecipe, getRecipes } from "@/data/recipes";
import { getScorer, listScorers } from "@/lib/models/registry";
import type { Domain, Metric } from "@/data/proteins.schema";

const MetricSchema = z.enum([
  "l3", "cn", "aa", "ra", "af3", "esm", "rlm", "gflownet", "ensemble",
]);

function edgesAsSet(edges: { a: string; b: string }[]): Set<string> {
  return new Set(edges.map((e) => `${e.a}__${e.b}`));
}

async function recoveryFor(opts: {
  domain: Domain;
  recipeId?: string;
  metric: Metric;
  topK: number;
}): Promise<{
  recall: number;
  precision: number;
  predicted: number;
  added: number;
  recovered: number;
  scorerStatus: string;
  scorerNote?: string;
}> {
  const pair = getPair(opts.domain);
  if (!pair) throw new Error(`No dataset pair for ${opts.domain}`);
  const train = loadDataset(pair.trainVersion);
  const evalSnap = loadDataset(pair.evalVersion);
  const trainEdges = edgesAsSet(train.edges);
  const newEdges = evalSnap.edges.filter((e) => !trainEdges.has(`${e.a}__${e.b}`));

  let targets = new Set<string>();
  const recipe = opts.recipeId ? getRecipe(opts.recipeId) : undefined;
  if (recipe) {
    recipe.targets.forEach((t) => targets.add(t.symbol));
  } else {
    // Default: top-degree hubs in the train snapshot.
    const deg = new Map<string, number>();
    train.edges.forEach((e) => {
      deg.set(e.a, (deg.get(e.a) ?? 0) + 1);
      deg.set(e.b, (deg.get(e.b) ?? 0) + 1);
    });
    [...deg.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .forEach(([s]) => targets.add(s));
  }

  const scorer = getScorer(opts.metric);
  if (!scorer) throw new Error(`Unknown metric: ${opts.metric}`);

  const all = getAllSymbols(pair.trainVersion);
  let predicted = 0;
  let recovered = 0;
  let added = 0;

  for (const target of targets) {
    const known = new Set<string>();
    train.edges.forEach((e) => {
      if (e.a === target) known.add(e.b);
      else if (e.b === target) known.add(e.a);
    });
    const candidates = all.filter((s) => s !== target && !known.has(s));
    const scores = await scorer.scoreEdges({
      target,
      candidates,
      snapshot: train,
    });
    scores.sort((a, b) => b.score - a.score);
    const top = scores.slice(0, opts.topK).map((s) => s.candidate);

    const targetNewPartners = new Set(
      newEdges
        .filter((e) => e.a === target || e.b === target)
        .map((e) => (e.a === target ? e.b : e.a)),
    );
    added += targetNewPartners.size;
    predicted += top.length;
    for (const t of top) if (targetNewPartners.has(t)) recovered += 1;
  }

  return {
    predicted,
    added,
    recovered,
    recall: added > 0 ? recovered / added : 0,
    precision: predicted > 0 ? recovered / predicted : 0,
    scorerStatus: scorer.meta.status,
    scorerNote: scorer.meta.statusNote,
  };
}

export const evaluateMetric = createServerFn({ method: "POST" })
  .inputValidator((input: {
    domain?: Domain;
    metric: Metric;
    recipeId?: string;
    topK?: number;
  }) =>
    z
      .object({
        domain: z.enum(["longevity", "cancer", "rare-disease"]).optional(),
        metric: MetricSchema,
        recipeId: z.string().optional(),
        topK: z.number().int().min(1).max(500).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    return recoveryFor({
      domain: data.domain ?? "longevity",
      metric: data.metric,
      recipeId: data.recipeId,
      topK: data.topK ?? 50,
    });
  });

/**
 * Evaluate every scorer × every recipe — the headline matrix on /benchmarks.
 *
 * Each row also carries the per-recipe held-out edge count so the UI can
 * explain why some cells collapse to 0.0 / 1.0 at v2024-12 scale (small N).
 * The top-level summary reports the snapshot-wide train → eval delta so the
 * temporal axis is visible.
 */
export const evaluateMatrix = createServerFn({ method: "POST" })
  .inputValidator((input: { domain?: Domain; topK?: number }) =>
    z
      .object({
        domain: z.enum(["longevity", "cancer", "rare-disease"]).optional(),
        topK: z.number().int().min(1).max(500).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const domain = data.domain ?? "longevity";
    const topK = data.topK ?? 50;
    const recipes = getRecipes(domain);
    const scorers = listScorers();
    const rows: Array<{
      recipeId: string;
      title: string;
      heldOut: number;
      targets: number;
      cells: Array<{ metric: Metric; recall: number; precision: number; status: string }>;
    }> = [];

    // Pre-compute the snapshot-wide held-out set so the UI can show the
    // temporal axis (train v2024-06 → eval v2024-12 delta).
    const pair = getPair(domain);
    let trainEdges = 0;
    let evalEdges = 0;
    let snapshotHeldOut = 0;
    let trainVersion: string | undefined;
    let evalVersion: string | undefined;
    if (pair) {
      const train = loadDataset(pair.trainVersion);
      const evalSnap = loadDataset(pair.evalVersion);
      trainEdges = train.edges.length;
      evalEdges = evalSnap.edges.length;
      const trainKeys = edgesAsSet(train.edges);
      snapshotHeldOut = evalSnap.edges.filter(
        (e) => !trainKeys.has(`${e.a}__${e.b}`),
      ).length;
      trainVersion = pair.trainVersion;
      evalVersion = pair.evalVersion;
    }

    for (const recipe of recipes) {
      const cells = [];
      let recipeHeldOut = 0;
      for (const scorer of scorers) {
        const res = await recoveryFor({
          domain,
          recipeId: recipe.id,
          metric: scorer.id,
          topK,
        });
        // Held-out count for the recipe is the same across scorers — it's
        // the count of newly-added edges adjacent to a target. Take it from
        // the first iteration.
        if (recipeHeldOut === 0) recipeHeldOut = res.added;
        cells.push({
          metric: scorer.id,
          recall: res.recall,
          precision: res.precision,
          status: res.scorerStatus,
        });
      }
      rows.push({
        recipeId: recipe.id,
        title: recipe.title,
        heldOut: recipeHeldOut,
        targets: recipe.targets.length,
        cells,
      });
    }

    return {
      domain,
      topK,
      trainVersion,
      evalVersion,
      snapshotSummary: {
        trainEdges,
        evalEdges,
        heldOut: snapshotHeldOut,
      },
      metrics: scorers.map((s) => ({
        id: s.id,
        label: s.label,
        family: s.family,
        status: s.meta.status,
      })),
      rows,
    };
  });
