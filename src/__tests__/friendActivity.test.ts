import assert from "node:assert/strict";
import { test } from "node:test";
import { convexTest } from "convex-test";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";

async function setup() {
  const t = convexTest(schema, {
    "./_generated/api.js": () => import("../../convex/_generated/api"),
    "./users.ts": () => import("../../convex/users"),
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
