import { removePublication, syncPublication } from "./reviews";
import { v } from "convex/values";
import { query, mutation, internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ratingSystemValidator } from "./users";
import {
    normalizeMediaEntryRating,
    validateRatings,
} from "./ratingHelpers";
import { normalizeMediaTitle, normalizeReleaseYear, validateMediaFields } from "./validation";
import {
    catalogIdValidator,
    itemStatusValidator,
    mediaTypeValidator,
    migrateListItems,
    normalizeTags,
    nullableCatalogIdValidator,
    nullableReleaseYearValidator,
    removeListItemsForItem,
    validateCatalogRef,
} from "./listHelpers";

// Strip server-only fields from journal documents before sending them to the
// browser. `_creationTime` is kept for deterministic client-side tie-breaking.
function projectWorkspaceDoc<T extends { userId?: unknown; normalizedTitle?: unknown }>(doc: T) {
    const { userId: _userId, normalizedTitle: _normalizedTitle, ...rest } = doc;
    return rest;
}

// Single-roundtrip workspace query for journal entries.
// Settings and avatar URLs live in users.getUserSettings so theme/profile edits
// don't invalidate and recompute all journal tables.
export const getWorkspaceData = query({
    args: {},
    handler: async (ctx) => {
        const userId = await getAuthUserId(ctx);
        if (!userId) return null;

        const [library, currently, wishlist, dnf] = await Promise.all([
            ctx.db.query("mediaEntries").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
            ctx.db.query("currentlyItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
            ctx.db.query("wishlistItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
            ctx.db.query("dnfItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
        ]);

        return {
            userId,
            library: library.map((entry) => projectWorkspaceDoc(normalizeMediaEntryRating(entry))),
            currently: currently.map((entry) => projectWorkspaceDoc(entry)),
            wishlist: wishlist.map((entry) => projectWorkspaceDoc(entry)),
            dnf: dnf.map((entry) => projectWorkspaceDoc(entry)),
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
        notesSpoiler: v.optional(v.boolean()),
        releaseYear: v.optional(v.number()),
        posterUrl: v.optional(v.string()),
        isFavorite: v.optional(v.boolean()),
        tags: v.optional(v.array(v.string())),
        catalogId: v.optional(catalogIdValidator),
    },
    handler: async (ctx, args) => {
        const userId = await getAuthUserId(ctx);
        if (!userId) {
            throw new Error("Not authenticated");
        }

        validateRatings(args);
        validateMediaFields(args);

        const catalogId = await validateCatalogRef(ctx, args.catalogId, args.type);

        const id = await ctx.db.insert("mediaEntries", {
            userId,
            title: args.title,
            normalizedTitle: normalizeMediaTitle(args.title),
            type: args.type,
            headRating: args.headRating,
            heartRating: args.heartRating,
            rating: args.rating,
            ratingSystem: args.ratingSystem,
            dateWatched: args.dateWatched,
            creator: args.creator,
            notes: args.notes,
            notesSpoiler: args.notesSpoiler === true ? true : undefined,
            releaseYear: normalizeReleaseYear(args.releaseYear),
            posterUrl: args.posterUrl,
            isFavorite: args.isFavorite === true ? true : undefined,
            favoritedAt: args.isFavorite === true ? Date.now() : undefined,
            tags: normalizeTags(args.tags),
            catalogId,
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
            ...library.map((item) => ({ ...projectWorkspaceDoc(normalizeMediaEntryRating(item)), status: "library" as const, activityDate: item.dateWatched })),
            ...currently.map((item) => ({ ...projectWorkspaceDoc(item), status: "currently" as const, activityDate: item.dateStarted })),
            ...wishlist.map((item) => ({ ...projectWorkspaceDoc(item), status: "wishlist" as const, activityDate: item.dateAdded })),
            ...dnf.map((item) => ({ ...projectWorkspaceDoc(item), status: "dnf" as const, activityDate: item.dateDropped })),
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
            const filtered = await ctx.db
                .query("mediaEntries")
                .withIndex("by_user_and_type", (q) =>
                    q.eq("userId", userId).eq("type", type)
                )
                .collect();
            return filtered.map(normalizeMediaEntryRating);
        }

        const entries = await ctx.db
            .query("mediaEntries")
            .withIndex("by_user", (q) => q.eq("userId", userId))
            .collect();
        return entries.map(normalizeMediaEntryRating);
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
        notesSpoiler: v.optional(v.boolean()),
        releaseYear: nullableReleaseYearValidator,
        posterUrl: v.optional(v.string()),
        isFavorite: v.optional(v.boolean()),
        tags: v.optional(v.array(v.string())),
        catalogId: nullableCatalogIdValidator,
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
        validateMediaFields(args);

        const updates: Record<string, unknown> = {};
        if (args.title !== undefined) {
            updates.title = args.title;
            updates.normalizedTitle = normalizeMediaTitle(args.title);
        } else if (entry.normalizedTitle === undefined) {
            // Backfill the derived key for legacy rows on any save.
            updates.normalizedTitle = normalizeMediaTitle(entry.title);
        }
        if (args.type !== undefined) updates.type = args.type;
        if (args.clearRating || args.ratingSystem === "none") {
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
            } else if (args.ratingSystem !== undefined) {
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
        if (args.notesSpoiler !== undefined) updates.notesSpoiler = args.notesSpoiler ? true : undefined;
        if (args.releaseYear !== undefined) updates.releaseYear = normalizeReleaseYear(args.releaseYear);
        if (args.posterUrl !== undefined) updates.posterUrl = args.posterUrl;
        if (args.isFavorite !== undefined) {
            updates.isFavorite = args.isFavorite ? true : undefined;
            updates.favoritedAt = args.isFavorite
                ? (entry.isFavorite ? (entry.favoritedAt ?? Date.now()) : Date.now())
                : undefined;
        }
        if (args.tags !== undefined) updates.tags = normalizeTags(args.tags);

        if (args.catalogId !== undefined) {
            // Explicit set (id) or clear (null), validated against the effective type.
            const effectiveType = args.type ?? entry.type;
            updates.catalogId = await validateCatalogRef(ctx, args.catalogId, effectiveType);
        } else if (args.type !== undefined && args.type !== entry.type) {
            // Media type changed without an explicit catalog reference: the old
            // link is now stale, so clear it.
            updates.catalogId = undefined;
        }

        await ctx.db.patch("mediaEntries", args.id, updates);
        await syncPublication(ctx, args.id);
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
        notesSpoiler: v.optional(v.boolean()),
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
                notesSpoiler: args.notesSpoiler ? true : undefined,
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
            notesSpoiler: entry.notesSpoiler,
        };

        const nextRelogs = [...existingRelogs, priorSnapshot].sort((a, b) => b.date - a.date);

        const updates: Record<string, unknown> = {
            dateWatched: args.dateWatched,
            relogs: nextRelogs,
            notes: args.notes?.trim() || undefined,
            notesSpoiler: args.notesSpoiler ? true : undefined,
        };

        if (args.clearRating || args.ratingSystem === "none") {
            updates.headRating = undefined;
            updates.heartRating = undefined;
            updates.rating = undefined;
            updates.ratingSystem = undefined;
        } else if (args.ratingSystem === "head_heart") {
            updates.ratingSystem = "head_heart";
            updates.headRating = args.headRating;
            updates.heartRating = args.heartRating;
            updates.rating = undefined;
        } else if (args.ratingSystem !== undefined) {
            updates.ratingSystem = args.ratingSystem;
            updates.rating = args.rating;
            updates.headRating = undefined;
            updates.heartRating = undefined;
        }

        await ctx.db.patch("mediaEntries", args.id, updates);
        await syncPublication(ctx, args.id);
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
            favoritedAt: args.isFavorite
                ? (entry.isFavorite ? (entry.favoritedAt ?? Date.now()) : Date.now())
                : undefined,
        });
    },
});

/**
 * Backfills `favoritedAt` for legacy favourites saved before the field existed.
 * Uses the entry's historical watch date (fallback: creation time) so backfilled
 * favourites do not jump to the top of friend activity feeds as if new.
 */
export const backfillFavoritedAt = internalMutation({
    args: {
        batchSize: v.optional(v.number()),
    },
    handler: async (ctx, args) => {
        const limit = Math.max(1, Math.min(Math.floor(args.batchSize ?? 200), 1000));
        const entries = await ctx.db
            .query("mediaEntries")
            .filter((q) =>
                q.and(
                    q.eq(q.field("isFavorite"), true),
                    q.eq(q.field("favoritedAt"), undefined)
                )
            )
            .take(limit);
        for (const entry of entries) {
            await ctx.db.patch("mediaEntries", entry._id, {
                favoritedAt: entry.dateWatched > 0 ? entry.dateWatched : entry._creationTime,
            });
        }
        return { updated: entries.length };
    },
});

/**
 * Backfills `normalizedTitle` on existing media entries in cursor-paginated
 * batches. Safe to re-run; entries already carrying the canonical key are
 * skipped.
 */
export const backfillNormalizedTitle = internalMutation({
    args: {
        cursor: v.optional(v.string()),
        batchSize: v.optional(v.number()),
    },
    handler: async (ctx, args) => {
        const numItems = Math.max(1, Math.min(Math.floor(args.batchSize ?? 200), 1000));
        const page = await ctx.db
            .query("mediaEntries")
            .paginate({ numItems, cursor: args.cursor ?? null });
        let patched = 0;
        for (const entry of page.page) {
            const normalizedTitle = normalizeMediaTitle(entry.title);
            if (entry.normalizedTitle === normalizedTitle) continue;
            await ctx.db.patch("mediaEntries", entry._id, { normalizedTitle });
            patched++;
        }
        return {
            patched,
            isDone: page.isDone,
            continueCursor: page.continueCursor,
        };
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
        await removePublication(ctx, args.id);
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
        notesSpoiler: v.optional(v.boolean()),
        releaseYear: nullableReleaseYearValidator,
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
        catalogId: nullableCatalogIdValidator,
    },
    handler: async (ctx, args) => {
        const userId = await getAuthUserId(ctx);
        if (!userId) throw new Error("Not authenticated");
        if (args.fromStatus === args.toStatus) throw new Error("Source and destination status must differ");
        validateMediaFields(args);

        // Resolve an explicit catalog reference before mutating anything, so a
        // bad id never deletes the source item first.
        const explicitCatalogId =
            args.catalogId !== undefined
                ? await validateCatalogRef(ctx, args.catalogId, args.type)
                : undefined;

        // Verify ownership, capture lifecycle timestamps, and delete source record
        let preservedWishlistedAt: number | undefined;
        let preservedStartedAt: number | undefined;
        let preservedTags: string[] | undefined;
        let preservedCatalogId: Id<"catalog"> | undefined;
        let preservedNotesSpoiler: boolean | undefined;
        let preservedReleaseYear: number | undefined;
        let oldItemId: string;

        if (args.fromStatus === "library") {
            if (!args.libraryId) throw new Error("Missing libraryId");
            const existing = await ctx.db.get("mediaEntries", args.libraryId);
            if (!existing || existing.userId !== userId) throw new Error("Not authorized");
            preservedWishlistedAt = existing.wishlistedAt;
            preservedStartedAt = existing.startedAt;
            preservedTags = existing.tags;
            preservedNotesSpoiler = existing.notesSpoiler;
            preservedReleaseYear = existing.releaseYear;
            preservedCatalogId = existing.type === args.type ? existing.catalogId : undefined;
            oldItemId = args.libraryId;
            await removePublication(ctx, args.libraryId);
            await ctx.db.delete("mediaEntries", args.libraryId);
        } else if (args.fromStatus === "currently") {
            if (!args.currentlyId) throw new Error("Missing currentlyId");
            const existing = await ctx.db.get("currentlyItems", args.currentlyId);
            if (!existing || existing.userId !== userId) throw new Error("Not authorized");
            preservedWishlistedAt = existing.wishlistedAt;
            preservedStartedAt = existing.dateStarted;
            preservedTags = existing.tags;
            preservedNotesSpoiler = existing.notesSpoiler;
            preservedReleaseYear = existing.releaseYear;
            preservedCatalogId = existing.type === args.type ? existing.catalogId : undefined;
            oldItemId = args.currentlyId;
            await ctx.db.delete("currentlyItems", args.currentlyId);
        } else if (args.fromStatus === "wishlist") {
            if (!args.wishlistId) throw new Error("Missing wishlistId");
            const existing = await ctx.db.get("wishlistItems", args.wishlistId);
            if (!existing || existing.userId !== userId) throw new Error("Not authorized");
            preservedWishlistedAt = existing.dateAdded;
            preservedStartedAt = existing.startedAt;
            preservedTags = existing.tags;
            preservedNotesSpoiler = existing.notesSpoiler;
            preservedReleaseYear = existing.releaseYear;
            preservedCatalogId = existing.type === args.type ? existing.catalogId : undefined;
            oldItemId = args.wishlistId;
            await ctx.db.delete("wishlistItems", args.wishlistId);
        } else {
            if (!args.dnfId) throw new Error("Missing dnfId");
            const existing = await ctx.db.get("dnfItems", args.dnfId);
            if (!existing || existing.userId !== userId) throw new Error("Not authorized");
            preservedWishlistedAt = existing.wishlistedAt;
            preservedStartedAt = existing.startedAt;
            preservedTags = existing.tags;
            preservedNotesSpoiler = existing.notesSpoiler;
            preservedReleaseYear = existing.releaseYear;
            preservedCatalogId = existing.type === args.type ? existing.catalogId : undefined;
            oldItemId = args.dnfId;
            await ctx.db.delete("dnfItems", args.dnfId);
        }

        const nextTags = args.tags !== undefined ? normalizeTags(args.tags) : preservedTags;
        const nextCatalogId = args.catalogId !== undefined ? explicitCatalogId : preservedCatalogId;
        const nextReleaseYear =
            args.releaseYear !== undefined
                ? normalizeReleaseYear(args.releaseYear)
                : preservedReleaseYear;
        const nextNotesSpoiler =
            args.notesSpoiler !== undefined
                ? args.notesSpoiler
                    ? true
                    : undefined
                : preservedNotesSpoiler;
        let newItemId: string;

        // Insert destination record
        if (args.toStatus === "library") {
            validateRatings(args);
            newItemId = await ctx.db.insert("mediaEntries", {
                userId,
                title: args.title,
                normalizedTitle: normalizeMediaTitle(args.title),
                type: args.type,
                dateWatched: args.date,
                wishlistedAt: preservedWishlistedAt,
                startedAt: preservedStartedAt,
                creator: args.creator,
                notes: args.notes,
                notesSpoiler: nextNotesSpoiler,
                releaseYear: nextReleaseYear,
                posterUrl: args.posterUrl,
                headRating: args.headRating,
                heartRating: args.heartRating,
                rating: args.rating,
                ratingSystem: args.ratingSystem,
                isFavorite: args.isFavorite === true ? true : undefined,
                favoritedAt: args.isFavorite === true ? Date.now() : undefined,
                tags: nextTags,
                catalogId: nextCatalogId,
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
                notesSpoiler: nextNotesSpoiler,
                releaseYear: nextReleaseYear,
                posterUrl: args.posterUrl,
                totalPages: args.totalPages,
                totalEpisodes: args.totalEpisodes,
                currentSeason: args.currentSeason,
                currentEpisode: args.currentEpisode,
                tags: nextTags,
                catalogId: nextCatalogId,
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
                notesSpoiler: nextNotesSpoiler,
                releaseYear: nextReleaseYear,
                posterUrl: args.posterUrl,
                tags: nextTags,
                catalogId: nextCatalogId,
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
                notesSpoiler: nextNotesSpoiler,
                releaseYear: nextReleaseYear,
                reason: args.reason?.trim() || undefined,
                posterUrl: args.posterUrl,
                tags: nextTags,
                catalogId: nextCatalogId,
            });
        }

        await migrateListItems(ctx, userId, oldItemId, args.toStatus, newItemId);
        return newItemId;
    },
});
