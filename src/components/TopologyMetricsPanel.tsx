import { useMemo, useState } from "react";
import { computeMetrics } from "@/lib/topology/metrics";
import { METHODS, type Method, type Subnetwork } from "@/data/networks";
import { cn } from "@/lib/utils";

interface Props {
  network: Subnetwork;
}

export function TopologyMetricsPanel({ network }: Props) {
  const [method, setMethod] = useState<Method>("l3");
  const [threshold, setThreshold] = useState(0.5);

  const metrics = useMemo(
    () => computeMetrics(network, method, threshold),
    [network, method, threshold],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <h3 className="text-2xl font-bold tracking-tight mb-2">Topology metrics</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Centrality and density recomputed from the subgraph induced by the selected method at
            the chosen confidence threshold. Useful for spotting hubs and for tracking how each
            method shapes the focal protein's neighborhood.
          </p>
        </div>
        <div className="flex flex-col gap-3 lg:w-72">
          <div className="flex gap-2">
            {METHODS.map((m) => (
              <button
                key={m.id}
                onClick={() => setMethod(m.id)}
                className={cn(
                  "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors",
                  method === m.id
                    ? "bg-foreground text-background border-foreground"
                    : "border-border text-muted-foreground hover:border-foreground hover:text-foreground",
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            <span>Threshold</span>
            <span className="text-foreground">{threshold.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={threshold}
            onChange={(e) => setThreshold(parseFloat(e.target.value))}
            className="w-full accent-accent"
          />
        </div>
      </div>

      <div className="grid gap-px bg-border rounded-xl overflow-hidden border border-border md:grid-cols-4">
        <Stat k="Nodes" v={metrics.nodes.toString()} />
        <Stat k="Edges" v={metrics.edges.toString()} />
        <Stat k="Density" v={metrics.density.toFixed(3)} />
        <Stat k="Avg degree" v={metrics.avgDegree.toFixed(2)} />
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="bg-background rounded-xl border border-border p-5">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-3">
            Focal centrality · {network.focal}
          </div>
          {metrics.focal ? (
            <dl className="space-y-2 text-sm">
              <Row k="Degree" v={metrics.focal.degree.toFixed(3)} />
              <Row k="Betweenness" v={metrics.focal.betweenness.toFixed(3)} />
              <Row k="Closeness" v={metrics.focal.closeness.toFixed(3)} />
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">No focal node defined.</p>
          )}
        </div>
        <div className="bg-background rounded-xl border border-border p-5">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-3">
            Top hubs by degree
          </div>
          {metrics.hubs.length ? (
            <ol className="space-y-2 text-sm">
              {metrics.hubs.map((h) => (
                <li key={h.id} className="flex justify-between items-baseline">
                  <span className="font-mono text-foreground">{h.id}</span>
                  <span className="font-mono text-sm tabular-nums text-muted-foreground">
                    {h.degree.toFixed(3)}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">No edges above threshold.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="bg-background p-5">
      <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">
        {k}
      </div>
      <div className="font-mono text-2xl tabular-nums">{v}</div>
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
