/* eslint-disable @typescript-eslint/no-floating-promises */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
  computeJournalStats,
  computeWrappedStats,
  getNormalizedScore,
  type MediaEntry,
  type RatingSystem,
} from "../types";
import { parseCsvImport } from "../importers";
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
