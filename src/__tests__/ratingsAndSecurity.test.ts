/* eslint-disable @typescript-eslint/no-floating-promises */
import "./reviewPages.test.mjs";
import "./reviews.test";
import "./accountSafety.test";
import "./catalog.test";
import "./saveRecommendation.test";
import "./listSharing.test";
import "./listsPerformance.test";
import "./friendActivity.test";
import "./optionalQueries.test";
import "./friendRatings.test";
import "./importLinking.test";
import "./pagesBuild.test";
import "./friendNotifications.test";
import "./releaseMetadataAndSpoilers.test";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { convexTest } from "convex-test";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import {
  convertLegacyScore10ToStars,
  normalizeMediaEntryRating,
  normalizeSettingsRatingSystem,
  normalizeStoredRating,
  validateRatings,
  type ActiveRatingSystem,
  type StoredRatingSystem,
} from "../../convex/ratingHelpers";
import {
  RESERVED_USERNAMES,
  checkUsernameFormat,
  normalizeUsername,
  projectProfileByUsername,
  validateUsername,
  type RawProfileMediaEntry,
  type RawProfileSettings,
} from "../../convex/users";
import {
  DEFAULT_STATS_VISIBILITY,
  buildRatingPayload,
  buildTasteGrid,
  completeHeadHeartRerateEntry,
  computeJournalStats,
  computeWrappedStats,
  countEntriesByMediaType,
  createHeadHeartRerateState,
  describeTasteCell,
  filterAndSortJournalItems,
  filterEntriesByMediaType,
  filterUnifiedByTasteCell,
  findExistingMediaMatch,
  findLegacyMediaMatch,
  getAvailableRatingCategories,
  getEntryRatingCategory,
  getHeadHeartCell,
  getHeadHeartConversionQueue,
  getInitialRatingDraft,
  getNormalizedScore,
  getOriginalRatingLabel,
  getRoomPreviewItems,
  getRoomZoneItems,
  getWishlistPickCandidates,
  isHeadHeartConversionCandidate,
  isHeadHeartEntry,
  mergeTags,
  normalizeMediaTitle,
  pickWishlistItem,
  resolveMovedNotes,
  reviewSkippedHeadHeartEntries,
  skipHeadHeartRerateEntry,
  type CurrentlyItem,
  type DnfItem,
  type MediaEntry,
  type MediaType,
  type RatingSystem,
  type UnifiedMedia,
  type WishlistItem,
  type WorkspaceData,
} from "../types";
import { parseCsvImport } from "../importers";
import { optimisticUpdateMediaEntry } from "../optimisticWorkspace";
import { isDefaultHomeState, parseCompareSlide, parseHomeState, parseRoutePath, serializeCompareUrl, serializeHomeState } from "../urlState";
import { buildFriendComparison, scoreOnFive, type CompareEntryInput } from "../../convex/compareLogic";
import { validateMediaFields } from "../../convex/validation";
import { creatorsMatch } from "../../convex/lookup";
import type { Id } from "../../convex/_generated/dataModel";

function makeEntry(overrides: Partial<MediaEntry> = {}): MediaEntry {
  return {
    _id: "entry_1" as Id<"mediaEntries">,
    title: "Test Film",
    type: "movie",
    dateWatched: Date.UTC(2026, 5, 15),
    ...overrides,
  };
}

describe("Backend rating validation (convex/ratingHelpers)", () => {
  it("accepts all valid half-star ratings (0.5 to 5.0 in 0.5 steps)", () => {
    const validHalfStars = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
    for (const r of validHalfStars) {
      assert.doesNotThrow(() =>
        validateRatings({ rating: r, ratingSystem: "stars_5" })
      );
    }
  });

  it("rejects invalid star ratings (0, negative, >5, quarter stars, NaN, Infinity)", () => {
    const invalid = [0, -0.5, -1, 5.5, 6, 10, 3.25, 4.75, 1.1, NaN, Infinity, -Infinity];
    for (const r of invalid) {
      assert.throws(
        () => validateRatings({ rating: r, ratingSystem: "stars_5" }),
        /Star rating|finite number/
      );
    }
  });

  it("validates Head & Heart integer bounds (0..5)", () => {
    for (let h = 0; h <= 5; h++) {
      assert.doesNotThrow(() =>
        validateRatings({ headRating: h, heartRating: 5 - h, ratingSystem: "head_heart" })
      );
    }
    for (const bad of [-1, 6, 3.5, NaN, Infinity]) {
      assert.throws(() =>
        validateRatings({ headRating: bad, heartRating: 3, ratingSystem: "head_heart" })
      );
      assert.throws(() =>
        validateRatings({ headRating: 3, heartRating: bad, ratingSystem: "head_heart" })
      );
    }
  });

  it("validates Thumbs (0 or 1 only)", () => {
    assert.doesNotThrow(() => validateRatings({ rating: 0, ratingSystem: "thumbs" }));
    assert.doesNotThrow(() => validateRatings({ rating: 1, ratingSystem: "thumbs" }));
    for (const bad of [-1, 0.5, 2, 10, NaN, Infinity]) {
      assert.throws(() => validateRatings({ rating: bad, ratingSystem: "thumbs" }));
    }
  });

  it("rejects stray single-axis ratings without a matching single-axis ratingSystem", () => {
    assert.throws(() => validateRatings({ rating: 4, ratingSystem: "head_heart" }));
    assert.throws(() => validateRatings({ rating: 4, ratingSystem: "none" }));
    assert.throws(() => validateRatings({ rating: 4, ratingSystem: undefined }));
  });

  it("rejects headRating/heartRating combined with non-head_heart ratingSystem", () => {
    assert.throws(() =>
      validateRatings({ headRating: 4, heartRating: 5, ratingSystem: "stars_5" })
    );
    assert.throws(() =>
      validateRatings({ headRating: 4, ratingSystem: "thumbs" })
    );
    assert.throws(() =>
      validateRatings({ heartRating: 3, ratingSystem: "none" })
    );
  });
});

describe("Legacy score_10 backwards-compatible normalization", () => {
  it("maps 1..10 scores losslessly to 0.5..5.0 half-stars", () => {
    for (let s = 1; s <= 10; s++) {
      assert.equal(convertLegacyScore10ToStars(s), s / 2);
    }
    assert.equal(convertLegacyScore10ToStars(0), 0.5);
    assert.equal(convertLegacyScore10ToStars(99), 5);
  });

  it("normalizes userSettings ratingSystem (score_10 -> stars_5, undefined -> head_heart)", () => {
    assert.equal(normalizeSettingsRatingSystem(undefined), "head_heart");
    assert.equal(normalizeSettingsRatingSystem("score_10"), "stars_5");
    assert.equal(normalizeSettingsRatingSystem("stars_5"), "stars_5");
    assert.equal(normalizeSettingsRatingSystem("head_heart"), "head_heart");
    assert.equal(normalizeSettingsRatingSystem("thumbs"), "thumbs");
    assert.equal(normalizeSettingsRatingSystem("none"), "none");
  });

  it("normalizes stored entry and nested relogs recursively without mutating other fields", () => {
    const rawEntry = {
      _id: "entry_legacy",
      title: "Dune",
      rating: 7,
      ratingSystem: "score_10" as StoredRatingSystem,
      notes: "Great visuals",
      relogs: [
        {
          id: "r1",
          date: Date.UTC(2024, 1, 1),
          rating: 9,
          ratingSystem: "score_10" as StoredRatingSystem,
          notes: "Even better on rewatch",
        },
        {
          id: "r2",
          date: Date.UTC(2025, 1, 1),
          headRating: 5,
          heartRating: 4,
          ratingSystem: "head_heart" as StoredRatingSystem,
        },
      ],
    };

    const normalized = normalizeMediaEntryRating(rawEntry);
    assert.equal(normalized.ratingSystem, "stars_5");
    assert.equal(normalized.rating, 3.5);
    assert.equal(normalized.notes, "Great visuals");
    assert.equal(normalized.relogs?.[0].ratingSystem, "stars_5");
    assert.equal(normalized.relogs?.[0].rating, 4.5);
    assert.equal(normalized.relogs?.[1].ratingSystem, "head_heart");
    assert.equal(normalized.relogs?.[1].headRating, 5);
  });

  it("handles malformed non-finite legacy score_10 and legacy unrounded/zero stars_5 gracefully", () => {
    const res = normalizeStoredRating(NaN, "score_10");
    assert.equal(res.ratingSystem, "stars_5");
    assert.equal(res.rating, undefined);

    const quarterStar = normalizeStoredRating(3.75, "stars_5");
    assert.equal(quarterStar.ratingSystem, "stars_5");
    assert.equal(quarterStar.rating, 4);
    assert.doesNotThrow(() => validateRatings(quarterStar));

    const zeroStar = normalizeStoredRating(0, "stars_5");
    assert.equal(zeroStar.ratingSystem, "stars_5");
    assert.equal(zeroStar.rating, undefined);
    assert.doesNotThrow(() => validateRatings(zeroStar));
  });
});

