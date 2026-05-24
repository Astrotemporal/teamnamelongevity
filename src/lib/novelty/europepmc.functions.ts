/**
 * Publication novelty for a (target, candidate) protein pair.
 *
 * Strategy: query Europe PMC's free public REST API for "<target> AND <candidate>"
 * abstract co-mentions and convert hit count to a novelty score in [0, 1].
 * Low hit count → high novelty (good candidate for an unobserved interaction).
 *
 * Europe PMC is direct-callable without authentication; BrightData is wired as
 * an optional rate-limit fallback when BRIGHTDATA_API_KEY is set + the direct
 * call fails or is throttled. We never silently swap providers — every score
 * carries a `source` field so callers can audit.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { bakedNoveltyFor } from "@/data/novelty";

const EPMC_BASE = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";

const cache = new Map<
  string,
  { hits: number; novelty: number; source: "europepmc" | "brightdata"; fetchedAt: string }
>();

function cacheKey(target: string, candidate: string): string {
  return target < candidate ? `${target}__${candidate}` : `${candidate}__${target}`;
}

function noveltyFromHits(hits: number): number {
  // Smoothly maps:
  //   hits=0    → 1.0      (maximally novel — never co-mentioned)
  //   hits=1    → ~0.59
  //   hits=10   → ~0.29
  //   hits=100  → ~0.18
  //   hits=1000 → ~0.13
  return 1 / (1 + Math.log1p(hits));
}

async function queryEuropePmc(target: string, candidate: string): Promise<number> {
  const query = `(${target} AND ${candidate})`;
  const url = `${EPMC_BASE}?query=${encodeURIComponent(query)}&format=json&resultType=lite&pageSize=1`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) {
    throw new Error(`Europe PMC HTTP ${res.status}`);
  }
  const json: unknown = await res.json();
  // hitCount is at the top level of the response.
  const hits =
    (json as { hitCount?: number }).hitCount ?? 0;
  return Number(hits) || 0;
}

async function queryBrightData(target: string, candidate: string): Promise<number> {
  const key = process.env.BRIGHTDATA_API_KEY;
  if (!key) throw new Error("BRIGHTDATA_API_KEY not configured");
  // BrightData Web Unlocker: scrape Europe PMC via its proxy. Zone defaults to
  // a 'web_unlocker' product unless BRIGHTDATA_ZONE is set.
  const zone = process.env.BRIGHTDATA_ZONE ?? "web_unlocker";
  const url = `${EPMC_BASE}?query=${encodeURIComponent(`(${target} AND ${candidate})`)}&format=json&resultType=lite&pageSize=1`;
  const res = await fetch("https://api.brightdata.com/request", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ zone, url, format: "raw" }),
  });
  if (!res.ok) {
    throw new Error(`BrightData HTTP ${res.status}`);
  }
  const text = await res.text();
  const json = JSON.parse(text);
  return Number(json.hitCount) || 0;
}

const PairSchema = z.object({
  target: z.string().min(1).max(64),
  candidate: z.string().min(1).max(64),
});

export const fetchPairNovelty = createServerFn({ method: "GET" })
  .inputValidator((input: { target: string; candidate: string }) =>
    PairSchema.parse(input),
  )
  .handler(async ({ data }) => {
    const key = cacheKey(data.target, data.candidate);
    const cached = cache.get(key);
    if (cached) {
      return { ok: true as const, ...cached, cached: true };
    }

    let source: "europepmc" | "brightdata" = "europepmc";
    let hits: number;
    try {
      hits = await queryEuropePmc(data.target, data.candidate);
    } catch (e) {
      if (!process.env.BRIGHTDATA_API_KEY) {
        return { ok: false as const, error: `Europe PMC failed: ${(e as Error).message}` };
      }
      try {
        hits = await queryBrightData(data.target, data.candidate);
        source = "brightdata";
      } catch (e2) {
        return {
          ok: false as const,
          error: `Europe PMC + BrightData both failed: ${(e2 as Error).message}`,
        };
      }
    }

    const entry = {
      hits,
      novelty: noveltyFromHits(hits),
      source,
      fetchedAt: new Date().toISOString(),
    };
    cache.set(key, entry);
    return { ok: true as const, ...entry, cached: false };
  });

const BatchSchema = z.object({
  target: z.string().min(1).max(64),
  candidates: z.array(z.string().min(1).max(64)).min(1).max(50),
});

const BatchInputSchema = BatchSchema.extend({
  version: z.string().optional(),
});

/** Score a batch of candidates in parallel (max 50 per call to keep Europe
 *  PMC happy). Three-tier lookup:
 *    1. baked static cache (src/data/novelty.<domain>.v<version>.json)
 *    2. in-memory runtime cache
 *    3. live fetch (Europe PMC first, BrightData fallback if key set)
 *  The UI calls this after discoverCandidates returns top-K. */
export const fetchBatchNovelty = createServerFn({ method: "POST" })
  .inputValidator((input: { target: string; candidates: string[]; version?: string }) =>
    BatchInputSchema.parse(input),
  )
  .handler(async ({ data }) => {
    const results = await Promise.all(
      data.candidates.map(async (candidate) => {
        // Tier 1: static baked cache (committed JSON, no I/O)
        if (data.version) {
          const baked = bakedNoveltyFor(data.version, data.target, candidate);
          if (baked) {
            return {
              candidate,
              hits: baked.hits,
              novelty: baked.novelty,
              source: baked.source as "europepmc" | "brightdata",
              fetchedAt: "baked",
              cached: true as const,
            };
          }
        }

        // Tier 2: in-memory runtime cache
        const key = cacheKey(data.target, candidate);
        const cached = cache.get(key);
        if (cached) {
          return { candidate, ...cached, cached: true as const };
        }

        // Tier 3: live fetch
        let source: "europepmc" | "brightdata" = "europepmc";
        let hits = 0;
        try {
          hits = await queryEuropePmc(data.target, candidate);
        } catch {
          if (process.env.BRIGHTDATA_API_KEY) {
            try {
              hits = await queryBrightData(data.target, candidate);
              source = "brightdata";
            } catch {
              return { candidate, hits: -1, novelty: 0, source, fetchedAt: "", cached: false as const, error: "fetch failed" };
            }
          } else {
            return { candidate, hits: -1, novelty: 0, source, fetchedAt: "", cached: false as const, error: "fetch failed (no fallback)" };
          }
        }
        const entry = {
          hits,
          novelty: noveltyFromHits(hits),
          source,
          fetchedAt: new Date().toISOString(),
        };
        cache.set(key, entry);
        return { candidate, ...entry, cached: false as const };
      }),
    );
    return {
      ok: true as const,
      target: data.target,
      brightdataConfigured: Boolean(process.env.BRIGHTDATA_API_KEY),
      results,
    };
  });
