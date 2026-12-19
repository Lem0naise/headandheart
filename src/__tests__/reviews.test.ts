import { parseRoutePath, routeToPath } from "../urlState";
import assert from "node:assert/strict";
import { test } from "node:test";
import { convexTest } from "convex-test";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";

async function setup() {
  const t = convexTest(schema, {
    "./_generated/api.js": () => import("../../convex/_generated/api"),
    "./mediaEntries.ts": () => import("../../convex/mediaEntries"),
    "./reviews.ts": () => import("../../convex/reviews"),
    "./users.ts": () => import("../../convex/users"),
  });
  const ids = await t.run(async (ctx) => {
    const owner = await ctx.db.insert("users", {});
    const visitor = await ctx.db.insert("users", {});
    const settings = await ctx.db.insert("userSettings", {
      userId: owner,
      username: "alex",
      ratingSystem: "head_heart",
      profilePrivacy: "public",
    });
    const entryId = await ctx.db.insert("mediaEntries", {
      userId: owner,
      type: "movie",
      title: "Arrival",
      notes: "Loved it",
      dateWatched: 1,
    });
    return { owner, visitor, settings, entryId };
  });
  const owner = t.withIdentity({ subject: ids.owner });
  const visitor = t.withIdentity({ subject: ids.visitor });
  return { t, ids, owner, visitor };
}

void test("published reviews expose a flat snapshot until the entry is republished", async () => {
  const { t, ids, owner, visitor } = await setup();
  assert.equal(await owner.query(api.reviews.getMyReview, { entryId: ids.entryId }), null);

  const reviewId = await owner.mutation(api.reviews.publish, {
    entryId: ids.entryId,
    showUsername: true,
  });
  assert.equal(typeof reviewId, "string");
  assert.deepEqual(
    await owner.query(api.reviews.getMyReview, { entryId: ids.entryId }),
    { reviewId, showUsername: true },
  );

  for (const viewer of [t, visitor, owner]) {
    const review = await viewer.query(api.reviews.getPublicReview, { reviewId });
    assert.ok(review);
    assert.equal(review.title, "Arrival");
    assert.equal(review.notes, "Loved it");
    assert.equal(review.username, "alex");
  }

  await t.run((ctx) =>
    ctx.db.patch("mediaEntries", ids.entryId, {
      title: "Arrival (Director's Cut)",
      notes: "Even better on a rewatch",
    }),
  );
  const stillSnapshot = await t.query(api.reviews.getPublicReview, { reviewId });
  assert.ok(stillSnapshot);
  assert.equal(stillSnapshot.title, "Arrival");
  assert.equal(stillSnapshot.notes, "Loved it");

  const updatedReviewId = await owner.mutation(api.reviews.publish, {
    entryId: ids.entryId,
    showUsername: false,
  });
  assert.deepEqual(
    await owner.query(api.reviews.getMyReview, { entryId: ids.entryId }),
    { reviewId: updatedReviewId, showUsername: false },
  );
  assert.equal(updatedReviewId, reviewId);
  const updated = await visitor.query(api.reviews.getPublicReview, {
    reviewId: updatedReviewId,
  });
  assert.ok(updated);
  assert.equal(updated.title, "Arrival (Director's Cut)");
  assert.equal(updated.notes, "Even better on a rewatch");
  assert.equal(updated.username, undefined);
});

void test("only the entry owner can publish or unpublish, and unpublish revokes access", async () => {
  const { t, ids, owner, visitor } = await setup();

  await assert.rejects(
    t.mutation(api.reviews.publish, { entryId: ids.entryId, showUsername: true }),
  );
  await assert.rejects(
    visitor.mutation(api.reviews.publish, { entryId: ids.entryId, showUsername: true }),
  );

  const reviewId = await owner.mutation(api.reviews.publish, {
    entryId: ids.entryId,
    showUsername: true,
  });
  assert.equal(await visitor.query(api.reviews.getMyReview, { entryId: ids.entryId }), null);

  await assert.rejects(
    t.mutation(api.reviews.unpublish, { entryId: ids.entryId }),
  );
  await assert.rejects(
    visitor.mutation(api.reviews.unpublish, { entryId: ids.entryId }),
  );
  assert.ok(await t.query(api.reviews.getPublicReview, { reviewId }));
  assert.deepEqual(
    await owner.query(api.reviews.getMyReview, { entryId: ids.entryId }),
    { reviewId, showUsername: true },
  );

  await owner.mutation(api.reviews.unpublish, { entryId: ids.entryId });
  assert.equal(await owner.query(api.reviews.getMyReview, { entryId: ids.entryId }), null);
  assert.equal(await t.query(api.reviews.getPublicReview, { reviewId }), null);
});

