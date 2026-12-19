import assert from "node:assert/strict";
import { test } from "node:test";
import { convexTest } from "convex-test";
import schema from "../../convex/schema";
import { friendActivityMediaUrl, friendWishlistUrl, mediaPageUrl, parseRoutePath, routeToPath } from "../urlState";
import { api, internal } from "../../convex/_generated/api";

async function setup() {
  const t = convexTest(schema, {
    "./_generated/api.js": () => import("../../convex/_generated/api"),
    "./users.ts": () => import("../../convex/users"),
    "./lists.ts": () => import("../../convex/lists"),
    "./mediaEntries.ts": () => import("../../convex/mediaEntries"),
    "./mediaImport.ts": () => import("../../convex/mediaImport"),
    "./currently.ts": () => import("../../convex/currently"),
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
    const friendshipId = await ctx.db.insert("friendships", {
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
    return { viewer, friend, privateFriend, pending, friendshipId };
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


void test("wishlist sharing requires opt-in and a current accepted friendship, even on public profiles", async () => {
  const { t, ids, viewer } = await setup();
  const owner = t.withIdentity({ subject: ids.friend });
  const outsider = t.withIdentity({ subject: ids.pending });
  const args = { friendshipId: ids.friendshipId };
  const read = () => viewer.query(api.users.getFriendWishlist, args);
  const events = async () => (await viewer.query(api.users.getFriendActivity, {}))
    .filter((event) => event.kind === "wishlist");
  const profile = () => viewer.query(api.users.getPublicProfile, { targetUserId: ids.friend });
  const update = (shareWishlist: boolean, profilePrivacy: "public" | "private" = "public") =>
    owner.mutation(api.users.updateUserProfile, { displayName: "Kai", shareWishlist, profilePrivacy });
  const catalogId = await t.run(async (ctx) => {
    const catalogId = await ctx.db.insert("catalog", {
      title: "Next", type: "book", providerId: "next", fetchedAt: 1,
    });
    await ctx.db.insert("wishlistItems", {
      userId: ids.friend, title: "Next", type: "book", dateAdded: 700, catalogId,
      notes: "Secret", tags: ["hidden"], startedAt: 1, creator: "Author",
    });
    return catalogId;
  });
  assert.equal((await owner.query(api.users.getUserSettings, {})).shareWishlist, false);
  assert.equal(await read(), null);
  assert.deepEqual(await events(), []);
  assert.equal((await profile())?.wishlistFriendshipId, undefined);

  await update(true);
  await owner.mutation(api.users.updateUserProfile, { displayName: "Kai", bio: "Updated bio" });
  assert.equal((await owner.query(api.users.getUserSettings, {})).shareWishlist, true);
  const wishlist = await read();
  assert.ok(wishlist);
  assert.equal(wishlist.items.length, 1);
  assert.deepEqual(wishlist.items[0], {
    key: wishlist.items[0].key, title: "Next", type: "book", creator: "Author", catalogId,
  });
  assert.equal((await profile())?.wishlistFriendshipId, ids.friendshipId);
  const byHandle = await viewer.query(api.users.getProfileByUsername, { username: "kai" });
  assert.ok(byHandle.found);
  assert.equal(byHandle.wishlistFriendshipId, ids.friendshipId);
  const [event] = await events();
  assert.equal(event.catalogId, catalogId);
  assert.equal(event.wishlistFriendshipId, ids.friendshipId);
  assert.deepEqual(await viewer.query(api.users.getFriendWishlist, { friendshipId: event.wishlistFriendshipId }), wishlist);
  assert.equal(await t.query(api.users.getFriendWishlist, args), null);
  assert.equal(await outsider.query(api.users.getFriendWishlist, args), null);
  assert.equal((await outsider.query(api.users.getPublicProfile, { targetUserId: ids.friend }))?.wishlistFriendshipId, undefined);

  await update(false);
  assert.equal(await read(), null);
  assert.deepEqual(await events(), []);
  await update(true, "private");
  assert.equal(await read(), null);
  assert.deepEqual(await events(), []);
  await update(true);
  await t.run(ctx => ctx.db.patch("friendships", ids.friendshipId, { status: "pending" }));
  assert.equal(await read(), null);
  assert.deepEqual(await events(), []);
  await t.run(ctx => ctx.db.delete("friendships", ids.friendshipId));
  assert.equal(await read(), null);
});

void test("wishlist URLs round-trip separately from custom list and media URLs", () => {
  const friendshipId = "abc123";
  const url = friendWishlistUrl(friendshipId);
  assert.deepEqual(parseRoutePath(url), { kind: "friendWishlist", friendshipId });
  assert.equal(routeToPath(parseRoutePath(url)), url);
  assert.deepEqual(parseRoutePath("/lists/abc123"), { kind: "list", listId: "abc123" });
  assert.equal(parseRoutePath(`${url}/extra`).kind, "home");
  assert.equal(mediaPageUrl("film123", url), `/media/film123?from=${encodeURIComponent(url)}`);
});

void test("wishlist links work for legacy profiles without usernames and empty wishlists", async () => {
  const { t, ids, viewer } = await setup();
  const owner = t.withIdentity({ subject: ids.privateFriend });
  await owner.mutation(api.users.updateUserProfile, {
    displayName: "Friend", shareWishlist: true, profilePrivacy: "friends",
  });
  await t.run(async (ctx) => {
    const settings = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", ids.privateFriend))
      .first();
    await ctx.db.patch("userSettings", settings!._id, { username: undefined });
  });
  const profile = await viewer.query(api.users.getPublicProfile, { targetUserId: ids.privateFriend });
  assert.ok(profile?.wishlistFriendshipId);
  assert.equal(profile.settings.username, undefined);
  const wishlist = await viewer.query(api.users.getFriendWishlist, { friendshipId: profile.wishlistFriendshipId });
  assert.deepEqual(wishlist?.items, []);
});

void test("finished and favourite titles link to the exact catalogue record", async () => {
  const { t, ids, viewer } = await setup();
  const catalogId = await t.run(async (ctx) => {
    const catalogId = await ctx.db.insert("catalog", {
      title: "Same Title", type: "movie", providerId: "remake", fetchedAt: 1,
    });
    await ctx.db.insert("mediaEntries", {
      userId: ids.friend, title: "Same Title", type: "movie", catalogId,
      dateWatched: 500, isFavorite: true, favoritedAt: 600,
    });
    return catalogId;
  });
  const feed = await viewer.query(api.users.getFriendActivity, {});
  const linked = feed.filter((event) => event.title === "Same Title");
  assert.deepEqual(linked.map((event) => event.kind), ["favorite", "finished"]);
  for (const event of linked) {
    assert.equal(event.catalogId, catalogId);
    assert.equal(friendActivityMediaUrl(event.catalogId), `/media/${catalogId}?from=%2F%3Fview%3Dfriends`);
    assert.equal(event.wishlistFriendshipId, undefined);
  }
});

void test("friend feed includes new event types with current audience and minimal projection", async () => {
  const { t, ids, viewer } = await setup();
  await t.withIdentity({ subject: ids.friend }).mutation(api.users.updateUserProfile, { displayName: "Kai", shareWishlist: true });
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
    const privateFavorite = await ctx.db.insert("mediaEntries", {
      userId: ids.privateFriend, title: "Hidden Private Favourite", type: "movie",
      dateWatched: 11, isFavorite: true, favoritedAt: 850,
    });
    return { wishlist, list, favorite, privateFavorite };
  });
  const feed = await viewer.query(api.users.getFriendActivity, {});
  assert.deepEqual(feed.slice(0, 4).map((e) => [e.kind, e.title]), [
    ["favorite", "New Favourite"], ["list", "Explicit Public List"],
    ["list", "Public Picks"], ["wishlist", "Next Book"],
  ]);
  const listId = feed.find((e) => e.title === "Public Picks")?.listId;
  assert.equal(listId, records.list);
  assert.equal(feed.some((event) => event.title === "Hidden List"), false);
  assert.equal((await viewer.query(api.lists.getSharedList, { listId }))?.name, "Public Picks");
  assert.equal(feed.find((e) => e.title === "Next Book")?.date, 600);
  // A private profile hides profile/journal/wishlist/favourites, while an
  // explicitly public list remains discoverable in the feed.
  assert.equal(feed.some((e) => e.title === "Hidden Private Favourite"), false);
  assert.equal(feed.some((e) => e.title === "Hidden Wishlist"), false);
  const privateProfile = await viewer.query(api.users.getProfileByUsername, { username: "private" });
  assert.equal(privateProfile.found, true);
  if (privateProfile.found) {
    assert.equal(privateProfile.isSelf, false);
    assert.equal(privateProfile.relation, "accepted");
    assert.equal(privateProfile.canViewFull, false);
    assert.deepEqual(privateProfile.library, []);
    assert.deepEqual(privateProfile.settings.profileVisibility, {
      showTopMovies: false,
      showJournalStats: false,
      showContributionGraph: false,
      showHeatmapAndScatter: false,
      showGoals: false,
    });
  }
  for (const event of feed) {
    for (const field of ["notes", "creator", "description", "userId", "catalogId", "favoritedAt"]) {
      assert.equal(field in event, false);
    }
  }
  await t.run(async (ctx) => {
    await ctx.db.patch("lists", records.list, { visibility: "private" });
    const settings = await ctx.db.query("userSettings").withIndex("by_user", (q) => q.eq("userId", ids.friend)).first();
    await ctx.db.patch("userSettings", settings!._id, {
      profileVisibility: { showTopMovies: false, showJournalStats: true, showContributionGraph: true, showHeatmapAndScatter: true, showGoals: true },
    });
  });
  const hidden = await viewer.query(api.users.getFriendActivity, {});
  assert.equal(await viewer.query(api.lists.getSharedList, { listId }), null);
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
      await ctx.db.patch("userSettings", settings!._id, { profilePrivacy: "friends", shareWishlist: true });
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

void test("imported favourites record favoritedAt and updates backfill legacy flags", async () => {
  const { t, ids } = await setup();
  const owner = t.withIdentity({ subject: ids.friend });
  await owner.mutation(api.mediaImport.importMediaRows, {
    mode: "add",
    rows: [
      { status: "library", title: "Imported Favourite", type: "movie", date: 1234, isFavorite: true },
      { status: "library", title: "Imported Plain", type: "movie", date: 1234 },
    ],
  });
  const importedPlain = await t.run(async (ctx) => {
    const rows = await ctx.db.query("mediaEntries")
      .withIndex("by_user", (q) => q.eq("userId", ids.friend)).collect();
    const importedFavourite = rows.find((entry) => entry.title === "Imported Favourite")!;
    const plain = rows.find((entry) => entry.title === "Imported Plain")!;
    assert.equal(importedFavourite.favoritedAt, 1234);
    assert.equal(importedFavourite.normalizedTitle, "imported favourite");
    assert.equal(plain.favoritedAt, undefined);
    assert.equal(plain.normalizedTitle, "imported plain");
    return plain;
  });

  const updateResult = await owner.mutation(api.mediaImport.importMediaRows, {
    mode: "add",
    duplicateStrategy: "update",
    rows: [{ status: "library", title: "Imported Plain", type: "movie", date: 2345, isFavorite: true }],
  });
  assert.equal(updateResult.updated, 1);
  const promoted = await t.run((ctx) => ctx.db.get("mediaEntries", importedPlain._id));
  assert.equal(promoted?.isFavorite, true);
  assert.equal(promoted?.favoritedAt, 2345);

  const legacyImportFavourite = await t.run((ctx) => ctx.db.insert("mediaEntries", {
    userId: ids.friend,
    title: "Legacy Imported Favourite",
    type: "movie",
    dateWatched: 345,
    isFavorite: true,
  }));
  await owner.mutation(api.mediaImport.importMediaRows, {
    mode: "add",
    duplicateStrategy: "update",
    rows: [{
      status: "library", title: "Legacy Imported Favourite", type: "movie",
      date: 9999, isFavorite: true,
    }],
  });
  const legacyUpdated = await t.run((ctx) => ctx.db.get("mediaEntries", legacyImportFavourite));
  assert.equal(legacyUpdated?.favoritedAt, 345);
  assert.equal(legacyUpdated?.normalizedTitle, "legacy imported favourite");
});

void test("legacy favourites backfill favoritedAt historically without flooding feeds", async () => {
  const { t, ids } = await setup();
  const owner = t.withIdentity({ subject: ids.friend });
  const entries = await t.run(async (ctx) => {
    const viaUpdate = await ctx.db.insert("mediaEntries", {
      userId: ids.friend, title: "Legacy Update Fav", type: "movie", dateWatched: 50,
      isFavorite: true,
    });
    const viaToggle = await ctx.db.insert("mediaEntries", {
      userId: ids.friend, title: "Legacy Toggle Fav", type: "movie", dateWatched: 60,
      isFavorite: true,
    });
    const viaBackfill = await ctx.db.insert("mediaEntries", {
      userId: ids.friend, title: "Legacy Backfill Fav", type: "movie", dateWatched: 70,
      isFavorite: true,
    });
    const viaCreation = await ctx.db.insert("mediaEntries", {
      userId: ids.friend, title: "Legacy Creation Fav", type: "movie", dateWatched: 0,
      isFavorite: true,
    });
    const notFavourite = await ctx.db.insert("mediaEntries", {
      userId: ids.friend, title: "Not Fav", type: "movie", dateWatched: 80,
    });
    return { viaUpdate, viaToggle, viaBackfill, viaCreation, notFavourite };
  });

  await owner.mutation(api.mediaEntries.updateMediaEntry, { id: entries.viaUpdate, isFavorite: true });
  const updated = await t.run((ctx) => ctx.db.get("mediaEntries", entries.viaUpdate));
  assert.ok(updated?.favoritedAt && updated.favoritedAt > 50);
  await owner.mutation(api.mediaEntries.updateMediaEntry, { id: entries.viaUpdate, isFavorite: true });
  assert.equal(
    (await t.run((ctx) => ctx.db.get("mediaEntries", entries.viaUpdate)))?.favoritedAt,
    updated.favoritedAt
  );

  await owner.mutation(api.mediaEntries.toggleFavorite, { id: entries.viaToggle, isFavorite: true });
  const toggled = await t.run((ctx) => ctx.db.get("mediaEntries", entries.viaToggle));
  assert.ok(toggled?.favoritedAt && toggled.favoritedAt > 60);

  const firstRun = await t.mutation(internal.mediaEntries.backfillFavoritedAt, { batchSize: 100 });
  assert.equal(firstRun.updated, 2);
  const backfilled = await t.run((ctx) => ctx.db.get("mediaEntries", entries.viaBackfill));
  const creationBackfilled = await t.run((ctx) => ctx.db.get("mediaEntries", entries.viaCreation));
  assert.equal(backfilled?.favoritedAt, 70);
  assert.equal(creationBackfilled?.favoritedAt, creationBackfilled?._creationTime);
  assert.equal(
    (await t.run((ctx) => ctx.db.get("mediaEntries", entries.notFavourite)))?.favoritedAt,
    undefined
  );
  assert.equal((await t.mutation(internal.mediaEntries.backfillFavoritedAt, {})).updated, 0);
});

void test("backfillNormalizedTitle is cursor-paginated and fills legacy rows", async () => {
  const { t, ids } = await setup();
  const rows = await t.run(async (ctx) => {
    const matrix = await ctx.db.insert("mediaEntries", {
      userId: ids.friend, title: "  The   Matrix ", type: "movie", dateWatched: 1,
    });
    const dune = await ctx.db.insert("mediaEntries", {
      userId: ids.friend, title: "Dune", normalizedTitle: "dune", type: "movie", dateWatched: 2,
    });
    const another = await ctx.db.insert("mediaEntries", {
      userId: ids.friend, title: "Another  Film", type: "movie", dateWatched: 3,
    });
    return { matrix, dune, another };
  });

  let patched = 0;
  let cursor: string | undefined;
  for (let i = 0; i < 20; i++) {
    const page = await t.mutation(internal.mediaEntries.backfillNormalizedTitle, {
      cursor,
      batchSize: 1,
    });
    patched += page.patched;
    if (page.isDone) break;
    cursor = page.continueCursor;
  }
  assert.ok(patched >= 2);
  assert.equal(
    (await t.run((ctx) => ctx.db.get("mediaEntries", rows.matrix)))?.normalizedTitle,
    "the matrix"
  );
  assert.equal(
    (await t.run((ctx) => ctx.db.get("mediaEntries", rows.dune)))?.normalizedTitle,
    "dune"
  );
  assert.equal(
    (await t.run((ctx) => ctx.db.get("mediaEntries", rows.another)))?.normalizedTitle,
    "another film"
  );
});

void test("friends who rated resolves catalog, normalized-title, and legacy matches without remakes", async () => {
  const { t, ids, viewer } = await setup();
  const catalog = await t.run(async (ctx) => {
    const original = await ctx.db.insert("catalog", {
      title: "Arrival", type: "movie", providerId: "arrival-original", fetchedAt: 1,
    });
    const remake = await ctx.db.insert("catalog", {
      title: "Arrival", type: "movie", providerId: "arrival-remake", fetchedAt: 1,
    });
    const addFriend = async (username: string, displayName: string) => {
      const userId = await ctx.db.insert("users", {});
      await ctx.db.insert("userSettings", {
        userId, username, displayName, ratingSystem: "head_heart", profilePrivacy: "friends",
      });
      await ctx.db.insert("friendships", {
        requesterId: userId, addresseeId: ids.viewer, status: "accepted", createdAt: 1,
      });
      return userId;
    };
    const catalogFriend = await addFriend("catalogfriend", "Catalog Friend");
    const unlinkedFriend = await addFriend("unlinkedfriend", "Unlinked Friend");
    const legacyFriend = await addFriend("legacyfriend", "Legacy Friend");
    const remakeFriend = await addFriend("remakefriend", "Remake Friend");

    await ctx.db.insert("mediaEntries", {
      userId: catalogFriend, title: "Arrival", normalizedTitle: "arrival", catalogId: original,
      type: "movie", dateWatched: 100, rating: 4, ratingSystem: "stars_5",
    });
    await ctx.db.insert("mediaEntries", {
      userId: unlinkedFriend, title: "  ARRIVAL  ", normalizedTitle: "arrival", type: "movie",
      dateWatched: 50, rating: 1, ratingSystem: "stars_5",
    });
    await ctx.db.insert("mediaEntries", {
      userId: unlinkedFriend, title: "arrival", normalizedTitle: "arrival", type: "movie",
      dateWatched: 200, rating: 3, ratingSystem: "stars_5",
    });
    await ctx.db.insert("mediaEntries", {
      userId: legacyFriend, title: "Arrival", type: "movie", dateWatched: 300,
      rating: 4.5, ratingSystem: "stars_5",
    });
    await ctx.db.insert("mediaEntries", {
      userId: remakeFriend, title: "Arrival", normalizedTitle: "arrival", catalogId: remake,
      type: "movie", dateWatched: 400, rating: 5, ratingSystem: "stars_5",
    });
    return original;
  });

  const catalogMatches = await viewer.query(api.users.getFriendsWhoRated, {
    catalogId: catalog, title: "Arrival", type: "movie",
  });
  assert.deepEqual(
    catalogMatches.map((row) => [row.displayName, row.score]),
    [["Catalog Friend", 4], ["Legacy Friend", 4.5], ["Unlinked Friend", 3]]
  );
  const unlinkedMatches = await viewer.query(api.users.getFriendsWhoRated, {
    title: "  aRRiVaL ", type: "movie",
  });
  assert.deepEqual(
    unlinkedMatches.map((row) => [row.displayName, row.score]),
    [["Legacy Friend", 4.5], ["Unlinked Friend", 3]]
  );
});

void test("friends who rated handles popular titles via per-friend lookups", async () => {
  const { t, ids, viewer } = await setup();
  const { catalog, friendId } = await t.run(async (ctx) => {
    const catalogId = await ctx.db.insert("catalog", {
      title: "Popular Work", type: "movie", providerId: "popular-work", fetchedAt: 1,
    });
    const noisyUser = await ctx.db.insert("users", {});
    const acceptedFriend = await ctx.db.insert("users", {});
    await ctx.db.insert("userSettings", {
      userId: acceptedFriend,
      username: "popularfriend",
      displayName: "Popular Friend",
      ratingSystem: "head_heart",
      profilePrivacy: "friends",
    });
    await ctx.db.insert("friendships", {
      requesterId: acceptedFriend, addresseeId: ids.viewer, status: "accepted", createdAt: 1,
    });
    for (let i = 0; i < 70; i++) {
      await ctx.db.insert("mediaEntries", {
        userId: noisyUser,
        title: "Popular Work",
        normalizedTitle: "popular work",
        catalogId,
        type: "movie",
        dateWatched: i + 1,
        rating: 4,
        ratingSystem: "stars_5",
      });
      await ctx.db.insert("mediaEntries", {
        userId: noisyUser,
        title: "Popular Unlinked",
        normalizedTitle: "popular unlinked",
        type: "book",
        dateWatched: i + 1,
        rating: 4,
        ratingSystem: "stars_5",
      });
    }
    await ctx.db.insert("mediaEntries", {
      userId: acceptedFriend,
      title: "Popular Work",
      normalizedTitle: "popular work",
      catalogId,
      type: "movie",
      dateWatched: 500,
      rating: 5,
      ratingSystem: "stars_5",
    });
    await ctx.db.insert("mediaEntries", {
      userId: acceptedFriend,
      title: "Popular Unlinked",
      normalizedTitle: "popular unlinked",
      type: "book",
      dateWatched: 400,
      rating: 4,
      ratingSystem: "stars_5",
    });
    return { catalog: catalogId, friendId: acceptedFriend };
  });
  assert.ok(friendId);

  const catalogMatches = await viewer.query(api.users.getFriendsWhoRated, {
    catalogId: catalog, title: "Popular Work", type: "movie",
  });
  assert.deepEqual(
    catalogMatches.map((row) => [row.displayName, row.score]),
    [["Popular Friend", 5]]
  );
  const unlinkedMatches = await viewer.query(api.users.getFriendsWhoRated, {
    title: "Popular Unlinked", type: "book",
  });
  assert.deepEqual(
    unlinkedMatches.map((row) => [row.displayName, row.score]),
    [["Popular Friend", 4]]
  );
});

void test("friend feed includes started events ordered by dateStarted with minimal projection and privacy filtering", async () => {
  const { t, ids, viewer } = await setup();
  const { rawIds, catalogId } = await t.run(async (ctx) => {
    const catalogId = await ctx.db.insert("catalog", {
      title: "Started Work", type: "book", providerId: "started-work", fetchedAt: 1,
    });
    const older = await ctx.db.insert("currentlyItems", {
      userId: ids.friend,
      title: "Older Start",
      type: "book",
      dateStarted: 610,
      progress: 42,
      creator: "Private Author",
      notes: "Private notes",
      totalPages: 300,
      catalogId,
    });
    const newer = await ctx.db.insert("currentlyItems", {
      userId: ids.friend,
      title: "Newer Start",
      type: "book",
      dateStarted: 620,
      progress: 10,
      totalPages: 200,
      posterUrl: "https://example.com/newer.jpg",
    });
    const privateStarted = await ctx.db.insert("currentlyItems", {
      userId: ids.privateFriend,
      title: "Hidden Private Start",
      type: "movie",
      dateStarted: 1000,
      progress: 25,
    });
    const pendingStarted = await ctx.db.insert("currentlyItems", {
      userId: ids.pending,
      title: "Pending Start",
      type: "movie",
      dateStarted: 1000,
      progress: 25,
    });
    return {
      catalogId,
      rawIds: [older, newer, privateStarted, pendingStarted].map((id) => id as string),
    };
  });

  const feed = await viewer.query(api.users.getFriendActivity, {});
  const started = feed.filter((event) => event.kind === "started");
  assert.deepEqual(started.map((event) => [event.title, event.date]), [
    ["Newer Start", 620],
    ["Older Start", 610],
  ]);
  assert.equal(started[0].type, "book");
  assert.equal(started[0].posterUrl, "https://example.com/newer.jpg");
  assert.equal(started[0].score, null);
  assert.equal(started[0].catalogId, undefined);
  assert.equal(started[1].catalogId, catalogId);
  assert.equal(feed.some((event) => event.title === "Hidden Private Start"), false);
  assert.equal(feed.some((event) => event.title === "Pending Start"), false);
  for (const event of started) {
    for (const field of ["notes", "creator", "progress", "totalPages", "totalEpisodes", "userId", "_id"]) {
      assert.equal(field in event, false);
    }
    for (const rawId of rawIds) {
      assert.equal(event.id.includes(rawId), false);
    }
  }
});

void test("friend feed event IDs are opaque, deterministic, and unique per event", async () => {
  const { t, ids, viewer } = await setup();
  await t.withIdentity({ subject: ids.friend }).mutation(api.users.updateUserProfile, { displayName: "Kai", shareWishlist: true });
  const { rawIds, listId } = await t.run(async (ctx) => {
    await ctx.db.insert("wishlistItems", {
      userId: ids.friend, title: "Opaque Wishlist", type: "book", dateAdded: 300,
    });
    const list = await ctx.db.insert("lists", {
      userId: ids.friend, name: "Opaque List", isRanked: false,
      visibility: "public", createdAt: 400, updatedAt: 400,
    });
    await ctx.db.insert("mediaEntries", {
      userId: ids.friend, title: "Opaque Favourite", type: "movie",
      dateWatched: 10, isFavorite: true, favoritedAt: 500,
    });
    const [entries, wishlist, lists] = await Promise.all([
      ctx.db.query("mediaEntries").collect(),
      ctx.db.query("wishlistItems").collect(),
      ctx.db.query("lists").collect(),
    ]);
    return {
      listId: list,
      rawIds: [
        ...entries.map((entry) => entry._id as string),
        ...wishlist.map((item) => item._id as string),
        ...lists.map((row) => row._id as string),
      ],
    };
  });

  const feed = await viewer.query(api.users.getFriendActivity, {});
  assert.deepEqual(new Set(feed.map((event) => event.kind)), new Set(["finished", "wishlist", "favorite", "list"]));
  assert.equal(new Set(feed.map((event) => event.id)).size, feed.length);
  assert.equal(feed.find((event) => event.kind === "list")?.listId, listId);
  for (const event of feed) {
    for (const rawId of rawIds) {
      assert.equal(event.id.includes(rawId), false);
    }
  }
  assert.deepEqual(
    feed.map((event) => event.id),
    (await viewer.query(api.users.getFriendActivity, {})).map((event) => event.id)
  );
});

void test("yearly goals appear on visible profiles, respect showGoals, and stay visible to their owner", async () => {
  const { t, ids, viewer } = await setup();
  const friendClient = t.withIdentity({ subject: ids.friend });
  await friendClient.mutation(api.users.updateYearlyGoals, {
    yearlyGoals: [{ year: 2026, target: 24, type: "book" }],
  });

  const visible = await viewer.query(api.users.getPublicProfile, { targetUserId: ids.friend });
  assert.deepEqual(visible?.settings.yearlyGoals, [{ year: 2026, target: 24, type: "book" }]);

  await friendClient.mutation(api.users.updateUserProfile, {
    displayName: "Kai",
    profileVisibility: {
      showTopMovies: true,
      showJournalStats: true,
      showContributionGraph: true,
      showHeatmapAndScatter: true,
      showGoals: false,
    },
  });
  const friendView = await viewer.query(api.users.getPublicProfile, { targetUserId: ids.friend });
  assert.equal(friendView?.canViewFull, true);
  assert.equal(friendView?.settings.profileVisibility.showGoals, false);
  assert.equal(friendView?.settings.yearlyGoals, undefined);
  const ownView = await friendClient.query(api.users.getProfileByUsername, { username: "kai" });
  assert.equal(ownView.found, true);
  if (ownView.found) {
    assert.deepEqual(ownView.settings.yearlyGoals, [{ year: 2026, target: 24, type: "book" }]);
  }

  await friendClient.mutation(api.users.updateUserProfile, { displayName: "Kai", profilePrivacy: "private" });
  const hidden = await viewer.query(api.users.getPublicProfile, { targetUserId: ids.friend });
  assert.equal(hidden?.canViewFull, false);
  assert.equal(hidden?.settings.yearlyGoals, undefined);
});

void test("friend activity preserves privacy, ordering, and completeness across larger friend groups", async () => {
  const { t, ids, viewer } = await setup();
  await t.run(async (ctx) => {
    // Accepted private-profile friend: only an explicitly public list is visible.
    const privateAccepted = await ctx.db.insert("users", {});
    await ctx.db.insert("userSettings", {
      userId: privateAccepted,
      username: "privateaccepted",
      displayName: "Private Accepted",
      ratingSystem: "head_heart",
      profilePrivacy: "private",
      shareWishlist: true,
    });
    await ctx.db.insert("friendships", {
      requesterId: privateAccepted,
      addresseeId: ids.viewer,
      status: "accepted",
      createdAt: 1,
    });
    await ctx.db.insert("mediaEntries", {
      userId: privateAccepted,
      title: "Hidden Group Entry",
      type: "movie",
      dateWatched: 8_000_001,
      isFavorite: true,
      favoritedAt: 8_000_001,
    });
    await ctx.db.insert("wishlistItems", {
      userId: privateAccepted,
      title: "Hidden Group Wishlist",
      type: "book",
      dateAdded: 8_000_002,
    });
    await ctx.db.insert("lists", {
      userId: privateAccepted,
      name: "Public Only",
      isRanked: false,
      visibility: "public",
      createdAt: 8_000_000,
      updatedAt: 8_000_000,
    });

    // Accepted visible friends with bounded activity in every category.
    for (let i = 0; i < 12; i++) {
      const friend = await ctx.db.insert("users", {});
      await ctx.db.insert("userSettings", {
        userId: friend,
        username: `group${i}`,
        displayName: `Group ${i}`,
        ratingSystem: "head_heart",
        profilePrivacy: i % 2 === 0 ? "friends" : "public",
        shareWishlist: i % 3 === 0,
        profileVisibility: {
          showTopMovies: i % 2 === 0,
          showJournalStats: true,
          showContributionGraph: true,
          showHeatmapAndScatter: true,
          showGoals: true,
        },
      });
      await ctx.db.insert("friendships", {
        requesterId: i % 2 === 0 ? ids.viewer : friend,
        addresseeId: i % 2 === 0 ? friend : ids.viewer,
        status: "accepted",
        createdAt: 1,
      });
      await ctx.db.insert("mediaEntries", {
        userId: friend,
        title: `Group Entry ${i}`,
        type: "movie",
        dateWatched: 2000 + i,
        isFavorite: true,
        favoritedAt: 2500 + i,
      });
      await ctx.db.insert("wishlistItems", {
        userId: friend,
        title: `Group Wishlist ${i}`,
        type: "book",
        dateAdded: 3000 + i,
      });
      await ctx.db.insert("currentlyItems", {
        userId: friend,
        title: `Group Start ${i}`,
        type: "tvshow",
        dateStarted: 3500 + i,
        progress: 10,
      });
      await ctx.db.insert("lists", {
        userId: friend,
        name: `Group List ${i}`,
        isRanked: false,
        visibility: "public",
        createdAt: 4000 + i,
        updatedAt: 4000 + i,
      });
    }

    // Pending requests must not contribute even with newer activity.
    for (let i = 0; i < 8; i++) {
      const pending = await ctx.db.insert("users", {});
      await ctx.db.insert("userSettings", {
        userId: pending,
        username: `pending${i}`,
        displayName: `Pending ${i}`,
        ratingSystem: "head_heart",
        profilePrivacy: "public",
      });
      await ctx.db.insert("friendships", {
        requesterId: pending,
        addresseeId: ids.viewer,
        status: "pending",
        createdAt: 1,
      });
      await ctx.db.insert("mediaEntries", {
        userId: pending,
        title: `Pending Entry ${i}`,
        type: "movie",
        dateWatched: 9_000_000 + i,
      });
    }
  });

  const feed = await viewer.query(api.users.getFriendActivity, {});
  assert.equal(feed.length, 8);
  assert.equal(feed[0].kind, "list");
  assert.equal(feed[0].title, "Public Only");
  assert.equal(feed[0].date, 8_000_000);
  assert.equal(feed[0].friend.displayName, "Private Accepted");
  assert.equal(feed[0].friend.username, "privateaccepted");
  assert.equal(feed[0].friend.avatarUrl, undefined);
  assert.equal(feed.some((event) => event.title.startsWith("Pending")), false);
  assert.equal(feed.some((event) => event.title.startsWith("Hidden Group")), false);
  assert.equal(feed.some((event) => event.friend.username === "privateaccepted" && event.kind !== "list"), false);
  assert.equal(feed.some((event) => event.title.startsWith("Group ")), true);
  assert.equal(new Set(feed.map((event) => event.id)).size, 8);
  assert.deepEqual(feed, await viewer.query(api.users.getFriendActivity, {}));

  await t.run(async (ctx) => {
    const rows = await ctx.db.query("friendships").collect();
    for (const row of rows) {
      if (row.status === "accepted") await ctx.db.delete("friendships", row._id);
    }
  });
  assert.deepEqual(await viewer.query(api.users.getFriendActivity, {}), []);
});
