import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ratingSystemValidator, DEFAULT_PROFILE_VISIBILITY } from "./users";
import {
    itemStatusValidator,
    mediaTypeValidator,
    migrateListItems,
    normalizeTags,
    removeListItemsForItem,
} from "./listHelpers";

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

        const [library, currently, wishlist, dnf, settingsDoc] = await Promise.all([
            ctx.db.query("mediaEntries").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
            ctx.db.query("currentlyItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
            ctx.db.query("wishlistItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
            ctx.db.query("dnfItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
            ctx.db.query("userSettings").withIndex("by_user", (q) => q.eq("userId", userId)).first(),
        ]);

        const avatarUrl = settingsDoc?.avatarStorageId
            ? (await ctx.storage.getUrl(settingsDoc.avatarStorageId)) ?? undefined
            : undefined;

        return {
            userId,
            library,
            currently,
            wishlist,
            dnf,
            settings: {
                ratingSystem: settingsDoc?.ratingSystem ?? ("head_heart" as const),
                colorTheme: settingsDoc?.colorTheme ?? "rose",
                displayName: settingsDoc?.displayName,
                username: settingsDoc?.username,
                profilePrivacy: settingsDoc?.profilePrivacy ?? ("friends" as const),
                discoverable: settingsDoc?.discoverable ?? false,
                shareNotes: settingsDoc?.shareNotes ?? false,
                bio: settingsDoc?.bio,
                avatarUrl,
                profileShowcase: settingsDoc?.profileShowcase ?? ("all" as const),
                profileVisibility: settingsDoc?.profileVisibility ?? DEFAULT_PROFILE_VISIBILITY,
                yearlyGoals: settingsDoc?.yearlyGoals ?? [],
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
        isFavorite: v.optional(v.boolean()),
        tags: v.optional(v.array(v.string())),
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
            isFavorite: args.isFavorite === true ? true : undefined,
            tags: normalizeTags(args.tags),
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

        const [library, currently, wishlist, dnf] = await Promise.all([
            ctx.db.query("mediaEntries").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
            ctx.db.query("currentlyItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
            ctx.db.query("wishlistItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
            ctx.db.query("dnfItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
        ]);

        return [
            ...library.map((item) => ({ ...item, status: "library" as const, activityDate: item.dateWatched })),
            ...currently.map((item) => ({ ...item, status: "currently" as const, activityDate: item.dateStarted })),
            ...wishlist.map((item) => ({ ...item, status: "wishlist" as const, activityDate: item.dateAdded })),
            ...dnf.map((item) => ({ ...item, status: "dnf" as const, activityDate: item.dateDropped })),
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
        isFavorite: v.optional(v.boolean()),
        tags: v.optional(v.array(v.string())),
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
        if (args.isFavorite !== undefined) updates.isFavorite = args.isFavorite ? true : undefined;
        if (args.tags !== undefined) updates.tags = normalizeTags(args.tags);

        await ctx.db.patch("mediaEntries", args.id, updates);
    },
});

/** Log a rewatch / reread / replay on a finished entry: snapshots current log into relogs[] and updates top-level fields. */
export const logReexperience = mutation({
    args: {
        id: v.id("mediaEntries"),
        dateWatched: v.number(),
        headRating: v.optional(v.number()),
        heartRating: v.optional(v.number()),
        rating: v.optional(v.number()),
        ratingSystem: v.optional(ratingSystemValidator),
        clearRating: v.optional(v.boolean()),
        notes: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const userId = await getAuthUserId(ctx);
        if (!userId) throw new Error("Not authenticated");

        const entry = await ctx.db.get("mediaEntries", args.id);
        if (!entry) throw new Error("Entry not found");
        if (entry.userId !== userId) throw new Error("Not authorized");

        validateRatings(args);

        const existingRelogs = entry.relogs ?? [];
        const newRelogId = `relog-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

        // If backfilling an older watch, store it directly in relogs[] so top-level dateWatched stays the most recent
        if (args.dateWatched < entry.dateWatched) {
            const olderEntry = {
                id: newRelogId,
                date: args.dateWatched,
                headRating:
                    !args.clearRating && args.ratingSystem === "head_heart" ? args.headRating : undefined,
                heartRating:
                    !args.clearRating && args.ratingSystem === "head_heart" ? args.heartRating : undefined,
                rating:
                    !args.clearRating &&
                    args.ratingSystem !== undefined &&
                    args.ratingSystem !== "head_heart" &&
                    args.ratingSystem !== "none"
                        ? args.rating
                        : undefined,
                ratingSystem:
                    !args.clearRating && args.ratingSystem !== undefined && args.ratingSystem !== "none"
                        ? args.ratingSystem
                        : undefined,
                notes: args.notes?.trim() || undefined,
            };
            const nextRelogs = [...existingRelogs, olderEntry].sort((a, b) => b.date - a.date);
            await ctx.db.patch("mediaEntries", args.id, { relogs: nextRelogs });
            return;
        }

        const priorSnapshot = {
            id: newRelogId,
            date: entry.dateWatched,
            headRating: entry.headRating,
            heartRating: entry.heartRating,
            rating: entry.rating,
            ratingSystem: entry.ratingSystem,
            notes: entry.notes,
        };

        const nextRelogs = [...existingRelogs, priorSnapshot].sort((a, b) => b.date - a.date);

        const updates: Record<string, unknown> = {
            dateWatched: args.dateWatched,
            relogs: nextRelogs,
            notes: args.notes?.trim() || undefined,
        };

        if (args.clearRating) {
            updates.headRating = undefined;
            updates.heartRating = undefined;
            updates.rating = undefined;
            updates.ratingSystem = undefined;
        } else if (args.ratingSystem === "head_heart") {
            updates.ratingSystem = "head_heart";
            updates.headRating = args.headRating;
            updates.heartRating = args.heartRating;
            updates.rating = undefined;
        } else if (args.ratingSystem !== undefined && args.ratingSystem !== "none") {
            updates.ratingSystem = args.ratingSystem;
            updates.rating = args.rating;
            updates.headRating = undefined;
            updates.heartRating = undefined;
        }

        await ctx.db.patch("mediaEntries", args.id, updates);
    },
});

/** Delete a single historical relog entry from a finished media entry. */
export const deleteRelog = mutation({
    args: {
        id: v.id("mediaEntries"),
        relogId: v.string(),
    },
    handler: async (ctx, args) => {
        const userId = await getAuthUserId(ctx);
        if (!userId) throw new Error("Not authenticated");
        const entry = await ctx.db.get("mediaEntries", args.id);
        if (!entry) throw new Error("Entry not found");
        if (entry.userId !== userId) throw new Error("Not authorized");

        const remaining = (entry.relogs ?? []).filter((r) => r.id !== args.relogId);
        await ctx.db.patch("mediaEntries", args.id, {
            relogs: remaining.length > 0 ? remaining : undefined,
        });
    },
});

// Toggle favourite status for a library entry
export const toggleFavorite = mutation({
    args: {
        id: v.id("mediaEntries"),
        isFavorite: v.boolean(),
    },
    handler: async (ctx, args) => {
        const userId = await getAuthUserId(ctx);
        if (!userId) throw new Error("Not authenticated");
        const entry = await ctx.db.get("mediaEntries", args.id);
        if (!entry) throw new Error("Entry not found");
        if (entry.userId !== userId) throw new Error("Not authorized");
        await ctx.db.patch("mediaEntries", args.id, {
            isFavorite: args.isFavorite ? true : undefined,
        });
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

        await removeListItemsForItem(ctx, userId, args.id);
        await ctx.db.delete("mediaEntries", args.id);
    },
});

// Atomically move an item from one status collection to another with updated fields
export const moveItemStatus = mutation({
    args: {
        fromStatus: itemStatusValidator,
        toStatus: itemStatusValidator,
        libraryId: v.optional(v.id("mediaEntries")),
        currentlyId: v.optional(v.id("currentlyItems")),
        wishlistId: v.optional(v.id("wishlistItems")),
        dnfId: v.optional(v.id("dnfItems")),
        title: v.string(),
        type: mediaTypeValidator,
        date: v.number(),
        creator: v.optional(v.string()),
        notes: v.optional(v.string()),
        reason: v.optional(v.string()),
        posterUrl: v.optional(v.string()),
        headRating: v.optional(v.number()),
        heartRating: v.optional(v.number()),
        rating: v.optional(v.number()),
        ratingSystem: v.optional(ratingSystemValidator),
        isFavorite: v.optional(v.boolean()),
        progress: v.optional(v.number()),
        totalPages: v.optional(v.number()),
        totalEpisodes: v.optional(v.number()),
        currentSeason: v.optional(v.number()),
        currentEpisode: v.optional(v.number()),
        tags: v.optional(v.array(v.string())),
    },
    handler: async (ctx, args) => {
        const userId = await getAuthUserId(ctx);
        if (!userId) throw new Error("Not authenticated");
        if (args.fromStatus === args.toStatus) throw new Error("Source and destination status must differ");

        // Verify ownership, capture lifecycle timestamps, and delete source record
        let preservedWishlistedAt: number | undefined;
        let preservedStartedAt: number | undefined;
        let preservedTags: string[] | undefined;
        let oldItemId: string;

        if (args.fromStatus === "library") {
            if (!args.libraryId) throw new Error("Missing libraryId");
            const existing = await ctx.db.get("mediaEntries", args.libraryId);
            if (!existing || existing.userId !== userId) throw new Error("Not authorized");
            preservedWishlistedAt = existing.wishlistedAt;
            preservedStartedAt = existing.startedAt;
            preservedTags = existing.tags;
            oldItemId = args.libraryId;
            await ctx.db.delete("mediaEntries", args.libraryId);
        } else if (args.fromStatus === "currently") {
            if (!args.currentlyId) throw new Error("Missing currentlyId");
            const existing = await ctx.db.get("currentlyItems", args.currentlyId);
            if (!existing || existing.userId !== userId) throw new Error("Not authorized");
            preservedWishlistedAt = existing.wishlistedAt;
            preservedStartedAt = existing.dateStarted;
            preservedTags = existing.tags;
            oldItemId = args.currentlyId;
            await ctx.db.delete("currentlyItems", args.currentlyId);
        } else if (args.fromStatus === "wishlist") {
            if (!args.wishlistId) throw new Error("Missing wishlistId");
            const existing = await ctx.db.get("wishlistItems", args.wishlistId);
            if (!existing || existing.userId !== userId) throw new Error("Not authorized");
            preservedWishlistedAt = existing.dateAdded;
            preservedStartedAt = existing.startedAt;
            preservedTags = existing.tags;
            oldItemId = args.wishlistId;
            await ctx.db.delete("wishlistItems", args.wishlistId);
        } else {
            if (!args.dnfId) throw new Error("Missing dnfId");
            const existing = await ctx.db.get("dnfItems", args.dnfId);
            if (!existing || existing.userId !== userId) throw new Error("Not authorized");
            preservedWishlistedAt = existing.wishlistedAt;
            preservedStartedAt = existing.startedAt;
            preservedTags = existing.tags;
            oldItemId = args.dnfId;
            await ctx.db.delete("dnfItems", args.dnfId);
        }

        const nextTags = args.tags !== undefined ? normalizeTags(args.tags) : preservedTags;
        let newItemId: string;

        // Insert destination record
        if (args.toStatus === "library") {
            validateRatings(args);
            newItemId = await ctx.db.insert("mediaEntries", {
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
                isFavorite: args.isFavorite === true ? true : undefined,
                tags: nextTags,
            });
        } else if (args.toStatus === "currently") {
            newItemId = await ctx.db.insert("currentlyItems", {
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
                tags: nextTags,
            });
        } else if (args.toStatus === "wishlist") {
            newItemId = await ctx.db.insert("wishlistItems", {
                userId,
                title: args.title,
                type: args.type,
                dateAdded: preservedWishlistedAt ?? args.date,
                startedAt: preservedStartedAt,
                creator: args.creator,
                notes: args.notes,
                posterUrl: args.posterUrl,
                tags: nextTags,
            });
        } else {
            newItemId = await ctx.db.insert("dnfItems", {
                userId,
                title: args.title,
                type: args.type,
                dateDropped: args.date,
                wishlistedAt: preservedWishlistedAt,
                startedAt: preservedStartedAt,
                progress: args.progress,
                totalPages: args.totalPages,
                totalEpisodes: args.totalEpisodes,
                currentSeason: args.currentSeason,
                currentEpisode: args.currentEpisode,
                creator: args.creator,
                notes: args.notes,
                reason: args.reason?.trim() || undefined,
                posterUrl: args.posterUrl,
                tags: nextTags,
            });
        }

        await migrateListItems(ctx, userId, oldItemId, args.toStatus, newItemId);
    },
});