void test("public reviews remain accessible with a private profile", async () => {
  const { t, ids, owner, visitor } = await setup();
  const reviewId = await owner.mutation(api.reviews.publish, {
    entryId: ids.entryId,
    showUsername: true,
  });
  assert.ok(await t.query(api.reviews.getPublicReview, { reviewId }));
  assert.ok(await visitor.query(api.reviews.getPublicReview, { reviewId }));

  await t.run((ctx) =>
    ctx.db.patch("userSettings", ids.settings, { profilePrivacy: "private" }),
  );
  assert.equal((await t.query(api.reviews.getPublicReview, { reviewId }))?.username, "alex");
  assert.ok(await visitor.query(api.reviews.getPublicReview, { reviewId }));
  assert.deepEqual(
    await owner.query(api.reviews.getMyReview, { entryId: ids.entryId }),
    { reviewId, showUsername: true },
  );

  await t.run((ctx) =>
    ctx.db.patch("userSettings", ids.settings, { profilePrivacy: "public" }),
  );
  const visibleAgain = await t.query(api.reviews.getPublicReview, { reviewId });
  assert.ok(visibleAgain);
  assert.equal(visibleAgain.username, "alex");
});

void test("deleting the entry removes its public and owner review state", async () => {
  const { t, ids, owner } = await setup();
  const reviewId = await owner.mutation(api.reviews.publish, {
    entryId: ids.entryId,
    showUsername: false,
  });
  const anonymous = await t.query(api.reviews.getPublicReview, { reviewId });
  assert.ok(anonymous);
  assert.equal(anonymous.title, "Arrival");
  assert.equal(anonymous.notes, "Loved it");
  assert.equal(anonymous.username, undefined);

  await owner.mutation(api.mediaEntries.deleteMediaEntry, { id: ids.entryId });
  assert.equal(await t.query(api.reviews.getPublicReview, { reviewId }), null);
  assert.equal(await owner.query(api.reviews.getMyReview, { entryId: ids.entryId }), null);
});

void test("changing the byline never republishes private edits or exposes journal fields", async () => {
  const { t, ids, owner, visitor } = await setup();
  const entryId = ids.entryId;
  const reviewId = await owner.mutation(api.reviews.publish, { entryId, showUsername: true });
  await t.run(ctx => ctx.db.patch("mediaEntries", entryId, {
    notes: "Private draft", tags: ["secret"], isFavorite: true,
  }));
  await assert.rejects(visitor.mutation(api.reviews.setAttribution, { entryId, showUsername: false }));
  await owner.mutation(api.reviews.setAttribution, { entryId, showUsername: false });
  const result = await t.query(api.reviews.getPublicReview, { reviewId });
  assert.ok(result?.publishedAt);
  assert.deepEqual(result, { reviewId, publishedAt: result.publishedAt,
    title: "Arrival", type: "movie", dateWatched: 1, notes: "Loved it",
  });
  await owner.mutation(api.mediaEntries.moveItemStatus, {
    fromStatus: "library", toStatus: "wishlist", libraryId: entryId,
    title: "Arrival", type: "movie", date: 2,
  });
  assert.equal(await t.query(api.reviews.getPublicReview, { reviewId }), null);
  assert.equal(await t.query(api.reviews.getPublicReview, { reviewId: "bad-id" }), null);
});

void test("review links round trip independently of the username", () => {
  const route = parseRoutePath("/r/abc123/");
  assert.deepEqual(route, { kind: "review", reviewId: "abc123" });
  assert.equal(routeToPath(route), "/r/abc123");
  assert.equal(parseRoutePath("/r/abc123/other").kind, "home");
});

void test("archive requires explicit opt-in, hides anonymous entries and tracks byline changes", async () => {
  const { t, ids, owner, visitor } = await setup();
  const entryId = ids.entryId;
  const reviewId = await owner.mutation(api.reviews.publish, { entryId, showUsername: true });
  const args = { username: "Alex" };
  assert.equal(await t.query(api.reviews.getArchive, args), null);
  await owner.mutation(api.users.updateUserProfile, {
    displayName: "Alex", profilePrivacy: "private", publicReviewArchive: true,
  });
  assert.equal((await t.query(api.reviews.getArchive, args))?.reviews[0].reviewId, reviewId);
  await owner.mutation(api.reviews.setAttribution, { entryId, showUsername: false });
  assert.deepEqual((await visitor.query(api.reviews.getArchive, args))?.reviews, []);
  assert.equal((await t.query(api.reviews.getPublicReview, { reviewId }))?.archiveUsername, undefined);
  await owner.mutation(api.reviews.setAttribution, { entryId, showUsername: true });
  await owner.mutation(api.users.updateUserProfile, { displayName: "Alex", publicReviewArchive: false });
  assert.equal(await t.query(api.reviews.getArchive, args), null);
  assert.ok(await t.query(api.reviews.getPublicReview, { reviewId }));
});

