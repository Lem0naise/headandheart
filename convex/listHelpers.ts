import { v } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { ratingSystemValidator } from "./users";

export const mediaTypeValidator = v.union(
  v.literal("movie"),
  v.literal("book"),
  v.literal("tvshow"),
  v.literal("videogame"),
  v.literal("boardgame")
);

export const itemStatusValidator = v.union(
  v.literal("library"),
  v.literal("currently"),
  v.literal("wishlist"),
  v.literal("dnf")
);

export const listVisibilityValidator = v.union(
  v.literal("private"),
  v.literal("friends"),
  v.literal("public")
);

export type ListVisibility = "private" | "friends" | "public";

export const relogValidator = v.object({
  id: v.string(),
  date: v.number(),
  headRating: v.optional(v.number()),
  heartRating: v.optional(v.number()),
  rating: v.optional(v.number()),
  ratingSystem: v.optional(ratingSystemValidator),
  notes: v.optional(v.string()),
});

export type ItemStatus = "library" | "currently" | "wishlist" | "dnf";

/**
 * Pure visibility gate for a custom list. `undefined` (legacy lists) is treated
 * as the most restrictive `"private"` default.
 * - The owner always sees the list.
 * - `"public"` is visible to everyone (including signed-out visitors).
 * - `"friends"` is visible only to accepted friends.
 * - `"private"` (or absent) is visible only to the owner.
 */
export function canViewList(
  visibility: ListVisibility | undefined,
  isOwner: boolean,
  isFriend: boolean
): boolean {
  if (isOwner) return true;
  if (visibility === "public") return true;
  if (visibility === "friends") return isFriend;
  return false;
}

/** Normalizes, deduplicates, and caps tags (max 10, max 32 chars each). */
export function normalizeTags(raw?: string[]): string[] | undefined {
  if (!raw || raw.length === 0) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of raw) {
    const cleaned = tag
      .trim()
      .toLowerCase()
      .replace(/^#+/, "")
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9_-]/g, "")
      .slice(0, 32);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= 10) break;
  }
  return out.length > 0 ? out : undefined;
}

/** Updates any custom list memberships when an item moves to a new status table. */
export async function migrateListItems(
  ctx: MutationCtx,
  userId: Id<"users">,
  oldItemId: string,
  newStatus: ItemStatus,
  newItemId: string
) {
  const refs = await ctx.db
    .query("listItems")
    .withIndex("by_user_and_item", (q) => q.eq("userId", userId).eq("itemId", oldItemId))
    .collect();
  for (const ref of refs) {
    await ctx.db.patch("listItems", ref._id, {
      itemStatus: newStatus,
      itemId: newItemId,
    });
  }
}

/** Removes any custom list memberships referencing a deleted journal item. */
export async function removeListItemsForItem(
  ctx: MutationCtx,
  userId: Id<"users">,
  itemId: string
) {
  const refs = await ctx.db
    .query("listItems")
    .withIndex("by_user_and_item", (q) => q.eq("userId", userId).eq("itemId", itemId))
    .collect();
  for (const ref of refs) {
    await ctx.db.delete("listItems", ref._id);
  }
}
