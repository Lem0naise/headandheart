import assert from "node:assert/strict";
import { test } from "node:test";
import { convexTest } from "convex-test";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import { hydrateListsFromWorkspace } from "../listHydration";

async function setup() {
  const t = convexTest(schema, {
    "./_generated/api.js": () => import("../../convex/_generated/api"),
    "./lists.ts": () => import("../../convex/lists"),
    "./mediaEntries.ts": () => import("../../convex/mediaEntries"),
  });
  const ids = await t.run(async (ctx) => {
    const owner = await ctx.db.insert("users", {});
    const other = await ctx.db.insert("users", {});
    return { owner, other };
  });
  return {
    t,
    ids,
    owner: t.withIdentity({ subject: ids.owner }),
  };
}

void test("getLists hydrates every status with targeted reads, ordering, and orphan filtering", async () => {
  const { t, ids, owner } = await setup();
  const seeded = await t.run(async (ctx) => {
    const oldList = await ctx.db.insert("lists", {
      userId: ids.owner,
      name: "Older",
      description: "First list",
      isRanked: true,
      visibility: "friends",
      createdAt: 1,
      updatedAt: 100,
    });
    const newList = await ctx.db.insert("lists", {
      userId: ids.owner,
      name: "Newer",
      isRanked: false,
      visibility: "public",
      createdAt: 2,
      updatedAt: 200,
    });
    const libraryId = await ctx.db.insert("mediaEntries", {
      userId: ids.owner,
      title: "Film",
      type: "movie",
      dateWatched: 10,
      creator: "Director",
      posterUrl: "https://example.com/film.jpg",
      rating: 7,
      ratingSystem: "score_10",
    });
    const wishlistId = await ctx.db.insert("wishlistItems", {
      userId: ids.owner,
      title: "Queued Book",
      type: "book",
      dateAdded: 20,
      creator: "Author",
    });
    const currentlyId = await ctx.db.insert("currentlyItems", {
      userId: ids.owner,
      title: "Playing Game",
      type: "videogame",
      dateStarted: 30,
      progress: 40,
    });
    const dnfId = await ctx.db.insert("dnfItems", {
      userId: ids.owner,
      title: "Dropped Show",
      type: "tvshow",
      dateDropped: 40,
    });
    const otherItemId = await ctx.db.insert("mediaEntries", {
      userId: ids.other,
      title: "Someone Else's Film",
      type: "movie",
      dateWatched: 999,
    });
    // An orphan membership row pointing at a deleted document.
    const deletedId = await ctx.db.insert("mediaEntries", {
      userId: ids.owner,
      title: "Deleted",
      type: "movie",
      dateWatched: 1,
    });
    await ctx.db.delete("mediaEntries", deletedId);

    await ctx.db.insert("listItems", {
      userId: ids.owner,
      listId: oldList,
      itemStatus: "library",
      itemId: libraryId,
      position: 1,
      note: "list note",
      addedAt: 5,
    });
    await ctx.db.insert("listItems", {
      userId: ids.owner,
      listId: oldList,
      itemStatus: "wishlist",
      itemId: wishlistId,
      position: 0,
      addedAt: 9,
    });
    await ctx.db.insert("listItems", {
      userId: ids.owner,
      listId: oldList,
      itemStatus: "library",
      itemId: otherItemId,
      position: 2,
      addedAt: 1,
    });
    await ctx.db.insert("listItems", {
      userId: ids.owner,
      listId: oldList,
      itemStatus: "library",
      itemId: deletedId,
      position: 3,
      addedAt: 2,
    });
    await ctx.db.insert("listItems", {
      userId: ids.owner,
      listId: newList,
      itemStatus: "currently",
      itemId: currentlyId,
      position: 0,
      addedAt: 1,
    });
    await ctx.db.insert("listItems", {
      userId: ids.owner,
      listId: newList,
      itemStatus: "dnf",
      itemId: dnfId,
      position: 0,
      addedAt: 2,
    });
    await ctx.db.insert("listItems", {
      userId: ids.owner,
      listId: newList,
      itemStatus: "library",
      itemId: "not-a-real-id",
      position: 5,
      addedAt: 3,
    });
    // Unrelated large journal that getLists must not need to hydrate.
    for (let i = 0; i < 300; i++) {
      await ctx.db.insert("mediaEntries", {
        userId: ids.owner,
        title: `Bulk Entry ${i}`,
        type: "movie",
        dateWatched: i,
      });
    }
    return { oldList, newList, libraryId, wishlistId, currentlyId, dnfId };
  });

  const lists = await owner.query(api.lists.getLists, {});
  assert.deepEqual(lists.map((list) => list.name), ["Newer", "Older"]);
  assert.deepEqual(
    lists[1].items.map((item) => ({
      title: item.title,
      itemStatus: item.itemStatus,
      position: item.position,
      note: item.note,
    })),
    [
      { title: "Queued Book", itemStatus: "wishlist", position: 0, note: undefined },
      { title: "Film", itemStatus: "library", position: 1, note: "list note" },
    ]
  );
  assert.equal(lists[1].items[1].itemId, seeded.libraryId);
  assert.equal(lists[1].items[1].rating, 3.5);
  assert.equal(lists[1].items[1].ratingSystem, "stars_5");
  assert.equal(lists[1].items[1].activityDate, 10);
  assert.deepEqual(
    lists[0].items.map((item) => [item.title, item.itemStatus, item.activityDate]),
    [
      ["Playing Game", "currently", 30],
      ["Dropped Show", "dnf", 40],
    ]
  );
  assert.equal(lists[0].items[0].itemId, seeded.currentlyId);
  assert.equal(lists[0].items[1].itemId, seeded.dnfId);

  // Direct document reads stay reactive across item edits.
  await t.run(async (ctx) => {
    await ctx.db.patch("mediaEntries", seeded.libraryId, {
      title: "Renamed Film",
      rating: 4,
      ratingSystem: "stars_5",
    });
  });
  const updated = await owner.query(api.lists.getLists, {});
  assert.equal(updated[1].items[1].title, "Renamed Film");
  assert.equal(updated[1].items[1].rating, 4);
  assert.deepEqual(await t.query(api.lists.getLists, {}), []);
});

