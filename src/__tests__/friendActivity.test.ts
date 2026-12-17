import assert from "node:assert/strict";
import { test } from "node:test";
import { convexTest } from "convex-test";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";

async function setup() {
  const t = convexTest(schema, {
    "./_generated/api.js": () => import("../../convex/_generated/api"),
    "./users.ts": () => import("../../convex/users"),
    "./mediaEntries.ts": () => import("../../convex/mediaEntries"),
  });
  const ids = await t.run(async (ctx) => {
    const viewer = await ctx.db.insert("users", {});
    const friend = await ctx.db.insert("users", {});
    const privateFriend = await ctx.db.insert("users", {});
    const pending = await ctx.db.insert("users", {});
    await ctx.db.insert("userSettings", {
      userId: friend,
      username: "kai",
      displayName: "Kai",
      ratingSystem: "head_heart",
      profilePrivacy: "friends",
    });
    await ctx.db.insert("userSettings", {
      userId: privateFriend,
      username: "private",
      displayName: "Private",
      ratingSystem: "head_heart",
      profilePrivacy: "private",
    });
    await ctx.db.insert("friendships", {
      requesterId: viewer,
      addresseeId: friend,
      status: "accepted",
      createdAt: 1,
    });
    await ctx.db.insert("friendships", {
      requesterId: privateFriend,
      addresseeId: viewer,
      status: "accepted",
      createdAt: 1,
    });
    await ctx.db.insert("friendships", {
      requesterId: viewer,
      addresseeId: pending,
      status: "pending",
      createdAt: 1,
    });
    await ctx.db.insert("mediaEntries", {
      userId: friend,
      title: "Older Film",
      type: "movie",
      dateWatched: 100,
      ratingSystem: "stars_5",
      rating: 3.5,
    });
    await ctx.db.insert("mediaEntries", {
      userId: friend,
      title: "Newer Film",
      type: "movie",
      dateWatched: 200,
      headRating: 5,
      heartRating: 4,
      ratingSystem: "head_heart",
      notes: "private note",
    });
    await ctx.db.insert("mediaEntries", {
      userId: privateFriend,
      title: "Hidden Private Film",
      type: "movie",
      dateWatched: 300,
    });
    await ctx.db.insert("mediaEntries", {
      userId: pending,
      title: "Pending Friend Film",
      type: "movie",
      dateWatched: 400,
    });
    return { viewer, friend, privateFriend, pending };
  });
  return { t, ids, viewer: t.withIdentity({ subject: ids.viewer }) };
}

void test("friend activity only includes accepted, visible friends and strips private fields", async () => {
  const { t, viewer } = await setup();
  const activity = await viewer.query(api.users.getFriendActivity, {});
  assert.deepEqual(activity.map((event) => event.title), ["Newer Film", "Older Film"]);
  assert.equal(activity[0].friend.displayName, "Kai");
  assert.equal(activity[0].friend.username, "kai");
  assert.equal(activity[0].score, 4.5);
  assert.equal(activity[1].score, 3.5);
  assert.equal("notes" in activity[0], false);
  assert.equal("userId" in activity[0].friend, false);
  assert.equal(activity.some((event) => event.title === "Hidden Private Film"), false);
  assert.equal(activity.some((event) => event.title === "Pending Friend Film"), false);
  assert.deepEqual(await t.query(api.users.getFriendActivity, {}), []);
});


void test("friend activity scores rating systems, includes public profiles, and caps results", async () => {
  const { t, ids, viewer } = await setup();
  const publicFriend = await t.run(async (ctx) => {
    const friend = await ctx.db.insert("users", {});
    await ctx.db.insert("userSettings", {
      userId: friend,
      username: "publicfriend",
      displayName: "Public Friend",
      ratingSystem: "head_heart",
      profilePrivacy: "public",
    });
    await ctx.db.insert("friendships", {
      requesterId: ids.viewer,
      addresseeId: friend,
      status: "accepted",
      createdAt: 1,
    });
    await ctx.db.insert("mediaEntries", {
      userId: ids.friend,
      title: "Thumbs Up",
      type: "movie",
      dateWatched: 500,
      rating: 1,
      ratingSystem: "thumbs",
    });
    await ctx.db.insert("mediaEntries", {
      userId: ids.friend,
      title: "Legacy Ten",
      type: "movie",
      dateWatched: 450,
      rating: 7,
      ratingSystem: "score_10",
    });
    await ctx.db.insert("mediaEntries", {
      userId: friend,
      title: "Public Ninth",
      type: "book",
      dateWatched: 400,
      rating: 4,
      ratingSystem: "stars_5",
    });
    await ctx.db.insert("mediaEntries", {
      userId: friend,
      title: "Public Tenth",
      type: "book",
      dateWatched: 350,
      rating: 3,
      ratingSystem: "stars_5",
    });
    return friend;
  });
  assert.ok(publicFriend);
  const activity = await viewer.query(api.users.getFriendActivity, {});
  assert.equal(activity.length, 4);
  const byTitle = new Map(activity.map((event) => [event.title, event]));
  assert.equal(byTitle.get("Thumbs Up")?.score, 5);
  assert.equal(byTitle.get("Legacy Ten")?.score, 3.5);
  assert.equal(byTitle.get("Public Ninth")?.score, 4);
  assert.equal(byTitle.get("Public Tenth")?.score, 3);
  assert.equal(activity.some((event) => event.title === "Newer Film"), false);
  assert.equal(activity.some((event) => event.title === "Older Film"), false);
  assert.equal("catalogId" in activity[0], false);
  assert.equal("creator" in activity[0], false);
});


