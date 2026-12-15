import assert from "node:assert/strict";
import { test } from "node:test";
import { convexTest } from "convex-test";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import { parseRoutePath, routeToPath } from "../urlState";

async function setup() {
  const t = convexTest(schema, {
    "./_generated/api.js": () => import("../../convex/_generated/api"),
    "./lists.ts": () => import("../../convex/lists"),
  });
  const ids = await t.run(async (ctx) => {
    const owner = await ctx.db.insert("users", {});
    const visitor = await ctx.db.insert("users", {});
    await ctx.db.insert("userSettings", {
      userId: owner, username: "alex", ratingSystem: "head_heart", profilePrivacy: "private",
    });
    return { owner, visitor };
  });
  const owner = t.withIdentity({ subject: ids.owner });
  const visitor = t.withIdentity({ subject: ids.visitor });
  return { t, ids, owner, visitor };
}

void test("list URLs round-trip without accepting extra path segments", () => {
  const route = parseRoutePath("/lists/abc123/");
  assert.deepEqual(route, { kind: "list", listId: "abc123" });
  assert.equal(routeToPath(route), "/lists/abc123");
  assert.equal(parseRoutePath("/lists/abc123/extra").kind, "home");
});

void test("profiles and direct reads enforce the same audience across friendship changes", async () => {
  const { t, ids, owner, visitor } = await setup();
  const legacy = await t.run(ctx => ctx.db.insert("lists", {
    userId: ids.owner, name: "Legacy", createdAt: 1, updatedAt: 1, isRanked: false,
  }));
  const quick = await owner.mutation(api.lists.createList, { name: "Quick", isRanked: false });
  const friends = await owner.mutation(api.lists.createList, {
    name: "Friends", visibility: "friends", isRanked: true,
  });
  const published = await owner.mutation(api.lists.createList, {
    name: "Public", visibility: "public", isRanked: false,
  });
  const check = async (viewer: typeof visitor, expected: string[]) => {
    const summaries = await viewer.query(api.lists.getProfileLists, { username: "Alex" });
    assert.deepEqual(summaries.map(s => s._id).sort(), [...expected].sort());
    for (const listId of [legacy, quick, friends, published]) {
      const list = await viewer.query(api.lists.getSharedList, { listId });
      assert.equal(list !== null, expected.includes(listId));
    }
  };
  await check(owner, [legacy, quick, friends, published]);
  await check(t, [published]);
  await check(visitor, [published]);
  for (const [requesterId, addresseeId] of [[ids.owner, ids.visitor], [ids.visitor, ids.owner]]) {
    const link = await t.run(ctx => ctx.db.insert("friendships", {
      requesterId, addresseeId, status: "pending", createdAt: 1,
    }));
    await check(visitor, [published]);
    await t.run(ctx => ctx.db.patch("friendships", link, { status: "accepted" }));
    await check(visitor, [friends, published]);
    await t.run(ctx => ctx.db.delete("friendships", link));
    await check(visitor, [published]);
  }
  await assert.rejects(visitor.mutation(api.lists.updateList, { id: quick, visibility: "public" }));
  await owner.mutation(api.lists.updateList, { id: published, visibility: "private" });
  await check(t, []);
  await owner.mutation(api.lists.deleteList, { id: published });
  await check(owner, [legacy, quick, friends]);
  assert.equal(await t.query(api.lists.getSharedList, { listId: "invalid" }), null);
});

void test("shared rankings include only the owner's display metadata across all four statuses", async () => {
  const { t, owner, ids } = await setup();
  const listId = await owner.mutation(api.lists.createList, {
    name: "Ranked", visibility: "public", isRanked: true,
  });
  await t.run(async (ctx) => {
    const base = { userId: ids.owner, type: "book" as const, notes: "private", tags: ["secret"] };
    const entries = [
      ["library", await ctx.db.insert("mediaEntries", { ...base, title: "A", dateWatched: 1, rating: 4 })],
      ["wishlist", await ctx.db.insert("wishlistItems", { ...base, title: "B", dateAdded: 1 })],
      ["currently", await ctx.db.insert("currentlyItems", { ...base, title: "C", dateStarted: 1, progress: 35 })],
      ["dnf", await ctx.db.insert("dnfItems", { ...base, title: "D", dateDropped: 1 })],
      ["library", await ctx.db.insert("mediaEntries", { ...base, userId: ids.visitor, title: "Other", dateWatched: 1 })],
    ] as const;
    for (const [index, [itemStatus, itemId]] of entries.entries()) {
      await ctx.db.insert("listItems", {
        listId, userId: ids.owner, itemId, itemStatus, addedAt: 1, position: 5 - index, note: "private",
      });
    }
  });
  const result = await t.query(api.lists.getSharedList, { listId });
  assert.ok(result);
  assert.equal(new Set(result.items.map(row => row.membershipId)).size, 4);
  assert.deepEqual(result, {
    _id: listId, name: "Ranked", username: "alex", visibility: "public", isRanked: true,
    items: ["D", "C", "B", "A"].map((title, i) => ({ title, type: "book", membershipId: result.items[i].membershipId })),
  });
});
