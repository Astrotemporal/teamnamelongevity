/**
 * Live hub-proxy ranking — schema-driven counterpart to partner's
 * Figure 2 (L3 vs ESM ranking for a known disease PPI).
 *
 * Bar chart: each bar is one scorer; bar length = percentile-rank of the
 * chosen partner inside the scorer's ranked candidate list (longer bar =
 * better ranked). A tooltip surfaces exact rank / total.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { computeHubRanking } from "@/lib/discovery/hub-rank.functions";
import { FOCALS } from "@/data/focals";
import type { Domain, Metric } from "@/data/proteins.schema";
import { cn } from "@/lib/utils";

const COLORS: Record<Metric, string> = {
  l3: "#0891b2",
  cn: "#7c3aed",
  aa: "#f59e0b",
  ra: "#65a30d",
  af3: "#db2777",
  esm: "#ea580c",
  rlm: "#dc2626",
  gflownet: "#0ea5e9",
  ensemble: "#000000",
};

export function HubRankingChart() {
  const [focalSym, setFocalSym] = useState(FOCALS[0]?.symbol ?? "SIRT1");
  const focalEntry = useMemo(
    () => FOCALS.find((f) => f.symbol === focalSym),
    [focalSym],
  );
  const compute = useServerFn(computeHubRanking);

  const { data, isLoading, error } = useQuery({
    queryKey: ["hub-rank", focalSym, focalEntry?.domain],
    queryFn: () =>
      compute({ data: { focal: focalSym, domain: focalEntry?.domain } }),
    enabled: Boolean(focalEntry),
    staleTime: 60_000,
  });

  const chartData = useMemo(
    () =>
      data
        ? data.rankings.map((r) => ({
            metric: r.metric,
            percentile: Number(r.percentile.toFixed(1)),
            rank: r.rank,
            total: r.total,
            score: r.score,
            status: r.status,
          }))
        : [],
    [data],
  );

  return (
    <section className="py-12 border-t border-border">
      <div className="flex items-baseline justify-between flex-wrap gap-4 mb-6">
        <div>
          <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">
            Live · matches /production Fig 2 in shape
          </div>
          <h2 className="text-3xl font-bold tracking-tight">
            Where does a known partner rank?
          </h2>
          <p className="text-sm text-muted-foreground mt-2 max-w-2xl leading-relaxed">
            Pick a focal protein. We score every candidate symbol with every
            scorer in the registry and report where the chosen known partner
            lands. Long bar = scorer ranks the known partner near the top
            (better). Direct port of partner's TNMD / SPAG4 hub-proxy slide
            to our 9-scorer registry.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 max-w-md">
          {FOCALS.map((f) => (
            <button
              key={f.symbol}
              onClick={() => setFocalSym(f.symbol)}
              className={cn(
                "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors",
                focalSym === f.symbol
                  ? "bg-foreground text-background border-foreground"
                  : "border-border text-muted-foreground hover:border-foreground hover:text-foreground",
              )}
              title={`${f.symbol} · ${f.domain}`}
            >
              {f.symbol}
            </button>
          ))}
        </div>
      </div>

      {isLoading && (
        <div className="rounded-xl border border-dashed border-border p-8 text-sm text-muted-foreground font-mono">
          Computing rankings…
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-destructive/40 p-8 text-sm text-destructive font-mono">
          {String((error as Error).message)}
        </div>
      )}

      {data && (
        <>
          <div className="text-[11px] font-mono text-muted-foreground mb-3 flex flex-wrap gap-x-4 gap-y-1">
            <span>focal · {data.focal}</span>
            <span>·</span>
            <span>partner · {data.partner}</span>
            <span>·</span>
            <span>candidate pool · {data.candidatePoolSize}</span>
          </div>
          <div className="rounded-xl border border-border bg-background p-4">
            <ResponsiveContainer width="100%" height={320}>
              <BarChart data={chartData} margin={{ top: 12, right: 24, bottom: 8, left: 4 }}>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" />
                <XAxis
                  dataKey="metric"
                  tick={{ fontSize: 11, fontFamily: "ui-monospace" }}
                />
                <YAxis
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fontSize: 11, fontFamily: "ui-monospace" }}
                  label={{
                    value: "Percentile rank",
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
                  formatter={(value: number, _name, item) => {
                    const r = item.payload;
                    return [
                      `${value.toFixed(1)}% · rank ${r.rank} / ${r.total}`,
                      r.metric,
                    ];
                  }}
                />
                <Bar dataKey="percentile" radius={[3, 3, 0, 0]}>
                  {chartData.map((entry) => (
                    <Cell
                      key={entry.metric}
                      fill={COLORS[entry.metric as Metric] ?? "#64748b"}
                      opacity={entry.status === "ready" ? 1 : 0.4}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-3 text-[11px] font-mono text-muted-foreground italic">
            Read: bars near 100% = scorer puts the known partner near the top
            of its ranked list (good); bars near 50% = no signal (random).
            Direct shape-parity with partner's L3 #138 vs ESM #4517 result;
            current data scale is much smaller so percentiles are coarser.
          </p>
        </>
      )}
    </section>
  );
}
