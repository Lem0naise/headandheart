import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { parseReleaseYear, validateMediaFields } from "./validation";
import { mediaTypeValidator } from "./listHelpers";
import { rankCatalogMatches } from "./catalogSearch";

const key = { type: mediaTypeValidator, providerId: v.string() };

export const lookup = internalQuery({
  args: key,
  handler: (ctx, args) => ctx.db.query("catalog")
    .withIndex("by_provider", q => q.eq("type", args.type).eq("providerId", args.providerId))
    .unique(),
});

// Provider responses are the only writers. Recheck the index inside the transaction
// so two users picking the same search result cannot create duplicate pages.
export const upsert = internalMutation({
  args: {
    ...key,
    title: v.string(),
    year: v.optional(v.string()),
    creator: v.optional(v.string()),
    posterUrl: v.optional(v.string()),
    description: v.optional(v.string()),
    genres: v.optional(v.array(v.string())),
    runtimeMinutes: v.optional(v.number()),
    globalRating: v.optional(v.number()),
    globalVotes: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    validateMediaFields(args);
    const old = await ctx.db.query("catalog")
      .withIndex("by_provider", q => q.eq("type", args.type).eq("providerId", args.providerId))
      .unique();
    const data = { ...args, fetchedAt: Date.now() };
    if (!old) return ctx.db.insert("catalog", data);
    if (data.globalVotes === 0) data.globalRating = undefined;
    await ctx.db.patch("catalog", old._id, data);
    return old._id;
  },
});

export const getInternal = internalQuery({
  args: { id: v.id("catalog") },
  handler: (ctx, args) => ctx.db.get("catalog", args.id),
});

export const get = query({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const viewer = await getAuthUserId(ctx);
    const catalogId = ctx.db.normalizeId("catalog", id);
    const doc = catalogId && await ctx.db.get("catalog", catalogId);
    if (!doc) return null;
    const { _id, type, providerId, title, year, creator, posterUrl, description,
      genres, runtimeMinutes, globalRating, globalVotes } = doc;
    return { _id, type, providerId, title, year, creator, posterUrl, description,
      genres, runtimeMinutes, globalRating, globalVotes,
      needsRefresh: Boolean(viewer && Date.now() - doc.fetchedAt >= 86400000) };
  },
});

export const search = query({
  args: { type: mediaTypeValidator, text: v.string() },
  handler: async (ctx, { type, text }) => {
    if (!(await getAuthUserId(ctx)) || text.trim().length < 2 || text.length > 80) return [];
    const indexed = await ctx.db.query("catalog")
      .withSearchIndex("by_title", q => q.search("title", text.trim()).eq("type", type))
      .take(80);
    return rankCatalogMatches(indexed, text.trim()).slice(0, 8)
      .map(({ _id, providerId, title, year, creator, posterUrl }) =>
        ({ catalogId: _id, providerId, title, year, creator, poster: posterUrl, type }));
  },
});

export const ratings = query({
  args: { ids: v.array(v.id("catalog")) },
  handler: async (ctx, { ids }) => {
    if (!(await getAuthUserId(ctx))) return [];
    return Promise.all([...new Set(ids)].slice(0, 12).map(async catalogId => {
      const doc = await ctx.db.get("catalog", catalogId);
      return { catalogId, globalRating: doc?.globalRating };
    }));
  },
});


type BackfillStatus = "library" | "currently" | "wishlist" | "dnf";

export type BackfillCandidate = {
  status: BackfillStatus;
  id: string;
  title: string;
  type: "movie" | "book" | "tvshow" | "videogame" | "boardgame";
  creator?: string;
  posterUrl?: string;
};

