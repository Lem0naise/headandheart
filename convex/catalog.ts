import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { validateMediaFields } from "./validation";
import { mediaTypeValidator } from "./listHelpers";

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
    const matches = await ctx.db.query("catalog")
      .withSearchIndex("by_title", q => q.search("title", text.trim()).eq("type", type))
      .take(8);
    return matches.map(({ _id, providerId, title, year, creator, posterUrl }) =>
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
