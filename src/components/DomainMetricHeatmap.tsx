/**
 * Domain × metric heatmap — mean recall@K across each domain's recipes for
 * every scorer in the registry. Calls `evaluateMatrix` per domain in
 * parallel, averages per-scorer across that domain's recipe rows.
 *
 * Cells are colour-graded by recall value (light → dark = lower → higher).
 * The matrix is data-bounded at v2024-12 scale (most cells degenerate to 0
 * or 1 — see RecipeRecoveryMatrix caveat), so this is a directional read,
 * not a definitive comparison until STRING/BioGRID overlays land.
 */
import { useMemo } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueries } from "@tanstack/react-query";

import { evaluateMatrix } from "@/lib/discovery/evaluation.functions";
import type { Domain, Metric } from "@/data/proteins.schema";
import { cn } from "@/lib/utils";

const DOMAINS: Domain[] = ["longevity", "cancer", "rare-disease"];
const DOMAIN_LABEL: Record<Domain, string> = {
  longevity: "Longevity",
  cancer: "Cancer",
  "rare-disease": "Rare disease",
};

/** Display-name override for raw scorer ids. Keeps internal `Metric`
 *  union intact (JSON keys, predictions, type checks) while showing
 *  user-friendly names. Mirrors the renames on /methods + /approach. */
const METRIC_DISPLAY: Partial<Record<Metric, string>> = {
  rlm: "gnre",
  gflownet: "gfn",
};

function heat(value: number | null): string {
  if (value === null) return "bg-muted/20 text-muted-foreground";
  // 0 → bg-muted, 1 → bg-accent
  if (value >= 0.8) return "bg-accent text-accent-foreground";
  if (value >= 0.5) return "bg-accent/70 text-accent-foreground";
  if (value >= 0.25) return "bg-accent/40 text-foreground";
  if (value > 0) return "bg-accent/20 text-foreground";
  return "bg-muted/40 text-muted-foreground";
}

export function DomainMetricHeatmap() {
  const evaluate = useServerFn(evaluateMatrix);
  const queries = useQueries({
    queries: DOMAINS.map((domain) => ({
      queryKey: ["matrix-summary", domain, 25],
      queryFn: () => evaluate({ data: { domain, topK: 25 } }),
      staleTime: 5 * 60 * 1000,
    })),
  });

  const summary = useMemo(() => {
    // Collect the union of scorers across domains (they should all match).
    const scorers: { id: Metric; label: string }[] = [];
    for (const q of queries) {
      const data = (q.data as unknown as
        | { metrics: { id: Metric; label: string }[] }
        | undefined) ?? undefined;
      if (data) {
        for (const m of data.metrics) {
          if (!scorers.some((s) => s.id === m.id)) scorers.push({ id: m.id, label: m.label });
        }
      }
    }
    // For each (domain, scorer), mean recall across that domain's recipes.
    const cells: Record<string, Record<string, number | null>> = {};
    for (const domain of DOMAINS) cells[domain] = {};

    queries.forEach((q, i) => {
      const data = (q.data as unknown as
        | {
            rows: { cells: { metric: Metric; recall: number }[] }[];
            metrics: { id: Metric }[];
          }
        | undefined) ?? undefined;
      const domain = DOMAINS[i];
      if (!data) return;
      for (const scorer of scorers) {
        const recalls: number[] = [];
        for (const row of data.rows) {
          const cell = row.cells.find((c) => c.metric === scorer.id);
          if (cell) recalls.push(cell.recall);
        }
        cells[domain][scorer.id] =
          recalls.length === 0 ? null : recalls.reduce((s, v) => s + v, 0) / recalls.length;
      }
    });
    return { scorers, cells };
  }, [queries]);

  const isLoading = queries.some((q) => q.isLoading);
  const hasError = queries.some((q) => q.isError);

  return (
    <section className="py-12 border-t border-border">
      <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">
        Cross-axis summary
      </div>
      <h2 className="text-3xl font-bold tracking-tight mb-2">
        Mean recall@25 per (domain × scorer)
      </h2>
      <p className="text-sm text-muted-foreground leading-relaxed max-w-3xl mb-6">
        Each cell averages recall@25 across that domain's 5 recipes. Computed on each
        page load via the offline-trained scorers + topology baselines. Read as a
        directional summary — at v2024-12 scale individual cells collapse to {`{0, 1}`} for
        small held-out sets; this view averages those so the picture is more readable.
      </p>

      {isLoading && (
        <div className="text-xs font-mono text-muted-foreground">computing…</div>
      )}
      {hasError && (
        <div className="text-xs font-mono text-destructive">
          one or more domain queries failed — try refreshing
        </div>
      )}

      {!isLoading && !hasError && summary.scorers.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-xs font-mono">
            <thead className="bg-secondary/40">
              <tr>
                <th className="text-left px-3 py-2 sticky left-0 bg-secondary/40 z-10">
                  domain
                </th>
                {summary.scorers.map((s) => (
                  <th
                    key={s.id}
                    className="text-right px-3 py-2 whitespace-nowrap"
                    title={s.label}
                  >
                    {METRIC_DISPLAY[s.id as Metric] ?? s.id}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {DOMAINS.map((domain) => (
                <tr key={domain} className="border-t border-border">
                  <td className="px-3 py-2 sticky left-0 bg-background text-foreground">
                    {DOMAIN_LABEL[domain]}
                  </td>
                  {summary.scorers.map((s) => {
                    const v = summary.cells[domain][s.id] ?? null;
                    return (
                      <td
                        key={s.id}
                        className={cn(
                          "px-3 py-2 text-right tabular-nums",
                          heat(v),
                        )}
                        title={v === null ? "no data" : `recall = ${v.toFixed(3)}`}
                      >
                        {v === null ? "—" : v.toFixed(2)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-4 text-[11px] text-muted-foreground/80 leading-relaxed max-w-3xl italic">
        Reading the grid: dark cells = the scorer recovers a high fraction of held-out
        edges for that domain's recipes; light cells = struggles at current data scale.
        Holds for k=25 across all 5 recipes per domain.
      </div>
    </section>
  );
}
