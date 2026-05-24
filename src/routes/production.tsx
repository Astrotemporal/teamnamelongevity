/**
 * /production — partner's core model + benchmark. Distinct visual layer:
 * academic-paper styling (serif body, narrower measure, numbered figures,
 * citation-style attribution) to read as the SHIPPED canonical work, in
 * contrast to /explorer and /methods which read as the surrounding
 * experimental system + next-steps.
 *
 * Source material: partner deck "Gated Multimodal Protein-Protein
 * Interaction Predictor" + the PNG benchmarks rendered from
 * scripts/training in partner/code/.
 */
import { createFileRoute, Link } from "@tanstack/react-router";

import benchmarkChart from "@/assets/partner/link_prediction_performance.png";
import l3VsEsm from "@/assets/partner/L3_vs_esm.png";
import publicationBench from "@/assets/partner/ppi_benchmark_publication.png";

export const Route = createFileRoute("/production")({
  head: () => ({
    meta: [
      { title: "Production model — Gated Multimodal PPI Predictor · Team Name Pending" },
      {
        name: "description",
        content:
          "The core production model: ESM-2 sequence embeddings + L3 graph topology fused via a sparsity-aware gating network. Outperforms Jaccard, Adamic-Adar and ESM-cosine baselines in precision@rank on the HuRI human interactome.",
      },
    ],
  }),
  component: ProductionPage,
});

