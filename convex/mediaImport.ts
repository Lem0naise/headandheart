import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ratingSystemValidator } from "./users";
import { mediaTypeValidator, normalizeTags, relogValidator } from "./listHelpers";

const commonFields = {
  title: v.string(),
  type: mediaTypeValidator,
  date: v.number(),
  wishlistedAt: v.optional(v.number()),
  startedAt: v.optional(v.number()),
  creator: v.optional(v.string()),
  notes: v.optional(v.string()),
  posterUrl: v.optional(v.string()),
  tags: v.optional(v.array(v.string())),
};

const importedRowValidator = v.union(
  v.object({
    status: v.literal("library"),
    ...commonFields,
    headRating: v.optional(v.number()),
    heartRating: v.optional(v.number()),
    rating: v.optional(v.number()),
    ratingSystem: v.optional(ratingSystemValidator),
    isFavorite: v.optional(v.boolean()),
    relogs: v.optional(v.array(relogValidator)),
  }),
  v.object({
    status: v.literal("wishlist"),
    ...commonFields,
  }),
  v.object({
    status: v.literal("currently"),
    ...commonFields,
    progress: v.number(),
    totalPages: v.optional(v.number()),
    totalEpisodes: v.optional(v.number()),
    currentSeason: v.optional(v.number()),
    currentEpisode: v.optional(v.number()),
  }),
  v.object({
    status: v.literal("dnf"),
    ...commonFields,
    reason: v.optional(v.string()),
    progress: v.optional(v.number()),
    totalPages: v.optional(v.number()),
    totalEpisodes: v.optional(v.number()),
    currentSeason: v.optional(v.number()),
    currentEpisode: v.optional(v.number()),
  }),
);

type MediaType = "movie" | "book" | "tvshow" | "videogame" | "boardgame";
type RatingSystem = "head_heart" | "stars_5" | "score_10" | "thumbs" | "none";

