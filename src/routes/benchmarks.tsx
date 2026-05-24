import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { ComparisonSurface } from "@/components/ComparisonSurface";
import { currentVersionFor } from "@/data/proteins";
import { MetaModelPanel } from "@/components/MetaModelPanel";
import { RecipeRecoveryMatrix } from "@/components/RecipeRecoveryMatrix";
import { TopologyMetricsPanel } from "@/components/TopologyMetricsPanel";
import { MolStarViewer } from "@/components/MolStarViewer";
import { ProteinExplorer } from "@/components/ProteinExplorer";
import { ProductionBadge } from "@/components/ProductionBadge";
import { HubRankingChart } from "@/components/HubRankingChart";
import { RecallCurvesChart } from "@/components/RecallCurvesChart";
import { FOCALS, focalById, type FocalEntry } from "@/data/focals";
import { selectFocalNetwork } from "@/lib/explorer/snapshot-subnetwork";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/benchmarks")({
  head: () => ({
    meta: [
      { title: "Benchmarks — L3 vs AlphaFold 3 vs ESM · Team Name Pending" },
      {
        name: "description",
        content:
          "Schema-driven PPI comparison: graph-topology L3 against AlphaFold 3 (structural) and ESM-2 (sequence) baselines on the current eval snapshot, with structure viewer, topology metrics and the meta-model demo.",
      },
      { property: "og:title", content: "Benchmarks — L3 vs AlphaFold 3 vs ESM" },
      {
        property: "og:description",
        content:
          "Three synchronized graph panels, regime-based meta-model demo, AlphaFold structure viewer and live topology metrics — all derived from the current eval snapshot.",
      },
    ],
  }),
  component: BenchmarksPage,
});

const DEFAULT_FOCAL = FOCALS[0]?.symbol ?? "SIRT1";

