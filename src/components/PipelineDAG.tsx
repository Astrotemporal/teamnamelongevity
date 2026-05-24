/**
 * Pipeline DAG — sources → crates → pipeline → outputs.
 *
 * Terminology is THIS project's, not borrowed: ppi-{schema,ids,sources,
 * topology,recipes,invariants,cli,server}, `data/seed/*-seed.json`,
 * `data/cache/{huri,hgnc,string}/...`, `src/data/{proteins,idmap,predictions,
 * proof}.<domain>.v<version>.json`, `data/models/{rlm,gflownet,ensemble}/...`,
 * proof bundle = sha256 audit trail emitted alongside each snapshot.
 */
type NodeKind = "source" | "crate" | "step" | "output" | "consumer";

interface DagNode {
  id: string;
  label: string;
  sub?: string;
  kind: NodeKind;
}

interface DagColumn {
  title: string;
  nodes: DagNode[];
}

const COLUMNS: DagColumn[] = [
  {
    title: "Inputs",
    nodes: [
      { id: "seed", label: "data/seed/*-seed.json", sub: "extracted from networks.ts via scripts/extract-longevity-seed.mjs", kind: "source" },
      { id: "huri", label: "data/cache/huri/HI-union/", sub: "63,242 Ensembl Y2H pairs", kind: "source" },
      { id: "hgnc", label: "data/cache/hgnc/2026-05/", sub: "44,989 entries · ENSG → symbol resolver", kind: "source" },
      { id: "recipes", label: "src/data/recipes.json", sub: "15 Claude-authored ablation axes", kind: "source" },
      { id: "models", label: "data/models/{rlm,gflownet,ensemble}/", sub: "scripts/training/run-all.sh (PyTorch + MPS)", kind: "source" },
    ],
  },
  {
    title: "Crates",
    nodes: [
      { id: "ppi-schema", label: "ppi-schema", sub: "Rust serde mirror of TS contract", kind: "crate" },
      { id: "ppi-ids", label: "ppi-ids", sub: "regex detect + idmap resolve", kind: "crate" },
      { id: "ppi-sources", label: "ppi-sources", sub: "seed · HuRI · HGNC parsers + merge", kind: "crate" },
      { id: "ppi-topology", label: "ppi-topology", sub: "L3 · CN · AA · RA on CSR adjacency", kind: "crate" },
      { id: "ppi-recipes", label: "ppi-recipes", sub: "loader + per-snapshot validator", kind: "crate" },
      { id: "ppi-invariants", label: "ppi-invariants", sub: "pre-publish gates + sha256", kind: "crate" },
    ],
  },
  {
    title: "Pipeline",
    nodes: [
      { id: "agg", label: "ppi aggregate --domain D", sub: "synthesize → enrich (HuRI/HGNC) → splice (--with-models) → invariants → emit", kind: "step" },
      { id: "predict-emit", label: "emit predictions.<D>.v<V>.json", sub: "consolidates GNRE + GFN + ensemble per (target, candidate)", kind: "step" },
      { id: "proof", label: "emit proof.<D>.v<V>.json", sub: "sha256 of every input + output + generator (tool, git, rustc)", kind: "step" },
      { id: "verify", label: "scripts/verify-snapshot.sh", sub: "re-hashes every file, no network", kind: "step" },
      { id: "reproduce", label: "scripts/reproduce-snapshot.sh", sub: "pinned generatedAt → byte-identical bytes", kind: "step" },
    ],
  },
  {
    title: "Outputs",
    nodes: [
      { id: "proteins-json", label: "src/data/proteins.<D>.v<V>-{train,eval}.json", sub: "ProteinDataset (Vite-imported by the app)", kind: "output" },
      { id: "idmap-json", label: "src/data/idmap.<D>.v<V>.json", sub: "symbol ↔ ORF ↔ UniProt ↔ Ensembl", kind: "output" },
      { id: "predictions-json", label: "src/data/predictions.<D>.v<V>.json", sub: "ML score grid → /explorer metric chips", kind: "output" },
      { id: "proof-json", label: "src/data/proof.<D>.v<V>.json", sub: "PoW bundle (sha256 audit trail)", kind: "output" },
      { id: "manifest", label: "src/data/datasets.manifest.json", sub: "current[domain] + train/eval pairs", kind: "output" },
    ],
  },
  {
    title: "Consumers",
    nodes: [
      { id: "lovable", label: "Lovable app (this UI)", sub: "TanStack Start on Cloudflare Workers · Vite imports JSON", kind: "consumer" },
      { id: "server", label: "ppi-server (axum)", sub: "GET /api/snapshots · POST /api/score · /edges.csv", kind: "consumer" },
      { id: "scripts", label: "verify + reproduce scripts", sub: "PoW round-trip on every commit", kind: "consumer" },
    ],
  },
];

const KIND_STYLE: Record<NodeKind, string> = {
  source: "border-border bg-secondary/40 text-foreground",
  crate: "border-accent/40 bg-accent/5 text-foreground",
  step: "border-foreground/30 bg-background text-foreground",
  output: "border-border bg-background text-foreground",
  consumer: "border-dashed border-muted-foreground/40 bg-background text-muted-foreground",
};

const KIND_LABEL: Record<NodeKind, string> = {
  source: "input",
  crate: "rust crate",
  step: "step",
  output: "output",
  consumer: "consumer",
};

export function PipelineDAG() {
  return (
    <div className="rounded-xl border border-border bg-background p-6 md:p-8">
      <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-3">
        Pipeline DAG · ppi
      </div>
      <h3 className="text-2xl font-bold tracking-tight mb-2">
        Seed → crates → ppi aggregate → snapshot artifacts → consumers
      </h3>
      <p className="text-sm text-muted-foreground leading-relaxed max-w-3xl mb-8">
        Every box names a real file path, crate, or script in this repo. No abstractions
        — what's shown is what runs.
      </p>

      <div className="grid gap-4 md:grid-cols-5">
        {COLUMNS.map((col, ci) => (
          <div key={col.title} className="space-y-3 relative">
            <div className="flex items-center justify-between">
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                {ci + 1}. {col.title}
              </div>
              {ci < COLUMNS.length - 1 && (
                <div
                  aria-hidden
                  className="hidden md:block absolute right-[-14px] top-1/2 -translate-y-1/2 text-accent text-lg leading-none select-none"
                >
                  →
                </div>
              )}
            </div>
            {col.nodes.map((n) => (
              <div
                key={n.id}
                className={`rounded-lg border px-3 py-2 ${KIND_STYLE[n.kind]} transition-colors`}
              >
                <div className="text-[9px] font-mono uppercase tracking-widest text-muted-foreground mb-0.5">
                  {KIND_LABEL[n.kind]}
                </div>
                <div className="font-mono text-[12px] font-medium break-words">{n.label}</div>
                {n.sub && (
                  <div className="text-[11px] text-muted-foreground leading-snug mt-1">
                    {n.sub}
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="mt-8 pt-4 border-t border-border grid gap-2 md:grid-cols-3 text-[11px] text-muted-foreground font-mono">
        <div>
          <span className="text-foreground">make aggregate-all</span> runs the pipeline for all 3 domains
        </div>
        <div>
          <span className="text-foreground">make train-overnight</span> populates data/models/*
        </div>
        <div>
          <span className="text-foreground">make verify-all</span> rehashes every artifact (no network)
        </div>
      </div>
    </div>
  );
}
