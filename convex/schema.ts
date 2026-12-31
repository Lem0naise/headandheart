import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { authTables } from "@convex-dev/auth/server";

const ratingSystemValidator = v.union(
    v.literal("head_heart"),
    v.literal("stars_5"),
    v.literal("score_10"), // legacy: normalized to stars_5 (0.5-5) on read
    v.literal("thumbs"),
    v.literal("none")
);

export const mediaTypeValidator = v.union(
    v.literal("movie"),
    v.literal("book"),
    v.literal("tvshow"),
    v.literal("videogame"),
    v.literal("boardgame")
);

const profilePrivacyValidator = v.union(
    v.literal("private"),
    v.literal("friends"),
    v.literal("public")
);

const listVisibilityValidator = v.union(
    v.literal("private"),
    v.literal("friends"),
    v.literal("public")
);

const colorThemeValidator = v.union(
    v.literal("rose"),
    v.literal("ocean"),
    v.literal("forest"),
    v.literal("lavender"),
    v.literal("amber"),
    v.literal("coral"),
    v.literal("teal"),
    v.literal("crimson"),
    v.literal("indigo"),
    v.literal("mono")
);

const profileShowcaseValidator = v.union(
    v.literal("all"),
    v.literal("each"),
    v.literal("movie"),
    v.literal("book"),
    v.literal("tvshow"),
    v.literal("videogame"),
    v.literal("boardgame")
);

const profileFavoritesValidator = v.object({
    all: v.optional(v.array(v.id("mediaEntries"))),
    each: v.optional(v.array(v.id("mediaEntries"))),
    movie: v.optional(v.array(v.id("mediaEntries"))),
    book: v.optional(v.array(v.id("mediaEntries"))),
    tvshow: v.optional(v.array(v.id("mediaEntries"))),
    videogame: v.optional(v.array(v.id("mediaEntries"))),
    boardgame: v.optional(v.array(v.id("mediaEntries"))),
});

const relogValidator = v.object({
    id: v.string(),
    date: v.number(),
    headRating: v.optional(v.number()),
    heartRating: v.optional(v.number()),
    rating: v.optional(v.number()),
    ratingSystem: v.optional(ratingSystemValidator),
    notes: v.optional(v.string()),
    notesSpoiler: v.optional(v.boolean()),
});

const yearlyGoalValidator = v.object({
    year: v.number(),
    target: v.number(),
    type: v.optional(mediaTypeValidator),
});

const statsVisibilityValidator = v.object({
    journalStats: v.boolean(),
    headHeart: v.boolean(),
    favourites: v.boolean(),
    logsOverTime: v.boolean(),
    // Legacy stored field from when goals lived on Stats; ignored by the app.
    goals: v.optional(v.boolean()),
    headHeartBars: v.boolean(),
    starDistribution: v.boolean(),
    byType: v.boolean(),
    journey: v.boolean(),
    vsWorld: v.boolean(),
    releaseDecades: v.optional(v.boolean()),
});

