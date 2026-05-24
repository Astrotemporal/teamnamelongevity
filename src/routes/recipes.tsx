import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { getRecipes } from "@/data/recipes";
import { currentVersionFor, loadDataset } from "@/data/proteins";
import type { Domain } from "@/data/proteins.schema";
import type { ProteinRecipe } from "@/data/recipes.schema";
import { ProductionBadge } from "@/components/ProductionBadge";
import { RecipeDrafter } from "@/components/RecipeDrafter";
import { cn } from "@/lib/utils";

/** Coverage of a recipe against the current snapshot:
 *  - found:   expected partner is in the snapshot AND has an edge to ≥1 target
 *  - pending: in the snapshot but not yet edge-connected to a target
 *  - missing: not in the snapshot at all */
interface Coverage {
  found: string[];
  pending: string[];
  missing: string[];
  totalExpected: number;
}

function coverageFor(recipe: ProteinRecipe): Coverage | null {
  const version = currentVersionFor(recipe.domain);
  if (!version) return null;
  try {
    const ds = loadDataset(version);
    const symbols = new Set(ds.proteins.map((p) => p.symbol));
    const targets = new Set(recipe.targets.map((t) => t.symbol));
    const edgePartnersOfTargets = new Set<string>();
    for (const e of ds.edges) {
      if (targets.has(e.a)) edgePartnersOfTargets.add(e.b);
      if (targets.has(e.b)) edgePartnersOfTargets.add(e.a);
    }
    const found: string[] = [];
    const pending: string[] = [];
    const missing: string[] = [];
    for (const p of recipe.expectedPartners) {
      if (!symbols.has(p)) missing.push(p);
      else if (edgePartnersOfTargets.has(p)) found.push(p);
      else pending.push(p);
    }
    return { found, pending, missing, totalExpected: recipe.expectedPartners.length };
  } catch {
    return null;
  }
}

export const Route = createFileRoute("/recipes")({
  head: () => ({
    meta: [
      { title: "Recipes — ablation axes · Team Name Pending" },
      {
        name: "description",
        content:
          "Browse the 15 Claude-authored ablation-axis recipes: target proteins, expected partners, attribute filters, citations. Each row in the cross-axis recovery matrix.",
      },
    ],
  }),
  component: RecipesPage,
});

const DOMAIN_LABELS: Record<Domain, string> = {
  longevity: "Longevity",
  cancer: "Cancer",
  "rare-disease": "Rare disease",
};

function RecipesPage() {
  const [domainFilter, setDomainFilter] = useState<Domain | "all">("all");
  const recipes = useMemo(() => {
    const all = ["longevity", "cancer", "rare-disease"].flatMap((d) =>
      getRecipes(d as Domain),
    );
    return domainFilter === "all" ? all : all.filter((r) => r.domain === domainFilter);
  }, [domainFilter]);

  return (
    <div className="max-w-[1400px] mx-auto px-6 md:px-8 lg:px-10 py-14">
      <ProductionBadge />
      <div className="text-accent font-mono text-xs font-medium mb-6 flex items-center gap-2">
        <span className="size-1 bg-accent" /> RECIPES · ABLATION AXES
      </div>
      <h1 className="text-5xl md:text-7xl font-extrabold tracking-tight leading-[0.95] mb-8 text-balance">
        15 ways to grade a model.
      </h1>
      <p className="text-xl text-muted-foreground leading-relaxed max-w-3xl text-pretty mb-10">
        Each recipe pins a biological hallmark — mTOR-autophagy, RTK-MAPK,
        lysosomal-storage, ciliopathies, … — and grades any model by its per-recipe
        recall@K against held-out edges. Authored by Claude with PubMed-cited
        rationale; bound to the snapshot version they were authored against.
      </p>

      {/* Interactive Claude recipe drafter — hoisted above the static
          catalog so it's the first thing visitors interact with. */}
      <div className="mb-12">
        <RecipeDrafter />
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-8">
        <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
          Filter
        </span>
        {(["all", "longevity", "cancer", "rare-disease"] as const).map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setDomainFilter(d)}
            className={cn(
              "px-3 py-1.5 rounded-full text-[11px] font-mono border transition-colors",
              domainFilter === d
                ? "bg-accent text-accent-foreground border-accent"
                : "border-border text-muted-foreground hover:text-foreground hover:border-foreground",
            )}
          >
            {d === "all" ? "all (15)" : `${DOMAIN_LABELS[d]} (${getRecipes(d).length})`}
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {recipes.map((r) => (
          <RecipeCard key={r.id} recipe={r} />
        ))}
      </div>

      <footer className="mt-16 border-t border-border pt-6 text-xs font-mono text-muted-foreground">
        Recipes file: <span className="text-foreground">src/data/recipes.json</span> · v1@2024-12
      </footer>
    </div>
  );
}

