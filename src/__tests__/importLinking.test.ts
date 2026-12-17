import assert from "node:assert/strict";
import { test } from "node:test";
import { convexTest } from "convex-test";
import schema from "../../convex/schema";
import { api, internal } from "../../convex/_generated/api";

async function importFixture() {
  const t = convexTest(schema, {
    "./_generated/api.js": () => import("../../convex/_generated/api"),
    "./catalog.ts": () => import("../../convex/catalog"),
    "./lookup.ts": () => import("../../convex/lookup"),
    "./wishlist.ts": () => import("../../convex/wishlist"),
    "./currently.ts": () => import("../../convex/currently"),
    "./mediaEntries.ts": () => import("../../convex/mediaEntries"),
    "./mediaImport.ts": () => import("../../convex/mediaImport"),
  });
  const ids = await t.run(async (ctx) => ({
    viewer: await ctx.db.insert("users", {}),
    other: await ctx.db.insert("users", {}),
  }));
  return {
    t,
    ids,
    viewer: t.withIdentity({ subject: ids.viewer }),
    other: t.withIdentity({ subject: ids.other }),
  };
}

async function waitForScheduled(t: { finishInProgressScheduledFunctions: () => Promise<void> }) {
  await new Promise((resolve) => setTimeout(resolve, 25));
  await t.finishInProgressScheduledFunctions();
}

void test("imports reuse catalog links from existing Head & Heart media entries without provider lookups", async () => {
  const { t, viewer, ids } = await importFixture();
  const arrivalCatalog = await t.mutation(internal.catalog.upsert, {
    type: "movie",
    providerId: "500",
    title: "Arrival",
    creator: "Denis Villeneuve",
    posterUrl: "https://example.com/arrival.jpg",
  });
  await t.run(async (ctx) => {
    await ctx.db.insert("mediaEntries", {
      userId: ids.other,
      title: "Arrival",
      normalizedTitle: "arrival",
      type: "movie",
      dateWatched: 1,
      catalogId: arrivalCatalog,
    });
  });

  const result = await viewer.mutation(api.mediaImport.importMediaRows, {
    mode: "add",
    duplicateStrategy: "skip",
    rows: [{
      status: "library",
      title: "  ARRIVAL ",
      type: "movie",
      date: 100,
      rating: 4.5,
      ratingSystem: "stars_5",
    }],
  });
  assert.equal(result.imported, 1);
  assert.equal(result.backfillTargets.length, 1);
  assert.equal(result.backfillTargets[0].needsCatalog, true);

  const jobId = await viewer.mutation(api.mediaImport.startBackfillJob, {
    targets: [{
      status: "library",
      id: result.backfillTargets[0].id,
    }],
  });
  assert.ok(jobId);
  await waitForScheduled(t);

  const workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  const imported = workspace.library[0];
  assert.equal(imported.catalogId, arrivalCatalog);
  assert.equal(imported.creator, "Denis Villeneuve");
  assert.equal(imported.posterUrl, "https://example.com/arrival.jpg");
});

void test("imports reuse a linked catalog from another status of the same user", async () => {
  const { t, viewer } = await importFixture();
  const ownCatalogId = await t.mutation(internal.catalog.upsert, {
    type: "movie",
    providerId: "502",
    title: "Stalker",
    creator: "Andrei Tarkovsky",
    posterUrl: "https://example.com/stalker.jpg",
  });
  await viewer.mutation(api.wishlist.addWishlistItem, {
    title: "Stalker",
    type: "movie",
    dateAdded: 1,
    catalogId: ownCatalogId,
  });
  const result = await viewer.mutation(api.mediaImport.importMediaRows, {
    mode: "add",
    duplicateStrategy: "skip",
    rows: [{
      status: "library",
      title: "Stalker",
      type: "movie",
      date: 100,
      rating: 5,
      ratingSystem: "stars_5",
    }],
  });
  assert.equal(result.imported, 1);
  assert.equal(result.backfillTargets.length, 0);
  const workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  assert.equal(workspace.library[0].catalogId, ownCatalogId);
  assert.equal(workspace.library[0].creator, "Andrei Tarkovsky");
});

void test("ambiguous same-title remakes are left for provider resolution", async () => {
  const { t, viewer, ids } = await importFixture();
  const original = await t.mutation(internal.catalog.upsert, {
    type: "movie",
    providerId: "601",
    title: "Dune",
  });
  const remake = await t.mutation(internal.catalog.upsert, {
    type: "movie",
    providerId: "602",
    title: "Dune",
  });
  await t.run(async (ctx) => {
    await ctx.db.insert("mediaEntries", {
      userId: ids.other,
      title: "Dune",
      normalizedTitle: "dune",
      type: "movie",
      dateWatched: 1,
      catalogId: original,
    });
    const second = await ctx.db.insert("users", {});
    await ctx.db.insert("mediaEntries", {
      userId: second,
      title: "Dune",
      normalizedTitle: "dune",
      type: "movie",
      dateWatched: 2,
      catalogId: remake,
    });
  });
  const result = await viewer.mutation(api.mediaImport.importMediaRows, {
    mode: "add",
    duplicateStrategy: "skip",
    rows: [{
      status: "library",
      title: "Dune",
      type: "movie",
      date: 100,
    }],
  });
  assert.equal(result.imported, 1);
  assert.equal(result.backfillTargets.length, 1);
  assert.equal(result.backfillTargets[0].needsCatalog, true);
  const workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  assert.equal(workspace.library[0].catalogId, undefined);
});