// The schema is normally optional, but Convex Auth
// requires indexes defined on `authTables`.
// The schema provides more precise TypeScript types.
export default defineSchema({
    ...authTables,
    avatarUploads: defineTable({
        userId: v.id("users"),
        storageId: v.id("_storage"),
        attached: v.boolean(),
    }).index("by_storage", ["storageId"]),

    // User preferences (rating system, theme, profile, goals)
    userSettings: defineTable({
        userId: v.id("users"),
        ratingSystem: ratingSystemValidator,
        colorTheme: v.optional(colorThemeValidator),
        displayName: v.optional(v.string()),
        username: v.optional(v.string()),
        // Privacy: who can open the full profile, whether the user appears in
        // name search, and whether notes or wishlist entries are shared.
        // All optional; absent = friends-only profile, sharing off.
        profilePrivacy: v.optional(profilePrivacyValidator),
        discoverable: v.optional(v.boolean()),
        shareTags: v.optional(v.boolean()),
        shareNotes: v.optional(v.boolean()),
        publicReviewArchive: v.optional(v.boolean()),
        shareWishlist: v.optional(v.boolean()),
        bio: v.optional(v.string()),
        avatarStorageId: v.optional(v.id("_storage")),
        profileShowcase: v.optional(profileShowcaseValidator),
        profileFavorites: v.optional(profileFavoritesValidator),
        profileVisibility: v.optional(
            v.object({
                showTopMovies: v.boolean(),
                showJournalStats: v.boolean(),
                showContributionGraph: v.boolean(),
                showHeatmapAndScatter: v.boolean(),
                showGoals: v.optional(v.boolean()),
            })
        ),
        statsVisibility: v.optional(statsVisibilityValidator),
        yearlyGoals: v.optional(v.array(yearlyGoalValidator)),
    })
        .index("by_user", ["userId"])
        .index("by_username", ["username"])
        .index("by_discoverable_username", ["discoverable", "username"])
        .searchIndex("search_display_name", {
            searchField: "displayName",
            filterFields: ["discoverable"],
        }),

    // Friend relationships (pending requests and accepted friendships)
    friendships: defineTable({
        requesterId: v.id("users"),
        addresseeId: v.id("users"),
        status: v.union(v.literal("pending"), v.literal("accepted")),
        createdAt: v.number(),
    })
        .index("by_requester", ["requesterId"])
        .index("by_addressee", ["addresseeId"])
        .index("by_requester_and_status", ["requesterId", "status"])
        .index("by_addressee_and_status", ["addresseeId", "status"])
        .index("by_pair", ["requesterId", "addresseeId"]),

    // Only provider-sourced metadata belongs here. No user or journal references.
    catalog: defineTable({
        type: mediaTypeValidator,
        providerId: v.string(),
        title: v.string(),
        year: v.optional(v.string()),
        creator: v.optional(v.string()),
        posterUrl: v.optional(v.string()),
        description: v.optional(v.string()),
        genres: v.optional(v.array(v.string())),
        runtimeMinutes: v.optional(v.number()),
        globalRating: v.optional(v.number()),
        globalVotes: v.optional(v.number()),
        fetchedAt: v.number(),
    })
        .index("by_provider", ["type", "providerId"])
        .searchIndex("by_title", { searchField: "title", filterFields: ["type"] }),

    reviewPublications: defineTable({
        userId: v.id("users"),
        entryId: v.id("mediaEntries"),
        showUsername: v.boolean(),
        sync: v.optional(v.boolean()),
        snapshot: v.object({
            catalogId: v.optional(v.id("catalog")),
            title: v.string(),
            type: mediaTypeValidator,
            headRating: v.optional(v.number()),
            heartRating: v.optional(v.number()),
            rating: v.optional(v.number()),
            ratingSystem: v.optional(ratingSystemValidator),
            dateWatched: v.number(),
            creator: v.optional(v.string()),
            notes: v.optional(v.string()),
            notesSpoiler: v.optional(v.boolean()),
            releaseYear: v.optional(v.number()),
            posterUrl: v.optional(v.string()),
        }),
    }).index("by_entry", ["entryId"]).index("by_user", ["userId"])
      .index("by_author", ["userId", "showUsername"])
      .index("by_author_type", ["userId", "showUsername", "snapshot.type"]),

    // Media entries for finished movies, books, TV shows, video games, board games
    mediaEntries: defineTable({
        catalogId: v.optional(v.id("catalog")),
        userId: v.id("users"),
        title: v.string(),
        normalizedTitle: v.optional(v.string()), // canonical title key for cross-user work matching
        type: mediaTypeValidator,
        headRating: v.optional(v.number()), // 0-5 intellectual satisfaction
        heartRating: v.optional(v.number()), // 0-5 emotional satisfaction
        rating: v.optional(v.number()), // single-axis rating (stars_5: 0.5-5 in 0.5 steps, thumbs: 0|1; legacy score_10: 1-10)
        ratingSystem: v.optional(ratingSystemValidator), // scale used for this entry
        dateWatched: v.number(), // timestamp (most recent finishedAt)
        wishlistedAt: v.optional(v.number()), // when first added to wishlist
        startedAt: v.optional(v.number()), // when moved to in progress
        creator: v.optional(v.string()), // director, author, creator, etc.
        notes: v.optional(v.string()),
        notesSpoiler: v.optional(v.boolean()),
        releaseYear: v.optional(v.number()),
        posterUrl: v.optional(v.string()),
        isFavorite: v.optional(v.boolean()),
        favoritedAt: v.optional(v.number()), // server time when explicitly added to favourites
        tags: v.optional(v.array(v.string())),
        relogs: v.optional(v.array(relogValidator)),
    })
        .index("by_user", ["userId"])
        .index("by_user_and_type", ["userId", "type"])
        .index("by_user_and_date", ["userId", "dateWatched"])
        .index("by_user_and_favorited", ["userId", "favoritedAt"])
        .index("by_catalog_and_user", ["catalogId", "userId"])
        .index("by_type_normalized_title_user", ["type", "normalizedTitle", "userId"])
        .index("by_user_catalog_normalized_type", ["userId", "catalogId", "normalizedTitle", "type"]),

    // Wishlist items (no ratings yet)
    wishlistItems: defineTable({
        savedFromMembership: v.optional(v.id("listItems")),
        catalogId: v.optional(v.id("catalog")),
        userId: v.id("users"),
        title: v.string(),
        type: mediaTypeValidator,
        dateAdded: v.number(), // timestamp (wishlistedAt)
        startedAt: v.optional(v.number()), // preserved if previously in progress
        creator: v.optional(v.string()),
        notes: v.optional(v.string()),
        notesSpoiler: v.optional(v.boolean()),
        releaseYear: v.optional(v.number()),
        posterUrl: v.optional(v.string()),
        tags: v.optional(v.array(v.string())),
    })
        .index("by_user", ["userId"])
        .index("by_user_and_type", ["userId", "type"])
        .index("by_user_and_date", ["userId", "dateAdded"])
        .index("by_user_and_catalog", ["userId", "catalogId"])
        .index("by_catalog_and_user", ["catalogId", "userId"]),

    // Currently reading/watching/playing items
    currentlyItems: defineTable({
        catalogId: v.optional(v.id("catalog")),
        userId: v.id("users"),
        title: v.string(),
        type: mediaTypeValidator,
        dateStarted: v.number(), // timestamp (startedAt)
        wishlistedAt: v.optional(v.number()), // preserved if promoted from wishlist
        progress: v.number(), // 0-100 percentage, or current page/episode when tracked
        creator: v.optional(v.string()),
        notes: v.optional(v.string()),
        notesSpoiler: v.optional(v.boolean()),
        releaseYear: v.optional(v.number()),
        totalPages: v.optional(v.number()), // For books: total page count
        totalEpisodes: v.optional(v.number()), // For TV shows: total episode count
        currentSeason: v.optional(v.number()), // For TV shows: current season (S2E5 mode)
        currentEpisode: v.optional(v.number()), // For TV shows: current episode in season
        posterUrl: v.optional(v.string()),
        tags: v.optional(v.array(v.string())),
    })
        .index("by_user", ["userId"])
        .index("by_user_and_type", ["userId", "type"])
        .index("by_user_and_date", ["userId", "dateStarted"])
        .index("by_user_and_catalog", ["userId", "catalogId"])
        .index("by_catalog_and_user", ["catalogId", "userId"]),

    // Did Not Finish (dropped) items — kept separate from Finished so stats stay clean
    dnfItems: defineTable({
        catalogId: v.optional(v.id("catalog")),
        userId: v.id("users"),
        title: v.string(),
        type: mediaTypeValidator,
        dateDropped: v.number(), // timestamp when marked DNF
        startedAt: v.optional(v.number()),
        wishlistedAt: v.optional(v.number()),
        progress: v.optional(v.number()),
        totalPages: v.optional(v.number()),
        totalEpisodes: v.optional(v.number()),
        currentSeason: v.optional(v.number()),
        currentEpisode: v.optional(v.number()),
        creator: v.optional(v.string()),
        notes: v.optional(v.string()),
        notesSpoiler: v.optional(v.boolean()),
        releaseYear: v.optional(v.number()),
        reason: v.optional(v.string()),
        posterUrl: v.optional(v.string()),
        tags: v.optional(v.array(v.string())),
    })
        .index("by_user", ["userId"])
        .index("by_user_and_type", ["userId", "type"])
        .index("by_user_and_catalog", ["userId", "catalogId"])
        .index("by_catalog_and_user", ["catalogId", "userId"]),

    // Short-lived cross-isolate cache for external provider lookup responses.
    lookupCache: defineTable({
        key: v.string(),
        value: v.any(),
        expiresAt: v.number(),
    }).index("by_key", ["key"]),

    // Background import metadata/backfill jobs (server-driven, one active per user)
    importJobs: defineTable({
        userId: v.id("users"),
        status: v.union(
            v.literal("pending"),
            v.literal("running"),
            v.literal("done"),
            v.literal("cancelled")
        ),
        total: v.number(),
        processed: v.number(),
        enriched: v.number(),
        currentTitle: v.optional(v.string()),
        pending: v.array(v.object({
            status: v.union(
                v.literal("library"),
                v.literal("currently"),
                v.literal("wishlist"),
                v.literal("dnf")
            ),
            id: v.string(),
        })),
        createdAt: v.number(),
        updatedAt: v.number(),
    })
        .index("by_user", ["userId"])
        .index("by_user_and_status", ["userId", "status"]),

    // Custom cross-media lists / collections
    lists: defineTable({
        userId: v.id("users"),
        name: v.string(),
        description: v.optional(v.string()),
        isRanked: v.boolean(),
        visibility: v.optional(listVisibilityValidator),
        showUsername: v.optional(v.boolean()),
        createdAt: v.number(),
        updatedAt: v.number(),
    })
        .index("by_user", ["userId"])
        .index("by_user_visibility_created", ["userId", "visibility", "createdAt"]),

    // Membership rows linking journal items into custom lists
    listItems: defineTable({
        userId: v.id("users"),
        listId: v.id("lists"),
        itemStatus: v.union(
            v.literal("library"),
            v.literal("currently"),
            v.literal("wishlist"),
            v.literal("dnf")
        ),
        itemId: v.string(),
        position: v.number(),
        note: v.optional(v.string()),
        addedAt: v.number(),
    })
        .index("by_user", ["userId"])
        .index("by_list", ["listId"])
        .index("by_user_and_item", ["userId", "itemId"]),
});
