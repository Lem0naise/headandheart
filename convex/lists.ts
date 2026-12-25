import { ConvexError, v } from "convex/values";
import { query, mutation, type QueryCtx, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  itemStatusValidator,
  listVisibilityValidator,
  mediaTypeValidator,
  canViewList,
  type ItemStatus,
} from "./listHelpers";
import { normalizeUsername } from "./users";
import { normalizeStoredRating, type ActiveRatingSystem } from "./ratingHelpers";
import { validateMediaFields } from "./validation";

type ListStatus = "library" | "currently" | "wishlist" | "dnf";

type ResolvedListItem = {
  status: ListStatus;
  title: string;
  type: "movie" | "book" | "tvshow" | "videogame" | "boardgame";
  creator?: string;
  posterUrl?: string;
  activityDate: number;
  headRating?: number;
  heartRating?: number;
  rating?: number;
  ratingSystem?: ActiveRatingSystem;
};

const LIST_STATUS_ORDER: ListStatus[] = ["library", "currently", "wishlist", "dnf"];

async function resolveListItemInStatus(
  ctx: QueryCtx,
  userId: Id<"users">,
  status: ListStatus,
  itemId: string
): Promise<ResolvedListItem | null> {
  if (status === "library") {
    const id = ctx.db.normalizeId("mediaEntries", itemId);
    const doc = id ? await ctx.db.get("mediaEntries", id) : null;
    if (!doc || doc.userId !== userId) return null;
    const normalized = normalizeStoredRating(doc.rating, doc.ratingSystem);
    return {
      status: "library",
      title: doc.title,
      type: doc.type,
      creator: doc.creator,
      posterUrl: doc.posterUrl,
      activityDate: doc.dateWatched,
      headRating: doc.headRating,
      heartRating: doc.heartRating,
      rating: normalized.rating,
      ratingSystem: normalized.ratingSystem,
    };
  }
  if (status === "currently") {
    const id = ctx.db.normalizeId("currentlyItems", itemId);
    const doc = id ? await ctx.db.get("currentlyItems", id) : null;
    if (!doc || doc.userId !== userId) return null;
    return {
      status: "currently",
      title: doc.title,
      type: doc.type,
      creator: doc.creator,
      posterUrl: doc.posterUrl,
      activityDate: doc.dateStarted,
    };
  }
  if (status === "wishlist") {
    const id = ctx.db.normalizeId("wishlistItems", itemId);
    const doc = id ? await ctx.db.get("wishlistItems", id) : null;
    if (!doc || doc.userId !== userId) return null;
    return {
      status: "wishlist",
      title: doc.title,
      type: doc.type,
      creator: doc.creator,
      posterUrl: doc.posterUrl,
      activityDate: doc.dateAdded,
    };
  }
  const id = ctx.db.normalizeId("dnfItems", itemId);
  const doc = id ? await ctx.db.get("dnfItems", id) : null;
  if (!doc || doc.userId !== userId) return null;
  return {
    status: "dnf",
    title: doc.title,
    type: doc.type,
    creator: doc.creator,
    posterUrl: doc.posterUrl,
    activityDate: doc.dateDropped,
  };
}

/**
 * Resolves only the journal documents referenced by list memberships. Falls
 * back to the other status tables only for legacy/corrupt memberships whose
 * recorded status is stale, preserving the previous full-journal behavior.
 */
async function resolveOwnedListItem(
  ctx: QueryCtx,
  userId: Id<"users">,
  status: ListStatus,
  itemId: string
): Promise<ResolvedListItem | null> {
  const declared = await resolveListItemInStatus(ctx, userId, status, itemId);
  if (declared) return declared;
  for (const fallback of LIST_STATUS_ORDER) {
    if (fallback === status) continue;
    const resolved = await resolveListItemInStatus(ctx, userId, fallback, itemId);
    if (resolved) return resolved;
  }
  return null;
}

