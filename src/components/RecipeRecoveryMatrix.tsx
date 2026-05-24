/**
 * Recipe × Metric recovery matrix — headline ablation view on /benchmarks.
 *
 * Rows are Claude-authored recipes (disease/aging axes). Columns are every
 * registered EdgeScorer + the ensemble. Cells are recall@K of "edges added
 * in the eval snapshot but absent in train", with the ensemble column
 * highlighted as the cross-axis bottom line.
 */
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { evaluateMatrix } from "@/lib/discovery/evaluation.functions";
import type { Domain } from "@/data/proteins.schema";
import { cn } from "@/lib/utils";

const DOMAINS: Domain[] = ["longevity", "cancer", "rare-disease"];

function cellColor(value: number, status: string): string {
  if (status !== "ready") return "bg-muted/30 text-muted-foreground";
  if (value <= 0) return "bg-background text-muted-foreground";
  if (value < 0.1) return "bg-accent/10 text-foreground";
  if (value < 0.25) return "bg-accent/25 text-foreground";
  if (value < 0.5) return "bg-accent/50 text-background";
  return "bg-accent text-background";
}

export function RecipeRecoveryMatrix() {
  const [domain, setDomain] = useState<Domain>("longevity");
  const [topK, setTopK] = useState(50);
  const evaluate = useServerFn(evaluateMatrix);

  const { data, isLoading, error } = useQuery({
    queryKey: ["matrix", domain, topK],
    queryFn: () => evaluate({ data: { domain, topK } }),
  });

  return (
    <section className="py-12 border-t border-border">
      <div className="flex items-baseline justify-between flex-wrap gap-4 mb-6">
        <div>
          <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">
            Ensemble vs. components — per recipe
          </div>
          <h2 className="text-3xl font-bold tracking-tight">
            Temporal recovery matrix
          </h2>
          <p className="text-sm text-muted-foreground mt-2 max-w-2xl leading-relaxed">
            Each row is a Claude-authored recipe (disease or aging axis). Each
            column is one scorer. Cells are recall@{topK} of edges newly added
            in the eval snapshot but absent from train. The right-most column
            is the linear ensemble.
          </p>
          <p className="text-[11px] text-muted-foreground/80 mt-2 max-w-2xl leading-relaxed italic">
            Note · at v2024-12 scale the held-out delta per recipe target is usually 0–2 edges,
            so most cells collapse to 0.0 or 1.0 — the matrix is information-poor by data, not
            by code. Continuous gradients appear once STRING / BioGRID / IntAct overlays land
            and the eval-minus-train delta grows to dozens of edges per recipe.
          </p>
        </div>
        <div className="flex gap-2 items-center">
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
          <select
            value={topK}
            onChange={(e) => setTopK(Number(e.target.value))}
            className="bg-background border border-border rounded-md px-2 py-1 text-xs font-mono"
          >
            {[10, 25, 50, 100].map((k) => (
              <option key={k} value={k}>
                top-{k}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isLoading && (
        <div className="text-sm text-muted-foreground font-mono">
          Evaluating matrix…
        </div>
      )}
      {error && (
        <div className="text-sm text-destructive font-mono">
          {String((error as Error).message)}
        </div>
      )}

      {data && data.rows.length === 0 && (
        <div className="rounded-xl border border-dashed border-border p-8 text-sm text-muted-foreground">
          No recipes registered for <span className="font-mono">{domain}</span>{" "}
          yet — recipes ship with the next aggregator snapshot.
        </div>
      )}

      {data && data.rows.length > 0 && (
        <>
          {/* Temporal axis — snapshot-wide train → eval delta, drives the
              "out of how many held-out edges" denominator for every cell. */}
          {data.snapshotSummary && (
            <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-[11px] font-mono text-muted-foreground border border-border rounded-lg px-4 py-3 bg-secondary/30">
              <div>
                <span className="text-foreground/60 uppercase tracking-widest mr-2">
                  train
                </span>
                <span className="text-foreground tabular-nums">
                  {data.trainVersion ?? "—"}
                </span>
                <span className="text-foreground/40 mx-1.5">·</span>
                <span className="tabular-nums">{data.snapshotSummary.trainEdges} edges</span>
              </div>
              <div className="text-foreground/40">→</div>
              <div>
                <span className="text-foreground/60 uppercase tracking-widest mr-2">
                  eval
                </span>
                <span className="text-foreground tabular-nums">
                  {data.evalVersion ?? "—"}
                </span>
                <span className="text-foreground/40 mx-1.5">·</span>
                <span className="tabular-nums">{data.snapshotSummary.evalEdges} edges</span>
              </div>
              <div className="text-foreground/40">·</div>
              <div>
                <span className="text-accent uppercase tracking-widest mr-2">
                  held-out Δ
                </span>
                <span className="text-foreground tabular-nums font-medium">
                  +{data.snapshotSummary.heldOut}
                </span>{" "}
                <span className="text-foreground/55">new edges to recover</span>
              </div>
            </div>
          )}
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-xs">
              <thead className="bg-secondary/40">
                <tr>
                  <th className="text-left px-4 py-3 font-mono uppercase tracking-widest text-[10px] text-muted-foreground">
                    Recipe
                  </th>
                  <th
                    className="px-3 py-3 font-mono uppercase tracking-widest text-[10px] text-muted-foreground border-r border-border"
                    title="Held-out edges adjacent to a recipe target — the per-row denominator for recall."
                  >
                    held-out
                  </th>
                  {data.metrics.map((m) => (
                    <th
                      key={m.id}
                      className={cn(
                        "px-3 py-3 font-mono uppercase tracking-widest text-[10px]",
                        m.id === "ensemble"
                          ? "text-accent border-l border-border"
                          : "text-muted-foreground",
                      )}
                    >
                      <div>{m.id}</div>
                      {m.status !== "ready" && (
                        <div className="text-[9px] normal-case tracking-normal opacity-60 mt-0.5">
                          {m.status}
                        </div>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.recipeId} className="border-t border-border">
                    <td className="px-4 py-3 align-top">
                      <div className="font-medium text-foreground">
                        {row.title}
                      </div>
                      <div className="font-mono text-[10px] text-muted-foreground mt-0.5">
                        {row.recipeId}
                      </div>
                    </td>
                    <td
                      className={cn(
                        "px-3 py-3 text-center font-mono tabular-nums border-r border-border",
                        row.heldOut === 0
                          ? "text-muted-foreground/60"
                          : row.heldOut < 3
                            ? "text-amber-700"
                            : "text-foreground",
                      )}
                      title={`${row.heldOut} new edges adjacent to ${row.targets} target(s) — out of which the recall column is measured`}
                    >
                      {row.heldOut}
                    </td>
                    {row.cells.map((c) => (
                      <td
                        key={c.metric}
                        className={cn(
                          "px-3 py-3 text-center font-mono",
                          c.metric === "ensemble" && "border-l border-border",
                          cellColor(c.recall, c.status),
                        )}
                        title={`recall=${c.recall.toFixed(2)} of ${row.heldOut} held-out · precision=${c.precision.toFixed(2)} · ${c.status}`}
                      >
                        {c.status === "ready"
                          ? c.recall.toFixed(2)
                          : "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <p className="text-[11px] font-mono text-muted-foreground mt-4 max-w-3xl leading-relaxed">
        Ensemble weights are fit on the train snapshot; recovery is measured on
        the held-out eval snapshot. GNRE and GFlowNet contribute only on recipes
        where their snapshot scores are present.
      </p>
    </section>
  );
}
