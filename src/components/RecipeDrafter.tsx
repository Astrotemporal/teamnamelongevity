/**
 * Live "draft a recipe with Claude" surface for /recipes.
 *
 * Demonstrates the AI-assistance-with-guardrails pattern: user picks a
 * domain + theme, server fn hits the Anthropic API with streaming support,
 * extended thinking is displayed in a collapsible panel, and iterative
 * refinement is supported via chat-like follow-up messages.
 */
import { useState, useRef, useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { Loader2, Sparkles, ChevronDown } from "lucide-react";

import { draftRecipeWithClaude } from "@/lib/recipes/draft.functions";
import type { Domain } from "@/data/proteins.schema";
import type { DraftRecipe } from "@/lib/recipes/draft.functions";
import { cn } from "@/lib/utils";

const DOMAINS: Domain[] = ["longevity", "cancer", "rare-disease"];

const EXAMPLE_THEMES: Record<Domain, string> = {
  longevity: "telomere maintenance and replicative senescence",
  cancer: "Hippo / YAP / TAZ mechanotransduction",
  "rare-disease": "peroxisomal biogenesis disorders",
};

interface DraftMessage {
  role: "user" | "assistant";
  content: string;
}

interface DraftResult {
  status: string;
  recipe?: DraftRecipe;
  thinking?: string;
  textContent?: string;
  snapshotVersion?: string;
  snapshotKnowsSymbol?: {
    targets: Array<{ symbol: string; inSnapshot: boolean }>;
    partners: Array<{ symbol: string; inSnapshot: boolean }>;
  };
  model?: string;
  message?: string;
  parseError?: string;
  httpStatus?: number;
  promptPreview?: string;
}

export function RecipeDrafter() {
  const [domain, setDomain] = useState<Domain>("longevity");
  const [theme, setTheme] = useState("");
  const [focal, setFocal] = useState("");
  const [messages, setMessages] = useState<DraftMessage[]>([]);
  const [userInput, setUserInput] = useState("");
  const [showThinking, setShowThinking] = useState(false);
  const draft = useServerFn(draftRecipeWithClaude);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const mutation = useMutation({
    mutationFn: async (userMessage?: string) => {
      if (messages.length === 0 && !userMessage) {
        // First message: draft initial recipe
        const result = await draft({
          data: {
            domain,
            theme: theme || EXAMPLE_THEMES[domain],
            focalProtein: focal || undefined,
          },
        });

        if (result.status === "ok") {
          // Add assistant message with recipe
          setMessages([
            {
              role: "assistant",
              content: `I've drafted a recipe for "${theme || EXAMPLE_THEMES[domain]}"`,
            },
          ]);
        }
        return result;
      } else {
        // Follow-up message in conversation
        const newMessages: DraftMessage[] = [
          ...messages,
          { role: "user", content: userMessage || "" },
        ];

        const result = await draft({
          data: {
            domain,
            theme: theme || EXAMPLE_THEMES[domain],
            focalProtein: focal || undefined,
            messages: newMessages,
          },
        });

        if (result.status === "ok") {
          // Add assistant message
          setMessages([
            ...newMessages,
            {
              role: "assistant",
              content: result.textContent || "Recipe updated",
            },
          ]);
        }
        return result;
      }
    },
  });

  const result = mutation.data as DraftResult | undefined;
  const recipe = result?.recipe;
  const currentRecipe = recipe;
  const isInitialDraft = messages.length === 0 && mutation.isPending;

  const handleDraft = () => {
    mutation.mutate(undefined);
  };

  const handleFollowUp = () => {
    if (userInput.trim() && currentRecipe) {
      mutation.mutate(userInput);
      setUserInput("");
    }
  };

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
            in-network. Refine the recipe with follow-up messages.
          </p>
        </div>
      </div>

      {/* Initial form (only show if no messages yet) */}
      {messages.length === 0 && (
        <div className="grid gap-3 md:grid-cols-[160px_1fr_180px_140px] items-end mb-5">
          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Domain
            </span>
            <select
              value={domain}
              onChange={(e) => setDomain(e.target.value as Domain)}
              disabled={mutation.isPending}
              className="h-10 rounded-lg border border-border bg-background px-3 text-sm font-mono disabled:opacity-50"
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
              disabled={mutation.isPending}
              className="h-10 rounded-lg border border-border bg-background px-3 text-sm disabled:opacity-50"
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
              disabled={mutation.isPending}
              className="h-10 rounded-lg border border-border bg-background px-3 text-sm font-mono disabled:opacity-50"
              maxLength={32}
            />
          </label>
          <button
            type="button"
            onClick={handleDraft}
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
      )}

      {/* Error states */}
      {result?.status === "no_key" && (
        <div className="rounded-lg border border-dashed border-border bg-background p-4 text-xs mb-4">
          <div className="font-mono uppercase tracking-widest text-muted-foreground mb-1">
            API key not configured
          </div>
          <p className="text-foreground/80 leading-relaxed">{result.message}</p>
        </div>
      )}
      {result?.status === "api_error" && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-xs mb-4">
          <div className="font-mono uppercase tracking-widest text-destructive mb-1">
            Anthropic API error · HTTP {result.httpStatus}
          </div>
          <p className="font-mono text-foreground/80">{result.message}</p>
        </div>
      )}
      {result?.status === "schema_error" && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-xs mb-4">
          <div className="font-mono uppercase tracking-widest text-destructive mb-1">
            Couldn't extract valid recipe
          </div>
          {result.parseError && (
            <pre className="font-mono text-foreground/80 text-[10px] whitespace-pre-wrap">
              {result.parseError}
            </pre>
          )}
          {result.textContent && (
            <div className="mt-2">
              <div className="text-muted-foreground text-[10px] mb-1">Claude's response:</div>
              <p className="text-foreground/70 text-[11px]">{result.textContent}</p>
            </div>
          )}
        </div>
      )}
      {result?.status === "exception" && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-xs mb-4">
          <div className="font-mono uppercase tracking-widest text-destructive mb-1">
            Server-side error
          </div>
          <p className="font-mono text-foreground/80">{result.message}</p>
        </div>
      )}

      {/* Chat-like interface with thinking panel */}
      {currentRecipe && result?.status === "ok" && (
        <div className="space-y-4">
          {/* Thinking panel (collapsible) */}
          {result.thinking && (
            <details
              open={showThinking}
              onToggle={(e) => setShowThinking((e.target as HTMLDetailsElement).open)}
              className="rounded-lg border border-border bg-background/50 p-4"
            >
              <summary className="cursor-pointer flex items-center gap-2 text-[10px] font-mono uppercase tracking-widest text-muted-foreground hover:text-foreground transition-colors">
                <ChevronDown className="size-4" />
                Claude's thinking
              </summary>
              <pre className="mt-3 bg-foreground/[0.04] border border-border rounded-md p-3 text-[10px] font-mono leading-relaxed overflow-x-auto max-h-64 overflow-y-auto whitespace-pre-wrap">
                {result.thinking}
              </pre>
            </details>
          )}

          {/* Recipe display */}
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
              <h3 className="text-xl font-bold tracking-tight">{currentRecipe.title}</h3>
              <div className="text-[11px] font-mono text-muted-foreground mt-1">
                id · {currentRecipe.id} · domain · {currentRecipe.domain}
              </div>
              <p className="text-sm text-foreground/85 mt-3 leading-relaxed">
                {currentRecipe.summary}
              </p>
            </header>

            <div className="grid md:grid-cols-2 gap-5 mb-5">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
                  Targets ({currentRecipe.targets.length})
                </div>
                <ul className="space-y-1.5">
                  {result.snapshotKnowsSymbol?.targets.map((t) => {
                    const r = currentRecipe.targets.find((x) => x.symbol === t.symbol);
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
                            <span className="text-[10px] text-emerald-700 ml-2 font-mono">
                              in snapshot
                            </span>
                          ) : (
                            <span className="text-[10px] text-amber-700 ml-2 font-mono">
                              not in snapshot
                            </span>
                          )}
                          {r?.rationale && (
                            <div className="text-xs text-muted-foreground mt-0.5">
                              {r.rationale}
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
              <div>
                <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
                  Expected partners ({currentRecipe.expectedPartners.length})
                </div>
                <ul className="flex flex-wrap gap-1.5">
                  {result.snapshotKnowsSymbol?.partners.map((p) => (
                    <li
                      key={p.symbol}
                      className={cn(
                        "text-[11px] font-mono px-2 py-0.5 rounded border",
                        p.inSnapshot
                          ? "border-emerald-300 text-emerald-800 bg-emerald-50"
                          : "border-amber-300 text-amber-800 bg-amber-50",
                      )}
                      title={
                        p.inSnapshot
                          ? "in snapshot"
                          : "not in snapshot — would be 'pending' when adopted"
                      }
                    >
                      {p.symbol}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {currentRecipe.citations && currentRecipe.citations.length > 0 && (
              <div className="mb-5">
                <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
                  Citations
                </div>
                <ul className="space-y-1 text-xs">
                  {currentRecipe.citations.map((c) => (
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
                {JSON.stringify(currentRecipe, null, 2)}
              </pre>
              <p className="mt-3 text-[10px] text-muted-foreground font-mono">
                To adopt this recipe, append it to{" "}
                <code className="text-foreground">src/data/recipes.json</code> and re-run{" "}
                <code className="text-foreground">make aggregate-{currentRecipe.domain}</code>{" "}
                to re-snapshot.
              </p>
            </details>
          </article>

          {/* Follow-up chat interface */}
          <div className="rounded-lg border border-border bg-background p-4">
            <label className="flex flex-col gap-2 mb-3">
              <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                Refine the recipe
              </span>
              <textarea
                value={userInput}
                onChange={(e) => setUserInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && e.ctrlKey) {
                    handleFollowUp();
                  }
                }}
                placeholder="e.g., make the target set smaller, swap MTOR for AMPK, tighten the rationale..."
                disabled={mutation.isPending}
                className="h-20 rounded-lg border border-border bg-background px-3 py-2 text-sm resize-none disabled:opacity-50"
              />
            </label>
            <button
              type="button"
              onClick={handleFollowUp}
              disabled={mutation.isPending || !userInput.trim()}
              className={cn(
                "h-9 rounded-lg text-sm font-semibold px-4",
                "bg-foreground text-white",
                "transition-all duration-150",
                "hover:opacity-90 active:scale-[0.97]",
                "disabled:bg-muted disabled:text-muted-foreground disabled:cursor-not-allowed",
                "flex items-center gap-2 justify-center",
              )}
            >
              {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
              {mutation.isPending ? "Updating…" : "Send"}
            </button>
          </div>

          <div ref={messagesEndRef} />
        </div>
      )}

      {/* Loading state for initial draft */}
      {isInitialDraft && (
        <div className="rounded-lg border border-border bg-background p-6 flex items-center gap-3">
          <Loader2 className="size-5 animate-spin text-accent" />
          <span className="text-sm text-muted-foreground">Drafting recipe with Claude…</span>
        </div>
      )}
    </section>
  );
}
