import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { normalizeReleaseYear, validateMediaFields } from "./validation";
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

export const getDnfItems = query({
  args: {
    typeFilter: v.optional(mediaTypeValidator),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    if (args.typeFilter) {
      const type = args.typeFilter;
      return await ctx.db
        .query("dnfItems")
        .withIndex("by_user_and_type", (q) => q.eq("userId", userId).eq("type", type))
        .collect();
    }
    return await ctx.db
      .query("dnfItems")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
  },
});

export const addDnfItem = mutation({
  args: {
    title: v.string(),
    type: mediaTypeValidator,
    dateDropped: v.number(),
    startedAt: v.optional(v.number()),
    wishlistedAt: v.optional(v.number()),
    progress: v.optional(v.number()),
    totalPages: v.optional(v.number()),
    totalEpisodes: v.optional(v.number()),
    currentSeason: v.optional(v.number()),
    currentEpisode: v.optional(v.number()),
    creator: v.optional(v.string()),
    notes: v.optional(v.string()),
    notesSpoiler: v.optional(v.boolean()),
    releaseYear: v.optional(v.number()),
    reason: v.optional(v.string()),
    posterUrl: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    catalogId: v.optional(catalogIdValidator),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    validateMediaFields(args);
    const catalogId = await validateCatalogRef(ctx, args.catalogId, args.type);
    return await ctx.db.insert("dnfItems", {
      userId,
      title: args.title,
      type: args.type,
      dateDropped: args.dateDropped,
      startedAt: args.startedAt,
      wishlistedAt: args.wishlistedAt,
      progress: args.progress,
      totalPages: args.totalPages,
      totalEpisodes: args.totalEpisodes,
      currentSeason: args.currentSeason,
      currentEpisode: args.currentEpisode,
      creator: args.creator || undefined,
      notes: args.notes || undefined,
      notesSpoiler: args.notesSpoiler === true ? true : undefined,
      releaseYear: normalizeReleaseYear(args.releaseYear),
      reason: args.reason?.trim() || undefined,
      posterUrl: args.posterUrl,
      tags: normalizeTags(args.tags),
      catalogId,
    });
  },
});

export const updateDnfItem = mutation({
  args: {
    id: v.id("dnfItems"),
    title: v.optional(v.string()),
    type: v.optional(mediaTypeValidator),
    dateDropped: v.optional(v.number()),
    progress: v.optional(v.number()),
    totalPages: v.optional(v.number()),
    totalEpisodes: v.optional(v.number()),
    currentSeason: v.optional(v.number()),
    currentEpisode: v.optional(v.number()),
    creator: v.optional(v.string()),
    notes: v.optional(v.string()),
    notesSpoiler: v.optional(v.boolean()),
    releaseYear: nullableReleaseYearValidator,
    reason: v.optional(v.string()),
    posterUrl: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    catalogId: nullableCatalogIdValidator,
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const item = await ctx.db.get("dnfItems", args.id);
    if (!item) throw new Error("Item not found");
    if (item.userId !== userId) throw new Error("Not authorized");

    validateMediaFields(args);
    const updates: Record<string, unknown> = {};
    if (args.title !== undefined) updates.title = args.title;
    if (args.type !== undefined) updates.type = args.type;
    if (args.dateDropped !== undefined) updates.dateDropped = args.dateDropped;
    if (args.progress !== undefined) updates.progress = args.progress > 0 ? args.progress : undefined;
    if (args.totalPages !== undefined) updates.totalPages = args.totalPages;
    if (args.totalEpisodes !== undefined) updates.totalEpisodes = args.totalEpisodes;
    if (args.currentSeason !== undefined) updates.currentSeason = args.currentSeason;
    if (args.currentEpisode !== undefined) updates.currentEpisode = args.currentEpisode;
    if (args.creator !== undefined) updates.creator = args.creator || undefined;
    if (args.notes !== undefined) updates.notes = args.notes || undefined;
    if (args.notesSpoiler !== undefined) updates.notesSpoiler = args.notesSpoiler ? true : undefined;
    if (args.releaseYear !== undefined) updates.releaseYear = normalizeReleaseYear(args.releaseYear);
    if (args.reason !== undefined) updates.reason = args.reason.trim() || undefined;
    if (args.posterUrl !== undefined) updates.posterUrl = args.posterUrl;
    if (args.tags !== undefined) updates.tags = normalizeTags(args.tags);
    if (args.catalogId !== undefined) {
      const effectiveType = args.type ?? item.type;
      updates.catalogId = await validateCatalogRef(ctx, args.catalogId, effectiveType);
    } else if (args.type !== undefined && args.type !== item.type) {
      updates.catalogId = undefined;
    }

    await ctx.db.patch("dnfItems", args.id, updates);
  },
});

