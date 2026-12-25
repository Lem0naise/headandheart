import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { normalizeReleaseYear, validateMediaFields } from "./validation";
import {
  catalogIdValidator,
  mediaTypeValidator,
  normalizeTags,
  nullableCatalogIdValidator,
  nullableReleaseYearValidator,
  removeListItemsForItem,
  validateCatalogRef,
} from "./listHelpers";

// Add a new wishlist item
export const addWishlistItem = mutation({
  args: {
    title: v.string(),
    type: mediaTypeValidator,
    dateAdded: v.number(),
    creator: v.optional(v.string()),
    notes: v.optional(v.string()),
    notesSpoiler: v.optional(v.boolean()),
    releaseYear: v.optional(v.number()),
    posterUrl: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    catalogId: v.optional(catalogIdValidator),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Not authenticated");
    }

    validateMediaFields(args);
    const catalogId = await validateCatalogRef(ctx, args.catalogId, args.type);
    return await ctx.db.insert("wishlistItems", {
      userId,
      title: args.title,
      type: args.type,
      dateAdded: args.dateAdded,
      creator: args.creator,
      notes: args.notes,
      notesSpoiler: args.notesSpoiler === true ? true : undefined,
      releaseYear: normalizeReleaseYear(args.releaseYear),
      posterUrl: args.posterUrl,
      tags: normalizeTags(args.tags),
      catalogId,
    });
  },
});

// Get wishlist items for current user
export const getWishlistItems = query({
  args: {
    typeFilter: v.optional(mediaTypeValidator),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return [];
    }

    if (args.typeFilter) {
      const type = args.typeFilter;
      return await ctx.db
        .query("wishlistItems")
        .withIndex("by_user_and_type", (q) =>
          q.eq("userId", userId).eq("type", type)
        )
        .collect();
    }

    return await ctx.db
      .query("wishlistItems")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
  },
});

// Update a wishlist item
export const updateWishlistItem = mutation({
  args: {
    id: v.id("wishlistItems"),
    title: v.optional(v.string()),
    type: v.optional(mediaTypeValidator),
    dateAdded: v.optional(v.number()),
    creator: v.optional(v.string()),
    notes: v.optional(v.string()),
    notesSpoiler: v.optional(v.boolean()),
    releaseYear: nullableReleaseYearValidator,
    posterUrl: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    catalogId: nullableCatalogIdValidator,
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Not authenticated");
    }

    const item = await ctx.db.get("wishlistItems", args.id);
    if (!item) {
      throw new Error("Item not found");
    }
    if (item.userId !== userId) {
      throw new Error("Not authorized to update this item");
    }

    validateMediaFields(args);
    const updates: Partial<typeof item> = {};
    if (args.title !== undefined) updates.title = args.title;
    if (args.type !== undefined) updates.type = args.type;
    if (args.dateAdded !== undefined) updates.dateAdded = args.dateAdded;
    if (args.creator !== undefined) updates.creator = args.creator || undefined;
    if (args.notes !== undefined) updates.notes = args.notes || undefined;
    if (args.notesSpoiler !== undefined) updates.notesSpoiler = args.notesSpoiler ? true : undefined;
    if (args.releaseYear !== undefined) updates.releaseYear = normalizeReleaseYear(args.releaseYear);
    if (args.posterUrl !== undefined) updates.posterUrl = args.posterUrl;
    if (args.tags !== undefined) updates.tags = normalizeTags(args.tags);
    if (args.catalogId !== undefined) {
      const effectiveType = args.type ?? item.type;
      updates.catalogId = await validateCatalogRef(ctx, args.catalogId, effectiveType);
    } else if (args.type !== undefined && args.type !== item.type) {
      updates.catalogId = undefined;
    }

    await ctx.db.patch("wishlistItems", args.id, updates);
  },
});

// Delete a wishlist item
export const deleteWishlistItem = mutation({
  args: { id: v.id("wishlistItems") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Not authenticated");
    }

    const item = await ctx.db.get("wishlistItems", args.id);
    if (!item) {
      throw new Error("Item not found");
    }
    if (item.userId !== userId) {
      throw new Error("Not authorized to delete this item");
    }

    await removeListItemsForItem(ctx, userId, args.id);
    await ctx.db.delete("wishlistItems", args.id);
  },
});

export const bulkAddWishlistItems = mutation({
  args: {
    items: v.array(v.object({
      title: v.string(),
      type: mediaTypeValidator,
      dateAdded: v.number(),
      notes: v.optional(v.string()),
      notesSpoiler: v.optional(v.boolean()),
      releaseYear: v.optional(v.number()),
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
        ctx.db.insert("wishlistItems", {
          userId,
          title: item.title,
          type: item.type,
          dateAdded: item.dateAdded,
          notes: item.notes,
          notesSpoiler: item.notesSpoiler === true ? true : undefined,
          releaseYear: normalizeReleaseYear(item.releaseYear),
          posterUrl: item.posterUrl,
          catalogId: catalogIds[index],
        })
      )
    );
  },
});
