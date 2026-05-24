import { createFileRoute, Link } from "@tanstack/react-router";
import { DomainMetricHeatmap } from "@/components/DomainMetricHeatmap";
import { NetworkComparisonPanel } from "@/components/NetworkComparisonPanel";
import { ProductionBadge } from "@/components/ProductionBadge";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/methods")({
  head: () => ({
    meta: [
      { title: "Methods — Topology, Structure, Sequence & Meta-Models · Team Name Pending" },
      {
        name: "description",
        content:
          "Roadmap of modeling approaches: graph-topology L3 (shipped), AlphaFold 3 and ESM-2 baselines, a regime-based meta-model, plus exploratory GFlowNet and recursive-model directions.",
      },
      {
        property: "og:title",
        content: "Methods — Topology, Structure, Sequence & Meta-Models",
      },
      {
        property: "og:description",
        content:
          "How we combine graph topology, structural and sequence signals — with a regime-based gating network and exploratory directions in GFlowNet and recursive models.",
      },
    ],
  }),
  component: MethodsPage,
});

type Status = "shipped" | "baseline" | "in-progress" | "exploratory";

interface MethodCard {
  family: string;
  status: Status;
  blurb: string;
  io: string;
  iface?: string;
  link?: { href: string; label: string };
  /** Original-paper references for the technique. Rendered as a small
   *  citation strip under the blurb. */
  citations?: Array<{ label: string; href: string }>;
}

/** Shared registry contract every scorer implements. */
const SCORER_IFACE = `interface EdgeScorer {
  id: Metric;
  family: ScorerFamily;
  scoreEdges(input: {
    target: string;
    targetOrf?: string;
    candidates: string[];
    snapshot: ProteinDataset;
  }): Promise<EdgeScore[]>;
  meta: { version, trainedOn, status };
}`;

/** Per-scorer specialization — the actual (in → out) shape each family
 *  consumes/emits *under* the shared EdgeScorer contract above. */
const TOPOLOGY_IFACE = `// L3 / CN / AA / RA — topology family
type Inputs  = { adjacency: CSR; u: Symbol; v: Symbol };
type Output  = { score: number };               // ℝ⁺
// L3:  Σ_{(x,y) ∈ N(u)×N(v)} 1 / √(deg(x)·deg(y))
// CN:  |N(u) ∩ N(v)|
// AA:  Σ_{w ∈ N(u)∩N(v)} 1 / log(deg(w))
// RA:  Σ_{w ∈ N(u)∩N(v)} 1 / deg(w)`;

const AF3_IFACE = `// AlphaFold 3 — structural baseline
type Inputs  = { seq_u: AminoAcidSeq; seq_v: AminoAcidSeq };
type Output  = { ipTM: number;  // [0, 1] — interface pTM
                  ipAE: number; // residue-resolved interface PAE
                  score: number /* = ipTM */ };
// Scores baked into snapshot — no live AF3 calls at runtime.`;

const ESM_IFACE = `// ESM-2 — sequence baseline
type Inputs  = { seq_u: AminoAcidSeq; seq_v: AminoAcidSeq };
type Output  = { p_contact: number; // ∈ [0, 1], aggregated from
                                     // cross-chain attention contact map
                  score: number };   // = p_contact`;

const GNRE_IFACE = `// GNRE — graph-neighborhood recursive encoder
type Inputs  = {
  target: Symbol;
  candidate: Symbol;
  neighbors: Symbol[];       // top-32 by edge weight
  attrs: MultiHot<Attribute>;
};
type Output  = { score: number /* = σ(z_u · z_v) */ };
// z = MLP( cat(self_emb, GRU(neighbor_embs)) )`;

const GFLOWNET_IFACE = `// GFlowNet — trajectory-balance over k=8 subgraphs
type Inputs  = { target: Symbol; adjacency: CSR; recipe?: Recipe };
type Output  = {
  score: number;
  evidence: {
    subgraph: Symbol[];      // sampled k≤8 induced subgraph
    flow:     number;        // sampled trajectory log-flow
  };
};
// loss = (log Z + Σ log P_F − Σ log P_B − log R)²  (Malkin 2022)`;

const ENSEMBLE_IFACE = `// Ensemble — NN gate over 8 component scores
type ComponentScores = {
  l3: number; cn: number; aa: number; ra: number;
  af3: number; esm: number; rlm: number; gflownet: number;
};
type Inputs  = { target: Symbol; candidate: Symbol;
                  components: ComponentScores };
type Output  = {
  score:    number;          // sigmoid of gated mixture, ∈ [0, 1]
  evidence?: { componentScores: ComponentScores };
};`;