export const deleteDnfItem = mutation({
  args: { id: v.id("dnfItems") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const item = await ctx.db.get("dnfItems", args.id);
    if (!item) throw new Error("Item not found");
    if (item.userId !== userId) throw new Error("Not authorized");
    await removeListItemsForItem(ctx, userId, args.id);
    await ctx.db.delete("dnfItems", args.id);
  },
});

/** Move an In Progress item to Did Not Finish (preserving progress, notes, tags, and list links). */
export const dropCurrently = mutation({
  args: {
    currentlyItemId: v.id("currentlyItems"),
    reason: v.optional(v.string()),
    dateDropped: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const currentlyItem = await ctx.db.get("currentlyItems", args.currentlyItemId);
    if (!currentlyItem) throw new Error("Item not found");
    if (currentlyItem.userId !== userId) throw new Error("Not authorized");

    const newId = await ctx.db.insert("dnfItems", {
      userId,
      title: currentlyItem.title,
      type: currentlyItem.type,
      dateDropped: args.dateDropped ?? Date.now(),
      startedAt: currentlyItem.dateStarted,
      wishlistedAt: currentlyItem.wishlistedAt,
      progress: currentlyItem.progress,
      totalPages: currentlyItem.totalPages,
      totalEpisodes: currentlyItem.totalEpisodes,
      currentSeason: currentlyItem.currentSeason,
      currentEpisode: currentlyItem.currentEpisode,
      creator: currentlyItem.creator,
      notes: currentlyItem.notes,
      notesSpoiler: currentlyItem.notesSpoiler,
      releaseYear: currentlyItem.releaseYear,
      reason: args.reason?.trim() || undefined,
      posterUrl: currentlyItem.posterUrl,
      tags: currentlyItem.tags,
      catalogId: currentlyItem.catalogId,
    });
    await migrateListItems(ctx, userId, args.currentlyItemId, "dnf", newId);
    await ctx.db.delete("currentlyItems", args.currentlyItemId);
    return newId;
  },
});

/** Pick a DNF item back up into In Progress (restoring saved progress, notes, tags, and list links). */
export const resumeDnf = mutation({
  args: { dnfItemId: v.id("dnfItems") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const dnfItem = await ctx.db.get("dnfItems", args.dnfItemId);
    if (!dnfItem) throw new Error("Item not found");
    if (dnfItem.userId !== userId) throw new Error("Not authorized");

    const newId = await ctx.db.insert("currentlyItems", {
      userId,
      title: dnfItem.title,
      type: dnfItem.type,
      dateStarted: Date.now(),
      wishlistedAt: dnfItem.wishlistedAt,
      progress: dnfItem.progress ?? 0,
      totalPages: dnfItem.totalPages,
      totalEpisodes: dnfItem.totalEpisodes,
      currentSeason: dnfItem.currentSeason,
      currentEpisode: dnfItem.currentEpisode,
      creator: dnfItem.creator,
      notes: dnfItem.notes,
      notesSpoiler: dnfItem.notesSpoiler,
      releaseYear: dnfItem.releaseYear,
      posterUrl: dnfItem.posterUrl,
      tags: dnfItem.tags,
      catalogId: dnfItem.catalogId,
    });
    await migrateListItems(ctx, userId, args.dnfItemId, "currently", newId);
    await ctx.db.delete("dnfItems", args.dnfItemId);
    return newId;
  },
});

/** Move a DNF item back to Wishlist. */
export const moveDnfToWishlist = mutation({
  args: { dnfItemId: v.id("dnfItems") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const dnfItem = await ctx.db.get("dnfItems", args.dnfItemId);
    if (!dnfItem) throw new Error("Item not found");
    if (dnfItem.userId !== userId) throw new Error("Not authorized");

    const newId = await ctx.db.insert("wishlistItems", {
      userId,
      title: dnfItem.title,
      type: dnfItem.type,
      dateAdded: dnfItem.wishlistedAt ?? Date.now(),
      startedAt: dnfItem.startedAt,
      creator: dnfItem.creator,
      notes: dnfItem.notes,
      notesSpoiler: dnfItem.notesSpoiler,
      releaseYear: dnfItem.releaseYear,
      posterUrl: dnfItem.posterUrl,
      tags: dnfItem.tags,
      catalogId: dnfItem.catalogId,
    });
    await migrateListItems(ctx, userId, args.dnfItemId, "wishlist", newId);
    await ctx.db.delete("dnfItems", args.dnfItemId);
    return newId;
  },
});
