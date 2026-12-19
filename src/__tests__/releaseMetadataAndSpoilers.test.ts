import assert from "node:assert/strict";
import { test } from "node:test";
import { convexTest } from "convex-test";
import schema from "../../convex/schema";
import { api, internal } from "../../convex/_generated/api";
import { projectProfileByUsername, type RawProfileMediaEntry, type RawProfileSettings } from "../../convex/users";
import {
  buildJournalCsv,
  computeJournalStats,
  computeReleaseDecadeStats,
  type MediaEntry,
  type UnifiedMedia,
} from "../types";
import { parseCsvImport } from "../importers";
import type { Id } from "../../convex/_generated/dataModel";

async function journalFixture() {
  const t = convexTest(schema, {
    "./_generated/api.js": () => import("../../convex/_generated/api"),
    "./catalog.ts": () => import("../../convex/catalog"),
    "./lookup.ts": () => import("../../convex/lookup"),
    "./wishlist.ts": () => import("../../convex/wishlist"),
    "./currently.ts": () => import("../../convex/currently"),
    "./dnf.ts": () => import("../../convex/dnf"),
    "./mediaEntries.ts": () => import("../../convex/mediaEntries"),
    "./mediaImport.ts": () => import("../../convex/mediaImport"),
  });
  const userId = await t.run((ctx) => ctx.db.insert("users", {}));
  return { t, userId, viewer: t.withIdentity({ subject: userId }) };
}

void test("canonical CSV export round-trips release year and spoiler flags across all statuses", () => {
  const base = { type: "movie" as const, dateWatched: 0 };
  const items: UnifiedMedia[] = [
    {
      ...base,
      _id: "lib1" as Id<"mediaEntries">,
      title: "Older Film",
      type: "movie",
      dateWatched: Date.UTC(2026, 0, 2),
      status: "library",
      activityDate: Date.UTC(2026, 0, 2),
      notes: "Twist ending",
      notesSpoiler: true,
      releaseYear: 1999,
      rating: 4.5,
      ratingSystem: "stars_5",
      relogs: [{ id: "r1", date: Date.UTC(2025, 0, 1), notes: "Old twist", notesSpoiler: true }],
    },
    {
      _id: "cur1" as Id<"currentlyItems">,
      title: "Reading Now",
      type: "book",
      dateStarted: Date.UTC(2026, 0, 3),
      status: "currently",
      activityDate: Date.UTC(2026, 0, 3),
      progress: 25,
      notes: "Secret cameo",
      notesSpoiler: true,
      releaseYear: 2020,
    },
    {
      _id: "wish1" as Id<"wishlistItems">,
      title: "Queued",
      type: "tvshow",
      dateAdded: Date.UTC(2026, 0, 4),
      status: "wishlist",
      activityDate: Date.UTC(2026, 0, 4),
      releaseYear: 2010,
    },
    {
      _id: "dnf1" as Id<"dnfItems">,
      title: "Dropped",
      type: "videogame",
      dateDropped: Date.UTC(2026, 0, 5),
      status: "dnf",
      activityDate: Date.UTC(2026, 0, 5),
      notes: "Spoiler reason",
      notesSpoiler: true,
      releaseYear: 1984,
      reason: "Too long",
    },
  ];

  const csv = buildJournalCsv(items);
  const parsed = parseCsvImport(csv, "headandheart-export.csv");
  assert.equal(parsed.source, "headandheart");
  assert.equal(parsed.rows.length, 4);
  const byTitle = new Map(parsed.rows.map((row) => [row.title, row]));
  const older = byTitle.get("Older Film");
  assert.equal(older?.releaseYear, 1999);
  assert.equal(older?.notesSpoiler, true);
  assert.equal(older?.status, "library");
  if (older?.status === "library") {
    assert.equal(older.relogs?.[0].notesSpoiler, true);
  }
  assert.equal(byTitle.get("Reading Now")?.releaseYear, 2020);
  assert.equal(byTitle.get("Reading Now")?.notesSpoiler, true);
  assert.equal(byTitle.get("Queued")?.releaseYear, 2010);
  assert.equal(byTitle.get("Dropped")?.releaseYear, 1984);
  assert.equal(byTitle.get("Dropped")?.notesSpoiler, true);
});

