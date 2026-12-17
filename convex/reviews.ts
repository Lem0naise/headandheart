import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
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
    return review && { reviewId: review._id, showUsername: review.showUsername };
  },
});

export const publish = mutation({
  args: { ...entryArgs, showUsername: v.boolean() },
  handler: async (ctx, { entryId, showUsername }) => {
    const { userId, title, type, creator, releaseYear, posterUrl, catalogId, dateWatched,
      notes, notesSpoiler, rating, ratingSystem, headRating, heartRating } = await ownedEntry(ctx, entryId);
    if (!notes?.trim() && rating == null && (headRating == null || heartRating == null)) {
      throw new Error("Add a rating or review before publishing.");
    }
    // Only an explicit publish copies journal content, including after a re-log.
    const snapshot = { title, type, creator, releaseYear, posterUrl, catalogId, dateWatched,
      notes, notesSpoiler, headRating, heartRating, ...normalizeStoredRating(rating, ratingSystem) };
    const existing = await publication(ctx, entryId);
    if (existing) {
      await ctx.db.patch("reviewPublications", existing._id, { snapshot, showUsername });
      return existing._id;
    }
    return ctx.db.insert("reviewPublications", { entryId, userId, showUsername, snapshot });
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
    const { rating, ratingSystem, ...fields } = review.snapshot;
    return { ...fields, ...normalizeStoredRating(rating, ratingSystem), username: settings ? settings.username : undefined };
  },
});
