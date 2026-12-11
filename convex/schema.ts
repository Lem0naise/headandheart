import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { authTables } from "@convex-dev/auth/server";

const ratingSystemValidator = v.union(
    v.literal("head_heart"),
    v.literal("stars_5"),
    v.literal("score_10"),
    v.literal("thumbs"),
    v.literal("none")
);

// The schema is normally optional, but Convex Auth
// requires indexes defined on `authTables`.
// The schema provides more precise TypeScript types.
export default defineSchema({
    ...authTables,

    // User preferences (rating system, etc.)
    userSettings: defineTable({
        userId: v.id("users"),
        ratingSystem: ratingSystemValidator,
    }).index("by_user", ["userId"]),

    // Media entries for rating movies, books, TV shows, video games, board games
    mediaEntries: defineTable({
        userId: v.id("users"),
        title: v.string(),
        type: v.union(
            v.literal("movie"),
            v.literal("book"),
            v.literal("tvshow"),
            v.literal("videogame"),
            v.literal("boardgame")
        ),
        headRating: v.optional(v.number()), // 0-5 intellectual satisfaction
        heartRating: v.optional(v.number()), // 0-5 emotional satisfaction
        rating: v.optional(v.number()), // single-axis rating (stars_5: 1-5, score_10: 1-10, thumbs: 0|1)
        ratingSystem: v.optional(ratingSystemValidator), // scale used for this entry
        dateWatched: v.number(), // timestamp (finishedAt)
        wishlistedAt: v.optional(v.number()), // when first added to wishlist
        startedAt: v.optional(v.number()), // when moved to in progress
        creator: v.optional(v.string()), // director, author, creator, etc.
        notes: v.optional(v.string()),
        posterUrl: v.optional(v.string()),
    })
        .index("by_user", ["userId"])
        .index("by_user_and_type", ["userId", "type"]),

    // Wishlist items (no ratings yet)
    wishlistItems: defineTable({
        userId: v.id("users"),
        title: v.string(),
        type: v.union(
            v.literal("movie"),
            v.literal("book"),
            v.literal("tvshow"),
            v.literal("videogame"),
            v.literal("boardgame")
        ),
        dateAdded: v.number(), // timestamp (wishlistedAt)
        startedAt: v.optional(v.number()), // preserved if previously in progress
        creator: v.optional(v.string()),
        notes: v.optional(v.string()),
        posterUrl: v.optional(v.string()),
    })
        .index("by_user", ["userId"])
        .index("by_user_and_type", ["userId", "type"]),

    // Currently reading/watching/playing items
    currentlyItems: defineTable({
        userId: v.id("users"),
        title: v.string(),
        type: v.union(
            v.literal("movie"),
            v.literal("book"),
            v.literal("tvshow"),
            v.literal("videogame"),
            v.literal("boardgame")
        ),
        dateStarted: v.number(), // timestamp (startedAt)
        wishlistedAt: v.optional(v.number()), // preserved if promoted from wishlist
        progress: v.number(), // 0-100 percentage, or current page/episode when tracked
        creator: v.optional(v.string()),
        notes: v.optional(v.string()),
        totalPages: v.optional(v.number()), // for books: total page count
        totalEpisodes: v.optional(v.number()), // for TV shows: total episode count
        currentSeason: v.optional(v.number()), // for TV shows: current season
        currentEpisode: v.optional(v.number()), // for TV shows: current episode
        posterUrl: v.optional(v.string()),
    })
        .index("by_user", ["userId"])
        .index("by_user_and_type", ["userId", "type"]),
});
