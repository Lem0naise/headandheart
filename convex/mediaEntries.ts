import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ratingSystemValidator } from "./users";

// Media type validator
const mediaTypeValidator = v.union(
    v.literal("movie"),
    v.literal("book"),
    v.literal("tvshow"),
    v.literal("videogame"),
    v.literal("boardgame")
);

type RatingSystem = "head_heart" | "stars_5" | "score_10" | "thumbs" | "none";

function validateRatings(args: {
    headRating?: number;
    heartRating?: number;
    rating?: number;
    ratingSystem?: RatingSystem;
}) {
    if (args.headRating !== undefined && (!Number.isInteger(args.headRating) || args.headRating < 0 || args.headRating > 5)) {
        throw new Error("Head rating must be an integer between 0 and 5");
    }
    if (args.heartRating !== undefined && (!Number.isInteger(args.heartRating) || args.heartRating < 0 || args.heartRating > 5)) {
        throw new Error("Heart rating must be an integer between 0 and 5");
    }
    if (args.rating !== undefined) {
        if (args.ratingSystem === "stars_5" && (args.rating < 0 || args.rating > 5)) {
            throw new Error("Star rating must be between 0 and 5");
        }
        if (args.ratingSystem === "score_10" && (!Number.isInteger(args.rating) || args.rating < 1 || args.rating > 10)) {
            throw new Error("Score must be an integer between 1 and 10");
        }
        if (args.ratingSystem === "thumbs" && args.rating !== 0 && args.rating !== 1) {
            throw new Error("Thumbs rating must be 0 or 1");
        }
    }
}