async function loadListsAndMemberships(ctx: QueryCtx, userId: Id<"users">) {
  const [lists, allListItems] = await Promise.all([
    ctx.db.query("lists").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
    ctx.db.query("listItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
  ]);
  const sortedLists = lists.slice().sort((a, b) => b.updatedAt - a.updatedAt);
  const listIds = new Set(sortedLists.map((list) => list._id));
  const itemsByList = new Map<string, typeof allListItems>();
  for (const listItem of allListItems) {
    if (!listIds.has(listItem.listId)) continue;
    const arr = itemsByList.get(listItem.listId) ?? [];
    arr.push(listItem);
    itemsByList.set(listItem.listId, arr);
  }
  for (const rows of itemsByList.values()) {
    rows.sort((a, b) => a.position - b.position || a.addedAt - b.addedAt);
  }
  return { sortedLists, itemsByList };
}

/**
 * Returns all custom lists owned by the signed-in user, hydrated with their
 * items. Only journal documents referenced by list memberships are read, so
 * query cost scales with list size rather than the entire journal.
 */
export const getLists = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];

    const { sortedLists, itemsByList } = await loadListsAndMemberships(ctx, userId);

    // Resolve each referenced journal item once via targeted id reads.
    const uniqueRefs = new Map<string, ListStatus>();
    for (const rows of itemsByList.values()) {
      for (const listItem of rows) {
        if (!uniqueRefs.has(listItem.itemId)) {
          uniqueRefs.set(listItem.itemId, listItem.itemStatus);
        }
      }
    }
    const resolvedEntries = await Promise.all(
      [...uniqueRefs].map(async ([itemId, status]) => {
        const resolved = await resolveOwnedListItem(ctx, userId, status, itemId);
        return [itemId, resolved] as const;
      })
    );
    const itemMap = new Map(resolvedEntries);

    return sortedLists.map((list) => {
      const rawItems = itemsByList.get(list._id) ?? [];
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
        showUsername: list.showUsername ?? true,
        createdAt: list.createdAt,
        updatedAt: list.updatedAt,
        items,
      };
    });
  },
});

/**
 * Lightweight list/membership structure for clients that already have their
 * workspace loaded (used to hydrate list items locally without re-reading the
 * journal in this query). Exposes no journal fields beyond membership metadata.
 */
