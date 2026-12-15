import assert from "node:assert/strict";
import { test } from "node:test";
import { convexTest } from "convex-test";
import schema from "../../convex/schema";
import { api, internal } from "../../convex/_generated/api";
import { parseRoutePath, routeToPath } from "../urlState";
import { findExistingMediaMatch, getNormalizedScore } from "../types";
import { parseCsvImport } from "../importers";
import { rankCatalogMatches } from "../../convex/catalogSearch";
import type { Id } from "../../convex/_generated/dataModel";

async function catalogFixture() {
  const t = convexTest(schema, {
    "./_generated/api.js": () => import("../../convex/_generated/api"),
    "./catalog.ts": () => import("../../convex/catalog"),
    "./lookup.ts": () => import("../../convex/lookup"),
    "./wishlist.ts": () => import("../../convex/wishlist"),
    "./currently.ts": () => import("../../convex/currently"),
    "./mediaEntries.ts": () => import("../../convex/mediaEntries"),
    "./mediaImport.ts": () => import("../../convex/mediaImport"),
  });
  const viewer = t.withIdentity({ subject: await t.run(ctx => ctx.db.insert("users", {})) });
  return { t, viewer };
}

void test("all five media types resolve by provider ID, share a cache and expose no journal data", async (context) => {
  const { t, viewer } = await catalogFixture();
  const calls: string[] = [];
  const oldKey = process.env.TMDB_API_KEY;
  process.env.TMDB_API_KEY = "fixture";
  context.after(() => {
    if (oldKey === undefined) delete process.env.TMDB_API_KEY;
    else process.env.TMDB_API_KEY = oldKey;
  });
  context.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    calls.push(url.pathname);
    if (url.pathname.endsWith("/credits")) return Response.json({ crew: [{ job: "Director", name: "Example" }] });
    if (url.hostname === "api.themoviedb.org") return Response.json({
      id: 123, title: "Example", name: "Example", vote_average: 7.64, vote_count: 101,
      credits: { crew: [{ job: "Director", name: "Example" }] },
    });
    if (url.pathname.endsWith("ratings.json")) return Response.json({ summary: { average: 3.82, count: 10 } });
    if (url.hostname === "openlibrary.org") return Response.json({
      title: "Example", key: "/works/OL123W", first_publish_year: 1990,
    });
    return Response.json({ query: { pages: { "123": { pageid: 123, title: "Example", ns: 0, extract: "Game" } } } });
  });
  const ids = new Set<string>();
  for (const type of ["movie", "tvshow", "book", "videogame", "boardgame"] as const) {
    const args = { type, providerId: type === "book" ? "OL123W" : "123" };
    const id = await viewer.action(api.lookup.resolveCatalog, args);
    assert.ok(id);
    ids.add(id);
    const count = calls.length;
    assert.equal(await viewer.action(api.lookup.resolveCatalog, args), id);
    assert.equal(calls.length, count);
    const page = await t.query(api.catalog.get, { id });
    assert.equal(page?.type, type);
    assert.equal(page?.globalRating, type.endsWith("game") ? undefined : 3.8);
    assert.ok(page && !("userId" in page) && !("notes" in page) && !("fetchedAt" in page));
    assert.equal(routeToPath(parseRoutePath("/media/abc123")), "/media/abc123");
    assert.deepEqual(await t.query(api.catalog.search, { type, text: "Example" }), []);
    const results = await viewer.query(api.catalog.search, { type, text: "Example" });
    assert.deepEqual(results.map(r => r.catalogId), [id]);
  }
  assert.equal(ids.size, 5);
  await assert.rejects(t.action(api.lookup.resolveCatalog, { type: "movie", providerId: "123" }));
  assert.equal(await viewer.action(api.lookup.resolveCatalog, { type: "book", providerId: "../123" }), null);
  assert.equal(await t.query(api.catalog.get, { id: "bad" }), null);
});

void test("two users can log a film independently, move it and distinguish a remake", async () => {
  const { t, viewer } = await catalogFixture();
  const other = t.withIdentity({ subject: await t.run(ctx => ctx.db.insert("users", {})) });
  const movie = { type: "movie" as const, providerId: "12", title: "Solaris", globalRating: 3.8 };
  const id = await t.mutation(internal.catalog.upsert, movie);
  assert.equal(await t.mutation(internal.catalog.upsert, { ...movie, year: "1972" }), id);
  const remake = await t.mutation(internal.catalog.upsert, { ...movie, providerId: "13", year: "2002" });
  const data = { title: movie.title, type: movie.type, catalogId: id };
  await assert.rejects(viewer.mutation(api.wishlist.addWishlistItem, { ...data, type: "book", dateAdded: 1 }));
  const wishlistItemId = await viewer.mutation(api.wishlist.addWishlistItem, { ...data, dateAdded: 1 });
  await viewer.mutation(api.currently.promoteToCurrently, { wishlistItemId });
  const current = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!.currently[0];
  assert.equal(current.catalogId, id);
  await viewer.mutation(api.currently.completeCurrently, {
    currentlyItemId: current._id, dateWatched: 2, headRating: 4, heartRating: 3, notes: "private",
  });
  await other.mutation(api.mediaEntries.addMediaEntry, { ...data, dateWatched: 3, notes: "other" });
  const workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  assert.equal(workspace.library[0].catalogId, id);
  assert.equal(workspace.library[0].notes, "private");
  const score = getNormalizedScore(workspace.library[0])!;
  const [rating] = await viewer.query(api.catalog.ratings, { ids: [id, id] });
  assert.equal((score - rating.globalRating!).toFixed(1), "-0.3");
  const personal = { ...workspace, settings: { ratingSystem: "head_heart" as const } };
  assert.equal(findExistingMediaMatch(personal, "Solaris", "movie", "library", remake), null);
  assert.equal(findExistingMediaMatch(personal, "Alternate title", "movie", "library", id)?.catalogId, id);
  const csv = [
    "status,title,type,headRating,heartRating,date,notes,posterUrl,progress,totalPages,totalEpisodes,catalogId",
    ...[id, remake].map(key => `library,Solaris,movie,4,3,2026-01-10,,,,,,${key}`),
  ].join("\n");
  const { rows } = parseCsvImport(csv, "backup.csv");
  assert.deepEqual(rows.map(row => row.catalogId), [id, remake]);
  await viewer.mutation(api.mediaImport.importMediaRows, { mode: "add", duplicateStrategy: "skip", rows });
  const imported = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  assert.deepEqual(imported.library.map(row => row.catalogId), [id, remake]);
});


