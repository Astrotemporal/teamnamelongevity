import { useEffect, useRef, useState } from "react";
import Graph from "graphology";
import forceAtlas2 from "graphology-layout-forceatlas2";
import { circular } from "graphology-layout";
import type { Method, EdgeData, Subnetwork } from "@/data/networks";

interface Props {
  network: Subnetwork;
  method: Method;
  /** Shared layout positions across all panels (computed once per network) */
  positions: Record<string, { x: number; y: number }>;
  hoveredNode: string | null;
  onHoverNode: (id: string | null) => void;
  /** Confidence threshold for showing edges */
  threshold: number;
  /** Optional per-edge color override (used by the meta-model regime panel) */
  edgeColorFn?: (edge: EdgeData, score: number) => string;
}

/**
 * Client-only sigma renderer. Mount/build happens ONCE per (network, method,
 * edgeColorFn) — threshold changes only toggle edge visibility, so slider
 * dragging stays smooth even with many panels.
 */
export function SigmaGraph({
  network,
  method,
  positions,
  hoveredNode,
  onHoverNode,
  threshold,
  edgeColorFn,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sigmaRef = useRef<{
    kill: () => void;
    refresh: (opts?: { skipIndexation?: boolean }) => void;
    setSetting: (k: string, v: unknown) => void;
  } | null>(null);
  const graphRef = useRef<Graph | null>(null);
  const onHoverRef = useRef(onHoverNode);
  onHoverRef.current = onHoverNode;

  // MOUNT EFFECT — build graph + sigma instance once. All edges added with
  // their `score` stored as an attribute; visibility toggled later.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const SigmaMod = await import("sigma");
      if (cancelled || !containerRef.current) return;

      const g = new Graph({ multi: false, type: "undirected" });
      for (const n of network.nodes) {
        const pos = positions[n.id] ?? { x: Math.random(), y: Math.random() };
        g.addNode(n.id, {
          label: n.label,
          x: pos.x,
          y: pos.y,
          size: n.focal ? 14 : 7,
          color: n.focal ? "#BE123C" : "#94a3b8",
          originalColor: n.focal ? "#BE123C" : "#94a3b8",
        });
      }
      for (const e of network.edges) {
        if (!g.hasNode(e.source) || !g.hasNode(e.target)) continue;
        const score = e.scores[method];
        const novel = !e.experimental;
        const color = edgeColorFn
          ? edgeColorFn(e, score)
          : novel
            ? "rgba(190, 18, 60, 0.55)"
            : "rgba(15, 23, 42, 0.18)";
        g.addEdge(e.source, e.target, {
          score,
          size: 0.6 + score * 2.2,
          color,
          originalColor: color,
          hidden: score < threshold,
        });
      }

      graphRef.current = g;
      sigmaRef.current?.kill();

      const sigma = new SigmaMod.default(g, containerRef.current, {
        renderLabels: true,
        labelColor: { color: "#0F172A" },
        labelFont: "'Inter', sans-serif",
        labelSize: 11,
        labelWeight: "500",
        defaultEdgeColor: "rgba(15,23,42,0.18)",
        minCameraRatio: 0.3,
        maxCameraRatio: 3,
        hideEdgesOnMove: false,
      });

      sigma.on("enterNode", ({ node }: { node: string }) => onHoverRef.current(node));
      sigma.on("leaveNode", () => onHoverRef.current(null));

      sigmaRef.current = sigma as unknown as typeof sigmaRef.current;
    })();
    return () => {
      cancelled = true;
      sigmaRef.current?.kill();
      sigmaRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network.id, method, edgeColorFn]);

  // THRESHOLD EFFECT — toggle edge visibility only, no rebuild.
  useEffect(() => {
    const g = graphRef.current;
    const s = sigmaRef.current;
    if (!g || !s) return;
    g.forEachEdge((id, attrs) => {
      const hidden = (attrs.score as number) < threshold;
      if (attrs.hidden !== hidden) g.setEdgeAttribute(id, "hidden", hidden);
    });
    s.refresh({ skipIndexation: true });
  }, [threshold]);

  // HOVER EFFECT — dim non-neighbors
  useEffect(() => {
    const g = graphRef.current;
    const s = sigmaRef.current;
    if (!g || !s) return;

    if (!hoveredNode || !g.hasNode(hoveredNode)) {
      g.forEachNode((n, attrs) => g.setNodeAttribute(n, "color", attrs.originalColor));
      g.forEachEdge((e, attrs) => g.setEdgeAttribute(e, "color", attrs.originalColor));
    } else {
      const neighbors = new Set(g.neighbors(hoveredNode));
      neighbors.add(hoveredNode);
      g.forEachNode((n, attrs) => {
        g.setNodeAttribute(n, "color", neighbors.has(n) ? attrs.originalColor : "#e2e8f0");
      });
      g.forEachEdge((e, attrs, source, target) => {
        const touches = source === hoveredNode || target === hoveredNode;
        g.setEdgeAttribute(e, "color", touches ? attrs.originalColor : "rgba(226,232,240,0.4)");
      });
    }
    s.refresh({ skipIndexation: true });
  }, [hoveredNode]);

  return <div ref={containerRef} className="absolute inset-0" />;
}