/** Admin-only list of all journal items that have not been linked to a title page yet. */
export const backfillCandidates = internalQuery({
  args: {},
  handler: async (ctx): Promise<BackfillCandidate[]> => {
    const [library, currently, wishlist, dnf] = await Promise.all([
      ctx.db.query("mediaEntries").withIndex("by_catalog_and_user", (q) => q.eq("catalogId", undefined)).collect(),
      ctx.db.query("currentlyItems").withIndex("by_catalog_and_user", (q) => q.eq("catalogId", undefined)).collect(),
      ctx.db.query("wishlistItems").withIndex("by_catalog_and_user", (q) => q.eq("catalogId", undefined)).collect(),
      ctx.db.query("dnfItems").withIndex("by_catalog_and_user", (q) => q.eq("catalogId", undefined)).collect(),
    ]);
    const items: BackfillCandidate[] = [
      ...library.map((i) => ({
        status: "library" as const, id: i._id, title: i.title, type: i.type,
        creator: i.creator, posterUrl: i.posterUrl,
      })),
      ...currently.map((i) => ({
        status: "currently" as const, id: i._id, title: i.title, type: i.type,
        creator: i.creator, posterUrl: i.posterUrl,
      })),
      ...wishlist.map((i) => ({
        status: "wishlist" as const, id: i._id, title: i.title, type: i.type,
        creator: i.creator, posterUrl: i.posterUrl,
      })),
      ...dnf.map((i) => ({
        status: "dnf" as const, id: i._id, title: i.title, type: i.type,
        creator: i.creator, posterUrl: i.posterUrl,
      })),
    ];
    return items.sort((a, b) => a.id.localeCompare(b.id));
  },
});

/** Attach a verified catalog doc to a batch of still-unlinked items. */
export const linkBackfillItems = internalMutation({
  args: {
    catalogId: v.id("catalog"),
    items: v.array(v.object({
      status: v.union(v.literal("library"), v.literal("currently"), v.literal("wishlist"), v.literal("dnf")),
      id: v.string(),
    })),
  },
  handler: async (ctx, args) => {
    const catalog = await ctx.db.get("catalog", args.catalogId);
    if (!catalog) throw new Error("Catalog entry not found");
    const releaseYear = parseReleaseYear(catalog.year);
    let linked = 0;
    for (const item of args.items) {
      if (item.status === "library") {
        const id = ctx.db.normalizeId("mediaEntries", item.id);
        const doc = id ? await ctx.db.get("mediaEntries", id) : null;
        if (!doc || doc.catalogId || doc.type !== catalog.type) continue;
        await ctx.db.patch("mediaEntries", doc._id, {
          catalogId: args.catalogId,
          ...(doc.releaseYear === undefined && releaseYear !== undefined ? { releaseYear } : {}),
        });
        linked++;
      } else if (item.status === "currently") {
        const id = ctx.db.normalizeId("currentlyItems", item.id);
        const doc = id ? await ctx.db.get("currentlyItems", id) : null;
        if (!doc || doc.catalogId || doc.type !== catalog.type) continue;
        await ctx.db.patch("currentlyItems", doc._id, {
          catalogId: args.catalogId,
          ...(doc.releaseYear === undefined && releaseYear !== undefined ? { releaseYear } : {}),
        });
        linked++;
      } else if (item.status === "wishlist") {
        const id = ctx.db.normalizeId("wishlistItems", item.id);
        const doc = id ? await ctx.db.get("wishlistItems", id) : null;
        if (!doc || doc.catalogId || doc.type !== catalog.type) continue;
        await ctx.db.patch("wishlistItems", doc._id, {
          catalogId: args.catalogId,
          ...(doc.releaseYear === undefined && releaseYear !== undefined ? { releaseYear } : {}),
        });
        linked++;
      } else {
        const id = ctx.db.normalizeId("dnfItems", item.id);
        const doc = id ? await ctx.db.get("dnfItems", id) : null;
        if (!doc || doc.catalogId || doc.type !== catalog.type) continue;
        await ctx.db.patch("dnfItems", doc._id, {
          catalogId: args.catalogId,
          ...(doc.releaseYear === undefined && releaseYear !== undefined ? { releaseYear } : {}),
        });
        linked++;
      }
    }
    return linked;
  },
});

/** Short-lived cross-isolate cache for external provider lookup responses. */
export const readLookupCache = internalQuery({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("lookupCache")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .unique();
    if (!row || row.expiresAt <= Date.now()) return null;
    return row.value;
  },
});

export const writeLookupCache = internalMutation({
  args: { key: v.string(), value: v.any(), ttlMs: v.number() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("lookupCache")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .unique();
    const data = {
      key: args.key,
      value: args.value,
      expiresAt: Date.now() + Math.max(0, args.ttlMs),
    };
    if (existing) {
      await ctx.db.patch("lookupCache", existing._id, data);
    } else {
      await ctx.db.insert("lookupCache", data);
    }
  },
});