void test("platform importers extract release years from provider exports", () => {
  const letterboxd = parseCsvImport(
    [
      "Date,Name,Year,Letterboxd URI,Rating",
      "2026-03-10,Past Lives,2023,https://boxd.it/1,4.5",
    ].join("\n"),
    "ratings.csv"
  );
  assert.equal(letterboxd.rows[0].releaseYear, 2023);

  const imdb = parseCsvImport(
    [
      "Const,Your Rating,Date Rated,Title,Title Type,Year,Directors",
      "tt1,9,2026-01-05,The Matrix,movie,1999,Wachowski",
    ].join("\n"),
    "imdb.csv"
  );
  assert.equal(imdb.rows[0].releaseYear, 1999);

  const goodreads = parseCsvImport(
    [
      "Title,Author,Exclusive Shelf,My Rating,Date Read,Original Publication Year",
      "Dune,Frank Herbert,read,5,2026/01/01,1965",
    ].join("\n"),
    "goodreads.csv"
  );
  assert.equal(goodreads.rows[0].releaseYear, 1965);
});

void test("decade statistics group entries with release years chronologically", () => {
  const make = (releaseYear: number | undefined, score?: number): MediaEntry => ({
    _id: `e-${releaseYear}-${score}` as Id<"mediaEntries">,
    title: "Title",
    type: "movie",
    dateWatched: Date.UTC(2026, 0, 1),
    releaseYear,
    rating: score,
    ratingSystem: score !== undefined ? "stars_5" : undefined,
  });
  const entries = [
    make(1999, 4),
    make(1994, 5),
    make(2021, 3),
    make(2024),
    make(undefined, 5),
  ];
  const decades = computeReleaseDecadeStats(entries);
  assert.deepEqual(
    decades.map((row) => ({
      label: row.label,
      count: row.count,
      ratedCount: row.ratedCount,
      averageRating: row.averageRating,
    })),
    [
      { label: "1990s", count: 2, ratedCount: 2, averageRating: 4.5 },
      { label: "2020s", count: 2, ratedCount: 1, averageRating: 3 },
    ]
  );
  assert.deepEqual(computeJournalStats(entries).releaseDecades, decades);
  assert.equal(decades[0].axisAverages, null);
  const [mixed] = computeReleaseDecadeStats([
    make(1998, 5),
    { ...make(1995), ratingSystem: "head_heart", headRating: 0, heartRating: 4 },
    { ...make(1999), ratingSystem: "head_heart", headRating: 3, heartRating: 5 },
  ]);
  assert.deepEqual(mixed.axisAverages, { head: 1.5, heart: 4.5, count: 2 });
});

