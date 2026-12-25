"use node";

import { action, internalAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mediaTypeValidator } from "./listHelpers";
import { parseReleaseYear } from "./validation";

const TMDB_BASE = "https://api.themoviedb.org/3";
const OL_BASE = "https://openlibrary.org";
const WIKI_BASE = "https://en.wikipedia.org/w/api.php";

const MAX_QUERY_LENGTH = 80;
const REQUEST_TIMEOUT_MS = 7000;
const LOOKUP_WINDOW_MS = 60_000;
const LOOKUP_MAX_REQUESTS = 120;
const CACHE_MAX_ENTRIES = 300;
const CATALOG_REFRESH_MS = 24 * 60 * 60 * 1000;

type MediaType = "movie" | "book" | "tvshow" | "videogame" | "boardgame";

interface SearchResult {
  title: string;
  year?: string;
  poster?: string;
  creator?: string;
  tmdbId?: number;
  providerId?: string;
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
      const headers = new Headers(init.headers);
      headers.set("User-Agent", "HeadAndHeart/1.0 (https://headandheart.app/about)");
      const res = await fetch(url, { ...init, headers, signal: controller.signal });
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

// Cross-isolate cache for external provider responses: module memory handles
// warm isolates, while the lookupCache table survives cold starts.
async function cachedLookup<T>(
  ctx: ActionCtx,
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

  const promise = (async () => {
    try {
      const cached = await ctx.runQuery(internal.catalog.readLookupCache, { key });
      if (cached !== null && cached !== undefined) {
        responseCache.set(key, { value: cached, expiresAt: Date.now() + ttlMs });
        pruneCache();
        return cached as T;
      }
    } catch (err) {
      console.error("lookup cache read failed:", err instanceof Error ? err.message : err);
    }
    const value = await loader();
    responseCache.set(key, { value, expiresAt: Date.now() + ttlMs });
    pruneCache();
    try {
      await ctx.runMutation(internal.catalog.writeLookupCache, { key, value, ttlMs });
    } catch (err) {
      console.error("lookup cache write failed:", err instanceof Error ? err.message : err);
    }
    return value;
  })().finally(() => {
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
        providerId: typeof r.id === "number" ? String(r.id) : undefined,
        type: "movie" as const,
      }));
    }
    return rows.map((r: any) => ({
      title: r.name,
      year: r.first_air_date ? String(r.first_air_date).slice(0, 4) : undefined,
      poster: r.poster_path ? `https://image.tmdb.org/t/p/w300${r.poster_path}` : undefined,
      tmdbId: typeof r.id === "number" ? r.id : undefined,
      providerId: typeof r.id === "number" ? String(r.id) : undefined,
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
      `${OL_BASE}/search.json?q=${encodeURIComponent(query)}&limit=8&fields=title,first_publish_year,cover_i,author_name,key`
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
      providerId:
        typeof doc.key === "string" && doc.key.startsWith("/works/OL")
          ? doc.key.slice("/works/".length)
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
    const entries = rawPages ? Object.entries(rawPages) : [];
    entries.sort(([, a], [, b]) => (a.index ?? 99) - (b.index ?? 99));
    return entries
      .filter(([, page]) => Boolean(page.title))
      .map(([pageid, page]) => ({
        title: page.title as string,
        poster: page.thumbnail?.source,
        providerId: pageid,
        type,
      }));
  } catch (err) {
    console.error(`Wikipedia search error:`, err instanceof Error ? err.message : err);
    return [];
  }
}

async function searchMediaForType(
  type: MediaType,
  rawQuery: string,
  ctx?: ActionCtx
): Promise<SearchResult[]> {
  const query = sanitizeQuery(rawQuery);
  if (query.length < 2 || query.length > MAX_QUERY_LENGTH) return [];
  const cacheKey = `search:${type}:${query.toLowerCase()}`;
  const load = async () => {
    switch (type) {
      case "movie":
        return searchTmdb("movie", query);
      case "tvshow":
        return searchTmdb("tv", query);
      case "book":
        return searchOpenLibrary(query);
      case "videogame":
      case "boardgame":
        return searchWikipedia(query, type);
    }
  };
  return ctx
    ? await cachedLookup(ctx, cacheKey, 10 * 60_000, load)
    : await cachedFetch(cacheKey, 10 * 60_000, load);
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
    if (args.type) {
      return await searchMediaForType(args.type, args.query, ctx);
    }
    const query = sanitizeQuery(args.query);
    if (query.length < 2 || query.length > MAX_QUERY_LENGTH) return [];

    const cacheKey = `search:all:${query.toLowerCase()}`;
    return await cachedLookup(ctx, cacheKey, 10 * 60_000, async () => {
      const tasks: Promise<SearchResult[]>[] = [];
      tasks.push(searchTmdb("movie", query));
      tasks.push(searchTmdb("tv", query));
      tasks.push(searchOpenLibrary(query));
      const groups = await Promise.all(tasks);
      return groups.flat();
    });
  },
});

