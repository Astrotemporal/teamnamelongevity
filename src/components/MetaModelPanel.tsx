import { useCallback, useMemo, useState } from "react";
import { SigmaGraph, useLayout } from "./SigmaGraph";
import type { EdgeData, Subnetwork } from "@/data/networks";
import { pickRegime, REGIME_COLORS, REGIME_LABELS, type Regime } from "@/lib/meta/regime";
import { cn } from "@/lib/utils";

interface Props {
  network: Subnetwork;
}

export function MetaModelPanel({ network }: Props) {
  const [tau, setTau] = useState(0.5);
  const [agreementMode, setAgreementMode] = useState(false);
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);
  const positions = useLayout(network);

  // Compute regime choices for every edge (memoized on network + tau).
  const choices = useMemo(() => {
    const map = new Map<string, ReturnType<typeof pickRegime>>();
    for (const e of network.edges) {
      map.set(`${e.source}__${e.target}`, pickRegime(e, tau));
    }
    return map;
  }, [network, tau]);

  // Counts per regime, for the legend strip.
  const counts = useMemo(() => {
    const c: Record<Regime, number> = {
      topology: 0,
      structure: 0,
      sequence: 0,
      abstain: 0,
    };
    choices.forEach((v) => (c[v.regime] += 1));
    return c;
  }, [choices]);

  // Edge color function passed to SigmaGraph. In "agreement" mode we recolor
  // by whether the chosen regime's prediction matched the experimental ref.
  const edgeColorFn = useCallback(
    (edge: EdgeData) => {
      const choice = choices.get(`${edge.source}__${edge.target}`);
      if (!choice) return REGIME_COLORS.abstain;
      if (agreementMode) {
        if (choice.regime === "abstain") return "rgba(148,163,184,0.25)";
        if (edge.experimental) return "rgba(21, 128, 61, 0.7)"; // agrees with HuRI
        return "rgba(190, 18, 60, 0.55)"; // disagrees / novel
      }
      return REGIME_COLORS[choice.regime];
    },
    [choices, agreementMode],
  );

  return (
    <div className="space-y-6">
      {/* Header + controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <h3 className="text-2xl font-bold tracking-tight mb-2">
            Meta-model: per-edge regime selection
          </h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Each edge is colored by the regime the gating function selected — topology, structure,
            sequence, or abstain. Hover an edge for the underlying scores.
          </p>
        </div>
        <div className="flex flex-col gap-3 lg:w-72">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            <span>Gating τ</span>
            <span className="text-foreground">{tau.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={tau}
            onChange={(e) => setTau(parseFloat(e.target.value))}
            className="w-full accent-accent"
          />
          <button
            onClick={() => setAgreementMode((v) => !v)}
            className={cn(
              "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors self-start",
              agreementMode
                ? "bg-foreground text-background border-foreground"
                : "border-border text-muted-foreground hover:border-foreground hover:text-foreground",
            )}
          >
            {agreementMode ? "Showing HuRI agreement" : "Show HuRI agreement"}
          </button>
        </div>
      </div>

      {/* Legend strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-border rounded-xl overflow-hidden border border-border">
        {(["topology", "structure", "sequence", "abstain"] as Regime[]).map((r) => (
          <div key={r} className="bg-background p-4 flex items-center gap-3">
            <span
              className="size-3 rounded-sm shrink-0"
              style={{ background: REGIME_COLORS[r] }}
            />
            <div className="min-w-0">
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground truncate">
                {REGIME_LABELS[r]}
              </div>
              <div className="font-mono text-sm tabular-nums">{counts[r]} edges</div>
            </div>
          </div>
        ))}
      </div>

      {/* Sigma view */}
      <div className="bg-background rounded-xl border border-border overflow-hidden">
        <div className="relative aspect-[16/10] w-full">
          {positions ? (
            <SigmaGraph
              network={network}
              method="l3"
              positions={positions}
              hoveredNode={hoveredNode}
              onHoverNode={setHoveredNode}
              threshold={0}
              edgeColorFn={edgeColorFn}
            />
          ) : (
            <div className="absolute inset-0 grid place-items-center text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Computing layout…
            </div>
          )}
        </div>
      </div>

      {/* Caveat */}
      <p className="text-[11px] leading-relaxed text-muted-foreground border-l-2 border-accent pl-4 max-w-3xl">
        <span className="text-foreground font-medium">Illustrative gating heuristic.</span>{" "}
        This panel shows the regime-selection UX, not a trained model. The production gating
        network will be trained on L3, AlphaFold 3 and ESM-2 outputs plus features from any
        experimental models we ship — see{" "}
        <a href="/methods" className="text-accent hover:text-foreground underline underline-offset-4">
          /methods
        </a>{" "}
        for the roadmap.
      </p>
    </div>
  );
}