void test("status transitions and manual updates preserve, edit, and clear release metadata and spoiler flags", async () => {
  const { viewer } = await journalFixture();

  await assert.rejects(
    viewer.mutation(api.wishlist.addWishlistItem, {
      title: "Bad Year",
      type: "movie",
      dateAdded: 1,
      releaseYear: 99,
    })
  );

  const wishlistId = await viewer.mutation(api.wishlist.addWishlistItem, {
    title: "Solaris",
    type: "movie",
    dateAdded: 1,
    notes: "Private twist",
    notesSpoiler: true,
    releaseYear: 1972,
  });
  await viewer.mutation(api.wishlist.updateWishlistItem, {
    id: wishlistId,
    releaseYear: 1972,
    notesSpoiler: true,
  });
  await viewer.mutation(api.currently.promoteToCurrently, { wishlistItemId: wishlistId });
  let workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  assert.equal(workspace.currently[0].releaseYear, 1972);
  assert.equal(workspace.currently[0].notesSpoiler, true);

  await viewer.mutation(api.dnf.dropCurrently, { currentlyItemId: workspace.currently[0]._id });
  workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  assert.equal(workspace.dnf[0].releaseYear, 1972);
  assert.equal(workspace.dnf[0].notesSpoiler, true);

  await viewer.mutation(api.dnf.resumeDnf, { dnfItemId: workspace.dnf[0]._id });
  workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  assert.equal(workspace.currently[0].releaseYear, 1972);
  assert.equal(workspace.currently[0].notesSpoiler, true);

  await viewer.mutation(api.currently.completeCurrently, {
    currentlyItemId: workspace.currently[0]._id,
    dateWatched: 2,
    notes: "Kept twist",
    notesSpoiler: true,
  });
  workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  assert.equal(workspace.library[0].releaseYear, 1972);
  assert.equal(workspace.library[0].notesSpoiler, true);

  const movedDnfId = (await viewer.mutation(api.mediaEntries.moveItemStatus, {
    fromStatus: "library",
    toStatus: "dnf",
    libraryId: workspace.library[0]._id,
    title: "Solaris",
    type: "movie",
    date: 3,
    notes: "Kept twist",
    catalogId: null,
  })) as Id<"dnfItems">;
  workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  const movedDnf = workspace.dnf.find((row) => row._id === movedDnfId)!;
  assert.equal(movedDnf.releaseYear, 1972);
  assert.equal(movedDnf.notesSpoiler, true);

  await viewer.mutation(api.dnf.updateDnfItem, {
    id: movedDnfId,
    releaseYear: null,
    notesSpoiler: false,
  });
  workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  assert.equal(workspace.dnf.find((row) => row._id === movedDnfId)?.releaseYear, undefined);
  assert.equal(workspace.dnf.find((row) => row._id === movedDnfId)?.notesSpoiler, undefined);
});

void test("imports accept release metadata, update missing fields, and backfill fills year from catalog", async () => {
  const { t, viewer } = await journalFixture();
  const catalogId = await t.run((ctx) =>
    ctx.db.insert("catalog", {
      type: "movie",
      providerId: "900",
      title: "Arrival",
      year: "2016",
      fetchedAt: 1,
    })
  );
  const result = await viewer.mutation(api.mediaImport.importMediaRows, {
    mode: "add",
    duplicateStrategy: "update",
    rows: [
      {
        status: "wishlist",
        title: "Arrival",
        type: "movie",
        date: 100,
        releaseYear: 2016,
        notes: "Spoiler note",
        notesSpoiler: true,
      },
      {
        status: "wishlist",
        title: "No Year",
        type: "movie",
        date: 101,
        catalogId,
      },
    ],
  });
  assert.equal(result.imported, 2);
  let workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  const arrival = workspace.wishlist.find((row) => row.title === "Arrival")!;
  assert.equal(arrival.releaseYear, 2016);
  assert.equal(arrival.notesSpoiler, true);
  const noYear = workspace.wishlist.find((row) => row.title === "No Year")!;
  assert.equal(noYear.releaseYear, 2016);

  await viewer.mutation(api.mediaImport.importMediaRows, {
    mode: "add",
    duplicateStrategy: "update",
    rows: [{
      status: "library",
      title: "Existing Film",
      type: "movie",
      date: 102,
    }],
  });
  await viewer.mutation(api.mediaImport.importMediaRows, {
    mode: "add",
    duplicateStrategy: "update",
    rows: [{
      status: "library",
      title: "Existing Film",
      type: "movie",
      date: 102,
      releaseYear: 1988,
      notes: "Found twist",
      notesSpoiler: true,
    }],
  });
  workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  const existing = workspace.library.find((row) => row.title === "Existing Film")!;
  assert.equal(existing.releaseYear, 1988);
  assert.equal(existing.notesSpoiler, true);

  const target = await viewer.mutation(api.mediaImport.importMediaRows, {
    mode: "add",
    duplicateStrategy: "skip",
    rows: [{
      status: "dnf",
      title: "Backfill Me",
      type: "movie",
      date: 103,
    }],
  });
  const targetId = target.backfillTargets[0].id as Id<"dnfItems">;
  assert.equal(
    await viewer.mutation(api.mediaImport.patchImportedMetadata, {
      target: { status: "dnf", id: targetId },
      releaseYear: 2001,
    }),
    true
  );
  workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  assert.equal(workspace.dnf.find((row) => row._id === targetId)?.releaseYear, 2001);
});