// Single-roundtrip workspace query: all three collections + user settings
export const getWorkspaceData = query({
    args: {},
    handler: async (ctx) => {
        const userId = await getAuthUserId(ctx);
        if (!userId) return null;

        const [library, currently, wishlist, settingsDoc] = await Promise.all([
            ctx.db.query("mediaEntries").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
            ctx.db.query("currentlyItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
            ctx.db.query("wishlistItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
            ctx.db.query("userSettings").withIndex("by_user", (q) => q.eq("userId", userId)).first(),
        ]);

        return {
            userId,
            library,
            currently,
            wishlist,
            settings: {
                ratingSystem: settingsDoc?.ratingSystem ?? ("head_heart" as const),
            },
        };
    },
});

// Add a new media entry (ratings are optional)
export const addMediaEntry = mutation({
    args: {
        title: v.string(),
        type: mediaTypeValidator,
        headRating: v.optional(v.number()),
        heartRating: v.optional(v.number()),
        rating: v.optional(v.number()),
        ratingSystem: v.optional(ratingSystemValidator),
        dateWatched: v.number(),
        creator: v.optional(v.string()),
        notes: v.optional(v.string()),
        posterUrl: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const userId = await getAuthUserId(ctx);
        if (!userId) {
            throw new Error("Not authenticated");
        }

        validateRatings(args);

        const id = await ctx.db.insert("mediaEntries", {
            userId,
            title: args.title,
            type: args.type,
            headRating: args.headRating,
            heartRating: args.heartRating,
            rating: args.rating,
            ratingSystem: args.ratingSystem,
            dateWatched: args.dateWatched,
            creator: args.creator,
            notes: args.notes,
            posterUrl: args.posterUrl,
        });

        return id;
    },
});

// Unified, user-owned data for cross-status search and export.
export const getAllMedia = query({
    args: {},
    handler: async (ctx) => {
        const userId = await getAuthUserId(ctx);
        if (!userId) return [];

        const [library, currently, wishlist] = await Promise.all([
            ctx.db.query("mediaEntries").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
            ctx.db.query("currentlyItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
            ctx.db.query("wishlistItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
        ]);

        return [
            ...library.map((item) => ({ ...item, status: "library" as const, activityDate: item.dateWatched })),
            ...currently.map((item) => ({ ...item, status: "currently" as const, activityDate: item.dateStarted })),
            ...wishlist.map((item) => ({ ...item, status: "wishlist" as const, activityDate: item.dateAdded })),
        ];
    },
});

// Get all media entries for the current user
export const getMediaEntries = query({
    args: {
        typeFilter: v.optional(mediaTypeValidator),
    },
    handler: async (ctx, args) => {
        const userId = await getAuthUserId(ctx);
        if (!userId) {
            return [];
        }

        if (args.typeFilter) {
            const type = args.typeFilter;
            return await ctx.db
                .query("mediaEntries")
                .withIndex("by_user_and_type", (q) =>
                    q.eq("userId", userId).eq("type", type)
                )
                .collect();
        }

        return await ctx.db
            .query("mediaEntries")
            .withIndex("by_user", (q) => q.eq("userId", userId))
            .collect();
    },
});

// Update a media entry
export const updateMediaEntry = mutation({
    args: {
        id: v.id("mediaEntries"),
        title: v.optional(v.string()),
        type: v.optional(mediaTypeValidator),
        headRating: v.optional(v.number()),
        heartRating: v.optional(v.number()),
        rating: v.optional(v.number()),
        ratingSystem: v.optional(ratingSystemValidator),
        clearRating: v.optional(v.boolean()),
        dateWatched: v.optional(v.number()),
        creator: v.optional(v.string()),
        notes: v.optional(v.string()),
        posterUrl: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const userId = await getAuthUserId(ctx);
        if (!userId) {
            throw new Error("Not authenticated");
        }

        const entry = await ctx.db.get("mediaEntries", args.id);
        if (!entry) {
            throw new Error("Entry not found");
        }
        if (entry.userId !== userId) {
            throw new Error("Not authorized to update this entry");
        }

        validateRatings(args);

        const updates: Record<string, unknown> = {};
        if (args.title !== undefined) updates.title = args.title;
        if (args.type !== undefined) updates.type = args.type;
        if (args.clearRating) {
            updates.headRating = undefined;
            updates.heartRating = undefined;
            updates.rating = undefined;
            updates.ratingSystem = undefined;
        } else {
            if (args.ratingSystem !== undefined) updates.ratingSystem = args.ratingSystem;
            if (args.ratingSystem === "head_heart") {
                updates.headRating = args.headRating;
                updates.heartRating = args.heartRating;
                updates.rating = undefined;
            } else if (args.ratingSystem !== undefined && args.ratingSystem !== "none") {
                updates.rating = args.rating;
                updates.headRating = undefined;
                updates.heartRating = undefined;
            } else {
                if (args.headRating !== undefined) updates.headRating = args.headRating;
                if (args.heartRating !== undefined) updates.heartRating = args.heartRating;
                if (args.rating !== undefined) updates.rating = args.rating;
            }
        }
        if (args.dateWatched !== undefined) updates.dateWatched = args.dateWatched;
        if (args.creator !== undefined) updates.creator = args.creator || undefined;
        if (args.notes !== undefined) updates.notes = args.notes || undefined;
        if (args.posterUrl !== undefined) updates.posterUrl = args.posterUrl;

        await ctx.db.patch("mediaEntries", args.id, updates);
    },
});

// Delete a media entry
export const deleteMediaEntry = mutation({
    args: {
        id: v.id("mediaEntries"),
    },
    handler: async (ctx, args) => {
        const userId = await getAuthUserId(ctx);
        if (!userId) {
            throw new Error("Not authenticated");
        }

        const entry = await ctx.db.get("mediaEntries", args.id);
        if (!entry) {
            throw new Error("Entry not found");
        }
        if (entry.userId !== userId) {
            throw new Error("Not authorized to delete this entry");
        }

        await ctx.db.delete("mediaEntries", args.id);
    },
});

// Atomically move an item from one status collection to another with updated fields
export const moveItemStatus = mutation({
    args: {
        fromStatus: v.union(v.literal("library"), v.literal("currently"), v.literal("wishlist")),
        toStatus: v.union(v.literal("library"), v.literal("currently"), v.literal("wishlist")),
        libraryId: v.optional(v.id("mediaEntries")),
        currentlyId: v.optional(v.id("currentlyItems")),
        wishlistId: v.optional(v.id("wishlistItems")),
        title: v.string(),
        type: mediaTypeValidator,
        date: v.number(),
        creator: v.optional(v.string()),
        notes: v.optional(v.string()),
        posterUrl: v.optional(v.string()),
        headRating: v.optional(v.number()),
        heartRating: v.optional(v.number()),
        rating: v.optional(v.number()),
        ratingSystem: v.optional(ratingSystemValidator),
        progress: v.optional(v.number()),
        totalPages: v.optional(v.number()),
        totalEpisodes: v.optional(v.number()),
        currentSeason: v.optional(v.number()),
        currentEpisode: v.optional(v.number()),
    },
    handler: async (ctx, args) => {
        const userId = await getAuthUserId(ctx);
        if (!userId) throw new Error("Not authenticated");
        if (args.fromStatus === args.toStatus) throw new Error("Source and destination status must differ");

        // Verify ownership, capture lifecycle timestamps, and delete source record
        let preservedWishlistedAt: number | undefined;
        let preservedStartedAt: number | undefined;

        if (args.fromStatus === "library") {
            if (!args.libraryId) throw new Error("Missing libraryId");
            const existing = await ctx.db.get("mediaEntries", args.libraryId);
            if (!existing || existing.userId !== userId) throw new Error("Not authorized");
            preservedWishlistedAt = existing.wishlistedAt;
            preservedStartedAt = existing.startedAt;
            await ctx.db.delete("mediaEntries", args.libraryId);
        } else if (args.fromStatus === "currently") {
            if (!args.currentlyId) throw new Error("Missing currentlyId");
            const existing = await ctx.db.get("currentlyItems", args.currentlyId);
            if (!existing || existing.userId !== userId) throw new Error("Not authorized");
            preservedWishlistedAt = existing.wishlistedAt;
            preservedStartedAt = existing.dateStarted;
            await ctx.db.delete("currentlyItems", args.currentlyId);
        } else {
            if (!args.wishlistId) throw new Error("Missing wishlistId");
            const existing = await ctx.db.get("wishlistItems", args.wishlistId);
            if (!existing || existing.userId !== userId) throw new Error("Not authorized");
            preservedWishlistedAt = existing.dateAdded;
            preservedStartedAt = existing.startedAt;
            await ctx.db.delete("wishlistItems", args.wishlistId);
        }

        // Insert destination record
        if (args.toStatus === "library") {
            validateRatings(args);
            await ctx.db.insert("mediaEntries", {
                userId,
                title: args.title,
                type: args.type,
                dateWatched: args.date,
                wishlistedAt: preservedWishlistedAt,
                startedAt: preservedStartedAt,
                creator: args.creator,
                notes: args.notes,
                posterUrl: args.posterUrl,
                headRating: args.headRating,
                heartRating: args.heartRating,
                rating: args.rating,
                ratingSystem: args.ratingSystem,
            });
        } else if (args.toStatus === "currently") {
            await ctx.db.insert("currentlyItems", {
                userId,
                title: args.title,
                type: args.type,
                dateStarted: args.date,
                wishlistedAt: preservedWishlistedAt,
                progress: args.progress ?? 0,
                creator: args.creator,
                notes: args.notes,
                posterUrl: args.posterUrl,
                totalPages: args.totalPages,
                totalEpisodes: args.totalEpisodes,
                currentSeason: args.currentSeason,
                currentEpisode: args.currentEpisode,
            });
        } else {
            await ctx.db.insert("wishlistItems", {
                userId,
                title: args.title,
                type: args.type,
                dateAdded: preservedWishlistedAt ?? args.date,
                startedAt: preservedStartedAt,
                creator: args.creator,
                notes: args.notes,
                posterUrl: args.posterUrl,
            });
        }
    },
});