void test("getListsStructure hydrates from the loaded workspace and matches getLists", async () => {
  const { t, ids, owner } = await setup();
  await t.run(async (ctx) => {
    const listId = await ctx.db.insert("lists", {
      userId: ids.owner,
      name: "Mixed",
      isRanked: true,
      visibility: "private",
      createdAt: 1,
      updatedAt: 2,
    });
    const entries = [
      ["library", await ctx.db.insert("mediaEntries", {
        userId: ids.owner,
        title: "Done",
        type: "movie",
        dateWatched: 11,
        creator: "Creator",
        rating: 4.5,
        ratingSystem: "stars_5",
      })],
      ["currently", await ctx.db.insert("currentlyItems", {
        userId: ids.owner,
        title: "Now",
        type: "book",
        dateStarted: 12,
        progress: 5,
      })],
      ["wishlist", await ctx.db.insert("wishlistItems", {
        userId: ids.owner,
        title: "Soon",
        type: "tvshow",
        dateAdded: 13,
      })],
      ["dnf", await ctx.db.insert("dnfItems", {
        userId: ids.owner,
        title: "Stopped",
        type: "boardgame",
        dateDropped: 14,
      })],
      ["library", await ctx.db.insert("mediaEntries", {
        userId: ids.other,
        title: "Other user's item",
        type: "movie",
        dateWatched: 15,
      })],
    ] as const;
    for (const [index, [itemStatus, itemId]] of entries.entries()) {
      await ctx.db.insert("listItems", {
        userId: ids.owner,
        listId,
        itemStatus,
        itemId,
        position: index,
        addedAt: index,
        note: index === 0 ? "keep" : undefined,
      });
    }
  });

  const serverLists = await owner.query(api.lists.getLists, {});
  const structure = await owner.query(api.lists.getListsStructure, {});
  for (const item of structure[0].items) {
    assert.equal("title" in item, false);
    assert.equal("creator" in item, false);
  }
  const workspace = await owner.query(api.mediaEntries.getWorkspaceData, {});
  assert.ok(workspace);
  const hydrated = hydrateListsFromWorkspace(structure, {
    ...workspace,
    settings: { ratingSystem: "head_heart" },
  });
  assert.deepEqual(hydrated, serverLists);
  assert.equal(hydrated[0].items.length, 4);
  assert.equal(hydrated[0].items[0].itemStatus, "library");
  assert.equal(hydrated[0].items[0].rating, 4.5);

  // Missing workspace falls back to no hydrated items rather than throwing.
  assert.deepEqual(hydrateListsFromWorkspace(structure, null), []);
  // Unauthenticated structure query stays empty.
  assert.deepEqual(await t.query(api.lists.getListsStructure, {}), []);
});