function RecipeCard({ recipe }: { recipe: ProteinRecipe }) {
  const domainColor: Record<Domain, string> = {
    longevity: "bg-accent/10 text-accent border-accent/30",
    cancer: "bg-foreground/10 text-foreground border-foreground/30",
    "rare-disease": "bg-muted-foreground/10 text-muted-foreground border-muted-foreground/30",
  };

  const coverage = coverageFor(recipe);

  return (
    <article className="rounded-xl border border-border bg-background p-6 md:p-8">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2 mb-3">
        <span
          className={cn(
            "px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase tracking-widest border",
            domainColor[recipe.domain],
          )}
        >
          {recipe.domain}
        </span>
        <h2 className="text-2xl font-bold tracking-tight">{recipe.title}</h2>
        <span className="text-xs font-mono text-muted-foreground ml-auto">{recipe.id}</span>
      </div>

      <p className="text-sm text-foreground/90 leading-relaxed mb-2">{recipe.summary}</p>
      <p className="text-xs text-muted-foreground leading-relaxed mb-5">{recipe.rationale}</p>

      {coverage && coverage.totalExpected > 0 && (
        <CoverageStripe coverage={coverage} />
      )}

      <div className="grid gap-6 md:grid-cols-2 mb-5">
        <div>
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
            Targets ({recipe.targets.length})
          </div>
          <ul className="space-y-1.5">
            {recipe.targets.map((t) => (
              <li key={t.symbol} className="flex items-start gap-2 text-sm">
                <Link
                  to="/explorer"
                  search={{ id: t.symbol, domain: recipe.domain, recipe: recipe.id }}
                  className="font-mono font-medium text-foreground hover:text-accent transition-colors shrink-0"
                >
                  {t.symbol}
                </Link>
                {t.rationale && (
                  <span className="text-xs text-muted-foreground">— {t.rationale}</span>
                )}
              </li>
            ))}
          </ul>
        </div>

        <div>
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
            Expected partners ({recipe.expectedPartners.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {recipe.expectedPartners.map((p) => (
              <Link
                key={p}
                to="/explorer"
                search={{ id: p, domain: recipe.domain }}
                className="px-2 py-0.5 rounded text-[11px] font-mono border border-border text-muted-foreground hover:text-foreground hover:border-foreground transition-colors"
              >
                {p}
              </Link>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-x-6 gap-y-2 text-[11px] font-mono">
        <div>
          <span className="text-muted-foreground">attributes:</span>{" "}
          <span className="text-foreground">
            {recipe.attributeFilter.length > 0 ? recipe.attributeFilter.join(" · ") : "—"}
          </span>
        </div>
        <div>
          <span className="text-muted-foreground">metrics:</span>{" "}
          <span className="text-foreground">{recipe.metricsOfInterest.join(" · ")}</span>
        </div>
      </div>

      {recipe.citations.length > 0 && (
        <div className="mt-4 pt-4 border-t border-border">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
            Citations
          </div>
          <ul className="space-y-1 text-xs">
            {recipe.citations.map((c) => (
              <li key={c.url}>
                <a
                  href={c.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-accent hover:text-foreground transition-colors"
                >
                  {c.label} ↗
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

function CoverageStripe({ coverage }: { coverage: Coverage }) {
  const { found, pending, missing, totalExpected } = coverage;
  const pct = (n: number) => (n / totalExpected) * 100;
  return (
    <div className="mb-5 p-3 rounded-lg border border-border bg-secondary/30">
      <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1.5">
        <span>Coverage against current snapshot</span>
        <span className="text-foreground">
          {found.length}/{totalExpected} edge-connected
        </span>
      </div>
      <div className="flex h-2.5 rounded-full overflow-hidden bg-muted/30 mb-2">
        {found.length > 0 && (
          <div
            className="bg-accent"
            style={{ width: `${pct(found.length)}%` }}
            title={`${found.length} expected partners already edge-connected to a target: ${found.join(", ")}`}
          />
        )}
        {pending.length > 0 && (
          <div
            className="bg-foreground/40"
            style={{ width: `${pct(pending.length)}%` }}
            title={`${pending.length} expected partners present in the snapshot universe but not yet edge-connected: ${pending.join(", ")}`}
          />
        )}
        {missing.length > 0 && (
          <div
            className="bg-destructive/40"
            style={{ width: `${pct(missing.length)}%` }}
            title={`${missing.length} expected partners not in the snapshot universe: ${missing.join(", ")}`}
          />
        )}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] font-mono">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-sm bg-accent" />
          <span className="text-muted-foreground">edge-connected:</span>
          <span className="text-foreground tabular-nums">{found.length}</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-sm bg-foreground/40" />
          <span className="text-muted-foreground">in universe, no edge:</span>
          <span className="text-foreground tabular-nums">{pending.length}</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-sm bg-destructive/40" />
          <span className="text-muted-foreground">out of universe:</span>
          <span className="text-foreground tabular-nums">{missing.length}</span>
        </span>
      </div>
    </div>
  );
}
