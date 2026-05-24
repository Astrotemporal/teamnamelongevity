// Compile with:  typst compile docs/one-pager.typ docs/one-pager.pdf
// Strict single-page layout — if you add content, prune elsewhere to keep
// it one page.

#set document(
  title: "Gated Multimodal PPI Predictor — Team Name Pending",
  author: ("Leopold Bilder", "Gregory Sinaga"),
)

#set page(
  paper: "us-letter",
  margin: (x: 0.5in, top: 0.4in, bottom: 0.4in),
)

#set text(font: ("Inter", "Helvetica Neue", "Helvetica", "Arial"), size: 8.8pt, hyphenate: false)
#set par(justify: true, leading: 0.48em)

#show heading.where(level: 2): it => block(
  text(size: 8pt, weight: "semibold", tracking: 0.06em, upper(it.body)),
  above: 0.55em,
  below: 0.2em,
)
#show heading.where(level: 3): it => block(
  text(size: 9pt, weight: "semibold", it.body),
  above: 0.25em,
  below: 0.1em,
)

// ──────────────────────────────────────────────────────────────────────
//  Masthead
// ──────────────────────────────────────────────────────────────────────

#text(7pt, weight: "medium", tracking: 0.25em, upper("Hackathon submission · 2026"))
#v(1pt)
#text(18pt, weight: "bold")[Gated Multimodal Protein-Protein Interaction Predictor]
#v(1pt)
#text(10pt, fill: rgb("#444"))[
  An AI system that finds hidden protein interactions — turning incomplete
  biological maps into ranked, ready-to-test drug-discovery leads.
]
#v(2pt)
#text(8.5pt, fill: rgb("#666"))[
  *Leopold Bilder* — UCLA, Northwestern
  #h(1.5em)
  *Gregory Sinaga* — UCLA
]

#v(0.5em)
#line(length: 100%, stroke: 0.5pt + rgb("#bbb"))
#v(0.3em)

// ──────────────────────────────────────────────────────────────────────
//  Body — 2 columns, plain-language framing
// ──────────────────────────────────────────────────────────────────────

#grid(
  columns: (1fr, 1fr),
  column-gutter: 1.3em,

  // ─── Left column — the science + the model ───
  [
    == The problem
    Protein-protein interactions (PPIs) are the wiring diagram of every
    cell. Today's biological maps are incomplete — only a small fraction
    of true interactions has been measured — which leaves real disease
    biology hidden and forces drug-discovery teams to screen blind. Wet-
    lab screening is slow, expensive, and noisy. Computational
    predictors usually pick one signal (either sequence or network
    structure) and rely on it alone.

    == The solution
    We combine two complementary signals under a learned *gate* that
    decides, for every candidate pair, which signal to trust.

    - *Sequence signal* — a protein language model
      (ESM-2, Lin et al. 2023) reads the amino-acid sequence and
      captures evolutionary + biophysical context.
    - *Network signal* — *L3 topology* (Kovács et al. 2019) counts
      length-3 paths between two proteins in the known interactome —
      a strong predictor of unmeasured links.
    - *Gate* — a small neural network that learns when to lean on each
      signal. In dense, well-mapped regions it leans on topology; in
      sparse regions it leans on the sequence model.

    == Evaluation
    Tested on the *Human Reference Interactome (HuRI)* — 8,271 proteins
    and ~52,000 known interactions. We masked 10% of known positives,
    ranked them against negatives at a 100:1 ratio, and measured
    precision. *The gated network beat every individual signal* —
    sequence and topology are strongest together.

    == A real result — WRN ↔ TMEM60
    *WRN* is the Werner Syndrome helicase — a master regulator of DNA
    repair and a leading longevity target. The model predicts a *63%*
    interaction with *TMEM60*, an uncharacterized membrane protein.
    The pair has *zero* mentions in HuRI, STRING, or PubMed — a clean
    de novo hypothesis ready for wet-lab validation.
  ],

  // ─── Right column — the system around the model ───
  [
    == What the website adds
    A *system that makes the method trustworthy and reusable* — three
    things any reviewer or investor can poke at directly:

    - *Trustworthy AI assistance.* The biological criteria used to grade
      the model ("recipes") are drafted live by Claude on the
      `/recipes` page, then ground-checked against PubMed (via Europe
      PMC) and live web references (via Bright Data) so every claim
      points to a real paper — never an LLM hallucination.
    - *One pipeline, three diseases.* The same model and pipeline run
      across longevity, cancer, and rare disease (more on the way). A
      new disease area is a config change, not a code rewrite.
    - *More than one way to score.* The production model is one entry
      in a registry of nine — including classical graph-topology
      baselines and two exploratory neural approaches (citations on
      `/methods`). Anyone can drop in a tenth.

    == Why this matters
    A high-precision *in silico* filter compresses early-stage drug
    discovery *from months to days*. Every ranked lead carries a
    literature-grounded novelty score and a sha256 audit trail back to
    its inputs — meaning the lead is testable AND defensible.

    == Tech stack
    *Model.* PyTorch · ESM-2 · sparsity-aware gating network · trained
    on HuRI. Training time: 38.5 min sequential across all 3 domains
    on a single M-series laptop (measured).
    \
    *Pipeline.* Rust workspace (8 crates) producing versioned, sha256-
    audited snapshots · *Bright Data API / MCP* feeds the novelty
    ledger when a pair isn't in the Europe PMC cache · HGNC + HuRI +
    STRING aliases unified at ingest.
    \
    *AI-assistance.* *Claude API* (swappable for any chat-completion
    LLM) drafts the ablation recipes and grounds every claim in a
    cited URL — same pattern powers the live "author a recipe" demo.
    \
    *Web.* *Lovable* for initial design + ideation · TanStack Start ·
    React 19 · Tailwind · Mol\* AlphaFold embed · Three.js graph ·
    Recharts.
    \
    *Infra.* Cloudflare Workers · axum HTTP service · MPS / CUDA / CPU
    autodetect for training.
  ],
)

// ──────────────────────────────────────────────────────────────────────
//  Team strip — placeholder slots for backgrounds
// ──────────────────────────────────────────────────────────────────────

#v(0.5em)
#line(length: 100%, stroke: 0.5pt + rgb("#bbb"))
#v(0.3em)

== The team
#text(8.5pt, fill: rgb("#555"))[
  *Leopold Bilder* (UCLA, Northwestern) — production model + benchmark.
  // TODO Leo: short background line, contact.
  #linebreak()
  *Gregory Sinaga* (UCLA) — experimental system + reproducibility infra.
  // TODO Greg: short background line, contact.
]

#v(0.4em)
#align(center)[
  #text(7pt, fill: rgb("#888"), tracking: 0.15em)[
    REPO · github.com/Astrotemporal/teamnamelongevity
    #h(1em) · #h(1em)
    `docs/team-brief.md` FOR THE FULL SYSTEM TOUR
  ]
]
