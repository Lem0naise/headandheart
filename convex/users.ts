import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";

export const ratingSystemValidator = v.union(
  v.literal("head_heart"),
  v.literal("stars_5"),
  v.literal("score_10"),
  v.literal("thumbs"),
  v.literal("none")
);

/** Returns the current authenticated user's ID, or null if not signed in. */
export const getCurrentUserId = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    return userId ?? null;
  },
});

/** Returns the current user's settings (defaulting to head_heart if unset). */
export const getUserSettings = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return { ratingSystem: "head_heart" as const };
    const existing = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .first();
    return {
      ratingSystem: existing?.ratingSystem ?? ("head_heart" as const),
    };
  },
});

/** Creates or updates the current user's rating system preference. */
export const updateUserSettings = mutation({
  args: {
    ratingSystem: ratingSystemValidator,
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const existing = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .first();
    if (existing) {
      await ctx.db.patch("userSettings", existing._id, {
        ratingSystem: args.ratingSystem,
      });
    } else {
      await ctx.db.insert("userSettings", {
        userId,
        ratingSystem: args.ratingSystem,
      });
    }
  },
});
