/**
 * Live recall@K curves — schema-driven counterpart to partner's Figure 1 /
 * Figure 3 in /production. Each line is one scorer in the registry; the
 * curve sweeps K across a logarithmic grid.
 *
 * Toggleable legend (click a scorer to hide/show its line), domain selector,
 * tooltip with per-K read-out. Data refreshes automatically whenever the
 * spliced snapshots on disk change (training writes new score files →
 * aggregate splices them → these curves move).
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { computeRecallCurves } from "@/lib/discovery/recall-curve.functions";
import type { Domain, Metric } from "@/data/proteins.schema";
import { cn } from "@/lib/utils";

const DOMAINS: Domain[] = ["longevity", "cancer", "rare-disease"];

const COLORS: Record<Metric, string> = {
  l3: "#0891b2", // cyan — partner's signature L3 color
  cn: "#7c3aed", // violet
  aa: "#f59e0b", // amber
  ra: "#65a30d", // lime
  af3: "#db2777", // pink
  esm: "#ea580c", // orange — partner's ESM color
  rlm: "#dc2626", // red
  gflownet: "#0ea5e9", // sky
  ensemble: "#000000", // black — partner's "gated NN" color
};

export function RecallCurvesChart() {
  const [domain, setDomain] = useState<Domain>("longevity");
  const [hidden, setHidden] = useState<Set<Metric>>(new Set());
  const compute = useServerFn(computeRecallCurves);

  const { data, isLoading, error } = useQuery({
    queryKey: ["recall-curves", domain],
    queryFn: () => compute({ data: { domain } }),
    staleTime: 60_000,
  });

  const chartRows = useMemo(() => {
    if (!data) return [];
    const rows: Record<string, number | string>[] = [];
    for (const k of data.kValues) {
      const row: Record<string, number | string> = { k };
      for (const s of data.series) {
        const point = s.points.find((p) => p.k === k);
        row[s.metric] = point ? Number((point.recall * 100).toFixed(2)) : 0;
      }
      rows.push(row);
    }
    return rows;
  }, [data]);

  const visibleSeries = useMemo(
    () => (data ? data.series.filter((s) => !hidden.has(s.metric)) : []),
    [data, hidden],
  );

  return (
    <section className="py-12 border-t border-border">
      <div className="flex items-baseline justify-between flex-wrap gap-4 mb-6">
        <div>
          <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">
            Live · matches /production Fig 1 + 3 in shape
          </div>
          <h2 className="text-3xl font-bold tracking-tight">
            Recall@K — every scorer, swept across rank
          </h2>
          <p className="text-sm text-muted-foreground mt-2 max-w-2xl leading-relaxed">
            Each line is one scorer in our 9-family registry. X = top-K cutoff
            (log scale). Y = fraction of held-out edges recovered. Hover a
            point for the exact value; click a name in the legend to toggle
            it. Curve updates as training writes new spliced scores into the
            snapshot.
          </p>
        </div>
        <div className="flex gap-2">
          {DOMAINS.map((d) => (
            <button
              key={d}
              onClick={() => setDomain(d)}
              className={cn(
                "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors",
                domain === d
                  ? "bg-foreground text-background border-foreground"
                  : "border-border text-muted-foreground hover:border-foreground hover:text-foreground",
              )}
            >
              {d}
            </button>
          ))}
        </div>
      </div>

      {isLoading && (
        <div className="rounded-xl border border-dashed border-border p-8 text-sm text-muted-foreground font-mono">
          Computing recall curves…
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-destructive/40 p-8 text-sm text-destructive font-mono">
          {String((error as Error).message)}
        </div>
      )}

      {data && data.totalHeldOut === 0 && (
        <div className="rounded-xl border border-dashed border-border p-8 text-sm text-muted-foreground">
          No held-out edges in this snapshot — recall curve degenerate.
        </div>
      )}

      {data && data.totalHeldOut > 0 && (
        <>
          <div className="text-[11px] font-mono text-muted-foreground mb-3 flex flex-wrap gap-x-4 gap-y-1">
            <span>{data.totalHeldOut} held-out edges</span>
            <span>·</span>
            <span>{data.targetCount} targets with ≥1 new partner</span>
            <span>·</span>
            <span>~{data.candidateCountAvg} candidates per target</span>
          </div>
          <div className="rounded-xl border border-border bg-background p-4">
            <ResponsiveContainer width="100%" height={360}>
              <LineChart data={chartRows} margin={{ top: 10, right: 24, bottom: 20, left: 4 }}>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" />
                <XAxis
                  dataKey="k"
                  scale="log"
                  domain={["auto", "auto"]}
                  type="number"
                  tick={{ fontSize: 11, fontFamily: "ui-monospace" }}
                  label={{
                    value: "Top-K cutoff",
                    position: "insideBottom",
                    offset: -10,
                    fontSize: 10,
                  }}
                />
                <YAxis
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fontSize: 11, fontFamily: "ui-monospace" }}
                  label={{
                    value: "Recall",
                    angle: -90,
                    position: "insideLeft",
                    fontSize: 10,
                  }}
                />
                <Tooltip
                  contentStyle={{
                    fontFamily: "ui-monospace",
                    fontSize: 11,
                    border: "1px solid #cbd5e1",
                    borderRadius: 6,
                  }}
                  formatter={(value: number, name: string) => [`${value.toFixed(1)}%`, name]}
                  labelFormatter={(k) => `K = ${k}`}
                />
                <Legend
                  iconType="line"
                  wrapperStyle={{ fontFamily: "ui-monospace", fontSize: 11, paddingTop: 8 }}
                  onClick={(e) => {
                    if (!e?.dataKey) return;
                    const id = String(e.dataKey) as Metric;
                    setHidden((cur) => {
                      const next = new Set(cur);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      return next;
                    });
                  }}
                />
                {visibleSeries.map((s) => (
                  <Line
                    key={s.metric}
                    type="monotone"
                    dataKey={s.metric}
                    name={s.metric}
                    stroke={COLORS[s.metric] ?? "#64748b"}
                    strokeWidth={s.metric === "ensemble" ? 2.5 : 1.6}
                    strokeDasharray={
                      s.metric === "ensemble" ? "0" : s.status !== "ready" ? "4 3" : "0"
                    }
                    dot={false}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-3 text-[11px] font-mono text-muted-foreground italic">
            Note · {data.totalHeldOut} held-out edges at v2024-12 scale. Curves
            on small data are noisier than partner's HuRI plot (~5,200 held-
            out edges); the same code path scales to STRING/BioGRID once those
            parsers ship.
          </p>
        </>
      )}
    </section>
  );
}