function normalizeTitleKey(title: string): string {
  return title.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function canLookupCreator(type: MediaType): boolean {
  return type === "movie" || type === "tvshow" || type === "book";
}

function validateImportedRatings(args: {
  headRating?: number;
  heartRating?: number;
  rating?: number;
  ratingSystem?: RatingSystem;
}) {
  if (
    args.headRating !== undefined &&
    (!Number.isInteger(args.headRating) || args.headRating < 0 || args.headRating > 5)
  ) {
    throw new Error("Head rating must be an integer between 0 and 5");
  }
  if (
    args.heartRating !== undefined &&
    (!Number.isInteger(args.heartRating) || args.heartRating < 0 || args.heartRating > 5)
  ) {
    throw new Error("Heart rating must be an integer between 0 and 5");
  }
  if (args.rating !== undefined) {
    if (args.ratingSystem === "stars_5" && (!Number.isFinite(args.rating) || args.rating < 0 || args.rating > 5)) {
      throw new Error("Star rating must be between 0 and 5");
    }
    if (
      args.ratingSystem === "score_10" &&
      (!Number.isInteger(args.rating) || args.rating < 1 || args.rating > 10)
    ) {
      throw new Error("Score must be an integer between 1 and 10");
    }
    if (args.ratingSystem === "thumbs" && args.rating !== 0 && args.rating !== 1) {
      throw new Error("Thumbs rating must be 0 or 1");
    }
  }
}

export const importMediaRows = mutation({
  args: {
    mode: v.union(v.literal("add"), v.literal("replace")),
    duplicateStrategy: v.optional(
      v.union(v.literal("skip"), v.literal("update"), v.literal("allow")),
    ),
    rows: v.array(importedRowValidator),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");

    const strategy = args.duplicateStrategy ?? (args.mode === "replace" ? "allow" : "skip");

    const [existingLibrary, existingWishlist, existingCurrently, existingDnf] = await Promise.all([
      ctx.db.query("mediaEntries").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
      ctx.db.query("wishlistItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
      ctx.db.query("currentlyItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
      ctx.db.query("dnfItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
    ]);

    if (args.mode === "replace") {
      const existingListItems = await ctx.db
        .query("listItems")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect();
      for (const item of existingListItems) await ctx.db.delete("listItems", item._id);
      for (const item of existingLibrary) await ctx.db.delete("mediaEntries", item._id);
      for (const item of existingWishlist) await ctx.db.delete("wishlistItems", item._id);
      for (const item of existingCurrently) await ctx.db.delete("currentlyItems", item._id);
      for (const item of existingDnf) await ctx.db.delete("dnfItems", item._id);
    }

    const libraryByKey = new Map<string, (typeof existingLibrary)[number]>();
    const wishlistByKey = new Map<string, (typeof existingWishlist)[number]>();
    const currentlyByKey = new Map<string, (typeof existingCurrently)[number]>();
    const dnfByKey = new Map<string, (typeof existingDnf)[number]>();

    if (args.mode !== "replace") {
      for (const item of existingLibrary) {
        libraryByKey.set(`${item.type}|${normalizeTitleKey(item.title)}`, item);
      }
      for (const item of existingWishlist) {
        wishlistByKey.set(`${item.type}|${normalizeTitleKey(item.title)}`, item);
      }
      for (const item of existingCurrently) {
        currentlyByKey.set(`${item.type}|${normalizeTitleKey(item.title)}`, item);
      }
      for (const item of existingDnf) {
        dnfByKey.set(`${item.type}|${normalizeTitleKey(item.title)}`, item);
      }
    }

    const seenInBatch = new Set<string>();
    let imported = 0;
    let updated = 0;
    let skipped = 0;
    const backfillTargets: {
      id: string;
      status: "library" | "currently" | "wishlist" | "dnf";
      title: string;
      type: MediaType;
      needsPoster: boolean;
      needsCreator: boolean;
    }[] = [];

    for (const row of args.rows) {
      const trimmedTitle = row.title.trim();
      if (!trimmedTitle) {
        skipped++;
        continue;
      }

      const key = `${row.type}|${normalizeTitleKey(trimmedTitle)}`;
      const batchKey = `${row.status}|${key}`;

      if (strategy !== "allow" && seenInBatch.has(batchKey)) {
        skipped++;
        continue;
      }
      seenInBatch.add(batchKey);

      const cleanTags = normalizeTags(row.tags);

      if (row.status === "library") {
        validateImportedRatings(row);
        if (row.relogs) {
          for (const r of row.relogs) validateImportedRatings(r);
        }
        const match = libraryByKey.get(key);

        if (match && strategy === "skip") {
          skipped++;
          continue;
        }

        if (match && strategy === "update") {
          const patch: Record<string, unknown> = {};

          const hasExistingRating =
            (match.headRating !== undefined && match.heartRating !== undefined) ||
            match.rating !== undefined;
          if (!hasExistingRating) {
            if (row.headRating !== undefined && row.heartRating !== undefined) {
              patch.headRating = row.headRating;
              patch.heartRating = row.heartRating;
              patch.ratingSystem = "head_heart";
            } else if (row.rating !== undefined && row.ratingSystem !== undefined) {
              patch.rating = row.rating;
              patch.ratingSystem = row.ratingSystem;
            }
          }
          if (row.creator && !match.creator) patch.creator = row.creator;
          if (row.notes && !match.notes) patch.notes = row.notes;
          if (row.posterUrl && !match.posterUrl) patch.posterUrl = row.posterUrl;
          if (row.wishlistedAt && !match.wishlistedAt) patch.wishlistedAt = row.wishlistedAt;
          if (row.startedAt && !match.startedAt) patch.startedAt = row.startedAt;
          if (row.isFavorite === true && !match.isFavorite) patch.isFavorite = true;
          if (cleanTags && (!match.tags || match.tags.length === 0)) patch.tags = cleanTags;
          if (row.relogs && row.relogs.length > 0 && (!match.relogs || match.relogs.length === 0)) {
            patch.relogs = row.relogs;
          }

          if (Object.keys(patch).length > 0) {
            await ctx.db.patch("mediaEntries", match._id, patch);
            updated++;
          } else {
            skipped++;
          }

          const finalPoster = match.posterUrl || row.posterUrl;
          const finalCreator = match.creator || row.creator;
          const needsPoster = !finalPoster;
          const needsCreator = canLookupCreator(row.type) && !finalCreator;
          if (needsPoster || needsCreator) {
            backfillTargets.push({
              id: match._id,
              status: "library",
              title: trimmedTitle,
              type: row.type,
              needsPoster,
              needsCreator,
            });
          }
          continue;
        }

        const id = await ctx.db.insert("mediaEntries", {
          userId,
          title: trimmedTitle,
          type: row.type,
          dateWatched: row.date,
          wishlistedAt: row.wishlistedAt,
          startedAt: row.startedAt,
          headRating: row.headRating,
          heartRating: row.heartRating,
          rating: row.rating,
          ratingSystem: row.ratingSystem,
          creator: row.creator,
          notes: row.notes,
          posterUrl: row.posterUrl,
          isFavorite: row.isFavorite === true ? true : undefined,
          tags: cleanTags,
          relogs: row.relogs && row.relogs.length > 0 ? row.relogs : undefined,
        });
        imported++;
        const needsPoster = !row.posterUrl;
        const needsCreator = canLookupCreator(row.type) && !row.creator;
        if (needsPoster || needsCreator) {
          backfillTargets.push({
            id,
            status: "library",
            title: trimmedTitle,
            type: row.type,
            needsPoster,
            needsCreator,
          });
        }
      } else if (row.status === "wishlist") {
        const match = wishlistByKey.get(key);
        if (match && strategy === "skip") {
          skipped++;
          continue;
        }
        if (match && strategy === "update") {
          const patch: Record<string, unknown> = {};
          if (row.creator && !match.creator) patch.creator = row.creator;
          if (row.notes && !match.notes) patch.notes = row.notes;
          if (row.posterUrl && !match.posterUrl) patch.posterUrl = row.posterUrl;
          if (row.startedAt && !match.startedAt) patch.startedAt = row.startedAt;
          if (cleanTags && (!match.tags || match.tags.length === 0)) patch.tags = cleanTags;
          if (Object.keys(patch).length > 0) {
            await ctx.db.patch("wishlistItems", match._id, patch);
            updated++;
          } else {
            skipped++;
          }

          const finalPoster = match.posterUrl || row.posterUrl;
          const finalCreator = match.creator || row.creator;
          const needsPoster = !finalPoster;
          const needsCreator = canLookupCreator(row.type) && !finalCreator;
          if (needsPoster || needsCreator) {
            backfillTargets.push({
              id: match._id,
              status: "wishlist",
              title: trimmedTitle,
              type: row.type,
              needsPoster,
              needsCreator,
            });
          }
          continue;
        }

        const id = await ctx.db.insert("wishlistItems", {
          userId,
          title: trimmedTitle,
          type: row.type,
          dateAdded: row.date,
          startedAt: row.startedAt,
          creator: row.creator,
          notes: row.notes,
          posterUrl: row.posterUrl,
          tags: cleanTags,
        });
        imported++;
        const needsPoster = !row.posterUrl;
        const needsCreator = canLookupCreator(row.type) && !row.creator;
        if (needsPoster || needsCreator) {
          backfillTargets.push({
            id,
            status: "wishlist",
            title: trimmedTitle,
            type: row.type,
            needsPoster,
            needsCreator,
          });
        }
      } else if (row.status === "currently") {
        const match = currentlyByKey.get(key);
        if (match && strategy === "skip") {
          skipped++;
          continue;
        }
        if (match && strategy === "update") {
          const patch: Record<string, unknown> = {};
          if (row.creator && !match.creator) patch.creator = row.creator;
          if (row.notes && !match.notes) patch.notes = row.notes;
          if (row.posterUrl && !match.posterUrl) patch.posterUrl = row.posterUrl;
          if (row.totalPages && !match.totalPages) patch.totalPages = row.totalPages;
          if (row.totalEpisodes && !match.totalEpisodes) patch.totalEpisodes = row.totalEpisodes;
          if (row.wishlistedAt && !match.wishlistedAt) patch.wishlistedAt = row.wishlistedAt;
          if (cleanTags && (!match.tags || match.tags.length === 0)) patch.tags = cleanTags;
          if (Object.keys(patch).length > 0) {
            await ctx.db.patch("currentlyItems", match._id, patch);
            updated++;
          } else {
            skipped++;
          }

          const finalPoster = match.posterUrl || row.posterUrl;
          const finalCreator = match.creator || row.creator;
          const needsPoster = !finalPoster;
          const needsCreator = canLookupCreator(row.type) && !finalCreator;
          if (needsPoster || needsCreator) {
            backfillTargets.push({
              id: match._id,
              status: "currently",
              title: trimmedTitle,
              type: row.type,
              needsPoster,
              needsCreator,
            });
          }
          continue;
        }

        const id = await ctx.db.insert("currentlyItems", {
          userId,
          title: trimmedTitle,
          type: row.type,
          dateStarted: row.date,
          wishlistedAt: row.wishlistedAt,
          progress: row.progress,
          totalPages: row.totalPages,
          totalEpisodes: row.totalEpisodes,
          currentSeason: row.currentSeason,
          currentEpisode: row.currentEpisode,
          creator: row.creator,
          notes: row.notes,
          posterUrl: row.posterUrl,
          tags: cleanTags,
        });
        imported++;
        const needsPoster = !row.posterUrl;
        const needsCreator = canLookupCreator(row.type) && !row.creator;
        if (needsPoster || needsCreator) {
          backfillTargets.push({
            id,
            status: "currently",
            title: trimmedTitle,
            type: row.type,
            needsPoster,
            needsCreator,
          });
        }
      } else {
        // dnf
        const match = dnfByKey.get(key);
        if (match && strategy === "skip") {
          skipped++;
          continue;
        }
        if (match && strategy === "update") {
          const patch: Record<string, unknown> = {};
          if (row.creator && !match.creator) patch.creator = row.creator;
          if (row.notes && !match.notes) patch.notes = row.notes;
          const trimmedReason = row.reason?.trim();
          if (trimmedReason && !match.reason) patch.reason = trimmedReason;
          if (row.posterUrl && !match.posterUrl) patch.posterUrl = row.posterUrl;
          if (cleanTags && (!match.tags || match.tags.length === 0)) patch.tags = cleanTags;
          if (Object.keys(patch).length > 0) {
            await ctx.db.patch("dnfItems", match._id, patch);
            updated++;
          } else {
            skipped++;
          }

          const finalPoster = match.posterUrl || row.posterUrl;
          const finalCreator = match.creator || row.creator;
          const needsPoster = !finalPoster;
          const needsCreator = canLookupCreator(row.type) && !finalCreator;
          if (needsPoster || needsCreator) {
            backfillTargets.push({
              id: match._id,
              status: "dnf",
              title: trimmedTitle,
              type: row.type,
              needsPoster,
              needsCreator,
            });
          }
          continue;
        }

        const id = await ctx.db.insert("dnfItems", {
          userId,
          title: trimmedTitle,
          type: row.type,
          dateDropped: row.date,
          startedAt: row.startedAt,
          wishlistedAt: row.wishlistedAt,
          progress: row.progress,
          totalPages: row.totalPages,
          totalEpisodes: row.totalEpisodes,
          currentSeason: row.currentSeason,
          currentEpisode: row.currentEpisode,
          creator: row.creator,
          notes: row.notes,
          reason: row.reason?.trim() || undefined,
          posterUrl: row.posterUrl,
          tags: cleanTags,
        });
        imported++;
        const needsPoster = !row.posterUrl;
        const needsCreator = canLookupCreator(row.type) && !row.creator;
        if (needsPoster || needsCreator) {
          backfillTargets.push({
            id,
            status: "dnf",
            title: trimmedTitle,
            type: row.type,
            needsPoster,
            needsCreator,
          });
        }
      }
    }

    return { imported, updated, skipped, backfillTargets };
  },
});

export const patchImportedMetadata = mutation({
  args: {
    target: v.union(
      v.object({ status: v.literal("library"), id: v.id("mediaEntries") }),
      v.object({ status: v.literal("currently"), id: v.id("currentlyItems") }),
      v.object({ status: v.literal("wishlist"), id: v.id("wishlistItems") }),
      v.object({ status: v.literal("dnf"), id: v.id("dnfItems") }),
    ),
    posterUrl: v.optional(v.string()),
    creator: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");

    const poster = args.posterUrl?.trim() || undefined;
    const creator = args.creator?.trim() || undefined;
    if (!poster && !creator) return false;

    if (args.target.status === "library") {
      const doc = await ctx.db.get("mediaEntries", args.target.id);
      if (!doc || doc.userId !== userId) return false;
      const patch: Partial<{ posterUrl: string; creator: string }> = {};
      if (poster && !doc.posterUrl) patch.posterUrl = poster;
      if (creator && !doc.creator) patch.creator = creator;
      if (Object.keys(patch).length === 0) return false;
      await ctx.db.patch("mediaEntries", args.target.id, patch);
      return true;
    }

    if (args.target.status === "currently") {
      const doc = await ctx.db.get("currentlyItems", args.target.id);
      if (!doc || doc.userId !== userId) return false;
      const patch: Partial<{ posterUrl: string; creator: string }> = {};
      if (poster && !doc.posterUrl) patch.posterUrl = poster;
      if (creator && !doc.creator) patch.creator = creator;
      if (Object.keys(patch).length === 0) return false;
      await ctx.db.patch("currentlyItems", args.target.id, patch);
      return true;
    }

    if (args.target.status === "wishlist") {
      const doc = await ctx.db.get("wishlistItems", args.target.id);
      if (!doc || doc.userId !== userId) return false;
      const patch: Partial<{ posterUrl: string; creator: string }> = {};
      if (poster && !doc.posterUrl) patch.posterUrl = poster;
      if (creator && !doc.creator) patch.creator = creator;
      if (Object.keys(patch).length === 0) return false;
      await ctx.db.patch("wishlistItems", args.target.id, patch);
      return true;
    }

    const doc = await ctx.db.get("dnfItems", args.target.id);
    if (!doc || doc.userId !== userId) return false;
    const patch: Partial<{ posterUrl: string; creator: string }> = {};
    if (poster && !doc.posterUrl) patch.posterUrl = poster;
    if (creator && !doc.creator) patch.creator = creator;
    if (Object.keys(patch).length === 0) return false;
    await ctx.db.patch("dnfItems", args.target.id, patch);
    return true;
  },
});
