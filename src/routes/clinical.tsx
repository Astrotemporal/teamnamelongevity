import { createFileRoute } from "@tanstack/react-router";
import { ProductionBadge } from "@/components/ProductionBadge";

export const Route = createFileRoute("/clinical")({
  head: () => ({
    meta: [
      { title: "Clinical pilots — rare bladder cancer & aging · Team Name Pending" },
      {
        name: "description",
        content:
          "Two research-stage applications of L3 graph topology: rare urothelial carcinoma (FGFR3) and aging (SIRT1, FOXO3, mTOR). Pending experimental validation.",
      },
      {
        property: "og:title",
        content: "Clinical pilots — rare bladder cancer & aging",
      },
      {
        property: "og:description",
        content:
          "Two research-stage applications of L3 graph topology to disease and aging. Pending experimental validation.",
      },
    ],
  }),
  component: ClinicalPage,
});

function ClinicalPage() {
  return (
    <div className="max-w-[1400px] mx-auto px-6 md:px-8 lg:px-10 py-14">
      <ProductionBadge />
      <div className="text-accent font-mono text-xs font-medium mb-6 flex items-center gap-2">
        <span className="size-1 bg-accent" /> 03 / APPLIED PILOTS
      </div>
      <h1 className="text-5xl md:text-7xl font-extrabold tracking-tight leading-[0.95] mb-8 text-balance">
        From interactome to bedside.
      </h1>
      <p className="text-xl text-muted-foreground leading-relaxed max-w-3xl text-pretty mb-3">
        Two parallel pilots use the same five-scorer pipeline (L3-topology · GFlowNet ·
        recursive-LM · AlphaFold-3 · ESM-2) fused by the NN-gated ensemble: filter the human
        interactome to a disease-relevant subnetwork, score every non-edge candidate, hand the
        novelty-ranked list to clinical and bench partners.
      </p>
      <p className="text-base text-muted-foreground/80 leading-relaxed max-w-3xl text-pretty mb-16">
        The longevity domain is the pipeline's flagship snapshot (49 proteins, 67 edges across
        SIRT1/FOXO3/MTOR neighborhoods); rare-disease covers four classical axes (lysosomal,
        ciliopathy, channelopathy, mitochondrial). Every ranked candidate carries a sha256
        provenance trail — the proof bundle records the exact upstream blobs that produced it.
      </p>

      <Pipeline />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 mt-24">
        <Pilot
          n="Pilot 01"
          status="Aging snapshot live"
          title="Longevity — SIRT1 / FOXO3 / MTOR axes"
          summary="Three canonical longevity nodes anchor the flagship snapshot: SIRT1 (NAD+ deacetylase), FOXO3 (most-replicated human longevity locus), MTOR (rapamycin / caloric-restriction axis). The ensemble logistic weights — L3 = 1.39, ESM = 1.17, AF3 = 1.05 — confirm topology is doing real work here, not just covering for missing structure. HuRI added one biologically-real edge (BMAL1 → HIF1A, circadian × hypoxia) that the curated literature seed missed."
          points={[
            "Focal proteins: SIRT1, FOXO3, MTOR, AKT1, PRKAA1",
            "Recipes (5): mtor-autophagy · sirtuin-axis · insulin-igf · senescence-sasp · mitochondrial-quality",
            "Sources merged: seed + HuRI HI-union + HGNC alias map",
            "GFlowNet recovery@10: 25% (~11 held-out edges) — strongest single ML signal at this scale",
          ]}
        />
        <Pilot
          n="Pilot 02"
          status="Cancer snapshot live"
          title="Rare bladder adenocarcinoma — FGFR3 + TP53"
          summary="Two cancer subnetworks: FGFR3 (RTK-MAPK pilot — 75% of low-grade urothelial tumours carry FGFR3 mutations or FGFR3-TACC3 fusion; erdafitinib is the only FGFR-pathway inhibitor approved for urothelial cancer and resistance via PI3K-AKT / STAT3 emerges quickly), and TP53 (CGC tier-1, most-mutated cancer gene). Recovers both the canonical RTK → MAPK pipeline and the DDR module."
          points={[
            "Focal proteins: FGFR3, TP53, BRCA1, AKT1, MYC",
            "Recipes (5): dna-damage-response · rtk-mapk · pi3k-akt · cell-cycle-checkpoint · apoptosis-bcl2",
            "Pending: COSMIC Cancer Gene Census overlay (driver / tier-1 / tier-2 attributes)",
            "Pending: OncoKB therapeutic-evidence overlay (license-permitting)",
          ]}
        />
        <Pilot
          n="Pilot 03"
          status="Rare-disease v1 live"
          title="Mendelian disorders — 4 canonical axes"
          summary="Lysosomal storage (Gaucher / Tay-Sachs / Fabry / Hunter), ciliopathies (Bardet-Biedl, Joubert, ADPKD), channelopathies (Dravet, Brugada, cystic fibrosis, long-QT), mitochondrial disease (DOA, CMT2A, mtDNA depletion), DNA-repair syndromes (Bloom / Werner / Fanconi). 27 hand-curated symbols × 22 literature-cited edges; will regenerate from Orphanet / OMIM / ClinVar parsers when those land."
          points={[
            "Focal proteins: LAMP1/LAMP2, IFT88, PKD1/PKD2, OPA1/MFN2, BLM/FANCA",
            "Recipes (5): lysosomal-storage · ciliopathies · channelopathies · mitochondrial-disease · dna-repair-syndromes",
            "Sources: hand-curated v1 with HGNC-validated UniProt + Ensembl IDs",
            "Pending: Orphanet ORPHApackets · OMIM morbidmap · ClinVar variant_summary · REPO4EU dumps",
          ]}
        />
        <Pilot
          n="Pilot 04"
          status="Roadmap"
          title="Multi-domain ensemble study"
          summary="Once all three domain snapshots cross the size threshold (~500 proteins / ~5k edges each, blocked on STRING + BioGRID + IntAct parsers), the cross-axis recovery matrix becomes the headline number — per-recipe recall@K across L3 / CN / AA / RA / AF3 / ESM / RLM / GFlowNet / Ensemble. NN-gated ensemble is already trained but currently overfits at the v1 scale (train AUC ≈ 1.0). Real lift expected once edge count grows ~50×."
          points={[
            "Blocker: STRING v12.0 parser (cached, 81 MB) — adds ~1M scored edges, filtered to recipe universes",
            "Blocker: BioGRID + IntAct downloads + parsers — replace literature curation",
            "Blocker: UniProt sprot human (.dat.gz) — unlocks RLM's sequence-aware features",
            "Once unblocked: recipe × metric × domain matrix ships on /benchmarks",
          ]}
        />
      </div>

      <section className="border-t border-border mt-24 pt-12">
        <h2 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">
          A note on framing
        </h2>
        <p className="text-muted-foreground leading-relaxed max-w-3xl">
          Both pilots are research-stage. Nothing on this page constitutes a clinical claim or
          therapeutic recommendation. Candidate edges identified by L3 require independent
          experimental validation before any downstream interpretation, and any human-trial
          ideation depends on appropriate regulatory and ethical review.
        </p>
      </section>
    </div>
  );
}