export const getListsStructure = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];

    const { sortedLists, itemsByList } = await loadListsAndMemberships(ctx, userId);

    return sortedLists.map((list) => ({
      _id: list._id,
      name: list.name,
      description: list.description,
      isRanked: list.isRanked,
      visibility: list.visibility ?? "private",
      showUsername: list.showUsername ?? true,
      createdAt: list.createdAt,
      updatedAt: list.updatedAt,
      items: (itemsByList.get(list._id) ?? []).map((li) => ({
        listItemId: li._id,
        listId: li.listId,
        itemId: li.itemId,
        itemStatus: li.itemStatus,
        position: li.position,
        note: li.note,
        addedAt: li.addedAt,
      })),
    }));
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
    showUsername: v.optional(v.boolean()),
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
      showUsername: args.showUsername ?? true,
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
    showUsername: v.optional(v.boolean()),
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
    if (args.showUsername !== undefined) {
      patch.showUsername = args.showUsername;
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

export const ownsList = query({
  args: { listId: v.string() },
  handler: async (ctx, { listId }) => {
    const userId = await getAuthUserId(ctx);
    const id = ctx.db.normalizeId("lists", listId);
    return Boolean(userId && id && (await ctx.db.get("lists", id))?.userId === userId);
  },
});

async function verifyListItem(ctx: MutationCtx, userId: Id<"users">, args: { itemStatus: ItemStatus; itemId: string }) {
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

    return verifiedItemId;
}

export const addItemsToList = mutation({
  args: {
    listId: v.id("lists"),
    items: v.array(v.object({ itemStatus: itemStatusValidator, itemId: v.string() })),
  },
  handler: async (ctx, { listId, items }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId || (await ctx.db.get("lists", listId))?.userId !== userId) throw new Error("Not authorized");
    if (!items.length || items.length > 100) throw new ConvexError("Choose between 1 and 100 entries.");
    const rows = await ctx.db.query("listItems").withIndex("by_list", q => q.eq("listId", listId)).collect();
    const seen = new Set(rows.map(row => row.itemId));
    let position = rows.reduce((max, row) => Math.max(max, row.position), -1);
    const ids = await Promise.all(items.map(item => verifyListItem(ctx, userId, item)));
    const now = Date.now();
    let added = 0;
    const writes: Promise<unknown>[] = [];
    for (const [index, itemId] of ids.entries()) {
      if (seen.has(itemId)) continue;
      seen.add(itemId);
      writes.push(ctx.db.insert("listItems", { userId, listId, itemId, itemStatus: items[index].itemStatus,
        position: ++position, addedAt: now }));
      added++;
    }
    if (writes.length > 0) await Promise.all(writes);
    if (added) await ctx.db.patch("lists", listId, { updatedAt: now });
    return { added, skipped: items.length - added };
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

    const verifiedItemId = await verifyListItem(ctx, userId, args);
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

    if (args.orderedListItemIds.length !== rows.length ||
        new Set(args.orderedListItemIds).size !== rows.length ||
        args.orderedListItemIds.some(id => !allowed.has(id))) {
      throw new ConvexError("List contents changed. Check the order and try again.");
    }
    await Promise.all(
      args.orderedListItemIds.map((id, i) => ctx.db.patch("listItems", id, { position: i }))
    );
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
  catalogId?: Id<"catalog">;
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
    catalogId?: Id<"catalog">;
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
    catalogId: doc.catalogId,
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
      .filter((list) => list.showUsername !== false && canViewList(list.visibility, isOwner, isFriend))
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

    const showUsername = list.showUsername !== false;
    const [rows, settings] = await Promise.all([
      ctx.db
        .query("listItems")
        .withIndex("by_list", (q) => q.eq("listId", normalizedId))
        .collect(),
      showUsername
        ? ctx.db
            .query("userSettings")
            .withIndex("by_user", (q) => q.eq("userId", list.userId))
            .first()
        : Promise.resolve(null),
    ]);

    const ordered = rows
      .filter((row) => row.userId === list.userId)
      .sort((a, b) => a.position - b.position || a.addedAt - b.addedAt);
    const items = (
      await Promise.all(
        ordered.map(async (row) => {
          const item = await resolveSharedListItem(
            ctx,
            list.userId,
            row.itemStatus,
            row.itemId
          );
          if (!item) return null;
          return { membershipId: row._id, ...item };
        })
      )
    ).filter((x): x is NonNullable<typeof x> => x !== null);

    return {
      _id: list._id,
      name: list.name,
      description: list.description,
      isRanked: list.isRanked,
      visibility: list.visibility ?? "private",
      username: showUsername ? settings?.username : undefined,
      items,
    };
  },
});

function normalizeTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Resolves a shared-list save source, rechecking that the caller may still see
 * the list, that the membership row belongs to the list owner, and that the
 * referenced item still exists and belongs to the owner. Only public display
 * metadata (plus the optional verified catalog reference) is returned — never
 * the owner's journal IDs, notes, ratings, or tags.
 */
async function resolveListSource(
  ctx: MutationCtx,
  viewerId: Id<"users">,
  listIdArg: string,
  membershipIdArg: string,
  expectedTitle?: string
): Promise<SharedListItem> {
  const listId = ctx.db.normalizeId("lists", listIdArg);
  if (!listId) throw new ConvexError("List not found.");
  const list = await ctx.db.get("lists", listId);
  if (!list) throw new ConvexError("List not found.");

  const isOwner = viewerId === list.userId;
  const isFriend = Boolean(
    list.visibility === "friends" &&
      !isOwner &&
      (await areFriends(ctx, viewerId, list.userId))
  );
  if (!canViewList(list.visibility, isOwner, isFriend)) {
    throw new Error("Not authorized");
  }

  const membershipId = ctx.db.normalizeId("listItems", membershipIdArg);
  if (!membershipId) throw new ConvexError("List item not found.");
  const row = await ctx.db.get("listItems", membershipId);
  if (!row || row.listId !== listId || row.userId !== list.userId) {
    throw new ConvexError("List item not found.");
  }

  const item = await resolveSharedListItem(ctx, list.userId, row.itemStatus, row.itemId);
  if (!item) throw new ConvexError("List item not found.");

  if (expectedTitle !== undefined && item.title !== expectedTitle) {
    throw new ConvexError("This item changed.");
  }

  return item;
}

