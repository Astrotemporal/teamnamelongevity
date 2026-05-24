import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { zodValidator, fallback } from "@tanstack/zod-adapter";
import { z } from "zod";
import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";

import { discoverCandidates } from "@/lib/discovery/discovery.functions";
import { fetchBatchNovelty } from "@/lib/novelty/europepmc.functions";
import { getRecipes } from "@/data/recipes";
import { detectIdKind, resolveIdentifier } from "@/lib/ids/identifier";
import { listScorers } from "@/lib/models/registry";
import { currentVersionFor, loadDataset } from "@/data/proteins";
import { MolStarViewer } from "@/components/MolStarViewer";
import { ProvenanceSparkline } from "@/components/ProvenanceSparkline";
import { projectSubnetwork } from "@/lib/explorer/project-subnetwork";
import { ForceGraph3DWidget, type PredictedEdge } from "@/components/ForceGraph3DWidget";
import { getPredictions } from "@/data/predictions";
import { ProductionBadge } from "@/components/ProductionBadge";
import { cn } from "@/lib/utils";

const searchSchema = z.object({
  id: fallback(z.string(), "SIRT1").default("SIRT1"),
  kind: fallback(z.string(), "auto").default("auto"),
  orf: fallback(z.string(), "").default(""),
  metric: fallback(z.string(), "l3").default("l3"),
  recipe: fallback(z.string(), "").default(""),
  domain: fallback(z.enum(["longevity", "cancer", "rare-disease"]), "longevity").default("longevity"),
});

const DOMAIN_LABELS: Record<"longevity" | "cancer" | "rare-disease", string> = {
  longevity: "Longevity",
  cancer: "Cancer",
  "rare-disease": "Rare disease",
};

/** Pull example symbols from the actual snapshot — sorted by degree descending
 * so hub proteins surface first. No hardcoded lists. */
function pickExamples(domain: "longevity" | "cancer" | "rare-disease", n = 6): string[] {
  const version = currentVersionFor(domain);
  if (!version) return [];
  try {
    const ds = loadDataset(version);
    const degree = new Map<string, number>();
    for (const e of ds.edges) {
      degree.set(e.a, (degree.get(e.a) ?? 0) + 1);
      degree.set(e.b, (degree.get(e.b) ?? 0) + 1);
    }
    return ds.proteins
      .map((p) => p.symbol)
      .sort((a, b) => (degree.get(b) ?? 0) - (degree.get(a) ?? 0))
      .slice(0, n);
  } catch {
    return [];
  }
}

export const Route = createFileRoute("/explorer")({
  validateSearch: zodValidator(searchSchema),
  head: () => ({
    meta: [
      { title: "Explorer — Score any protein · Team Name Pending" },
      {
        name: "description",
        content:
          "Versioned interactome explorer: pick any protein by gene symbol, ORF ID, or UniProt accession, rank candidate partners with L3/AF3/ESM/GNRE/GFlowNet/Ensemble, and bind to disease recipes.",
      },
      { property: "og:title", content: "Team Name Pending Explorer — score any protein" },
      {
        property: "og:description",
        content: "Identifier-polymorphic protein explorer over versioned snapshots, recipes and a model registry.",
      },
    ],
  }),
  component: ExplorerPage,
});

function ExplorerPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [draftId, setDraftId] = useState(search.id);
  const discover = useServerFn(discoverCandidates);
  const fetchNovelty = useServerFn(fetchBatchNovelty);
  const [noveltyMap, setNoveltyMap] = useState<
    Map<string, { hits: number; novelty: number; source: string }>
  >(new Map());
  const [noveltyLoading, setNoveltyLoading] = useState(false);

  const scorers = listScorers();
  const recipes = getRecipes(search.domain);
  const detectedKind = detectIdKind(search.id);

  // Keep the local input synced with URL state — important after a domain
  // switch (or any external `applyId` / navigate call) so the input shows the
  // new target rather than the stale draft.
  useEffect(() => {
    setDraftId(search.id);
  }, [search.id]);

  // Pull examples dynamically from the snapshot (top-degree proteins per domain).
  const examples = useMemo(() => pickExamples(search.domain), [search.domain]);

  const { data, isFetching, error, refetch, isPending } = useQuery({
    queryKey: ["discover", search.id, search.kind, search.orf, search.metric, search.recipe, search.domain],
    queryFn: () =>
      discover({
        data: {
          id: search.id,
          kind: search.kind === "auto" ? undefined : search.kind,
          orf: search.orf || undefined,
          metric: search.metric as never,
          domain: search.domain,
          recipeId: search.recipe || undefined,
          topK: 25,
        },
      }),
    enabled: Boolean(search.id),
  });
  const busy = isFetching || isPending;

  // Project the snapshot's neighborhood of the resolved target into the
  // legacy Subnetwork shape so MolStarViewer's Expand panel can render the
  // topology + structure together.
  const subnetwork = useMemo(() => {
    if (!data?.ok) return undefined;
    const version = data.version ?? currentVersionFor(search.domain);
    if (!version) return undefined;
    try {
      const ds = loadDataset(version);
      return projectSubnetwork(ds, data.target);
    } catch {
      return undefined;
    }
  }, [data, search.domain]);

  function applyId(id: string) {
    setDraftId(id);
    navigate({ search: (prev: Record<string, string>) => ({ ...prev, id, orf: "" }) });
  }

  return (
    <div className="max-w-[1400px] mx-auto px-6 md:px-8 lg:px-10 py-14">
      <ProductionBadge />
      <div className="text-accent font-mono text-xs font-medium mb-6 flex items-center gap-2">
        <span className="size-1 bg-accent" /> 03 / EXPLORER
      </div>
      <h1 className="text-5xl md:text-7xl font-extrabold tracking-tight leading-[0.95] mb-8 text-balance">
        Score any protein.
      </h1>
      <p className="text-xl text-muted-foreground leading-relaxed max-w-3xl text-pretty mb-10">
        Type a gene symbol, ORF ID, or UniProt accession. The explorer resolves it against the
        current snapshot, runs the selected metric over candidates not yet recorded as partners,
        and surfaces the top discoveries — optionally narrowed by a disease recipe.
      </p>

      {/* Protein spotlight */}
      <section className="rounded-xl border border-border bg-secondary/30 p-6 md:p-8 mb-8">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = draftId.trim();
            if (!trimmed) return;
            // If id is unchanged, force a refetch so the user sees activity
            // (otherwise React Query no-ops on identical params).
            if (trimmed === search.id) {
              void refetch();
            } else {
              applyId(trimmed);
            }
          }}
          className="flex items-stretch gap-2 mb-3"
        >
          <div className="relative flex-1">
            <input
              value={draftId}
              onChange={(e) => setDraftId(e.target.value)}
              placeholder={examples[0] ? `e.g. ${examples[0]} or hORF12345 / Q96EB6 / ENSG…` : "Enter a gene symbol / ORF / UniProt / Ensembl ID"}
              className="w-full h-11 px-3 rounded-lg border border-border bg-background font-mono text-sm focus:outline-none focus:border-foreground transition-colors"
              maxLength={64}
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-mono uppercase tracking-widest text-muted-foreground border border-border rounded px-1.5 py-0.5">
              {detectIdKind(draftId)}
            </span>
          </div>
          <button
            type="submit"
            disabled={busy || !draftId.trim()}
            className={cn(
              "h-11 px-5 rounded-lg text-sm font-semibold",
              "transition-all duration-150 ease-out",
              "bg-foreground text-white",
              "hover:opacity-90 hover:shadow-sm",
              "active:scale-[0.97] active:opacity-80",
              "focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2",
              "disabled:bg-muted disabled:text-muted-foreground disabled:cursor-not-allowed",
              "flex items-center gap-2 min-w-[6.5rem] justify-center",
              busy && "ring-2 ring-accent ring-offset-2",
            )}
            aria-label="Score the entered protein"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {busy ? "Scoring…" : "Score"}
          </button>
        </form>

        {/* Live resolution preview — shows what the entered ID maps to
            before the user clicks Score. Especially load-bearing for
            ENSG / UniProt input where the user can't eyeball the result. */}
        {draftId.trim() && (() => {
          const trimmed = draftId.trim();
          const kind = detectIdKind(trimmed);
          if (kind === "symbol" || kind === "unknown") return null;
          const version = currentVersionFor(search.domain);
          if (!version) return null;
          try {
            const r = resolveIdentifier(trimmed, { version });
            const resolved = r.canonicalSymbol;
            if (!resolved || resolved === trimmed.toUpperCase()) {
              return (
                <div className="text-[11px] font-mono text-muted-foreground mb-3">
                  ⊘ {trimmed} not mapped to any gene symbol — try the universal
                  ENSG map via <code className="text-foreground">make patch-ensembl</code>.
                </div>
              );
            }
            const ds = loadDataset(version);
            const inSnapshot = ds.proteins.some((p) => p.symbol === resolved);
            return (
              <div className="text-[11px] font-mono text-muted-foreground mb-3">
                <span className="text-foreground">{trimmed}</span> →{" "}
                <span className="text-foreground">{resolved}</span>
                {inSnapshot ? (
                  <span className="ml-2 text-emerald-700">
                    ✓ in {search.domain}@{version.split("@")[1] ?? version}
                  </span>
                ) : (
                  <span className="ml-2 text-amber-700">
                    ⚠ not in {search.domain} snapshot — click Score to cross-check siblings
                  </span>
                )}
              </div>
            );
          } catch {
            return null;
          }
        })()}

        <div className="flex flex-wrap items-center gap-2 mb-3">
          <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            Domain
          </span>
          {(["longevity", "cancer", "rare-disease"] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => {
                const firstExample = pickExamples(d, 1)[0] ?? "";
                navigate({
                  search: (prev: Record<string, string>) => ({
                    ...prev,
                    domain: d,
                    // Reset id + recipe on domain switch; the example is the
                    // top-degree protein in the destination snapshot.
                    id: firstExample,
                    recipe: "",
                  }),
                });
                setDraftId(firstExample);
              }}
              className={cn(
                "px-2.5 py-1 rounded-full text-[11px] font-mono border transition-colors",
                search.domain === d
                  ? "bg-accent text-accent-foreground border-accent"
                  : "border-border text-muted-foreground hover:text-foreground hover:border-foreground",
              )}
            >
              {DOMAIN_LABELS[d]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 mb-4">
          <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            Kind
          </span>
          {(["auto", "symbol", "orf", "uniprot"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => navigate({ search: (prev: Record<string, string>) => ({ ...prev, kind: k }) })}
              className={cn(
                "px-2.5 py-1 rounded-full text-[11px] font-mono border transition-colors",
                search.kind === k
                  ? "bg-foreground text-background border-foreground"
                  : "border-border text-muted-foreground hover:text-foreground hover:border-foreground",
              )}
            >
              {k}
            </button>
          ))}
          <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground ml-4">
            Examples
          </span>
          {examples.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => applyId(ex)}
              className="px-2.5 py-1 rounded-full text-[11px] font-mono border border-border text-muted-foreground hover:text-foreground hover:border-foreground"
            >
              {ex}
            </button>
          ))}
        </div>

        {data?.ok && data.resolved && (
          <div className="text-xs font-mono text-muted-foreground">
            Resolved <span className="text-foreground">{data.resolved.canonicalSymbol}</span>
            {data.resolved.uniprot && ` · ${data.resolved.uniprot}`}
            {data.resolved.orfIds.length > 0 &&
              ` · ${data.resolved.orfIds.length} ORF${data.resolved.orfIds.length === 1 ? "" : "s"}`}
            {data.resolved.selectedOrf && ` · scoped to ${data.resolved.selectedOrf}`}
            {` · detected kind: ${detectedKind}`}
            {` · ${data.candidates.length} candidate${data.candidates.length === 1 ? "" : "s"} scored`}
          </div>
        )}
      </section>

      {/* Structure + topology viewer */}
      {data?.ok && data.resolved.uniprot && subnetwork && (
        <section className="mb-8">
          <MolStarViewer
            uniprot={data.resolved.uniprot}
            label={data.resolved.canonicalSymbol}
            caption={`Click ↗ AFDB for the full AlphaFold page · click Expand to see ${subnetwork.nodes.length}-node neighborhood with hoverable per-node structure.`}
            network={subnetwork}
            height={520}
          />
        </section>
      )}

      {/* 3D neighborhood — migrated from /benchmarks 2026-05-24. Dedicated
          full-width pane; the pinned Mol* card inside the widget is now
          resizable from its bottom-right corner (and the card is anchored
          top-left so the resize handle extends into the visible viewport). */}
      {data?.ok && subnetwork && (
        <section className="mb-12">
          <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">
            3D neighborhood · with ML overlay
          </div>
          <h2 className="text-2xl md:text-3xl font-bold tracking-tight mb-2">
            {subnetwork.focal} in 3D
          </h2>
          <p className="text-sm text-muted-foreground leading-relaxed mb-4 max-w-3xl">
            Three.js view of the full L3 edge set plus top-ranked candidate
            edges predicted by the offline-trained scorers (dashed-color by
            source model). Drag to orbit · scroll to zoom · hover for
            metadata · click a node to pin a resizable Mol* preview.
          </p>
          <ForceGraph3DWidget
            network={subnetwork}
            height={720}
            predicted={computePredictedForFocal(subnetwork.focal)}
          />
        </section>
      )}
      {data?.ok && !data.resolved.uniprot && (
        <section className="mb-8 rounded-xl border border-dashed border-border bg-secondary/30 p-6 text-sm text-muted-foreground font-mono">
          No AlphaFold structure available — {data.resolved.canonicalSymbol} has no UniProt accession in the current snapshot's idmap.
        </section>
      )}

      {/* Controls */}
      <section className="grid gap-6 md:grid-cols-2 mb-8">
        <div>
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
            Metric
          </div>
          <div className="flex flex-wrap gap-2">
            {scorers.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => navigate({ search: (prev: Record<string, string>) => ({ ...prev, metric: s.id }) })}
                className={cn(
                  "px-3 py-1.5 rounded-full text-[11px] font-mono border transition-colors",
                  search.metric === s.id
                    ? "bg-foreground text-background border-foreground"
                    : "border-border text-muted-foreground hover:text-foreground hover:border-foreground",
                  s.meta.status !== "ready" && "opacity-60",
                )}
                title={s.meta.statusNote ?? s.label}
              >
                {s.id}
                {s.meta.status !== "ready" && " · pending"}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
            Recipe ({DOMAIN_LABELS[search.domain].toLowerCase()})
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => navigate({ search: (prev: Record<string, string>) => ({ ...prev, recipe: "" }) })}
              className={cn(
                "px-3 py-1.5 rounded-full text-[11px] font-mono border transition-colors",
                !search.recipe
                  ? "bg-foreground text-background border-foreground"
                  : "border-border text-muted-foreground hover:text-foreground hover:border-foreground",
              )}
            >
              all
            </button>
            {recipes.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => navigate({ search: (prev: Record<string, string>) => ({ ...prev, recipe: r.id }) })}
                className={cn(
                  "px-3 py-1.5 rounded-full text-[11px] font-mono border transition-colors",
                  search.recipe === r.id
                    ? "bg-foreground text-background border-foreground"
                    : "border-border text-muted-foreground hover:text-foreground hover:border-foreground",
                )}
              >
                {r.id}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Results */}
      <section className="rounded-xl border border-border bg-background overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Discoveries · top candidates not in current snapshot
            </div>
            <div className="font-mono text-sm">
              {data?.ok
                ? `${data.candidates.length} candidates · metric ${data.metric} · ${data.knownPartnerCount} known partners excluded`
                : isFetching
                  ? "Scoring…"
                  : "—"}
            </div>
          </div>
          {data?.ok && data.scorerStatus !== "ready" && (
            <div className="text-[10px] font-mono uppercase tracking-widest text-accent">
              {data.scorerStatus}
            </div>
          )}
        </div>
        {data?.ok && data.scorerNote && (
          <div className="px-4 py-2 text-[11px] font-mono text-muted-foreground border-b border-border bg-secondary/30">
            {data.scorerNote}
          </div>
        )}
        {error && (
          <div className="px-4 py-6 text-sm text-destructive font-mono">
            {(error as Error).message}
          </div>
        )}
        {data?.ok === false && (
          <div className="px-4 py-6 text-sm text-destructive font-mono space-y-3">
            <div>{data.error}</div>
            {"suggestDomain" in data && data.suggestDomain && (
              <button
                type="button"
                onClick={() => {
                  const d = data.suggestDomain as
                    | "longevity"
                    | "cancer"
                    | "rare-disease";
                  navigate({
                    search: (prev: Record<string, unknown>) => ({
                      ...prev,
                      domain: d,
                    }),
                  });
                }}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-accent text-accent text-xs font-mono hover:bg-accent hover:text-accent-foreground transition-colors"
              >
                ↻ Switch to {data.suggestDomain} snapshot
              </button>
            )}
          </div>
        )}
        {data?.ok && (
          <>
            <div className="px-4 py-2 border-b border-border flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={noveltyLoading || data.candidates.length === 0}
                onClick={async () => {
                  if (data.candidates.length === 0) return;
                  setNoveltyLoading(true);
                  try {
                    const r = await fetchNovelty({
                      data: {
                        target: data.target,
                        candidates: data.candidates.map((c) => c.candidate),
                        version: data.version,
                      },
                    });
                    if (r.ok) {
                      const next = new Map<string, { hits: number; novelty: number; source: string }>();
                      for (const e of r.results) {
                        if (e.hits >= 0)
                          next.set(e.candidate, { hits: e.hits, novelty: e.novelty, source: e.source });
                      }
                      setNoveltyMap(next);
                    }
                  } finally {
                    setNoveltyLoading(false);
                  }
                }}
                className={cn(
                  "text-[10px] font-mono uppercase tracking-widest border border-border rounded px-2 py-1",
                  "hover:text-foreground hover:border-foreground transition-colors",
                  "disabled:opacity-50 disabled:cursor-not-allowed",
                  noveltyLoading && "ring-1 ring-accent",
                )}
              >
                {noveltyLoading ? "fetching novelty…" : "Add novelty (Europe PMC)"}
              </button>
            </div>
            <table className="w-full text-sm">
            <thead className="bg-secondary/50 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2">#</th>
                <th className="text-left px-3 py-2">Candidate</th>
                <th className="text-right px-3 py-2">Score</th>
                <th className="text-right px-3 py-2">PubMed hits</th>
                <th className="text-right px-3 py-2">Novelty</th>
                <th
                  className="text-center px-3 py-2"
                  title="Per-row score from each offline-trained model — left to right: GNRE (graph-neighborhood recursive encoder) · GFlowNet · Ensemble (NN gate). Cell shade ∝ score, dim = no data."
                >
                  <div className="flex flex-col items-center gap-0.5">
                    <span>GNRE·GFN·Ens</span>
                    <span className="text-[8px] font-normal normal-case tracking-normal text-muted-foreground/80">
                      offline-trained
                    </span>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.candidates.map((c, i) => {
                const nov = noveltyMap.get(c.candidate);
                return (
                  <tr key={c.candidate} className="border-t border-border">
                    <td className="px-3 py-2 text-muted-foreground tabular-nums">{i + 1}</td>
                    <td className="px-3 py-2 font-mono">{c.candidate}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-mono">
                      {c.score.toFixed(3)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums font-mono text-muted-foreground">
                      {nov ? nov.hits.toLocaleString() : "—"}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums font-mono">
                      {nov ? nov.novelty.toFixed(3) : "—"}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <ProvenanceSparkline
                        version={data.version}
                        target={data.target}
                        candidate={c.candidate}
                      />
                    </td>
                  </tr>
                );
              })}
              {data.candidates.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground font-mono text-xs">
                    No candidates surfaced. Try a different metric or clear the recipe filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {noveltyMap.size > 0 && (
            <div className="px-4 py-2 text-[10px] font-mono text-muted-foreground border-t border-border">
              Novelty = 1 / (1 + ln(hits + 1)) · low PubMed co-mention count ⇒ more novel candidate edge. Source:{" "}
              {[...noveltyMap.values()][0].source}.
            </div>
          )}
          </>
        )}
      </section>

      <div className="mt-12 text-xs text-muted-foreground max-w-3xl">
        Models marked <span className="font-mono">pending</span> have no scores baked into the
        current snapshot — see{" "}
        <Link to="/methods" className="text-accent underline underline-offset-4">
          /methods
        </Link>{" "}
        for the per-model interface contract and the offline training pipelines that produce
        those scores.
      </div>
    </div>
  );
}

