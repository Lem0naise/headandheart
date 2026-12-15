"use node";

import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mediaTypeValidator } from "./listHelpers";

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

  const creator = await fetchOpenLibraryAuthors(data.authors);

  let globalRating: number | undefined;
  let globalVotes: number | undefined;
  try {
    const rres = await fetchWithRetry(`${OL_BASE}/works/${providerId}/ratings.json`);
    if (rres.ok) {
      const rdata = await rres.json();
      const avg = rdata?.summary?.average;
      const count = rdata?.summary?.count;
      if (typeof avg === "number" && count !== 0) globalRating = Math.round(avg * 10) / 10;
      if (typeof count === "number") globalVotes = count;
    }
  } catch (err) {
    console.error("fetchOpenLibraryPayload ratings error:", err instanceof Error ? err.message : err);
  }

  if (!year) year = await fetchOpenLibraryFirstPublishYear(title, providerId);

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

// Resolve a verified provider ID into a catalog document, fetching and storing
// real provider metadata on first use or after a 24-hour staleness window.
export const resolveCatalog = action({
  args: {
    type: mediaTypeValidator,
    providerId: v.string(),
  },
  handler: async (ctx, args): Promise<Id<"catalog"> | null> => {
    await requireUserAndRateLimit(ctx, "catalog");
    const type = args.type;
    const providerId = args.providerId.trim().toUpperCase();
    if (!isValidProviderId(type, providerId)) return null;

    const existing = await ctx.runQuery(internal.catalog.lookup, { type, providerId });
    if (existing && Date.now() - existing.fetchedAt < CATALOG_REFRESH_MS) {
      return existing._id;
    }

    let payload: CatalogPayload | null;
    try {
      payload = await cachedFetch(`details:${type}:${providerId}`, 0, () =>
        fetchCatalogPayload(type, providerId)
      );
    } catch (err) {
      console.error("resolveCatalog fetch error:", err instanceof Error ? err.message : err);
      return existing?._id ?? null;
    }

    if (!payload) {
      // Provider returned nothing verifiable; keep any previously stored data.
      return existing?._id ?? null;
    }

    try {
      return await ctx.runMutation(internal.catalog.upsert, payload);
    } catch (err) {
      console.error("resolveCatalog upsert error:", err instanceof Error ? err.message : err);
      return existing?._id ?? null;
    }
  },
});