void test("friend feed includes new event types with current audience and minimal projection", async () => {
  const { t, ids, viewer } = await setup();
  const records = await t.run(async (ctx) => {
    const wishlist = await ctx.db.insert("wishlistItems", {
      userId: ids.friend, title: "Next Book", type: "book", dateAdded: 600,
      notes: "Do not share", creator: "Private metadata",
    });
    const list = await ctx.db.insert("lists", {
      userId: ids.friend, name: "Public Picks", isRanked: false,
      visibility: "public", createdAt: 700, updatedAt: 900,
      description: "Not needed in feed",
    });
    for (const visibility of ["private", "friends", undefined] as const) {
      await ctx.db.insert("lists", {
        userId: ids.friend, name: "Hidden List", isRanked: false,
        visibility, createdAt: 1000, updatedAt: 1000,
      });
    }
    await ctx.db.insert("lists", {
      userId: ids.privateFriend, name: "Explicit Public List", isRanked: false,
      visibility: "public", createdAt: 750, updatedAt: 750,
    });
    await ctx.db.insert("wishlistItems", {
      userId: ids.privateFriend, title: "Hidden Wishlist", type: "book", dateAdded: 1000,
    });
    await ctx.db.insert("wishlistItems", {
      userId: ids.pending, title: "Pending Wishlist", type: "book", dateAdded: 1000,
    });
    const favorite = await ctx.db.insert("mediaEntries", {
      userId: ids.friend, title: "New Favourite", type: "movie", dateWatched: 10,
      isFavorite: true, favoritedAt: 800,
    });
    await ctx.db.insert("mediaEntries", {
      userId: ids.friend, title: "Legacy Favourite", type: "movie", dateWatched: 9,
      isFavorite: true,
    });
    return { wishlist, list, favorite };
  });
  const feed = await viewer.query(api.users.getFriendActivity, {});
  assert.deepEqual(feed.slice(0, 4).map((e) => [e.kind, e.title]), [
    ["favorite", "New Favourite"], ["list", "Explicit Public List"],
    ["list", "Public Picks"], ["wishlist", "Next Book"],
  ]);
  assert.equal(feed.find((e) => e.title === "Public Picks")?.listId, records.list);
  assert.equal(feed.find((e) => e.title === "Next Book")?.date, 600);
  for (const event of feed) {
    for (const field of ["notes", "creator", "description", "userId", "catalogId", "favoritedAt"]) {
      assert.equal(field in event, false);
    }
  }
  await t.run(async (ctx) => {
    await ctx.db.patch("lists", records.list, { visibility: "private" });
    const settings = await ctx.db.query("userSettings").withIndex("by_user", (q) => q.eq("userId", ids.friend)).first();
    await ctx.db.patch("userSettings", settings!._id, {
      profileVisibility: { showTopMovies: false, showJournalStats: true, showContributionGraph: true, showHeatmapAndScatter: true },
    });
  });
  const hidden = await viewer.query(api.users.getFriendActivity, {});
  assert.equal(hidden.some((e) => e.kind === "favorite" || e.title === "Public Picks"), false);
  await t.run(async (ctx) => {
    const links = await ctx.db.query("friendships").collect();
    for (const link of links) await ctx.db.delete("friendships", link._id);
  });
  assert.deepEqual(await viewer.query(api.users.getFriendActivity, {}), []);
});

void test("favourite timestamps are server-owned, stable on repeated writes and cleared on removal", async () => {
  const { t, ids, viewer } = await setup();
  const owner = t.withIdentity({ subject: ids.friend });
  const entry = await owner.mutation(api.mediaEntries.addMediaEntry, {
    title: "Favourite timing", type: "movie", dateWatched: 10, isFavorite: true,
  });
  const initial = await t.run((ctx) => ctx.db.get("mediaEntries", entry));
  assert.ok(initial?.favoritedAt && initial.favoritedAt > 10);
  await owner.mutation(api.mediaEntries.toggleFavorite, { id: entry, isFavorite: true });
  assert.equal((await t.run((ctx) => ctx.db.get("mediaEntries", entry)))?.favoritedAt, initial.favoritedAt);
  await assert.rejects(viewer.mutation(api.mediaEntries.toggleFavorite, { id: entry, isFavorite: false }), /Not authorized/);
  await owner.mutation(api.mediaEntries.updateMediaEntry, { id: entry, isFavorite: false });
  assert.equal((await t.run((ctx) => ctx.db.get("mediaEntries", entry)))?.favoritedAt, undefined);
  assert.equal((await viewer.query(api.users.getFriendActivity, {})).some((e) => e.kind === "favorite"), false);
  await owner.mutation(api.mediaEntries.updateMediaEntry, { id: entry, isFavorite: true });
  assert.ok((await t.run((ctx) => ctx.db.get("mediaEntries", entry)))?.favoritedAt);
});


