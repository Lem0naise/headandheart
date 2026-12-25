import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ratingSystemValidator } from "./users";
import { validateRatings } from "./ratingHelpers";
import {
  mediaTypeValidator,
  normalizeTags,
  relogValidator,
  catalogIdValidator,
  validateCatalogRef,
  itemStatusValidator,
} from "./listHelpers";
import {
  MAX_IMPORT_ROWS_PER_BATCH,
  normalizeMediaTitle,
  normalizeReleaseYear,
  parseReleaseYear,
  validateMediaFields,
} from "./validation";

const commonFields = {
  title: v.string(),
  type: mediaTypeValidator,
  date: v.number(),
  wishlistedAt: v.optional(v.number()),
  startedAt: v.optional(v.number()),
  creator: v.optional(v.string()),
  notes: v.optional(v.string()),
  notesSpoiler: v.optional(v.boolean()),
  releaseYear: v.optional(v.number()),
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

type BackfillStatus = "library" | "currently" | "wishlist" | "dnf";

type BackfillTargetRef = {
  status: BackfillStatus;
  id: string;
};

type LocalMetadata = {
  catalogId?: Id<"catalog">;
  posterUrl?: string;
  creator?: string;
  releaseYear?: number;
};

type OwnMetadataSets = {
  catalogIds: Set<Id<"catalog">>;
  posters: Set<string>;
  creators: Set<string>;
  releaseYears: Set<number>;
};

const BACKFILL_BATCH_SIZE = 25;
const MAX_BACKFILL_TARGETS = 5000;
const LOCAL_LINK_SAMPLE_LIMIT = 64;

// Local matching in the import mutation reuses the user's own journal only;
// cross-journal local matching happens in the background worker.

function normalizeTitleKey(title: string): string {
  return title.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function canLookupCreator(type: MediaType): boolean {
  return type === "movie" || type === "tvshow" || type === "book";
}

function metadataKey(type: MediaType, title: string): string {
  return `${type}|${normalizeMediaTitle(title)}`;
}

function addOwnMetadata(
  map: Map<string, OwnMetadataSets>,
  item: {
    title: string;
    type: MediaType;
    catalogId?: Id<"catalog">;
    posterUrl?: string;
    creator?: string;
    releaseYear?: number;
  }
) {
  const key = metadataKey(item.type, item.title);
  const sets = map.get(key) ?? {
    catalogIds: new Set<Id<"catalog">>(),
    posters: new Set<string>(),
    creators: new Set<string>(),
    releaseYears: new Set<number>(),
  };
  if (item.catalogId) sets.catalogIds.add(item.catalogId);
  if (item.posterUrl) sets.posters.add(item.posterUrl);
  if (item.creator) sets.creators.add(item.creator);
  if (item.releaseYear !== undefined) sets.releaseYears.add(item.releaseYear);
  if (
    sets.catalogIds.size > 0 ||
    sets.posters.size > 0 ||
    sets.creators.size > 0 ||
    sets.releaseYears.size > 0
  ) {
    map.set(key, sets);
  }
}

function onlyValue<T>(values: Set<T>): T | undefined {
  return values.size === 1 ? values.values().next().value : undefined;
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

    const catalogRefCache = new Map<string, Promise<Id<"catalog"> | undefined>>();
    const validateCatalogRefCached = (catalogId: Id<"catalog"> | undefined, type: MediaType) => {
      if (!catalogId) return Promise.resolve(undefined);
      const key = `${type}:${catalogId}`;
      let pending = catalogRefCache.get(key);
      if (!pending) {
        pending = validateCatalogRef(ctx, catalogId, type);
        catalogRefCache.set(key, pending);
      }
      return pending;
    };
    const catalogDocCache = new Map<string, Promise<Doc<"catalog"> | null>>();
    const getCatalogDocCached = (catalogId: Id<"catalog">) => {
      let pending = catalogDocCache.get(catalogId);
      if (!pending) {
        pending = ctx.db.get("catalog", catalogId);
        catalogDocCache.set(catalogId, pending);
      }
      return pending;
    };

    const [existingLibrary, existingWishlist, existingCurrently, existingDnf] = await Promise.all([
      ctx.db.query("mediaEntries").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
      ctx.db.query("wishlistItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
      ctx.db.query("currentlyItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
      ctx.db.query("dnfItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
    ]);

    const ownMetadata = new Map<string, OwnMetadataSets>();
    for (const item of existingLibrary) addOwnMetadata(ownMetadata, item);
    for (const item of existingWishlist) addOwnMetadata(ownMetadata, item);
    for (const item of existingCurrently) addOwnMetadata(ownMetadata, item);
    for (const item of existingDnf) addOwnMetadata(ownMetadata, item);

    if (args.mode === "replace") {
      const [existingListItems, publications] = await Promise.all([
        ctx.db.query("listItems").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
        ctx.db.query("reviewPublications").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
      ]);
      await Promise.all([
        ...existingListItems.map((item) => ctx.db.delete("listItems", item._id)),
        ...publications.map((review) => ctx.db.delete("reviewPublications", review._id)),
        ...existingLibrary.map((item) => ctx.db.delete("mediaEntries", item._id)),
        ...existingWishlist.map((item) => ctx.db.delete("wishlistItems", item._id)),
        ...existingCurrently.map((item) => ctx.db.delete("currentlyItems", item._id)),
        ...existingDnf.map((item) => ctx.db.delete("dnfItems", item._id)),
      ]);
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

    // Reuse links from the user's own journal synchronously without any extra
    // global queries. Cross-journal existing-entry matching runs in the
    // background worker so large imports stay fast and bounded.
    const localTitleRequests = new Map<string, { type: MediaType; title: string }>();
    for (const row of args.rows) {
      const title = row.title.trim();
      if (!title || row.catalogId) continue;
      const key = metadataKey(row.type, title);
      if (!localTitleRequests.has(key)) {
        localTitleRequests.set(key, { type: row.type, title });
      }
    }
    const localMetadata = new Map<string, LocalMetadata>();
    await Promise.all(
      [...localTitleRequests].map(async ([key, req]) => {
        const own = ownMetadata.get(key);
        if (!own) return;
        const ownCatalogId = onlyValue(own.catalogIds);
        let catalogId = ownCatalogId;
        let posterUrl = onlyValue(own.posters);
        let creator = onlyValue(own.creators);
        let releaseYear = onlyValue(own.releaseYears);
        if (catalogId) {
          const catalog = await getCatalogDocCached(catalogId);
          if (!catalog || catalog.type !== req.type) {
            catalogId = undefined;
          } else {
            posterUrl = catalog.posterUrl ?? posterUrl;
            creator = catalog.creator ?? creator;
            releaseYear = parseReleaseYear(catalog.year) ?? releaseYear;
          }
        }
        if (catalogId || posterUrl || creator || releaseYear !== undefined) {
          localMetadata.set(key, { catalogId, posterUrl, creator, releaseYear });
        }
      })
    );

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
      needsReleaseYear: boolean;
    }[] = [];

    for (const row of args.rows) {
      const trimmedTitle = row.title.trim();
      if (!trimmedTitle) {
        skipped++;
        continue;
      }

      const key = `${row.type}|${normalizeTitleKey(trimmedTitle)}`;
      const local = row.catalogId
        ? {}
        : localMetadata.get(metadataKey(row.type, trimmedTitle)) ?? {};
      const resolvedCatalogId = row.catalogId
        ? await validateCatalogRefCached(row.catalogId, row.type)
        : local.catalogId;
      const effectiveCreator = row.creator ?? local.creator;
      const effectivePoster = row.posterUrl ?? local.posterUrl;
      let effectiveReleaseYear = row.releaseYear ?? local.releaseYear;
      if (effectiveReleaseYear === undefined && resolvedCatalogId) {
        const linkedCatalog = await getCatalogDocCached(resolvedCatalogId);
        effectiveReleaseYear = parseReleaseYear(linkedCatalog?.year);
      }
      const effectiveNotesSpoiler = row.notesSpoiler === true ? true : undefined;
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
        const match = row.catalogId
          ? libraryByCatalog.get(resolvedCatalogId!)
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
          if (effectiveCreator && !match.creator) patch.creator = effectiveCreator;
          if (row.notes && !match.notes) {
            patch.notes = row.notes;
            if (effectiveNotesSpoiler) patch.notesSpoiler = true;
          }
          if (effectiveNotesSpoiler && !match.notesSpoiler) patch.notesSpoiler = true;
          if (effectiveReleaseYear !== undefined && match.releaseYear === undefined) {
            patch.releaseYear = effectiveReleaseYear;
          }
          if (effectivePoster && !match.posterUrl) patch.posterUrl = effectivePoster;
          if (resolvedCatalogId && !match.catalogId) patch.catalogId = resolvedCatalogId;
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

          const finalPoster = match.posterUrl || effectivePoster;
          const finalCreator = match.creator || effectiveCreator;
          const finalReleaseYear = match.releaseYear ?? effectiveReleaseYear;
          const needsPoster = !finalPoster;
          const needsCreator = canLookupCreator(row.type) && !finalCreator;
          const needsCatalog = !(match.catalogId ?? resolvedCatalogId);
          const needsReleaseYear =
            finalReleaseYear === undefined && !(match.catalogId ?? resolvedCatalogId);
          if (needsPoster || needsCreator || needsCatalog || needsReleaseYear) {
            backfillTargets.push({
              id: match._id,
              status: "library",
              title: trimmedTitle,
              type: row.type,
              needsPoster,
              needsCreator,
              needsCatalog,
              needsReleaseYear,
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
          creator: effectiveCreator,
          notes: row.notes,
          notesSpoiler: effectiveNotesSpoiler,
          releaseYear: effectiveReleaseYear,
          posterUrl: effectivePoster,
          isFavorite: row.isFavorite === true ? true : undefined,
          favoritedAt: row.isFavorite === true
            ? (row.date > 0 ? row.date : Date.now())
            : undefined,
          tags: cleanTags,
          relogs: row.relogs && row.relogs.length > 0 ? row.relogs : undefined,
          catalogId: resolvedCatalogId,
        });
        imported++;
        const needsPoster = !effectivePoster;
        const needsCreator = canLookupCreator(row.type) && !effectiveCreator;
        const needsCatalog = !resolvedCatalogId;
        const needsReleaseYear = effectiveReleaseYear === undefined && !resolvedCatalogId;
        if (needsPoster || needsCreator || needsCatalog || needsReleaseYear) {
          backfillTargets.push({
            id,
            status: "library",
            title: trimmedTitle,
            type: row.type,
            needsPoster,
            needsCreator,
            needsCatalog,
            needsReleaseYear,
          });
        }
      } else if (row.status === "wishlist") {
        const match = row.catalogId
          ? wishlistByCatalog.get(resolvedCatalogId!)
          : wishlistByTitle.get(key);
        if (match && strategy === "skip") {
          skipped++;
          continue;
        }
        if (match && strategy === "update") {
          const patch: Record<string, unknown> = {};
          if (effectiveCreator && !match.creator) patch.creator = effectiveCreator;
          if (row.notes && !match.notes) {
            patch.notes = row.notes;
            if (effectiveNotesSpoiler) patch.notesSpoiler = true;
          }
          if (effectiveNotesSpoiler && !match.notesSpoiler) patch.notesSpoiler = true;
          if (effectiveReleaseYear !== undefined && match.releaseYear === undefined) {
            patch.releaseYear = effectiveReleaseYear;
          }
          if (effectivePoster && !match.posterUrl) patch.posterUrl = effectivePoster;
          if (resolvedCatalogId && !match.catalogId) patch.catalogId = resolvedCatalogId;
          if (row.startedAt && !match.startedAt) patch.startedAt = row.startedAt;
          if (cleanTags && (!match.tags || match.tags.length === 0)) patch.tags = cleanTags;
          if (Object.keys(patch).length > 0) {
            await ctx.db.patch("wishlistItems", match._id, patch);
            updated++;
          } else {
            skipped++;
          }

          const finalPoster = match.posterUrl || effectivePoster;
          const finalCreator = match.creator || effectiveCreator;
          const finalReleaseYear = match.releaseYear ?? effectiveReleaseYear;
          const needsPoster = !finalPoster;
          const needsCreator = canLookupCreator(row.type) && !finalCreator;
          const needsCatalog = !(match.catalogId ?? resolvedCatalogId);
          const needsReleaseYear =
            finalReleaseYear === undefined && !(match.catalogId ?? resolvedCatalogId);
          if (needsPoster || needsCreator || needsCatalog || needsReleaseYear) {
            backfillTargets.push({
              id: match._id,
              status: "wishlist",
              title: trimmedTitle,
              type: row.type,
              needsPoster,
              needsCreator,
              needsCatalog,
              needsReleaseYear,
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
          creator: effectiveCreator,
          notes: row.notes,
          notesSpoiler: effectiveNotesSpoiler,
          releaseYear: effectiveReleaseYear,
          posterUrl: effectivePoster,
          tags: cleanTags,
          catalogId: resolvedCatalogId,
        });
        imported++;
        const needsPoster = !effectivePoster;
        const needsCreator = canLookupCreator(row.type) && !effectiveCreator;
        const needsCatalog = !resolvedCatalogId;
        const needsReleaseYear = effectiveReleaseYear === undefined && !resolvedCatalogId;
        if (needsPoster || needsCreator || needsCatalog || needsReleaseYear) {
          backfillTargets.push({
            id,
            status: "wishlist",
            title: trimmedTitle,
            type: row.type,
            needsPoster,
            needsCreator,
            needsCatalog,
            needsReleaseYear,
          });
        }
      } else if (row.status === "currently") {
        const match = row.catalogId
          ? currentlyByCatalog.get(resolvedCatalogId!)
          : currentlyByTitle.get(key);
        if (match && strategy === "skip") {
          skipped++;
          continue;
        }
        if (match && strategy === "update") {
          const patch: Record<string, unknown> = {};
          if (effectiveCreator && !match.creator) patch.creator = effectiveCreator;
          if (row.notes && !match.notes) {
            patch.notes = row.notes;
            if (effectiveNotesSpoiler) patch.notesSpoiler = true;
          }
          if (effectiveNotesSpoiler && !match.notesSpoiler) patch.notesSpoiler = true;
          if (effectiveReleaseYear !== undefined && match.releaseYear === undefined) {
            patch.releaseYear = effectiveReleaseYear;
          }
          if (effectivePoster && !match.posterUrl) patch.posterUrl = effectivePoster;
          if (resolvedCatalogId && !match.catalogId) patch.catalogId = resolvedCatalogId;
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

          const finalPoster = match.posterUrl || effectivePoster;
          const finalCreator = match.creator || effectiveCreator;
          const finalReleaseYear = match.releaseYear ?? effectiveReleaseYear;
          const needsPoster = !finalPoster;
          const needsCreator = canLookupCreator(row.type) && !finalCreator;
          const needsCatalog = !(match.catalogId ?? resolvedCatalogId);
          const needsReleaseYear =
            finalReleaseYear === undefined && !(match.catalogId ?? resolvedCatalogId);
          if (needsPoster || needsCreator || needsCatalog || needsReleaseYear) {
            backfillTargets.push({
              id: match._id,
              status: "currently",
              title: trimmedTitle,
              type: row.type,
              needsPoster,
              needsCreator,
              needsCatalog,
              needsReleaseYear,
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
          creator: effectiveCreator,
          notes: row.notes,
          notesSpoiler: effectiveNotesSpoiler,
          releaseYear: effectiveReleaseYear,
          posterUrl: effectivePoster,
          tags: cleanTags,
          catalogId: resolvedCatalogId,
        });
        imported++;
        const needsPoster = !effectivePoster;
        const needsCreator = canLookupCreator(row.type) && !effectiveCreator;
        const needsCatalog = !resolvedCatalogId;
        const needsReleaseYear = effectiveReleaseYear === undefined && !resolvedCatalogId;
        if (needsPoster || needsCreator || needsCatalog || needsReleaseYear) {
          backfillTargets.push({
            id,
            status: "currently",
            title: trimmedTitle,
            type: row.type,
            needsPoster,
            needsCreator,
            needsCatalog,
            needsReleaseYear,
          });
        }
      } else {
        // dnf
        const match = row.catalogId
          ? dnfByCatalog.get(resolvedCatalogId!)
          : dnfByTitle.get(key);
        if (match && strategy === "skip") {
          skipped++;
          continue;
        }
        if (match && strategy === "update") {
          const patch: Record<string, unknown> = {};
          if (effectiveCreator && !match.creator) patch.creator = effectiveCreator;
          if (row.notes && !match.notes) {
            patch.notes = row.notes;
            if (effectiveNotesSpoiler) patch.notesSpoiler = true;
          }
          if (effectiveNotesSpoiler && !match.notesSpoiler) patch.notesSpoiler = true;
          if (effectiveReleaseYear !== undefined && match.releaseYear === undefined) {
            patch.releaseYear = effectiveReleaseYear;
          }
          const trimmedReason = row.reason?.trim();
          if (trimmedReason && !match.reason) patch.reason = trimmedReason;
          if (effectivePoster && !match.posterUrl) patch.posterUrl = effectivePoster;
          if (resolvedCatalogId && !match.catalogId) patch.catalogId = resolvedCatalogId;
          if (cleanTags && (!match.tags || match.tags.length === 0)) patch.tags = cleanTags;
          if (Object.keys(patch).length > 0) {
            await ctx.db.patch("dnfItems", match._id, patch);
            updated++;
          } else {
            skipped++;
          }

          const finalPoster = match.posterUrl || effectivePoster;
          const finalCreator = match.creator || effectiveCreator;
          const finalReleaseYear = match.releaseYear ?? effectiveReleaseYear;
          const needsPoster = !finalPoster;
          const needsCreator = canLookupCreator(row.type) && !finalCreator;
          const needsCatalog = !(match.catalogId ?? resolvedCatalogId);
          const needsReleaseYear =
            finalReleaseYear === undefined && !(match.catalogId ?? resolvedCatalogId);
          if (needsPoster || needsCreator || needsCatalog || needsReleaseYear) {
            backfillTargets.push({
              id: match._id,
              status: "dnf",
              title: trimmedTitle,
              type: row.type,
              needsPoster,
              needsCreator,
              needsCatalog,
              needsReleaseYear,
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
          creator: effectiveCreator,
          notes: row.notes,
          notesSpoiler: effectiveNotesSpoiler,
          releaseYear: effectiveReleaseYear,
          reason: row.reason?.trim() || undefined,
          posterUrl: effectivePoster,
          tags: cleanTags,
          catalogId: resolvedCatalogId,
        });
        imported++;
        const needsPoster = !effectivePoster;
        const needsCreator = canLookupCreator(row.type) && !effectiveCreator;
        const needsCatalog = !resolvedCatalogId;
        const needsReleaseYear = effectiveReleaseYear === undefined && !resolvedCatalogId;
        if (needsPoster || needsCreator || needsCatalog || needsReleaseYear) {
          backfillTargets.push({
            id,
            status: "dnf",
            title: trimmedTitle,
            type: row.type,
            needsPoster,
            needsCreator,
            needsCatalog,
            needsReleaseYear,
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
    releaseYear: v.optional(v.number()),
    catalogId: v.optional(catalogIdValidator),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");

    const poster = args.posterUrl?.trim() || undefined;
    const creator = args.creator?.trim() || undefined;
    const releaseYear = normalizeReleaseYear(args.releaseYear);
    validateMediaFields({ posterUrl: poster, creator, releaseYear });
    if (!poster && !creator && releaseYear === undefined && !args.catalogId) return false;

    const patchFor = async (
      doc: {
        posterUrl?: string;
        creator?: string;
        releaseYear?: number;
        catalogId?: unknown;
        type: MediaType;
      }
    ) => {
      const catalogId = args.catalogId
        ? await validateCatalogRef(ctx, args.catalogId, doc.type)
        : undefined;
      const patch: Record<string, unknown> = {};
      if (poster && !doc.posterUrl) patch.posterUrl = poster;
      if (creator && !doc.creator) patch.creator = creator;
      if (releaseYear !== undefined && doc.releaseYear === undefined) {
        patch.releaseYear = releaseYear;
      }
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

type BackfillDocInfo = {
  title: string;
  type: MediaType;
  posterUrl?: string;
  creator?: string;
  releaseYear?: number;
  catalogId?: Id<"catalog">;
};

async function loadBackfillDoc(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
  target: BackfillTargetRef
): Promise<BackfillDocInfo | null> {
  if (target.status === "library") {
    const id = ctx.db.normalizeId("mediaEntries", target.id);
    const doc = id ? await ctx.db.get("mediaEntries", id) : null;
    if (!doc || doc.userId !== userId) return null;
    return {
      title: doc.title,
      type: doc.type,
      posterUrl: doc.posterUrl,
      creator: doc.creator,
      releaseYear: doc.releaseYear,
      catalogId: doc.catalogId,
    };
  }
  if (target.status === "currently") {
    const id = ctx.db.normalizeId("currentlyItems", target.id);
    const doc = id ? await ctx.db.get("currentlyItems", id) : null;
    if (!doc || doc.userId !== userId) return null;
    return {
      title: doc.title,
      type: doc.type,
      posterUrl: doc.posterUrl,
      creator: doc.creator,
      releaseYear: doc.releaseYear,
      catalogId: doc.catalogId,
    };
  }
  if (target.status === "wishlist") {
    const id = ctx.db.normalizeId("wishlistItems", target.id);
    const doc = id ? await ctx.db.get("wishlistItems", id) : null;
    if (!doc || doc.userId !== userId) return null;
    return {
      title: doc.title,
      type: doc.type,
      posterUrl: doc.posterUrl,
      creator: doc.creator,
      releaseYear: doc.releaseYear,
      catalogId: doc.catalogId,
    };
  }
  const id = ctx.db.normalizeId("dnfItems", target.id);
  const doc = id ? await ctx.db.get("dnfItems", id) : null;
  if (!doc || doc.userId !== userId) return null;
  return {
    title: doc.title,
    type: doc.type,
    posterUrl: doc.posterUrl,
    creator: doc.creator,
    releaseYear: doc.releaseYear,
    catalogId: doc.catalogId,
  };
}

async function buildBackfillPatch(
  ctx: MutationCtx,
  doc: {
    type: MediaType;
    posterUrl?: string;
    creator?: string;
    releaseYear?: number;
    catalogId?: Id<"catalog">;
  },
  fields: {
    posterUrl?: string;
    creator?: string;
    releaseYear?: number;
    catalogId?: Id<"catalog">;
  }
): Promise<Record<string, unknown>> {
  const patch: Record<string, unknown> = {};
  const poster = fields.posterUrl?.trim();
  const creator = fields.creator?.trim();
  if (poster && !doc.posterUrl) {
    try {
      validateMediaFields({ posterUrl: poster });
      patch.posterUrl = poster;
    } catch {
      /* ignore invalid provider poster URL */
    }
  }
  if (creator && !doc.creator) {
    try {
      validateMediaFields({ creator });
      patch.creator = creator;
    } catch {
      /* ignore invalid provider creator */
    }
  }
  if (fields.releaseYear !== undefined && doc.releaseYear === undefined) {
    try {
      const releaseYear = normalizeReleaseYear(fields.releaseYear);
      if (releaseYear !== undefined) patch.releaseYear = releaseYear;
    } catch {
      /* ignore invalid provider release year */
    }
  }
  if (fields.catalogId && !doc.catalogId) {
    try {
      const catalogId = await validateCatalogRef(ctx, fields.catalogId, doc.type);
      if (catalogId) patch.catalogId = catalogId;
    } catch {
      /* ignore invalid/stale catalog reference */
    }
  }
  return patch;
}

async function patchBackfillDoc(
  ctx: MutationCtx,
  userId: Id<"users">,
  target: BackfillTargetRef,
  fields: {
    posterUrl?: string;
    creator?: string;
    releaseYear?: number;
    catalogId?: Id<"catalog">;
  }
): Promise<boolean> {
  if (target.status === "library") {
    const id = ctx.db.normalizeId("mediaEntries", target.id);
    const doc = id ? await ctx.db.get("mediaEntries", id) : null;
    if (!doc || doc.userId !== userId) return false;
    const patch = await buildBackfillPatch(ctx, doc, fields);
    if (Object.keys(patch).length === 0) return false;
    await ctx.db.patch("mediaEntries", id!, patch);
    return true;
  }
  if (target.status === "currently") {
    const id = ctx.db.normalizeId("currentlyItems", target.id);
    const doc = id ? await ctx.db.get("currentlyItems", id) : null;
    if (!doc || doc.userId !== userId) return false;
    const patch = await buildBackfillPatch(ctx, doc, fields);
    if (Object.keys(patch).length === 0) return false;
    await ctx.db.patch("currentlyItems", id!, patch);
    return true;
  }
  if (target.status === "wishlist") {
    const id = ctx.db.normalizeId("wishlistItems", target.id);
    const doc = id ? await ctx.db.get("wishlistItems", id) : null;
    if (!doc || doc.userId !== userId) return false;
    const patch = await buildBackfillPatch(ctx, doc, fields);
    if (Object.keys(patch).length === 0) return false;
    await ctx.db.patch("wishlistItems", id!, patch);
    return true;
  }
  const id = ctx.db.normalizeId("dnfItems", target.id);
  const doc = id ? await ctx.db.get("dnfItems", id) : null;
  if (!doc || doc.userId !== userId) return false;
  const patch = await buildBackfillPatch(ctx, doc, fields);
  if (Object.keys(patch).length === 0) return false;
  await ctx.db.patch("dnfItems", id!, patch);
  return true;
}

const backfillTargetValidator = v.object({
  status: itemStatusValidator,
  id: v.string(),
});

const backfillResultValidator = v.object({
  status: itemStatusValidator,
  id: v.string(),
  posterUrl: v.optional(v.string()),
  creator: v.optional(v.string()),
  releaseYear: v.optional(v.number()),
  catalogId: v.optional(catalogIdValidator),
});

/** Start (or append to) a server-side metadata/backfill job for the signed-in user. */
export const startBackfillJob = mutation({
  args: {
    targets: v.array(backfillTargetValidator),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");

    const seen = new Set<string>();
    const targets: BackfillTargetRef[] = [];
    for (const target of args.targets) {
      const id = target.id.trim();
      if (!id || id.length > 100) continue;
      const key = `${target.status}:${id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      targets.push({ status: target.status, id });
      if (targets.length >= MAX_BACKFILL_TARGETS) break;
    }
    if (targets.length === 0) return null;

    const [pendingJob, runningJob] = await Promise.all([
      ctx.db
        .query("importJobs")
        .withIndex("by_user_and_status", (q) =>
          q.eq("userId", userId).eq("status", "pending")
        )
        .first(),
      ctx.db
        .query("importJobs")
        .withIndex("by_user_and_status", (q) =>
          q.eq("userId", userId).eq("status", "running")
        )
        .first(),
    ]);
    const activeJob = runningJob ?? pendingJob;
    const now = Date.now();

    if (activeJob) {
      const existingKeys = new Set(
        activeJob.pending.map((target) => `${target.status}:${target.id}`)
      );
      const additions = targets.filter((target) => !existingKeys.has(`${target.status}:${target.id}`));
      if (additions.length === 0) return activeJob._id;
      await ctx.db.patch("importJobs", activeJob._id, {
        total: activeJob.total + additions.length,
        pending: [...activeJob.pending, ...additions],
        updatedAt: now,
      });
      return activeJob._id;
    }

    const jobId = await ctx.db.insert("importJobs", {
      userId,
      status: "pending",
      total: targets.length,
      processed: 0,
      enriched: 0,
      pending: targets,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.scheduler.runAfter(0, internal.lookup.processImportBackfill, { jobId });
    return jobId;
  },
});

/** Progress for a background linking job (or the user's active job). */
export const getBackfillJob = query({
  args: { jobId: v.optional(v.id("importJobs")) },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    let job = null;
    if (args.jobId) {
      const requested = await ctx.db.get("importJobs", args.jobId);
      if (!requested || requested.userId !== userId) return null;
      job = requested;
    } else {
      const [pendingJob, runningJob] = await Promise.all([
        ctx.db
          .query("importJobs")
          .withIndex("by_user_and_status", (q) =>
            q.eq("userId", userId).eq("status", "pending")
          )
          .first(),
        ctx.db
          .query("importJobs")
          .withIndex("by_user_and_status", (q) =>
            q.eq("userId", userId).eq("status", "running")
          )
          .first(),
      ]);
      job = runningJob ?? pendingJob;
    }
    if (!job) return null;
    return {
      _id: job._id,
      status: job.status,
      total: job.total,
      processed: job.processed,
      enriched: job.enriched,
      remaining: job.pending.length,
      currentTitle: job.currentTitle ?? null,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    };
  },
});

export const cancelBackfillJob = mutation({
  args: { jobId: v.id("importJobs") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const job = await ctx.db.get("importJobs", args.jobId);
    if (!job || job.userId !== userId) throw new Error("Not authorized");
    if (job.status !== "pending" && job.status !== "running") return;
    await ctx.db.patch("importJobs", job._id, {
      status: "cancelled",
      pending: [],
      currentTitle: undefined,
      updatedAt: Date.now(),
    });
  },
});

/** Internal batch read used by the background action. */
export const getBackfillBatch = internalQuery({
  args: { jobId: v.id("importJobs") },
  handler: async (ctx, args) => {
    const job = await ctx.db.get("importJobs", args.jobId);
    if (!job || (job.status !== "pending" && job.status !== "running")) return null;
    const targets = job.pending.slice(0, BACKFILL_BATCH_SIZE);
    const items = await Promise.all(
      targets.map(async (target) => {
        const doc = await loadBackfillDoc(ctx, job.userId, target);
        if (!doc) {
          return {
            target,
            exists: false,
            title: "",
            type: "movie" as MediaType,
            needsPoster: false,
            needsCreator: false,
            needsCatalog: false,
            needsReleaseYear: false,
          };
        }
        return {
          target,
          exists: true,
          title: doc.title,
          type: doc.type,
          posterUrl: doc.posterUrl,
          creator: doc.creator,
          releaseYear: doc.releaseYear,
          catalogId: doc.catalogId,
          needsPoster: !doc.posterUrl,
          needsCreator: canLookupCreator(doc.type) && !doc.creator,
          needsCatalog: !doc.catalogId,
          needsReleaseYear: doc.releaseYear === undefined,
        };
      })
    );
    return {
      jobId: job._id,
      userId: job.userId,
      status: job.status,
      pendingCount: job.pending.length,
      items,
    };
  },
});

/** Apply one processed batch and schedule the next batch when needed. */
export const completeBackfillBatch = internalMutation({
  args: {
    jobId: v.id("importJobs"),
    processedTargets: v.array(backfillTargetValidator),
    results: v.array(backfillResultValidator),
    currentTitle: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const job = await ctx.db.get("importJobs", args.jobId);
    if (!job || job.status === "cancelled" || job.status === "done") return;
    const changes = await Promise.all(
      args.results.map((result) =>
        patchBackfillDoc(
          ctx,
          job.userId,
          { status: result.status, id: result.id },
          {
            posterUrl: result.posterUrl,
            creator: result.creator,
            releaseYear: result.releaseYear,
            catalogId: result.catalogId,
          }
        )
      )
    );
    const enriched = changes.filter(Boolean).length;
    const processedCount = Math.min(args.processedTargets.length, job.pending.length);
    const remaining = job.pending.slice(processedCount);
    await ctx.db.patch("importJobs", job._id, {
      status: remaining.length > 0 ? "running" : "done",
      processed: job.processed + processedCount,
      enriched: job.enriched + enriched,
      pending: remaining,
      currentTitle: remaining.length > 0 ? args.currentTitle : undefined,
      updatedAt: Date.now(),
    });
    if (remaining.length > 0) {
      await ctx.scheduler.runAfter(50, internal.lookup.processImportBackfill, {
        jobId: job._id,
      });
    }
  },
});

/** Fast local catalog reuse for a title/type pair, used before external lookups. */
export const findLocalCatalogMatch = internalQuery({
  args: { type: mediaTypeValidator, title: v.string() },
  handler: async (ctx, args) => {
    const normalizedTitle = normalizeMediaTitle(args.title);
    if (!normalizedTitle) return null;
    const rows = await ctx.db
      .query("mediaEntries")
      .withIndex("by_type_normalized_title_user", (q) =>
        q.eq("type", args.type).eq("normalizedTitle", normalizedTitle)
      )
      .take(LOCAL_LINK_SAMPLE_LIMIT);
    const catalogIds = new Set<Id<"catalog">>();
    for (const row of rows) {
      if (row.catalogId) catalogIds.add(row.catalogId);
    }
    const catalogId = onlyValue(catalogIds);
    if (!catalogId) return null;
    const catalog = await ctx.db.get("catalog", catalogId);
    if (!catalog || catalog.type !== args.type) return null;
    return {
      catalogId,
      posterUrl: catalog.posterUrl,
      creator: catalog.creator,
      releaseYear: parseReleaseYear(catalog.year),
    };
  },
});