/** Compute a single shared layout for a network (used by all panels).
 *
 *  Important: after ForceAtlas2 we percentile-clip the coordinate cloud and
 *  rescale it into a bounded box. Without this step, an isolated or weakly-
 *  connected node can get flung far from the cluster center, blowing up the
 *  bounding box the renderer auto-fits to — visible symptom is "graph shows
 *  only 2–3 nodes in opposite corners with vast empty space in between".
 */
export function computeLayout(network: Subnetwork) {
  const g = new Graph({ multi: false, type: "undirected" });
  for (const n of network.nodes) {
    g.addNode(n.id, { size: n.focal ? 14 : 7 });
  }
  for (const e of network.edges) {
    if (g.hasNode(e.source) && g.hasNode(e.target) && !g.hasEdge(e.source, e.target)) {
      g.addEdge(e.source, e.target, { weight: 1 });
    }
  }
  circular.assign(g, { scale: 1 });
  forceAtlas2.assign(g, {
    iterations: 400,
    settings: {
      gravity: 1.8,
      scalingRatio: 2.5,
      strongGravityMode: true,
      slowDown: 8,
      barnesHutOptimize: false,
    },
  });

  // Collect raw FA2 positions, then percentile-normalize so outliers are
  // clipped to the edges of the unit box rather than dragging everyone else
  // into a tiny corner.
  const raw: Array<{ id: string; x: number; y: number }> = [];
  g.forEachNode((n, attrs) => {
    raw.push({ id: n, x: attrs.x as number, y: attrs.y as number });
  });
  const xs = raw.map((p) => p.x).sort((a, b) => a - b);
  const ys = raw.map((p) => p.y).sort((a, b) => a - b);
  const pct = (sorted: number[], q: number) =>
    sorted[Math.max(0, Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1))))];
  const xLo = pct(xs, 0.05);
  const xHi = pct(xs, 0.95);
  const yLo = pct(ys, 0.05);
  const yHi = pct(ys, 0.95);
  const xSpan = Math.max(1e-6, xHi - xLo);
  const ySpan = Math.max(1e-6, yHi - yLo);
  const span = Math.max(xSpan, ySpan);
  const xMid = (xLo + xHi) / 2;
  const yMid = (yLo + yHi) / 2;
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));

  const positions: Record<string, { x: number; y: number }> = {};
  for (const p of raw) {
    const nx = clamp(((p.x - xMid) / span) * 2);
    const ny = clamp(((p.y - yMid) / span) * 2);
    positions[p.id] = { x: nx, y: ny };
  }
  return positions;
}

/** Hook used by parents — only computes on client to avoid SSR cost */
export function useLayout(network: Subnetwork) {
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }> | null>(
    null,
  );
  useEffect(() => {
    setPositions(computeLayout(network));
  }, [network]);
  return positions;
}