void test("catalogue search ignores common-word-only matches and ranks exact titles first", () => {
  const books = [
    { title: "Stories of Your Life and Others" },
    { title: "The Restaurant at the End of the Universe" },
    { title: "The Long Dark Tea-Time of the Soul" },
    { title: "House of Leaves" },
    { title: "House of Leaves: A Study Guide" },
  ];
  assert.deepEqual(
    rankCatalogMatches(books, "House of Leaves").map((b) => b.title),
    ["House of Leaves", "House of Leaves: A Study Guide"]
  );
  const movies = [
    { title: "The Truman Show" },
    { title: "The Rocky Horror Picture Show" },
    { title: "Behind the Music: The Rocky Horror Picture Show" },
  ];
  assert.deepEqual(
    rankCatalogMatches(movies, "Rocky Horror Picture Show").map((m) => m.title),
    ["The Rocky Horror Picture Show", "Behind the Music: The Rocky Horror Picture Show"]
  );
});


void test("catalogue search query filters out records that only share stop words", async () => {
  const { t, viewer } = await catalogFixture();
  for (const title of [
    "Stories of Your Life and Others",
    "The Restaurant at the End of the Universe",
    "The Long Dark Tea-Time of the Soul",
    "House of Leaves",
  ]) {
    await t.mutation(internal.catalog.upsert, {
      type: "book", providerId: String(title.length), title,
    });
  }
  const matches = await viewer.query(api.catalog.search, { type: "book", text: "House of Leaves" });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].title, "House of Leaves");
});


void test("manual review route parses without being linked from other routes", () => {
  assert.deepEqual(parseRoutePath("/manualreview"), { kind: "manualreview" });
  assert.equal(routeToPath({ kind: "manualreview" }), "/manualreview");
});

void test("import backfill reports missing catalogue links and patchImportedMetadata attaches them", async () => {
  const { t, viewer } = await catalogFixture();
  const catalogId = await t.mutation(internal.catalog.upsert, {
    type: "movie", providerId: "555", title: "Example",
  });
  const imported = await viewer.mutation(api.mediaImport.importMediaRows, {
    mode: "add",
    duplicateStrategy: "skip",
    rows: [{
      status: "wishlist",
      title: "Example",
      type: "movie",
      date: 1,
      posterUrl: "https://example.com/poster.jpg",
      creator: "Example",
    }],
  });
  assert.equal(imported.backfillTargets.length, 1);
  assert.equal(imported.backfillTargets[0].needsCatalog, true);
  assert.equal(imported.backfillTargets[0].needsPoster, false);
  assert.equal(imported.backfillTargets[0].needsCreator, false);

  const id = imported.backfillTargets[0].id as Id<"wishlistItems">;
  assert.equal(
    await viewer.mutation(api.mediaImport.patchImportedMetadata, {
      target: { status: "wishlist", id },
      catalogId,
    }),
    true
  );
  const workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  assert.equal(workspace.wishlist[0].catalogId, catalogId);
  assert.equal(
    await viewer.mutation(api.mediaImport.patchImportedMetadata, {
      target: { status: "wishlist", id },
      catalogId,
    }),
    false
  );

  const alreadyLinked = await viewer.mutation(api.mediaImport.importMediaRows, {
    mode: "add",
    duplicateStrategy: "skip",
    rows: [{
      status: "wishlist",
      title: "Linked",
      type: "movie",
      date: 2,
      catalogId,
    }],
  });
  assert.equal(alreadyLinked.backfillTargets.length, 0);
});


void test("manual review access is restricted to allowlisted immutable user IDs", async (context) => {
  const old = process.env.MANUAL_REVIEW_USER_IDS;
  context.after(() => {
    if (old === undefined) delete process.env.MANUAL_REVIEW_USER_IDS;
    else process.env.MANUAL_REVIEW_USER_IDS = old;
  });
  const t = convexTest(schema, {
    "./_generated/api.js": () => import("../../convex/_generated/api"),
    "./catalogReview.ts": () => import("../../convex/catalogReview"),
  });
  const ids = await t.run(async (ctx) => ({
    allowed: await ctx.db.insert("users", { email: "dev@example.com" }),
    other: await ctx.db.insert("users", { email: "other@example.com" }),
  }));
  process.env.MANUAL_REVIEW_USER_IDS = ids.allowed;
  assert.equal((await t.withIdentity({ subject: ids.allowed }).query(api.catalogReview.access, {})).allowed, true);
  assert.equal((await t.withIdentity({ subject: ids.other }).query(api.catalogReview.access, {})).allowed, false);
  assert.equal((await t.query(api.catalogReview.access, {})).allowed, false);
  process.env.MANUAL_REVIEW_USER_IDS = "";
  assert.equal((await t.withIdentity({ subject: ids.allowed }).query(api.catalogReview.access, {})).allowed, false);
});
