import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Search, Loader2, AlertCircle } from "lucide-react";

import { discoverCandidates } from "@/lib/discovery/discovery.functions";
import { scoreWithProductionNN } from "@/lib/discovery/production-nn.functions";
import { currentVersionFor, loadDataset } from "@/data/proteins";
import { detectIdKind, type IdKind } from "@/lib/ids/identifier";
import { cn } from "@/lib/utils";

type NNMode = "experimental" | "production";

/** Identifier-format selector. "auto" lets `detectIdKind` infer from the
 *  input; the others override the resolver's hint. Cycle order is
 *  intentional — symbol first (most common), then ORF (partner's path),
 *  then UniProt, then Ensembl variants, then back to auto. */
type IdFormat = "auto" | "symbol" | "orf" | "uniprot" | "ensembl-gene" | "ensembl-protein";

/** Display-name override for raw scorer ids in chips / tooltips. Internal
 *  `rlm` id is kept everywhere in data; UI shows GNRE. */
const SCORER_LABEL: Record<string, string> = {
  l3: "L3",
  cn: "CN",
  aa: "AA",
  ra: "RA",
  af3: "AF3",
  esm: "ESM",
  rlm: "GNRE",
  gflownet: "GFN",
  ensemble: "ENS",
};

const FORMAT_CYCLE: IdFormat[] = [
  "auto",
  "symbol",
  "orf",
  "uniprot",
  "ensembl-gene",
  "ensembl-protein",
];

const FORMAT_LABEL: Record<IdFormat, string> = {
  auto: "auto",
  symbol: "symbol",
  orf: "orf",
  uniprot: "uniprot",
  "ensembl-gene": "ensg",
  "ensembl-protein": "ensp",
};

const FORMAT_HINT: Record<IdFormat, string> = {
  auto: "Auto-detect from the input string",
  symbol: "Treat as HGNC gene symbol (e.g. SIRT1)",
  orf: "Treat as hORFeome ORF ID (e.g. hORF94006) — partner's path",
  uniprot: "Treat as UniProt accession (e.g. Q96EB6)",
  "ensembl-gene": "Treat as Ensembl gene ID (e.g. ENSG00000096717)",
  "ensembl-protein": "Treat as Ensembl protein ID (e.g. ENSP00000489091)",
};

type Domain = "longevity" | "cancer" | "rare-disease";

