import { v } from "convex/values";
import { query } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { normalizeUsername } from "./users";
import { normalizeMediaEntryRating } from "./ratingHelpers";
import { buildFriendComparison, type CompareEntryInput } from "./compareLogic";

export const getFriendComparison = query({
  args: {
    username: v.string(),
  },
  handler: async (ctx, args) => {
    const viewerId = await getAuthUserId(ctx);
    if (!viewerId) {
      return { available: false as const, reason: "sign_in" as const };
    }

    const normalized = normalizeUsername(args.username);
    if (!normalized) {
      return { available: false as const, reason: "not_found" as const };
    }

    const targetSettings = await ctx.db
      .query("userSettings")
      .withIndex("by_username", (q) => q.eq("username", normalized))
      .first();
    if (!targetSettings) {
      return { available: false as const, reason: "not_found" as const };
    }
    if (targetSettings.userId === viewerId) {
      return { available: false as const, reason: "self" as const };
    }

    const [outRel, inRel] = await Promise.all([
      ctx.db
        .query("friendships")
        .withIndex("by_pair", (q) =>
          q.eq("requesterId", viewerId).eq("addresseeId", targetSettings.userId)
        )
        .first(),
      ctx.db
        .query("friendships")
        .withIndex("by_pair", (q) =>
          q.eq("requesterId", targetSettings.userId).eq("addresseeId", viewerId)
        )
        .first(),
    ]);

    const relation =
      outRel?.status === "accepted" || inRel?.status === "accepted"
        ? "accepted"
        : "not_friends";
    if (relation !== "accepted") {
      return { available: false as const, reason: "friends_only" as const };
    }

    const privacy = targetSettings.profilePrivacy ?? "friends";
    if (privacy === "private") {
      return { available: false as const, reason: "private" as const };
    }
    if (privacy === "friends" && relation !== "accepted") {
      return { available: false as const, reason: "friends_only" as const };
    }

    const [viewerSettings, viewerEntries, targetEntries] = await Promise.all([
      ctx.db
        .query("userSettings")
        .withIndex("by_user", (q) => q.eq("userId", viewerId))
        .first(),
      ctx.db
        .query("mediaEntries")
        .withIndex("by_user", (q) => q.eq("userId", viewerId))
        .collect(),
      ctx.db
        .query("mediaEntries")
        .withIndex("by_user", (q) => q.eq("userId", targetSettings.userId))
        .collect(),
    ]);

    const [viewerAvatarUrl, friendAvatarUrl] = await Promise.all([
      viewerSettings?.avatarStorageId
        ? ctx.storage.getUrl(viewerSettings.avatarStorageId)
        : Promise.resolve(null),
      targetSettings.avatarStorageId
        ? ctx.storage.getUrl(targetSettings.avatarStorageId)
        : Promise.resolve(null),
    ]);

    const toCompareEntry = (entry: (typeof viewerEntries)[number]): CompareEntryInput => {
      const normalizedEntry = normalizeMediaEntryRating(entry);
      return {
        catalogId: normalizedEntry.catalogId,
        title: normalizedEntry.title,
        type: normalizedEntry.type,
        headRating: normalizedEntry.headRating,
        heartRating: normalizedEntry.heartRating,
        rating: normalizedEntry.rating,
        ratingSystem: normalizedEntry.ratingSystem,
        dateWatched: normalizedEntry.dateWatched,
        creator: normalizedEntry.creator,
        posterUrl: normalizedEntry.posterUrl,
        isFavorite: normalizedEntry.isFavorite,
      };
    };

    return {
      available: true as const,
      viewer: {
        displayName: viewerSettings?.displayName ?? "You",
        username: viewerSettings?.username,
        avatarUrl: viewerAvatarUrl ?? undefined,
      },
      friend: {
        displayName: targetSettings.displayName ?? "Journaler",
        username: targetSettings.username ?? normalized,
        avatarUrl: friendAvatarUrl ?? undefined,
      },
      comparison: buildFriendComparison(
        viewerEntries.map(toCompareEntry),
        targetEntries.map(toCompareEntry)
      ),
    };
  },
});