/** Compute up-to-8 ML-predicted candidate edges for the focal protein from
 *  the currently-published predictions JSON. Mirror of the function that
 *  used to live in /benchmarks before the 3D widget migrated here.        */
function computePredictedForFocal(focal: string): PredictedEdge[] {
  const domains: Array<"longevity" | "cancer" | "rare-disease"> = [
    "longevity",
    "cancer",
    "rare-disease",
  ];
  let domain: "longevity" | "cancer" | "rare-disease" | undefined;
  let version: string | undefined;
  for (const d of domains) {
    const v = currentVersionFor(d);
    if (!v) continue;
    const preds = getPredictions(v);
    if (!preds) continue;
    for (const map of Object.values(preds.scorers ?? {})) {
      if (!map) continue;
      for (const k of Object.keys(map)) {
        if (k.startsWith(`${focal}__`) || k.endsWith(`__${focal}`)) {
          domain = d;
          version = v;
          break;
        }
      }
      if (domain) break;
    }
    if (domain) break;
  }
  if (!domain || !version) return [];

  const preds = getPredictions(version);
  if (!preds?.scorers) return [];

  const out: PredictedEdge[] = [];
  for (const model of ["rlm", "gflownet", "ensemble"] as const) {
    const map = preds.scorers[model];
    if (!map) continue;
    const rows: { candidate: string; score: number }[] = [];
    for (const [k, v] of Object.entries(map)) {
      let candidate: string | null = null;
      if (k.startsWith(`${focal}__`)) candidate = k.slice(focal.length + 2);
      else if (k.endsWith(`__${focal}`)) candidate = k.slice(0, -focal.length - 2);
      if (candidate) rows.push({ candidate, score: v });
    }
    rows.sort((a, b) => b.score - a.score);
    for (const r of rows.slice(0, 3)) {
      out.push({ source: focal, target: r.candidate, model, score: r.score });
    }
  }
  return out;
}
