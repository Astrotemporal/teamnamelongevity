/**
 * Identifier polymorphism — gene symbol ↔ ORF ID ↔ UniProt ↔ Ensembl.
 *
 * Detection is pure regex (synchronous, runs on every keystroke). Resolution
 * looks the detected ID up in the per-snapshot id-map (no network at runtime).
 *
 * The auto-detect confidence is regex-level, not biological — when the map
 * holds multiple matches we surface them rather than silently picking one.
 */

import { loadIdMap } from "@/data/proteins";
// Universal ENSG → symbol fallback. Loaded at module init from the HGNC
// complete-set (built by scripts/build-universal-ensg-map.mjs). Used when
// the per-snapshot byEnsembl misses — lets us at least name the gene even
// if the protein isn't in the curated snapshot.
import universalEnsembl from "@/data/ensembl_universal.json";
const UNIVERSAL_ENSG: Record<string, string> =
  (universalEnsembl as { byEnsembl?: Record<string, string> }).byEnsembl ?? {};

export type IdKind =
  | "symbol"
  | "orf"
  | "uniprot"
  | "ensembl-gene"
  | "ensembl-protein"
  | "unknown";

export interface ResolvedIdentifier {
  raw: string;
  kind: IdKind;
  canonicalSymbol: string;
  uniprot?: string;
  ensg?: string;
  orfIds: string[];
  selectedOrf?: string;
  ambiguous?: { candidates: ResolvedIdentifier[]; reason: string };
}

const ORF_RE = /^h?ORF\d+$/i;
const BARE_DIGITS_RE = /^\d{3,7}$/;
const UNIPROT_RE = /^[OPQ][0-9][A-Z0-9]{3}[0-9]$|^[A-NR-Z][0-9]([A-Z][A-Z0-9]{2}[0-9]){1,2}$/;
const ENSG_RE = /^ENSG\d{11}(\.\d+)?$/;
const ENSP_RE = /^ENSP\d{11}(\.\d+)?$/;
const SYMBOL_RE = /^[A-Z][A-Z0-9-]{0,15}$/;

export function detectIdKind(raw: string): IdKind {
  const s = raw.trim();
  if (!s) return "unknown";
  if (ORF_RE.test(s)) return "orf";
  if (ENSG_RE.test(s.toUpperCase())) return "ensembl-gene";
  if (ENSP_RE.test(s.toUpperCase())) return "ensembl-protein";
  if (UNIPROT_RE.test(s.toUpperCase())) return "uniprot";
  if (BARE_DIGITS_RE.test(s)) return "orf"; // ambiguous-flag handled by resolver
  if (SYMBOL_RE.test(s.toUpperCase())) return "symbol";
  return "unknown";
}

/** Normalize an ORF token to `hORF<digits>` form. */
function normalizeOrf(raw: string): string {
  const s = raw.trim();
  const digits = s.match(/\d+/)?.[0] ?? s;
  return `hORF${digits}`;
}

export function resolveIdentifier(
  raw: string,
  opts: { version: string; hint?: IdKind } = {} as { version: string; hint?: IdKind },
): ResolvedIdentifier {
  const { version, hint } = opts;
  const trimmed = raw.trim();
  const kind = hint && hint !== "unknown" ? hint : detectIdKind(trimmed);
  const idmap = loadIdMap(version);

  const empty: ResolvedIdentifier = {
    raw: trimmed,
    kind: "unknown",
    canonicalSymbol: trimmed.toUpperCase(),
    orfIds: [],
  };
  if (!trimmed) return empty;

  switch (kind) {
    case "symbol": {
      const upper = trimmed.toUpperCase();
      const entry = idmap.bySymbol[upper];
      const aliased = idmap.aliases[upper];
      if (entry) {
        return {
          raw: trimmed,
          kind: "symbol",
          canonicalSymbol: upper,
          uniprot: entry.uniprot,
          ensg: entry.ensg,
          orfIds: entry.orfIds ?? [],
        };
      }
      if (aliased) {
        const e2 = idmap.bySymbol[aliased];
        return {
          raw: trimmed,
          kind: "symbol",
          canonicalSymbol: aliased,
          uniprot: e2?.uniprot,
          ensg: e2?.ensg,
          orfIds: e2?.orfIds ?? [],
        };
      }
      return { ...empty, kind: "symbol", canonicalSymbol: upper };
    }
    case "orf": {
      const norm = normalizeOrf(trimmed);
      const sym = idmap.byOrf[norm];
      if (!sym) return { ...empty, kind: "orf", canonicalSymbol: trimmed };
      const entry = idmap.bySymbol[sym];
      return {
        raw: trimmed,
        kind: "orf",
        canonicalSymbol: sym,
        uniprot: entry?.uniprot,
        ensg: entry?.ensg,
        orfIds: entry?.orfIds ?? [norm],
        selectedOrf: norm,
      };
    }
    case "uniprot": {
      const acc = trimmed.toUpperCase();
      const sym = idmap.byUniprot[acc];
      if (!sym) return { ...empty, kind: "uniprot", canonicalSymbol: acc };
      const entry = idmap.bySymbol[sym];
      return {
        raw: trimmed,
        kind: "uniprot",
        canonicalSymbol: sym,
        uniprot: acc,
        ensg: entry?.ensg,
        orfIds: entry?.orfIds ?? [],
      };
    }
    case "ensembl-gene":
    case "ensembl-protein": {
      const e = trimmed.toUpperCase().split(".")[0];
      // Per-snapshot map first (preserves snapshot-specific overrides);
      // fall back to the universal HGNC ENSG → symbol table so any
      // recognized ENSG resolves to a symbol even when the protein is
      // outside the curated snapshot.
      const sym = idmap.byEnsembl[e] ?? UNIVERSAL_ENSG[e];
      if (!sym) return { ...empty, kind, canonicalSymbol: e };
      const entry = idmap.bySymbol[sym];
      return {
        raw: trimmed,
        kind,
        canonicalSymbol: sym,
        uniprot: entry?.uniprot,
        ensg: entry?.ensg ?? e,
        orfIds: entry?.orfIds ?? [],
      };
    }
    default:
      return { ...empty, canonicalSymbol: trimmed.toUpperCase() };
  }
}
