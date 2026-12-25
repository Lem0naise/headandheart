import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ratingSystemValidator } from "./users";
import { validateRatings } from "./ratingHelpers";
import { normalizeMediaTitle, normalizeReleaseYear, validateMediaFields } from "./validation";
import {
  catalogIdValidator,
  mediaTypeValidator,
  migrateListItems,
  normalizeTags,
  nullableCatalogIdValidator,
  nullableReleaseYearValidator,
  removeListItemsForItem,
  validateCatalogRef,
} from "./listHelpers";

export const addCurrentlyItem = mutation({
  args: {
    title: v.string(),
    type: mediaTypeValidator,
    dateStarted: v.number(),
    progress: v.number(),
    creator: v.optional(v.string()),
    notes: v.optional(v.string()),
    notesSpoiler: v.optional(v.boolean()),
    releaseYear: v.optional(v.number()),
    totalPages: v.optional(v.number()),
    totalEpisodes: v.optional(v.number()),
    currentSeason: v.optional(v.number()),
    currentEpisode: v.optional(v.number()),
    posterUrl: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    catalogId: v.optional(catalogIdValidator),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    validateMediaFields(args);
    const catalogId = await validateCatalogRef(ctx, args.catalogId, args.type);
    return await ctx.db.insert("currentlyItems", {
      userId,
      title: args.title,
      type: args.type,
      dateStarted: args.dateStarted,
      progress: args.progress,
      creator: args.creator,
      notes: args.notes,
      notesSpoiler: args.notesSpoiler === true ? true : undefined,
      releaseYear: normalizeReleaseYear(args.releaseYear),
      totalPages: args.totalPages,
      totalEpisodes: args.totalEpisodes,
      currentSeason: args.currentSeason,
      currentEpisode: args.currentEpisode,
      posterUrl: args.posterUrl,
      tags: normalizeTags(args.tags),
      catalogId,
    });
  },
});

export const getCurrentlyItems = query({
  args: {
    typeFilter: v.optional(mediaTypeValidator),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    if (args.typeFilter) {
      const type = args.typeFilter;
      return await ctx.db
        .query("currentlyItems")
        .withIndex("by_user_and_type", (q) =>
          q.eq("userId", userId).eq("type", type)
        )
        .collect();
    }
    return await ctx.db
      .query("currentlyItems")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
  },
});

export const updateCurrentlyItem = mutation({
  args: {
    id: v.id("currentlyItems"),
    title: v.optional(v.string()),
    type: v.optional(mediaTypeValidator),
    dateStarted: v.optional(v.number()),
    progress: v.optional(v.number()),
    creator: v.optional(v.string()),
    notes: v.optional(v.string()),
    notesSpoiler: v.optional(v.boolean()),
    releaseYear: nullableReleaseYearValidator,
    totalPages: v.optional(v.number()),
    totalEpisodes: v.optional(v.number()),
    currentSeason: v.optional(v.number()),
    currentEpisode: v.optional(v.number()),
    posterUrl: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    catalogId: nullableCatalogIdValidator,
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const item = await ctx.db.get("currentlyItems", args.id);
    if (!item) throw new Error("Item not found");
    if (item.userId !== userId) throw new Error("Not authorized");
    validateMediaFields(args);
    const updates: Record<string, unknown> = {};
    if (args.title !== undefined) updates.title = args.title;
    if (args.type !== undefined) updates.type = args.type;
    if (args.dateStarted !== undefined) updates.dateStarted = args.dateStarted;
    if (args.progress !== undefined) updates.progress = args.progress;
    if (args.creator !== undefined) updates.creator = args.creator || undefined;
    if (args.notes !== undefined) updates.notes = args.notes || undefined;
    if (args.notesSpoiler !== undefined) updates.notesSpoiler = args.notesSpoiler ? true : undefined;
    if (args.releaseYear !== undefined) updates.releaseYear = normalizeReleaseYear(args.releaseYear);
    if (args.totalPages !== undefined) updates.totalPages = args.totalPages;
    if (args.totalEpisodes !== undefined) updates.totalEpisodes = args.totalEpisodes;
    if (args.currentSeason !== undefined) updates.currentSeason = args.currentSeason;
    if (args.currentEpisode !== undefined) updates.currentEpisode = args.currentEpisode;
    if (args.posterUrl !== undefined) updates.posterUrl = args.posterUrl;
    if (args.tags !== undefined) updates.tags = normalizeTags(args.tags);
    if (args.catalogId !== undefined) {
      const effectiveType = args.type ?? item.type;
      updates.catalogId = await validateCatalogRef(ctx, args.catalogId, effectiveType);
    } else if (args.type !== undefined && args.type !== item.type) {
      updates.catalogId = undefined;
    }
    await ctx.db.patch("currentlyItems", args.id, updates);
  },
});

export const deleteCurrentlyItem = mutation({
  args: { id: v.id("currentlyItems") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const item = await ctx.db.get("currentlyItems", args.id);
    if (!item) throw new Error("Item not found");
    if (item.userId !== userId) throw new Error("Not authorized");
    await removeListItemsForItem(ctx, userId, args.id);
    await ctx.db.delete("currentlyItems", args.id);
  },
});

