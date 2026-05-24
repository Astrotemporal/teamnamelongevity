import { forwardRef, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Subnetwork } from "@/data/networks";
import { UNIPROT_BY_SYMBOL } from "@/data/uniprot";

export interface PredictedEdge {
  source: string;
  target: string;
  model: "rlm" | "gflownet" | "ensemble";
  score: number;
}

interface Props {
  network: Subnetwork;
  height?: number;
  /** Optional ML-predicted candidate edges to overlay (e.g. from
   *  src/data/predictions.<domain>.v<version>.json). */
  predicted?: PredictedEdge[];
}

// react-force-graph-3d's default export is a React component (NOT a vanilla
// constructor). Lazy-load so Three.js doesn't ship in the initial bundle
// and doesn't try to touch `window` during SSR.
//
// Wrap the lazy import with `forwardRef` — `lazy()` alone doesn't preserve
// the underlying component's ref forwarding, which means `fgRef.current`
// stays null and our HTML label projection loop never finds a camera /
// graphData to project against. (This was the root cause of the "labels
// don't appear" bug.)
const ForceGraph3D = lazy(async () => {
  const mod = await import("react-force-graph-3d");
  const Inner = (mod as { default: unknown }).default as React.ComponentType<
    Record<string, unknown> & { ref?: React.Ref<unknown> }
  >;
  const Forwarded = forwardRef<unknown, Record<string, unknown>>((props, ref) => (
    <Inner {...props} ref={ref} />
  ));
  Forwarded.displayName = "ForceGraph3DLazyForwarded";
  return { default: Forwarded as unknown as React.ComponentType<Record<string, unknown>> };
});

type Node = { id: string; label: string; focal?: boolean; role?: string; predicted?: boolean };
type Link = {
  source: string;
  target: string;
  score: number;
  novel: boolean;
  predicted?: boolean;
  model?: "rlm" | "gflownet" | "ensemble";
};

const MODEL_COLOR: Record<"rlm" | "gflownet" | "ensemble", string> = {
  rlm: "rgba(245,158,11,0.55)",
  gflownet: "rgba(59,130,246,0.55)",
  ensemble: "rgba(34,197,94,0.55)",
};

// Physics constants for the floating-label overlay.
const ORBIT_RADIUS = 26; // base distance from node center, px
const MOUSE_REPEL_RANGE = 90; // px
const MOUSE_REPEL_STRENGTH = 48; // px at zero distance
const LABEL_SPRING = 0.18; // pull toward orbit target
const LABEL_DAMPING = 0.62; // velocity decay per frame

/** Fallback: Three.js Sprite label rendered inside the WebGL scene via
 *  `nodeThreeObject`. We use this as a *guaranteed* always-visible label
 *  (the HTML overlay still runs and refines positions when the ref API
 *  exposes the camera; the in-scene sprite is the safety net for cases
 *  where the lazy-loaded ref doesn't forward through).
 *
 *  The sprite is positioned slightly above the node and rendered with
 *  depthTest off so it stays readable behind the node geometry.
 */