function BenchmarksPage() {
  const [focalSymbol, setFocalSymbol] = useState(DEFAULT_FOCAL);

  const focalEntry = useMemo<FocalEntry | undefined>(
    () => focalById(focalSymbol),
    [focalSymbol],
  );

  // Build the Subnetwork from the snapshot. The relevance text comes from the
  // editorial FOCAL roster (see src/data/focals.ts).
  const network = useMemo(() => {
    if (!focalEntry) return undefined;
    return selectFocalNetwork(focalEntry.symbol, focalEntry.domain, {
      hops: 2,
      maxNodes: 24,
    });
  }, [focalEntry]);

  return (
    <div className="max-w-[1400px] mx-auto px-6 md:px-8 lg:px-10 py-14">
      <ProductionBadge />
      <div className="text-accent font-mono text-xs font-medium mb-6 flex items-center gap-2">
        <span className="size-1 bg-accent" /> 02 / BENCHMARKS · EXPERIMENTAL
      </div>
      <h1 className="text-5xl md:text-7xl font-extrabold tracking-tight leading-[0.95] mb-8 text-balance">
        Three methods. One neighborhood.
      </h1>
      <p className="text-xl text-muted-foreground leading-relaxed max-w-3xl text-pretty mb-6">
        Hover any protein in any panel — the other two highlight in sync. Switch focal proteins
        to inspect different biology. Slide the confidence threshold to see how each method's
        prediction set thins out.
      </p>
      <p className="text-sm text-muted-foreground/85 leading-relaxed max-w-3xl mb-12">
        Every neighborhood, edge and score on this page is read directly from the
        current eval snapshot ({focalEntry?.domain ?? "—"}{" "}
        {focalEntry ? currentVersionFor(focalEntry.domain) : ""}) — no hand-curated
        mock data. For the production-track gated-fusion benchmark see{" "}
        <Link
          to="/production"
          className="underline underline-offset-2 hover:text-foreground"
        >
          /production
        </Link>
        .
      </p>

      {/* Shared focal-protein selector (roster from src/data/focals.ts) */}
      <div className="mb-10">
        <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-3">
          Focal protein (shared across all panels on this page)
        </div>
        <div className="flex flex-wrap gap-2">
          {FOCALS.map((f) => (
            <button
              key={f.symbol}
              onClick={() => setFocalSymbol(f.symbol)}
              className={cn(
                "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors",
                focalSymbol === f.symbol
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

      {/* Protein explorer — free-text query, snaps the focal selector if the
          user picks a symbol that's in the FOCAL roster, otherwise just
          surfaces the result inside the explorer card. */}
      <div className="mb-12">
        <ProteinExplorer
          onPick={(sym) => {
            const match = FOCALS.find((f) => f.symbol === sym);
            if (match) setFocalSymbol(match.symbol);
          }}
        />
      </div>

      {/* Biological relevance — text + pilot tag come from focals.ts now,
          but the focal symbol must resolve in the current snapshot via
          selectFocalNetwork above. */}
      {focalEntry && (
        <aside className="mb-12 rounded-xl border border-border bg-secondary/40 p-6 md:p-8">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 mb-3">
            <div className="text-[10px] font-mono uppercase tracking-widest text-accent">
              Relevance · {focalEntry.symbol}
            </div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              {focalEntry.pilotLabel}
            </div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground/70">
              {focalEntry.domain} · {currentVersionFor(focalEntry.domain)}
            </div>
          </div>
          <p className="text-sm md:text-[15px] text-foreground/90 leading-relaxed max-w-4xl">
            {focalEntry.relevance}
          </p>
        </aside>
      )}

      {/* If the selected focal symbol isn't in the snapshot — surface that
          rather than silently rendering an empty graph. */}
      {focalEntry && !network && (
        <div className="mb-12 rounded-xl border border-destructive/40 bg-destructive/5 p-6 text-sm">
          <div className="font-mono text-xs uppercase tracking-widest text-destructive mb-2">
            Focal symbol not in current {focalEntry.domain} snapshot
          </div>
          <p className="text-muted-foreground">
            <span className="font-mono">{focalEntry.symbol}</span> is in the roster
            (<span className="font-mono">src/data/focals.ts</span>) but missing from
            the eval snapshot. Either rerun <span className="font-mono">make aggregate-{focalEntry.domain}</span>{" "}
            to refresh, or remove the entry.
          </p>
        </div>
      )}

      {network && (
        <>
          {/* Side-by-side comparison */}
          <ComparisonSurface network={network} />

          {/* Structure + topology metrics */}
          <section className="py-24 grid gap-10 lg:grid-cols-5">
            <div className="lg:col-span-2 space-y-4">
              <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground">
                Structure ↔ Interactome
              </div>
              <h2 className="text-3xl font-bold tracking-tight">
                {network.focal} · molecular view
              </h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                AlphaFold structure for the focal protein, rendered by Mol*. Pair it with the
                topology metrics on the right to relate global graph signal to per-residue
                structural confidence.
              </p>
              {focalEntry && (
                <MolStarViewer
                  uniprot={focalEntry.uniprot}
                  label={focalEntry.symbol}
                  caption={focalEntry.caption}
                  network={network}
                />
              )}
            </div>
            <div className="lg:col-span-3">
              <TopologyMetricsPanel network={network} />
            </div>
          </section>

          {/* Meta-model panel */}
          <section className="py-12 border-t border-border">
            <MetaModelPanel network={network} />
          </section>

          {/* Live recall@K curves — schema-driven shape parity with
              /production Fig 1 + Fig 3 */}
          <RecallCurvesChart />

          {/* Live hub-proxy ranking — parity with /production Fig 2 */}
          <HubRankingChart />

          {/* Recipe × Metric recovery matrix */}
          <RecipeRecoveryMatrix />

          {/* 3D neighborhood widget moved to /explorer as a dedicated
              split-pane view. Removed here per user direction (2026-05-24)
              to stop iterating on it in benchmarks. */}
          <section className="py-10 border-t border-border">
            <h2 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">
              How to read the panels
            </h2>
            <ul className="space-y-3 text-sm text-muted-foreground max-w-3xl">
              <li>
                <span className="text-foreground font-medium">Crimson node</span> — focal protein
                of the subnetwork.
              </li>
              <li>
                <span className="text-foreground font-medium">Crimson edge</span> — predicted
                interaction not present in the experimental HuRI reference (candidate novel edge).
              </li>
              <li>
                <span className="text-foreground font-medium">Slate edge</span> — predicted
                interaction that agrees with HuRI.
              </li>
              <li>
                <span className="text-foreground font-medium">Edge thickness</span> — method's
                confidence score for that interaction.
              </li>
              <li>
                3D neighborhood viewer with ML overlay lives on{" "}
                <Link to="/explorer" className="text-accent hover:text-foreground transition-colors">/explorer ↗</Link>.
              </li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

// computePredictedForFocal helper moved to src/routes/explorer.tsx along
// with the 3D ForceGraph3DWidget on 2026-05-24.