/**
 * Lightweight comparison input: returns only the friend's comparison-relevant
 * projection. The viewer entries already live in the cached workspace query,
 * so the client computes the comparison locally instead of re-reading the
 * viewer's entire journal on every reactive edit.
 */
export const getFriendComparisonData = query({
  args: {
    username: v.string(),
  },
  handler: async (ctx, args) => {
    const viewerId = await getAuthUserId(ctx);
    if (!viewerId) {
      return { available: false as const, reason: "sign_in" as const };
    }

    const normalized = normalizeUsername(args.username);
    if (!normalized) {
      return { available: false as const, reason: "not_found" as const };
    }

    const targetSettings = await ctx.db
      .query("userSettings")
      .withIndex("by_username", (q) => q.eq("username", normalized))
      .first();
    if (!targetSettings) {
      return { available: false as const, reason: "not_found" as const };
    }
    if (targetSettings.userId === viewerId) {
      return { available: false as const, reason: "self" as const };
    }

    const [outRel, inRel] = await Promise.all([
      ctx.db
        .query("friendships")
        .withIndex("by_pair", (q) =>
          q.eq("requesterId", viewerId).eq("addresseeId", targetSettings.userId)
        )
        .first(),
      ctx.db
        .query("friendships")
        .withIndex("by_pair", (q) =>
          q.eq("requesterId", targetSettings.userId).eq("addresseeId", viewerId)
        )
        .first(),
    ]);

    const relation =
      outRel?.status === "accepted" || inRel?.status === "accepted"
        ? "accepted"
        : "not_friends";
    if (relation !== "accepted") {
      return { available: false as const, reason: "friends_only" as const };
    }

    const privacy = targetSettings.profilePrivacy ?? "friends";
    if (privacy === "private") {
      return { available: false as const, reason: "private" as const };
    }

    const [viewerSettings, targetEntries] = await Promise.all([
      ctx.db
        .query("userSettings")
        .withIndex("by_user", (q) => q.eq("userId", viewerId))
        .first(),
      ctx.db
        .query("mediaEntries")
        .withIndex("by_user", (q) => q.eq("userId", targetSettings.userId))
        .collect(),
    ]);

    const [viewerAvatarUrl, friendAvatarUrl] = await Promise.all([
      viewerSettings?.avatarStorageId
        ? ctx.storage.getUrl(viewerSettings.avatarStorageId)
        : Promise.resolve(null),
      targetSettings.avatarStorageId
        ? ctx.storage.getUrl(targetSettings.avatarStorageId)
        : Promise.resolve(null),
    ]);

    const toCompareEntry = (entry: (typeof targetEntries)[number]): CompareEntryInput => {
      const normalizedEntry = normalizeMediaEntryRating(entry);
      return {
        catalogId: normalizedEntry.catalogId,
        title: normalizedEntry.title,
        type: normalizedEntry.type,
        headRating: normalizedEntry.headRating,
        heartRating: normalizedEntry.heartRating,
        rating: normalizedEntry.rating,
        ratingSystem: normalizedEntry.ratingSystem,
        dateWatched: normalizedEntry.dateWatched,
        creator: normalizedEntry.creator,
        posterUrl: normalizedEntry.posterUrl,
        isFavorite: normalizedEntry.isFavorite,
      };
    };

    return {
      available: true as const,
      viewer: {
        displayName: viewerSettings?.displayName ?? "You",
        username: viewerSettings?.username,
        avatarUrl: viewerAvatarUrl ?? undefined,
      },
      friend: {
        displayName: targetSettings.displayName ?? "Journaler",
        username: targetSettings.username ?? normalized,
        avatarUrl: friendAvatarUrl ?? undefined,
      },
      friendEntries: targetEntries.map(toCompareEntry),
    };
  },
});
