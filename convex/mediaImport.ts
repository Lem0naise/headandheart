import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ratingSystemValidator } from "./users";

const mediaTypeValidator = v.union(
  v.literal("movie"),
  v.literal("book"),
  v.literal("tvshow"),
  v.literal("videogame"),
  v.literal("boardgame"),
);

const commonFields = {
  title: v.string(),
  type: mediaTypeValidator,
  date: v.number(),
  wishlistedAt: v.optional(v.number()),
  startedAt: v.optional(v.number()),
  creator: v.optional(v.string()),
  notes: v.optional(v.string()),
  posterUrl: v.optional(v.string()),
};

const importedRowValidator = v.union(
  v.object({
    status: v.literal("library"),
    ...commonFields,
    headRating: v.optional(v.number()),
    heartRating: v.optional(v.number()),
    rating: v.optional(v.number()),
    ratingSystem: v.optional(ratingSystemValidator),
  }),
  v.object({
    status: v.literal("wishlist"),
    ...commonFields,
  }),
  v.object({
    status: v.literal("currently"),
    ...commonFields,
    progress: v.number(),
    totalPages: v.optional(v.number()),
    totalEpisodes: v.optional(v.number()),
    currentSeason: v.optional(v.number()),
    currentEpisode: v.optional(v.number()),
  }),
);

function validRating(value: number) {
  return Number.isInteger(value) && value >= 0 && value <= 5;
}

export const importMediaRows = mutation({
  args: {
    mode: v.union(v.literal("add"), v.literal("replace")),
    rows: v.array(importedRowValidator),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");

    if (args.mode === "replace") {
      const [library, wishlist, currently] = await Promise.all([
        ctx.db.query("mediaEntries").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
        ctx.db.query("wishlistItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
        ctx.db.query("currentlyItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
      ]);
      for (const item of library) await ctx.db.delete("mediaEntries", item._id);
      for (const item of wishlist) await ctx.db.delete("wishlistItems", item._id);
      for (const item of currently) await ctx.db.delete("currentlyItems", item._id);
    }

    let imported = 0;
    for (const row of args.rows) {
      if (row.status === "library") {
        if (row.headRating !== undefined && !validRating(row.headRating)) {
          throw new Error("Head rating must be an integer between 0 and 5");
        }
        if (row.heartRating !== undefined && !validRating(row.heartRating)) {
          throw new Error("Heart rating must be an integer between 0 and 5");
        }
        await ctx.db.insert("mediaEntries", {
          userId,
          title: row.title,
          type: row.type,
          dateWatched: row.date,
          wishlistedAt: row.wishlistedAt,
          startedAt: row.startedAt,
          headRating: row.headRating,
          heartRating: row.heartRating,
          rating: row.rating,
          ratingSystem: row.ratingSystem,
          creator: row.creator,
          notes: row.notes,
          posterUrl: row.posterUrl,
        });
      } else if (row.status === "wishlist") {
        await ctx.db.insert("wishlistItems", {
          userId, title: row.title, type: row.type, dateAdded: row.date,
          startedAt: row.startedAt,
          creator: row.creator, notes: row.notes, posterUrl: row.posterUrl,
        });
      } else {
        await ctx.db.insert("currentlyItems", {
          userId, title: row.title, type: row.type, dateStarted: row.date,
          wishlistedAt: row.wishlistedAt,
          progress: row.progress, totalPages: row.totalPages,
          totalEpisodes: row.totalEpisodes, currentSeason: row.currentSeason,
          currentEpisode: row.currentEpisode, creator: row.creator, notes: row.notes, posterUrl: row.posterUrl,
        });
      }
      imported++;
    }
    return imported;
  },
});