async function fetchMediaCreator(
  type: "movie" | "tvshow",
  tmdbId: number
): Promise<string | null> {
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return null;
  const cacheKey = `creator:${type}:${tmdbId}`;
  return await cachedFetch(cacheKey, 60 * 60_000, async () => {
    try {
      const path = type === "movie" ? `/movie/${tmdbId}/credits` : `/tv/${tmdbId}`;
      const { url, headers } = buildTmdbRequest(path, { language: "en-US" });
      const res = await fetchWithRetry(url, { headers });
      if (!res.ok) return null;
      const data = await res.json();
      if (type === "movie") {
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
}

// Fetch director (movie) or creator (TV show) from TMDB when a search result is picked
export const getMediaCreator = action({
  args: {
    type: v.union(v.literal("movie"), v.literal("tvshow")),
    tmdbId: v.number(),
  },
  handler: async (ctx, args): Promise<string | null> => {
    await requireUserAndRateLimit(ctx, "creator");
    return await fetchMediaCreator(args.type, args.tmdbId);
  },
});

type GlobalRatingInput = {
  title: string;
  type: MediaType;
};

async function loadGlobalRating(
  ctx: ActionCtx,
  args: GlobalRatingInput
): Promise<GlobalRatingResult> {
  const title = sanitizeQuery(args.title);
  if (!title || title.length > 200) {
    return { globalRating: null, globalVotes: null, source: "none" };
  }
  const cacheKey = `rating:${args.type}:${title.toLowerCase()}`;
  return await cachedLookup(ctx, cacheKey, 60 * 60_000, async () => {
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
}

const globalRatingTypeValidator = v.union(
  v.literal("movie"),
  v.literal("book"),
  v.literal("tvshow"),
  v.literal("videogame"),
  v.literal("boardgame")
);

// Fetch global rating data for comparison
export const getGlobalRating = action({
  args: {
    title: v.string(),
    type: globalRatingTypeValidator,
  },
  handler: async (ctx, args): Promise<GlobalRatingResult> => {
    await requireUserAndRateLimit(ctx, "rating");
    return await loadGlobalRating(ctx, args);
  },
});

// Batch version so Stats can resolve up to a dozen unlinked titles in one
// action invocation instead of a swarm of separate client->server round-trips.
export const getGlobalRatings = action({
  args: {
    items: v.array(v.object({ title: v.string(), type: globalRatingTypeValidator })),
  },
  handler: async (ctx, args): Promise<GlobalRatingResult[]> => {
    await requireUserAndRateLimit(ctx, "rating");
    return await Promise.all(args.items.map((item) => loadGlobalRating(ctx, item)));
  },
});

// Enrichment payload shape accepted by internal.catalog.upsert.
interface CatalogPayload {
  type: MediaType;
  providerId: string;
  title: string;
  year?: string;
  creator?: string;
  posterUrl?: string;
  description?: string;
  genres?: string[];
  runtimeMinutes?: number;
  globalRating?: number;
  globalVotes?: number;
}

function isValidProviderId(type: MediaType, providerId: string): boolean {
  switch (type) {
    case "movie":
    case "tvshow":
    case "videogame":
    case "boardgame": {
      // TMDB (movie/tv) and Wikipedia (games) both use numeric IDs.
      const n = Number(providerId);
      return /^[1-9]\d{0,9}$/.test(providerId) && Number.isInteger(n) && n > 0;
    }
    case "book":
      return /^OL[1-9]\d{0,11}W$/.test(providerId);
    default:
      return false;
  }
}

async function fetchTmdbPayload(
  kind: "movie" | "tv",
  providerId: string
): Promise<CatalogPayload | null> {
  const tmdbId = Number(providerId);
  const path = kind === "movie" ? `/movie/${tmdbId}` : `/tv/${tmdbId}`;
  const { url, headers } = buildTmdbRequest(path, kind === "movie" ? { language: "en-US", append_to_response: "credits" } : { language: "en-US" });
  const res = await fetchWithRetry(url, { headers });
  if (!res.ok) return null;
  const data = await res.json();
  // Verify the provider returned the exact record we asked for.
  if (!data || typeof data.id !== "number" || data.id !== tmdbId) return null;

  const title = kind === "movie" ? data.title : data.name;
  if (typeof title !== "string" || !title.trim()) return null;

  const dateField = kind === "movie" ? data.release_date : data.first_air_date;
  const year =
    typeof dateField === "string" && dateField ? dateField.slice(0, 4) : undefined;

  const posterUrl =
    typeof data.poster_path === "string" && data.poster_path
      ? `https://image.tmdb.org/t/p/w500${data.poster_path}`
      : undefined;

  const description =
    typeof data.overview === "string" && data.overview.trim() ? data.overview : undefined;

  const genres = Array.isArray(data.genres)
    ? data.genres
        .map((g: any) => g?.name)
        .filter((n: any): n is string => typeof n === "string" && Boolean(n))
        .slice(0, 6)
    : undefined;

  const runtimeMinutes =
    kind === "movie"
      ? typeof data.runtime === "number" && data.runtime > 0
        ? data.runtime
        : undefined
      : Array.isArray(data.episode_run_time) &&
        typeof data.episode_run_time[0] === "number" &&
        data.episode_run_time[0] > 0
        ? data.episode_run_time[0]
        : undefined;

  const voteAverage = typeof data.vote_average === "number" ? data.vote_average : null;
  const voteCount = typeof data.vote_count === "number" ? data.vote_count : null;
  const globalRating =
    voteAverage != null && voteCount !== 0 ? Math.round((voteAverage / 2) * 10) / 10 : undefined;
  const globalVotes = voteCount != null ? voteCount : undefined;

  let creator: string | undefined;
  if (kind === "movie") {
    const directors = Array.isArray(data.credits?.crew)
      ? data.credits.crew.filter((c: { job?: string }) => c.job === "Director")
          .map((c: { name?: string }) => c.name).filter(Boolean)
      : [];
    creator = directors.slice(0, 2).join(", ") || undefined;
  } else if (Array.isArray(data.created_by)) {
    const names = data.created_by
      .map((c: any) => c?.name)
      .filter((n: any): n is string => typeof n === "string" && Boolean(n));
    if (names.length > 0) creator = names.slice(0, 2).join(", ");
  }

  return {
    type: kind === "movie" ? "movie" : "tvshow",
    providerId,
    title: title.trim(),
    year,
    creator,
    posterUrl,
    description,
    genres: genres && genres.length > 0 ? genres : undefined,
    runtimeMinutes,
    globalRating,
    globalVotes,
  };
}

async function fetchOpenLibraryAuthors(authors: any): Promise<string | undefined> {
  if (!Array.isArray(authors) || authors.length === 0) return undefined;
  const keys = authors
    .map((a: any) => a?.author?.key)
    .filter((k: any): k is string => typeof k === "string" && /^\/authors\/OL\d+A$/.test(k))
    .slice(0, 3);
  if (keys.length === 0) return undefined;
  const names = await Promise.all(
    keys.map(async (key: string): Promise<string | null> => {
      try {
        const res = await fetchWithRetry(`${OL_BASE}${key}.json`);
        if (!res.ok) return null;
        const data = await res.json();
        return typeof data.name === "string" && data.name ? data.name : null;
      } catch {
        return null;
      }
    })
  );
  const filtered = names.filter((n): n is string => typeof n === "string");
  return filtered.length > 0 ? filtered.slice(0, 2).join(", ") : undefined;
}

async function fetchOpenLibraryFirstPublishYear(
  title: string,
  providerId: string
): Promise<string | undefined> {
  try {
    const res = await fetchWithRetry(
      `${OL_BASE}/search.json?q=${encodeURIComponent(title)}&limit=20&fields=key,first_publish_year`
    );
    if (!res.ok) return undefined;
    const data = await res.json();
    const docs = Array.isArray(data.docs) ? data.docs : [];
    const match = docs.find((d: any) => d.key === `/works/${providerId}`);
    return match && typeof match.first_publish_year === "number"
      ? String(match.first_publish_year)
      : undefined;
  } catch {
    return undefined;
  }
}

async function fetchOpenLibraryPayload(providerId: string): Promise<CatalogPayload | null> {
  let data: any;
  try {
    const res = await fetchWithRetry(`${OL_BASE}/works/${providerId}.json`);
    if (!res.ok) return null;
    data = await res.json();
  } catch (err) {
    console.error("fetchOpenLibraryPayload error:", err instanceof Error ? err.message : err);
    return null;
  }
  if (data?.key !== `/works/${providerId}` || typeof data.title !== "string" || !data.title.trim()) return null;

  const title = data.title.trim();

  let year: string | undefined;
  if (typeof data.first_publish_year === "number") year = String(data.first_publish_year);
  else if (typeof data.first_publish_date === "string" && data.first_publish_date)
    year = data.first_publish_date.slice(0, 4);

  const coverId = Array.isArray(data.covers)
    ? data.covers.find((c: any) => typeof c === "number" && c > 0)
    : undefined;
  const posterUrl =
    coverId != null ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg` : undefined;

  const description =
    typeof data.description === "string"
      ? data.description
      : data.description && typeof data.description.value === "string"
        ? data.description.value
        : undefined;

  const genres = Array.isArray(data.subjects)
    ? data.subjects.filter((s: any): s is string => typeof s === "string" && Boolean(s)).slice(0, 8)
    : undefined;

  let globalRating: number | undefined;
  let globalVotes: number | undefined;
  const [creator, ratingSummary, searchedYear] = await Promise.all([
      fetchOpenLibraryAuthors(data.authors),
      (async () => {
        try {
          const rres = await fetchWithRetry(`${OL_BASE}/works/${providerId}/ratings.json`);
          if (!rres.ok) return null;
          const rdata = await rres.json();
          return {
            average: typeof rdata?.summary?.average === "number" ? rdata.summary.average : undefined,
            count: typeof rdata?.summary?.count === "number" ? rdata.summary.count : undefined,
          };
        } catch (err) {
          console.error("fetchOpenLibraryPayload ratings error:", err instanceof Error ? err.message : err);
          return null;
        }
      })(),
      !year ? fetchOpenLibraryFirstPublishYear(title, providerId) : Promise.resolve(undefined),
  ]);
  if (ratingSummary) {
    if (ratingSummary.average !== undefined && ratingSummary.count !== 0) {
      globalRating = Math.round(ratingSummary.average * 10) / 10;
    }
    if (ratingSummary.count !== undefined) globalVotes = ratingSummary.count;
  }
  if (!year) year = searchedYear;

  return {
    type: "book",
    providerId,
    title,
    year,
    creator,
    posterUrl,
    description,
    genres: genres && genres.length > 0 ? genres : undefined,
    globalRating,
    globalVotes,
  };
}

async function fetchWikipediaPayload(
  type: "videogame" | "boardgame",
  providerId: string
): Promise<CatalogPayload | null> {
  const params = new URLSearchParams({
    action: "query",
    pageids: providerId,
    prop: "extracts|pageimages|info",
    explaintext: "1",
    exintro: "1",
    exlimit: "1",
    pithumbsize: "500",
    pilimit: "1",
    piprop: "thumbnail",
    inprop: "url",
    format: "json",
    origin: "*",
  });
  const res = await fetchWithRetry(`${WIKI_BASE}?${params.toString()}`);
  if (!res.ok) return null;
  const data = await res.json();
  const pages = data?.query?.pages as Record<string, any> | undefined;
  const page = pages ? pages[providerId] : undefined;
  // Verify: an existing main-namespace article (not missing, not a redirect target mismatch).
  if (
    !page ||
    typeof page.title !== "string" ||
    !page.title.trim() ||
    page.pageid !== Number(providerId) ||
    page.missing !== undefined ||
    (typeof page.ns === "number" && page.ns !== 0)
  ) {
    return null;
  }

  const title = page.title.trim();
  const posterUrl =
    typeof page.thumbnail?.source === "string" ? page.thumbnail.source : undefined;
  const description =
    typeof page.extract === "string" && page.extract.trim() ? page.extract : undefined;

  // Wikipedia doesn't reliably expose year, creator, genres, runtime, or a
  // normalized rating for games — leave those fields unset rather than invent them.
  return {
    type,
    providerId,
    title,
    posterUrl,
    description,
  };
}

async function fetchCatalogPayload(
  type: MediaType,
  providerId: string
): Promise<CatalogPayload | null> {
  switch (type) {
    case "movie":
      return fetchTmdbPayload("movie", providerId);
    case "tvshow":
      return fetchTmdbPayload("tv", providerId);
    case "book":
      return fetchOpenLibraryPayload(providerId);
    case "videogame":
    case "boardgame":
      return fetchWikipediaPayload(type, providerId);
    default:
      return null;
  }
}

type CatalogDetails = {
  _id: Id<"catalog">;
  type: MediaType;
  providerId: string;
  title: string;
  year?: string;
  creator?: string;
  posterUrl?: string;
  description?: string;
  genres?: string[];
  runtimeMinutes?: number;
  globalRating?: number;
  globalVotes?: number;
};

function catalogDetailsFromDoc(doc: {
  _id: Id<"catalog">;
  type: MediaType;
  providerId: string;
  title: string;
  year?: string;
  creator?: string;
  posterUrl?: string;
  description?: string;
  genres?: string[];
  runtimeMinutes?: number;
  globalRating?: number;
  globalVotes?: number;
}): CatalogDetails {
  const { _id, type, providerId, title, year, creator, posterUrl, description,
    genres, runtimeMinutes, globalRating, globalVotes } = doc;
  return { _id, type, providerId, title, year, creator, posterUrl, description,
    genres, runtimeMinutes, globalRating, globalVotes };
}

// Resolve a verified provider ID into a catalog document, fetching and storing
// real provider metadata on first use or after a 24-hour staleness window.
async function resolveCatalogForProvider(
  ctx: ActionCtx,
  type: MediaType,
  providerId: string
): Promise<{ id: Id<"catalog">; doc: CatalogDetails } | null> {
  const normalizedProviderId = providerId.trim().toUpperCase();
  if (!isValidProviderId(type, normalizedProviderId)) return null;

  const existing = await ctx.runQuery(internal.catalog.lookup, {
    type,
    providerId: normalizedProviderId,
  });
  if (existing && Date.now() - existing.fetchedAt < CATALOG_REFRESH_MS) {
    return { id: existing._id, doc: catalogDetailsFromDoc(existing) };
  }

  let payload: CatalogPayload | null;
  try {
    payload = await cachedFetch(`details:${type}:${normalizedProviderId}`, 10 * 60_000, () =>
      fetchCatalogPayload(type, normalizedProviderId)
    );
  } catch (err) {
    console.error("resolveCatalog fetch error:", err instanceof Error ? err.message : err);
    return existing ? { id: existing._id, doc: catalogDetailsFromDoc(existing) } : null;
  }

  if (!payload) {
    // Provider returned nothing verifiable; keep any previously stored data.
    return existing ? { id: existing._id, doc: catalogDetailsFromDoc(existing) } : null;
  }

  try {
    const id = await ctx.runMutation(internal.catalog.upsert, payload);
    return {
      id,
      doc: catalogDetailsFromDoc({ _id: id, ...payload }),
    };
  } catch (err) {
    console.error("resolveCatalog upsert error:", err instanceof Error ? err.message : err);
    return existing ? { id: existing._id, doc: catalogDetailsFromDoc(existing) } : null;
  }
}

export const resolveCatalog = action({
  args: {
    type: mediaTypeValidator,
    providerId: v.string(),
  },
  handler: async (ctx, args): Promise<Id<"catalog"> | null> => {
    await requireUserAndRateLimit(ctx, "catalog");
    const resolved = await resolveCatalogForProvider(ctx, args.type, args.providerId);
    return resolved?.id ?? null;
  },
});

// Same resolution, but returns the full catalog page in the single action
// round-trip so the client does not need a follow-up catalog.get query.
export const resolveCatalogDetails = action({
  args: {
    type: mediaTypeValidator,
    providerId: v.string(),
  },
  handler: async (ctx, args): Promise<CatalogDetails | null> => {
    await requireUserAndRateLimit(ctx, "catalog");
    const resolved = await resolveCatalogForProvider(ctx, args.type, args.providerId);
    return resolved?.doc ?? null;
  },
});


type BackfillStatus = "library" | "currently" | "wishlist" | "dnf";

type BackfillItem = {
  status: BackfillStatus;
  id: string;
  title: string;
  type: MediaType;
  creator?: string;
  posterUrl?: string;
};

type BackfillGroup = {
  key: string;
  type: MediaType;
  title: string;
  items: BackfillItem[];
};

type BackfillDecision = {
  key: string;
  type: MediaType;
  title: string;
  itemCount: number;
  status: "ready" | "needs_review";
  providerId?: string;
  providerTitle?: string;
  reason?: string;
  stored?: {
    titles: string[];
    creators: string[];
    posters: string[];
    statuses: string[];
  };
  candidates?: {
    title: string;
    providerId?: string;
    year?: string;
    creator?: string;
    poster?: string;
  }[];
};

function normalizeCatalogTitle(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['\u2019]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function gameQualifier(title: string): "video" | "board" | "card" | null {
  const match = title.match(/\s*\(([^()]*)\)\s*$/);
  if (!match) return null;
  const qualifier = match[1].toLowerCase();
  if (/\bvideo\s+games?\b/.test(qualifier)) return "video";
  if (/\bboard\s+games?\b/.test(qualifier)) return "board";
  if (/\bcard\s+games?\b/.test(qualifier)) return "card";
  return null;
}

function stripGameDisambiguator(title: string): string {
  return gameQualifier(title) ? title.replace(/\s*\([^()]*\)\s*$/, "").trim() : title.trim();
}

function catalogTitleMatches(type: MediaType, storedTitle: string, providerTitle: string): boolean {
  if (normalizeCatalogTitle(storedTitle) === normalizeCatalogTitle(providerTitle)) return true;
  if (type === "videogame" || type === "boardgame") {
    const qualifier = gameQualifier(providerTitle);
    if (qualifier) {
      const accepted = type === "videogame"
        ? qualifier === "video"
        : qualifier === "board" || qualifier === "card";
      if (!accepted) return false;
    }
    return normalizeCatalogTitle(stripGameDisambiguator(storedTitle)) ===
      normalizeCatalogTitle(stripGameDisambiguator(providerTitle));
  }
  return false;
}

function normalizeCreatorName(raw: string): string {
  return normalizeCatalogTitle(raw);
}

export function creatorsMatch(stored: string, provider: string): boolean {
  const splitNames = (raw: string): string[] =>
    raw
      .split(/\s*(?:,|;|\/|&|\band\b)\s*/i)
      .map(normalizeCreatorName)
      .filter(Boolean);
  const storedNames = splitNames(stored);
  const providerNames = splitNames(provider);
  if (storedNames.length === 0 || providerNames.length === 0) return false;
  return storedNames.some((a) =>
    providerNames.some((b) =>
      a === b || (a.length >= 3 && b.length >= 3 && (a.includes(b) || b.includes(a)))
    )
  );
}

function posterKey(url?: string): string | undefined {
  if (!url) return undefined;
  const openLibrary = url.match(/\/b\/id\/(\d+)/i);
  if (openLibrary) return `ol:${openLibrary[1]}`;
  const image = url.match(/\/([^/?#]+)\.(?:jpe?g|png|webp)(?:[?#].*)?$/i);
  return image ? `img:${image[1].toLowerCase()}` : undefined;
}

async function searchCatalogCandidates(type: MediaType, title: string): Promise<SearchResult[]> {
  switch (type) {
    case "movie":
      return searchTmdb("movie", title);
    case "tvshow":
      return searchTmdb("tv", title);
    case "book":
      return searchOpenLibrary(title);
    case "videogame":
    case "boardgame":
      return searchWikipedia(title, type);
  }
}

function buildBackfillGroups(items: BackfillItem[]): Map<string, BackfillGroup> {
  const groups = new Map<string, BackfillGroup>();
  for (const item of items) {
    const normalized = normalizeCatalogTitle(item.title);
    if (!normalized) continue;
    const key = `${item.type}|${normalized}`;
    const existing = groups.get(key);
    if (existing) existing.items.push(item);
    else groups.set(key, { key, type: item.type, title: item.title.trim(), items: [item] });
  }
  return groups;
}

function uniqueCandidates(results: SearchResult[], type: MediaType, title: string): SearchResult[] {
  const byProvider = new Map<string, SearchResult>();
  for (const result of results) {
    if (result.type !== type || !result.providerId) continue;
    if (!isValidProviderId(type, result.providerId)) continue;
    if (!catalogTitleMatches(type, title, result.title)) continue;
    if (!byProvider.has(result.providerId)) byProvider.set(result.providerId, result);
  }
  return [...byProvider.values()];
}

/**
 * Dry-run planner for the one-time legacy catalogue backfill.
 * Uses only read-only provider searches; call `backfillApply` with the ready
 * decisions to fetch/upsert metadata and link the matching journal items.
 */
export const backfillPlan = internalAction({
  args: {
    offset: v.number(),
    limit: v.number(),
    afterKey: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{
    totalKeys: number;
    nextOffset: number;
    decisions: BackfillDecision[];
  }> => {
    const items = await ctx.runQuery(internal.catalog.backfillCandidates, {}) as BackfillItem[];
    const groups = buildBackfillGroups(items);
    const ordered = [...groups.values()].sort((a, b) =>
      a.key < b.key ? -1 : a.key > b.key ? 1 : 0
    );
    const offset = Math.max(0, Math.floor(args.offset));
    const limit = Math.max(1, Math.min(80, Math.floor(args.limit)));
    let page: BackfillGroup[];
    if (args.afterKey) {
      const start = ordered.findIndex((group) => group.key > args.afterKey!);
      page = start === -1 ? [] : ordered.slice(start, start + limit);
    } else {
      page = ordered.slice(offset, offset + limit);
    }
    const decisions: BackfillDecision[] = [];

    for (const group of page) {
      const base = {
        key: group.key,
        type: group.type,
        title: group.title,
        itemCount: group.items.length,
        stored: {
          titles: [...new Set(group.items.map((item) => item.title))].slice(0, 5),
          creators: [...new Set(
            group.items.map((item) => item.creator).filter((creator): creator is string => Boolean(creator?.trim()))
          )].slice(0, 5),
          posters: [...new Set(
            group.items.map((item) => item.posterUrl).filter((url): url is string => Boolean(url))
          )].slice(0, 3),
          statuses: [...new Set(group.items.map((item) => item.status))],
        },
      };
      try {
        const results = await cachedFetch(
          `review-search:${group.type}:${normalizeCatalogTitle(group.title)}`,
          10 * 60_000,
          () => searchCatalogCandidates(group.type, group.title)
        );
        const exact = uniqueCandidates(results, group.type, group.title);
        if (exact.length === 0) {
          decisions.push({
            ...base,
            status: "needs_review",
            reason: "no exact title match",
            candidates: results.slice(0, 8).map((r) => ({
              title: r.title, providerId: r.providerId, year: r.year, creator: r.creator, poster: r.poster,
            })),
          });
          continue;
        }

        const storedCreators = group.items
          .map((item) => item.creator)
          .filter((creator): creator is string => Boolean(creator && creator.trim()));
        const storedPosters = group.items
          .map((item) => posterKey(item.posterUrl))
          .filter((key): key is string => Boolean(key));

        let narrowed = exact;
        if (narrowed.length > 1 && storedCreators.length > 0 && narrowed.some((r) => r.creator)) {
          const withCreator = narrowed.filter((r) =>
            !r.creator || storedCreators.some((stored) => creatorsMatch(stored, r.creator!))
          );
          if (withCreator.length > 0) narrowed = withCreator;
        }
        if (narrowed.length > 1 && storedPosters.length > 0) {
          const withPoster = narrowed.filter((r) => {
            const key = posterKey(r.poster);
            return key !== undefined && storedPosters.includes(key);
          });
          if (withPoster.length > 0) narrowed = withPoster;
        }

        if (narrowed.length === 1) {
          const match = narrowed[0];
          if (
            match.creator &&
            storedCreators.length > 0 &&
            !storedCreators.some((stored) => creatorsMatch(stored, match.creator!))
          ) {
            decisions.push({
              ...base,
              status: "needs_review",
              reason: "creator mismatch",
              candidates: [{
                title: match.title, providerId: match.providerId, year: match.year,
                creator: match.creator, poster: match.poster,
              }],
            });
            continue;
          }
          decisions.push({
            ...base,
            status: "ready",
            providerId: match.providerId,
            providerTitle: match.title,
          });
        } else {
          decisions.push({
            ...base,
            status: "needs_review",
            reason: `${narrowed.length} exact title matches`,
            candidates: narrowed.slice(0, 8).map((r) => ({
              title: r.title, providerId: r.providerId, year: r.year, creator: r.creator, poster: r.poster,
            })),
          });
        }
      } catch (err) {
        decisions.push({
          ...base,
          status: "needs_review",
          reason: `lookup failed: ${err instanceof Error ? err.message : "unknown error"}`,
        });
      }
    }

    return { totalKeys: ordered.length, nextOffset: offset + page.length, decisions };
  },
});

/** Apply ready decisions from `backfillPlan`: fetch metadata, upsert catalogue docs, link items. */
export const backfillApply = internalAction({
  args: {
    matches: v.array(v.object({
      key: v.string(),
      type: mediaTypeValidator,
      providerId: v.string(),
    })),
    manualReview: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<{
    key: string;
    linked: number;
    catalogId?: string;
    skipped?: string;
  }[]> => {
    const items = await ctx.runQuery(internal.catalog.backfillCandidates, {}) as BackfillItem[];
    const groups = buildBackfillGroups(items);
    const results: {
      key: string;
      linked: number;
      catalogId?: string;
      skipped?: string;
    }[] = [];

    for (const match of args.matches) {
      const group = groups.get(match.key);
      if (!group) {
        results.push({ key: match.key, linked: 0, skipped: "no unlinked items" });
        continue;
      }
      if (group.type !== match.type) {
        results.push({ key: match.key, linked: 0, skipped: "type mismatch" });
        continue;
      }
      const providerId = match.providerId.trim().toUpperCase();
      if (!isValidProviderId(match.type, providerId)) {
        results.push({ key: match.key, linked: 0, skipped: "invalid provider id" });
        continue;
      }

      try {
        const existing = await ctx.runQuery(internal.catalog.lookup, {
          type: match.type,
          providerId,
        });
        let catalogId: Id<"catalog">;
        if (existing) {
          if (!args.manualReview && !catalogTitleMatches(match.type, group.title, existing.title)) {
            results.push({ key: match.key, linked: 0, skipped: "existing catalog title mismatch" });
            continue;
          }
          catalogId = existing._id;
        } else {
          const payload = await cachedFetch(
            `review-details:${match.type}:${providerId}`,
            10 * 60_000,
            () => fetchCatalogPayload(match.type, providerId)
          );
          if (!payload) {
            results.push({ key: match.key, linked: 0, skipped: "provider returned no record" });
            continue;
          }
          if (!args.manualReview && !catalogTitleMatches(match.type, group.title, payload.title)) {
            results.push({ key: match.key, linked: 0, skipped: "provider title mismatch" });
            continue;
          }
          if (!args.manualReview) {
            const storedCreators = group.items
              .map((item) => item.creator)
              .filter((creator): creator is string => Boolean(creator && creator.trim()));
            if (
              payload.creator &&
              storedCreators.length > 0 &&
              !storedCreators.some((stored) => creatorsMatch(stored, payload.creator!))
            ) {
              results.push({ key: match.key, linked: 0, skipped: "creator mismatch" });
              continue;
            }
          }
          catalogId = await ctx.runMutation(internal.catalog.upsert, payload);
        }

        const linked = await ctx.runMutation(internal.catalog.linkBackfillItems, {
          catalogId,
          items: group.items.map((item) => ({ status: item.status, id: item.id })),
        });
        results.push({ key: match.key, linked, catalogId: String(catalogId) });
      } catch (err) {
        results.push({
          key: match.key,
          linked: 0,
          skipped: err instanceof Error ? err.message : "apply failed",
        });
      }
    }

    return results;
  },
});

type ImportBackfillBatchItem = {
  target: { status: "library" | "currently" | "wishlist" | "dnf"; id: string };
  exists: boolean;
  title: string;
  type: MediaType;
  posterUrl?: string;
  creator?: string;
  releaseYear?: number;
  catalogId?: Id<"catalog">;
  needsPoster: boolean;
  needsCreator: boolean;
  needsCatalog: boolean;
  needsReleaseYear: boolean;
};

type ImportBackfillPatch = {
  posterUrl?: string;
  creator?: string;
  releaseYear?: number;
  catalogId?: Id<"catalog">;
};

async function enrichBackfillItem(
  ctx: ActionCtx,
  item: ImportBackfillBatchItem
): Promise<ImportBackfillPatch> {
  if (!item.exists) return {};
  let posterUrl: string | undefined;
  let creator: string | undefined;
  let releaseYear: number | undefined;
  let catalogId: Id<"catalog"> | undefined = item.catalogId;

  // If the item already has a catalog link, reuse that catalog metadata before
  // making any provider request.
  if (catalogId && (item.needsPoster || item.needsCreator || item.needsReleaseYear)) {
    const catalog = (await ctx.runQuery(internal.catalog.getInternal, {
      id: catalogId,
    })) as { posterUrl?: string; creator?: string; year?: string } | null;
    if (item.needsPoster) posterUrl = catalog?.posterUrl;
    if (item.needsCreator) creator = catalog?.creator;
    if (item.needsReleaseYear) releaseYear = parseReleaseYear(catalog?.year);
  }

  // Local-first: reuse an existing Head & Heart media entry / catalog link for
  // the same normalized title + type without hitting TMDB/OpenLibrary/Wikipedia.
  if (!catalogId && item.needsCatalog) {
    const local = (await ctx.runQuery(internal.mediaImport.findLocalCatalogMatch, {
      type: item.type,
      title: item.title,
    })) as {
      catalogId: Id<"catalog">;
      posterUrl?: string;
      creator?: string;
      releaseYear?: number;
    } | null;
    if (local) {
      catalogId = local.catalogId;
      if (item.needsPoster && !posterUrl) posterUrl = local.posterUrl;
      if (item.needsCreator && !creator) creator = local.creator;
      if (item.needsReleaseYear && releaseYear === undefined) releaseYear = local.releaseYear;
    }
  }

  const stillNeedsExternal =
    (item.needsPoster && !posterUrl) ||
    (item.needsCreator && !creator) ||
    (item.needsCatalog && !catalogId) ||
    (item.needsReleaseYear && releaseYear === undefined);
  if (stillNeedsExternal) {
    const results = await searchMediaForType(item.type, item.title);
    if (results.length > 0) {
      const exact = results.filter((result) =>
        catalogTitleMatches(item.type, item.title, result.title)
      );
      const best =
        exact.find((result) => Boolean(result.poster)) ??
        exact[0] ??
        results.find((result) => Boolean(result.poster)) ??
        results[0];

      // Resolve the catalog before fetching creator separately: the catalog
      // detail payload already includes TMDB credits, avoiding an extra request.
      if (
        item.needsCatalog &&
        !catalogId &&
        exact.length === 1 &&
        best.providerId &&
        isValidProviderId(item.type, best.providerId)
      ) {
        catalogId =
          (await resolveCatalogForProvider(ctx, item.type, best.providerId))?.id ?? undefined;
      }

      let catalogDoc: { posterUrl?: string; creator?: string; year?: string } | null | undefined;
      if (catalogId) {
        catalogDoc = (await ctx.runQuery(internal.catalog.getInternal, {
          id: catalogId,
        })) as { posterUrl?: string; creator?: string; year?: string } | null;
      }
      if (item.needsPoster && !posterUrl) {
        posterUrl = catalogDoc?.posterUrl ?? best.poster;
      }
      if (item.needsReleaseYear && releaseYear === undefined) {
        releaseYear = parseReleaseYear(catalogDoc?.year) ?? parseReleaseYear(best.year);
      }
      if (item.needsCreator && !creator) {
        creator = catalogDoc?.creator ?? best.creator;
        if (
          !creator &&
          best.tmdbId &&
          (item.type === "movie" || item.type === "tvshow")
        ) {
          try {
            creator = (await fetchMediaCreator(item.type, best.tmdbId)) ?? undefined;
          } catch {
            /* creator lookup is best-effort */
          }
        }
      }
    }
  }

  return {
    posterUrl,
    creator,
    releaseYear: item.needsReleaseYear ? releaseYear : undefined,
    catalogId: item.needsCatalog ? catalogId : undefined,
  };
}

/**
 * Background worker for import metadata/backfill jobs. Processes one bounded
 * batch per invocation and schedules the next batch from completeBackfillBatch,
 * so linking continues even after the import modal is closed.
 */
export const processImportBackfill = internalAction({
  args: { jobId: v.id("importJobs") },
  handler: async (ctx, args): Promise<void> => {
    const batch = (await ctx.runQuery(internal.mediaImport.getBackfillBatch, {
      jobId: args.jobId,
    })) as
      | {
          jobId: Id<"importJobs">;
          userId: Id<"users">;
          status: string;
          pendingCount: number;
          items: ImportBackfillBatchItem[];
        }
      | null;
    if (!batch) return;
    if (batch.items.length === 0) {
      await ctx.runMutation(internal.mediaImport.completeBackfillBatch, {
        jobId: args.jobId,
        processedTargets: [],
        results: [],
        currentTitle: undefined,
      });
      return;
    }

    const results: Array<{
      status: "library" | "currently" | "wishlist" | "dnf";
      id: string;
      posterUrl?: string;
      creator?: string;
      releaseYear?: number;
      catalogId?: Id<"catalog">;
    }> = new Array(batch.items.length);
    let cursor = 0;
    const workerCount = Math.min(5, batch.items.length);
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (true) {
          const index = cursor++;
          if (index >= batch.items.length) return;
          const item = batch.items[index];
          let patch: ImportBackfillPatch = {};
          if (item.exists) {
            try {
              patch = await enrichBackfillItem(ctx, item);
            } catch (err) {
              console.error(
                "Import backfill item failed:",
                item.title,
                err instanceof Error ? err.message : err
              );
            }
          }
          results[index] = {
            status: item.target.status,
            id: item.target.id,
            ...patch,
          };
        }
      })
    );

    await ctx.runMutation(internal.mediaImport.completeBackfillBatch, {
      jobId: args.jobId,
      processedTargets: batch.items.map((item) => item.target),
      results,
      currentTitle: batch.items[batch.items.length - 1]?.title || undefined,
    });
  },
});
