import { ConvexError, v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { itemStatusValidator } from "./listHelpers";
import { normalizeStoredRating, type ActiveRatingSystem } from "./ratingHelpers";

/** Returns all custom lists owned by the signed-in user, hydrated with their items. */
export const getLists = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];

    const [lists, allListItems, library, currently, wishlist, dnf] = await Promise.all([
      ctx.db.query("lists").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
      ctx.db.query("listItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
      ctx.db.query("mediaEntries").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
      ctx.db.query("currentlyItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
      ctx.db.query("wishlistItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
      ctx.db.query("dnfItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
    ]);

    const itemMap = new Map<
      string,
      {
        status: "library" | "currently" | "wishlist" | "dnf";
        title: string;
        type: "movie" | "book" | "tvshow" | "videogame" | "boardgame";
        creator?: string;
        posterUrl?: string;
        activityDate: number;
        headRating?: number;
        heartRating?: number;
        rating?: number;
        ratingSystem?: ActiveRatingSystem;
      }
    >();

    for (const e of library) {
      const normalized = normalizeStoredRating(e.rating, e.ratingSystem);
      itemMap.set(e._id, {
        status: "library",
        title: e.title,
        type: e.type,
        creator: e.creator,
        posterUrl: e.posterUrl,
        activityDate: e.dateWatched,
        headRating: e.headRating,
        heartRating: e.heartRating,
        rating: normalized.rating,
        ratingSystem: normalized.ratingSystem,
      });
    }
    for (const c of currently) {
      itemMap.set(c._id, {
        status: "currently",
        title: c.title,
        type: c.type,
        creator: c.creator,
        posterUrl: c.posterUrl,
        activityDate: c.dateStarted,
      });
    }
    for (const w of wishlist) {
      itemMap.set(w._id, {
        status: "wishlist",
        title: w.title,
        type: w.type,
        creator: w.creator,
        posterUrl: w.posterUrl,
        activityDate: w.dateAdded,
      });
    }
    for (const d of dnf) {
      itemMap.set(d._id, {
        status: "dnf",
        title: d.title,
        type: d.type,
        creator: d.creator,
        posterUrl: d.posterUrl,
        activityDate: d.dateDropped,
      });
    }

    const itemsByList = new Map<string, typeof allListItems>();
    for (const li of allListItems) {
      const arr = itemsByList.get(li.listId) ?? [];
      arr.push(li);
      itemsByList.set(li.listId, arr);
    }

    return lists
      .slice()
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((list) => {
        const rawItems = (itemsByList.get(list._id) ?? [])
          .slice()
          .sort((a, b) => a.position - b.position || a.addedAt - b.addedAt);

        const items = rawItems
          .map((li) => {
            const resolved = itemMap.get(li.itemId);
            if (!resolved) return null;
            return {
              listItemId: li._id,
              listId: li.listId,
              itemId: li.itemId,
              itemStatus: resolved.status,
              position: li.position,
              note: li.note,
              addedAt: li.addedAt,
              title: resolved.title,
              type: resolved.type,
              creator: resolved.creator,
              posterUrl: resolved.posterUrl,
              activityDate: resolved.activityDate,
              headRating: resolved.headRating,
              heartRating: resolved.heartRating,
              rating: resolved.rating,
              ratingSystem: resolved.ratingSystem,
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);

        return {
          _id: list._id,
          name: list.name,
          description: list.description,
          isRanked: list.isRanked,
          createdAt: list.createdAt,
          updatedAt: list.updatedAt,
          items,
        };
      });
  },
});

/** Lightweight query returning user's lists and membership links for a single item (used in detail modal). */
export const getListsForItem = query({
  args: { itemId: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return { lists: [], memberListIds: [] as string[] };

    const [lists, memberships] = await Promise.all([
      ctx.db.query("lists").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
      ctx.db
        .query("listItems")
        .withIndex("by_user_and_item", (q) => q.eq("userId", userId).eq("itemId", args.itemId))
        .collect(),
    ]);

    return {
      lists: lists
        .slice()
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((l) => ({
          _id: l._id,
          name: l.name,
          isRanked: l.isRanked,
        })),
      memberListIds: memberships.map((m) => m.listId),
    };
  },
});

export const createList = mutation({
  args: {
    name: v.string(),
    description: v.optional(v.string()),
    isRanked: v.boolean(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const name = args.name.trim();
    if (!name) throw new ConvexError("List name is required.");
    if (name.length > 80) throw new ConvexError("List name must be 80 characters or fewer.");

    const now = Date.now();
    return await ctx.db.insert("lists", {
      userId,
      name,
      description: args.description?.trim() || undefined,
      isRanked: args.isRanked,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const updateList = mutation({
  args: {
    id: v.id("lists"),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    isRanked: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const list = await ctx.db.get("lists", args.id);
    if (!list) throw new ConvexError("List not found.");
    if (list.userId !== userId) throw new Error("Not authorized");

    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    if (args.name !== undefined) {
      const trimmed = args.name.trim();
      if (!trimmed) throw new ConvexError("List name is required.");
      if (trimmed.length > 80) throw new ConvexError("List name must be 80 characters or fewer.");
      patch.name = trimmed;
    }
    if (args.description !== undefined) {
      patch.description = args.description.trim() || undefined;
    }
    if (args.isRanked !== undefined) {
      patch.isRanked = args.isRanked;
    }
    await ctx.db.patch("lists", args.id, patch);
  },
});

export const deleteList = mutation({
  args: { id: v.id("lists") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const list = await ctx.db.get("lists", args.id);
    if (!list) throw new ConvexError("List not found.");
    if (list.userId !== userId) throw new Error("Not authorized");

    const rows = await ctx.db
      .query("listItems")
      .withIndex("by_list", (q) => q.eq("listId", args.id))
      .collect();
    for (const r of rows) {
      await ctx.db.delete("listItems", r._id);
    }
    await ctx.db.delete("lists", args.id);
  },
});

export const addItemToList = mutation({
  args: {
    listId: v.id("lists"),
    itemStatus: itemStatusValidator,
    itemId: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");

    const list = await ctx.db.get("lists", args.listId);
    if (!list) throw new ConvexError("List not found.");
    if (list.userId !== userId) throw new Error("Not authorized");

    // Verify the referenced item actually exists and belongs to this user
    let verifiedItemId: string;
    if (args.itemStatus === "library") {
      const id = ctx.db.normalizeId("mediaEntries", args.itemId);
      const doc = id ? await ctx.db.get("mediaEntries", id) : null;
      if (!doc) throw new ConvexError("Item not found.");
      if (doc.userId !== userId) throw new Error("Not authorized");
      verifiedItemId = doc._id;
    } else if (args.itemStatus === "currently") {
      const id = ctx.db.normalizeId("currentlyItems", args.itemId);
      const doc = id ? await ctx.db.get("currentlyItems", id) : null;
      if (!doc) throw new ConvexError("Item not found.");
      if (doc.userId !== userId) throw new Error("Not authorized");
      verifiedItemId = doc._id;
    } else if (args.itemStatus === "wishlist") {
      const id = ctx.db.normalizeId("wishlistItems", args.itemId);
      const doc = id ? await ctx.db.get("wishlistItems", id) : null;
      if (!doc) throw new ConvexError("Item not found.");
      if (doc.userId !== userId) throw new Error("Not authorized");
      verifiedItemId = doc._id;
    } else {
      const id = ctx.db.normalizeId("dnfItems", args.itemId);
      const doc = id ? await ctx.db.get("dnfItems", id) : null;
      if (!doc) throw new ConvexError("Item not found.");
      if (doc.userId !== userId) throw new Error("Not authorized");
      verifiedItemId = doc._id;
    }

    const existing = await ctx.db
      .query("listItems")
      .withIndex("by_list", (q) => q.eq("listId", args.listId))
      .collect();

    if (existing.some((r) => r.itemId === verifiedItemId)) {
      return null;
    }

    const maxPos = existing.reduce((max, r) => Math.max(max, r.position), -1);
    const id = await ctx.db.insert("listItems", {
      userId,
      listId: args.listId,
      itemStatus: args.itemStatus,
      itemId: verifiedItemId,
      position: maxPos + 1,
      note: args.note?.trim() || undefined,
      addedAt: Date.now(),
    });
    await ctx.db.patch("lists", args.listId, { updatedAt: Date.now() });
    return id;
  },
});

export const removeItemFromList = mutation({
  args: {
    listId: v.id("lists"),
    itemId: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const list = await ctx.db.get("lists", args.listId);
    if (!list || list.userId !== userId) throw new Error("Not authorized");

    const rows = await ctx.db
      .query("listItems")
      .withIndex("by_list", (q) => q.eq("listId", args.listId))
      .collect();
    const target = rows.find((r) => r.itemId === args.itemId);
    if (target) {
      await ctx.db.delete("listItems", target._id);
      await ctx.db.patch("lists", args.listId, { updatedAt: Date.now() });
    }
  },
});

export const reorderListItems = mutation({
  args: {
    listId: v.id("lists"),
    orderedListItemIds: v.array(v.id("listItems")),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const list = await ctx.db.get("lists", args.listId);
    if (!list || list.userId !== userId) throw new Error("Not authorized");

    const rows = await ctx.db
      .query("listItems")
      .withIndex("by_list", (q) => q.eq("listId", args.listId))
      .collect();
    const allowed = new Set(rows.map((r) => r._id));

    for (let i = 0; i < args.orderedListItemIds.length; i++) {
      const id = args.orderedListItemIds[i];
      if (!allowed.has(id)) continue;
      await ctx.db.patch("listItems", id, { position: i });
    }
    await ctx.db.patch("lists", args.listId, { updatedAt: Date.now() });
  },
});

export const updateListItemNote = mutation({
  args: {
    listItemId: v.id("listItems"),
    note: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const row = await ctx.db.get("listItems", args.listItemId);
    if (!row || row.userId !== userId) throw new Error("Not authorized");
    await ctx.db.patch("listItems", args.listItemId, {
      note: args.note.trim() || undefined,
    });
    await ctx.db.patch("lists", row.listId, { updatedAt: Date.now() });
  },
});
