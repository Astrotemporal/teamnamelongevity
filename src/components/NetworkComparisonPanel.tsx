/**
 * Side-by-side comparison of the two neural networks in this submission:
 *
 *  1. Production NN — partner's Gated Multimodal Fusion (ESM-2 + L3 +
 *     sparsity-aware gate). Headline model, lives on /production.
 *
 *  2. Experimental NN — our NN-gated Ensemble that fuses the full 8-scorer
 *     registry per-(target, candidate). Lives in `scripts/training/
 *     architectures/ensemble_gating.py`; weights spliced into snapshots
 *     under `data/models/ensemble/`.
 *
 * The panel makes the design lineage explicit: both networks are gating
 * architectures, but the production model gates between TWO complementary
 * signals (sequence vs topology) while the experimental model gates across
 * NINE diverse scorers (the same two families plus six more).
 */
import { Link } from "@tanstack/react-router";

export function NetworkComparisonPanel() {
  return (
    <section className="py-14 border-t border-border">
      <div className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-2">
        Production NN ↔ Experimental NN
      </div>
      <h2 className="text-3xl font-bold tracking-tight mb-3">
        Two neural networks. One gating philosophy.
      </h2>
      <p className="text-sm text-muted-foreground leading-relaxed max-w-3xl mb-8">
        Both NNs in this submission are <em>gating architectures</em> — they
        learn which signal to trust per-(target, candidate) rather than
        averaging blindly. The production model gates between two
        complementary signals; our experimental model extends that pattern
        to nine scorers.
      </p>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* ── Production NN ── */}
        <article className="rounded-xl border-2 border-foreground bg-background p-6 flex flex-col gap-4">
          <header className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-[0.25em] text-foreground">
                Production
              </div>
              <h3 className="text-xl font-bold tracking-tight mt-1">
                Gated Multimodal Fusion
              </h3>
              <div className="text-[11px] font-mono text-muted-foreground mt-0.5">
                Bilder + Sinaga · HuRI v3
              </div>
            </div>
            <span className="text-[10px] font-mono uppercase tracking-widest border border-foreground rounded-full px-2 py-0.5 bg-foreground text-background">
              canonical
            </span>
          </header>

          <div className="text-sm leading-relaxed text-foreground/85">
            Two-stream fusion of <strong>ESM-2 sequence embeddings</strong>{" "}
            (1280d, biophysical / evolutionary signal) and{" "}
            <strong>L3 graph topology</strong> (length-3 path counting, network
            geometry). A small softmax gate sees the local sparsity signal and
            decides per-pair which stream to lean on.
          </div>

          <div className="space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Inputs (2 streams)
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Chip strong>ESM-2 (1280d)</Chip>
              <Chip strong>L3 topology</Chip>
              <Chip>deg(a)</Chip>
              <Chip>deg(b)</Chip>
            </div>
          </div>

          <pre className="bg-foreground/[0.04] border border-foreground/15 rounded-md p-3 text-[11px] font-mono leading-snug overflow-x-auto">
{`SparsityAwareFusionNetwork
  ESM stream:  Linear(1280→128) → BN → ReLU → Drop
  Topo stream: Linear(1→16) → ReLU → Linear(16→128)
  Gate:        Linear(3→16) → ReLU → Linear(16→2) → softmax
                inputs = [deg(a), deg(b), L3(a,b)]
                outputs = [w_esm, w_topo]
  Classifier:  Linear(512→32) → ReLU → Drop → Linear(32→1)`}
          </pre>

          <div className="grid grid-cols-2 gap-3 text-[11px] font-mono">
            <div>
              <div className="text-muted-foreground">trained on</div>
              <div className="text-foreground">HuRI · 8,271 proteins · 52k edges</div>
            </div>
            <div>
              <div className="text-muted-foreground">claim</div>
              <div className="text-foreground">precision\@rank &gt; L3, ESM, Jaccard</div>
            </div>
            <div>
              <div className="text-muted-foreground">case study</div>
              <div className="text-foreground">WRN ↔ TMEM60 · 63% p</div>
            </div>
            <div>
              <div className="text-muted-foreground">source</div>
              <div className="text-foreground">partner/code/model_training.py</div>
            </div>
          </div>

          <Link
            to="/production"
            className="text-sm font-medium text-foreground hover:text-accent inline-flex items-center gap-1 transition-colors mt-auto pt-2"
          >
            Read the full /production write-up →
          </Link>
        </article>

        {/* ── Experimental NN ── */}
        <article className="rounded-xl border border-dashed border-border bg-secondary/30 p-6 flex flex-col gap-4">
          <header className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-[0.25em] text-accent">
                Experimental · in training
              </div>
              <h3 className="text-xl font-bold tracking-tight mt-1">
                NN-gated Ensemble
              </h3>
              <div className="text-[11px] font-mono text-muted-foreground mt-0.5">
                3 domains · auto-detects MPS / CUDA
              </div>
            </div>
            <span className="text-[10px] font-mono uppercase tracking-widest border border-accent text-accent rounded-full px-2 py-0.5 bg-background">
              ours
            </span>
          </header>

          <div className="text-sm leading-relaxed text-foreground/85">
            Same gating philosophy, broader registry. The ensemble's gate
            sees the outputs of <strong>nine</strong> different scorers (L3 +
            three classical link-prediction baselines + AF3 ipTM + ESM-2 +
            two exploratory neural families) and learns a mixture-of-experts
            weighting per query.
          </div>

          <div className="space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Inputs (9 scorer streams)
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Chip>L3</Chip>
              <Chip>CN</Chip>
              <Chip>AA</Chip>
              <Chip>RA</Chip>
              <Chip>AF3</Chip>
              <Chip>ESM-2</Chip>
              <Chip dashed>GNRE</Chip>
              <Chip dashed>GFlowNet</Chip>
            </div>
          </div>

          <pre className="bg-foreground/[0.04] border border-foreground/15 rounded-md p-3 text-[11px] font-mono leading-snug overflow-x-auto">
{`GatingNet (mixture-of-experts, ~1.6k params)
  features:  [l3, cn, aa, ra, af3, esm, rlm, gflownet]
                                 + per-pair context (deg, recipe)
  Gate:      Linear(in→32) → ReLU → Linear(32→8) → softmax
                outputs = weight per scorer
  Logistic:  baseline fallback fitted on train snapshot
  Output:    p(interact) = Σ_i w_i · scorer_i`}
          </pre>

          <div className="grid grid-cols-2 gap-3 text-[11px] font-mono">
            <div>
              <div className="text-muted-foreground">trained on</div>
              <div className="text-foreground">3 domains (snapshot pairs)</div>
            </div>
            <div>
              <div className="text-muted-foreground">at current scale</div>
              <div className="text-foreground">train AUC ≈ 1.0 (overfits)</div>
            </div>
            <div>
              <div className="text-muted-foreground">unlocks at</div>
              <div className="text-foreground">STRING / BioGRID overlays</div>
            </div>
            <div>
              <div className="text-muted-foreground">source</div>
              <div className="text-foreground">
                scripts/training/architectures/ensemble_gating.py
              </div>
            </div>
          </div>

          <Link
            to="/benchmarks"
            className="text-sm font-medium text-accent hover:text-foreground inline-flex items-center gap-1 transition-colors mt-auto pt-2"
          >
            See it on /benchmarks (recall curves + recipe matrix) →
          </Link>
        </article>
      </div>

      <p className="mt-6 text-[11px] font-mono text-muted-foreground italic max-w-3xl">
        The same `EdgeScorer` trait backs both. Adding a 10th scorer (or
        swapping the gating MLP for a transformer) is one entry in
        `src/lib/models/registry.ts` — the experimental NN was built so the
        production NN's design can be ported into the registry and benchmarked
        alongside the others without code rewrites.
      </p>
    </section>
  );
}

function Chip({
  children,
  strong = false,
  dashed = false,
}: {
  children: React.ReactNode;
  strong?: boolean;
  dashed?: boolean;
}) {
  return (
    <span
      className={[
        "inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono",
        strong
          ? "bg-foreground text-background"
          : dashed
            ? "border border-dashed border-border text-muted-foreground"
            : "bg-background border border-border text-foreground",
      ].join(" ")}
    >
      {children}
    </span>
  );
}