function makeNodeSprite(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.Sprite();
  // Render the texture at high DPI so the in-scene sprite stays crisp
  // when the camera zooms in. fontSize is in canvas (texture) pixels;
  // the world-space size is set later via `sprite.scale`.
  const fontSize = 48;
  const padX = 14;
  const padY = 8;
  const radius = 8;
  const fontSpec = `700 ${fontSize}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.font = fontSpec;
  const textWidth = ctx.measureText(text).width;
  canvas.width = Math.ceil(textWidth + padX * 2);
  canvas.height = fontSize + padY * 2;

  ctx.font = fontSpec;
  ctx.textBaseline = "middle";

  // Rounded-rect pill background for solid contrast against any backdrop.
  const w = canvas.width;
  const h = canvas.height;
  ctx.beginPath();
  ctx.moveTo(radius, 0);
  ctx.lineTo(w - radius, 0);
  ctx.quadraticCurveTo(w, 0, w, radius);
  ctx.lineTo(w, h - radius);
  ctx.quadraticCurveTo(w, h, w - radius, h);
  ctx.lineTo(radius, h);
  ctx.quadraticCurveTo(0, h, 0, h - radius);
  ctx.lineTo(0, radius);
  ctx.quadraticCurveTo(0, 0, radius, 0);
  ctx.closePath();
  ctx.fillStyle = "rgba(15, 18, 25, 0.92)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = color;
  ctx.stroke();

  ctx.fillStyle = "#fafafa";
  ctx.fillText(text, padX, h / 2 + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  const material = new THREE.SpriteMaterial({
    map: texture,
    depthTest: false,
    transparent: true,
  });
  const sprite = new THREE.Sprite(material);
  // World-space size: aim for ~6 world units tall so labels are
  // clearly legible from default camera distance without dominating.
  const worldHeight = 6;
  const scaleY = worldHeight;
  const scaleX = (canvas.width / canvas.height) * worldHeight;
  sprite.scale.set(scaleX, scaleY, 1);
  // Lift above the node so it doesn't sit on top of the sphere.
  sprite.position.y = 5;
  // Render labels after geometry so they're never occluded.
  sprite.renderOrder = 999;
  return sprite;
}

export function ForceGraph3DWidget({ network, height = 640, predicted = [] }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [width, setWidth] = useState<number>(600);
  const [hovered, setHovered] = useState<Node | null>(null);
  const [pinned, setPinned] = useState<Node | null>(null);

  // Physics state for HTML overlay labels — mutable refs so we don't
  // re-render the entire widget on every animation frame.
  const fgRef = useRef<unknown>(null);
  const labelRefs = useRef<Map<string, HTMLDivElement | null>>(new Map());
  const labelState = useRef<
    Map<string, { x: number; y: number; vx: number; vy: number; theta: number }>
  >(new Map());
  const mousePos = useRef<{ x: number; y: number }>({ x: -10000, y: -10000 });

  // Defer rendering until client-side to avoid SSR access to `window`/three.js.
  useEffect(() => setMounted(true), []);

  // Auto-zoom to fit the graph tightly once the layout settles, so the
  // viewer opens close to the focal cluster rather than way out in space.
  useEffect(() => {
    if (!mounted) return;
    let timeoutId: number | undefined;
    const tryZoom = (attempt = 0) => {
      const fg = fgRef.current as
        | { zoomToFit?: (ms: number, px: number) => void; cameraPosition?: (p: { x: number; y: number; z: number }) => void }
        | null;
      if (fg?.zoomToFit) {
        // 800ms ease, 60px padding around the graph bounding box
        fg.zoomToFit(800, 60);
      } else if (attempt < 12) {
        // ForceGraph3D ref may not be live yet; retry briefly.
        timeoutId = window.setTimeout(() => tryZoom(attempt + 1), 120);
      }
    };
    // Let the force simulation tick once before fitting.
    timeoutId = window.setTimeout(() => tryZoom(), 450);
    return () => {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
  }, [mounted]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setWidth(Math.max(200, Math.floor(entry.contentRect.width)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [mounted]);

  // Physics loop for floating labels. Runs on every animation frame, projects
  // each node's 3D world position to screen, applies spring-toward-orbit
  // dynamics + mouse repulsion, writes the result directly to DOM via refs.
  useEffect(() => {
    if (!mounted) return;
    let raf = 0;
    const projector = new THREE.Vector3();

    const tick = () => {
      raf = requestAnimationFrame(tick);
      const fg = fgRef.current as
        | {
            camera: () => THREE.Camera;
            renderer: () => THREE.WebGLRenderer;
            graphData: () => { nodes: Array<Node & { x?: number; y?: number; z?: number }> };
          }
        | null;
      if (!fg) return;
      let camera: THREE.Camera;
      let renderer: THREE.WebGLRenderer;
      try {
        camera = fg.camera();
        renderer = fg.renderer();
      } catch {
        return;
      }
      const canvas = renderer?.domElement;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const cw = rect.width;
      const ch = rect.height;
      const cx = cw / 2;
      const cy = ch / 2;
      const data = fg.graphData();

      for (const node of data.nodes) {
        if (node.x == null || node.y == null || node.z == null) continue;
        const el = labelRefs.current.get(node.id);
        if (!el) continue;

        projector.set(node.x, node.y, node.z).project(camera);
        // Behind-camera nodes have z > 1 — hide their labels.
        if (projector.z < -1 || projector.z > 1) {
          el.style.opacity = "0";
          continue;
        }
        const sx = (projector.x * 0.5 + 0.5) * cw;
        const sy = (-projector.y * 0.5 + 0.5) * ch;

        // Orbit target: pushed radially outward from the canvas center so
        // labels at the periphery splay outward instead of landing on top of
        // the focal node, and prefer the upper hemisphere.
        const state = labelState.current.get(node.id) ?? {
          x: sx,
          y: sy - ORBIT_RADIUS,
          vx: 0,
          vy: 0,
          theta: Math.atan2(sy - cy, sx - cx) - Math.PI / 2,
        };
        const orbitX = sx + Math.cos(state.theta) * ORBIT_RADIUS;
        const orbitY = sy + Math.sin(state.theta) * ORBIT_RADIUS;

        // Mouse repulsion — if cursor is near the label's current position,
        // push the orbit angle to point away from the cursor.
        const mdx = state.x - mousePos.current.x;
        const mdy = state.y - mousePos.current.y;
        const mlen = Math.hypot(mdx, mdy);
        let targetX = orbitX;
        let targetY = orbitY;
        if (mlen < MOUSE_REPEL_RANGE && mlen > 0.1) {
          const force = (1 - mlen / MOUSE_REPEL_RANGE) * MOUSE_REPEL_STRENGTH;
          const repelDX = (mdx / mlen) * force;
          const repelDY = (mdy / mlen) * force;
          targetX = orbitX + repelDX;
          targetY = orbitY + repelDY;
          // Slowly rotate the orbit angle to point away from the cursor so
          // the next frame's orbit target is already biased away.
          const desiredTheta = Math.atan2(mdy, mdx);
          state.theta = lerpAngle(state.theta, desiredTheta, 0.08);
        }

        // Spring + damped integration.
        const ax = (targetX - state.x) * LABEL_SPRING;
        const ay = (targetY - state.y) * LABEL_SPRING;
        state.vx = (state.vx + ax) * LABEL_DAMPING;
        state.vy = (state.vy + ay) * LABEL_DAMPING;
        state.x += state.vx;
        state.y += state.vy;

        labelState.current.set(node.id, state);

        const labelW = el.offsetWidth;
        const labelH = el.offsetHeight;
        el.style.opacity = "1";
        el.style.transform = `translate3d(${state.x - labelW / 2}px, ${state.y - labelH / 2}px, 0)`;
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mounted]);

  const data = useMemo(() => {
    const existingNodeIds = new Set(network.nodes.map((n) => n.id));
    const nodes: Node[] = network.nodes.map((n) => ({
      id: n.id,
      label: n.label,
      focal: n.focal,
      role: n.role,
    }));
    for (const p of predicted) {
      for (const sym of [p.source, p.target]) {
        if (!existingNodeIds.has(sym)) {
          existingNodeIds.add(sym);
          nodes.push({ id: sym, label: sym, predicted: true });
        }
      }
    }
    const links: Link[] = network.edges.map((e) => ({
      source: e.source,
      target: e.target,
      score: e.scores.l3,
      novel: !e.experimental,
    }));
    for (const p of predicted) {
      links.push({
        source: p.source,
        target: p.target,
        score: p.score,
        novel: true,
        predicted: true,
        model: p.model,
      });
    }
    return { nodes, links };
  }, [network, predicted]);

  const display = pinned ?? hovered;
  const uniprot = display ? UNIPROT_BY_SYMBOL[display.label] ?? UNIPROT_BY_SYMBOL[display.id] : undefined;

  // Reset label refs map whenever the node set changes so stale entries
  // don't linger between subnetwork switches.
  useEffect(() => {
    labelRefs.current = new Map();
    labelState.current = new Map();
  }, [data.nodes]);

  return (
    <div
      className="relative w-full rounded-xl overflow-hidden border border-border bg-background"
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        mousePos.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      }}
      onPointerLeave={() => {
        mousePos.current = { x: -10000, y: -10000 };
      }}
    >
      <div ref={containerRef} style={{ height }} className="w-full">
        {mounted && (
          <Suspense
            fallback={
              <div className="absolute inset-0 grid place-items-center text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                Loading 3D view…
              </div>
            }
          >
            <ForceGraph3D
              ref={(instance: unknown) => {
                fgRef.current = instance;
              }}
              graphData={data}
              nodeLabel={(n: Node) => `${n.label}${n.role ? ` · ${n.role}` : ""}`}
              nodeThreeObject={(n: Node) =>
                makeNodeSprite(
                  n.label,
                  n.predicted ? "#94A3B8" : n.focal ? "#BE123C" : "#0F172A",
                )
              }
              nodeThreeObjectExtend={true}
              nodeColor={(n: Node) =>
                pinned?.id === n.id
                  ? "#F59E0B"
                  : hovered?.id === n.id
                    ? "#BE123C"
                    : n.predicted
                      ? "#94A3B8"
                      : n.focal
                        ? "#BE123C"
                        : "#64748B"
              }
              nodeVal={(n: Node) =>
                n.focal || pinned?.id === n.id ? 8 : hovered?.id === n.id ? 5 : n.predicted ? 1 : 2
              }
              linkColor={(l: Link) =>
                l.predicted
                  ? MODEL_COLOR[l.model ?? "ensemble"]
                  : l.novel
                    ? "rgba(190,18,60,0.6)"
                    : "rgba(15,23,42,0.25)"
              }
              linkWidth={(l: Link) =>
                l.predicted ? 0.6 + (l.score ?? 0.5) * 1.5 : 0.4 + (l.score ?? 0.3) * 1.4
              }
              linkOpacity={(l: Link) => (l.predicted ? 0.65 : 1)}
              linkLabel={(l: Link) =>
                l.predicted
                  ? `${l.source} ↔ ${l.target} · ${l.model} ${l.score?.toFixed?.(2) ?? ""}`
                  : `${l.source} ↔ ${l.target} · L3=${l.score?.toFixed?.(2) ?? ""}`
              }
              backgroundColor="#FDFDFD"
              width={width}
              height={height}
              showNavInfo={false}
              cooldownTicks={150}
              onNodeHover={(n: Node | null) => setHovered(n)}
              onNodeClick={(n: Node | null) =>
                setPinned((cur) => (cur && n && cur.id === n.id ? null : n))
              }
            />
          </Suspense>
        )}
      </div>

      {/* Floating physics-based label layer. CSS transforms are set by the
          requestAnimationFrame loop above — labels orbit each node, avoid
          the cursor, and spring-damp into place. Pointer-events disabled so
          they don't intercept hover on the underlying nodes. */}
      <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
        {data.nodes.map((n) => {
          const color = n.predicted
            ? "text-slate-400"
            : n.focal
              ? "text-rose-700"
              : "text-slate-800";
          return (
            <div
              key={n.id}
              ref={(el) => {
                if (el) labelRefs.current.set(n.id, el);
                else labelRefs.current.delete(n.id);
              }}
              className={`absolute left-0 top-0 px-1.5 py-0.5 text-[10px] font-mono font-semibold whitespace-nowrap rounded-sm bg-background/85 backdrop-blur-[2px] border border-border/30 transition-opacity ${color}`}
              style={{ transform: "translate3d(-1000px, -1000px, 0)", willChange: "transform" }}
            >
              {n.label}
            </div>
          );
        })}
      </div>

      <div className="absolute top-3 left-3 text-[10px] font-mono uppercase tracking-widest text-muted-foreground bg-background/80 backdrop-blur px-2 py-1 rounded">
        3D · {network.focal} neighborhood
      </div>

      {/* Bottom-left help hint + ML overlay legend */}
      <div className="absolute bottom-3 left-3 text-[10px] font-mono text-muted-foreground bg-background/80 backdrop-blur px-2 py-1 rounded leading-tight space-y-1">
        <div>hover for info · click a node to pin a structure preview · labels avoid your cursor</div>
        {predicted.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border">
            <span>predicted:</span>
            <span className="flex items-center gap-1">
              <span className="inline-block w-3 h-[2px]" style={{ background: MODEL_COLOR.rlm }} />
              <span>GNRE</span>
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block w-3 h-[2px]" style={{ background: MODEL_COLOR.gflownet }} />
              <span>GFN</span>
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block w-3 h-[2px]" style={{ background: MODEL_COLOR.ensemble }} />
              <span>Ensemble</span>
            </span>
          </div>
        )}
      </div>

      {/* Hover / pinned info card. When pinned, the embedded Mol* iframe
          container is user-resizable via the native CSS `resize` handle
          (bottom-right corner); the card is anchored top-LEFT so that
          resize handle extends INTO the visible viewport rather than off
          the right edge. Outer card uses `w-fit` + min/max so it grows
          WITH the resizable inner iframe instead of clipping it. */}
      {display && (
        <div
          className="absolute top-3 left-3 rounded-lg border border-border bg-background/95 backdrop-blur shadow-sm p-3 text-xs"
          style={{ width: "fit-content", minWidth: 320, maxWidth: "92vw" }}
        >
          <div className="flex items-baseline justify-between mb-1">
            <div className="font-mono font-medium text-sm">{display.label}</div>
            {pinned && (
              <button
                type="button"
                onClick={() => setPinned(null)}
                className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground hover:text-foreground"
                aria-label="unpin"
              >
                unpin
              </button>
            )}
          </div>
          {display.role && (
            <div className="text-muted-foreground mb-2">{display.role}</div>
          )}
          {uniprot ? (
            <>
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1 flex items-baseline justify-between">
                <span>UniProt · {uniprot}</span>
                {pinned && (
                  <span
                    className="text-[9px] normal-case tracking-normal text-muted-foreground/70"
                    title="Drag bottom-right corner to resize"
                  >
                    drag ↘ to resize
                  </span>
                )}
              </div>
              {pinned ? (
                <div
                  className="rounded border border-border overflow-hidden bg-secondary relative"
                  style={{
                    resize: "both",
                    overflow: "auto",
                    width: 300,
                    height: 320,
                    minWidth: 220,
                    minHeight: 220,
                    maxWidth: "88vw",
                    maxHeight: "70vh",
                  }}
                >
                  <iframe
                    key={uniprot}
                    src={`https://molstar.org/viewer/?afdb=${uniprot}&hide-controls=1`}
                    title={`Structure of ${display.label}`}
                    className="w-full h-full block"
                  />
                </div>
              ) : (
                <a
                  href={`https://alphafold.ebi.ac.uk/entry/${uniprot}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block mt-1 text-accent hover:text-foreground transition-colors"
                >
                  AlphaFold ↗
                </a>
              )}
            </>
          ) : (
            <div className="text-[10px] font-mono text-muted-foreground italic">
              No UniProt mapping in src/data/uniprot.ts yet — add it to enable structure preview.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Shortest-arc angle interpolation (handles ±π wrap-around). */
function lerpAngle(from: number, to: number, t: number): number {
  let diff = to - from;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  return from + diff * t;
}
