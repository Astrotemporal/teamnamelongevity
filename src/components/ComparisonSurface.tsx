import { useEffect, useMemo, useRef, useState } from "react";
import { METHODS, metricsFor, type Method, type Subnetwork } from "@/data/networks";
import { SigmaGraph, useLayout } from "./SigmaGraph";
import { cn } from "@/lib/utils";

interface ComparisonSurfaceProps {
  /** Focal-protein subnetwork (lifted from /benchmarks so other panels share it) */
  network: Subnetwork;
}

export function ComparisonSurface({ network }: ComparisonSurfaceProps) {
  const [focusMethod, setFocusMethod] = useState<Method | "all">("all");
  // Two threshold values: the live slider input, and the rAF-coalesced
  // value actually pushed into the renderer. This keeps the slider thumb
  // smooth even when 3 sigma panels are reacting.
  const [sliderValue, setSliderValue] = useState(0.5);
  const [threshold, setThreshold] = useState(0.5);
  const rafRef = useRef<number | null>(null);
  useEffect(() => () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); }, []);

  const onSliderChange = (v: number) => {
    setSliderValue(v);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => setThreshold(v));
  };

  const [hoveredNode, setHoveredNode] = useState<string | null>(null);

  const positions = useLayout(network);
  const metrics = useMemo(() => metricsFor(network), [network]);

  const visibleMethods =
    focusMethod === "all" ? METHODS : METHODS.filter((m) => m.id === focusMethod);

  // Per-method live edge counts at the current threshold (no graph work).
  const liveCounts = useMemo(() => {
    const c: Record<Method, number> = { l3: 0, af3: 0, esm: 0 };
    for (const e of network.edges) {
      for (const m of METHODS) if (e.scores[m.id] >= threshold) c[m.id] += 1;
    }
    return c;
  }, [network, threshold]);

  return (
    <div className="space-y-8">
      {/* Controls */}
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-3">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            View
          </div>
          <div className="flex gap-2">
            {(["all", ...METHODS.map((m) => m.id)] as const).map((m) => (
              <button
                key={m}
                onClick={() => setFocusMethod(m)}
                className={cn(
                  "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors",
                  focusMethod === m
                    ? "bg-accent text-accent-foreground border-accent"
                    : "border-border text-muted-foreground hover:border-foreground hover:text-foreground",
                )}
              >
                {m === "all" ? "Side-by-side" : METHODS.find((x) => x.id === m)?.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3 lg:w-64">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            <span>Confidence ≥</span>
            <span className="text-foreground">{sliderValue.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={sliderValue}
            onChange={(e) => onSliderChange(parseFloat(e.target.value))}
            className="w-full accent-accent"
          />
        </div>
      </div>

      {/* Context */}
      <p className="text-sm text-muted-foreground max-w-3xl leading-relaxed">
        <span className="text-foreground font-medium">{network.title}.</span>{" "}
        {network.context}
      </p>

      {/* Panels */}
      <div
        className={cn(
          "grid gap-1 bg-border rounded-xl overflow-hidden border border-border",
          visibleMethods.length === 1 && "grid-cols-1",
          visibleMethods.length === 3 && "grid-cols-1 md:grid-cols-3",
        )}
      >
        {visibleMethods.map((m) => (
          <Panel
            key={m.id}
            method={m.id}
            label={m.label}
            sublabel={m.sublabel}
            network={network}
            positions={positions}
            hoveredNode={hoveredNode}
            onHoverNode={setHoveredNode}
            threshold={threshold}
            metrics={metrics[m.id]}
            liveEdgeCount={liveCounts[m.id]}
          />
        ))}
      </div>

      {/* Metrics strip */}
      <div className="grid grid-cols-3 gap-px bg-border rounded-xl overflow-hidden border border-border">
        {METHODS.map((m) => {
          const stats = metrics[m.id];
          return (
            <div key={m.id} className="bg-background p-6">
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">
                {m.label}
              </div>
              <div className="text-xs text-muted-foreground mb-4">{m.sublabel}</div>
              <dl className="space-y-2 text-sm">
                <Row k="Precision @ τ=0.70" v={`${(stats.precision * 100).toFixed(1)}%`} />
                <Row k="Recall @ τ=0.70" v={`${(stats.recall * 100).toFixed(1)}%`} />
                <Row k="Edges predicted" v={stats.predicted.toString()} />
                <Row k="Latency (per query)" v={`${stats.latencyMs} ms`} />
              </dl>
            </div>
          );
        })}
      </div>

      <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
        Numbers shown are illustrative on a curated sample subnetwork — pending full validation against the experimental HuRI reference.
      </p>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between items-baseline">
      <dt className="text-xs text-muted-foreground">{k}</dt>
      <dd className="font-mono text-sm tabular-nums text-foreground">{v}</dd>
    </div>
  );
}

interface PanelProps {
  method: Method;
  label: string;
  sublabel: string;
  network: Subnetwork;
  positions: Record<string, { x: number; y: number }> | null;
  hoveredNode: string | null;
  onHoverNode: (id: string | null) => void;
  threshold: number;
  metrics: { precision: number; recall: number; predicted: number };
  liveEdgeCount: number;
}

function Panel({
  method,
  label,
  sublabel,
  network,
  positions,
  hoveredNode,
  onHoverNode,
  threshold,
  metrics,
  liveEdgeCount,
}: PanelProps) {
  const accent = method === "l3";
  return (
    <div className="bg-background flex flex-col">
      <div className="p-5 border-b border-border flex items-start justify-between gap-4">
        <div>
          <div
            className={cn(
              "text-[10px] font-mono uppercase tracking-widest",
              accent ? "text-accent" : "text-muted-foreground",
            )}
          >
            {sublabel}
          </div>
          <h4 className={cn("text-base font-semibold mt-1", accent && "text-accent")}>{label}</h4>
        </div>
        <div className="text-right">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            Edges shown
          </div>
          <div className="font-mono text-sm tabular-nums">{liveEdgeCount}</div>
        </div>
      </div>
      <div className="relative aspect-square md:aspect-[4/5] w-full bg-background">
        {positions ? (
          <SigmaGraph
            network={network}
            method={method}
            positions={positions}
            hoveredNode={hoveredNode}
            onHoverNode={onHoverNode}
            threshold={threshold}
          />
        ) : (
          <div className="absolute inset-0 grid place-items-center text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            Computing layout…
          </div>
        )}
      </div>
      <div className="px-5 py-3 border-t border-border flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
        <span>{network.nodes.length} nodes</span>
        <span>
          P {(metrics.precision * 100).toFixed(0)}% · R {(metrics.recall * 100).toFixed(0)}%
        </span>
      </div>
    </div>
  );
}