export const promoteToCurrently = mutation({
  args: { wishlistItemId: v.id("wishlistItems") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const wishlistItem = await ctx.db.get("wishlistItems", args.wishlistItemId);
    if (!wishlistItem) throw new Error("Wishlist item not found");
    if (wishlistItem.userId !== userId) throw new Error("Not authorized");
    const newId = await ctx.db.insert("currentlyItems", {
      userId,
      title: wishlistItem.title,
      type: wishlistItem.type,
      dateStarted: Date.now(),
      wishlistedAt: wishlistItem.dateAdded,
      progress: 0,
      creator: wishlistItem.creator,
      notes: wishlistItem.notes,
      notesSpoiler: wishlistItem.notesSpoiler,
      releaseYear: wishlistItem.releaseYear,
      posterUrl: wishlistItem.posterUrl,
      tags: wishlistItem.tags,
      catalogId: wishlistItem.catalogId,
    });
    await migrateListItems(ctx, userId, args.wishlistItemId, "currently", newId);
    await ctx.db.delete("wishlistItems", args.wishlistItemId);
  },
});

export const completeCurrently = mutation({
  args: {
    currentlyItemId: v.id("currentlyItems"),
    headRating: v.optional(v.number()),
    heartRating: v.optional(v.number()),
    rating: v.optional(v.number()),
    ratingSystem: v.optional(ratingSystemValidator),
    dateWatched: v.number(),
    notes: v.optional(v.string()),
    notesSpoiler: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const currentlyItem = await ctx.db.get("currentlyItems", args.currentlyItemId);
    if (!currentlyItem) throw new Error("Item not found");
    if (currentlyItem.userId !== userId) throw new Error("Not authorized");
    validateRatings(args);
    validateMediaFields(args);
    const newId = await ctx.db.insert("mediaEntries", {
      userId,
      title: currentlyItem.title,
      normalizedTitle: normalizeMediaTitle(currentlyItem.title),
      type: currentlyItem.type,
      headRating: args.headRating,
      heartRating: args.heartRating,
      rating: args.rating,
      ratingSystem: args.ratingSystem,
      dateWatched: args.dateWatched,
      wishlistedAt: currentlyItem.wishlistedAt,
      startedAt: currentlyItem.dateStarted,
      creator: currentlyItem.creator,
      notes: args.notes ?? currentlyItem.notes,
      notesSpoiler:
        args.notesSpoiler !== undefined
          ? args.notesSpoiler
            ? true
            : undefined
          : currentlyItem.notesSpoiler,
      releaseYear: currentlyItem.releaseYear,
      posterUrl: currentlyItem.posterUrl,
      tags: currentlyItem.tags,
      catalogId: currentlyItem.catalogId,
    });
    await migrateListItems(ctx, userId, args.currentlyItemId, "library", newId);
    await ctx.db.delete("currentlyItems", args.currentlyItemId);
  },
});

export const demoteCurrently = mutation({
  args: { currentlyItemId: v.id("currentlyItems") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const currentlyItem = await ctx.db.get("currentlyItems", args.currentlyItemId);
    if (!currentlyItem) throw new Error("Item not found");
    if (currentlyItem.userId !== userId) throw new Error("Not authorized");
    const newId = await ctx.db.insert("wishlistItems", {
      userId,
      title: currentlyItem.title,
      type: currentlyItem.type,
      dateAdded: currentlyItem.wishlistedAt ?? Date.now(),
      startedAt: currentlyItem.dateStarted,
      creator: currentlyItem.creator,
      notes: currentlyItem.notes,
      notesSpoiler: currentlyItem.notesSpoiler,
      releaseYear: currentlyItem.releaseYear,
      posterUrl: currentlyItem.posterUrl,
      tags: currentlyItem.tags,
      catalogId: currentlyItem.catalogId,
    });
    await migrateListItems(ctx, userId, args.currentlyItemId, "wishlist", newId);
    await ctx.db.delete("currentlyItems", args.currentlyItemId);
  },
});

export const bulkAddCurrentlyItems = mutation({
  args: {
    items: v.array(v.object({
      title: v.string(),
      type: mediaTypeValidator,
      dateStarted: v.number(),
      progress: v.number(),
      notes: v.optional(v.string()),
      notesSpoiler: v.optional(v.boolean()),
      releaseYear: v.optional(v.number()),
      totalPages: v.optional(v.number()),
      totalEpisodes: v.optional(v.number()),
      currentSeason: v.optional(v.number()),
      currentEpisode: v.optional(v.number()),
      posterUrl: v.optional(v.string()),
      catalogId: v.optional(catalogIdValidator),
    })),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const catalogIds = await Promise.all(
      args.items.map((item) => validateCatalogRef(ctx, item.catalogId, item.type))
    );
    return await Promise.all(
      args.items.map((item, index) =>
        ctx.db.insert("currentlyItems", {
          userId,
          title: item.title,
          type: item.type,
          dateStarted: item.dateStarted,
          progress: item.progress,
          notes: item.notes,
          notesSpoiler: item.notesSpoiler === true ? true : undefined,
          releaseYear: normalizeReleaseYear(item.releaseYear),
          totalPages: item.totalPages,
          totalEpisodes: item.totalEpisodes,
          currentSeason: item.currentSeason,
          currentEpisode: item.currentEpisode,
          posterUrl: item.posterUrl,
          catalogId: catalogIds[index],
        })
      )
    );
  },
});
