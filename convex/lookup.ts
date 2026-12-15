"use node";

import { action } from "./_generated/server";
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";

const TMDB_BASE = "https://api.themoviedb.org/3";
const OL_BASE = "https://openlibrary.org";
const WIKI_BASE = "https://en.wikipedia.org/w/api.php";

const MAX_QUERY_LENGTH = 80;
const REQUEST_TIMEOUT_MS = 7000;
const LOOKUP_WINDOW_MS = 60_000;
const LOOKUP_MAX_REQUESTS = 120;
const CACHE_MAX_ENTRIES = 300;

type MediaType = "movie" | "book" | "tvshow" | "videogame" | "boardgame";

interface SearchResult {
  title: string;
  year?: string;
  poster?: string;
  creator?: string;
  tmdbId?: number;
  type: MediaType;
}

interface GlobalRatingResult {
  globalRating: number | null;
  globalVotes: number | null;
  source: string;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const responseCache = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();
const rateBuckets = new Map<string, number[]>();

function getTmdbConfig(): { apiKey?: string; bearerToken?: string } {
  const bearerToken = process.env.TMDB_READ_ACCESS_TOKEN ?? process.env.TMDB_API_TOKEN;
  const apiKey = process.env.TMDB_API_KEY;
  if (!bearerToken && !apiKey) {
    throw new Error(
      "TMDB_API_KEY not set in Convex environment. Run: npx convex env set TMDB_API_KEY <key>"
    );
  }
  return { apiKey, bearerToken };
}

function buildTmdbRequest(path: string, params: Record<string, string> = {}): {
  url: string;
  headers: Record<string, string>;
} {
  const { apiKey, bearerToken } = getTmdbConfig();
  const url = new URL(`${TMDB_BASE}${path}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  const headers: Record<string, string> = { Accept: "application/json" };
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  } else if (apiKey) {
    // TMDB v3 keys are only accepted as a query parameter; prefer configuring
    // TMDB_READ_ACCESS_TOKEN (v4 bearer token) to keep credentials out of URLs.
    url.searchParams.set("api_key", apiKey);
  }
  return { url: url.toString(), headers };
}

async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  retries = 2
): Promise<Response> {
  let lastError: unknown;
  for (let i = 0; i < retries; i++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timeout);
      if (res.ok) return res;
      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`HTTP ${res.status}`);
        if (i < retries - 1) {
          await new Promise((r) => setTimeout(r, 500 * Math.pow(2, i)));
        }
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timeout);
      lastError = err;
      if (i < retries - 1) {
        await new Promise((r) => setTimeout(r, 500 * Math.pow(2, i)));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Lookup request failed");
}

function pruneCache() {
  const now = Date.now();
  for (const [key, entry] of responseCache) {
    if (entry.expiresAt <= now) responseCache.delete(key);
  }
  while (responseCache.size > CACHE_MAX_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey === undefined) break;
    responseCache.delete(oldestKey);
  }
}

async function cachedFetch<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>
): Promise<T> {
  const hit = responseCache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return hit.value as T;
  }
  const existing = inFlight.get(key);
  if (existing) return (await existing) as T;

  const promise = loader()
    .then((value) => {
      responseCache.set(key, { value, expiresAt: Date.now() + ttlMs });
      pruneCache();
      return value;
    })
    .finally(() => {
      inFlight.delete(key);
    });
  inFlight.set(key, promise);
  return promise;
}

async function requireUserAndRateLimit(ctx: { auth: any }, bucket: string) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw new Error("Not authenticated");
  }
  const key = `${bucket}:${userId}`;
  const now = Date.now();
  const recent = (rateBuckets.get(key) ?? []).filter((t) => now - t < LOOKUP_WINDOW_MS);
  if (recent.length >= LOOKUP_MAX_REQUESTS) {
    throw new Error("Too many lookup requests. Please try again in a minute.");
  }
  recent.push(now);
  rateBuckets.set(key, recent);
  if (rateBuckets.size > 1000) {
    for (const [k, times] of rateBuckets) {
      if (times.length === 0 || now - times[times.length - 1] > LOOKUP_WINDOW_MS) {
        rateBuckets.delete(k);
      }
    }
  }
  return userId;
}

function sanitizeQuery(raw: string): string {
  let cleaned = "";
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    cleaned += code < 32 || code === 127 ? " " : raw[i];
  }
  return cleaned.replace(/\s+/g, " ").trim();
}

async function searchTmdb(
  kind: "movie" | "tv",
  query: string
): Promise<SearchResult[]> {
  try {
    const path = kind === "movie" ? "/search/movie" : "/search/tv";
    const { url, headers } = buildTmdbRequest(path, {
      query,
      language: "en-US",
      page: "1",
    });
    const res = await fetchWithRetry(url, { headers });
    if (!res.ok) {
      console.error(`TMDB ${kind} search failed: ${res.status}`);
      return [];
    }
    const data = await res.json();
    const rows = Array.isArray(data.results) ? data.results.slice(0, 8) : [];
    if (kind === "movie") {
      return rows.map((r: any) => ({
        title: r.title,
        year: r.release_date ? String(r.release_date).slice(0, 4) : undefined,
        poster: r.poster_path ? `https://image.tmdb.org/t/p/w300${r.poster_path}` : undefined,
        tmdbId: typeof r.id === "number" ? r.id : undefined,
        type: "movie" as const,
      }));
    }
    return rows.map((r: any) => ({
      title: r.name,
      year: r.first_air_date ? String(r.first_air_date).slice(0, 4) : undefined,
      poster: r.poster_path ? `https://image.tmdb.org/t/p/w300${r.poster_path}` : undefined,
      tmdbId: typeof r.id === "number" ? r.id : undefined,
      type: "tvshow" as const,
    }));
  } catch (err) {
    console.error(`TMDB ${kind} search error:`, err instanceof Error ? err.message : err);
    return [];
  }
}

