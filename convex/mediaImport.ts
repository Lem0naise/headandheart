import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ratingSystemValidator } from "./users";
import { validateRatings } from "./ratingHelpers";
import { mediaTypeValidator, normalizeTags, relogValidator, catalogIdValidator, validateCatalogRef } from "./listHelpers";
import { MAX_IMPORT_ROWS_PER_BATCH, normalizeMediaTitle, validateMediaFields } from "./validation";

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
  catalogId: v.optional(catalogIdValidator),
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

function normalizeTitleKey(title: string): string {
  return title.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function canLookupCreator(type: MediaType): boolean {
  return type === "movie" || type === "tvshow" || type === "book";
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
    if (args.rows.length > MAX_IMPORT_ROWS_PER_BATCH) {
      throw new Error(`At most ${MAX_IMPORT_ROWS_PER_BATCH} rows can be imported at once`);
    }
    for (const row of args.rows) validateMediaFields(row);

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

    // Rows with a verified catalog id match only that catalog work, keeping
    // same-title remakes distinct. Unverified rows (most CSV imports) match
    // either catalog id or normalized title + type so re-imports still detect
    // existing catalog-linked entries.
    const libraryByCatalog = new Map<string, (typeof existingLibrary)[number]>();
    const libraryByTitle = new Map<string, (typeof existingLibrary)[number]>();
    const wishlistByCatalog = new Map<string, (typeof existingWishlist)[number]>();
    const wishlistByTitle = new Map<string, (typeof existingWishlist)[number]>();
    const currentlyByCatalog = new Map<string, (typeof existingCurrently)[number]>();
    const currentlyByTitle = new Map<string, (typeof existingCurrently)[number]>();
    const dnfByCatalog = new Map<string, (typeof existingDnf)[number]>();
    const dnfByTitle = new Map<string, (typeof existingDnf)[number]>();

    if (args.mode !== "replace") {
      for (const item of existingLibrary) {
        if (item.catalogId) libraryByCatalog.set(item.catalogId, item);
        libraryByTitle.set(`${item.type}|${normalizeTitleKey(item.title)}`, item);
      }
      for (const item of existingWishlist) {
        if (item.catalogId) wishlistByCatalog.set(item.catalogId, item);
        wishlistByTitle.set(`${item.type}|${normalizeTitleKey(item.title)}`, item);
      }
      for (const item of existingCurrently) {
        if (item.catalogId) currentlyByCatalog.set(item.catalogId, item);
        currentlyByTitle.set(`${item.type}|${normalizeTitleKey(item.title)}`, item);
      }
      for (const item of existingDnf) {
        if (item.catalogId) dnfByCatalog.set(item.catalogId, item);
        dnfByTitle.set(`${item.type}|${normalizeTitleKey(item.title)}`, item);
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
      needsCatalog: boolean;
    }[] = [];

    for (const row of args.rows) {
      const trimmedTitle = row.title.trim();
      if (!trimmedTitle) {
        skipped++;
        continue;
      }

      const key = `${row.type}|${normalizeTitleKey(trimmedTitle)}`;
      const resolvedCatalogId = row.catalogId
        ? await validateCatalogRef(ctx, row.catalogId, row.type)
        : undefined;
      const identityKey = resolvedCatalogId ? `catalog:${resolvedCatalogId}` : `title:${key}`;
      const batchKey = `${row.status}|${identityKey}`;

      if (strategy !== "allow" && seenInBatch.has(batchKey)) {
        skipped++;
        continue;
      }
      seenInBatch.add(batchKey);

      const cleanTags = normalizeTags(row.tags);

      if (row.status === "library") {
        validateRatings(row);
        if (row.relogs) {
          for (const r of row.relogs) validateRatings(r);
        }
        const match = resolvedCatalogId
          ? libraryByCatalog.get(resolvedCatalogId)
          : libraryByTitle.get(key);

        if (match && strategy === "skip") {
          skipped++;
          continue;
        }

        if (match && strategy === "update") {
          const patch: Record<string, unknown> = {};
          if (match.normalizedTitle === undefined) {
            patch.normalizedTitle = normalizeMediaTitle(match.title);
          }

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
          if (row.isFavorite === true && !match.isFavorite) {
            patch.isFavorite = true;
            patch.favoritedAt = row.date > 0 ? row.date : Date.now();
          } else if (row.isFavorite === true && match.isFavorite && match.favoritedAt === undefined) {
            patch.favoritedAt = match.dateWatched > 0 ? match.dateWatched : Date.now();
          }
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
          const needsCatalog = !(match.catalogId ?? resolvedCatalogId);
          if (needsPoster || needsCreator || needsCatalog) {
            backfillTargets.push({
              id: match._id,
              status: "library",
              title: trimmedTitle,
              type: row.type,
              needsPoster,
              needsCreator,
              needsCatalog,
            });
          }
          continue;
        }

        const id = await ctx.db.insert("mediaEntries", {
          userId,
          title: trimmedTitle,
          normalizedTitle: normalizeMediaTitle(trimmedTitle),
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
          favoritedAt: row.isFavorite === true
            ? (row.date > 0 ? row.date : Date.now())
            : undefined,
          tags: cleanTags,
          relogs: row.relogs && row.relogs.length > 0 ? row.relogs : undefined,
          catalogId: resolvedCatalogId,
        });
        imported++;
        const needsPoster = !row.posterUrl;
        const needsCreator = canLookupCreator(row.type) && !row.creator;
        const needsCatalog = !resolvedCatalogId;
        if (needsPoster || needsCreator || needsCatalog) {
          backfillTargets.push({
            id,
            status: "library",
            title: trimmedTitle,
            type: row.type,
            needsPoster,
            needsCreator,
            needsCatalog,
          });
        }
      } else if (row.status === "wishlist") {
        const match = resolvedCatalogId
          ? wishlistByCatalog.get(resolvedCatalogId)
          : wishlistByTitle.get(key);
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
          const needsCatalog = !(match.catalogId ?? resolvedCatalogId);
          if (needsPoster || needsCreator || needsCatalog) {
            backfillTargets.push({
              id: match._id,
              status: "wishlist",
              title: trimmedTitle,
              type: row.type,
              needsPoster,
              needsCreator,
              needsCatalog,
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
          catalogId: resolvedCatalogId,
        });
        imported++;
        const needsPoster = !row.posterUrl;
        const needsCreator = canLookupCreator(row.type) && !row.creator;
        const needsCatalog = !resolvedCatalogId;
        if (needsPoster || needsCreator || needsCatalog) {
          backfillTargets.push({
            id,
            status: "wishlist",
            title: trimmedTitle,
            type: row.type,
            needsPoster,
            needsCreator,
            needsCatalog,
          });
        }
      } else if (row.status === "currently") {
        const match = resolvedCatalogId
          ? currentlyByCatalog.get(resolvedCatalogId)
          : currentlyByTitle.get(key);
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
          const needsCatalog = !(match.catalogId ?? resolvedCatalogId);
          if (needsPoster || needsCreator || needsCatalog) {
            backfillTargets.push({
              id: match._id,
              status: "currently",
              title: trimmedTitle,
              type: row.type,
              needsPoster,
              needsCreator,
              needsCatalog,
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
          catalogId: resolvedCatalogId,
        });
        imported++;
        const needsPoster = !row.posterUrl;
        const needsCreator = canLookupCreator(row.type) && !row.creator;
        const needsCatalog = !resolvedCatalogId;
        if (needsPoster || needsCreator || needsCatalog) {
          backfillTargets.push({
            id,
            status: "currently",
            title: trimmedTitle,
            type: row.type,
            needsPoster,
            needsCreator,
            needsCatalog,
          });
        }
      } else {
        // dnf
        const match = resolvedCatalogId
          ? dnfByCatalog.get(resolvedCatalogId)
          : dnfByTitle.get(key);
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
          const needsCatalog = !(match.catalogId ?? resolvedCatalogId);
          if (needsPoster || needsCreator || needsCatalog) {
            backfillTargets.push({
              id: match._id,
              status: "dnf",
              title: trimmedTitle,
              type: row.type,
              needsPoster,
              needsCreator,
              needsCatalog,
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
          catalogId: resolvedCatalogId,
        });
        imported++;
        const needsPoster = !row.posterUrl;
        const needsCreator = canLookupCreator(row.type) && !row.creator;
        const needsCatalog = !resolvedCatalogId;
        if (needsPoster || needsCreator || needsCatalog) {
          backfillTargets.push({
            id,
            status: "dnf",
            title: trimmedTitle,
            type: row.type,
            needsPoster,
            needsCreator,
            needsCatalog,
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
    catalogId: v.optional(catalogIdValidator),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");

    const poster = args.posterUrl?.trim() || undefined;
    const creator = args.creator?.trim() || undefined;
    validateMediaFields({ posterUrl: poster, creator });
    if (!poster && !creator && !args.catalogId) return false;

    const patchFor = async (
      doc: { posterUrl?: string; creator?: string; catalogId?: unknown; type: MediaType }
    ) => {
      const catalogId = args.catalogId
        ? await validateCatalogRef(ctx, args.catalogId, doc.type)
        : undefined;
      const patch: Record<string, unknown> = {};
      if (poster && !doc.posterUrl) patch.posterUrl = poster;
      if (creator && !doc.creator) patch.creator = creator;
      if (catalogId && !doc.catalogId) patch.catalogId = catalogId;
      return patch;
    };

    if (args.target.status === "library") {
      const doc = await ctx.db.get("mediaEntries", args.target.id);
      if (!doc || doc.userId !== userId) return false;
      const patch = await patchFor(doc);
      if (Object.keys(patch).length === 0) return false;
      await ctx.db.patch("mediaEntries", args.target.id, patch);
      return true;
    }

    if (args.target.status === "currently") {
      const doc = await ctx.db.get("currentlyItems", args.target.id);
      if (!doc || doc.userId !== userId) return false;
      const patch = await patchFor(doc);
      if (Object.keys(patch).length === 0) return false;
      await ctx.db.patch("currentlyItems", args.target.id, patch);
      return true;
    }

    if (args.target.status === "wishlist") {
      const doc = await ctx.db.get("wishlistItems", args.target.id);
      if (!doc || doc.userId !== userId) return false;
      const patch = await patchFor(doc);
      if (Object.keys(patch).length === 0) return false;
      await ctx.db.patch("wishlistItems", args.target.id, patch);
      return true;
    }

    const doc = await ctx.db.get("dnfItems", args.target.id);
    if (!doc || doc.userId !== userId) return false;
    const patch = await patchFor(doc);
    if (Object.keys(patch).length === 0) return false;
    await ctx.db.patch("dnfItems", args.target.id, patch);
    return true;
  },
});