const CARDS: MethodCard[] = [
  {
    family: "Graph topology — L3 / CN / AA / RA",
    status: "shipped",
    blurb:
      "Length-three path scoring plus classical link-prediction baselines (Common Neighbors, Adamic–Adar, Resource Allocation). Computed in pure Rust (`crates/ppi-topology`) on CSR adjacency, byte-identical to the TypeScript reference. The always-available baseline every other model is benchmarked against — and the dominant signal in the longevity ensemble (logistic weight L3 = 1.39).",
    io: "in:  adjacency A · out: score(u, v) ∈ ℝ⁺",
    iface: TOPOLOGY_IFACE,
    link: { href: "/benchmarks", label: "See it on /benchmarks" },
    citations: [
      { label: "Kovács et al. 2019 (L3, Nat. Comm.)", href: "https://www.nature.com/articles/s41467-019-09177-y" },
      { label: "Adamic & Adar 2003", href: "https://www.sciencedirect.com/science/article/abs/pii/S0378873303000091" },
      { label: "Zhou et al. 2009 (RA, Eur. Phys. J. B)", href: "https://link.springer.com/article/10.1140/epjb/e2009-00335-8" },
    ],
  },
  {
    family: "Structural — AlphaFold 3",
    status: "baseline",
    blurb:
      "ipTM / ipAE on the predicted complex. Strong when the interface is well-formed; brittle for disordered or transient binders. Scores baked into snapshot — no live AF3 calls.",
    io: "in:  (seq_u, seq_v) · out: ipTM, ipAE",
    iface: AF3_IFACE,
    citations: [
      { label: "Abramson et al. 2024 (AlphaFold 3, Nature)", href: "https://www.nature.com/articles/s41586-024-07487-w" },
    ],
  },
  {
    family: "Sequence — ESM-2 contact maps",
    status: "baseline",
    blurb:
      "Attention-derived contact probability between residues across the two chains, aggregated to an edge score. Fast, no MSAs required.",
    io: "in:  (seq_u, seq_v) · out: p(contact) ∈ [0, 1]",
    iface: ESM_IFACE,
    citations: [
      { label: "Lin et al. 2023 (ESM-2, Science)", href: "https://www.science.org/doi/10.1126/science.ade2574" },
    ],
  },
  {
    family: "Graph-Neighborhood Recursive Encoder (GNRE)",
    status: "shipped",
    blurb:
      "Default architecture `gnre-gru-v1` (144,640 params): symbol + attribute multi-hot embeddings folded over the top-32 neighbors via GRU, sigmoid dot-product head. BCE loss, AdamW lr=3e-4. Pluggable — drop a new module under scripts/training/architectures/ and pass `--arch <name>` to swap. Renamed from \"Recursive LM (RLM)\" to disambiguate from Zhang/Kraska/Khattab 2025 (arXiv:2512.24601), an LLM long-context decomposition method that shares only the acronym. The in-tree scorer id stays `rlm` for backwards compat with existing predictions JSONs; the display name is GNRE.",
    io: "in:  (target, candidate, neighbors, attrs) · out: p(interact)",
    iface: GNRE_IFACE,
    link: { href: "/explorer", label: "GNRE scores live in /explorer" },
    citations: [
      { label: "Socher et al. 2011 (recursive NN composition, ICML)", href: "https://nlp.stanford.edu/pubs/SocherLinNgManning_ICML2011.pdf" },
      { label: "Cho et al. 2014 (GRU, EMNLP)", href: "https://arxiv.org/abs/1406.1078" },
      { label: "Zhang/Kraska/Khattab 2025 (RLM — distinct method, same acronym)", href: "https://arxiv.org/abs/2512.24601" },
    ],
  },
  {
    family: "GFlowNet over topology",
    status: "shipped",
    blurb:
      "Default architecture `gflownet-mlp-v1` (~11,000 policy params): trajectory-balance GFlowNet over k=8 subgraphs rooted at recipe targets. Forward/backward MLP policies; reward = composite(mean_L3 · attribute_coherence · density). On the longevity held-out set: recall@10 = 25%, recall@25 = 55% (n=11 eval-only edges). Architecture swappable via `--arch`.",
    io: "in:  target + adjacency · out: { score, evidence: { subgraph, flow } }",
    iface: GFLOWNET_IFACE,
    link: { href: "/explorer", label: "GFlowNet scores live in /explorer" },
    citations: [
      { label: "Bengio et al. 2021 (GFlowNet, NeurIPS)", href: "https://arxiv.org/abs/2106.04399" },
      { label: "Malkin et al. 2022 (Trajectory Balance, NeurIPS)", href: "https://arxiv.org/abs/2201.13259" },
    ],
  },
  {
    family: "Ensemble — logistic + NN gate",
    status: "shipped",
    blurb:
      "Two-layer: (a) logistic regression over component scores fitted on train snapshot — current longevity weights L3=1.39, ESM=1.17, AF3=1.05, AA=0.17, RA=0.13, GFlowNet=0.08, CN=0.05, GNRE≈0; (b) NN gating mixture-of-experts (~1,600 params) — picks per-(target, candidate) which scorer to trust. Train AUC ≈ 1.0 indicates overfit at current scale; meaningful eval awaits STRING-scale snapshots.",
    io: "in:  {l3, cn, aa, ra, af3, esm, rlm, gflownet} · out: p(interact)",
    iface: ENSEMBLE_IFACE,
    link: { href: "/explorer", label: "Ensemble pick on /explorer" },
  },
];