describe("Importers: half-stars & 10-point scale conversion", () => {
  it("imports Letterboxd half-star ratings as stars_5", async () => {
    const csv = [
      "Date,Name,Year,Letterboxd URI,Rating",
      "2026-03-10,Past Lives,2023,https://boxd.it/1,4.5",
      "2026-03-11,The Room,2003,https://boxd.it/2,0.5",
      "2026-03-12,Parasite,2019,https://boxd.it/3,5",
    ].join("\n");

    const result = parseCsvImport(csv, "ratings.csv");
    assert.equal(result.rows.length, 3);
    for (const row of result.rows) {
      assert.equal(row.status, "library");
      assert.equal(row.ratingSystem, "stars_5");
      assert.doesNotThrow(() => validateRatings(row));
    }
    const byTitle = new Map(
      result.rows
        .filter((r): r is Extract<typeof r, { status: "library" }> => r.status === "library")
        .map((r) => [r.title, r])
    );
    assert.equal(byTitle.get("Past Lives")?.rating, 4.5);
    assert.equal(byTitle.get("The Room")?.rating, 0.5);
    assert.equal(byTitle.get("Parasite")?.rating, 5);
  });

  it("converts IMDb 1-10 ratings to 0.5-5 stars_5", async () => {
    const csv = [
      "Const,Your Rating,Date Rated,Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors",
      "tt0111161,10,2026-01-05,The Shawshank Redemption,https://imdb.com/title/tt0111161,movie,9.3,142,1994,Drama,2900000,1994-09-23,Frank Darabont",
      "tt0133093,7,2026-01-06,The Matrix,https://imdb.com/title/tt0133093,movie,8.7,136,1999,Action,2000000,1999-03-31,Lana Wachowski",
      "tt0000001,1,2026-01-07,Bad Movie,https://imdb.com/title/tt0000001,movie,2.0,90,2020,Drama,100,2020-01-01,Someone",
    ].join("\n");

    const result = parseCsvImport(csv, "imdb.csv");
    assert.equal(result.source, "imdb");
    assert.equal(result.rows.length, 3);
    const ratings = result.rows.map((r) => (r.status === "library" ? [r.title, r.ratingSystem, r.rating] : []));
    assert.deepEqual(ratings, [
      ["The Shawshank Redemption", "stars_5", 5],
      ["The Matrix", "stars_5", 3.5],
      ["Bad Movie", "stars_5", 0.5],
    ]);
    for (const row of result.rows) {
      if (row.status === "library") assert.doesNotThrow(() => validateRatings(row));
    }
  });

  it("converts BGG 1-10 decimal ratings to half-stars and emits rounding warning", async () => {
    const csv = [
      "objectname,objectid,rating,numplays,own,comment,lastmodified",
      "Wingspan,266192,8.2,3,1,Great engine builder,2026-02-01 12:00:00",
      "Catan,13,7.0,5,1,Classic,2026-02-02 12:00:00",
    ].join("\n");

    const result = parseCsvImport(csv, "bgg.csv");
    assert.equal(result.source, "bgg");
    assert.equal(result.rows.length, 2);
    assert.equal(result.rows[0].status === "library" && result.rows[0].ratingSystem, "stars_5");
    assert.equal(result.rows[0].status === "library" && result.rows[0].rating, 4);
    assert.equal(result.rows[1].status === "library" && result.rows[1].rating, 3.5);
    assert.ok(result.warnings.some((w) => w.includes("5-star scale")));
  });

  it("migrates legacy HeadAndHeart canonical CSV with score_10 and score_10 relogs to stars_5", async () => {
    const relogsJson = JSON.stringify([
      { id: "r1", date: Date.UTC(2025, 0, 1), rating: 7, ratingSystem: "score_10" },
    ]).replace(/"/g, '""');
    const csv = [
      "status,title,type,headRating,heartRating,date,notes,posterUrl,progress,totalPages,totalEpisodes,currentSeason,currentEpisode,rating,ratingSystem,creator,wishlistedAt,startedAt,isFavorite,tags,reason,relogs",
      `library,Arrival,movie,,,2026-01-10,Amazing,,,,,,,9,score_10,Denis Villeneuve,,,true,sci-fi,,"${relogsJson}"`,
    ].join("\n");

    const result = parseCsvImport(csv, "backup.csv");
    assert.equal(result.source, "headandheart");
    assert.equal(result.rows.length, 1);
    const row = result.rows[0];
    assert.equal(row.status, "library");
    if (row.status === "library") {
      assert.equal(row.ratingSystem, "stars_5");
      assert.equal(row.rating, 4.5);
      assert.equal(row.relogs?.[0].ratingSystem, "stars_5");
      assert.equal(row.relogs?.[0].rating, 3.5);
      assert.doesNotThrow(() => validateRatings(row));
      assert.doesNotThrow(() => validateRatings(row.relogs![0]));
    }
  });

  it("drops stray rating in canonical CSV when ratingSystem is missing or incompatible", () => {
    const csv = [
      "status,title,type,headRating,heartRating,date,notes,posterUrl,progress,totalPages,totalEpisodes,currentSeason,currentEpisode,rating,ratingSystem,creator,wishlistedAt,startedAt,isFavorite,tags,reason,relogs",
      "library,Stray Rating Film,movie,,,2026-01-10,,,,,,,,4,,Director,,,,,,",
    ].join("\n");
    const result = parseCsvImport(csv, "stray.csv");
    assert.equal(result.rows.length, 1);
    const row = result.rows[0];
    assert.equal(row.status, "library");
    if (row.status === "library") {
      assert.equal(row.rating, undefined);
      assert.doesNotThrow(() => validateRatings(row));
    }
  });

  it("strips HTML/script tags from imported notes and ignores invalid rating systems", async () => {
    const csv = [
      "Title,Type,Status,Rating,Notes",
      'Injection Test,movie,library,9,"<script>alert(1)</script><p>Safe note</p>"',
    ].join("\n");
    const result = parseCsvImport(csv, "generic.csv");
    assert.equal(result.rows.length, 1);
    const row = result.rows[0];
    assert.equal(row.status, "library");
    if (row.status === "library") {
      assert.equal(row.ratingSystem, "stars_5");
      assert.equal(row.rating, 4.5);
      assert.ok(!row.notes?.includes("<script>"));
      assert.ok(!row.notes?.includes("<p>"));
      assert.ok(row.notes?.includes("Safe note"));
    }
  });
});

describe("Scoring, Stats & Wrapped simulations with half-stars and mixed scales", () => {
  it("computes normalized scores accurately across all rating systems + stale-cache score_10", () => {
    assert.equal(getNormalizedScore(makeEntry({ ratingSystem: "stars_5", rating: 3.5 })), 3.5);
    assert.equal(getNormalizedScore(makeEntry({ ratingSystem: "stars_5", rating: 0.5 })), 0.5);
    assert.equal(
      getNormalizedScore(makeEntry({ ratingSystem: "head_heart", headRating: 4, heartRating: 5 })),
      4.5
    );
    assert.equal(getNormalizedScore(makeEntry({ ratingSystem: "thumbs", rating: 1 })), 5);
    assert.equal(getNormalizedScore(makeEntry({ ratingSystem: "thumbs", rating: 0 })), 1);
    assert.equal(getNormalizedScore(makeEntry({ ratingSystem: "none" })), null);
    // Defensive stale localStorage cache fallback:
    assert.equal(
      getNormalizedScore(
        makeEntry({ ratingSystem: "score_10" as unknown as RatingSystem, rating: 7 })
      ),
      3.5
    );
  });

  it("computes stats & wrapped glow-ups across switched rating systems (e.g. stars_5 -> head_heart)", () => {
    const entries: MediaEntry[] = [
      makeEntry({
        _id: "e1" as Id<"mediaEntries">,
        title: "Blade Runner 2049",
        dateWatched: Date.UTC(2026, 4, 1),
        ratingSystem: "head_heart",
        headRating: 5,
        heartRating: 5,
        relogs: [
          {
            id: "r1",
            date: Date.UTC(2025, 2, 1),
            ratingSystem: "stars_5",
            rating: 3.5,
          },
        ],
      }),
      makeEntry({
        _id: "e2" as Id<"mediaEntries">,
        title: "Dune",
        dateWatched: Date.UTC(2026, 6, 1),
        ratingSystem: "stars_5",
        rating: 4.5,
      }),
    ];

    const stats = computeJournalStats(entries);
    assert.equal(stats.ratedCount, 2);
    assert.equal(stats.averageRating, 4.75);

    const wrapped = computeWrappedStats(entries, 2026);
    assert.equal(wrapped.uniqueCount, 2);
    assert.equal(wrapped.biggestGlowUp?.entry.title, "Blade Runner 2049");
    assert.equal(wrapped.biggestGlowUp?.previousScore, 3.5);
    assert.equal(wrapped.biggestGlowUp?.currentScore, 5);
    assert.equal(wrapped.biggestGlowUp?.delta, 1.5);
    assert.equal(wrapped.biggestGlowUp?.bothStars, false);
    const stars = { ...entries[1], relogs: entries[0].relogs };
    assert.equal(computeWrappedStats([stars], 2026).biggestGlowUp?.bothStars, true);
  });
});

describe("Security & state-transition simulations (auth, ownership, privacy, rating switching)", () => {
  interface SimEntry {
    _id: string;
    userId: string;
    title: string;
    headRating?: number;
    heartRating?: number;
    rating?: number;
    ratingSystem?: StoredRatingSystem;
    notes?: string;
    isFavorite?: boolean;
    relogs?: {
      id: string;
      date: number;
      headRating?: number;
      heartRating?: number;
      rating?: number;
      ratingSystem?: StoredRatingSystem;
      notes?: string;
    }[];
  }

  function simulateUpdateMediaEntry(
    callerUserId: string | null,
    entry: SimEntry,
    args: {
      ratingSystem?: ActiveRatingSystem;
      headRating?: number;
      heartRating?: number;
      rating?: number;
      clearRating?: boolean;
    }
  ): SimEntry {
    if (!callerUserId) throw new Error("Not authenticated");
    if (entry.userId !== callerUserId) throw new Error("Not authorized to update this entry");
    validateRatings(args);

    const next: SimEntry = { ...entry };
    if (args.clearRating) {
      next.headRating = undefined;
      next.heartRating = undefined;
      next.rating = undefined;
      next.ratingSystem = undefined;
    } else {
      if (args.ratingSystem !== undefined) next.ratingSystem = args.ratingSystem;
      if (args.ratingSystem === "head_heart") {
        next.headRating = args.headRating;
        next.heartRating = args.heartRating;
        next.rating = undefined;
      } else if (args.ratingSystem !== undefined && args.ratingSystem !== "none") {
        next.rating = args.rating;
        next.headRating = undefined;
        next.heartRating = undefined;
      }
    }
    return next;
  }

  it("blocks unauthenticated and cross-user (IDOR) mutations without modifying data", () => {
    const aliceEntry: SimEntry = {
      _id: "e_alice",
      userId: "user_alice",
      title: "Private Diary Film",
      rating: 4.5,
      ratingSystem: "stars_5",
      notes: "Secret personal note",
    };

    assert.throws(
      () =>
        simulateUpdateMediaEntry(null, aliceEntry, {
          ratingSystem: "head_heart",
          headRating: 1,
          heartRating: 1,
        }),
      /Not authenticated/
    );

    assert.throws(
      () =>
        simulateUpdateMediaEntry("user_bob", aliceEntry, {
          ratingSystem: "head_heart",
          headRating: 1,
          heartRating: 1,
        }),
      /Not authorized/
    );

    // Original entry untouched
    assert.equal(aliceEntry.rating, 4.5);
    assert.equal(aliceEntry.ratingSystem, "stars_5");
  });

  it("clears stale rating fields cleanly when switching rating system in Edit Entry", () => {
    // Imported Letterboxd entry starts locked to stars_5
    const imported: SimEntry = {
      _id: "e_lb",
      userId: "user_alice",
      title: "In the Mood for Love",
      rating: 4.5,
      ratingSystem: "stars_5",
    };

    // Switch to Head & Heart -> old `rating` MUST be cleared
    const asHH = simulateUpdateMediaEntry("user_alice", imported, {
      ratingSystem: "head_heart",
      headRating: 5,
      heartRating: 5,
    });
    assert.equal(asHH.ratingSystem, "head_heart");
    assert.equal(asHH.headRating, 5);
    assert.equal(asHH.heartRating, 5);
    assert.equal(asHH.rating, undefined);

    // Switch to Thumbs -> old `headRating`/`heartRating` MUST be cleared
    const asThumbs = simulateUpdateMediaEntry("user_alice", asHH, {
      ratingSystem: "thumbs",
      rating: 1,
    });
    assert.equal(asThumbs.ratingSystem, "thumbs");
    assert.equal(asThumbs.rating, 1);
    assert.equal(asThumbs.headRating, undefined);
    assert.equal(asThumbs.heartRating, undefined);

    // Clear rating -> all rating fields MUST be cleared
    const cleared = simulateUpdateMediaEntry("user_alice", asThumbs, {
      clearRating: true,
    });
    assert.equal(cleared.ratingSystem, undefined);
    assert.equal(cleared.rating, undefined);
    assert.equal(cleared.headRating, undefined);
    assert.equal(cleared.heartRating, undefined);
  });

  it("enforces public profile privacy boundaries and never leaks private notes or legacy score_10", () => {
    function projectPublicProfile(opts: {
      viewerId: string | null;
      privacy: "private" | "friends" | "public";
      relation: "none" | "accepted";
      shareNotes: boolean;
      showTopMovies: boolean;
      settingsRatingSystem: StoredRatingSystem;
      entries: SimEntry[];
    }) {
      if (!opts.viewerId) return null;
      const canViewFull =
        opts.privacy === "public" ||
        (opts.privacy === "friends" && opts.relation === "accepted");
      const library = canViewFull
        ? opts.entries.map((e) => {
            const normalized = normalizeMediaEntryRating(e);
            return {
              _id: e._id,
              title: e.title,
              headRating: e.headRating,
              heartRating: e.heartRating,
              rating: normalized.rating,
              ratingSystem: normalized.ratingSystem,
              notes: opts.shareNotes ? e.notes : undefined,
              isFavorite: opts.showTopMovies ? e.isFavorite : undefined,
              relogs: normalized.relogs?.map((r) => ({
                ...r,
                notes: opts.shareNotes ? r.notes : undefined,
              })),
            };
          })
        : [];
      return {
        canViewFull,
        settings: {
          ratingSystem: normalizeSettingsRatingSystem(opts.settingsRatingSystem),
        },
        library,
      };
    }

    const privateEntries: SimEntry[] = [
      {
        _id: "e1",
        userId: "user_alice",
        title: "Secret Movie",
        rating: 8,
        ratingSystem: "score_10",
        notes: "SUPER SECRET TOP LEVEL NOTE",
        isFavorite: true,
        relogs: [
          {
            id: "r1",
            date: Date.UTC(2025, 1, 1),
            rating: 7,
            ratingSystem: "score_10",
            notes: "SUPER SECRET RELOG NOTE",
          },
        ],
      },
    ];

    // 1. Unauthenticated viewer gets null
    assert.equal(
      projectPublicProfile({
        viewerId: null,
        privacy: "public",
        relation: "none",
        shareNotes: true,
        showTopMovies: true,
        settingsRatingSystem: "score_10",
        entries: privateEntries,
      }),
      null
    );

    // 2. Stranger viewing friends-only profile gets zero entries
    const strangerView = projectPublicProfile({
      viewerId: "user_bob",
      privacy: "friends",
      relation: "none",
      shareNotes: true,
      showTopMovies: true,
      settingsRatingSystem: "score_10",
      entries: privateEntries,
    });
    assert.equal(strangerView?.canViewFull, false);
    assert.equal(strangerView?.library.length, 0);
    assert.equal(strangerView?.settings.ratingSystem, "stars_5");

    // 3. Accepted friend viewing with shareNotes=false, showTopMovies=false
    const friendView = projectPublicProfile({
      viewerId: "user_bob",
      privacy: "friends",
      relation: "accepted",
      shareNotes: false,
      showTopMovies: false,
      settingsRatingSystem: "score_10",
      entries: privateEntries,
    });
    assert.ok(friendView);
    assert.equal(friendView.canViewFull, true);
    assert.equal(friendView.library.length, 1);
    const projected = friendView.library[0];
    assert.equal(projected.notes, undefined);
    assert.equal(projected.relogs?.[0].notes, undefined);
    assert.equal(projected.isFavorite, undefined);
    assert.equal("userId" in projected, false);
    assert.equal(projected.ratingSystem, "stars_5");
    assert.equal(projected.rating, 4);
    assert.equal(projected.relogs?.[0].ratingSystem, "stars_5");
    assert.equal(projected.relogs?.[0].rating, 3.5);
  });
});

describe("Existing media duplicate detection & move merge helpers (Issue #16)", () => {
  function makeWorkspace(partial: Partial<WorkspaceData> = {}): WorkspaceData {
    return {
      userId: "user_1",
      library: [],
      currently: [],
      wishlist: [],
      dnf: [],
      settings: { ratingSystem: "head_heart" },
      ...partial,
    };
  }

  function makeWishlist(overrides: Partial<WishlistItem> = {}): WishlistItem {
    return {
      _id: "wl_1" as Id<"wishlistItems">,
      title: "Dune",
      type: "movie",
      dateAdded: Date.UTC(2026, 1, 10),
      ...overrides,
    };
  }

  function makeCurrently(overrides: Partial<CurrentlyItem> = {}): CurrentlyItem {
    return {
      _id: "cur_1" as Id<"currentlyItems">,
      title: "Dune",
      type: "book",
      dateStarted: Date.UTC(2026, 2, 1),
      progress: 40,
      ...overrides,
    };
  }

  function makeDnf(overrides: Partial<DnfItem> = {}): DnfItem {
    return {
      _id: "dnf_1" as Id<"dnfItems">,
      title: "Infinite Jest",
      type: "book",
      dateDropped: Date.UTC(2026, 0, 15),
      ...overrides,
    };
  }

  it("normalizes titles by trimming, lowercasing, and collapsing internal whitespace", () => {
    assert.equal(normalizeMediaTitle("  The   Matrix  "), "the matrix");
    assert.equal(normalizeMediaTitle("DUNE"), "dune");
    assert.equal(normalizeMediaTitle("   "), "");
  });

  it("returns null for empty titles or missing workspace", () => {
    const ws = makeWorkspace({ wishlist: [makeWishlist()] });
    assert.equal(findExistingMediaMatch(null, "Dune", "movie"), null);
    assert.equal(findExistingMediaMatch(undefined, "Dune", "movie"), null);
    assert.equal(findExistingMediaMatch(ws, "   ", "movie"), null);
  });

  it("matches case-insensitively and enforces media type boundaries", () => {
    const ws = makeWorkspace({
      wishlist: [makeWishlist({ title: "Dune", type: "movie", tags: ["scifi"] })],
      currently: [makeCurrently({ title: "Dune", type: "book" })],
      dnf: [makeDnf({ title: "Infinite Jest", type: "book" })],
      library: [makeEntry({ title: "Past Lives", type: "movie" })],
    });

    const movieMatch = findExistingMediaMatch(ws, "  dUnE ", "movie");
    assert.equal(movieMatch?.status, "wishlist");
    assert.equal(movieMatch?._id, "wl_1");

    const bookMatch = findExistingMediaMatch(ws, "DUNE", "book");
    assert.equal(bookMatch?.status, "currently");
    assert.equal(bookMatch?._id, "cur_1");

    // Different type should not collide
    assert.equal(findExistingMediaMatch(ws, "Dune", "tvshow"), null);

    const dnfMatch = findExistingMediaMatch(ws, "infinite   jest", "book");
    assert.equal(dnfMatch?.status, "dnf");
    assert.equal(dnfMatch?._id, "dnf_1");

    const libMatch = findExistingMediaMatch(ws, "past lives", "movie");
    assert.equal(libMatch?.status, "library");
    assert.equal(libMatch?._id, "entry_1");
  });

  it("prioritizes active/queued pipeline statuses over library when logging Done, and same status otherwise", () => {
    const ws = makeWorkspace({
      wishlist: [makeWishlist({ _id: "wl_dune" as Id<"wishlistItems">, title: "Dune", type: "movie" })],
      library: [makeEntry({ _id: "lib_dune" as Id<"mediaEntries">, title: "Dune", type: "movie" })],
    });

    // Default / logging as Done -> prefers wishlist so it graduates cleanly instead of being orphaned
    assert.equal(findExistingMediaMatch(ws, "Dune", "movie")?.status, "wishlist");
    assert.equal(findExistingMediaMatch(ws, "Dune", "movie", "library")?.status, "wishlist");

    // When also in currently + wishlist -> prefers currently for Done, but prefers wishlist when targeting wishlist
    const wsBoth = makeWorkspace({
      currently: [
        makeCurrently({ _id: "cur_dune" as Id<"currentlyItems">, title: "Dune", type: "movie" }),
      ],
      wishlist: [makeWishlist({ _id: "wl_dune" as Id<"wishlistItems">, title: "Dune", type: "movie" })],
      dnf: [makeDnf({ _id: "dnf_dune" as Id<"dnfItems">, title: "Dune", type: "movie" })],
      library: [makeEntry({ _id: "lib_dune" as Id<"mediaEntries">, title: "Dune", type: "movie" })],
    });
    assert.equal(findExistingMediaMatch(wsBoth, "Dune", "movie", "library")?.status, "currently");
    assert.equal(findExistingMediaMatch(wsBoth, "Dune", "movie", "wishlist")?.status, "wishlist");
    assert.equal(findExistingMediaMatch(wsBoth, "Dune", "movie", "dnf")?.status, "dnf");
  });

  it("picks the most recent item when multiple matches already exist in the same collection", () => {
    const ws = makeWorkspace({
      library: [
        makeEntry({
          _id: "older" as Id<"mediaEntries">,
          title: "Solaris",
          type: "movie",
          dateWatched: Date.UTC(2020, 0, 1),
        }),
        makeEntry({
          _id: "newer" as Id<"mediaEntries">,
          title: "Solaris",
          type: "movie",
          dateWatched: Date.UTC(2026, 4, 1),
        }),
      ],
    });
    const match = findExistingMediaMatch(ws, "Solaris", "movie");
    assert.equal(match?._id, "newer");
  });

  it("merges existing and new tags with normalization, deduplication, and 10-tag cap", () => {
    assert.deepEqual(
      mergeTags(["Sci-Fi", "classic"], ["#sci-fi", "IMAX", "2026"]),
      ["sci-fi", "classic", "imax", "2026"]
    );
    assert.deepEqual(mergeTags(undefined, ["new-tag"]), ["new-tag"]);
    assert.deepEqual(mergeTags(["kept"], []), ["kept"]);
    assert.deepEqual(mergeTags(undefined, undefined), []);

    const many = mergeTags(
      ["t1", "t2", "t3", "t4", "t5", "t6"],
      ["t7", "t8", "t9", "t10", "t11", "t12"]
    );
    assert.equal(many.length, 10);
    assert.deepEqual(many, ["t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8", "t9", "t10"]);
  });

  it("preserves existing notes when new notes are blank, and prefers new notes when provided", () => {
    assert.equal(resolveMovedNotes("Recommended by Sam", ""), "Recommended by Sam");
    assert.equal(resolveMovedNotes("Recommended by Sam", "   "), "Recommended by Sam");
    assert.equal(resolveMovedNotes("Recommended by Sam", undefined), "Recommended by Sam");
    assert.equal(resolveMovedNotes("Recommended by Sam", "Loved every frame!"), "Loved every frame!");
    assert.equal(resolveMovedNotes("   ", "   "), undefined);
    assert.equal(resolveMovedNotes(undefined, undefined), undefined);
  });
});

describe("Username validation & normalization (convex/users)", () => {
  it("accepts valid handles, normalizes case, strips leading @, and rejects clearing", () => {
    assert.equal(validateUsername("kai"), "kai");
    assert.equal(validateUsername("  @Kai_99  "), "kai_99");
    assert.equal(validateUsername("@@@Film.Lover-2026"), "film.lover-2026");
    assert.equal(validateUsername("a.b.c"), "a.b.c");
    assert.equal(validateUsername("a_b-c"), "a_b-c");
    // Min (3) and max (24) length boundaries
    assert.equal(validateUsername("abc"), "abc");
    assert.equal(validateUsername("a".repeat(24)), "a".repeat(24));
    // Empty or whitespace/@-only is no longer allowed
    for (const empty of ["", "   ", "@@@"]) {
      assert.throws(() => validateUsername(empty), /Username is required/);
    }
    assert.equal(normalizeUsername("  @@Hello.World "), "hello.world");
  });

  it("requires a valid username on profile updates, preserves it on unrelated edits, and prevents clearing", async () => {
    const t = convexTest(schema, {
      "./_generated/api.js": () => import("../../convex/_generated/api"),
      "./users.ts": () => import("../../convex/users"),
    });
    const userId = await t.run((ctx) => ctx.db.insert("users", {}));
    const authed = t.withIdentity({ subject: userId });

    await assert.rejects(
      authed.mutation(api.users.updateUserProfile, { displayName: "New" }),
      /Username is required/
    );
    await assert.rejects(
      authed.mutation(api.users.updateUserProfile, { displayName: "New", username: "@@@" }),
      /Username is required/
    );
    await authed.mutation(api.users.updateUserProfile, {
      displayName: "New",
      username: "@New_User",
    });
    assert.equal((await authed.query(api.users.getUserSettings, {})).username, "new_user");

    await authed.mutation(api.users.updateUserProfile, { displayName: "Newer" });
    assert.equal((await authed.query(api.users.getUserSettings, {})).username, "new_user");
    await assert.rejects(
      authed.mutation(api.users.updateUserProfile, { displayName: "Newer", username: "" }),
      /Username is required/
    );
    assert.equal((await t.query(api.users.checkUsernameAvailability, { username: "new_user" })).available, false);
    assert.equal((await t.query(api.users.checkUsernameAvailability, { username: "fresh_name" })).available, true);
  });

  it("rejects usernames outside 3–24 chars or with disallowed characters", () => {
    for (const tooShort of ["a", "ab", "@x", "12"]) {
      const res = checkUsernameFormat(tooShort);
      assert.equal(res.ok, false);
      assert.throws(() => validateUsername(tooShort), /between 3 and 24/);
    }
    const tooLong = "a".repeat(25);
    assert.equal(checkUsernameFormat(tooLong).ok, false);
    assert.throws(() => validateUsername(tooLong), /between 3 and 24/);

    for (const badChars of [
      "kai smith",
      "kai/dev",
      "kai?x=1",
      "kai#1",
      "kai@home",
      "kai!",
      "日本語",
      "kai%20",
    ]) {
      const res = checkUsernameFormat(badChars);
      assert.equal(res.ok, false);
      assert.throws(() => validateUsername(badChars), /only contain letters/);
    }
  });

  it("rejects leading dots, trailing dots, and consecutive dots", () => {
    for (const edgeDot of [".kai", "kai.", ".kai.", "..", ".a", "a."]) {
      const res = checkUsernameFormat(edgeDot);
      assert.equal(res.ok, false);
      assert.throws(() => validateUsername(edgeDot), /start or end with a dot/);
    }
    for (const doubleDot of ["kai..dev", "a..b", "foo...bar"]) {
      const res = checkUsernameFormat(doubleDot);
      assert.equal(res.ok, false);
      assert.throws(() => validateUsername(doubleDot), /consecutive dots/);
    }
  });

  it("blocks all reserved route and system slugs (case-insensitive & with @)", () => {
    const requiredReserved = [
      "admin",
      "api",
      "about",
      "import",
      "u",
      "user",
      "users",
      "profile",
      "settings",
      "friends",
      "lists",
      "stats",
      "wrapped",
      "login",
      "signin",
      "signup",
      "logout",
      "help",
      "support",
      "headandheart",
      "null",
      "undefined",
    ];
    for (const slug of requiredReserved) {
      assert.equal(RESERVED_USERNAMES.has(slug), true, `missing reserved slug: ${slug}`);
      const res = checkUsernameFormat(slug);
      assert.equal(res.ok, false, `expected ${slug} to be rejected`);
      assert.throws(() => validateUsername(`@${slug.toUpperCase()}`), /reserved/);
    }
  });
});

describe("getProfileByUsername privacy boundaries (projectProfileByUsername)", () => {
  const sampleEntries: RawProfileMediaEntry[] = [
    {
      _id: "entry_1",
      userId: "user_kai",
      title: "Past Lives",
      type: "movie",
      rating: 9,
      ratingSystem: "score_10",
      dateWatched: Date.UTC(2026, 2, 10),
      notes: "PRIVATE JOURNAL NOTE",
      isFavorite: true,
      relogs: [
        {
          id: "relog_1",
          date: Date.UTC(2026, 3, 1),
          rating: 8,
          ratingSystem: "score_10",
          notes: "PRIVATE RELOG NOTE",
        },
      ],
    },
  ];

  function makeSettings(
    overrides: Partial<RawProfileSettings> = {}
  ): RawProfileSettings {
    return {
      userId: "user_kai",
      ratingSystem: "score_10",
      displayName: "Kai",
      username: "kai",
      bio: "Film & book lover",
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
    };
  }

  it("allows signed-out visitors to browse a public profile without leaking userId or private notes", () => {
    const view = projectProfileByUsername({
      viewerId: null,
      settings: makeSettings({ profilePrivacy: "public", shareNotes: false }),
      relation: "none",
      friendCount: 4,
      entries: sampleEntries,
    });

    assert.equal(view.found, true);
    assert.equal(view.isSelf, false);
    assert.equal(view.isAuthenticatedViewer, false);
    assert.equal(view.canViewFull, true);
    assert.equal("targetUserId" in view, false);
    assert.equal("userId" in view, false);
    assert.equal(view.targetUserId, undefined);
    assert.equal(view.friendshipId, undefined);
    assert.equal(view.friendCount, 4);
    assert.equal(view.settings.displayName, "Kai");
    assert.equal(view.settings.username, "kai");
    assert.equal(view.settings.ratingSystem, "stars_5");
    assert.equal(view.settings.profileVisibility.showJournalStats, true);
    assert.equal(view.library.length, 1);

    const entry = view.library[0];
    assert.equal("userId" in entry, false);
    assert.equal(entry.notes, undefined);
    assert.equal(entry.relogs?.[0].notes, undefined);
    assert.equal(entry.ratingSystem, "stars_5");
    assert.equal(entry.rating, 4.5);
    assert.equal(entry.relogs?.[0].rating, 4);
    assert.equal(entry.isFavorite, true);
  });

  it("includes notes on public profile for signed-out visitors ONLY when shareNotes is enabled and hides favorites when showTopMovies is false", () => {
    const view = projectProfileByUsername({
      viewerId: null,
      settings: makeSettings({
        profilePrivacy: "public",
        shareNotes: true,
        profileVisibility: {
          showTopMovies: false,
          showJournalStats: true,
          showContributionGraph: false,
          showHeatmapAndScatter: false,
          showGoals: false,
        },
      }),
      relation: "none",
      friendCount: 2,
      entries: sampleEntries,
    });

    assert.equal(view.canViewFull, true);
    assert.equal("targetUserId" in view, false);
    assert.equal(view.library[0].notes, "PRIVATE JOURNAL NOTE");
    assert.equal(view.library[0].relogs?.[0].notes, "PRIVATE RELOG NOTE");
    assert.equal(view.library[0].isFavorite, undefined);
  });

  it("locks friends-only and private profiles for signed-out visitors with empty library and no internal IDs", () => {
    for (const privacy of ["friends", "private"] as const) {
      const view = projectProfileByUsername({
        viewerId: null,
        settings: makeSettings({ profilePrivacy: privacy, shareNotes: true }),
        relation: "accepted", // even if passed, signed-out viewer must be forced to "none"
        friendshipId: "friendship_should_not_leak",
        friendCount: 7,
        entries: sampleEntries,
      });

      assert.equal(view.found, true);
      assert.equal(view.isAuthenticatedViewer, false);
      assert.equal(view.isSelf, false);
      assert.equal(view.canViewFull, false);
      assert.equal(view.privacy, privacy);
      assert.equal(view.relation, "none");
      assert.equal("targetUserId" in view, false);
      assert.equal("friendshipId" in view, false);
      assert.equal(view.library.length, 0);
      assert.deepEqual(view.settings.profileVisibility, {
        showTopMovies: false,
        showJournalStats: false,
        showContributionGraph: false,
        showHeatmapAndScatter: false,
        showGoals: false,
      });
      // Safe header info remains available
      assert.equal(view.settings.displayName, "Kai");
      assert.equal(view.settings.username, "kai");
      assert.equal(view.friendCount, 7);
    }
  });

  it("exposes targetUserId and respects friend/self boundaries for signed-in viewers", () => {
    // Signed-in accepted friend on friends-only profile
    const friendView = projectProfileByUsername({
      viewerId: "user_alex",
      settings: makeSettings({ profilePrivacy: "friends", shareNotes: false }),
      relation: "accepted",
      friendshipId: "fr_1",
      friendCount: 3,
      entries: sampleEntries,
    });
    assert.equal(friendView.isAuthenticatedViewer, true);
    assert.equal(friendView.isSelf, false);
    assert.equal(friendView.canViewFull, true);
    assert.equal(friendView.targetUserId, "user_kai");
    assert.equal(friendView.friendshipId, "fr_1");
    assert.equal(friendView.library.length, 1);
    assert.equal(friendView.library[0].notes, undefined);

    // Signed-in accepted friend on private profile is still locked out
    const privateFriendView = projectProfileByUsername({
      viewerId: "user_alex",
      settings: makeSettings({ profilePrivacy: "private", shareNotes: true }),
      relation: "accepted",
      friendshipId: "fr_1",
      friendCount: 3,
      entries: sampleEntries,
    });
    assert.equal(privateFriendView.canViewFull, false);
    assert.equal(privateFriendView.library.length, 0);

    // Owner viewing their own private profile sees full entries including own notes
    const selfView = projectProfileByUsername({
      viewerId: "user_kai",
      settings: makeSettings({ profilePrivacy: "private", shareNotes: false }),
      relation: "none",
      friendCount: 3,
      entries: sampleEntries,
    });
    assert.equal(selfView.isSelf, true);
    assert.equal(selfView.canViewFull, true);
    assert.equal(selfView.library.length, 1);
    assert.equal(selfView.library[0].notes, "PRIVATE JOURNAL NOTE");
    assert.equal(selfView.library[0].relogs?.[0].notes, "PRIVATE RELOG NOTE");
    assert.equal(selfView.settings.profilePrivacy, "private");
  });
});

describe("URL state syncing (src/urlState)", () => {
  it("parses valid home filters and drops invalid/malicious values safely", () => {
    const parsed = parseHomeState(
      "?status=currently&type=book&tag=%23cozy&q=left%20hand&sort=alphaAZ&weight=72&item=wishlist%3Aabc123&view=stats&year=2025"
    );
    assert.equal(parsed.statusFilter, "currently");
    assert.equal(parsed.typeFilter, "book");
    assert.equal(parsed.tagFilter, "cozy");
    assert.equal(parsed.searchQuery, "left hand");
    assert.equal(parsed.sortOption, "alphaAZ");
    assert.equal(parsed.headWeight, 72);
    assert.deepEqual(parsed.inspectingKey, { id: "abc123", status: "wishlist" });
    assert.equal(parsed.view, "stats");
    assert.equal(parsed.wrappedYear, 2025);

    const bad = parseHomeState(
      "?status=evil&type=<script>&tag=&sort=drop&weight=9999&item=library%3A%3Cscript%3E&view=unknown&year=99999"
    );
    assert.equal(bad.statusFilter, "all");
    assert.equal(bad.typeFilter, "all");
    assert.equal(bad.tagFilter, null);
    assert.equal(bad.sortOption, "dateNewest");
    assert.equal(bad.headWeight, 50);
    assert.equal(bad.inspectingKey, null);
    assert.equal(bad.view, "home");
    assert.equal(bad.wrappedYear, undefined);
  });

  it("restores Settings and preserves journal filters across navigation", () => {
    const state = parseHomeState("?view=settings&status=wishlist&type=movie");
    assert.equal(state.view, "settings");
    assert.deepEqual(parseHomeState(serializeHomeState(state).slice(1)), state);
    assert.equal(serializeHomeState({ ...state, view: "home" }), "/?status=wishlist&type=movie");
  });

  it("round-trips serialized state and omits defaults", () => {
    assert.equal(serializeHomeState({ ...parseHomeState("") }), "/");
    const state = parseHomeState("?status=dnf&tag=cozy&q=test&view=lists");
    const url = serializeHomeState(state);
    assert.ok(url.startsWith("/?"));
    const roundTrip = parseHomeState(url.slice(url.indexOf("?")));
    assert.equal(roundTrip.statusFilter, "dnf");
    assert.equal(roundTrip.tagFilter, "cozy");
    assert.equal(roundTrip.searchQuery, "test");
    assert.equal(roundTrip.view, "lists");
    assert.equal(serializeHomeState(roundTrip, "auth-card").endsWith("#auth-card"), true);
  });

  it("maps legacy weight URLs to Head/Heart sorts and omits weight when serialized", () => {
    const legacyHead = parseHomeState("?sort=rating&weight=100");
    assert.equal(legacyHead.sortOption, "ratingHead");
    assert.equal(legacyHead.headWeight, 100);
    assert.equal(serializeHomeState(legacyHead).includes("weight"), false);

    const legacyHeart = parseHomeState("?sort=rating&weight=0");
    assert.equal(legacyHeart.sortOption, "ratingHeart");
    assert.equal(legacyHeart.headWeight, 0);
    assert.equal(serializeHomeState(legacyHeart).includes("weight"), false);
  });

  it("round-trips Head/Heart sorts and ratingType filters and omits defaults", () => {
    for (const sortOption of ["ratingHead", "ratingHeart", "ratingDiff"] as const) {
      const parsed = parseHomeState(`?sort=${sortOption}`);
      assert.equal(parsed.sortOption, sortOption);
      const url = serializeHomeState(parsed);
      assert.equal(url, `/?sort=${sortOption}`);
      assert.equal(parseHomeState(url.slice(1)).sortOption, sortOption);
    }

    const filtered = parseHomeState("?ratingType=stars_5&sort=ratingDiff");
    assert.equal(filtered.ratingTypeFilter, "stars_5");
    assert.equal(filtered.sortOption, "ratingDiff");
    const serialized = serializeHomeState(filtered);
    assert.ok(serialized.includes("ratingType=stars_5"));
    assert.equal(parseHomeState(serialized.slice(1)).ratingTypeFilter, "stars_5");

    const defaults = parseHomeState("");
    assert.equal(defaults.ratingTypeFilter, "all");
    assert.equal(serializeHomeState(defaults).includes("ratingType"), false);
    assert.equal(parseHomeState("?ratingType=invalid").ratingTypeFilter, "all");
  });

  it("defaults the home layout to shelf and round-trips journal layout", () => {
    const defaults = parseHomeState("");
    assert.equal(defaults.layout, "shelf");
    assert.equal(isDefaultHomeState(defaults), true);
    assert.equal(serializeHomeState(defaults), "/");
    assert.equal(serializeHomeState(defaults).includes("layout"), false);

    const journal = parseHomeState("?layout=journal");
    assert.equal(journal.layout, "journal");
    assert.equal(isDefaultHomeState(journal), false);
    assert.equal(serializeHomeState(journal), "/?layout=journal");
    assert.equal(parseHomeState(serializeHomeState(journal).slice(1)).layout, "journal");

    const explicitDesk = parseHomeState("?layout=shelf");
    assert.equal(explicitDesk.layout, "shelf");
    assert.equal(isDefaultHomeState(explicitDesk), true);
    assert.equal(serializeHomeState(explicitDesk), "/");

    const invalid = parseHomeState("?layout=grid");
    assert.equal(invalid.layout, "shelf");
    assert.equal(parseHomeState("?layout=journal&status=wishlist&type=book").layout, "journal");
    const combined = parseHomeState("?layout=journal&status=wishlist&type=book");
    const roundTrip = parseHomeState(serializeHomeState(combined).slice(1));
    assert.equal(roundTrip.layout, "journal");
    assert.equal(roundTrip.statusFilter, "wishlist");
    assert.equal(roundTrip.typeFilter, "book");
  });

  it("parses public routes and safely handles malformed profile encoding", () => {
    assert.deepEqual(parseRoutePath("/about"), { kind: "about" });
    assert.deepEqual(parseRoutePath("/import/"), { kind: "import" });
    assert.deepEqual(parseRoutePath("/u/@Some_Handle"), { kind: "profile", username: "Some_Handle" });
    assert.deepEqual(parseRoutePath("/u/%E0%A4%A"), { kind: "profile", username: "%E0%A4%A" });
    assert.deepEqual(parseRoutePath("/compare/@Friend_Name"), {
      kind: "compare",
      username: "Friend_Name",
    });
    assert.equal(parseCompareSlide("?slide=3"), 3);
    assert.equal(parseCompareSlide("?slide=99"), 0);
    assert.equal(serializeCompareUrl("friend", 0), "/compare/friend");
    assert.equal(serializeCompareUrl("friend", 2), "/compare/friend?slide=2");
    assert.deepEqual(parseRoutePath("/unknown"), { kind: "home" });
  });
});

describe("Living Room zone helpers and URL state", () => {
  const lib = (
    id: string,
    type: MediaType,
    dateWatched: number,
    rating?: number
  ): UnifiedMedia =>
    ({
      _id: id as Id<"mediaEntries">,
      title: `Library ${id}`,
      type,
      dateWatched,
      activityDate: dateWatched,
      status: "library",
      ...(rating !== undefined
        ? { rating, ratingSystem: "stars_5" as const }
        : {}),
    } as UnifiedMedia);
  const currently = (id: string, type: MediaType, dateStarted: number): UnifiedMedia =>
    ({
      _id: id as Id<"currentlyItems">,
      title: `Current ${id}`,
      type,
      dateStarted,
      activityDate: dateStarted,
      status: "currently",
      progress: 25,
    } as UnifiedMedia);
  const wishlist = (id: string, type: MediaType, dateAdded: number): UnifiedMedia =>
    ({
      _id: id as Id<"wishlistItems">,
      title: `Wish ${id}`,
      type,
      dateAdded,
      activityDate: dateAdded,
      status: "wishlist",
    } as UnifiedMedia);
  const dnf = (id: string, type: MediaType, dateDropped: number): UnifiedMedia =>
    ({
      _id: id as Id<"dnfItems">,
      title: `Dnf ${id}`,
      type,
      dateDropped,
      activityDate: dateDropped,
      status: "dnf",
    } as UnifiedMedia);

  const mixed = [
    lib("b1", "book", 100),
    lib("b2", "book", 200),
    lib("m1", "movie", 300),
    lib("m2", "movie", 250),
    lib("t1", "tvshow", 280),
    lib("g1", "videogame", 400),
    lib("bg1", "boardgame", 500),
    wishlist("w1", "book", 600),
    currently("c1", "book", 700),
    dnf("d1", "movie", 800),
  ];

  it("derives zone membership from explicit status/type and excludes wishlist/DNF", () => {
    assert.deepEqual(getRoomZoneItems(mixed, "books").map((i) => i._id), ["b2", "b1"]);
    assert.deepEqual(getRoomZoneItems(mixed, "screen").map((i) => i._id), ["m1", "t1", "m2"]);
    assert.deepEqual(
      getRoomZoneItems(mixed, "screen", { screen: "movie" }).map((i) => i._id),
      ["m1", "m2"]
    );
    assert.deepEqual(
      getRoomZoneItems(mixed, "screen", { screen: "tvshow" }).map((i) => i._id),
      ["t1"]
    );
    assert.deepEqual(getRoomZoneItems(mixed, "games").map((i) => i._id), ["g1"]);
    assert.deepEqual(getRoomZoneItems(mixed, "boardgames").map((i) => i._id), ["bg1"]);
    assert.deepEqual(getRoomZoneItems(mixed, "currently").map((i) => i._id), ["c1"]);
    assert.deepEqual(getRoomZoneItems([], "books"), []);
    assert.deepEqual(getRoomPreviewItems([], "screen"), []);
  });

  it("limits previews per zone and on mobile, newest first with top-rated reserves", () => {
    const books: UnifiedMedia[] = Array.from({ length: 12 }, (_, i) =>
      lib(`book-${i}`, "book", 1000 - i * 10, i === 11 ? 5 : undefined)
    );
    const desktopBooks = getRoomPreviewItems(books, "books", { isMobile: false });
    assert.equal(desktopBooks.length, 8);
    assert.equal(new Set(desktopBooks.map((i) => i._id)).size, 8);
    assert.equal(desktopBooks[0]._id, "book-0");
    assert.ok(desktopBooks.some((i) => i._id === "book-11"));

    const mobileBooks = getRoomPreviewItems(books, "books", { isMobile: true });
    assert.equal(mobileBooks.length, 4);
    assert.equal(new Set(mobileBooks.map((i) => i._id)).size, 4);

    const games = Array.from({ length: 9 }, (_, i) =>
      lib(`game-${i}`, "videogame", 900 - i)
    );
    assert.equal(getRoomPreviewItems(games, "games").length, 6);
    const boards = Array.from({ length: 9 }, (_, i) =>
      lib(`board-${i}`, "boardgame", 900 - i)
    );
    assert.equal(getRoomPreviewItems(boards, "boardgames").length, 5);
    const active = Array.from({ length: 9 }, (_, i) =>
      currently(`cur-${i}`, "movie", 900 - i)
    );
    assert.equal(getRoomPreviewItems(active, "currently").length, 6);
    assert.equal(getRoomPreviewItems(active, "currently", { isMobile: true }).length, 4);
  });

  it("splits Movies & TV previews four each on desktop and two each on mobile", () => {
    const items = [
      ...Array.from({ length: 6 }, (_, i) => lib(`movie-${i}`, "movie", 500 - i)),
      ...Array.from({ length: 6 }, (_, i) => lib(`tv-${i}`, "tvshow", 490 - i)),
    ];
    const preview = getRoomPreviewItems(items, "screen");
    assert.equal(preview.length, 8);
    assert.equal(preview.filter((i) => i.type === "movie").length, 4);
    assert.equal(preview.filter((i) => i.type === "tvshow").length, 4);
    const mobile = getRoomPreviewItems(items, "screen", { isMobile: true });
    assert.equal(mobile.length, 4);
    assert.equal(mobile.filter((i) => i.type === "movie").length, 2);
    assert.equal(mobile.filter((i) => i.type === "tvshow").length, 2);
  });

  it("parses, validates and round-trips room zone URLs", () => {
    const defaults = parseHomeState("");
    assert.equal(defaults.zone, null);
    assert.equal(serializeHomeState(defaults), "/");
    assert.equal(serializeHomeState(defaults).includes("zone"), false);

    const zone = parseHomeState("?zone=books&layout=journal");
    assert.equal(zone.zone, "books");
    assert.equal(zone.layout, "journal");
    assert.equal(isDefaultHomeState(zone), false);
    assert.equal(serializeHomeState(zone), "/?zone=books&layout=journal");
    assert.deepEqual(parseHomeState(serializeHomeState(zone).slice(1)), zone);

    const screen = parseHomeState("?zone=screen&zoneSort=rating&screen=tvshow&layout=journal");
    assert.equal(screen.zone, "screen");
    assert.equal(screen.zoneSort, "rating");
    assert.equal(screen.zoneScreen, "tvshow");
    assert.equal(parseHomeState(serializeHomeState(screen).slice(1)).zoneScreen, "tvshow");
    assert.equal(parseHomeState(serializeHomeState(screen).slice(1)).zoneSort, "rating");

    const invalid = parseHomeState("?zone=attic&zoneSort=chaos&screen=radio");
    assert.equal(invalid.zone, null);
    assert.equal(invalid.zoneSort, "recent");
    assert.equal(invalid.zoneScreen, "all");
    assert.equal(serializeHomeState(invalid), "/");
  });
});

describe("Server-side media input bounds (convex/validation)", () => {
  it("accepts normal values and rejects oversized text or unsafe poster URLs", () => {
    assert.doesNotThrow(() =>
      validateMediaFields({
        title: "Dune",
        creator: "Denis Villeneuve",
        notes: "Great",
        posterUrl: "https://image.tmdb.org/t/p/w300/test.jpg",
        tags: ["sci-fi"],
      })
    );
    assert.throws(() => validateMediaFields({ title: "x".repeat(301) }), /Title/);
    assert.throws(() => validateMediaFields({ notes: "x".repeat(10_001) }), /Notes/);
    assert.throws(() => validateMediaFields({ posterUrl: "javascript:alert(1)" }), /poster|Poster|http/i);
    assert.throws(() => validateMediaFields({ posterUrl: "not a url" }), /Poster URL/);
    assert.throws(() => validateMediaFields({ tags: Array(21).fill("tag") }), /tags/);
  });
});


describe("Friend taste comparison logic (convex/compareLogic)", () => {
  const entry = (overrides: Partial<CompareEntryInput>): CompareEntryInput => ({
    title: "Shared Title",
    type: "movie",
    dateWatched: Date.UTC(2026, 0, 1),
    ...overrides,
  });

  it("normalizes all rating systems to a 0-5 scale", () => {
    assert.equal(scoreOnFive(entry({ ratingSystem: "head_heart", headRating: 5, heartRating: 4 })), 4.5);
    assert.equal(scoreOnFive(entry({ ratingSystem: "stars_5", rating: 3.5 })), 3.5);
    assert.equal(scoreOnFive(entry({ ratingSystem: "score_10", rating: 7 })), 3.5);
    assert.equal(scoreOnFive(entry({ ratingSystem: "thumbs", rating: 1 })), 5);
    assert.equal(scoreOnFive(entry({ ratingSystem: "thumbs", rating: 0 })), 1);
    assert.equal(scoreOnFive(entry({ ratingSystem: "none" })), null);
  });

  it("matches by type + normalized title, picks latest duplicates, and ignores type collisions", () => {
    const viewer = [
      entry({ title: "  Dune  ", type: "movie", dateWatched: 1, ratingSystem: "stars_5", rating: 3 }),
      entry({ title: "dune", type: "movie", dateWatched: 5, ratingSystem: "stars_5", rating: 5 }),
      entry({ title: "Dune", type: "book", ratingSystem: "stars_5", rating: 4 }),
    ];
    const friend = [entry({ title: "DUNE", type: "movie", ratingSystem: "stars_5", rating: 4 })];
    const result = buildFriendComparison(viewer, friend);
    assert.equal(result.sharedCount, 1);
    assert.equal(result.onlyViewerCount, 1);
    assert.equal(result.onlyFriendCount, 0);
    assert.equal(result.disagreements[0].viewerScore, 5);
    assert.equal(result.disagreements[0].friendScore, 4);
    assert.equal(result.disagreements[0].delta, 1);
  });

  it("keeps both axes on recommendations while ranking by normalized score", () => {
    const result = buildFriendComparison([], [
      entry({ title: "Friend pick", ratingSystem: "head_heart", headRating: 4, heartRating: 5 }),
    ]);
    const [pick] = result.recommendations;
    assert.equal(pick.friendHead, 4);
    assert.equal(pick.friendHeart, 5);
    assert.equal(pick.friendScore, 4.5);
  });

  it("computes taste match percentage, disagreements, agreements, and recommendations", () => {
    const viewer = [
      entry({ title: "Loved", ratingSystem: "stars_5", rating: 5, dateWatched: 10 }),
      entry({ title: "Split", ratingSystem: "stars_5", rating: 1, dateWatched: 9 }),
      entry({ title: "Unrated", ratingSystem: "none" }),
      entry({ title: "Only Viewer", ratingSystem: "stars_5", rating: 4 }),
    ];
    const friend = [
      entry({ title: "Loved", ratingSystem: "stars_5", rating: 5, dateWatched: 8 }),
      entry({ title: "Split", ratingSystem: "stars_5", rating: 5, dateWatched: 7 }),
      entry({ title: "Unrated", ratingSystem: "none" }),
      entry({ title: "Friend Pick", ratingSystem: "stars_5", rating: 4.5 }),
      entry({ title: "Friend Unrated", ratingSystem: "none" }),
    ];
    const result = buildFriendComparison(viewer, friend);
    assert.equal(result.sharedCount, 3);
    assert.equal(result.sharedRatedCount, 2);
    assert.equal(result.averageAbsDelta, 2);
    assert.equal(result.tasteMatchPercent, 60);
    assert.equal(result.disagreements.length, 1);
    assert.equal(result.disagreements[0].title, "Split");
    assert.equal(result.agreements[0].title, "Loved");
    assert.equal(result.recommendations.length, 1);
    assert.equal(result.recommendations[0].title, "Friend Pick");
    assert.equal(result.overlapPercent, 50);
  });

  it("returns a null taste match when there are no shared rated titles", () => {
    const result = buildFriendComparison(
      [entry({ title: "A", ratingSystem: "stars_5", rating: 4 })],
      [entry({ title: "B", ratingSystem: "stars_5", rating: 5 })]
    );
    assert.equal(result.sharedCount, 0);
    assert.equal(result.tasteMatchPercent, null);
    assert.equal(result.disagreements.length, 0);
  });
});


describe("Title page matching for existing entries", () => {
  const catalogA = "catalog_a" as Id<"catalog">;
  const catalogB = "catalog_b" as Id<"catalog">;
  const base: WorkspaceData = {
    userId: "user_1",
    settings: { ratingSystem: "head_heart" },
    library: [],
    currently: [],
    wishlist: [],
    dnf: [],
  };

  it("finds an unlinked library entry by normalized title and type and preserves its rating", () => {
    const entry = makeEntry({
      title: "  Eternal  Sunshine ",
      type: "movie",
      headRating: 5,
      heartRating: 4,
      ratingSystem: "head_heart",
      dateWatched: 100,
    });
    const result = findLegacyMediaMatch(
      { ...base, library: [entry, makeEntry({ title: "Eternal Sunshine", type: "book" })] },
      "Eternal Sunshine",
      "movie",
      catalogA
    );
    assert.equal(result?._id, entry._id);
    assert.equal(result?.status, "library");
    assert.equal(getNormalizedScore(result), 4.5);
  });

  it("ignores entries already linked to a different catalogue work", () => {
    const linked = makeEntry({ title: "Dune", type: "movie", catalogId: catalogB });
    const result = findLegacyMediaMatch({ ...base, library: [linked] }, "Dune", "movie", catalogA);
    assert.equal(result, null);
  });

  it("prefers a library match over pipeline statuses and falls back to wishlist/currently/dnf", () => {
    const wishlist: WishlistItem = {
      _id: "wish_1" as Id<"wishlistItems">,
      title: "Dune",
      type: "movie",
      dateAdded: 200,
    };
    const library = makeEntry({ title: "Dune", type: "movie", dateWatched: 100 });
    assert.equal(
      findLegacyMediaMatch({ ...base, library: [library], wishlist: [wishlist] }, "Dune", "movie")?._id,
      library._id
    );
    assert.equal(
      findLegacyMediaMatch({ ...base, wishlist: [wishlist] }, "Dune", "movie")?.status,
      "wishlist"
    );
  });
});


describe("Legacy backfill creator matching", () => {
  it("matches multi-creator strings regardless of name order or separators", () => {
    assert.equal(creatorsMatch("Joe Russo, Anthony Russo", "Anthony Russo, Joe Russo"), true);
    assert.equal(creatorsMatch("Josh Safdie, Benny Safdie", "Benny Safdie, Josh Safdie"), true);
    assert.equal(creatorsMatch("Terry Pratchett & Neil Gaiman", "Terry Pratchett, Neil Gaiman"), true);
    assert.equal(creatorsMatch("Terry Pratchett", "Terry Pratchett, Neil Gaiman"), true);
  });

  it("still rejects genuinely different creators", () => {
    assert.equal(creatorsMatch("Joss Whedon", "Anthony Russo, Joe Russo"), false);
    assert.equal(creatorsMatch("Josh Safdie, Benny Safdie", "Martin Scorsese"), false);
    assert.equal(creatorsMatch("", "Anthony Russo"), false);
  });
});

describe("Heatmap media type filtering", () => {
  const sampleEntries: MediaEntry[] = [
    makeEntry({ _id: "e1" as Id<"mediaEntries">, title: "Arrival", type: "movie", headRating: 5, heartRating: 5 }),
    makeEntry({ _id: "e2" as Id<"mediaEntries">, title: "Severance", type: "tvshow", headRating: 5, heartRating: 4 }),
    makeEntry({ _id: "e3" as Id<"mediaEntries">, title: "Hades", type: "videogame", headRating: 4, heartRating: 5 }),
    makeEntry({ _id: "e4" as Id<"mediaEntries">, title: "Wingspan", type: "boardgame", headRating: 4, heartRating: 4 }),
    makeEntry({ _id: "e5" as Id<"mediaEntries">, title: "Dune", type: "book", headRating: 5, heartRating: 3 }),
    makeEntry({ _id: "e6" as Id<"mediaEntries">, title: "Unrated Film", type: "movie" }),
  ];

  it("filters Head & Heart entries by media type and preserves all entries for 'all'", () => {
    const hhEntries = sampleEntries.filter(isHeadHeartEntry);
    assert.equal(hhEntries.length, 5);
    assert.equal(filterEntriesByMediaType(hhEntries, "all").length, 5);
    assert.deepEqual(
      filterEntriesByMediaType(hhEntries, "movie").map((e) => e.title),
      ["Arrival"]
    );
    assert.deepEqual(
      filterEntriesByMediaType(hhEntries, "tvshow").map((e) => e.title),
      ["Severance"]
    );
    assert.deepEqual(
      filterEntriesByMediaType(hhEntries, "videogame").map((e) => e.title),
      ["Hades"]
    );
    assert.deepEqual(
      filterEntriesByMediaType(hhEntries, "boardgame").map((e) => e.title),
      ["Wingspan"]
    );
    assert.deepEqual(
      filterEntriesByMediaType(hhEntries, "book").map((e) => e.title),
      ["Dune"]
    );
  });

  it("counts Head & Heart entries across all five media types", () => {
    const hhEntries = sampleEntries.filter(isHeadHeartEntry);
    const counts = countEntriesByMediaType(hhEntries);
    assert.deepEqual(counts, {
      all: 5,
      movie: 1,
      tvshow: 1,
      book: 1,
      videogame: 1,
      boardgame: 1,
    });
  });

  it("recomputes Head & Heart heatmap summary stats accurately for a filtered media type", () => {
    const hhEntries = sampleEntries.filter(isHeadHeartEntry);
    const gameOnly = filterEntriesByMediaType(hhEntries, "videogame");
    const gameStats = computeJournalStats(gameOnly);
    assert.equal(gameStats.averageHead, 4);
    assert.equal(gameStats.averageHeart, 5);
    assert.equal(gameStats.hotZone, "Head 4 / Heart 5");
    assert.equal(gameStats.personality.title, "Heart-leaning");

    const emptyFilter = filterEntriesByMediaType(
      hhEntries.filter((e) => e.type !== "boardgame"),
      "boardgame"
    );
    assert.equal(emptyFilter.length, 0);
    assert.equal(computeJournalStats(emptyFilter).hotZone, "N/A");
  });

});

describe("Journal rating categories and sorting (src/types)", () => {
  const toLibrary = (title: string, overrides: Partial<MediaEntry> = {}): UnifiedMedia => {
    const entry = makeEntry({ title, ...overrides });
    return { ...entry, status: "library", activityDate: entry.dateWatched };
  };

  it("classifies entries into rating-type categories", () => {
    assert.equal(
      getEntryRatingCategory(makeEntry({ ratingSystem: "head_heart", headRating: 4, heartRating: 5 })),
      "head_heart"
    );
    assert.equal(
      getEntryRatingCategory(makeEntry({ headRating: 2, heartRating: 3 })),
      "head_heart"
    );
    assert.equal(
      getEntryRatingCategory(makeEntry({ ratingSystem: "stars_5", rating: 4.5 })),
      "stars_5"
    );
    assert.equal(
      getEntryRatingCategory(
        makeEntry({ ratingSystem: "score_10" as unknown as RatingSystem, rating: 7 })
      ),
      "stars_5"
    );
    assert.equal(
      getEntryRatingCategory(makeEntry({ ratingSystem: "thumbs", rating: 1 })),
      "thumbs"
    );
    assert.equal(
      getEntryRatingCategory(makeEntry({ ratingSystem: "thumbs", rating: 0 })),
      "thumbs"
    );
    assert.equal(getEntryRatingCategory(makeEntry({ ratingSystem: "none" })), "unrated");
    assert.equal(getEntryRatingCategory(makeEntry()), "unrated");
  });

  it("lists available rating categories once, in canonical order", () => {
    const entries: MediaEntry[] = [
      makeEntry({ ratingSystem: "stars_5", rating: 4 }),
      makeEntry({ ratingSystem: "thumbs", rating: 1 }),
      makeEntry({ headRating: 5, heartRating: 4 }),
      makeEntry(),
      makeEntry({ ratingSystem: "stars_5", rating: 3 }),
    ];
    assert.deepEqual(getAvailableRatingCategories(entries), [
      "head_heart",
      "stars_5",
      "thumbs",
      "unrated",
    ]);
    assert.deepEqual(getAvailableRatingCategories([]), []);
  });

  it("ratingHead ranks Head 5 / Heart 1 above Head 4 / Heart 5 and sinks non-H&H entries", () => {
    const a = toLibrary("A Head 5 Heart 1", {
      dateWatched: 100,
      headRating: 5,
      heartRating: 1,
    });
    const b = toLibrary("B Head 4 Heart 5", {
      dateWatched: 200,
      headRating: 4,
      heartRating: 5,
    });
    const c = toLibrary("C 5-Star", {
      dateWatched: 300,
      ratingSystem: "stars_5",
      rating: 5,
    });
    const d = toLibrary("D Thumbs", {
      dateWatched: 400,
      ratingSystem: "thumbs",
      rating: 1,
    });
    const sorted = filterAndSortJournalItems([c, b, d, a], { sortOption: "ratingHead" });
    assert.deepEqual(
      sorted.map((item) => item.title),
      ["A Head 5 Heart 1", "B Head 4 Heart 5", "D Thumbs", "C 5-Star"]
    );
  });

  it("ratingHeart ranks Head 1 / Heart 5 above Head 5 / Heart 3 and sinks non-H&H entries", () => {
    const a = toLibrary("A Head 1 Heart 5", {
      dateWatched: 100,
      headRating: 1,
      heartRating: 5,
    });
    const b = toLibrary("B Head 5 Heart 3", {
      dateWatched: 200,
      headRating: 5,
      heartRating: 3,
    });
    const c = toLibrary("C 5-Star", {
      dateWatched: 300,
      ratingSystem: "stars_5",
      rating: 5,
    });
    const sorted = filterAndSortJournalItems([c, b, a], { sortOption: "ratingHeart" });
    assert.deepEqual(
      sorted.map((item) => item.title),
      ["A Head 1 Heart 5", "B Head 5 Heart 3", "C 5-Star"]
    );
  });

  it("ratingDiff ranks by absolute Head/Heart gap and sinks non-H&H entries", () => {
    const a = toLibrary("A Head 5 Heart 0", {
      dateWatched: 100,
      headRating: 5,
      heartRating: 0,
    });
    const b = toLibrary("B Head 1 Heart 5", {
      dateWatched: 200,
      headRating: 1,
      heartRating: 5,
    });
    const c = toLibrary("C Head 3 Heart 3", {
      dateWatched: 300,
      headRating: 3,
      heartRating: 3,
    });
    const d = toLibrary("D 5-Star", {
      dateWatched: 400,
      ratingSystem: "stars_5",
      rating: 5,
    });
    const sorted = filterAndSortJournalItems([d, c, b, a], { sortOption: "ratingDiff" });
    assert.deepEqual(
      sorted.map((item) => item.title),
      ["A Head 5 Heart 0", "B Head 1 Heart 5", "C Head 3 Heart 3", "D 5-Star"]
    );
  });

  it("Highest rated puts numeric 5.0 ahead of thumbs on ties and breaks ties by activityDate desc", () => {
    const hh = toLibrary("Head Heart 5/5", {
      dateWatched: 100,
      ratingSystem: "head_heart",
      headRating: 5,
      heartRating: 5,
    });
    const stars = toLibrary("Stars 5", {
      dateWatched: 200,
      ratingSystem: "stars_5",
      rating: 5,
    });
    const thumbs = toLibrary("Thumbs Up", {
      dateWatched: 300,
      ratingSystem: "thumbs",
      rating: 1,
    });
    const sorted = filterAndSortJournalItems([thumbs, hh, stars], { sortOption: "rating" });
    assert.deepEqual(
      sorted.map((item) => item.title),
      ["Stars 5", "Head Heart 5/5", "Thumbs Up"]
    );
  });

  it("filters accurately by ratingTypeFilter", () => {
    const items = [
      toLibrary("Alpha Head Heart", {
        dateWatched: 100,
        ratingSystem: "head_heart",
        headRating: 4,
        heartRating: 5,
      }),
      toLibrary("Beta Stars", {
        dateWatched: 200,
        ratingSystem: "stars_5",
        rating: 4.5,
      }),
      toLibrary("Gamma Legacy", {
        dateWatched: 300,
        ratingSystem: "score_10" as unknown as RatingSystem,
        rating: 8,
      }),
      toLibrary("Delta Thumbs", {
        dateWatched: 400,
        ratingSystem: "thumbs",
        rating: 1,
      }),
      toLibrary("Epsilon Unrated", { dateWatched: 500 }),
    ];
    const titlesFor = (ratingTypeFilter: "all" | "head_heart" | "stars_5" | "thumbs" | "unrated") =>
      filterAndSortJournalItems(items, { ratingTypeFilter, sortOption: "alphaAZ" }).map(
        (item) => item.title
      );
    assert.deepEqual(titlesFor("head_heart"), ["Alpha Head Heart"]);
    assert.deepEqual(titlesFor("stars_5"), ["Beta Stars", "Gamma Legacy"]);
    assert.deepEqual(titlesFor("thumbs"), ["Delta Thumbs"]);
    assert.deepEqual(titlesFor("unrated"), ["Epsilon Unrated"]);
    assert.deepEqual(titlesFor("all"), [
      "Alpha Head Heart",
      "Beta Stars",
      "Delta Thumbs",
      "Epsilon Unrated",
      "Gamma Legacy",
    ]);

    const wishlist: UnifiedMedia = {
      _id: "wish_1" as Id<"wishlistItems">,
      title: "Zeta Wishlist",
      type: "movie",
      dateAdded: 600,
      status: "wishlist",
      activityDate: 600,
    };
    assert.deepEqual(
      filterAndSortJournalItems([...items, wishlist], { ratingTypeFilter: "unrated" }).map(
        (item) => item.title
      ),
      ["Epsilon Unrated"]
    );
  });
});

describe("Stats visibility settings (convex/users)", () => {
  it("returns DEFAULT_STATS_VISIBILITY and persists custom statsVisibility cleanly", async () => {
    const t = convexTest(schema, {
      "./_generated/api.js": () => import("../../convex/_generated/api"),
      "./users.ts": () => import("../../convex/users"),
    });
    const userId = await t.run((ctx) => ctx.db.insert("users", {}));
    const authed = t.withIdentity({ subject: userId });

    const defaults = await authed.query(api.users.getUserSettings, {});
    assert.deepEqual(defaults.statsVisibility, DEFAULT_STATS_VISIBILITY);

    const custom = {
      journalStats: false,
      headHeart: true,
      favourites: false,
      logsOverTime: true,
      headHeartBars: true,
      starDistribution: false,
      byType: true,
      journey: true,
      vsWorld: true,
      releaseDecades: true,
    };
    await authed.mutation(api.users.updateUserSettings, { statsVisibility: custom });
    const updated = await authed.query(api.users.getUserSettings, {});
    assert.deepEqual(updated.statsVisibility, custom);

    await authed.mutation(api.users.updateUserSettings, { ratingSystem: "stars_5" });
    const afterOtherUpdate = await authed.query(api.users.getUserSettings, {});
    assert.deepEqual(afterOtherUpdate.statsVisibility, custom);
    assert.equal(afterOtherUpdate.ratingSystem, "stars_5");
  });
});

describe("Custom profile favourites (convex/users)", () => {
  it("saves ordered picks per showcase mode and rejects entries outside the user's journal", async () => {
    const t = convexTest(schema, {
      "./_generated/api.js": () => import("../../convex/_generated/api"),
      "./users.ts": () => import("../../convex/users"),
    });
    const userId = await t.run((ctx) => ctx.db.insert("users", {}));
    const otherUserId = await t.run((ctx) => ctx.db.insert("users", {}));
    const [movie1, movie2, book1, otherEntry] = await t.run(async (ctx) => {
      const movie1 = await ctx.db.insert("mediaEntries", {
        userId,
        title: "Duel",
        type: "movie",
        dateWatched: 100,
      });
      const movie2 = await ctx.db.insert("mediaEntries", {
        userId,
        title: "The Truman Show",
        type: "movie",
        dateWatched: 200,
      });
      const book1 = await ctx.db.insert("mediaEntries", {
        userId,
        title: "Piranesi",
        type: "book",
        dateWatched: 300,
      });
      const otherEntry = await ctx.db.insert("mediaEntries", {
        userId: otherUserId,
        title: "Not Mine",
        type: "movie",
        dateWatched: 400,
      });
      return [movie1, movie2, book1, otherEntry];
    });
    const authed = t.withIdentity({ subject: userId });

    await authed.mutation(api.users.updateProfileFavorites, {
      mode: "all",
      entryIds: [book1, movie1],
    });
    let settings = await authed.query(api.users.getUserSettings, {});
    assert.deepEqual(settings.profileFavorites?.all, [book1, movie1]);

    await authed.mutation(api.users.updateProfileFavorites, {
      mode: "each",
      entryIds: [movie1, book1],
    });
    settings = await authed.query(api.users.getUserSettings, {});
    assert.deepEqual(settings.profileFavorites?.each, [movie1, book1]);
    assert.deepEqual(settings.profileFavorites?.all, [book1, movie1]);

    await assert.rejects(
      authed.mutation(api.users.updateProfileFavorites, {
        mode: "each",
        entryIds: [movie1, movie2],
      }),
      /one favourite per media/
    );
    await assert.rejects(
      authed.mutation(api.users.updateProfileFavorites, {
        mode: "all",
        entryIds: [otherEntry],
      }),
      /your own journal/
    );
    await assert.rejects(
      authed.mutation(api.users.updateProfileFavorites, {
        mode: "book",
        entryIds: [movie1],
      }),
      /match this media type/
    );
  });

  it("strips profile favourite picks with the favourites visibility and locked profiles", () => {
    const baseSettings: RawProfileSettings = {
      userId: "user_kai",
      ratingSystem: "head_heart",
      displayName: "Kai",
      username: "kai",
      profilePrivacy: "public",
      profileShowcase: "all",
      profileFavorites: { all: ["entry_1" as Id<"mediaEntries">] },
      profileVisibility: {
        showTopMovies: true,
        showJournalStats: true,
        showContributionGraph: true,
        showHeatmapAndScatter: true,
        showGoals: true,
      },
    };
    const entries: RawProfileMediaEntry[] = [
      { _id: "entry_1", userId: "user_kai", title: "Past Lives", type: "movie", dateWatched: 1 },
    ];
    const visible = projectProfileByUsername({
      viewerId: null,
      settings: baseSettings,
      relation: "none",
      friendCount: 0,
      entries,
    });
    assert.deepEqual(visible.settings.profileFavorites, {
      all: ["entry_1" as Id<"mediaEntries">],
    });

    const hidden = projectProfileByUsername({
      viewerId: null,
      settings: {
        ...baseSettings,
        profileVisibility: { ...baseSettings.profileVisibility!, showTopMovies: false },
      },
      relation: "none",
      friendCount: 0,
      entries,
    });
    assert.equal(hidden.settings.profileFavorites, undefined);

    const locked = projectProfileByUsername({
      viewerId: null,
      settings: { ...baseSettings, profilePrivacy: "private" },
      relation: "none",
      friendCount: 0,
      entries,
    });
    assert.equal(locked.settings.profileFavorites, undefined);
  });
});

describe("Wishlist Pick for me shuffle", () => {
  const wish = (id: string, title: string, type: MediaEntry["type"], extra: Partial<WishlistItem> = {}): UnifiedMedia => ({
    _id: id as Id<"wishlistItems">,
    title,
    type,
    dateAdded: 100,
    status: "wishlist",
    activityDate: 100,
    ...extra,
  });
  const lib = (id: string, title: string, type: MediaEntry["type"]): UnifiedMedia => ({
    _id: id as Id<"mediaEntries">,
    title,
    type,
    dateWatched: 100,
    status: "library",
    activityDate: 100,
  });

  it("only considers wishlist items and respects type, tag and search filters", () => {
    const items: UnifiedMedia[] = [
      wish("w1", "Dune", "movie", { tags: ["sci-fi"] }),
      wish("w2", "Dune Messiah", "book", { tags: ["sci-fi"] }),
      wish("w3", "Cozy Game", "videogame", { tags: ["cozy"] }),
      lib("l1", "Dune Film", "movie"),
    ];
    const candidates = getWishlistPickCandidates(items, {
      typeFilter: "movie",
      tagFilter: "sci-fi",
      searchQuery: "dune",
    });
    assert.deepEqual(candidates.map((item) => item._id), ["w1"]);
    assert.deepEqual(
      getWishlistPickCandidates(items, { typeFilter: "book" }).map((item) => item.title),
      ["Dune Messiah"]
    );
    assert.deepEqual(getWishlistPickCandidates(items, { tagFilter: "cozy" }).map((item) => item._id), ["w3"]);
    assert.deepEqual(getWishlistPickCandidates(items, { searchQuery: "missing" }), []);
  });

  it("shuffles without immediately repeating and falls back when only one candidate matches", () => {
    const items = [wish("w1", "A", "movie"), wish("w2", "B", "movie"), wish("w3", "C", "movie")];
    const candidates = getWishlistPickCandidates(items);
    assert.equal(pickWishlistItem(candidates, { random: () => 0 })?._id, "w1");
    assert.equal(pickWishlistItem(candidates, { random: () => 0.99 })?._id, "w3");
    assert.equal(pickWishlistItem(candidates, { excludeId: "w1", random: () => 0 })?._id, "w2");
    assert.equal(pickWishlistItem(candidates, { excludeId: "w3", random: () => 0.99 })?._id, "w2");
    assert.equal(pickWishlistItem([candidates[0]], { excludeId: "w1" })?._id, "w1");
    assert.equal(pickWishlistItem([]), null);
  });
});

describe("Head & Heart re-rating queue helpers", () => {
  const entry = (id: string, overrides: Partial<MediaEntry> = {}): MediaEntry => ({
    _id: id as Id<"mediaEntries">,
    title: id,
    type: "movie",
    dateWatched: 100,
    ...overrides,
  });

  it("queues only single-score star and thumbs entries, newest first, excluding Head & Heart and unrated", () => {
    const entries = [
      entry("old_stars", { dateWatched: 100, ratingSystem: "stars_5", rating: 3.5 }),
      entry("new_thumbs", { dateWatched: 300, ratingSystem: "thumbs", rating: 1 }),
      entry("head_heart", { dateWatched: 400, ratingSystem: "head_heart", headRating: 4, heartRating: 5 }),
      entry("unrated", { dateWatched: 500 }),
      entry("mid_stars", { dateWatched: 200, ratingSystem: "stars_5", rating: 5 }),
    ];
    assert.equal(isHeadHeartConversionCandidate(entries[0]), true);
    assert.equal(isHeadHeartConversionCandidate(entries[2]), false);
    assert.equal(isHeadHeartConversionCandidate(entries[3]), false);
    assert.deepEqual(
      getHeadHeartConversionQueue(entries).map((item) => item._id),
      ["new_thumbs", "mid_stars", "old_stars"]
    );
  });

  it("describes original star, legacy 1-10 and thumbs scores for context", () => {
    assert.equal(getOriginalRatingLabel(entry("a", { ratingSystem: "stars_5", rating: 4.5 })), "4.5 / 5 stars");
    assert.equal(
      getOriginalRatingLabel(entry("b", { ratingSystem: "score_10" as unknown as RatingSystem, rating: 7 })),
      "3.5 / 5 stars"
    );
    assert.equal(getOriginalRatingLabel(entry("c", { ratingSystem: "thumbs", rating: 1 })), "Thumbs up");
    assert.equal(getOriginalRatingLabel(entry("d", { ratingSystem: "thumbs", rating: 0 })), "Thumbs down");
    assert.equal(
      getOriginalRatingLabel(entry("e", { ratingSystem: "head_heart", headRating: 5, heartRating: 2 })),
      "Head 5 / Heart 2"
    );
  });

  it("supports skipping, later reviewing skipped items and finishing conversions", () => {
    const entries = [
      entry("a", { dateWatched: 300, ratingSystem: "stars_5", rating: 4 }),
      entry("b", { dateWatched: 200, ratingSystem: "stars_5", rating: 3 }),
      entry("c", { dateWatched: 100, ratingSystem: "thumbs", rating: 1 }),
    ];
    let state = createHeadHeartRerateState(entries);
    assert.equal(state.queue[state.index]._id, "a");
    state = skipHeadHeartRerateEntry(state);
    assert.deepEqual(state.skipped.map((item) => item._id), ["a"]);
    assert.equal(state.queue[state.index]._id, "b");
    state = completeHeadHeartRerateEntry(state, "b");
    assert.deepEqual(state.convertedIds, ["b"]);
    assert.equal(state.queue[state.index]._id, "c");
    state = skipHeadHeartRerateEntry(state);
    assert.equal(state.queue[state.index], undefined);
    state = reviewSkippedHeadHeartEntries(state);
    assert.deepEqual(state.queue.map((item) => item._id), ["a", "c"]);
    assert.equal(state.index, 0);
    assert.deepEqual(state.skipped, []);
    // Entries that were not current cannot be marked converted.
    assert.equal(completeHeadHeartRerateEntry(state, "c"), state);
  });
});

describe("Curator's Desk taste grid and rating draft helpers", () => {
  it("buckets Head & Heart entries into the 6x6 grid, newest first per cell", () => {
    const entries = [
      makeEntry({
        _id: "a" as Id<"mediaEntries">,
        title: "A",
        headRating: 2,
        heartRating: 5,
        ratingSystem: "head_heart",
        dateWatched: 100,
      }),
      makeEntry({
        _id: "b" as Id<"mediaEntries">,
        title: "B",
        headRating: 2,
        heartRating: 5,
        ratingSystem: "head_heart",
        dateWatched: 300,
      }),
      makeEntry({
        _id: "c" as Id<"mediaEntries">,
        title: "C",
        headRating: 5,
        heartRating: 0,
        ratingSystem: "head_heart",
        dateWatched: 200,
      }),
      makeEntry({
        _id: "stars" as Id<"mediaEntries">,
        title: "Stars",
        ratingSystem: "stars_5",
        rating: 4.5,
      }),
      makeEntry({
        _id: "thumbs" as Id<"mediaEntries">,
        title: "Thumbs",
        ratingSystem: "thumbs",
        rating: 1,
      }),
      makeEntry({
        _id: "stale" as Id<"mediaEntries">,
        title: "Stale",
        headRating: 4,
        heartRating: 4,
        ratingSystem: "stars_5",
        rating: 4,
      }),
      makeEntry({ _id: "unrated" as Id<"mediaEntries">, title: "Unrated" }),
    ];
    const grid = buildTasteGrid(entries);
    assert.equal(grid.ratedCount, 3);
    assert.equal(grid.occupiedCells, 2);
    assert.equal(grid.maxCount, 2);
    assert.equal(grid.rows.length, 6);
    assert.deepEqual(grid.rows.map((row) => row.length), [6, 6, 6, 6, 6, 6]);
    assert.equal(grid.rows[0][0]?.head, 5);
    assert.equal(grid.rows[0][0]?.heart, 0);
    assert.equal(grid.rows[0][0]?.count, 1);
    const cell = grid.rows[3][5];
    assert.equal(cell.head, 2);
    assert.equal(cell.heart, 5);
    assert.equal(cell.count, 2);
    assert.equal(cell.latest?.title, "B");
    assert.deepEqual(cell.entries.map((entry) => entry.title), ["B", "A"]);
    assert.equal(grid.rows[1][4]?.count, 0);
    assert.equal(grid.rows[1][4]?.latest, null);
    assert.equal(getHeadHeartCell({ headRating: 4, heartRating: 4, ratingSystem: "stars_5" }), null);
  });

  it("filters the collection to a coordinate without inventing 2D ratings", () => {
    const library = [
      makeEntry({
        _id: "a" as Id<"mediaEntries">,
        title: "A",
        headRating: 2,
        heartRating: 5,
        ratingSystem: "head_heart",
      }),
      makeEntry({
        _id: "b" as Id<"mediaEntries">,
        title: "B",
        headRating: 2,
        heartRating: 4,
        ratingSystem: "head_heart",
      }),
      makeEntry({
        _id: "c" as Id<"mediaEntries">,
        title: "C",
        ratingSystem: "stars_5",
        rating: 5,
      }),
    ];
    const unified: UnifiedMedia[] = [
      ...library.map((entry) => ({
        ...entry,
        status: "library" as const,
        activityDate: entry.dateWatched,
      })),
      {
        _id: "wish" as Id<"wishlistItems">,
        title: "Wish",
        type: "book" as const,
        dateAdded: 10,
        status: "wishlist" as const,
        activityDate: 10,
      },
    ];
    assert.deepEqual(
      filterUnifiedByTasteCell(unified, 2, 5).map((item) => item.title),
      ["A"]
    );
    assert.deepEqual(
      filterUnifiedByTasteCell(unified, 2, 4).map((item) => item.title),
      ["B"]
    );
    assert.equal(filterUnifiedByTasteCell(unified, 5, 5).length, 0);
    assert.equal(filterUnifiedByTasteCell(unified, 0, 0).length, 0);
  });

  it("builds deterministic taste captions", () => {
    assert.equal(
      describeTasteCell(2, 5, 8),
      "Head 2 · Heart 5 — 8 things you adored despite yourself."
    );
    assert.equal(
      describeTasteCell(5, 5, 1),
      "Head 5 · Heart 5 — 1 thing you loved with your whole heart."
    );
    assert.equal(
      describeTasteCell(4, 1, 3),
      "Head 4 · Heart 1 — 3 things you admired more than you enjoyed."
    );
    assert.equal(
      describeTasteCell(1, 1, 4),
      "Head 1 · Heart 1 — 4 things that never quite won you over."
    );
    assert.equal(
      describeTasteCell(3, 2, 0),
      "Head 3 · Heart 2 — nothing filed here yet."
    );
  });

  it("builds rating payloads that clear stale fields when switching systems", () => {
    const fromStars = getInitialRatingDraft(
      { ratingSystem: "stars_5", rating: 4.5 },
      "head_heart"
    );
    assert.equal(fromStars.system, "stars_5");
    assert.equal(fromStars.hasRating, true);
    assert.equal(fromStars.simpleRating, 4.5);

    const toHeadHeart = buildRatingPayload({
      ...fromStars,
      system: "head_heart",
      hasRating: true,
      headRating: 4,
      heartRating: 5,
    });
    assert.deepEqual(toHeadHeart, {
      headRating: 4,
      heartRating: 5,
      rating: undefined,
      ratingSystem: "head_heart",
      clearRating: false,
    });

    const toStars = buildRatingPayload({
      system: "stars_5",
      hasRating: true,
      headRating: 4,
      heartRating: 5,
      simpleRating: 3.5,
    });
    assert.deepEqual(toStars, {
      headRating: undefined,
      heartRating: undefined,
      rating: 3.5,
      ratingSystem: "stars_5",
      clearRating: false,
    });

    const cleared = buildRatingPayload({
      system: "none",
      hasRating: false,
      headRating: 3,
      heartRating: 3,
      simpleRating: 4,
    });
    assert.deepEqual(cleared, {
      headRating: undefined,
      heartRating: undefined,
      rating: undefined,
      ratingSystem: undefined,
      clearRating: true,
    });

    const unrated = getInitialRatingDraft({}, "stars_5");
    assert.equal(unrated.system, "stars_5");
    assert.equal(unrated.hasRating, false);
    assert.equal(unrated.simpleRating, 4);

    const legacy = getInitialRatingDraft(
      { ratingSystem: "score_10" as unknown as RatingSystem, rating: 7 },
      "head_heart"
    );
    assert.equal(legacy.system, "stars_5");
    assert.equal(legacy.simpleRating, 3.5);

    const disliked = getInitialRatingDraft(
      { ratingSystem: "thumbs", rating: 0 },
      "head_heart"
    );
    assert.equal(disliked.system, "thumbs");
    assert.equal(disliked.hasRating, true);
    assert.equal(disliked.simpleRating, 0);
  });

  it("clears stale optimistic fields when switching rating systems", () => {
    const workspace = {
      userId: "user_1",
      library: [
        {
          _id: "entry_1",
          title: "Test Film",
          type: "movie",
          dateWatched: 100,
          ratingSystem: "stars_5",
          rating: 4,
        },
      ],
      currently: [],
      wishlist: [],
      dnf: [],
      settings: { ratingSystem: "stars_5" },
    };
    let stored: unknown = workspace;
    const store = {
      getQuery: () => stored,
      setQuery: (_query: unknown, _args: unknown, value: unknown) => {
        stored = value;
      },
    } as unknown as Parameters<typeof optimisticUpdateMediaEntry>[0];

    optimisticUpdateMediaEntry(store, {
      id: "entry_1",
      ratingSystem: "head_heart",
      headRating: 4,
      heartRating: 5,
      rating: undefined,
      clearRating: false,
    });
    const switchedToHH = (stored as typeof workspace).library[0] as Record<string, unknown>;
    assert.equal(switchedToHH.ratingSystem, "head_heart");
    assert.equal(switchedToHH.headRating, 4);
    assert.equal(switchedToHH.heartRating, 5);
    assert.equal("rating" in switchedToHH, false);

    optimisticUpdateMediaEntry(store, {
      id: "entry_1",
      ratingSystem: "stars_5",
      rating: 3.5,
      headRating: undefined,
      heartRating: undefined,
      clearRating: false,
    });
    const switchedToStars = (stored as typeof workspace).library[0] as Record<string, unknown>;
    assert.equal(switchedToStars.ratingSystem, "stars_5");
    assert.equal(switchedToStars.rating, 3.5);
    assert.equal("headRating" in switchedToStars, false);
    assert.equal("heartRating" in switchedToStars, false);
  });
});

describe("Converting a single-score entry preserves unrelated fields", () => {
  it("updates only the rating fields through updateMediaEntry", async () => {
    const t = convexTest(schema, {
      "./_generated/api.js": () => import("../../convex/_generated/api"),
      "./mediaEntries.ts": () => import("../../convex/mediaEntries"),
    });
    const { ownerId, entryId, catalogId } = await t.run(async (ctx) => {
      const ownerId = await ctx.db.insert("users", {});
      const catalogId = await ctx.db.insert("catalog", {
        title: "Imported Film",
        type: "movie",
        providerId: "film-1",
        fetchedAt: 1,
      });
      const entryId = await ctx.db.insert("mediaEntries", {
        userId: ownerId,
        catalogId,
        title: "Imported Film",
        normalizedTitle: "imported film",
        type: "movie",
        rating: 4.5,
        ratingSystem: "stars_5",
        dateWatched: 123456,
        wishlistedAt: 111,
        startedAt: 222,
        creator: "Director",
        notes: "Keep this review",
        posterUrl: "https://example.com/poster.jpg",
        isFavorite: true,
        favoritedAt: 333,
        tags: ["sci-fi", "imported"],
        relogs: [
          {
            id: "relog-1",
            date: 100000,
            rating: 4,
            ratingSystem: "stars_5",
            notes: "Earlier watch",
          },
        ],
      });
      return { ownerId, entryId, catalogId };
    });
    const owner = t.withIdentity({ subject: ownerId });
    await owner.mutation(api.mediaEntries.updateMediaEntry, {
      id: entryId,
      ratingSystem: "head_heart",
      headRating: 4,
      heartRating: 5,
      clearRating: false,
    });
    const stored = await t.run((ctx) => ctx.db.get("mediaEntries", entryId));
    assert.ok(stored);
    assert.equal(stored.ratingSystem, "head_heart");
    assert.equal(stored.headRating, 4);
    assert.equal(stored.heartRating, 5);
    assert.equal(stored.rating, undefined);
    assert.equal(stored.catalogId, catalogId);
    assert.equal(stored.title, "Imported Film");
    assert.equal(stored.normalizedTitle, "imported film");
    assert.equal(stored.type, "movie");
    assert.equal(stored.dateWatched, 123456);
    assert.equal(stored.wishlistedAt, 111);
    assert.equal(stored.startedAt, 222);
    assert.equal(stored.creator, "Director");
    assert.equal(stored.notes, "Keep this review");
    assert.equal(stored.posterUrl, "https://example.com/poster.jpg");
    assert.equal(stored.isFavorite, true);
    assert.equal(stored.favoritedAt, 333);
    assert.deepEqual(stored.tags, ["sci-fi", "imported"]);
    assert.deepEqual(stored.relogs, [
      {
        id: "relog-1",
        date: 100000,
        rating: 4,
        ratingSystem: "stars_5",
        notes: "Earlier watch",
      },
    ]);
  });
});
