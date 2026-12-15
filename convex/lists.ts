import { ConvexError, v } from "convex/values";
import { query, mutation, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  itemStatusValidator,
  listVisibilityValidator,
  canViewList,
  type ItemStatus,
} from "./listHelpers";
import { normalizeUsername } from "./users";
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
          visibility: list.visibility ?? "private",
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
          visibility: l.visibility ?? "private",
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
    visibility: v.optional(listVisibilityValidator),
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
      visibility: args.visibility ?? "private",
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
    visibility: v.optional(listVisibilityValidator),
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
    if (args.visibility !== undefined) {
      patch.visibility = args.visibility;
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

/** True when `a` and `b` share an accepted friendship (in either direction). */
async function areFriends(
  ctx: QueryCtx,
  a: Id<"users">,
  b: Id<"users">
): Promise<boolean> {
  const [outgoing, incoming] = await Promise.all([
    ctx.db
      .query("friendships")
      .withIndex("by_pair", (q) => q.eq("requesterId", a).eq("addresseeId", b))
      .first(),
    ctx.db
      .query("friendships")
      .withIndex("by_pair", (q) => q.eq("requesterId", b).eq("addresseeId", a))
      .first(),
  ]);
  return outgoing?.status === "accepted" || incoming?.status === "accepted";
}

type SharedListItem = {
  title: string;
  type: "movie" | "book" | "tvshow" | "videogame" | "boardgame";
  creator?: string;
  posterUrl?: string;
};

/**
 * Resolves a single list membership row to its minimal public shape, verifying
 * the underlying item still exists and belongs to the list's owner before
 * exposing any of its fields.
 */
async function resolveSharedListItem(
  ctx: QueryCtx,
  ownerId: Id<"users">,
  status: ItemStatus,
  itemId: string
): Promise<SharedListItem | null> {
  let doc: {
    title: string;
    type: SharedListItem["type"];
    creator?: string;
    posterUrl?: string;
    userId: Id<"users">;
  } | null = null;

  if (status === "library") {
    const id = ctx.db.normalizeId("mediaEntries", itemId);
    doc = id ? await ctx.db.get("mediaEntries", id) : null;
  } else if (status === "currently") {
    const id = ctx.db.normalizeId("currentlyItems", itemId);
    doc = id ? await ctx.db.get("currentlyItems", id) : null;
  } else if (status === "wishlist") {
    const id = ctx.db.normalizeId("wishlistItems", itemId);
    doc = id ? await ctx.db.get("wishlistItems", id) : null;
  } else {
    const id = ctx.db.normalizeId("dnfItems", itemId);
    doc = id ? await ctx.db.get("dnfItems", id) : null;
  }

  if (!doc || doc.userId !== ownerId) return null;
  return {
    title: doc.title,
    type: doc.type,
    creator: doc.creator,
    posterUrl: doc.posterUrl,
  };
}

/**
 * Returns the list summaries visible to the caller (or a signed-out visitor)
 * for another user's profile, keyed by @username. Visibility follows each
 * list's own `visibility` (defaulting to "private"), independent of the
 * profile's overall privacy lock.
 */
export const getProfileLists = query({
  args: { username: v.string() },
  handler: async (ctx, args) => {
    const normalized = normalizeUsername(args.username);
    if (!normalized) return [];

    const [settings, viewerId] = await Promise.all([
      ctx.db
        .query("userSettings")
        .withIndex("by_username", (q) => q.eq("username", normalized))
        .first(),
      getAuthUserId(ctx),
    ]);
    if (!settings) return [];

    const isOwner = Boolean(viewerId && viewerId === settings.userId);
    const isFriend = Boolean(
      viewerId && !isOwner && (await areFriends(ctx, viewerId, settings.userId))
    );

    const lists = await ctx.db
      .query("lists")
      .withIndex("by_user", (q) => q.eq("userId", settings.userId))
      .collect();

    return lists
      .filter((list) => canViewList(list.visibility, isOwner, isFriend))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((list) => ({
        _id: list._id,
        name: list.name,
        description: list.description,
        isRanked: list.isRanked,
        visibility: list.visibility ?? "private",
      }));
  },
});

/**
 * Loads a single shared list by id for `/lists/:id` share links, enforcing the
 * same visibility rules as `getProfileLists`. Returns `null` when the list is
 * missing or the caller is not allowed to view it. Exposes only a minimal
 * summary and ordered, owner-verified items — never notes, statuses, ratings,
 * internal ids, or other user data.
 */
export const getSharedList = query({
  args: { listId: v.string() },
  handler: async (ctx, args) => {
    const normalizedId = ctx.db.normalizeId("lists", args.listId);
    if (!normalizedId) return null;
    const list = await ctx.db.get("lists", normalizedId);
    if (!list) return null;

    const viewerId = await getAuthUserId(ctx);
    const isOwner = Boolean(viewerId && viewerId === list.userId);
    const isFriend = Boolean(
      list.visibility === "friends" && viewerId && !isOwner && (await areFriends(ctx, viewerId, list.userId))
    );
    if (!canViewList(list.visibility, isOwner, isFriend)) return null;

    const [rows, settings] = await Promise.all([
      ctx.db
        .query("listItems")
        .withIndex("by_list", (q) => q.eq("listId", normalizedId))
        .collect(),
      ctx.db
        .query("userSettings")
        .withIndex("by_user", (q) => q.eq("userId", list.userId))
        .first(),
    ]);

    const ordered = rows
      .filter((row) => row.userId === list.userId)
      .sort((a, b) => a.position - b.position || a.addedAt - b.addedAt);
    const resolved = await Promise.all(ordered.map((row) =>
      resolveSharedListItem(ctx, list.userId, row.itemStatus, row.itemId)
    ));
    const items = resolved.filter((item): item is SharedListItem => item !== null);

    return {
      _id: list._id,
      name: list.name,
      description: list.description,
      isRanked: list.isRanked,
      visibility: list.visibility ?? "private",
      username: settings?.username,
      items,
    };
  },
});