function ProductionPage() {
  return (
    <article className="bg-background text-foreground">
      {/* Single-column journal-page layout. max-w-4xl + measured padding
          gives ~720px of readable text on desktop with comfortable side
          gutters; on smaller viewports the padding scales down. */}
      <div className="max-w-[1100px] mx-auto px-6 md:px-8 lg:px-10 py-8 font-serif">
        {/* Masthead */}
        <header className="mb-12 pb-6 border-b border-foreground/20">
          <div className="font-sans text-[10px] font-mono uppercase tracking-[0.25em] text-foreground/60 mb-2">
            Production model · v1 · 2024-12
          </div>
          <h1 className="text-4xl md:text-5xl font-serif font-bold tracking-tight leading-[1.05] mb-4 text-balance">
            Gated Multimodal Protein-Protein Interaction Predictor
          </h1>
          <p className="text-base text-foreground/75 leading-relaxed mb-3">
            A sparsity-aware fusion of ESM-2 sequence embeddings and L3 graph topology
            for high-precision link prediction in sparse protein-protein interaction
            networks.
          </p>
          <div className="text-sm font-sans text-foreground/70">
            <p className="mb-1">
              <strong>Leopold Bilder</strong> · University of California, Los Angeles ·
              Northwestern University
            </p>
            <p className="mb-1">
              <strong>Gregory Sinaga</strong> · University of California, Los Angeles
            </p>
            <p className="text-xs text-foreground/55 mt-3">
              Hackathon submission · HuRI v3 · 8,271 proteins · 52,548 binary
              interactions
            </p>
          </div>
        </header>

        {/* Abstract */}
        <section className="mb-12">
          <h2 className="font-sans text-[10px] font-mono uppercase tracking-[0.2em] text-foreground/60 mb-2">
            Abstract
          </h2>
          <p className="text-[15px] leading-[1.65] text-foreground/85 text-pretty">
            Biological interactome maps are notoriously sparse: experimental evidence
            captures a small fraction of true protein-protein interactions, biasing
            drug discovery toward an incomplete landscape. We propose a gated fusion
            network that combines structural sequence embeddings (ESM-2) with local
            graph topology (L3 path counting) under a dynamic sparsity-aware
            attention layer. On the HuRI human reference interactome, our gated
            architecture outperforms each individual signal in precision@rank, and
            uncovers a novel longevity-relevant prediction — WRN ↔ TMEM60 (63%
            predicted interaction probability) — absent from both HuRI and STRING.
          </p>
        </section>

        {/* Section 1 */}
        <section className="mb-12">
          <h2 className="text-2xl font-bold tracking-tight mb-3">1. The Biological Blindspot</h2>
          <p className="text-[15px] leading-[1.65] text-foreground/85 text-pretty mb-3">
            Current PPI databases suffer from data sparsity — experimental evidence
            captures only a small fraction of true interactions. The result is an
            incomplete landscape for drug discovery, missed targets, and
            high-risk therapeutic strategies. Computational predictors are the only
            way to weed non-viable candidates out of the wet-lab pipeline at scale.
          </p>
          <p className="text-[15px] leading-[1.65] text-foreground/85 text-pretty">
            Traditional physical screenings (high-throughput Y2H) are slow,
            capital-intensive, and plagued by high false-positive rates. We position
            the gated-fusion architecture as an{" "}
            <em>in silico</em> high-precision filter — reducing initial-validation
            timelines from months to days.
          </p>
        </section>

        {/* Section 2 */}
        <section className="mb-12">
          <h2 className="text-2xl font-bold tracking-tight mb-3">
            2. The Power of Local Geometry — L3 outperforms heuristics
          </h2>
          <p className="text-[15px] leading-[1.65] text-foreground/85 text-pretty mb-4">
            L3 — counts length-3 paths between target proteins, penalizing hub
            intermediates by the geometric mean of their degrees — captures local
            neighborhood geometry while bypassing standard hub biases. Compared to
            Jaccard (susceptible to degree noise) and ESM-2 cosine (zero-shot
            evolutionary similarity), L3 ranks hidden HuRI interactions with greater
            precision at every threshold.
          </p>
          <Figure
            src={publicationBench}
            alt="Link Prediction Framework Benchmark — precision@rank curves for L3, Jaccard, ESM-2 and random baseline"
            caption="Figure 1 — Precision@rank curves on HuRI (~8,000 proteins, ~52,000 PPIs). L3 (cyan) dominates Jaccard (blue) and ESM-2 (orange) at every threshold; all three outperform random ranking (gray dotted) by >100×. Random baseline 0.0099."
          />
        </section>

        {/* Section 3 */}
        <section className="mb-12">
          <h2 className="text-2xl font-bold tracking-tight mb-3">
            3. Case study — disease hub proxies (TNMD, SPAG4)
          </h2>
          <p className="text-[15px] leading-[1.65] text-foreground/85 text-pretty mb-4">
            On disease-associated hub proxies (TNMD, SPAG4), L3 topology ranks a
            known disease PPI at position 138 out of 8,271 candidates (top 1.7%),
            while the ESM-cosine baseline misses it entirely (rank 4,517 — bottom
            half). Network-structure context is load-bearing for PPI prediction in
            disease-relevant subgraphs.
          </p>
          <Figure
            src={l3VsEsm}
            alt="Screening rank for a known disease PPI — L3 vs ESM"
            caption="Figure 2 — Comparative ranking for disease-associated hub proxies. L3 surfaces the true partner near the top (#138, percentile 98.3%); ESM embedding alone misses it (#4517, percentile 45.4%)."
          />
        </section>

        {/* Section 4 */}
        <section className="mb-12">
          <h2 className="text-2xl font-bold tracking-tight mb-3">4. The Fusion Network</h2>
          <p className="text-[15px] leading-[1.65] text-foreground/85 text-pretty mb-4">
            Sparsity-aware gating fuses three streams:
          </p>
          <ol className="list-decimal pl-5 space-y-2 text-[15px] leading-[1.6] text-foreground/85 mb-4">
            <li>
              <strong>ESM-2 embeddings</strong> — structural constraints, evolutionary
              fitness, local residue chemistry.
            </li>
            <li>
              <strong>L3 topology</strong> — systemic cellular organization without the
              traditional degree-trap biases.
            </li>
            <li>
              <strong>Sparsity-aware gate</strong> — a dynamic attention layer that
              weighs the sequence and topology streams based on the local data density
              available for each pair.
            </li>
          </ol>
          <pre className="bg-foreground/[0.04] border border-foreground/15 rounded-md p-4 overflow-x-auto text-xs font-mono leading-relaxed mb-4">
{`SparsityAwareFusionNetwork:
  ESM stream:  Linear(1280→128) → BN → ReLU → Dropout(0.3)
  Topo stream: Linear(1→16) → ReLU → Linear(16→128)
  Gate:        Linear(3→16) → ReLU → Linear(16→2) → Softmax
                  inputs = [deg(a), deg(b), L3(a,b)]
                  outputs = [w_esm, w_topo]
  Classifier:  Linear(512→32) → ReLU → Dropout(0.3) → Linear(32→1)`}
          </pre>
          <p className="text-[15px] leading-[1.65] text-foreground/85 text-pretty">
            Trained on HuRI with 10% edge masking, 100:1 negatives, BCE loss,
            Adam(1e-3, weight decay 1e-5). Inference is per-(target, candidate)
            with a sub-millisecond Rust-side L3 batch computation.
          </p>
        </section>

        {/* Section 5 — main result */}
        <section className="mb-12">
          <h2 className="text-2xl font-bold tracking-tight mb-3">
            5. The Fusion Network outperforms every component in precision
          </h2>
          <p className="text-[15px] leading-[1.65] text-foreground/85 text-pretty mb-4">
            The gated network (black) matches L3 (cyan) at the top of the ranking
            and pulls ahead at intermediate thresholds where neither family
            dominates — exactly the regime where the gate's dynamic sparsity
            weighting earns its keep. Jaccard (yellow) and ESM-cosine (red) collapse
            below random baseline beyond rank ~10³.
          </p>
          <Figure
            src={benchmarkChart}
            alt="Link Prediction Signature: Gated Multimodal Attention vs Baseline Heuristics"
            caption="Figure 3 — Gated NN (black) vs every baseline. The fusion network never loses to its components and pulls ahead in the sparse middle-ranks regime where the gate matters most. Random baseline 0.0099."
          />
        </section>

        {/* Section 6 */}
        <section className="mb-12">
          <h2 className="text-2xl font-bold tracking-tight mb-3">
            6. A novel longevity-relevant prediction — WRN ↔ TMEM60
          </h2>
          <div className="bg-foreground/[0.04] border border-foreground/15 rounded-md p-5 my-4">
            <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-foreground/60 mb-2">
              De novo discovery
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[14px] leading-relaxed">
              <div>
                <div className="font-mono font-semibold mb-1">
                  WRN — Werner Syndrome Helicase
                </div>
                <p className="text-foreground/75 text-[13px]">
                  Master regulator of genomic stability, DNA double-strand break
                  repair, and telomere maintenance. Loss of function drives
                  accelerated human aging.
                </p>
              </div>
              <div>
                <div className="font-mono font-semibold mb-1">
                  TMEM60 — Transmembrane Protein 60
                </div>
                <p className="text-foreground/75 text-[13px]">
                  An uncharacterized membrane anchor. Our model predicts a{" "}
                  <strong className="text-foreground">63% interaction probability</strong>{" "}
                  — a novel structural role in tethering DNA-repair complexes or
                  nuclear-envelope stability.
                </p>
              </div>
            </div>
            <div className="mt-4 pt-4 border-t border-foreground/15 text-[12px] font-mono text-foreground/65">
              Validation gap — absent from blind high-throughput screens (HuRI) and
              literature-aggregation databases (STRING). A pure de novo discovery
              ready for wet-lab validation.
            </div>
          </div>
        </section>

        {/* Section 7 */}
        <section className="mb-12">
          <h2 className="text-2xl font-bold tracking-tight mb-3">7. Takeaway + market</h2>
          <p className="text-[15px] leading-[1.65] text-foreground/85 text-pretty mb-3">
            Our gated framework eliminates the trade-off between sequence and
            topology: leveraging the high-precision local geometry of L3 where data
            is dense, while falling back on ESM-2 biophysics to rescue predictions
            in sparse, unmapped regions.
          </p>
          <p className="text-[15px] leading-[1.65] text-foreground/85 text-pretty">
            Bottleneck — Y2H assays are slow, capital-intensive, false-positive-prone.
            Value — accurate <em>in silico</em> weeding reduces initial validation
            from months to days. Goal — high-precision pharmaceutical-pipeline filter.
          </p>
        </section>

        {/* Companion experimental network */}
        <aside className="mt-16 rounded-md border border-foreground/15 bg-foreground/[0.03] p-5 font-sans not-prose">
          <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-foreground/60 mb-2">
            Companion experimental network
          </div>
          <p className="text-[13px] leading-relaxed text-foreground/80">
            The same gating philosophy is extended in our experimental{" "}
            <strong className="text-foreground">NN-gated Ensemble</strong> —
            it fuses nine scorers (the same two families above + classical
            link-prediction baselines + AlphaFold-3 + two exploratory
            neural families) under a per-(target, candidate) mixture-of-
            experts gate. See the side-by-side at{" "}
            <Link
              to="/methods"
              className="underline underline-offset-2 hover:text-foreground"
            >
              /methods
            </Link>
            ; live recall curves and ranking comparisons at{" "}
            <Link
              to="/benchmarks"
              className="underline underline-offset-2 hover:text-foreground"
            >
              /benchmarks
            </Link>
            .
          </p>
        </aside>

        {/* Footer */}
        <footer className="mt-12 pt-6 border-t border-foreground/20 text-xs font-mono text-foreground/55 font-sans">
          <p className="mb-2">
            Affiliated with University of California, Los Angeles &amp; Northwestern
            University.
          </p>
          <p>
            For the surrounding system (multi-domain snapshots, recipe ablations,
            proof bundle, additional scorer families, novelty ledger, ppi-server),
            see <Link to="/methods" className="underline underline-offset-2">/methods</Link> ·{" "}
            <Link to="/explorer" className="underline underline-offset-2">/explorer</Link> ·{" "}
            <Link to="/recipes" className="underline underline-offset-2">/recipes</Link> ·{" "}
            <Link to="/approach" className="underline underline-offset-2">/approach</Link>.
          </p>
        </footer>
      </div>
    </article>
  );
}

function Figure({ src, alt, caption }: { src: string; alt: string; caption: string }) {
  return (
    <figure className="my-6 border border-foreground/15 rounded-md overflow-hidden bg-foreground/[0.02]">
      <img src={src} alt={alt} className="w-full h-auto block" loading="lazy" />
      <figcaption className="px-4 py-3 text-[12px] leading-relaxed text-foreground/70 font-sans border-t border-foreground/15 bg-background">
        {caption}
      </figcaption>
    </figure>
  );
}