void test("background backfill job reuses local matches and completes on the server", async () => {
  const { t, viewer, ids } = await importFixture();
  const catalogId = await t.mutation(internal.catalog.upsert, {
    type: "movie",
    providerId: "701",
    title: "Under the Skin",
    creator: "Jonathan Glazer",
    posterUrl: "https://example.com/under-the-skin.jpg",
  });
  const entryId = await t.run(async (ctx) => {
    await ctx.db.insert("mediaEntries", {
      userId: ids.other,
      title: "Under the Skin",
      normalizedTitle: "under the skin",
      type: "movie",
      dateWatched: 1,
      catalogId,
    });
    return ctx.db.insert("mediaEntries", {
      userId: ids.viewer,
      title: "Under the Skin",
      normalizedTitle: "under the skin",
      type: "movie",
      dateWatched: 2,
    });
  });

  const jobId = await viewer.mutation(api.mediaImport.startBackfillJob, {
    targets: [{ status: "library", id: entryId }],
  });
  assert.ok(jobId);
  const started = await viewer.query(api.mediaImport.getBackfillJob, { jobId });
  assert.ok(started);
  assert.equal(started.total, 1);

  await waitForScheduled(t);
  const finished = await viewer.query(api.mediaImport.getBackfillJob, { jobId });
  assert.equal(finished?.status, "done");
  assert.equal(finished?.processed, 1);
  assert.equal(finished?.enriched, 1);

  const workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  const item = workspace.library.find((row) => row._id === entryId)!;
  assert.equal(item.catalogId, catalogId);
  assert.equal(item.creator, "Jonathan Glazer");
  assert.equal(item.posterUrl, "https://example.com/under-the-skin.jpg");
});

void test("background backfill continues across multiple batches", async () => {
  const { t, viewer, ids } = await importFixture();
  const catalogId = await t.mutation(internal.catalog.upsert, {
    type: "movie",
    providerId: "702",
    title: "Batch Test Film",
    creator: "Batch Director",
    posterUrl: "https://example.com/batch.jpg",
  });
  const entryIds = await t.run(async (ctx) => {
    await ctx.db.insert("mediaEntries", {
      userId: ids.other,
      title: "Batch Test Film",
      normalizedTitle: "batch test film",
      type: "movie",
      dateWatched: 1,
      catalogId,
    });
    const idsCreated: string[] = [];
    for (let i = 0; i < 12; i++) {
      idsCreated.push(
        await ctx.db.insert("mediaEntries", {
          userId: ids.viewer,
          title: "Batch Test Film",
          normalizedTitle: "batch test film",
          type: "movie",
          dateWatched: 2 + i,
        })
      );
    }
    return idsCreated;
  });

  const jobId = await viewer.mutation(api.mediaImport.startBackfillJob, {
    targets: entryIds.map((id) => ({ status: "library" as const, id })),
  });
  assert.ok(jobId);
  await waitForScheduled(t);
  await new Promise((resolve) => setTimeout(resolve, 300));
  await t.finishInProgressScheduledFunctions();
  const finished = await viewer.query(api.mediaImport.getBackfillJob, { jobId });
  assert.equal(finished?.status, "done");
  assert.equal(finished?.processed, 12);
  assert.equal(finished?.enriched, 12);
  const workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  assert.equal(workspace.library.filter((item) => item.catalogId === catalogId).length, 12);
});

void test("background backfill job fetches provider metadata when no local match exists", async (context) => {
  const { t, viewer, ids } = await importFixture();
  const oldKey = process.env.TMDB_API_KEY;
  process.env.TMDB_API_KEY = "fixture";
  context.after(() => {
    if (oldKey === undefined) delete process.env.TMDB_API_KEY;
    else process.env.TMDB_API_KEY = oldKey;
  });
  context.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    if (url.pathname === "/3/search/movie") {
      return Response.json({
        results: [{
          id: 4242,
          title: "Provider Test Film",
          release_date: "2020-01-01",
          poster_path: "/poster.jpg",
        }],
      });
    }
    if (url.pathname === "/3/movie/4242/credits") {
      return Response.json({ crew: [{ job: "Director", name: "Test Director" }] });
    }
    if (url.pathname === "/3/movie/4242") {
      return Response.json({
        id: 4242,
        title: "Provider Test Film",
        release_date: "2020-01-01",
        poster_path: "/poster.jpg",
        credits: { crew: [{ job: "Director", name: "Test Director" }] },
        vote_average: 7.5,
        vote_count: 20,
      });
    }
    throw new Error(`Unexpected fetch: ${url.pathname}`);
  });

  const entryId = await t.run((ctx) => ctx.db.insert("wishlistItems", {
    userId: ids.viewer,
    title: "Provider Test Film",
    type: "movie",
    dateAdded: 10,
  }));
  const jobId = await viewer.mutation(api.mediaImport.startBackfillJob, {
    targets: [{ status: "wishlist", id: entryId }],
  });
  assert.ok(jobId);
  await waitForScheduled(t);
  const finished = await viewer.query(api.mediaImport.getBackfillJob, { jobId });
  assert.equal(finished?.status, "done");
  assert.equal(finished?.enriched, 1);

  const workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  const item = workspace.wishlist[0];
  assert.ok(item.catalogId);
  assert.equal(item.creator, "Test Director");
  assert.match(item.posterUrl ?? "", /poster\.jpg$/);
});