void test("friend activity caps the merged categories at eight with deterministic ties", async () => {
  const { t, ids, viewer } = await setup();
  await t.run(async (ctx) => {
    for (const userId of [ids.friend, ids.privateFriend]) {
      const settings = await ctx.db.query("userSettings").withIndex("by_user", (q) => q.eq("userId", userId)).first();
      await ctx.db.patch("userSettings", settings!._id, { profilePrivacy: "friends" });
      for (let i = 0; i < 4; i++) {
        await ctx.db.insert("wishlistItems", { userId, title: `Wishlist ${i}`, type: "book", dateAdded: 1000 });
        await ctx.db.insert("lists", { userId, name: `List ${i}`, isRanked: false, visibility: "public", createdAt: 1000, updatedAt: 1000 });
        await ctx.db.insert("mediaEntries", { userId, title: `Favourite ${i}`, type: "book", dateWatched: 1000, isFavorite: true, favoritedAt: 1000 });
      }
    }
  });
  const activity = await viewer.query(api.users.getFriendActivity, {});
  assert.equal(activity.length, 8);
  assert.equal(new Set(activity.map((e) => e.id)).size, 8);
  assert.deepEqual(activity.map((e) => e.date), Array(8).fill(1000));
  assert.deepEqual(activity, await viewer.query(api.users.getFriendActivity, {}));
});

void test("friends who rated deduplicates visible accepted friends and excludes private notes", async () => {
  const { t, ids, viewer } = await setup();
  await t.run(async (ctx) => {
    for (const userId of [ids.friend, ids.privateFriend, ids.pending]) {
      await ctx.db.insert("mediaEntries", {
        userId, title: "Shared Film", type: "movie", dateWatched: 100,
        headRating: 2, heartRating: 5, notes: "Never expose this", ratingSystem: "head_heart",
      });
    }
    await ctx.db.insert("mediaEntries", {
      userId: ids.friend, title: "  SHARED   FILM  ", type: "movie", dateWatched: 200,
      rating: 4.5, ratingSystem: "stars_5",
    });
  });
  const args = { title: "Shared Film", type: "movie" as const };
  assert.deepEqual(await t.query(api.users.getFriendsWhoRated, args), []);
  const rows = await viewer.query(api.users.getFriendsWhoRated, args);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].displayName, "Kai");
  assert.equal(rows[0].score, 4.5);
  assert.equal("notes" in rows[0], false);
  assert.equal("userId" in rows[0], false);
  assert.equal("_id" in rows[0], false);
  await t.run(async (ctx) => {
    const settings = await ctx.db.query("userSettings").withIndex("by_user", q => q.eq("userId", ids.friend)).first();
    await ctx.db.patch("userSettings", settings!._id, { profilePrivacy: "private" });
  });
  assert.deepEqual(await viewer.query(api.users.getFriendsWhoRated, args), []);
});

void test("friend title ratings prefer catalogue identity and never conflate linked remakes", async () => {
  const { t, ids, viewer } = await setup();
  const catalogId = await t.run(async ctx => {
    const original = await ctx.db.insert("catalog", { title: "Same Title", type: "movie", providerId: "one", fetchedAt: 1 });
    const remake = await ctx.db.insert("catalog", { title: "Same Title", type: "movie", providerId: "two", fetchedAt: 1 });
    await ctx.db.insert("mediaEntries", { userId: ids.friend, title: "Same Title", type: "movie", catalogId: original, dateWatched: 1, rating: 2, ratingSystem: "stars_5" });
    await ctx.db.insert("mediaEntries", { userId: ids.friend, title: "Same Title", type: "movie", catalogId: remake, dateWatched: 2, rating: 5, ratingSystem: "stars_5" });
    return original;
  });
  const matches = await viewer.query(api.users.getFriendsWhoRated, { catalogId, title: "Same Title", type: "movie" });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].score, 2);
  assert.deepEqual(await viewer.query(api.users.getFriendsWhoRated, { title: "Same Title", type: "movie" }), []);
  assert.deepEqual(await viewer.query(api.users.getFriendsWhoRated, { catalogId, title: "Same Title", type: "book" }), []);
});
