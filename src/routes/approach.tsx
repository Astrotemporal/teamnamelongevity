import { createFileRoute } from "@tanstack/react-router";
import { PipelineDAG } from "@/components/PipelineDAG";
import { ProductionBadge } from "@/components/ProductionBadge";

export const Route = createFileRoute("/approach")({
  head: () => ({
    meta: [
      { title: "Approach — L3 graph topology on HuRI · Team Name Pending" },
      {
        name: "description",
        content:
          "How L3 scoring on the Human Reference Interactome (HuRI) recovers length-three protein interaction paths missed by structural predictors.",
      },
      { property: "og:title", content: "Approach — L3 graph topology on HuRI" },
      {
        property: "og:description",
        content:
          "Length-three path scoring on the HuRI reference interactome, written for both researchers and non-specialists.",
      },
    ],
  }),
  component: ApproachPage,
});

function ApproachPage() {
  return (
    <div className="max-w-[1400px] mx-auto px-6 md:px-8 lg:px-10 py-14">
      <ProductionBadge />
      <div className="text-accent font-mono text-xs font-medium mb-6 flex items-center gap-2">
        <span className="size-1 bg-accent" /> 01 / METHODOLOGY
      </div>

      <div className="max-w-4xl mb-10">
        <h1 className="text-5xl md:text-6xl lg:text-7xl font-extrabold tracking-tight leading-[0.95] mb-8 text-balance">
          Five scoring families, one substrate.
        </h1>
        <p className="text-xl text-muted-foreground leading-relaxed mb-3 text-pretty">
          We treat the interactome as a graph and score candidate edges with five
          orthogonal families — graph topology (L3/CN/AA/RA), an offline GFlowNet, a
          recursive composition LM, AlphaFold-3 ipTM, and ESM-2 contact maps — fused
          by an NN-gated ensemble. Substrate: published HuRI + HGNC-mapped overlays.
        </p>
        <p className="text-sm text-muted-foreground/80 leading-relaxed text-pretty">
          L3 was the entry point; the others are the depth chart. The{" "}
          <a href="/methods" className="text-accent hover:text-foreground underline underline-offset-4">
            /methods
          </a>{" "}
          page is the per-family card view. This page explains the conceptual move
          from single estimator to ensemble of orthogonal signal types — and shows the
          actual code paths under the hood.
        </p>
      </div>

      {/* DAG immediately under the hero — most visible asset on this page. */}
      <div className="mb-16">
        <PipelineDAG />
      </div>

      {/* Prose sections — 2-up on lg+ so the page packs denser. */}
      <div className="grid gap-10 lg:grid-cols-2 lg:gap-x-16">
      <Section eyebrow="In plain language" title="What we mean by topology">
        <p>
          Imagine the set of all human proteins as dots, with lines drawn between any two that
          have been observed to interact in the lab. That collection — dots and lines — is the
          interactome. It is sparsely measured and noisy, but its <em>shape</em> carries signal.
          Proteins that participate in similar pathways tend to share intermediate partners,
          even when no direct interaction has been recorded.
        </p>
        <p>
          The L3 score formalizes that intuition. For two proteins <code>u</code> and{" "}
          <code>v</code>, it counts paths of length three between them, weighted to penalize
          high-degree intermediates. A pair connected by many such paths is a strong candidate
          for an unmeasured interaction.
        </p>
      </Section>

      <Section eyebrow="For specialists" title="The estimator">
        <p>
          Following Kovács et al. (Nature Comm. 2019), we score candidate edges as:
        </p>
        <pre className="bg-secondary border border-border rounded-lg p-5 overflow-x-auto text-sm font-mono">
{`L3(u, v) = Σ_{w, z}  A_uw · A_wz · A_zv  /  √(d_w · d_z)`}
        </pre>
        <p>
          where <code>A</code> is the adjacency of the experimental interactome and{" "}
          <code>d_w</code>, <code>d_z</code> are the degrees of the intermediate nodes.
          Down-weighting by the geometric mean of intermediate degrees compensates for hub
          proteins that would otherwise dominate the score.
        </p>
        <p>
          Why length three rather than length two? Empirically, in PPI graphs, direct
          neighbors are <em>less</em> likely to interact again — a phenomenon attributed to
          interface competition. L3 captures the next echelon, which turns out to be the more
          predictive band.
        </p>
      </Section>

      <Section eyebrow="The dataset" title="HuRI as a substrate">
        <p>
          We anchor on{" "}
          <a
            href="https://interactome-atlas.org/download"
            className="text-accent hover:text-foreground underline underline-offset-4"
          >
            HuRI
          </a>
          , the Human Reference Interactome — a high-quality binary interaction map. HuRI has
          the rare combination of broad coverage and consistent assay conditions, which makes
          it a sound substrate for topology-based inference.
        </p>
        <p>
          Like any experimental dataset, HuRI is incomplete: false negatives (real
          interactions that have not been measured) are the dominant noise source. Part of our
          ongoing work is integrating complementary datasets (IntAct, BioGRID, STRING with
          calibrated weights) to reduce that floor.
        </p>
      </Section>

      <Section eyebrow="Why we still need structure" title="Complementary, not competitive">
        <p>
          Topological scoring tells you <em>that</em> two proteins likely interact. It does
          not tell you <em>how</em>. Structural predictors (AlphaFold 3) and sequence-embedding
          models (ESM-2) remain essential for interface modeling, mutational effect
          prediction, and drug-design downstream of a hit.
        </p>
        <p>
          Our position is that the three signals are complementary. The{" "}
          <a href="/benchmarks" className="text-accent hover:text-foreground underline underline-offset-4">
            benchmark surface
          </a>{" "}
          lets you inspect that complementarity directly on a sample subnetwork.
        </p>
      </Section>

      <Section eyebrow="Beyond L3 — the other four families" title="Why ensemble of orthogonal signals">
        <p>
          L3 only sees connectivity. AF3 only sees geometry. ESM only sees sequence. Each is
          load-bearing for a different region of the (target × candidate) space. The empirical
          finding — visible in the current logistic ensemble on the longevity snapshot —
          is that <em>L3 = 1.39, ESM = 1.17, AF3 = 1.05</em>, then CN/AA/RA at smaller weights,
          GFlowNet at +0.08, GNRE ≈ 0 at this scale. The ranking matters less than the fact that
          the weights are non-trivially distributed: no single family dominates, which is the
          whole reason to ensemble.
        </p>
        <p>
          The two model-family additions on top of the topology + structure + sequence base:
        </p>
        <ul className="list-disc pl-6 space-y-2 marker:text-muted-foreground">
          <li>
            <strong className="text-foreground">GFlowNet</strong> trajectory-balance over k=8
            subgraphs rooted at recipe targets — emits per-candidate marginal flow + an
            evidence subgraph the UI can overlay. Currently hits ~25% recall@10 on the
            longevity held-out set at ~11K policy params.
          </li>
          <li>
            <strong className="text-foreground">GNRE</strong> — graph-neighborhood recursive
            encoder. Non-transformer, GRU-folded over top-32 neighbors + attribute multi-hot,
            sigmoid dot-product head. ~145K params. The point isn't competing with transformers;
            it's having a small, interpretable scorer family that disagrees with topology when
            it has to. (Renamed from "Recursive LM (RLM)" to avoid acronym collision with the
            unrelated Zhang/Kraska/Khattab 2025 long-context decomposition method.)
          </li>
        </ul>
        <p>
          Architectures are pluggable — see{" "}
          <code>scripts/training/architectures/</code> — so swapping in a transformer head or a
          GNN policy is a single config flag. The{" "}
          <a href="/methods" className="text-accent hover:text-foreground underline underline-offset-4">
            methods cards
          </a>{" "}
          show each family's current architecture + status.
        </p>
      </Section>

      <Section eyebrow="Verifiability" title="Every snapshot ships a proof bundle">
        <p>
          Every published <code>ProteinDataset</code> + <code>IdMap</code> + model-score JSON
          is paired with a <code>proof.&lt;domain&gt;.v&lt;version&gt;.json</code> bundle: the
          sha256 of every input blob (seed, HuRI, HGNC, model checkpoints), the generator's
          git SHA and rust version, and the sha256 of every emitted output. Two scripts ship
          alongside: <code>scripts/verify-snapshot.sh</code> re-hashes everything (no network),
          and <code>scripts/reproduce-snapshot.sh</code> re-runs the aggregator pinned to the
          recorded <code>generatedAt</code> and asserts byte-identity against the original.
        </p>
        <p>
          The point: the numbers on this site can be reproduced from a clean checkout.
          Anyone running <code>make ship-all</code> with the same upstream caches should land
          on the same bytes we publish.
        </p>
      </Section>
      </div>
    </div>
  );
}

function Section({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="py-12 border-t border-border">
      <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">
        {eyebrow}
      </div>
      <h2 className="text-3xl font-bold tracking-tight mb-6">{title}</h2>
      <div className="prose-paragraphs text-muted-foreground leading-relaxed space-y-5 max-w-3xl [&_code]:font-mono [&_code]:text-foreground [&_code]:text-sm [&_em]:text-foreground">
        {children}
      </div>
    </section>
  );
}