function pickExamples(domain: Domain, n = 5): string[] {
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

/**
 * Schema-driven protein search panel. Backed by `discoverCandidates` so it
 * inherits the same symbol validation, multi-domain support, and scorer
 * registry as `/explorer`. Symbol not in the snapshot → red error banner.
 */
export function ProteinExplorer({
  onPick,
  defaultDomain = "longevity",
}: {
  /** Called when the user picks a working symbol — lets the parent sync focal state. */
  onPick?: (symbol: string) => void;
  defaultDomain?: Domain;
}) {
  const discover = useServerFn(discoverCandidates);
  const scoreProd = useServerFn(scoreWithProductionNN);
  const [domain, setDomain] = useState<Domain>(defaultDomain);
  const [nnMode, setNnMode] = useState<NNMode>("production");
  const [idFormat, setIdFormat] = useState<IdFormat>("auto");
  const [symbol, setSymbol] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof discover>> | null>(null);
  const [prodResult, setProdResult] = useState<Awaited<ReturnType<typeof scoreProd>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  // When the user picks "auto", what kind would the resolver actually use?
  // (Shown as a small sub-label under the chip so the chosen behavior is
  // visible without the user having to dig.)
  const resolvedKind = useMemo<IdKind>(() => detectIdKind(symbol), [symbol]);
  const effectiveKind: IdFormat =
    idFormat === "auto" ? (resolvedKind as IdFormat) : idFormat;

  const examples = useMemo(() => pickExamples(domain), [domain]);

  // Per-domain degree map — lets the experimental NN results panel show
  // a `degree` column without an extra server round-trip. Mirrors what
  // the production-NN handler already returns inline.
  const degreeMap = useMemo<Map<string, number>>(() => {
    const v = currentVersionFor(domain);
    const m = new Map<string, number>();
    if (!v) return m;
    try {
      const ds = loadDataset(v);
      for (const e of ds.edges) {
        m.set(e.a, (m.get(e.a) ?? 0) + 1);
        m.set(e.b, (m.get(e.b) ?? 0) + 1);
      }
    } catch {
      // dataset unavailable on this tick — fall through to empty map
    }
    return m;
  }, [domain]);

  // Reset input + result when domain switches; surface a default to avoid an empty state.
  useEffect(() => {
    setResult(null);
    setProdResult(null);
    setError(null);
    setSymbol(examples[0] ?? "");
  }, [domain, examples]);

  async function run(s: string) {
    const sym = s.trim();
    if (!sym) return;
    setLoading(true);
    setError(null);
    try {
      const kindHint =
        idFormat === "auto" ? undefined : (idFormat satisfies string);
      if (nnMode === "production") {
        const r = await scoreProd({ data: { id: sym, domain, topK: 10 } });
        setProdResult(r);
        setResult(null);
        if (r.ok) onPick?.(r.target.symbol);
      } else {
        const r = await discover({
          data: { id: sym, domain, metric: "ensemble", topK: 10, kind: kindHint },
        });
        setResult(r);
        setProdResult(null);
        if (r.ok) onPick?.(r.target);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Query failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="rounded-xl border border-border bg-secondary/30 p-6 md:p-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 mb-4">
        <div>
          <div className="text-[10px] font-mono uppercase tracking-widest text-accent mb-1">
            Protein explorer · schema-driven · {domain}@2024-06
          </div>
          <h2 className="text-2xl font-bold tracking-tight">Score any protein</h2>
        </div>
        <p className="text-xs text-muted-foreground max-w-md leading-relaxed">
          Free-text symbol / ORF / UniProt / Ensembl ID. Validated against the current
          {" "}<span className="font-mono">{domain}</span> snapshot; unrecognized inputs
          surface a clear error instead of returning fabricated results.
        </p>
      </div>

      {/* Domain switcher */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
          Domain
        </span>
        {(["longevity", "cancer", "rare-disease"] as const).map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setDomain(d)}
            className={cn(
              "px-2.5 py-1 rounded-full text-[11px] font-mono border transition-colors",
              domain === d
                ? "bg-accent text-accent-foreground border-accent"
                : "border-border text-muted-foreground hover:text-foreground hover:border-foreground",
            )}
          >
            {d}
          </button>
        ))}
      </div>

      {/* NN selector — production (partner's gated fusion) vs experimental
          (our 9-scorer NN-gated ensemble). Production shows interaction
          probability + L3 + candidate degree; experimental shows the
          registered scorer's score. */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
          Network
        </span>
        {([
          { id: "production" as NNMode, label: "Production NN", sub: "ESM + L3 · sparsity gate" },
          { id: "experimental" as NNMode, label: "Experimental NN", sub: "9-scorer ensemble · ours" },
        ]).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => {
              setNnMode(opt.id);
              setResult(null);
              setProdResult(null);
            }}
            className={cn(
              "px-3 py-1 rounded-md text-[11px] font-mono border transition-colors text-left",
              nnMode === opt.id
                ? "bg-foreground text-white border-foreground"
                : "border-border text-muted-foreground hover:text-foreground hover:border-foreground",
            )}
            title={opt.sub}
          >
            <div className="font-semibold">{opt.label}</div>
            <div className="text-[9px] opacity-70 normal-case font-sans">{opt.sub}</div>
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(symbol);
        }}
        className="flex items-stretch gap-2 mb-4"
      >
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <input
            value={symbol}
            onChange={(e) => setSymbol(e.target.value)}
            placeholder={examples[0] ? `e.g. ${examples[0]} or hORF12345 / Q96EB6 / ENSG…` : "Enter gene symbol / ORF / UniProt"}
            className="w-full h-11 pl-10 pr-24 rounded-lg border border-border bg-background font-mono text-sm focus:outline-none focus:border-foreground transition-colors"
            maxLength={64}
          />
          {/* Format chip — click cycles through formats; hover shows all
              available formats and what's currently active. "auto" defers to
              the regex detector and shows the inferred kind underneath. */}
          <button
            type="button"
            onClick={() => {
              const i = FORMAT_CYCLE.indexOf(idFormat);
              setIdFormat(FORMAT_CYCLE[(i + 1) % FORMAT_CYCLE.length]);
            }}
            title={`${FORMAT_HINT[idFormat]}\n\nClick to cycle:\n${FORMAT_CYCLE.map(
              (f) => `${f === idFormat ? "→ " : "  "}${FORMAT_LABEL[f]}`,
            ).join("\n")}`}
            className={cn(
              "absolute right-2 top-1/2 -translate-y-1/2",
              "text-[10px] font-mono uppercase tracking-widest border rounded px-1.5 py-0.5",
              "transition-colors cursor-pointer",
              idFormat === "auto"
                ? "border-border text-muted-foreground hover:border-foreground hover:text-foreground"
                : "border-foreground text-foreground bg-foreground/[0.05] hover:bg-foreground/10",
            )}
            aria-label={`Identifier format: ${idFormat}. Click to cycle.`}
          >
            {idFormat === "auto" ? (
              <span>
                auto{" "}
                <span className="opacity-50">· {FORMAT_LABEL[effectiveKind] ?? "?"}</span>
              </span>
            ) : (
              <span>{FORMAT_LABEL[idFormat]}</span>
            )}
          </button>
        </div>
        <button
          type="submit"
          disabled={loading || !symbol.trim()}
          className={cn(
            "h-11 px-5 rounded-lg text-sm font-semibold",
            "transition-all duration-150 ease-out",
            "bg-foreground text-white",
            "hover:opacity-90 active:scale-[0.97] active:opacity-80",
            "focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2",
            "disabled:bg-muted disabled:text-muted-foreground disabled:cursor-not-allowed",
            "flex items-center gap-2 min-w-[6.5rem] justify-center",
            loading && "ring-2 ring-accent ring-offset-2",
          )}
        >
          {loading ? <Loader2 className="size-4 animate-spin" /> : null}
          {loading ? "Scoring…" : "Score"}
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-2 mb-2">
        <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
          Examples
        </span>
        {examples.map((ex) => (
          <button
            key={ex}
            type="button"
            onClick={() => {
              setSymbol(ex);
              void run(ex);
            }}
            className="px-2.5 py-1 rounded-full text-[11px] font-mono border border-border text-muted-foreground hover:text-foreground hover:border-foreground transition-colors"
          >
            {ex}
          </button>
        ))}
      </div>

      {error && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive font-mono">
          <AlertCircle className="size-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {result && !result.ok && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive font-mono">
          <AlertCircle className="size-4 shrink-0 mt-0.5" />
          <span>{result.error}</span>
        </div>
      )}

      {prodResult && !prodResult.ok && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive font-mono">
          <AlertCircle className="size-4 shrink-0 mt-0.5" />
          <span>{prodResult.error}</span>
        </div>
      )}

      {prodResult?.ok && (
        <div className="mt-6 grid gap-6 lg:grid-cols-5">
          <div className="lg:col-span-2 space-y-4">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
                Resolved · {prodResult.target.symbol}
              </div>
              <div className="rounded-lg border border-foreground bg-foreground/[0.04] p-3 space-y-1 text-xs font-mono">
                <div>
                  network: <span className="text-foreground font-semibold">Production NN</span>
                </div>
                <div>
                  symbol: <span className="text-foreground">{prodResult.target.symbol}</span>
                </div>
                <div>
                  ORF:{" "}
                  <span className="text-foreground">
                    {prodResult.target.orf ?? "—"}
                    {prodResult.target.orfIds && prodResult.target.orfIds.length > 1 && (
                      <span className="text-muted-foreground">
                        {" "}(+{prodResult.target.orfIds.length - 1})
                      </span>
                    )}
                  </span>
                </div>
                <div>
                  uniprot: <span className="text-foreground">{prodResult.target.uniprot ?? "—"}</span>
                </div>
                <div>
                  ensg: <span className="text-foreground">{prodResult.target.ensg ?? "—"}</span>
                </div>
                <div>
                  input kind: <span className="text-foreground">{prodResult.target.resolvedFromKind}</span>
                </div>
                <div>
                  target degree: <span className="text-foreground">{prodResult.target.degree}</span>
                </div>
                <div>
                  version: <span className="text-foreground">{prodResult.version}</span>
                </div>
              </div>
              <p className="mt-2 text-[10px] text-muted-foreground font-mono leading-relaxed">
                {prodResult.gateNote}
              </p>
            </div>
          </div>

          <div className="lg:col-span-3">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
              Top candidate partners — ranked by production-NN probability
            </div>
            <div className="rounded-lg border border-border bg-background overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-secondary/50 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                  <tr>
                    <th className="text-left px-3 py-2">#</th>
                    <th className="text-left px-3 py-2">Candidate</th>
                    <th
                      className="text-right px-3 py-2"
                      title="Combined probability of interaction from the production fusion network (sigmoid of gated [L3, ESM-2])"
                    >
                      P(interact)
                    </th>
                    <th className="text-right px-3 py-2" title="L3 length-3 path score (graph topology stream)">
                      L3
                    </th>
                    <th className="text-right px-3 py-2" title="ESM-2 contact-map score (sequence stream). '—' = no ESM coverage in snapshot.">
                      ESM-2
                    </th>
                    <th className="text-right px-3 py-2" title="Candidate's degree in the train graph">
                      deg
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {prodResult.candidates.map((c, i) => (
                    <tr key={c.candidate} className="border-t border-border">
                      <td className="px-3 py-2 text-muted-foreground tabular-nums">{i + 1}</td>
                      <td className="px-3 py-2 font-mono">{c.candidate}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold">
                        {(c.probability * 100).toFixed(1)}%
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{c.l3.toFixed(3)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {c.esm == null ? (
                          <span className="text-muted-foreground/60">—</span>
                        ) : (
                          c.esm.toFixed(3)
                        )}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{c.degree}</td>
                    </tr>
                  ))}
                  {prodResult.candidates.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground font-mono text-xs">
                        No candidate non-edges to surface for this target.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {prodResult.knownPartners.length > 0 && (
              <details className="mt-3 text-xs">
                <summary className="cursor-pointer text-[10px] font-mono uppercase tracking-widest text-muted-foreground hover:text-foreground transition-colors">
                  Show canonical (already-known) partners ▾
                </summary>
                <table className="mt-2 w-full text-xs">
                  <thead className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                    <tr>
                      <th className="text-left px-3 py-1.5">Partner</th>
                      <th className="text-right px-3 py-1.5">P</th>
                      <th className="text-right px-3 py-1.5">L3</th>
                      <th className="text-right px-3 py-1.5">ESM-2</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prodResult.knownPartners.map((c) => (
                      <tr key={c.candidate} className="border-t border-border">
                        <td className="px-3 py-1.5 font-mono">{c.candidate}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{(c.probability * 100).toFixed(1)}%</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{c.l3.toFixed(3)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">
                          {c.esm == null ? "—" : c.esm.toFixed(3)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            )}
          </div>
        </div>
      )}

      {result?.ok && (
        <div className="mt-6 grid gap-6 lg:grid-cols-5">
          <div className="lg:col-span-2 space-y-4">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
                Resolved · {result.target}
              </div>
              <div className="rounded-lg border border-border bg-background p-3 space-y-1 text-xs font-mono">
                <div>
                  uniprot:{" "}
                  <span className="text-foreground">{result.resolved.uniprot ?? "—"}</span>
                </div>
                <div>
                  ORF:{" "}
                  <span className="text-foreground">
                    {result.resolved.orfIds[0] ?? "—"}
                    {result.resolved.orfIds.length > 1 && (
                      <span className="text-muted-foreground">
                        {" "}(+{result.resolved.orfIds.length - 1})
                      </span>
                    )}
                  </span>
                </div>
                <div>
                  ensg:{" "}
                  <span className="text-foreground">{result.resolved.ensg ?? "—"}</span>
                </div>
                <div>
                  known partners excluded: <span className="text-foreground">{result.knownPartnerCount}</span>
                </div>
                <div>
                  scorer:{" "}
                  <span className="text-foreground">
                    {SCORER_LABEL[result.metric] ?? result.metric}
                  </span>
                </div>
                <div>
                  version: <span className="text-foreground">{result.version}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-3">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
              Top inferred partners (snapshot non-edges, ranked by L3)
            </div>
            <div className="rounded-lg border border-border bg-background overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-secondary/50 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                  <tr>
                    <th className="text-left px-3 py-2">#</th>
                    <th className="text-left px-3 py-2">Candidate</th>
                    <th
                      className="text-right px-3 py-2"
                      title="Ensemble interaction probability — 9-scorer linear gate over L3, CN, AA, RA, AF3, ESM, GNRE, GFlowNet + ensemble head"
                    >
                      P(interact)
                    </th>
                    <th
                      className="text-right px-3 py-2"
                      title="Candidate's degree in the train graph — higher = more connected hub"
                    >
                      Degree
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {result.candidates.map((c, i) => {
                    const deg = degreeMap.get(c.candidate) ?? 0;
                    const breakdown = c.evidence?.componentScores ?? {};
                    const breakdownEntries = Object.entries(breakdown);
                    return (
                      <tr key={c.candidate} className="border-t border-border align-top">
                        <td className="px-3 py-2 text-muted-foreground tabular-nums">{i + 1}</td>
                        <td className="px-3 py-2 font-mono">{c.candidate}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold">
                          {(c.score * 100).toFixed(1)}%
                          {breakdownEntries.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1 justify-end">
                              {breakdownEntries.map(([id, s]) => {
                                const lbl = SCORER_LABEL[id] ?? id.toUpperCase();
                                return (
                                  <span
                                    key={id}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-secondary/70 text-[10px] font-mono text-muted-foreground"
                                    title={`Per-component score from the ${lbl} scorer`}
                                  >
                                    <span className="text-foreground/70">{lbl}</span>
                                    <span className="tabular-nums">{s.toFixed(2)}</span>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                          {deg}
                        </td>
                      </tr>
                    );
                  })}
                  {result.candidates.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-3 py-6 text-center text-muted-foreground font-mono text-xs">
                        No candidate edges to surface — every other protein in the snapshot is already a recorded partner.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