/** Resolves a catalog-only save source from a verified catalog document. */
async function resolveCatalogSource(
  ctx: MutationCtx,
  catalogIdArg: string
): Promise<SharedListItem> {
  const catalogId = ctx.db.normalizeId("catalog", catalogIdArg);
  if (!catalogId) throw new ConvexError("Catalog entry not found.");
  const doc = await ctx.db.get("catalog", catalogId);
  if (!doc) throw new ConvexError("Catalog entry not found.");
  return {
    title: doc.title,
    type: doc.type,
    creator: doc.creator,
    posterUrl: doc.posterUrl,
    catalogId: doc._id,
  };
}

type ViewerItem = {
  _id: string;
  title: string;
  catalogId?: Id<"catalog">;
};

type ViewerDuplicate =
  | { kind: "match"; status: ItemStatus; id: string }
  | { kind: "ambiguous"; id: string };

/**
 * Searches the viewer's four status collections for an item already matching
 * `source`. A matching verified catalog reference is authoritative; otherwise a
 * same normalized title + type is reported as an `ambiguous` candidate (unless
 * the existing item is verified to be a different work via a conflicting
 * catalog reference).
 */
async function findViewerDuplicate(
  ctx: MutationCtx,
  viewerId: Id<"users">,
  source: SharedListItem,
  membershipId?: string
): Promise<ViewerDuplicate | null> {
  // Fast path: a verified catalog link is authoritative and can be found with
  // targeted per-status index lookups instead of reading every typed entry.
  if (source.catalogId) {
    const [wishlistMatch, currentlyMatch, dnfMatch, libraryMatch] = await Promise.all([
      ctx.db
        .query("wishlistItems")
        .withIndex("by_user_and_catalog", (q) =>
          q.eq("userId", viewerId).eq("catalogId", source.catalogId)
        )
        .first(),
      ctx.db
        .query("currentlyItems")
        .withIndex("by_user_and_catalog", (q) =>
          q.eq("userId", viewerId).eq("catalogId", source.catalogId)
        )
        .first(),
      ctx.db
        .query("dnfItems")
        .withIndex("by_user_and_catalog", (q) =>
          q.eq("userId", viewerId).eq("catalogId", source.catalogId)
        )
        .first(),
      ctx.db
        .query("mediaEntries")
        .withIndex("by_catalog_and_user", (q) =>
          q.eq("catalogId", source.catalogId).eq("userId", viewerId)
        )
        .first(),
    ]);
    const order: ItemStatus[] = ["wishlist", "currently", "dnf", "library"];
    const found = [
      wishlistMatch,
      currentlyMatch,
      dnfMatch,
      libraryMatch && libraryMatch.type === source.type ? libraryMatch : null,
    ];
    for (let i = 0; i < order.length; i++) {
      const match = found[i];
      if (match) return { kind: "match", status: order[i], id: match._id };
    }
  }

  const [wishlist, currently, dnf, library] = await Promise.all([
    ctx.db
      .query("wishlistItems")
      .withIndex("by_user_and_type", (q) => q.eq("userId", viewerId).eq("type", source.type))
      .collect(),
    ctx.db
      .query("currentlyItems")
      .withIndex("by_user_and_type", (q) => q.eq("userId", viewerId).eq("type", source.type))
      .collect(),
    ctx.db
      .query("dnfItems")
      .withIndex("by_user_and_type", (q) => q.eq("userId", viewerId).eq("type", source.type))
      .collect(),
    ctx.db
      .query("mediaEntries")
      .withIndex("by_user_and_type", (q) => q.eq("userId", viewerId).eq("type", source.type))
      .collect(),
  ]);

  // A repeat click on the same manual recommendation is safe even after
  // the viewer explicitly chose to keep a separate same-title work.
  if (membershipId && !source.catalogId) {
    const saved = wishlist.find(row => row.savedFromMembership === membershipId &&
      !row.catalogId && row.title === source.title && row.creator === source.creator);
    if (saved) return { kind: "match", status: "wishlist", id: saved._id };
  }

  const byStatus: Record<ItemStatus, ViewerItem[]> = {
    wishlist,
    currently,
    dnf,
    library,
  };
  const order: ItemStatus[] = ["wishlist", "currently", "dnf", "library"];

  // A shared verified catalog reference is proof of the same work.
  if (source.catalogId) {
    for (const status of order) {
      const match = byStatus[status].find((i) => i.catalogId === source.catalogId);
      if (match) return { kind: "match", status, id: match._id };
    }
  }

  // Otherwise a same normalized title + type is only a candidate.
  const title = normalizeTitle(source.title);
  for (const status of order) {
    for (const item of byStatus[status]) {
      if (normalizeTitle(item.title) !== title) continue;
      if (source.catalogId && item.catalogId && item.catalogId !== source.catalogId) {
        continue; // verified to be a different work
      }
      return { kind: "ambiguous", id: item._id };
    }
  }

  return null;
}

