import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { currentVersionFor, loadDataset } from "@/data/proteins";
import { getRecipes } from "@/data/recipes";
import { availablePredictionVersions } from "@/data/predictions";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Team Name Pending — graph topology × neural PPI prediction" },
      {
        name: "description",
        content:
          "Versioned interactome snapshots across longevity / cancer / rare-disease, scored by L3-topology, GFlowNet, GNRE (graph-neighborhood recursive encoder), AlphaFold-3 and ESM with an NN-gated ensemble. Every snapshot ships a cryptographic proof bundle so anyone can verify and reproduce the bytes.",
      },
      { property: "og:title", content: "Team Name Pending" },
      {
        property: "og:description",
        content:
          "Multi-domain PPI prediction across topology, structure, sequence and generative models — verifiable end-to-end.",
      },
    ],
  }),
  component: Index,
});

type DomainKey = "longevity" | "cancer" | "rare-disease";

function Index() {
  const domainStats = useMemo(() => {
    const out: Array<{
      domain: DomainKey;
      label: string;
      version?: string;
      proteins: number;
      edges: number;
      recipes: number;
      predictionsLive: boolean;
    }> = [];
    for (const [domain, label] of [
      ["longevity", "Longevity"],
      ["cancer", "Cancer"],
      ["rare-disease", "Rare disease"],
    ] as const) {
      const version = currentVersionFor(domain);
      if (!version) {
        out.push({ domain, label, proteins: 0, edges: 0, recipes: 0, predictionsLive: false });
        continue;
      }
      try {
        const ds = loadDataset(version);
        out.push({
          domain,
          label,
          version,
          proteins: ds.proteins.length,
          edges: ds.edges.length,
          recipes: getRecipes(domain).length,
          predictionsLive: availablePredictionVersions().includes(version),
        });
      } catch {
        out.push({ domain, label, proteins: 0, edges: 0, recipes: 0, predictionsLive: false });
      }
    }
    return out;
  }, []);

  // The manifest's `recipes` array has one entry per recipes file (currently 1);
  // the actual recipe count is the sum across the per-domain getRecipes(d) calls.
  const totalRecipes = domainStats.reduce((s, d) => s + d.recipes, 0);

  // Live mini-graph teaser: top-degree subnetwork of the longevity
  // snapshot, force-directed (Fruchterman-Reingold-style) so hubs sit
  // naturally at the center and the topology actually shows.
  const teaserGraph = useMemo(() => {
    const v = currentVersionFor("longevity");
    if (!v) return null;
    try {
      const ds = loadDataset(v);
      const degree = new Map<string, number>();
      for (const e of ds.edges) {
        degree.set(e.a, (degree.get(e.a) ?? 0) + 1);
        degree.set(e.b, (degree.get(e.b) ?? 0) + 1);
      }
      const top = [...degree.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 30)
        .map(([sym]) => sym);
      const topSet = new Set(top);
      const edges = ds.edges
        .filter((e) => topSet.has(e.a) && topSet.has(e.b))
        .map((e) => [e.a, e.b] as const);

      // Seed positions on a small ring (deterministic = stable across
      // renders), then run a Fruchterman-Reingold sim.
      const N = top.length;
      const pos = new Map<string, { x: number; y: number; vx: number; vy: number }>();
      top.forEach((sym, i) => {
        const theta = (i / N) * Math.PI * 2;
        pos.set(sym, {
          x: Math.cos(theta) * 60 + (i % 3 - 1) * 4,
          y: Math.sin(theta) * 60 + ((i + 1) % 3 - 1) * 4,
          vx: 0,
          vy: 0,
        });
      });

      const W = 360;
      const area = W * W;
      const k = Math.sqrt(area / N) * 0.85; // ideal edge length
      let temperature = W / 8;
      const ITER = 220;
      for (let step = 0; step < ITER; step++) {
        // Repulsive between every pair
        for (const a of top) {
          const pa = pos.get(a)!;
          pa.vx = 0;
          pa.vy = 0;
          for (const b of top) {
            if (a === b) continue;
            const pb = pos.get(b)!;
            let dx = pa.x - pb.x;
            let dy = pa.y - pb.y;
            let d2 = dx * dx + dy * dy;
            if (d2 < 1e-3) {
              dx = (Math.random() - 0.5) * 0.5;
              dy = (Math.random() - 0.5) * 0.5;
              d2 = dx * dx + dy * dy + 1e-3;
            }
            const d = Math.sqrt(d2);
            const rep = (k * k) / d;
            pa.vx += (dx / d) * rep;
            pa.vy += (dy / d) * rep;
          }
        }
        // Attractive along edges
        for (const [a, b] of edges) {
          const pa = pos.get(a);
          const pb = pos.get(b);
          if (!pa || !pb) continue;
          const dx = pa.x - pb.x;
          const dy = pa.y - pb.y;
          const d = Math.sqrt(dx * dx + dy * dy) + 1e-6;
          const att = (d * d) / k;
          const fx = (dx / d) * att;
          const fy = (dy / d) * att;
          pa.vx -= fx;
          pa.vy -= fy;
          pb.vx += fx;
          pb.vy += fy;
        }
        // Apply with cooling + gentle gravity toward center
        for (const sym of top) {
          const p = pos.get(sym)!;
          const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
          const lim = Math.min(speed, temperature);
          if (speed > 0) {
            p.x += (p.vx / speed) * lim;
            p.y += (p.vy / speed) * lim;
          }
          // gravity
          p.x *= 0.997;
          p.y *= 0.997;
        }
        temperature *= 0.96;
      }

      // Percentile-clip to fit the [-150, 150] viewBox cleanly, so a stray
      // outlier can't shrink the rest of the graph into a corner.
      const xs = [...pos.values()].map((p) => p.x).sort((a, b) => a - b);
      const ys = [...pos.values()].map((p) => p.y).sort((a, b) => a - b);
      const q = (sorted: number[], qq: number) =>
        sorted[Math.max(0, Math.min(sorted.length - 1, Math.floor(qq * (sorted.length - 1))))];
      const xLo = q(xs, 0.05);
      const xHi = q(xs, 0.95);
      const yLo = q(ys, 0.05);
      const yHi = q(ys, 0.95);
      const span = Math.max(1e-6, Math.max(xHi - xLo, yHi - yLo));
      const xMid = (xLo + xHi) / 2;
      const yMid = (yLo + yHi) / 2;
      const clamp = (v: number) => Math.max(-145, Math.min(145, v));

      const positions = new Map<string, { x: number; y: number; deg: number }>();
      for (const sym of top) {
        const p = pos.get(sym)!;
        const nx = clamp(((p.x - xMid) / span) * 280);
        const ny = clamp(((p.y - yMid) / span) * 280);
        positions.set(sym, { x: nx, y: ny, deg: degree.get(sym) ?? 0 });
      }
      const center = top[0];
      return { positions, edges, version: v, total: ds.proteins.length, center };
    } catch {
      return null;
    }
  }, []);

  return (
    <div className="max-w-[1400px] mx-auto px-6 md:px-8 lg:px-10 py-14">
      {/* Hero */}
      <header className="max-w-4xl animate-fade">
        <div className="text-accent font-mono text-xs font-medium mb-6 flex items-center gap-2">
          <span className="size-1 bg-accent" /> MULTI-DOMAIN · VERIFIABLE · v2024-12
        </div>
        <h1 className="text-5xl md:text-7xl lg:text-8xl font-extrabold tracking-tight text-balance leading-[0.9] mb-8">
          Find hidden protein{" "}
          <span className="text-muted-foreground/30 italic">connections</span>.
        </h1>
        <p className="text-lg md:text-2xl text-muted-foreground leading-relaxed max-w-3xl text-pretty mb-3">
          Today's biological maps miss most of the protein-protein interactions
          that actually happen in the cell. We use AI to rank the missing
          ones — turning incomplete networks into ranked, ready-to-test
          drug-discovery leads.
        </p>
        <p className="text-base md:text-lg text-muted-foreground/80 leading-relaxed max-w-3xl text-pretty mb-8">
          Two complementary signals — protein sequence (a language model) and
          network shape (graph topology) — fused under a learned gate. Every
          ranked lead carries a literature-grounded novelty score and a sha256
          audit trail back to its inputs.
        </p>

        {/* Production vs experimental wedge — primary CTA to /production, the
            canonical model + benchmark; everything else on this site reads as
            the surrounding experimental system. */}
        <div className="grid gap-3 md:grid-cols-[2fr_3fr] items-stretch">
          <Link
            to="/production"
            className="group rounded-xl border border-foreground bg-foreground text-background p-5 hover:bg-background hover:text-foreground transition-colors"
          >
            <div className="text-[10px] font-mono uppercase tracking-[0.25em] opacity-70 mb-2">
              Production model · v1
            </div>
            <div className="text-lg font-semibold mb-1">
              Gated Multimodal PPI Predictor →
            </div>
            <div className="text-xs opacity-80 leading-relaxed">
              ESM-2 + L3 sparsity-aware gating · HuRI benchmark · WRN ↔ TMEM60 case study
            </div>
          </Link>
          <div className="rounded-xl border border-border bg-secondary/30 p-5">
            <div className="text-[10px] font-mono uppercase tracking-[0.25em] text-muted-foreground mb-2">
              Experimental · next steps
            </div>
            <div className="text-sm text-foreground/85 leading-relaxed">
              Around the production model: three disease domains, 15 recipe ablations,
              9-scorer registry, proof bundle, novelty ledger. Explore via{" "}
              <Link to="/methods" className="underline underline-offset-2 hover:text-foreground">
                /methods
              </Link>{" "}
              ·{" "}
              <Link to="/explorer" className="underline underline-offset-2 hover:text-foreground">
                /explorer
              </Link>{" "}
              ·{" "}
              <Link to="/recipes" className="underline underline-offset-2 hover:text-foreground">
                /recipes
              </Link>
              .
            </div>
          </div>
        </div>
      </header>

      {/* Three pillars — updated */}
      <section className="relative py-14">
        <div className="absolute left-1/2 top-0 w-px bg-border h-full -translate-x-1/2 overflow-hidden hidden md:block">
          <div className="w-full bg-accent animate-line" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-12 relative">
          {[
            {
              n: "01",
              t: "AI ranks the missing connections",
              d: "A sequence model (ESM-2) reads each protein; a graph algorithm (L3) reads the surrounding network. A small gate learns which one to trust per-candidate. Eight more scorers — classical baselines and exploratory ML directions — slot into the same registry.",
              to: "/methods" as const,
              cta: "How the methods compare",
            },
            {
              n: "02",
              t: "Three diseases, one pipeline",
              d: "The same code runs across longevity, cancer and rare disease. Each domain ships two versioned snapshots so newer biology acts as held-out ground truth. Adding a fourth disease area is a config change.",
              to: "/explorer" as const,
              cta: "Open the explorer",
            },
            {
              n: "03",
              t: "Every claim is reproducible",
              d: "Every snapshot ships a sha256 audit trail — what went in, what came out, by which generator. One command (make verify-all) re-hashes every file; another (make reproduce-all) rebuilds end-to-end and proves byte-identity. AI-drafted recipes are grounded in cited PubMed papers, not hallucinated claims.",
              to: "/methods" as const,
              cta: "How it works",
            },
          ].map((p) => (
            <div key={p.n} className="animate-fade">
              <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">
                {p.n}
              </div>
              <h2 className="text-2xl font-bold tracking-tight mb-4">{p.t}</h2>
              <p className="text-muted-foreground leading-relaxed mb-6">{p.d}</p>
              <Link
                to={p.to}
                className="text-sm font-medium text-accent hover:text-foreground inline-flex items-center gap-1 transition-colors"
              >
                {p.cta} →
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* Live domain stats — pulled from the actual snapshots */}
      <section className="border-y border-border py-10">
        <div className="flex items-end justify-between mb-8 gap-6 flex-wrap">
          <div>
            <h2 className="text-xs font-mono font-medium uppercase text-muted-foreground mb-3">
              Current snapshots
            </h2>
            <h3 className="text-3xl md:text-4xl font-bold tracking-tight max-w-2xl">
              Three domains, {domainStats.reduce((s, d) => s + d.proteins, 0)} proteins,{" "}
              {domainStats.reduce((s, d) => s + d.edges, 0)} edges, {totalRecipes} recipes.
            </h3>
          </div>
          <Link
            to="/explorer"
            className="text-sm font-medium text-accent hover:text-foreground transition-colors"
          >
            Open explorer →
          </Link>
        </div>
        <div className="grid gap-6 md:grid-cols-3">
          {domainStats.map((d) => (
            <Link
              key={d.domain}
              to="/explorer"
              search={{ domain: d.domain }}
              className="rounded-xl border border-border bg-background p-6 hover:border-foreground transition-colors group"
            >
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
                {d.version ?? "—"}
              </div>
              <div className="text-2xl font-bold tracking-tight mb-4 group-hover:text-accent transition-colors">
                {d.label}
              </div>
              <dl className="grid grid-cols-2 gap-y-2 text-xs font-mono">
                <dt className="text-muted-foreground">proteins</dt>
                <dd className="text-right tabular-nums">{d.proteins}</dd>
                <dt className="text-muted-foreground">edges</dt>
                <dd className="text-right tabular-nums">{d.edges}</dd>
                <dt className="text-muted-foreground">recipes</dt>
                <dd className="text-right tabular-nums">{d.recipes}</dd>
                <dt className="text-muted-foreground">ML scores</dt>
                <dd
                  className={
                    d.predictionsLive
                      ? "text-right text-accent"
                      : "text-right text-muted-foreground/60"
                  }
                >
                  {d.predictionsLive ? "live" : "pending"}
                </dd>
              </dl>
            </Link>
          ))}
        </div>
      </section>

      {/* "Why topology" — 2-col with a LIVE mini-graph rendered from the
          longevity snapshot itself (not a stock image). Top-degree subnetwork
          on a circular layout, edges drawn from the actual snapshot.edges. */}
      <section className="py-12 grid grid-cols-1 lg:grid-cols-5 gap-10 items-center">
        <div className="lg:col-span-3">
          <h2 className="text-xs font-mono font-medium uppercase text-muted-foreground mb-3">
            Why topology
          </h2>
          <h3 className="text-3xl md:text-4xl font-bold tracking-tight mb-5">
            The interactome is a graph. Treat it like one.
          </h3>
          <p className="text-muted-foreground leading-relaxed mb-3">
            AlphaFold-3 reasons about a single pairwise docking. ESM-2 about a single
            pair of sequences. Topology methods reason about the surrounding
            connectivity — which proteins share which neighbors, which length-three
            paths recur, where the network's structure implies an unmeasured edge.
          </p>
          <p className="text-muted-foreground leading-relaxed">
            The headline ensemble fuses all five — but on the longevity snapshot the
            single largest logistic weight is{" "}
            <span className="font-mono text-foreground">L3 = 1.39</span>, ahead of{" "}
            <span className="font-mono text-foreground">ESM = 1.17</span> and{" "}
            <span className="font-mono text-foreground">AF3 = 1.05</span>.
          </p>
        </div>
        <div className="lg:col-span-2">
          {teaserGraph ? (
            <figure className="relative rounded-xl border border-border bg-secondary/30 p-4 overflow-hidden">
              <svg
                viewBox="-180 -180 360 360"
                className="w-full h-auto block"
                role="img"
                aria-label={`Longevity snapshot top-degree subnetwork (${teaserGraph.positions.size} of ${teaserGraph.total} proteins)`}
              >
                {teaserGraph.edges.map(([a, b], i) => {
                  const pa = teaserGraph.positions.get(a);
                  const pb = teaserGraph.positions.get(b);
                  if (!pa || !pb) return null;
                  return (
                    <line
                      key={`e${i}`}
                      x1={pa.x}
                      y1={pa.y}
                      x2={pb.x}
                      y2={pb.y}
                      stroke="currentColor"
                      strokeOpacity={0.18}
                      strokeWidth={0.9}
                      className="text-foreground"
                    />
                  );
                })}
                {[...teaserGraph.positions.entries()].map(([sym, p]) => {
                  const isCenter = sym === teaserGraph.center;
                  const r = isCenter ? 7 : 3 + Math.min(4, Math.log2(p.deg + 1));
                  return (
                    <g key={sym}>
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={r}
                        fill={isCenter ? "var(--accent, #BE123C)" : "currentColor"}
                        fillOpacity={isCenter ? 0.95 : 0.55}
                        className="text-slate-600"
                      />
                      {isCenter && (
                        <text
                          x={p.x}
                          y={p.y + 18}
                          textAnchor="middle"
                          className="fill-foreground"
                          fontSize="9"
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                          fontWeight={600}
                        >
                          {sym}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
              <figcaption className="mt-3 text-[10px] uppercase tracking-widest text-muted-foreground font-mono">
                Fig 1.1 · live · top-{teaserGraph.positions.size} degree subnetwork ·{" "}
                {teaserGraph.edges.length} edges · {teaserGraph.version}
              </figcaption>
            </figure>
          ) : null}
        </div>
      </section>

      {/* Recipes teaser */}
      <section className="border-t border-border pt-10 pb-14">
        <div className="flex items-end justify-between mb-8 gap-6 flex-wrap">
          <div>
            <h2 className="text-xs font-mono font-medium uppercase text-muted-foreground mb-3">
              Ablation recipes
            </h2>
            <h3 className="text-3xl md:text-4xl font-bold tracking-tight max-w-2xl">
              {totalRecipes} Claude-authored hallmarks across the three domains.
            </h3>
            <p className="text-muted-foreground leading-relaxed max-w-3xl mt-4">
              Each recipe binds a target set + expected partners + attribute filter +
              scoring lens to one biological axis (mTOR-autophagy, RTK-MAPK,
              lysosomal-storage, ciliopathies, …). Models are graded by per-recipe
              recall@K — the rows of the headline cross-axis matrix.
            </p>
          </div>
          <Link
            to="/recipes"
            className="text-sm font-medium text-accent hover:text-foreground transition-colors"
          >
            Browse all recipes →
          </Link>
        </div>
      </section>
    </div>
  );
}
