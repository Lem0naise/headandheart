import { v } from "convex/values";
import { action, internalQuery, query, type ActionCtx } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { internal } from "./_generated/api";
import { mediaTypeValidator } from "./listHelpers";

const REVIEW_WINDOW_MS = 60_000;
const REVIEW_MAX_ACTIONS = 60;
const reviewBuckets = new Map<string, number[]>();

function allowedReviewUserIds(): string[] {
  return (process.env.MANUAL_REVIEW_USER_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

function enforceReviewRateLimit(userId: string) {
  const now = Date.now();
  const recent = (reviewBuckets.get(userId) ?? []).filter((t) => now - t < REVIEW_WINDOW_MS);
  if (recent.length >= REVIEW_MAX_ACTIONS) {
    throw new Error("Too many manual review requests. Please try again in a minute.");
  }
  recent.push(now);
  reviewBuckets.set(userId, recent);
  if (reviewBuckets.size > 1000) {
    for (const [key, times] of reviewBuckets) {
      if (times.length === 0 || now - times[times.length - 1] > REVIEW_WINDOW_MS) {
        reviewBuckets.delete(key);
      }
    }
  }
}

/** Whether the signed-in user may open the developer-only manual review page. */
export const access = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    const allowed = Boolean(userId && allowedReviewUserIds().includes(userId));
    return allowed
      ? { allowed: true as const, reason: "ok" as const }
      : { allowed: false as const, reason: "denied" as const };
  },
});

export const isAllowed = internalQuery({
  args: { userId: v.id("users") },
  handler: async (_ctx, args) => allowedReviewUserIds().includes(args.userId),
});

async function requireReviewAccess(ctx: ActionCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId || !allowedReviewUserIds().includes(userId)) {
    throw new Error("Manual review access is restricted.");
  }
  enforceReviewRateLimit(userId);
  return userId;
}

/** Scan a batch of still-unlinked title groups with provider search. */
export const scan = action({
  args: {
    afterKey: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<{ totalKeys: number; nextOffset: number; decisions: unknown[] }> => {
    await requireReviewAccess(ctx);
    const limit = Math.min(40, Math.max(1, Math.floor(args.limit ?? 20)));
    return await ctx.runAction(internal.lookup.backfillPlan, {
      offset: 0,
      limit,
      afterKey: args.afterKey ?? "",
    });
  },
});

/** Link one reviewed group to the chosen provider title (explicit manual override). */
export const apply = action({
  args: {
    key: v.string(),
    type: mediaTypeValidator,
    providerId: v.string(),
  },
  handler: async (ctx, args): Promise<{ key: string; linked: number; catalogId?: string; skipped?: string } | null> => {
    await requireReviewAccess(ctx);
    const results = await ctx.runAction(internal.lookup.backfillApply, {
      matches: [{ key: args.key, type: args.type, providerId: args.providerId }],
      manualReview: true,
    });
    return results[0] ?? null;
  },
});