/**
 * Saves a shared list item or a verified catalog entry into the signed-in
 * viewer's wishlist. Rechecks the source's visibility, ownership and current
 * title for list sources, then transactionally prevents duplicates across the
 * viewer's four status collections. Returns the viewer's item (new or
 * existing) plus its status; `ambiguous` flags a same-title, unlinked
 * collision that `allowSeparate` may override.
 */
export const saveRecommendation = mutation({
  args: {
    listId: v.optional(v.string()),
    membershipId: v.optional(v.string()),
    catalogId: v.optional(v.string()),
    title: v.optional(v.string()),
    type: v.optional(mediaTypeValidator),
    creator: v.optional(v.string()),
    posterUrl: v.optional(v.string()),
    expectedTitle: v.optional(v.string()),
    allowSeparate: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const viewerId = await getAuthUserId(ctx);
    if (!viewerId) throw new Error("Not authenticated");

    let source: SharedListItem;
    if (args.listId !== undefined && args.membershipId !== undefined) {
      source = await resolveListSource(
        ctx,
        viewerId,
        args.listId,
        args.membershipId,
        args.expectedTitle
      );
    } else if (args.catalogId !== undefined) {
      source = await resolveCatalogSource(ctx, args.catalogId);
    } else if (args.title !== undefined && args.type !== undefined) {
      validateMediaFields({
        title: args.title,
        creator: args.creator,
        posterUrl: args.posterUrl,
      });
      source = {
        title: args.title.trim(),
        type: args.type,
        creator: args.creator,
        posterUrl: args.posterUrl,
      };
    } else {
      throw new ConvexError("Nothing to save.");
    }

    const existing = await findViewerDuplicate(ctx, viewerId, source, args.membershipId);
    if (existing) {
      if (existing.kind === "match") {
        return { status: existing.status, id: existing.id };
      }
      if (!args.allowSeparate) {
        return { status: "ambiguous" as const, id: existing.id };
      }
      // allowSeparate → fall through and save a distinct work.
    }

    const id = await ctx.db.insert("wishlistItems", {
      userId: viewerId,
      title: source.title,
      type: source.type,
      dateAdded: Date.now(),
      creator: source.creator,
      posterUrl: source.posterUrl,
      catalogId: source.catalogId,
      savedFromMembership: !source.catalogId && args.membershipId
        ? ctx.db.normalizeId("listItems", args.membershipId) ?? undefined : undefined,
    });
    return { status: "added" as const, id };
  },
});
