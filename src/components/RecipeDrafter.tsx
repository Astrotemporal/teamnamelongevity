/**
 * Live "draft a recipe with Claude" surface for /recipes.
 *
 * Demonstrates the AI-assistance-with-guardrails pattern: user picks a
 * domain + theme, server fn hits the Anthropic API, the JSON is parsed +
 * validated against the recipe schema, and every target/partner symbol is
 * checked against the live snapshot's symbol table. The UI surfaces all
 * three stages so reviewers see the chain.
 */
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { Loader2, Sparkles } from "lucide-react";

import { draftRecipeWithClaude } from "@/lib/recipes/draft.functions";
import type { Domain } from "@/data/proteins.schema";
import { cn } from "@/lib/utils";

const DOMAINS: Domain[] = ["longevity", "cancer", "rare-disease"];

const EXAMPLE_THEMES: Record<Domain, string> = {
  longevity: "telomere maintenance and replicative senescence",
  cancer: "Hippo / YAP / TAZ mechanotransduction",
  "rare-disease": "peroxisomal biogenesis disorders",
};

export function RecipeDrafter() {
  const [domain, setDomain] = useState<Domain>("longevity");
  const [theme, setTheme] = useState("");
  const [focal, setFocal] = useState("");
  const draft = useServerFn(draftRecipeWithClaude);

  const mutation = useMutation({
    mutationFn: () =>
      draft({
        data: {
          domain,
          theme: theme || EXAMPLE_THEMES[domain],
          focalProtein: focal || undefined,
        },
      }),
  });

  const result = mutation.data;
  const recipe =
    result && result.status === "ok" ? result.recipe : undefined;

  return (
    <section className="mt-12 rounded-2xl border border-border bg-secondary/30 p-6 md:p-8">
      <div className="flex items-start justify-between flex-wrap gap-4 mb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-widest text-accent mb-2">
            <Sparkles className="size-3.5" />
            AI assistance, with guardrails
          </div>
          <h2 className="text-2xl md:text-3xl font-bold tracking-tight">
            Draft a recipe with Claude
          </h2>
          <p className="text-sm text-muted-foreground leading-relaxed max-w-2xl mt-2">
            Pick a domain and a biological theme. Claude drafts a recipe that
            matches the snapshot schema; we validate every gene symbol
            against the live snapshot so you see immediately which ones are
            in-network. The same path produced the 15 recipes shipped under{" "}
            <code className="font-mono text-foreground">src/data/recipes.json</code>.
          </p>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-[160px_1fr_180px_140px] items-end mb-5">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            Domain
          </span>
          <select
            value={domain}
            onChange={(e) => setDomain(e.target.value as Domain)}
            className="h-10 rounded-lg border border-border bg-background px-3 text-sm font-mono"
          >
            {DOMAINS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            Biological theme
          </span>
          <input
            value={theme}
            onChange={(e) => setTheme(e.target.value)}
            placeholder={`e.g. ${EXAMPLE_THEMES[domain]}`}
            className="h-10 rounded-lg border border-border bg-background px-3 text-sm"
            maxLength={200}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            Anchor (optional)
          </span>
          <input
            value={focal}
            onChange={(e) => setFocal(e.target.value)}
            placeholder="e.g. SIRT1"
            className="h-10 rounded-lg border border-border bg-background px-3 text-sm font-mono"
            maxLength={32}
          />
        </label>
        <button
          type="button"
          onClick={() => mutation.mutate()}
          disabled={mutation.isPending}
          className={cn(
            "h-10 rounded-lg text-sm font-semibold",
            "bg-foreground text-white",
            "transition-all duration-150",
            "hover:opacity-90 active:scale-[0.97]",
            "disabled:bg-muted disabled:text-muted-foreground disabled:cursor-not-allowed",
            "flex items-center gap-2 justify-center",
          )}
        >
          {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
          {mutation.isPending ? "Drafting…" : "Draft recipe"}
        </button>
      </div>

      {/* The prompt that gets sent — transparent so reviewers see exactly
          what AI assistance is producing. */}
      {result?.promptPreview && (
        <details className="mb-4">
          <summary className="cursor-pointer text-[10px] font-mono uppercase tracking-widest text-muted-foreground hover:text-foreground transition-colors">
            Show prompt sent to Claude ▾
          </summary>
          <pre className="mt-2 bg-foreground/[0.04] border border-border rounded-md p-3 text-[11px] font-mono leading-snug overflow-x-auto whitespace-pre-wrap">
            {result.promptPreview}
          </pre>
        </details>
      )}

      {/* Status states. */}
      {result?.status === "no_key" && (
        <div className="rounded-lg border border-dashed border-border bg-background p-4 text-xs">
          <div className="font-mono uppercase tracking-widest text-muted-foreground mb-1">
            API key not configured
          </div>
          <p className="text-foreground/80 leading-relaxed">{result.message}</p>
        </div>
      )}
      {result?.status === "api_error" && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-xs">
          <div className="font-mono uppercase tracking-widest text-destructive mb-1">
            Anthropic API error · HTTP {result.httpStatus}
          </div>
          <p className="font-mono text-foreground/80">{result.message}</p>
        </div>
      )}
      {result?.status === "parse_error" && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-xs">
          <div className="font-mono uppercase tracking-widest text-destructive mb-1">
            Couldn't parse response as JSON
          </div>
          <pre className="font-mono text-foreground/80 whitespace-pre-wrap">{result.raw}</pre>
        </div>
      )}
      {result?.status === "schema_error" && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-xs">
          <div className="font-mono uppercase tracking-widest text-destructive mb-1">
            JSON parsed but didn't match recipe schema
          </div>
          <pre className="font-mono text-foreground/80 whitespace-pre-wrap">
            {JSON.stringify(result.issues, null, 2)}
          </pre>
        </div>
      )}
      {result?.status === "exception" && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-xs">
          <div className="font-mono uppercase tracking-widest text-destructive mb-1">
            Server-side error
          </div>
          <p className="font-mono text-foreground/80">{result.message}</p>
        </div>
      )}

      {/* Success: render the recipe + the symbol-table check. */}
      {recipe && result?.status === "ok" && (
        <article className="rounded-xl border border-border bg-background p-5">
          <header className="mb-4">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-2">
              <span className="text-[10px] font-mono uppercase tracking-widest text-accent">
                drafted · model {result.model}
              </span>
              <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                snapshot {result.snapshotVersion}
              </span>
            </div>
            <h3 className="text-xl font-bold tracking-tight">{recipe.title}</h3>
            <div className="text-[11px] font-mono text-muted-foreground mt-1">
              id · {recipe.id} · domain · {recipe.domain}
            </div>
            <p className="text-sm text-foreground/85 mt-3 leading-relaxed">{recipe.summary}</p>
          </header>

          <div className="grid md:grid-cols-2 gap-5 mb-5">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
                Targets ({recipe.targets.length})
              </div>
              <ul className="space-y-1.5">
                {result.snapshotKnowsSymbol.targets.map((t) => {
                  const r = recipe.targets.find((x) => x.symbol === t.symbol);
                  return (
                    <li key={t.symbol} className="flex items-start gap-2 text-sm">
                      <span
                        className={cn(
                          "inline-block w-1.5 h-1.5 rounded-full mt-1.5 shrink-0",
                          t.inSnapshot ? "bg-emerald-500" : "bg-amber-500",
                        )}
                      />
                      <div>
                        <span className="font-mono font-medium">{t.symbol}</span>
                        {t.inSnapshot ? (
                          <span className="text-[10px] text-emerald-700 ml-2 font-mono">in snapshot</span>
                        ) : (
                          <span className="text-[10px] text-amber-700 ml-2 font-mono">not in snapshot</span>
                        )}
                        {r?.rationale && (
                          <div className="text-xs text-muted-foreground mt-0.5">{r.rationale}</div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
                Expected partners ({recipe.expectedPartners.length})
              </div>
              <ul className="flex flex-wrap gap-1.5">
                {result.snapshotKnowsSymbol.partners.map((p) => (
                  <li
                    key={p.symbol}
                    className={cn(
                      "text-[11px] font-mono px-2 py-0.5 rounded border",
                      p.inSnapshot
                        ? "border-emerald-300 text-emerald-800 bg-emerald-50"
                        : "border-amber-300 text-amber-800 bg-amber-50",
                    )}
                    title={p.inSnapshot ? "in snapshot" : "not in snapshot — would be 'pending' when adopted"}
                  >
                    {p.symbol}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {recipe.citations && recipe.citations.length > 0 && (
            <div className="mb-5">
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
                      className="text-accent hover:text-foreground underline underline-offset-2"
                    >
                      {c.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <details>
            <summary className="cursor-pointer text-[10px] font-mono uppercase tracking-widest text-muted-foreground hover:text-foreground transition-colors">
              Show raw JSON ▾
            </summary>
            <pre className="mt-2 bg-foreground/[0.04] border border-border rounded-md p-3 text-[11px] font-mono leading-snug overflow-x-auto">
              {JSON.stringify(recipe, null, 2)}
            </pre>
            <p className="mt-3 text-[10px] text-muted-foreground font-mono">
              To adopt this recipe, append it to{" "}
              <code className="text-foreground">src/data/recipes.json</code> and re-run{" "}
              <code className="text-foreground">make aggregate-{recipe.domain}</code>{" "}
              to re-snapshot.
            </p>
          </details>
        </article>
      )}
    </section>
  );
}
