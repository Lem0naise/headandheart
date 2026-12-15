import { v } from "convex/values";
import { action, internalQuery, query, type ActionCtx } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { internal } from "./_generated/api";
import { mediaTypeValidator } from "./listHelpers";

function allowedReviewEmails(): string[] {
  return (process.env.MANUAL_REVIEW_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

/** Whether the signed-in user may open the developer-only manual review page. */
export const access = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return { allowed: false as const, reason: "signed-out" as const };
    const emails = allowedReviewEmails();
    if (emails.length === 0) return { allowed: false as const, reason: "unconfigured" as const };
    const user = await ctx.db.get("users", userId);
    const email = user?.email?.toLowerCase();
    return {
      allowed: Boolean(email && emails.includes(email)),
      reason: "ok" as const,
    };
  },
});

export const isAllowed = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const emails = allowedReviewEmails();
    if (emails.length === 0) return false;
    const user = await ctx.db.get("users", args.userId);
    const email = user?.email?.toLowerCase();
    return Boolean(email && emails.includes(email));
  },
});

async function requireReviewAccess(ctx: ActionCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new Error("Not authenticated");
  const allowed = await ctx.runQuery(internal.catalogReview.isAllowed, { userId });
  if (!allowed) throw new Error("Manual review access is restricted.");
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

/** Link one reviewed group to the chosen provider title. */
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
    });
    return results[0] ?? null;
  },
});
