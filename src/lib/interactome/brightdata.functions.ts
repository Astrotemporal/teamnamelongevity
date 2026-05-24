import { createServerFn } from "@tanstack/react-start";

/**
 * Datasets the (future) BrightData aggregation layer will pull from.
 * Surfaced in the UI so the user can see exactly which sources are
 * feeding the protein-explorer scorecard.
 */
export const INTERACTOME_SOURCES = [
  { id: "intact", label: "IntAct", org: "EMBL-EBI", kind: "Curated PPI" },
  { id: "biogrid", label: "BioGRID", org: "Princeton / Mt. Sinai", kind: "Curated PPI" },
  { id: "string", label: "STRING", org: "EMBL", kind: "Functional + predicted" },
  { id: "huri", label: "HuRI", org: "CCSB", kind: "Y2H reference" },
  { id: "mint", label: "MINT", org: "Univ. Roma Tor Vergata", kind: "Curated PPI" },
  { id: "reactome", label: "Reactome", org: "EMBL-EBI / OICR", kind: "Pathway / complex" },
  { id: "uniprot", label: "UniProt", org: "UniProt Consortium", kind: "Annotation" },
  { id: "alphafold", label: "AlphaFold DB", org: "DeepMind / EMBL-EBI", kind: "Structure" },
] as const;

export type InteractomeSourceId = (typeof INTERACTOME_SOURCES)[number]["id"];

/**
 * Stub server function for future BrightData-backed interactome aggregation.
 * Right now it confirms the API key is wired and echoes the request shape.
 */
export const fetchInteractomeSnippet = createServerFn({ method: "POST" })
  .inputValidator((input: { source: string; focal: string }) => input)
  .handler(async ({ data }) => {
    const apiKey = process.env.BRIGHTDATA_API_KEY;
    if (!apiKey) {
      return {
        ok: false as const,
        error: "BRIGHTDATA_API_KEY is not configured",
        echo: data,
      };
    }
    return {
      ok: true as const,
      source: data.source,
      focal: data.focal,
      proteins: [] as string[],
      edges: [] as { source: string; target: string; evidence: string }[],
    };
  });

/**
 * Protein explorer endpoint.
 *
 * In production this fans out to BrightData-managed scrapes / proxies over
 * the public interactome resources listed in INTERACTOME_SOURCES, normalizes
 * the result, and returns a per-method scorecard plus top inferred partners.
 *
 * For now we return a deterministic mock so the UI is wireable end-to-end:
 * the response shape is stable and the source list is real.
 */
export const queryProteinExplorer = createServerFn({ method: "POST" })
  .inputValidator((input: { symbol: string }) => ({
    symbol: input.symbol.trim().toUpperCase().slice(0, 32),
  }))
  .handler(async ({ data }) => {
    const apiKeyPresent = Boolean(process.env.BRIGHTDATA_API_KEY);

    // Deterministic pseudo-random so the same symbol always yields the same
    // mock — keeps the UI feeling stable while we wire real backends in.
    let seed = 0;
    for (const ch of data.symbol) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const rand = (i: number) => {
      const x = Math.sin(seed + i * 7.13) * 10000;
      return x - Math.floor(x);
    };
    const round = (n: number) => Math.round(n * 1000) / 1000;

    const partners = [
      "TP53",
      "MTOR",
      "AKT1",
      "FOXO3",
      "SIRT1",
      "EP300",
      "BRCA1",
      "MYC",
    ]
      .filter((p) => p !== data.symbol)
      .slice(0, 6)
      .map((p, i) => ({
        partner: p,
        l3: round(0.45 + rand(i) * 0.5),
        af3: round(0.3 + rand(i + 1) * 0.55),
        esm: round(0.35 + rand(i + 2) * 0.5),
      }));

    return {
      ok: true as const,
      symbol: data.symbol,
      live: apiKeyPresent,
      summary: {
        l3: round(0.6 + rand(0) * 0.35),
        af3: round(0.45 + rand(1) * 0.45),
        esm: round(0.5 + rand(2) * 0.4),
      },
      sources: INTERACTOME_SOURCES.map((s) => ({
        ...s,
        // mock: how many records this source contributed for the query
        records: Math.floor(rand(s.id.charCodeAt(0)) * 80) + 2,
      })),
      partners,
      note: apiKeyPresent
        ? "BrightData credentials detected — live aggregation pipeline pending."
        : "Mock response. Add BRIGHTDATA_API_KEY to enable live aggregation across the listed sources.",
    };
  });