void test("public profile projection shares release year and spoiler flag only with shared notes", () => {
  const entries: RawProfileMediaEntry[] = [
    {
      _id: "entry_1",
      userId: "u1",
      title: "Spoiler Film",
      type: "movie",
      dateWatched: Date.UTC(2026, 0, 1),
      releaseYear: 1999,
      notes: "The twist",
      notesSpoiler: true,
      relogs: [{ id: "r1", date: Date.UTC(2025, 0, 1), notes: "Old twist", notesSpoiler: true }],
    },
  ];
  const makeSettings = (overrides: Partial<RawProfileSettings> = {}): RawProfileSettings => ({
    userId: "u1",
    ratingSystem: "head_heart",
    displayName: "Kai",
    username: "kai",
    profilePrivacy: "public",
    discoverable: false,
    shareNotes: false,
    profileShowcase: "all",
    profileVisibility: {
      showTopMovies: true,
      showJournalStats: true,
      showContributionGraph: true,
      showHeatmapAndScatter: true,
      showGoals: true,
    },
    ...overrides,
  });

  const hidden = projectProfileByUsername({
    viewerId: null,
    settings: makeSettings({ shareNotes: false }),
    relation: "none",
    friendCount: 0,
    entries,
  });
  assert.equal(hidden.library[0].releaseYear, 1999);
  assert.equal(hidden.library[0].notes, undefined);
  assert.equal(hidden.library[0].notesSpoiler, undefined);

  const shared = projectProfileByUsername({
    viewerId: null,
    settings: makeSettings({ shareNotes: true }),
    relation: "none",
    friendCount: 0,
    entries,
  });
  assert.equal(shared.library[0].notes, "The twist");
  assert.equal(shared.library[0].notesSpoiler, true);
  assert.equal(shared.library[0].relogs?.[0].notesSpoiler, true);
});

void test("background backfill fills a missing release year from a linked catalog", async () => {
  const { t, viewer, userId } = await journalFixture();
  const catalogId = await t.mutation(internal.catalog.upsert, {
    type: "movie",
    providerId: "901",
    title: "Stalker",
    year: "1979",
    creator: "Andrei Tarkovsky",
    posterUrl: "https://example.com/stalker.jpg",
  });
  const otherId = await t.run((ctx) => ctx.db.insert("users", {}));
  await t.run(async (ctx) => {
    await ctx.db.insert("mediaEntries", {
      userId: otherId,
      title: "Stalker",
      normalizedTitle: "stalker",
      type: "movie",
      dateWatched: 1,
      catalogId,
    });
  });
  const itemId = await t.run((ctx) =>
    ctx.db.insert("wishlistItems", {
      userId,
      title: "Stalker",
      type: "movie",
      dateAdded: 2,
    })
  );
  const jobId = await viewer.mutation(api.mediaImport.startBackfillJob, {
    targets: [{ status: "wishlist", id: itemId }],
  });
  assert.ok(jobId);
  await new Promise((resolve) => setTimeout(resolve, 25));
  await t.finishInProgressScheduledFunctions();
  const workspace = (await viewer.query(api.mediaEntries.getWorkspaceData, {}))!;
  const item = workspace.wishlist.find((row) => row._id === itemId)!;
  assert.equal(item.catalogId, catalogId);
  assert.equal(item.releaseYear, 1979);
  assert.equal(item.creator, "Andrei Tarkovsky");
});
