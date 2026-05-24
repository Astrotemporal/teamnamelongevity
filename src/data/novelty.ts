/**
 * Static novelty cache — `src/data/novelty.<domain>.v<version>.json` files
 * (one per snapshot) are baked offline by `scripts/bake-novelty.mjs` and
 * imported here via Vite at build time. The runtime `fetchBatchNovelty`
 * server fn consults this cache first and only hits Europe PMC live for
 * pairs that aren't pre-baked.
 *
 * Format of each cache file:
 *   {
 *     "version": "longevity@2024-06",
 *     "domain": "longevity",
 *     "fetchedAt": "2026-05-...",
 *     "source": "europepmc" | "brightdata",
 *     "pairs": { "TARGET__CANDIDATE": { "hits": N, "novelty": F } }
 *   }
 */

interface NoveltyEntry {
  hits: number;
  novelty: number;
}

interface NoveltyFile {
  version: string;
  domain: string;
  fetchedAt: string;
  source: "europepmc" | "brightdata";
  pairs: Record<string, NoveltyEntry>;
}

const modules = import.meta.glob<{ default: NoveltyFile }>(
  "./novelty.*.json",
  { eager: true },
);

const CACHE: Map<string, { source: string; entries: Map<string, NoveltyEntry> }> = new Map();
for (const mod of Object.values(modules)) {
  const file = ((mod as unknown) as { default?: NoveltyFile }).default ??
    ((mod as unknown) as NoveltyFile);
  if (!file?.version || !file.pairs) continue;
  const entries = new Map(Object.entries(file.pairs));
  CACHE.set(file.version, { source: file.source, entries });
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}__${b}` : `${b}__${a}`;
}

export function bakedNoveltyFor(
  version: string,
  target: string,
  candidate: string,
): { hits: number; novelty: number; source: string } | undefined {
  const file = CACHE.get(version);
  if (!file) return undefined;
  const key = pairKey(target, candidate);
  const entry = file.entries.get(key) ?? file.entries.get(`${target}__${candidate}`);
  if (!entry) return undefined;
  return { hits: entry.hits, novelty: entry.novelty, source: `baked-${file.source}` };
}

export function bakedVersions(): string[] {
  return [...CACHE.keys()];
}