const STATUS_STYLE: Record<Status, string> = {
  shipped: "bg-foreground text-background border-foreground",
  baseline: "border-border text-foreground bg-background",
  "in-progress": "border-accent text-accent bg-background",
  exploratory: "border-dashed border-muted-foreground/40 text-muted-foreground bg-background",
};

const STATUS_LABEL: Record<Status, string> = {
  shipped: "shipped",
  baseline: "baseline",
  "in-progress": "in progress",
  exploratory: "exploratory",
};

function MethodsPage() {
  return (
    <div className="max-w-[1400px] mx-auto px-6 md:px-8 lg:px-10 py-14">
      <ProductionBadge />
      <div className="text-accent font-mono text-xs font-medium mb-6 flex items-center gap-2">
        <span className="size-1 bg-accent" /> 01b / METHODS
      </div>
      <h1 className="text-5xl md:text-7xl font-extrabold tracking-tight leading-[0.95] mb-10 text-balance">
        L3 is one signal. Here's the rest.
      </h1>
      <p className="text-xl text-muted-foreground leading-relaxed max-w-3xl text-pretty mb-16">
        Each family below has a clear status. We ship what's shipped, we baseline what's known,
        and we label exploratory work as exploratory — with no committed milestone.
      </p>

      <div className="grid gap-px bg-border rounded-xl overflow-hidden border border-border md:grid-cols-2 lg:grid-cols-3">
        {CARDS.map((c) => (
          <article key={c.family} className="bg-background p-6 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-lg font-bold tracking-tight">{c.family}</h2>
              <span
                className={cn(
                  "px-2 py-0.5 rounded-full text-[10px] font-mono uppercase tracking-widest border shrink-0",
                  STATUS_STYLE[c.status],
                )}
              >
                {STATUS_LABEL[c.status]}
              </span>
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed">{c.blurb}</p>
            {c.citations && c.citations.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {c.citations.map((cite) => (
                  <a
                    key={cite.href}
                    href={cite.href}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[10px] font-mono text-muted-foreground hover:text-foreground border border-border rounded px-1.5 py-0.5 transition-colors"
                    title={cite.label}
                  >
                    <span>↗</span>
                    <span>{cite.label}</span>
                  </a>
                ))}
              </div>
            )}
            <pre className="bg-secondary border border-border rounded-md px-3 py-2 overflow-x-auto text-[11px] font-mono text-foreground">
              {c.io}
            </pre>
            {c.iface && (
              <details className="group">
                <summary className="cursor-pointer text-[10px] font-mono uppercase tracking-widest text-muted-foreground hover:text-foreground transition-colors">
                  Interface ▾
                </summary>
                <pre className="mt-2 bg-secondary/60 border border-border rounded-md px-3 py-2 overflow-x-auto text-[11px] font-mono text-foreground leading-relaxed">
                  {c.iface}
                </pre>
              </details>
            )}
            {c.link && (
              <Link
                to={c.link.href}
                className="text-xs font-mono uppercase tracking-widest text-accent hover:text-foreground transition-colors self-start"
              >
                {c.link.label} →
              </Link>
            )}
            {c.status === "exploratory" && (
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                No committed milestone
              </div>
            )}
          </article>
        ))}
      </div>

      <NetworkComparisonPanel />

      <DomainMetricHeatmap />

      <section className="py-12 mt-12 border-t border-border">
        <h2 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">
          A note on honesty
        </h2>
        <p className="text-sm text-muted-foreground leading-relaxed max-w-3xl mb-6">
          Anything not yet trained and evaluated is labeled <em className="text-foreground">in progress</em>{" "}
          or <em className="text-foreground">exploratory</em>, never "our model." The recovery
          matrix on{" "}
          <Link to="/benchmarks" className="text-accent hover:text-foreground underline underline-offset-4">
            /benchmarks
          </Link>{" "}
          uses the registered `EdgeScorer` set — pending scorers show as `—` rather than fake numbers.
        </p>
        <p className="text-sm text-muted-foreground leading-relaxed max-w-3xl">
          <span className="text-foreground font-medium">Identifier detection</span> in{" "}
          <Link to="/explorer" className="text-accent hover:text-foreground underline underline-offset-4">
            /explorer
          </Link>{" "}
          is regex-level, not biological. Auto-detection picks between gene symbol, hORFeome ORF,
          UniProt accession and Ensembl ID. When ORF-level provenance isn't on an edge, ORF scope
          falls back to symbol scope with an explicit note — it never silently widens or narrows.
        </p>
      </section>
    </div>
  );
}
