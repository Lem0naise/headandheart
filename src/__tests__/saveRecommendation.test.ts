import assert from "node:assert/strict";
import { test } from "node:test";
import { convexTest } from "convex-test";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";

async function setup() {
  const t = convexTest(schema, {
    "./_generated/api.js": () => import("../../convex/_generated/api"),
    "./lists.ts": () => import("../../convex/lists"),
  });
  const ids = await t.run(async (ctx) => {
    const owner = await ctx.db.insert("users", {});
    const visitor = await ctx.db.insert("users", {});
    await ctx.db.insert("userSettings", {
      userId: owner,
      username: "alex",
      ratingSystem: "head_heart",
      profilePrivacy: "private",
    });
    return { owner, visitor };
  });
  const owner = t.withIdentity({ subject: ids.owner });
  const visitor = t.withIdentity({ subject: ids.visitor });
  return { t, ids, owner, visitor };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/**
 * Creates a public (or given-visibility) list owned by `owner` with a single
 * `library` item, returning the opaque IDs a shared-list client would hold.
 */
async function seedSharedItem(
  s: Setup,
  opts: {
    title: string;
    type?: "movie" | "book" | "tvshow" | "videogame" | "boardgame";
    visibility?: "public" | "friends" | "private";
    creator?: string;
    posterUrl?: string;
    catalogId?: Id<"catalog">;
    notes?: string;
    tags?: string[];
  }
): Promise<{ listId: Id<"lists">; membershipId: Id<"listItems">; entryId: Id<"mediaEntries"> }> {
  const { t, ids, owner } = s;
  const listId = await owner.mutation(api.lists.createList, {
    name: "Recs",
    visibility: opts.visibility ?? "public",
    isRanked: false,
  });
  const entryId = await t.run((ctx) =>
    ctx.db.insert("mediaEntries", {
      userId: ids.owner,
      title: opts.title,
      type: opts.type ?? "movie",
      dateWatched: 1,
      ...(opts.creator !== undefined ? { creator: opts.creator } : {}),
      ...(opts.posterUrl !== undefined ? { posterUrl: opts.posterUrl } : {}),
      ...(opts.catalogId !== undefined ? { catalogId: opts.catalogId } : {}),
      ...(opts.notes !== undefined ? { notes: opts.notes } : {}),
      ...(opts.tags !== undefined ? { tags: opts.tags } : {}),
    })
  );
  const membershipId = await t.run((ctx) =>
    ctx.db.insert("listItems", {
      listId,
      userId: ids.owner,
      itemId: entryId,
      itemStatus: "library",
      position: 0,
      addedAt: 1,
      note: "hidden",
    })
  );
  return { listId, membershipId, entryId };
}

void test("saves a shared list item to the viewer's wishlist, copying only public metadata", async () => {
  const s = await setup();
  const { t, ids, visitor } = s;
  const catalogId = await t.run((ctx) =>
    ctx.db.insert("catalog", {
      type: "movie",
      providerId: "tmdb-123",
      title: "Dune",
      year: "2021",
      creator: "Denis Villeneuve",
      posterUrl: "https://example.com/dune.jpg",
      fetchedAt: 1,
    })
  );
  const { listId, membershipId } = await seedSharedItem(s, {
    title: "Dune",
    creator: "Denis Villeneuve",
    posterUrl: "https://example.com/dune.jpg",
    catalogId,
    notes: "private note",
    tags: ["secret"],
  });

  const res = await visitor.mutation(api.lists.saveRecommendation, {
    listId,
    membershipId,
    expectedTitle: "Dune",
  });
  assert.equal(res.status, "added");

  const saved = await t.run((ctx) => ctx.db.get("wishlistItems", res.id as Id<"wishlistItems">));
  assert.ok(saved);
  assert.equal(saved.userId, ids.visitor);
  assert.equal(saved.title, "Dune");
  assert.equal(saved.type, "movie");
  assert.equal(saved.creator, "Denis Villeneuve");
  assert.equal(saved.posterUrl, "https://example.com/dune.jpg");
  assert.equal(saved.catalogId, catalogId);
  // Private fields from the owner's entry are never copied.
  assert.equal(saved.notes, undefined);
  assert.equal(saved.tags, undefined);
});

void test("getSharedList exposes membershipId and catalogId without leaking the owner's journal id", async () => {
  const s = await setup();
  const { t, visitor } = s;
  const catalogId = await t.run((ctx) =>
    ctx.db.insert("catalog", {
      type: "movie",
      providerId: "tmdb-123",
      title: "Dune",
      fetchedAt: 1,
    })
  );
  const { listId, membershipId } = await seedSharedItem(s, {
    title: "Dune",
    creator: "Denis Villeneuve",
    catalogId,
  });

  const shared = await visitor.query(api.lists.getSharedList, { listId });
  assert.ok(shared);
  assert.equal(shared.items.length, 1);
  const item = shared.items[0];
  assert.equal(item.title, "Dune");
  assert.equal(item.membershipId, membershipId);
  assert.equal(item.catalogId, catalogId);
  assert.equal(item.creator, "Denis Villeneuve");
  assert.equal("itemId" in item, false);
  assert.equal("userId" in item, false);
  assert.equal("notes" in item, false);
});

void test("returns the existing status when the viewer already has the same catalog entry", async () => {
  const s = await setup();
  const { t, ids, visitor } = s;
  const catalogId = await t.run((ctx) =>
    ctx.db.insert("catalog", {
      type: "movie",
      providerId: "tmdb-123",
      title: "Dune",
      fetchedAt: 1,
    })
  );
  const { listId, membershipId } = await seedSharedItem(s, { title: "Dune", catalogId });
  const existingWishlistId = await t.run((ctx) =>
    ctx.db.insert("wishlistItems", {
      userId: ids.visitor,
      title: "Dune",
      type: "movie",
      dateAdded: 1,
      catalogId,
    })
  );

  const res = await visitor.mutation(api.lists.saveRecommendation, {
    listId,
    membershipId,
    expectedTitle: "Dune",
  });
  assert.equal(res.status, "wishlist");
  assert.equal(res.id, existingWishlistId);

  const count = await t.run((ctx) =>
    ctx.db
      .query("wishlistItems")
      .withIndex("by_user", (q) => q.eq("userId", ids.visitor))
      .collect()
      .then((rows) => rows.length)
  );
  assert.equal(count, 1);
});

void test("matches an already-logged title across statuses via the catalog reference", async () => {
  const s = await setup();
  const { t, ids, visitor } = s;
  const catalogId = await t.run((ctx) =>
    ctx.db.insert("catalog", {
      type: "movie",
      providerId: "tmdb-123",
      title: "Dune",
      fetchedAt: 1,
    })
  );
  const { listId, membershipId } = await seedSharedItem(s, { title: "Dune", catalogId });
  // The viewer logged it under a slightly different title, but the shared
  // catalog reference proves it is the same work.
  const libId = await t.run((ctx) =>
    ctx.db.insert("mediaEntries", {
      userId: ids.visitor,
      title: "Dune (2021)",
      type: "movie",
      dateWatched: 1,
      catalogId,
    })
  );

  const res = await visitor.mutation(api.lists.saveRecommendation, {
    listId,
    membershipId,
    expectedTitle: "Dune",
  });
  assert.equal(res.status, "library");
  assert.equal(res.id, libId);
});

void test("flags a same-title unlinked collision as ambiguous without inserting", async () => {
  const s = await setup();
  const { t, ids, visitor } = s;
  const { listId, membershipId } = await seedSharedItem(s, { title: "Solaris" });
  const existingWishlistId = await t.run((ctx) =>
    ctx.db.insert("wishlistItems", {
      userId: ids.visitor,
      title: "Solaris",
      type: "movie",
      dateAdded: 1,
    })
  );

  const res = await visitor.mutation(api.lists.saveRecommendation, {
    listId,
    membershipId,
    expectedTitle: "Solaris",
  });
  assert.equal(res.status, "ambiguous");
  assert.equal(res.id, existingWishlistId);

  const count = await t.run((ctx) =>
    ctx.db
      .query("wishlistItems")
      .withIndex("by_user", (q) => q.eq("userId", ids.visitor))
      .collect()
      .then((rows) => rows.length)
  );
  assert.equal(count, 1);
});

void test("allowSeparate saves a distinct work despite the collision", async () => {
  const s = await setup();
  const { t, ids, visitor } = s;
  const { listId, membershipId } = await seedSharedItem(s, { title: "Solaris" });
  await t.run((ctx) =>
    ctx.db.insert("wishlistItems", {
      userId: ids.visitor,
      title: "Solaris",
      type: "movie",
      dateAdded: 1,
    })
  );

  const res = await visitor.mutation(api.lists.saveRecommendation, {
    listId,
    membershipId,
    expectedTitle: "Solaris",
    allowSeparate: true,
  });
  assert.equal(res.status, "added");

  const count = await t.run((ctx) =>
    ctx.db
      .query("wishlistItems")
      .withIndex("by_user", (q) => q.eq("userId", ids.visitor))
      .collect()
      .then((rows) => rows.length)
  );
  assert.equal(count, 2);
});

void test("retrying a separate save returns the same item instead of duplicating", async () => {
  const s = await setup();
  const { t, ids, visitor } = s;
  const { listId, membershipId } = await seedSharedItem(s, { title: "Solaris" });
  await t.run((ctx) =>
    ctx.db.insert("wishlistItems", {
      userId: ids.visitor,
      title: "Solaris",
      type: "movie",
      dateAdded: 1,
    })
  );

  // The viewer confirms a distinct work, saving a second "Solaris".
  const first = await visitor.mutation(api.lists.saveRecommendation, {
    listId,
    membershipId,
    expectedTitle: "Solaris",
    allowSeparate: true,
  });
  assert.equal(first.status, "added");

  // A retry — even without allowSeparate — must not add a third row.
  const retry = await visitor.mutation(api.lists.saveRecommendation, {
    listId,
    membershipId,
    expectedTitle: "Solaris",
  });
  assert.equal(retry.status, "wishlist");
  assert.equal(retry.id, first.id);

  const count = await t.run((ctx) =>
    ctx.db
      .query("wishlistItems")
      .withIndex("by_user", (q) => q.eq("userId", ids.visitor))
      .collect()
      .then((rows) => rows.length)
  );
  assert.equal(count, 2);
});

void test("rechecks visibility so a stranger cannot save from a private list", async () => {
  const s = await setup();
  const { visitor } = s;
  const { listId, membershipId } = await seedSharedItem(s, {
    title: "Dune",
    visibility: "private",
  });

  await assert.rejects(
    visitor.mutation(api.lists.saveRecommendation, {
      listId,
      membershipId,
      expectedTitle: "Dune",
    }),
    /Not authorized/
  );
});

void test("rechecks the title and cancels when the item changed", async () => {
  const s = await setup();
  const { visitor } = s;
  const { listId, membershipId } = await seedSharedItem(s, { title: "Dune" });

  await assert.rejects(
    visitor.mutation(api.lists.saveRecommendation, {
      listId,
      membershipId,
      expectedTitle: "Dune Part Two",
    }),
    /changed/i
  );
});

void test("catalog-only save uses the verified catalog document", async () => {
  const s = await setup();
  const { t, ids, visitor } = s;
  const catalogId = await t.run((ctx) =>
    ctx.db.insert("catalog", {
      type: "book",
      providerId: "ol-1",
      title: "The Left Hand of Darkness",
      creator: "Ursula K. Le Guin",
      fetchedAt: 1,
    })
  );

  const res = await visitor.mutation(api.lists.saveRecommendation, { catalogId });
  assert.equal(res.status, "added");

  const saved = await t.run((ctx) => ctx.db.get("wishlistItems", res.id as Id<"wishlistItems">));
  assert.ok(saved);
  assert.equal(saved.userId, ids.visitor);
  assert.equal(saved.title, "The Left Hand of Darkness");
  assert.equal(saved.type, "book");
  assert.equal(saved.creator, "Ursula K. Le Guin");
  assert.equal(saved.catalogId, catalogId);
});

void test("retries are safe: saving twice yields the same existing item", async () => {
  const s = await setup();
  const { t, ids, visitor } = s;
  const catalogId = await t.run((ctx) =>
    ctx.db.insert("catalog", {
      type: "movie",
      providerId: "tmdb-123",
      title: "Dune",
      fetchedAt: 1,
    })
  );
  const { listId, membershipId } = await seedSharedItem(s, { title: "Dune", catalogId });

  const first = await visitor.mutation(api.lists.saveRecommendation, {
    listId,
    membershipId,
    expectedTitle: "Dune",
  });
  assert.equal(first.status, "added");

  const second = await visitor.mutation(api.lists.saveRecommendation, {
    listId,
    membershipId,
    expectedTitle: "Dune",
  });
  assert.equal(second.status, "wishlist");
  assert.equal(second.id, first.id);

  const count = await t.run((ctx) =>
    ctx.db
      .query("wishlistItems")
      .withIndex("by_user", (q) => q.eq("userId", ids.visitor))
      .collect()
      .then((rows) => rows.length)
  );
  assert.equal(count, 1);
});

void test("never modifies the owner's journal or list", async () => {
  const s = await setup();
  const { t, ids, visitor } = s;
  const catalogId = await t.run((ctx) =>
    ctx.db.insert("catalog", {
      type: "movie",
      providerId: "tmdb-123",
      title: "Dune",
      fetchedAt: 1,
    })
  );
  const { listId, membershipId, entryId } = await seedSharedItem(s, {
    title: "Dune",
    catalogId,
    notes: "private",
  });

  await visitor.mutation(api.lists.saveRecommendation, {
    listId,
    membershipId,
    expectedTitle: "Dune",
  });

  const ownerEntry = await t.run((ctx) => ctx.db.get("mediaEntries", entryId));
  assert.ok(ownerEntry);
  assert.equal(ownerEntry.userId, ids.owner);
  assert.equal(ownerEntry.notes, "private");

  const ownerWishlistCount = await t.run((ctx) =>
    ctx.db
      .query("wishlistItems")
      .withIndex("by_user", (q) => q.eq("userId", ids.owner))
      .collect()
      .then((rows) => rows.length)
  );
  assert.equal(ownerWishlistCount, 0);

  const membershipStill = await t.run((ctx) => ctx.db.get("listItems", membershipId));
  assert.ok(membershipStill);
  assert.equal(membershipStill.itemId, entryId);
});

void test("title-only saves use server-side cross-status duplicate checks", async () => {
  const s = await setup();
  const { t, ids, visitor } = s;
  const existingId = await t.run((ctx) =>
    ctx.db.insert("wishlistItems", {
      userId: ids.visitor,
      title: "Solaris",
      type: "movie",
      dateAdded: 1,
    })
  );

  const ambiguous = await visitor.mutation(api.lists.saveRecommendation, {
    title: "Solaris",
    type: "movie",
  });
  assert.equal(ambiguous.status, "ambiguous");
  assert.equal(ambiguous.id, existingId);

  const added = await visitor.mutation(api.lists.saveRecommendation, {
    title: "Solaris",
    type: "movie",
    creator: "Andrei Tarkovsky",
    allowSeparate: true,
  });
  assert.equal(added.status, "added");
  const saved = await t.run((ctx) => ctx.db.get("wishlistItems", added.id as Id<"wishlistItems">));
  assert.equal(saved?.creator, "Andrei Tarkovsky");
});

void test("requires authentication", async () => {
  const s = await setup();
  const { t } = s;
  const catalogId = await t.run((ctx) =>
    ctx.db.insert("catalog", {
      type: "movie",
      providerId: "tmdb-123",
      title: "Dune",
      fetchedAt: 1,
    })
  );

  await assert.rejects(
    t.mutation(api.lists.saveRecommendation, { catalogId }),
    /Not authenticated/
  );
});

void test("repeated manual saves stay idempotent even with allowSeparate", async () => {
  const s = await setup();
  const { listId, membershipId } = await seedSharedItem(s, { title: "Dune" });
  const args = { listId, membershipId, expectedTitle: "Dune", allowSeparate: true };
  const first = await s.visitor.mutation(api.lists.saveRecommendation, args);
  const retry = await s.visitor.mutation(api.lists.saveRecommendation, args);
  assert.equal(retry.status, "wishlist");
  assert.equal(retry.id, first.id);
});

void test("batch list additions are atomic, owner-only and idempotent", async () => {
  const s = await setup();
  const {listId, membershipId} = await seedSharedItem(s, {title: "First"});
  const {entryId} = await seedSharedItem(s, {title: "Second"});
  const item = {itemStatus: "library" as const, itemId: entryId};
  const args = {listId, items: [item, item]};
  assert.equal(await s.owner.query(api.lists.ownsList, {listId}), true);
  assert.equal(await s.visitor.query(api.lists.ownsList, {listId}), false);
  await assert.rejects(s.visitor.mutation(api.lists.addItemsToList, args));
  await assert.rejects(s.owner.mutation(api.lists.addItemsToList, {listId, items: [item, {...item, itemId: "missing"}]}));
  await assert.rejects(s.owner.mutation(api.lists.addItemsToList, {listId, items: Array(101).fill(item)}));
  assert.deepEqual(await s.owner.mutation(api.lists.addItemsToList, args), {added: 1, skipped: 1});
  assert.deepEqual(await s.owner.mutation(api.lists.addItemsToList, args), {added: 0, skipped: 2});
  for (const orderedListItemIds of [[membershipId], [membershipId, membershipId]]) {
    await assert.rejects(s.owner.mutation(api.lists.reorderListItems, {listId, orderedListItemIds}));
  }
});