void test("archive filters by publication time and type with spoiler-safe pagination", async () => {
  const { t, ids, owner } = await setup();
  await t.run(ctx => ctx.db.patch("userSettings", ids.settings, { publicReviewArchive: true }));
  const first = await owner.mutation(api.reviews.publish, { entryId: ids.entryId, showUsername: true });
  const entryId = await t.run(ctx => ctx.db.insert("mediaEntries", {
    title: "Dune", type: "book", dateWatched: 0, userId: ids.owner, notesSpoiler: true, notes: "secret",
  }));
  const second = await owner.mutation(api.reviews.publish, { entryId, showUsername: true });
  const args = { username: "alex", limit: 1 };
  const page = await t.query(api.reviews.getArchive, args);
  assert.ok(page?.nextBefore);
  assert.equal(page.reviews[0].reviewId, second);
  assert.doesNotMatch(JSON.stringify(page), /secret|userId|entryId/);
  const older = await t.query(api.reviews.getArchive, { ...args, before: page.nextBefore });
  assert.equal(older?.reviews[0].reviewId, first);
  assert.equal(older?.nextBefore, null);
  assert.equal((await t.query(api.reviews.getArchive, { ...args, type: "movie" }))?.reviews[0].reviewId, first);
  assert.equal((await t.query(api.reviews.getArchive, { ...args, since: page.nextBefore }))?.nextBefore, null);
  await owner.mutation(api.reviews.unpublish, { entryId });
  assert.equal((await t.query(api.reviews.getArchive, args))?.reviews[0].reviewId, first);
});

void test("publication requires written notes even with a rating, including on update", async () => {
  const { t, ids, owner } = await setup();
  const entryId = ids.entryId;
  const publish = () => owner.mutation(api.reviews.publish, { entryId, showUsername: false });
  for (const notes of [undefined, "", "   \n\t "]) {
    await t.run(ctx => ctx.db.patch("mediaEntries", entryId, { notes, ratingSystem: "stars_5", rating: 5 }));
    await assert.rejects(publish(), /Write a review/);
    assert.equal(await owner.query(api.reviews.getMyReview, { entryId }), null);
  }
  await t.run(ctx => ctx.db.patch("mediaEntries", entryId, { notes: "Loved it." }));
  const reviewId = await publish();
  await t.run(ctx => ctx.db.patch("mediaEntries", entryId, {
    notes: undefined, ratingSystem: "head_heart", headRating: 5, heartRating: 5, rating: undefined,
  }));
  await assert.rejects(publish(), /Write a review/);
  assert.equal((await t.query(api.reviews.getPublicReview, { reviewId }))?.notes, "Loved it.");
  await owner.mutation(api.reviews.unpublish, { entryId });
  assert.equal(await t.query(api.reviews.getPublicReview, { reviewId }), null);
});

void test("sync is owner-only, refreshes immediately, freezes on disable and revokes empty reviews", async () => {
  const { t, ids: { entryId }, owner, visitor } = await setup();
  const reviewId = await owner.mutation(api.reviews.publish, { entryId, showUsername: false });
  const read = () => t.query(api.reviews.getPublicReview, { reviewId });
  const edit = (notes: string) => owner.mutation(api.mediaEntries.updateMediaEntry, { id: entryId, notes });
  await edit("Draft");
  await assert.rejects(visitor.mutation(api.reviews.setSync, { entryId, sync: true }));
  assert.equal((await read())?.notes, "Loved it");
  await owner.mutation(api.reviews.setSync, { entryId, sync: true });
  assert.equal((await read())?.notes, "Draft");
  await edit("New version");
  assert.equal((await read())?.notes, "New version");
  assert.equal((await read())?.username, undefined);
  await owner.mutation(api.reviews.setSync, { entryId, sync: false });
  await edit("Private");
  assert.equal((await read())?.notes, "New version");
  await owner.mutation(api.reviews.setSync, { entryId, sync: true });
  await edit("   ");
  assert.equal(await read(), null);
});

void test("profile preview never includes restricted profiles or library fields", async () => {
  const { t, ids, owner } = await setup();
  const args = { username: "alex" };
  assert.deepEqual(await t.query(api.users.getPublicProfilePreview, args), { username: "alex", avatarUrl: null });
  for (const profilePrivacy of ["friends", "private"] as const) {
    await t.run(ctx => ctx.db.patch("userSettings", ids.settings, { profilePrivacy }));
    assert.equal(await owner.query(api.users.getPublicProfilePreview, args), null);
  }
});