async function searchOpenLibrary(query: string): Promise<SearchResult[]> {
  try {
    const res = await fetchWithRetry(
      `${OL_BASE}/search.json?q=${encodeURIComponent(query)}&limit=8&fields=title,first_publish_year,cover_i,author_name`
    );
    if (!res.ok) {
      console.error(`OpenLibrary search failed: ${res.status}`);
      return [];
    }
    const data = await res.json();
    const docs = Array.isArray(data.docs) ? data.docs : [];
    return docs.map((doc: any): SearchResult => ({
      title: doc.title,
      year: doc.first_publish_year?.toString(),
      poster: doc.cover_i
        ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`
        : undefined,
      creator:
        Array.isArray(doc.author_name) && doc.author_name[0]
          ? String(doc.author_name[0])
          : undefined,
      type: "book",
    }));
  } catch (err) {
    console.error("OpenLibrary search error:", err instanceof Error ? err.message : err);
    return [];
  }
}

async function searchWikipedia(query: string, type: "videogame" | "boardgame"): Promise<SearchResult[]> {
  try {
    const gameQuery = encodeURIComponent(
      `${query} ${type === "videogame" ? "video game" : "board game"}`
    );
    const res = await fetchWithRetry(
      `${WIKI_BASE}?action=query&generator=search&gsrsearch=${gameQuery}&gsrlimit=8&prop=pageimages&pithumbsize=300&piprop=thumbnail&pilimit=8&pilicense=any&format=json&origin=*`
    );
    if (!res.ok) {
      console.error(`Wikipedia search failed: ${res.status}`);
      return [];
    }
    const data = await res.json();
    const rawPages = data.query?.pages as
      | Record<string, { title?: string; index?: number; thumbnail?: { source?: string } }>
      | undefined;
    const pages = rawPages ? Object.values(rawPages) : [];
    pages.sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
    return pages
      .filter((page) => Boolean(page.title))
      .map((page) => ({
        title: page.title as string,
        poster: page.thumbnail?.source,
        type,
      }));
  } catch (err) {
    console.error(`Wikipedia search error:`, err instanceof Error ? err.message : err);
    return [];
  }
}

// Search for media by title for autocomplete
export const searchMedia = action({
  args: {
    query: v.string(),
    type: v.optional(
      v.union(
        v.literal("movie"),
        v.literal("book"),
        v.literal("tvshow"),
        v.literal("videogame"),
        v.literal("boardgame")
      )
    ),
  },
  handler: async (ctx, args): Promise<SearchResult[]> => {
    await requireUserAndRateLimit(ctx, "search");
    const query = sanitizeQuery(args.query);
    if (query.length < 2 || query.length > MAX_QUERY_LENGTH) return [];

    const typeKey = args.type ?? "all";
    const cacheKey = `search:${typeKey}:${query.toLowerCase()}`;
    return await cachedFetch(cacheKey, 10 * 60_000, async () => {
      const tasks: Promise<SearchResult[]>[] = [];
      if (!args.type || args.type === "movie") {
        tasks.push(searchTmdb("movie", query));
      }
      if (!args.type || args.type === "tvshow") {
        tasks.push(searchTmdb("tv", query));
      }
      if (!args.type || args.type === "book") {
        tasks.push(searchOpenLibrary(query));
      }
      if (args.type === "videogame" || args.type === "boardgame") {
        tasks.push(searchWikipedia(query, args.type));
      }
      const groups = await Promise.all(tasks);
      return groups.flat();
    });
  },
});

// Fetch director (movie) or creator (TV show) from TMDB when a search result is picked
export const getMediaCreator = action({
  args: {
    type: v.union(v.literal("movie"), v.literal("tvshow")),
    tmdbId: v.number(),
  },
  handler: async (ctx, args): Promise<string | null> => {
    await requireUserAndRateLimit(ctx, "creator");
    if (!Number.isInteger(args.tmdbId) || args.tmdbId <= 0) return null;
    const cacheKey = `creator:${args.type}:${args.tmdbId}`;
    return await cachedFetch(cacheKey, 60 * 60_000, async () => {
      try {
        const path = args.type === "movie" ? `/movie/${args.tmdbId}/credits` : `/tv/${args.tmdbId}`;
        const { url, headers } = buildTmdbRequest(path, { language: "en-US" });
        const res = await fetchWithRetry(url, { headers });
        if (!res.ok) return null;
        const data = await res.json();
        if (args.type === "movie") {
          const directors = Array.isArray(data.crew)
            ? data.crew.filter((c: { job?: string; name?: string }) => c.job === "Director" && c.name)
            : [];
          if (directors.length > 0) {
            return directors
              .map((d: { name: string }) => d.name)
              .slice(0, 2)
              .join(", ");
          }
          return null;
        }
        if (Array.isArray(data.created_by) && data.created_by.length > 0) {
          return data.created_by
            .map((c: { name?: string }) => c.name)
            .filter(Boolean)
            .slice(0, 2)
            .join(", ");
        }
        return null;
      } catch (err) {
        console.error("getMediaCreator error:", err instanceof Error ? err.message : err);
        return null;
      }
    });
  },
});

// Fetch global rating data for comparison
export const getGlobalRating = action({
  args: {
    title: v.string(),
    type: v.union(
      v.literal("movie"),
      v.literal("book"),
      v.literal("tvshow"),
      v.literal("videogame"),
      v.literal("boardgame")
    ),
  },
  handler: async (ctx, args): Promise<GlobalRatingResult> => {
    await requireUserAndRateLimit(ctx, "rating");
    const title = sanitizeQuery(args.title);
    if (!title || title.length > 200) {
      return { globalRating: null, globalVotes: null, source: "none" };
    }
    const cacheKey = `rating:${args.type}:${title.toLowerCase()}`;
    return await cachedFetch(cacheKey, 60 * 60_000, async () => {
      if (args.type === "movie" || args.type === "tvshow") {
        try {
          const path = args.type === "movie" ? "/search/movie" : "/search/tv";
          const { url, headers } = buildTmdbRequest(path, {
            query: title,
            language: "en-US",
            page: "1",
          });
          const res = await fetchWithRetry(url, { headers });
          if (!res.ok) return { globalRating: null, globalVotes: null, source: "none" };
          const data = await res.json();
          const match = data.results?.[0];
          if (match) {
            const rating =
              match.vote_average != null
                ? Math.round((match.vote_average / 2) * 10) / 10
                : null;
            return {
              globalRating: rating,
              globalVotes: match.vote_count ?? null,
              source: "TMDB",
            };
          }
        } catch (err) {
          console.error("getGlobalRating TMDB error:", err instanceof Error ? err.message : err);
        }
        return { globalRating: null, globalVotes: null, source: "none" };
      }
      if (args.type === "book") {
        try {
          const res = await fetchWithRetry(
            `${OL_BASE}/search.json?q=${encodeURIComponent(title)}&limit=1&fields=title,ratings_average,ratings_count`
          );
          if (!res.ok) return { globalRating: null, globalVotes: null, source: "none" };
          const data = await res.json();
          const doc = data.docs?.[0];
          if (doc) {
            const rating =
              doc.ratings_average != null ? Math.round(doc.ratings_average * 10) / 10 : null;
            return {
              globalRating: rating,
              globalVotes: doc.ratings_count ?? null,
              source: "OpenLibrary",
            };
          }
        } catch (err) {
          console.error(
            "getGlobalRating OpenLibrary error:",
            err instanceof Error ? err.message : err
          );
        }
      }
      return { globalRating: null, globalVotes: null, source: "none" };
    });
  },
});