function Pipeline() {
  const steps = [
    { n: "01", t: "Aggregate", d: "Rust pipeline merges seed + HuRI + HGNC + (soon) STRING / BioGRID / IntAct into a versioned snapshot." },
    { n: "02", t: "Score (5 families)", d: "L3 / CN / AA / RA (topology), AF3 (structure), ESM-2 (sequence), GFlowNet (subgraph TB), GNRE (graph-neighborhood recursive encoder)." },
    { n: "03", t: "Ensemble", d: "NN-gated mixture-of-experts decides per-(target, candidate) which family to trust; logistic baseline runs alongside." },
    { n: "04", t: "Novelty + handoff", d: "Europe PMC co-mention ledger flags under-explored candidates; ranked list hands to clinical and bench partners with sha256 provenance." },
  ];
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-border rounded-xl overflow-hidden border border-border">
      {steps.map((s, i) => (
        <div key={s.n} className="bg-background p-6 relative">
          <div
            className={`text-[10px] font-mono uppercase tracking-widest mb-3 ${
              i === steps.length - 1 ? "text-accent" : "text-muted-foreground"
            }`}
          >
            {s.n}
          </div>
          <div className="font-semibold mb-2">{s.t}</div>
          <p className="text-xs text-muted-foreground leading-relaxed">{s.d}</p>
        </div>
      ))}
    </div>
  );
}

function Pilot({
  n,
  status,
  title,
  summary,
  points,
}: {
  n: string;
  status: string;
  title: string;
  summary: string;
  points: string[];
}) {
  return (
    <article className="border border-border rounded-xl p-8 bg-background flex flex-col">
      <div className="flex items-center justify-between mb-6">
        <span className="text-[10px] font-mono uppercase tracking-widest text-accent">{n}</span>
        <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground border border-border rounded-full px-2 py-0.5">
          {status}
        </span>
      </div>
      <h3 className="text-3xl font-bold tracking-tight mb-4">{title}</h3>
      <p className="text-muted-foreground leading-relaxed mb-6">{summary}</p>
      <ul className="space-y-2 text-sm border-t border-border pt-5">
        {points.map((p) => (
          <li key={p} className="flex gap-3">
            <span className="text-accent mt-1.5 size-1 rounded-full bg-accent shrink-0" />
            <span className="text-foreground">{p}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}
