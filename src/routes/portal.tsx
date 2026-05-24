import { createFileRoute } from "@tanstack/react-router";
import { ProductionBadge } from "@/components/ProductionBadge";

export const Route = createFileRoute("/portal")({
  head: () => ({
    meta: [
      { title: "Research portal — datasets & collaboration · Team Name Pending" },
      {
        name: "description",
        content:
          "Datasets, model artifacts and collaboration access for the Team Name Pending. Open to non-profit research groups working on rare disease and aging.",
      },
      { property: "og:title", content: "Research portal — Team Name Pending" },
      {
        property: "og:description",
        content:
          "Datasets, model artifacts and collaboration access for the Team Name Pending.",
      },
    ],
  }),
  component: PortalPage,
});

const DATASETS = [
  { name: "Longevity snapshot v2024-06 (train) + v2024-12 (eval)", size: "49 proteins · 55 edges · 5 recipes · ML scores live", status: "available", href: "/explorer?domain=longevity" },
  { name: "Cancer snapshot v2024-06 (train) + v2024-12 (eval)", size: "34 proteins · 38 edges · 5 recipes · ML scores live", status: "available", href: "/explorer?domain=cancer" },
  { name: "Rare-disease snapshot v2024-06 (train) + v2024-12 (eval)", size: "27 proteins · 20 edges · 5 recipes · ML scores live", status: "available", href: "/explorer?domain=rare-disease" },
  { name: "Proof bundles (sha256 audit trails)", size: "1 per domain · verify + reproduce scripts ship in repo", status: "available", href: "#" },
  { name: "HuRI HI-union mirror (Y2H reference)", size: "63,242 Ensembl-gene edges · merged via HGNC", status: "available", href: "https://interactome-atlas.org/download" },
  { name: "Cancer COSMIC overlay (driver / CGC tier1+2)", size: "Pending COSMIC parser", status: "pending", href: "#" },
  { name: "Rare-disease Orphanet / OMIM / ClinVar overlays", size: "Pending parser layer", status: "pending", href: "#" },
];

const PAPERS = [
  { title: "Network-based prediction of protein interactions (Kovács et al., 2019)", venue: "Nature Communications", href: "https://www.nature.com/articles/s41467-019-09177-y" },
  { title: "A reference map of the human binary protein interactome (Luck et al., 2020)", venue: "Nature", href: "https://www.nature.com/articles/s41586-020-2188-x" },
  { title: "Team-Name-Pending methods note — in preparation", venue: "Working draft", href: "#" },
];

export default function PortalPage() {
  return (
    <div className="max-w-[1400px] mx-auto px-6 md:px-8 lg:px-10 py-14">
      <ProductionBadge />
      <div className="text-accent font-mono text-xs font-medium mb-6 flex items-center gap-2">
        <span className="size-1 bg-accent" /> 04 / RESEARCH PORTAL
      </div>
      <h1 className="text-5xl md:text-7xl font-extrabold tracking-tight leading-[0.95] mb-8 text-balance">
        Datasets, papers, collaboration.
      </h1>
      <p className="text-xl text-muted-foreground leading-relaxed max-w-3xl text-pretty mb-16">
        We're opening access to L3 candidate-edge tables and benchmark exports for non-profit
        research groups working on rare disease and aging. A full data portal with versioned
        downloads and an API is on the roadmap.
      </p>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-12">
        <section className="lg:col-span-2">
          <h2 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-6">
            Datasets
          </h2>
          <ul className="divide-y divide-border border-t border-b border-border">
            {DATASETS.map((d) => (
              <li key={d.name} className="py-4 flex items-center justify-between gap-6 group">
                <div className="min-w-0">
                  <a
                    href={d.href}
                    className="font-medium hover:text-accent transition-colors block truncate"
                  >
                    {d.name}
                  </a>
                  <div className="text-xs text-muted-foreground mt-1">{d.size}</div>
                </div>
                <span
                  className={`text-[10px] font-mono uppercase tracking-widest shrink-0 ${
                    d.status === "available" ? "text-foreground" : "text-muted-foreground"
                  }`}
                >
                  {d.status}
                </span>
              </li>
            ))}
          </ul>

          <h2 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mt-16 mb-6">
            Selected papers
          </h2>
          <ul className="divide-y divide-border border-t border-b border-border">
            {PAPERS.map((p) => (
              <li key={p.title} className="py-4">
                <a
                  href={p.href}
                  className="font-medium hover:text-accent transition-colors block"
                >
                  {p.title}
                </a>
                <div className="text-xs text-muted-foreground mt-1">{p.venue}</div>
              </li>
            ))}
          </ul>
        </section>

        <aside>
          <div className="bg-secondary border border-border rounded-xl p-8 sticky top-24">
            <h2 className="text-2xl font-bold tracking-tight mb-3">
              Join the verification network.
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed mb-6">
              If your lab works on rare cancers, longevity biology, or interactome curation,
              we'd like to compare notes. Get in touch with a one-paragraph description and we
              will reply within a week.
            </p>
            <a
              href="mailto:collab@team-name-pending.lab?subject=Team%20Name%20Pending%20—%20collaboration"
              className="inline-flex items-center justify-center bg-foreground text-background px-6 py-3 rounded-full text-xs font-bold uppercase tracking-widest hover:bg-accent transition-colors w-full"
            >
              Request access
            </a>
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mt-4 text-center">
              collab@team-name-pending.lab
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
