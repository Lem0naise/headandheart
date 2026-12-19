import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { mediaTypeValidator } from "./schema";
import { normalizeUsername } from "./users";
import type { Doc, Id } from "./_generated/dataModel";
import { normalizeStoredRating } from "./ratingHelpers";

const entryArgs = { entryId: v.id("mediaEntries") };

function publication(ctx: QueryCtx, entryId: Id<"mediaEntries">) {
  return ctx.db.query("reviewPublications").withIndex("by_entry", q => q.eq("entryId", entryId)).unique();
}

async function ownedEntry(ctx: QueryCtx, entryId: Id<"mediaEntries">) {
  const userId = await getAuthUserId(ctx);
  const entry = userId && await ctx.db.get("mediaEntries", entryId);
  if (!entry || entry.userId !== userId) throw new Error("Entry unavailable");
  return entry;
}

export async function removePublication(ctx: MutationCtx, entryId: Id<"mediaEntries">) {
  const existing = await publication(ctx, entryId);
  if (existing) await ctx.db.delete("reviewPublications", existing._id);
}

export const getMyReview = query({
  args: entryArgs,
  handler: async (ctx, { entryId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId || (await ctx.db.get("mediaEntries", entryId))?.userId !== userId) return null;
    const review = await publication(ctx, entryId);
    return review && { reviewId: review._id, showUsername: review.showUsername, sync: review.sync };
  },
});

function snapshotOf(entry: Doc<"mediaEntries">) {
  const { title, type, creator, releaseYear, posterUrl, catalogId, dateWatched,
    notes, notesSpoiler, rating, ratingSystem, headRating, heartRating } = entry;
  if (!notes?.trim()) throw new Error("Write a review before publishing.");
  return { title, type, creator, releaseYear, posterUrl, catalogId, dateWatched,
    notes, notesSpoiler, headRating, heartRating, ...normalizeStoredRating(rating, ratingSystem) };
}

export async function syncPublication(ctx: MutationCtx, entryId: Id<"mediaEntries">) {
  const review = await publication(ctx, entryId);
  if (!review?.sync) return;
  const entry = await ctx.db.get("mediaEntries", entryId);
  if (!entry?.notes?.trim() || entry.userId !== review.userId) {
    await ctx.db.delete("reviewPublications", review._id);
    return;
  }
  await ctx.db.patch("reviewPublications", review._id, { snapshot: snapshotOf(entry) });
}

export const setSync = mutation({
  args: { ...entryArgs, sync: v.boolean() },
  handler: async (ctx, { entryId, sync }) => {
    const entry = await ownedEntry(ctx, entryId);
    const review = await publication(ctx, entryId);
    if (!review) throw new Error("Review unavailable");
    await ctx.db.patch("reviewPublications", review._id,
      sync ? { sync, snapshot: snapshotOf(entry) } : { sync });
  },
});

export const publish = mutation({
  args: { ...entryArgs, showUsername: v.boolean(), sync: v.optional(v.boolean()) },
  handler: async (ctx, { entryId, showUsername, sync }) => {
    const entry = await ownedEntry(ctx, entryId);
    const snapshot = snapshotOf(entry);
    const existing = await publication(ctx, entryId);
    if (existing) {
      await ctx.db.patch("reviewPublications", existing._id, { snapshot, showUsername });
      return existing._id;
    }
    return ctx.db.insert("reviewPublications", { entryId, userId: entry.userId, showUsername, snapshot, sync });
  },
});

export const setAttribution = mutation({
  args: { ...entryArgs, showUsername: v.boolean() },
  handler: async (ctx, { entryId, showUsername }) => {
    await ownedEntry(ctx, entryId);
    const review = await publication(ctx, entryId);
    if (!review) throw new Error("Review unavailable");
    await ctx.db.patch("reviewPublications", review._id, { showUsername });
  },
});

export const unpublish = mutation({
  args: entryArgs,
  handler: async (ctx, { entryId }) => {
    await ownedEntry(ctx, entryId);
    await removePublication(ctx, entryId);
  },
});

// Intentionally public. The publication is independent of profile and notes visibility.
export const getPublicReview = query({
  args: { reviewId: v.string() },
  handler: async (ctx, { reviewId }) => {
    const id = ctx.db.normalizeId("reviewPublications", reviewId);
    const review = id && await ctx.db.get("reviewPublications", id);
    if (!review) return null;
    const entry = await ctx.db.get("mediaEntries", review.entryId);
    if (entry?.userId !== review.userId || !await ctx.db.get("users", review.userId)) return null;
    const settings = review.showUsername && await ctx.db.query("userSettings")
      .withIndex("by_user", q => q.eq("userId", review.userId)).first();
    return {
      ...publicFields(review),
      username: settings ? settings.username : undefined,
      archiveUsername: settings && settings.publicReviewArchive ? settings.username : undefined,
    };
  },
});

function publicFields(review: Doc<"reviewPublications">) {
  const { rating, ratingSystem, ...fields } = review.snapshot;
  return {
    ...fields, ...normalizeStoredRating(rating, ratingSystem),
    reviewId: review._id, publishedAt: review._creationTime,
  };
}

// All archive formats share this opt-in boundary. Index the byline flag so
// anonymous publications never enter the page or affect its pagination.
export const getArchive = query({
  args: {
    username: v.string(), type: v.optional(mediaTypeValidator),
    before: v.optional(v.number()), since: v.optional(v.number()), limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const username = normalizeUsername(args.username);
    if (!username) return null;
    const settings = await ctx.db.query("userSettings")
      .withIndex("by_username", q => q.eq("username", username)).first();
    if (!settings?.publicReviewArchive || !await ctx.db.get("users", settings.userId)) return null;
    const { userId } = settings;
    const { type, before = Number.MAX_SAFE_INTEGER, since = 0, limit = 20 } = args;
    if (!Number.isInteger(limit) || limit < 1 || limit > 50 ||
        !Number.isFinite(before) || !Number.isFinite(since) || before <= since) return null;
    const table = ctx.db.query("reviewPublications");
    const range = type
      ? table.withIndex("by_author_type", q => q.eq("userId", userId).eq("showUsername", true)
          .eq("snapshot.type", type).gte("_creationTime", since).lt("_creationTime", before))
      : table.withIndex("by_author", q => q.eq("userId", userId).eq("showUsername", true)
          .gte("_creationTime", since).lt("_creationTime", before));
    const rows = await range.order("desc").take(limit + 1);
    const page = rows.slice(0, limit);
    const reviews = await Promise.all(page.map(async row => {
      if ((await ctx.db.get("mediaEntries", row.entryId))?.userId !== userId) return null;
      const { notes, ...fields } = publicFields(row);
      return { ...fields, username, excerpt: fields.notesSpoiler ? undefined : notes?.trim().slice(0, 280) };
    }));
    return {
      username, reviews: reviews.filter(row => row !== null),
      nextBefore: rows.length > limit ? page[limit - 1]._creationTime : null,
    };
  },
});
