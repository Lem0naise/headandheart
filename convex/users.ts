import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalMutation, query, mutation, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";
import { scoreOnFive } from "./compareLogic";
import {
  activeRatingSystemValidator,
  normalizeMediaEntryRating,
  normalizeSettingsRatingSystem,
  type ActiveRatingSystem,
  type StoredRatingSystem,
  type StoredRelog,
} from "./ratingHelpers";
import { normalizeMediaTitle } from "./validation";

export const ratingSystemValidator = activeRatingSystemValidator;

export const colorThemeValidator = v.union(
  v.literal("rose"),
  v.literal("ocean"),
  v.literal("forest"),
  v.literal("lavender"),
  v.literal("amber"),
  v.literal("coral"),
  v.literal("teal"),
  v.literal("crimson"),
  v.literal("indigo"),
  v.literal("mono")
);

export const profileShowcaseValidator = v.union(
  v.literal("all"),
  v.literal("each"),
  v.literal("movie"),
  v.literal("book"),
  v.literal("tvshow"),
  v.literal("videogame"),
  v.literal("boardgame")
);

export const profileFavoritesValidator = v.object({
  all: v.optional(v.array(v.id("mediaEntries"))),
  each: v.optional(v.array(v.id("mediaEntries"))),
  movie: v.optional(v.array(v.id("mediaEntries"))),
  book: v.optional(v.array(v.id("mediaEntries"))),
  tvshow: v.optional(v.array(v.id("mediaEntries"))),
  videogame: v.optional(v.array(v.id("mediaEntries"))),
  boardgame: v.optional(v.array(v.id("mediaEntries"))),
});

export const profilePrivacyValidator = v.union(
  v.literal("private"),
  v.literal("friends"),
  v.literal("public")
);

const profileVisibilityValidator = v.object({
  showTopMovies: v.boolean(),
  showJournalStats: v.boolean(),
  showContributionGraph: v.boolean(),
  showHeatmapAndScatter: v.boolean(),
  showGoals: v.optional(v.boolean()),
});

export const DEFAULT_PROFILE_VISIBILITY = {
  showTopMovies: true,
  showJournalStats: true,
  showContributionGraph: true,
  showHeatmapAndScatter: true,
  showGoals: true,
};

export const statsVisibilityValidator = v.object({
  journalStats: v.boolean(),
  headHeart: v.boolean(),
  favourites: v.boolean(),
  logsOverTime: v.boolean(),
  // Legacy stored field from when goals lived on Stats; ignored by the app.
  goals: v.optional(v.boolean()),
  headHeartBars: v.boolean(),
  starDistribution: v.boolean(),
  byType: v.boolean(),
  journey: v.boolean(),
  vsWorld: v.boolean(),
  releaseDecades: v.optional(v.boolean()),
});

export const DEFAULT_STATS_VISIBILITY = {
  journalStats: true,
  headHeart: true,
  favourites: true,
  logsOverTime: true,
  headHeartBars: false,
  starDistribution: false,
  byType: false,
  journey: false,
  vsWorld: false,
  releaseDecades: false,
};

function normalizeProfileVisibility(
  raw?: Partial<RawProfileVisibility> | null
): ProfileVisibilityValue {
  return { ...DEFAULT_PROFILE_VISIBILITY, ...(raw ?? {}), showGoals: raw?.showGoals ?? true };
}

function normalizeStatsVisibility(
  raw?: (Partial<typeof DEFAULT_STATS_VISIBILITY> & { goals?: boolean }) | null
) {
  const { goals: _legacyGoals, ...rest } = raw ?? {};
  return { ...DEFAULT_STATS_VISIBILITY, ...rest };
}

/** Returns the current authenticated user's ID, or null if not signed in. */
export const getCurrentUserId = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    return userId ?? null;
  },
});

// Upload through the authenticated action so a client cannot claim an
// arbitrary storage ID. Only tracked objects are eligible for deletion.
export const uploadAvatar = action({
  args: { bytes: v.bytes() },
  handler: async (ctx, { bytes }): Promise<Id<"_storage">> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    if (!bytes.byteLength || bytes.byteLength > 2 * 1024 * 1024) throw new ConvexError("Choose an image under 2 MB.");
    const data = new Uint8Array(bytes);
    const starts = (...prefix: number[]) => prefix.every((byte, i) => data[i] === byte);
    const type = starts(255,216,255) ? "image/jpeg" :
      starts(137,80,78,71,13,10,26,10) ? "image/png" :
      starts(82,73,70,70) && String.fromCharCode(...data.slice(8,12)) === "WEBP" ? "image/webp" : null;
    if (!type) throw new ConvexError("Choose a JPEG, PNG or WebP image.");
    const storageId = await ctx.storage.store(new Blob([bytes], { type }));
    try {
      await ctx.runMutation(internal.users.trackAvatar, { userId, storageId });
    } catch (error) {
      await ctx.storage.delete(storageId);
      throw error;
    }
    return storageId;
  },
});

export const trackAvatar = internalMutation({
  args: { userId: v.id("users"), storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("avatarUploads", { ...args, attached: false });
    await ctx.scheduler.runAfter(86400000, internal.users.expireAvatar, { id });
  },
});

export const expireAvatar = internalMutation({
  args: { id: v.id("avatarUploads") },
  handler: async (ctx, {id}) => {
    const upload = await ctx.db.get("avatarUploads", id);
    if (upload && !upload.attached) {
      await ctx.storage.delete(upload.storageId);
      await ctx.db.delete("avatarUploads", id);
    }
  },
});

/** Returns the current user's settings (defaulting to head_heart if unset). */
export const getUserSettings = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return {
        ratingSystem: "head_heart" as const,
        colorTheme: "rose",
        profileShowcase: "all" as const,
        profileVisibility: DEFAULT_PROFILE_VISIBILITY,
        statsVisibility: { ...DEFAULT_STATS_VISIBILITY },
      };
    }
    const existing = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .first();
    const avatarUrl = existing?.avatarStorageId
      ? (await ctx.storage.getUrl(existing.avatarStorageId)) ?? undefined
      : undefined;
    return {
      ratingSystem: normalizeSettingsRatingSystem(existing?.ratingSystem),
      colorTheme: existing?.colorTheme ?? "rose",
      displayName: existing?.displayName,
      username: existing?.username,
      profilePrivacy: existing?.profilePrivacy ?? ("friends" as const),
      discoverable: existing?.discoverable ?? false,
      shareTags: existing?.shareTags ?? false,
      shareNotes: existing?.shareNotes ?? false,
      publicReviewArchive: existing?.publicReviewArchive ?? false,
      shareWishlist: existing?.shareWishlist ?? false,
      bio: existing?.bio,
      avatarUrl,
      profileShowcase: existing?.profileShowcase ?? ("all" as const),
      profileFavorites: existing?.profileFavorites,
      profileVisibility: normalizeProfileVisibility(existing?.profileVisibility),
      statsVisibility: normalizeStatsVisibility(existing?.statsVisibility),
      yearlyGoals: existing?.yearlyGoals ?? [],
    };
  },
});

const yearlyGoalValidator = v.object({
  year: v.number(),
  target: v.number(),
  type: v.optional(
    v.union(
      v.literal("movie"),
      v.literal("book"),
      v.literal("tvshow"),
      v.literal("videogame"),
      v.literal("boardgame")
    )
  ),
});

/** Saves the current user's optional yearly goals (e.g. "24 books in 2026" or "50 total in 2026"). */
export const updateYearlyGoals = mutation({
  args: {
    yearlyGoals: v.array(yearlyGoalValidator),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");

    const seen = new Set<string>();
    const cleaned = [];
    for (const g of args.yearlyGoals) {
      if (!Number.isInteger(g.year) || g.year < 1990 || g.year > 2100) {
        throw new ConvexError("Goal year must be between 1990 and 2100.");
      }
      if (!Number.isInteger(g.target) || g.target < 1 || g.target > 9999) {
        throw new ConvexError("Goal target must be between 1 and 9999.");
      }
      const key = `${g.year}|${g.type ?? "all"}`;
      if (seen.has(key)) continue;
      seen.add(key);
      cleaned.push({ year: g.year, target: g.target, type: g.type });
      if (cleaned.length >= 24) break;
    }

    const existing = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .first();
    if (existing) {
      await ctx.db.patch("userSettings", existing._id, {
        yearlyGoals: cleaned.length > 0 ? cleaned : undefined,
      });
    } else {
      await ctx.db.insert("userSettings", {
        userId,
        ratingSystem: "head_heart",
        yearlyGoals: cleaned.length > 0 ? cleaned : undefined,
      });
    }
  },
});

/** Saves the user's custom picks for one profile showcase mode (max 5; one per media for "each"). */
export const updateProfileFavorites = mutation({
  args: {
    mode: profileShowcaseValidator,
    entryIds: v.array(v.id("mediaEntries")),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");

    const seen = new Set<Id<"mediaEntries">>();
    const seenTypes = new Set<string>();
    const cleaned: Id<"mediaEntries">[] = [];
    for (const entryId of args.entryIds) {
      if (seen.has(entryId)) continue;
      if (cleaned.length >= 5) throw new ConvexError("Pick up to 5 favourites.");
      const entry = await ctx.db.get("mediaEntries", entryId);
      if (!entry || entry.userId !== userId) {
        throw new ConvexError("Pick favourites from your own journal.");
      }
      if (args.mode === "each") {
        if (seenTypes.has(entry.type)) {
          throw new ConvexError("Pick one favourite per media type.");
        }
        seenTypes.add(entry.type);
      } else if (args.mode !== "all" && entry.type !== args.mode) {
        throw new ConvexError("Favourite does not match this media type.");
      }
      seen.add(entryId);
      cleaned.push(entryId);
    }

    const existing = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .first();
    const profileFavorites = {
      ...(existing?.profileFavorites ?? {}),
      [args.mode]: cleaned,
    };
    if (existing) {
      await ctx.db.patch("userSettings", existing._id, { profileFavorites });
    } else {
      await ctx.db.insert("userSettings", {
        userId,
        ratingSystem: "head_heart",
        profileFavorites,
      });
    }
    return cleaned;
  },
});

/** Creates or updates the current user's rating system, color theme, and/or showcase preference. */
export const updateUserSettings = mutation({
  args: {
    ratingSystem: v.optional(ratingSystemValidator),
    colorTheme: v.optional(colorThemeValidator),
    profileShowcase: v.optional(profileShowcaseValidator),
    statsVisibility: v.optional(statsVisibilityValidator),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const existing = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .first();
    if (existing) {
      const updates: {
        ratingSystem?: typeof args.ratingSystem;
        colorTheme?: typeof args.colorTheme;
        profileShowcase?: typeof args.profileShowcase;
        statsVisibility?: ReturnType<typeof normalizeStatsVisibility>;
      } = {};
      if (args.ratingSystem !== undefined) updates.ratingSystem = args.ratingSystem;
      if (args.colorTheme !== undefined) updates.colorTheme = args.colorTheme;
      if (args.profileShowcase !== undefined) updates.profileShowcase = args.profileShowcase;
      if (args.statsVisibility !== undefined) {
        updates.statsVisibility = normalizeStatsVisibility(args.statsVisibility);
      }
      await ctx.db.patch("userSettings", existing._id, updates);
    } else {
      await ctx.db.insert("userSettings", {
        userId,
        ratingSystem: args.ratingSystem ?? "head_heart",
        colorTheme: args.colorTheme,
        profileShowcase: args.profileShowcase,
        statsVisibility:
          args.statsVisibility !== undefined
            ? normalizeStatsVisibility(args.statsVisibility)
            : undefined,
      });
    }
  },
});

const USERNAME_MIN = 3;
const USERNAME_MAX = 24;
const USERNAME_RE = /^[a-z0-9_.-]+$/;
const SEARCH_MIN_CHARS = 2;
const SEARCH_LIMIT = 12;

export const RESERVED_USERNAMES = new Set<string>([
  "admin",
  "api",
  "about",
  "import",
  "u",
  "user",
  "users",
  "profile",
  "settings",
  "friends",
  "lists",
  "stats",
  "wrapped",
  "login",
  "signin",
  "signup",
  "logout",
  "help",
  "support",
  "headandheart",
  "null",
  "undefined",
]);

/** Trims, lowercases, and strips leading `@` symbols from a raw username string. */
export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@+/, "");
}

export type UsernameFormatResult =
  | { ok: true; normalized?: string }
  | { ok: false; normalized: string; reason: string };

/**
 * Pure username format validator (no DB lookup).
 * Empty input returns `{ ok: true, normalized: undefined }` so callers can clear a handle.
 */
export function checkUsernameFormat(raw: string): UsernameFormatResult {
  const cleaned = normalizeUsername(raw);
  if (!cleaned) {
    return { ok: true, normalized: undefined };
  }
  if (!USERNAME_RE.test(cleaned)) {
    return {
      ok: false,
      normalized: cleaned,
      reason:
        "Usernames can only contain letters, numbers, underscores, dots and hyphens.",
    };
  }
  if (cleaned.startsWith(".") || cleaned.endsWith(".")) {
    return {
      ok: false,
      normalized: cleaned,
      reason: "Usernames cannot start or end with a dot.",
    };
  }
  if (cleaned.includes("..")) {
    return {
      ok: false,
      normalized: cleaned,
      reason: "Usernames cannot contain consecutive dots.",
    };
  }
  if (RESERVED_USERNAMES.has(cleaned)) {
    return {
      ok: false,
      normalized: cleaned,
      reason: "That username is reserved.",
    };
  }
  if (cleaned.length < USERNAME_MIN || cleaned.length > USERNAME_MAX) {
    return {
      ok: false,
      normalized: cleaned,
      reason: `Usernames must be between ${USERNAME_MIN} and ${USERNAME_MAX} characters.`,
    };
  }
  return { ok: true, normalized: cleaned };
}

/**
 * Normalises and validates a required username, throwing a user-facing
 * ConvexError when it is missing or invalid.
 */
export function validateUsername(raw: string): string {
  if (!normalizeUsername(raw)) {
    throw new ConvexError("Username is required.");
  }
  const result = checkUsernameFormat(raw);
  if (!result.ok) {
    throw new ConvexError(result.reason);
  }
  return result.normalized!;
}

/**
 * Lightweight live availability check for a candidate @username.
 * Validates format + reserved slugs and checks uniqueness via `by_username`,
 * treating the signed-in caller's own current username as available.
 */
export const checkUsernameAvailability = query({
  args: {
    username: v.string(),
  },
  handler: async (ctx, args) => {
    const viewerId = await getAuthUserId(ctx);

    const cleaned = normalizeUsername(args.username);
    if (!cleaned) {
      return {
        available: false,
        reason: "Enter a username to check availability.",
      };
    }

    const format = checkUsernameFormat(args.username);
    if (!format.ok) {
      return {
        available: false,
        normalized: format.normalized,
        reason: format.reason,
      };
    }

    const existing = await ctx.db
      .query("userSettings")
      .withIndex("by_username", (q) => q.eq("username", cleaned))
      .first();

    if (existing && viewerId && existing.userId === viewerId) {
      return { available: true, normalized: cleaned };
    }

    if (existing) {
      return {
        available: false,
        normalized: cleaned,
        reason: "Already taken.",
      };
    }

    return { available: true, normalized: cleaned };
  },
});

/** Updates the current user's profile info (name, handle, bio, avatar, showcase, visibility and privacy). */
export const updateUserProfile = mutation({
  args: {
    displayName: v.string(),
    username: v.optional(v.string()),
    bio: v.optional(v.string()),
    avatarStorageId: v.optional(v.id("_storage")),
    clearAvatar: v.optional(v.boolean()),
    profileShowcase: v.optional(profileShowcaseValidator),
    profileVisibility: v.optional(profileVisibilityValidator),
    profilePrivacy: v.optional(profilePrivacyValidator),
    discoverable: v.optional(v.boolean()),
    shareTags: v.optional(v.boolean()),
    shareNotes: v.optional(v.boolean()),
    publicReviewArchive: v.optional(v.boolean()),
    shareWishlist: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const trimmedName = args.displayName.trim();
    if (!trimmedName) throw new ConvexError("Name is required.");
    if (trimmedName.length > 80) throw new ConvexError("Name must be 80 characters or fewer.");
    if (args.bio !== undefined && args.bio.trim().length > 500) {
      throw new ConvexError("Bio must be 500 characters or fewer.");
    }
    if (args.avatarStorageId && !args.clearAvatar) {
      const upload = await ctx.db.query("avatarUploads").withIndex("by_storage", q => q.eq("storageId", args.avatarStorageId!)).unique();
      if (!upload || upload.userId !== userId) throw new ConvexError("Upload a new profile photo.");
      await ctx.db.patch("avatarUploads", upload._id, {attached: true});
      const metadata = await ctx.db.system.get("_storage", args.avatarStorageId);
      if (!metadata) throw new ConvexError("Avatar upload was not found.");
      if (metadata.contentType && !metadata.contentType.startsWith("image/")) {
        throw new ConvexError("Avatar must be an image file.");
      }
      if (metadata.size > 2 * 1024 * 1024) {
        throw new ConvexError("Avatar image must be 2 MB or smaller.");
      }
    }

    const existing = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .first();

    // Usernames are required now, but unchanged legacy handles remain valid so
    // edits like bio/privacy never fail for already-valid accounts.
    const rawUsername =
      args.username !== undefined
        ? normalizeUsername(args.username)
        : existing?.username
        ? normalizeUsername(existing.username)
        : "";
    if (!rawUsername) {
      throw new ConvexError("Username is required.");
    }
    const normalizedUsername =
      args.username === undefined || rawUsername === existing?.username
        ? rawUsername
        : validateUsername(args.username);

    if (normalizedUsername !== existing?.username) {
      const taken = await ctx.db
        .query("userSettings")
        .withIndex("by_username", (q) => q.eq("username", normalizedUsername))
        .first();
      if (taken && taken.userId !== userId) {
        throw new ConvexError("That username is already taken.");
      }
    }

    const trimmedBio = args.bio !== undefined ? args.bio.trim() || undefined : existing?.bio;
    const nextUsername = normalizedUsername;
    const nextProfileVisibility = normalizeProfileVisibility({
      ...(existing?.profileVisibility ?? {}),
      ...(args.profileVisibility ?? {}),
    });
    const privacy = {
      profilePrivacy: args.profilePrivacy ?? existing?.profilePrivacy,
      discoverable: args.discoverable ?? existing?.discoverable,
      shareTags: args.shareTags ?? existing?.shareTags,
      shareNotes: args.shareNotes ?? existing?.shareNotes,
      publicReviewArchive: args.publicReviewArchive ?? existing?.publicReviewArchive,
      shareWishlist: args.shareWishlist ?? existing?.shareWishlist,
    };

    if (existing) {
      if ((args.clearAvatar || args.avatarStorageId) && existing.avatarStorageId && existing.avatarStorageId !== args.avatarStorageId) {
        const old = await ctx.db.query("avatarUploads").withIndex("by_storage", q => q.eq("storageId", existing.avatarStorageId!)).unique();
        if (old?.userId === userId) {
          await ctx.storage.delete(old.storageId);
          await ctx.db.delete("avatarUploads", old._id);
        }
      }
      await ctx.db.patch("userSettings", existing._id, {
        displayName: trimmedName,
        username: nextUsername,
        bio: trimmedBio,
        avatarStorageId: args.clearAvatar
          ? undefined
          : args.avatarStorageId ?? existing.avatarStorageId,
        profileShowcase: args.profileShowcase ?? existing.profileShowcase ?? "all",
        profileVisibility: nextProfileVisibility,
        ...privacy,
      });
    } else {
      await ctx.db.insert("userSettings", {
        userId,
        ratingSystem: "head_heart",
        displayName: trimmedName,
        username: nextUsername,
        bio: trimmedBio,
        avatarStorageId: args.clearAvatar ? undefined : args.avatarStorageId,
        profileShowcase: args.profileShowcase ?? "all",
        profileVisibility: nextProfileVisibility,
        ...privacy,
      });
    }
  },
});

/**
 * Lightweight public card for list/search rows: name, handle, bio and avatar
 * only. Deliberately does not read the user's mediaEntries.
 */
async function buildUserSummary(
  ctx: QueryCtx,
  targetUserId: Id<"users">,
  settings?: Doc<"userSettings"> | null
) {
  const s =
    settings !== undefined
      ? settings
      : await ctx.db
          .query("userSettings")
          .withIndex("by_user", (q) => q.eq("userId", targetUserId))
          .first();
  const avatarUrl = s?.avatarStorageId
    ? (await ctx.storage.getUrl(s.avatarStorageId)) ?? undefined
    : undefined;
  return {
    userId: targetUserId,
    displayName: s?.displayName ?? "Journaler",
    username: s?.username,
    bio: s?.bio,
    avatarUrl,
  };
}

async function getFriendshipRows(ctx: QueryCtx, userId: Id<"users">) {
  return await Promise.all([
    ctx.db
      .query("friendships")
      .withIndex("by_requester", (q) => q.eq("requesterId", userId))
      .collect(),
    ctx.db
      .query("friendships")
      .withIndex("by_addressee", (q) => q.eq("addresseeId", userId))
      .collect(),
  ]);
}

/** Accepted friendship rows only, in both directions (avoids scanning pending requests). */
async function getAcceptedFriendshipRows(ctx: QueryCtx, userId: Id<"users">) {
  return await Promise.all([
    ctx.db
      .query("friendships")
      .withIndex("by_requester_and_status", (q) =>
        q.eq("requesterId", userId).eq("status", "accepted")
      )
      .collect(),
    ctx.db
      .query("friendships")
      .withIndex("by_addressee_and_status", (q) =>
        q.eq("addresseeId", userId).eq("status", "accepted")
      )
      .collect(),
  ]);
}

/** Returns accepted friends, incoming requests, and outgoing requests for the signed-in user. */
export const getFriendsData = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return { friends: [], incomingRequests: [], outgoingRequests: [] };
    }

    const [asRequester, asAddressee] = await getFriendshipRows(ctx, userId);

    const [fromRequester, fromAddressee] = await Promise.all([
      Promise.all(
        asRequester.map(async (f) => ({
          f,
          summary: await buildUserSummary(ctx, f.addresseeId),
        }))
      ),
      Promise.all(
        asAddressee.map(async (f) => ({
          f,
          summary: await buildUserSummary(ctx, f.requesterId),
        }))
      ),
    ]);

    type Row = Awaited<ReturnType<typeof buildUserSummary>> & {
      friendshipId: Id<"friendships">;
    };
    const friends: Row[] = [];
    const incomingRequests: Row[] = [];
    const outgoingRequests: Row[] = [];

    for (const { f, summary } of fromRequester) {
      const row = { friendshipId: f._id, ...summary };
      if (f.status === "accepted") friends.push(row);
      else outgoingRequests.push(row);
    }
    for (const { f, summary } of fromAddressee) {
      const row = { friendshipId: f._id, ...summary };
      if (f.status === "accepted") friends.push(row);
      else incomingRequests.push(row);
    }

    return { friends, incomingRequests, outgoingRequests };
  },
});

/**
 * Deterministic, non-reversible opaque event ID: a dual 32-bit FNV-1a digest of
 * `${kind}:${rawId}`. Keeps feed IDs stable for deterministic tie-breaking and
 * unique per event without exposing raw internal Convex document IDs on the wire.
 */
function opaqueFeedEventId(kind: string, rawId: string): string {
  const input = `${kind}:${rawId}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193);
    h2 = Math.imul(h2 ^ code, 0x01000193);
    h2 = ((h2 << 13) | (h2 >>> 19)) >>> 0;
  }
  h1 ^= h2 >>> 16;
  h1 = Math.imul(h1, 0x85ebca6b);
  h1 ^= h1 >>> 13;
  h2 ^= h1 >>> 16;
  h2 = Math.imul(h2, 0xc2b2ae35);
  h2 ^= h2 >>> 16;
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

/** Only applies after verifying an accepted friendship. */
function sharesWishlistWithFriends(settings: Pick<RawProfileSettings, "profilePrivacy" | "shareWishlist"> | null) {
  return settings?.shareWishlist === true && settings.profilePrivacy !== "private";
}

const MAX_FRIEND_WISHLIST_ITEMS = 300;

/** A friendship link works for friends without handles and grants no access by itself. */
export const getFriendWishlist = query({
  args: { friendshipId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getAuthUserId(ctx);
    const id = ctx.db.normalizeId("friendships", args.friendshipId);
    if (!viewer || !id) return null;
    const link = await ctx.db.get("friendships", id);
    if (!link || link.status !== "accepted") return null;
    const owner = link.requesterId === viewer ? link.addresseeId
      : link.addresseeId === viewer ? link.requesterId : null;
    if (!owner) return null;
    const settings = await ctx.db.query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", owner)).first();
    if (!settings || !sharesWishlistWithFriends(settings)) return null;

    const items = await ctx.db.query("wishlistItems")
      .withIndex("by_user_and_date", (q) => q.eq("userId", owner))
      .order("desc")
      .take(MAX_FRIEND_WISHLIST_ITEMS);
    return {
      name: `${settings.displayName ?? "Journaler"}’s Wishlist`,
      username: settings.username,
      visibility: "friends" as const,
      isRanked: false,
      items: items.map(({ _id, title, type, creator, posterUrl, catalogId }) => ({
        key: opaqueFeedEventId("wishlist", _id), title, type, creator, posterUrl, catalogId,
      })),
    };
  },
});

/** Recent activity from accepted friends, projected without notes or owner IDs.
 * Current privacy, list visibility and favourite-sharing settings are evaluated
 * on every read, so changing them immediately removes affected feed events.
 * Privacy: `profilePrivacy: "private"` keeps the owner's profile, journal,
 * wishlist, favourites and friend-rating comparisons hidden from everyone else.
 * Explicitly `"public"` lists follow their own list visibility and may still
 * appear here for shared-list discoverability.
 */
export const getFriendActivity = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];

    // Only accepted links can contribute; avoid collecting pending request rows.
    const [outgoing, incoming] = await getAcceptedFriendshipRows(ctx, userId);
    const friends = new Map<Id<"users">, Id<"friendships">>();
    for (const link of [...outgoing, ...incoming]) {
      const friendId = link.requesterId === userId ? link.addresseeId : link.requesterId;
      if (!friends.has(friendId)) friends.set(friendId, link._id);
    }
    if (friends.size === 0) return [];

    // Phase 1: settings drive privacy/category gating while public lists are
    // always eligible (even for journals hidden by profile privacy).
    const contexts = await Promise.all(
      [...friends].map(async ([friendId, friendshipId]) => {
        const [settings, lists] = await Promise.all([
          ctx.db
            .query("userSettings")
            .withIndex("by_user", (q) => q.eq("userId", friendId))
            .first(),
          ctx.db
            .query("lists")
            .withIndex("by_user_visibility_created", (q) =>
              q.eq("userId", friendId).eq("visibility", "public")
            )
            .filter((q) => q.neq(q.field("showUsername"), false))
            .order("desc")
            .take(2),
        ]);
        return { friendId, friendshipId, settings, lists };
      })
    );

    type Event = {
      id: string;
      kind: "finished" | "started" | "wishlist" | "favorite" | "list";
      friendId: Id<"users">;
      title: string;
      date: number;
      type?: Doc<"mediaEntries">["type"];
      posterUrl?: string;
      score: number | null;
      listId?: Id<"lists">;
      catalogId?: Id<"catalog">;
      wishlistFriendshipId?: Id<"friendships">;
      headRating?: number;
      heartRating?: number;
      ratingSystem?: ActiveRatingSystem;
    };

    // Phase 2: one bounded wave of privacy-gated category reads. Each indexed
    // category reads at most two documents per friend.
    const groups = await Promise.all(
      contexts.map(async ({ friendId, friendshipId, settings, lists }) => {
        const canViewJournal = (settings?.profilePrivacy ?? "friends") !== "private";
        const shareWishlist = sharesWishlistWithFriends(settings);
        const showFavorites =
          canViewJournal &&
          (settings?.profileVisibility ?? DEFAULT_PROFILE_VISIBILITY).showTopMovies;
        const [entries, wishlist, favorites, currently] = await Promise.all([
          canViewJournal
            ? ctx.db
                .query("mediaEntries")
                .withIndex("by_user_and_date", (q) => q.eq("userId", friendId))
                .order("desc")
                .take(2)
            : Promise.resolve([]),
          shareWishlist
            ? ctx.db
                .query("wishlistItems")
                .withIndex("by_user_and_date", (q) => q.eq("userId", friendId))
                .order("desc")
                .take(2)
            : Promise.resolve([]),
          showFavorites
            ? ctx.db
                .query("mediaEntries")
                .withIndex("by_user_and_favorited", (q) =>
                  q.eq("userId", friendId).gt("favoritedAt", 0)
                )
                .order("desc")
                .take(2)
            : Promise.resolve([]),
          canViewJournal
            ? ctx.db
                .query("currentlyItems")
                .withIndex("by_user_and_date", (q) => q.eq("userId", friendId))
                .order("desc")
                .take(2)
            : Promise.resolve([]),
        ]);

        const events: Event[] = entries.map((entry) => {
          const rating = normalizeMediaEntryRating(entry);
          return {
            id: `finished:${opaqueFeedEventId("finished", entry._id)}`,
            kind: "finished",
            friendId,
            title: entry.title,
            type: entry.type,
            posterUrl: entry.posterUrl,
            catalogId: entry.catalogId,
            date: entry.dateWatched,
            score: scoreOnFive(rating),
            headRating: rating.headRating,
            heartRating: rating.heartRating,
            ratingSystem: rating.ratingSystem,
          };
        });
        for (const item of wishlist) {
          events.push({
            id: `wishlist:${opaqueFeedEventId("wishlist", item._id)}`,
            kind: "wishlist",
            friendId,
            title: item.title,
            type: item.type,
            posterUrl: item.posterUrl,
            catalogId: item.catalogId,
            wishlistFriendshipId: friendshipId,
            date: item.dateAdded,
            score: null,
          });
        }
        for (const item of currently) {
          events.push({
            id: `started:${opaqueFeedEventId("started", item._id)}`,
            kind: "started",
            friendId,
            title: item.title,
            type: item.type,
            posterUrl: item.posterUrl,
            catalogId: item.catalogId,
            date: item.dateStarted,
            score: null,
          });
        }
        for (const list of lists) {
          events.push({
            id: `list:${opaqueFeedEventId("list", list._id)}`,
            kind: "list",
            friendId,
            title: list.name,
            listId: list._id,
            date: list.createdAt,
            score: null,
          });
        }
        for (const entry of favorites) {
          if (!entry.isFavorite || entry.favoritedAt === undefined) continue;
          events.push({
            id: `favorite:${opaqueFeedEventId("favorite", entry._id)}`,
            kind: "favorite",
            friendId,
            title: entry.title,
            type: entry.type,
            posterUrl: entry.posterUrl,
            catalogId: entry.catalogId,
            date: entry.favoritedAt,
            score: null,
          });
        }
        return events;
      })
    );

    const feed = groups
      .flat()
      .sort((a, b) => b.date - a.date || a.id.localeCompare(b.id))
      .slice(0, 8);

    // Resolve profiles/avatars only for friends represented in the final cap.
    const contextByFriend = new Map(contexts.map((context) => [context.friendId, context]));
    const feedFriendIds = [...new Set(feed.map((event) => event.friendId))];
    const summaries = new Map(
      await Promise.all(
        feedFriendIds.map(async (friendId) => {
          const summary = await buildUserSummary(
            ctx,
            friendId,
            contextByFriend.get(friendId)?.settings
          );
          return [
            friendId,
            {
              displayName: summary.displayName,
              username: summary.username,
              avatarUrl: summary.avatarUrl,
            },
          ] as const;
        })
      )
    );

    return feed.map((event) => {
      const { friendId, ...rest } = event;
      return { ...rest, friend: summaries.get(friendId)! };
    });
  },
});

/** Ratings of a work from accepted friends whose journals are currently visible.
 * Explicit projection keeps private notes, tags and owner/entry IDs off the wire.
 *
 * Queries work-first (`catalogId` or normalized title) instead of loading every
 * friend's entire journal, then resolves only accepted friends. Unlinked title
 * matching ignores catalog-linked entries so remakes are never conflated.
 * A friend's private profile (`profilePrivacy: "private"`) excludes them from
 * friend-ratings visibility.
 */
export const getFriendsWhoRated = query({
  args: { catalogId: v.optional(v.id("catalog")), title: v.string(), type: v.union(v.literal("movie"), v.literal("book"), v.literal("tvshow"), v.literal("videogame"), v.literal("boardgame")) },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    const normalizedTitle = normalizeMediaTitle(args.title);
    if (!normalizedTitle || normalizedTitle.length > 500) return [];
    const [outgoing, incoming] = await getAcceptedFriendshipRows(ctx, userId);
    const friendIds = [...new Set([
      ...outgoing.map((row) => row.addresseeId),
      ...incoming.map((row) => row.requesterId),
    ])];
    const friendIdSet = new Set(friendIds);
    if (friendIdSet.size === 0) return [];

    const addMatch = (
      map: Map<Id<"users">, Doc<"mediaEntries">[]>,
      entry: Doc<"mediaEntries">
    ) => {
      const existing = map.get(entry.userId);
      if (existing) existing.push(entry);
      else map.set(entry.userId, [entry]);
    };

    const SAMPLE_LIMIT = 64;
    const FRIEND_MATCH_LIMIT = 5;
    const LEGACY_TITLE_LIMIT = 200;

    // Step A: catalog match, querying by work first then restricting to friends.
    const catalogMatches = new Map<Id<"users">, Doc<"mediaEntries">[]>();
    if (args.catalogId) {
      const catalogId = args.catalogId;
      const sample = await ctx.db
        .query("mediaEntries")
        .withIndex("by_catalog_and_user", (q) => q.eq("catalogId", catalogId))
        .take(SAMPLE_LIMIT);
      if (sample.length < SAMPLE_LIMIT) {
        for (const entry of sample) {
          if (entry.type === args.type && friendIdSet.has(entry.userId)) {
            addMatch(catalogMatches, entry);
          }
        }
      } else {
        await Promise.all(friendIds.map(async (friendId) => {
          const entries = await ctx.db
            .query("mediaEntries")
            .withIndex("by_catalog_and_user", (q) =>
              q.eq("catalogId", catalogId).eq("userId", friendId)
            )
            .take(FRIEND_MATCH_LIMIT);
          for (const entry of entries) {
            if (entry.type === args.type) addMatch(catalogMatches, entry);
          }
        }));
      }
    }

    const remainingFriendIds = new Set(
      friendIds.filter((friendId) => !catalogMatches.has(friendId))
    );

    // Step B: unlinked title fallback for friends without a catalog match.
    const titleMatches = new Map<Id<"users">, Doc<"mediaEntries">[]>();
    if (remainingFriendIds.size > 0) {
      const sample = await ctx.db
        .query("mediaEntries")
        .withIndex("by_type_normalized_title_user", (q) =>
          q.eq("type", args.type).eq("normalizedTitle", normalizedTitle)
        )
        .take(SAMPLE_LIMIT);
      if (sample.length < SAMPLE_LIMIT) {
        for (const entry of sample) {
          if (!entry.catalogId && remainingFriendIds.has(entry.userId)) {
            addMatch(titleMatches, entry);
          }
        }
      } else {
        await Promise.all([...remainingFriendIds].map(async (friendId) => {
          const entries = await ctx.db
            .query("mediaEntries")
            .withIndex("by_type_normalized_title_user", (q) =>
              q.eq("type", args.type)
                .eq("normalizedTitle", normalizedTitle)
                .eq("userId", friendId)
            )
            .take(FRIEND_MATCH_LIMIT);
          for (const entry of entries) {
            if (!entry.catalogId) addMatch(titleMatches, entry);
          }
        }));
      }

      // Legacy unmigrated docs (no normalizedTitle) still match by raw title,
      // but only for friends not already matched above. Backfilled docs return 0.
      const legacyCandidateFriendIds = [...remainingFriendIds].filter(
        (friendId) => !titleMatches.has(friendId)
      );
      await Promise.all(legacyCandidateFriendIds.map(async (friendId) => {
        const entries = await ctx.db
          .query("mediaEntries")
          .withIndex("by_user_catalog_normalized_type", (q) =>
            q.eq("userId", friendId)
              .eq("catalogId", undefined)
              .eq("normalizedTitle", undefined)
              .eq("type", args.type)
          )
          .take(LEGACY_TITLE_LIMIT);
        for (const entry of entries) {
          if (!entry.catalogId && normalizeMediaTitle(entry.title) === normalizedTitle) {
            addMatch(titleMatches, entry);
          }
        }
      }));
    }

    const matched = friendIds.flatMap((friendId) => {
      const matching = catalogMatches.get(friendId) ?? titleMatches.get(friendId) ?? [];
      const rated = matching
        .map(normalizeMediaEntryRating)
        .filter((entry) => scoreOnFive(entry) !== null)
        .sort((a, b) => b.dateWatched - a.dateWatched || b._creationTime - a._creationTime)[0];
      return rated ? [{ friendId, rated }] : [];
    });

    const results = await Promise.all(matched.map(async ({ friendId, rated }) => {
      const settings = await ctx.db.query("userSettings")
        .withIndex("by_user", (q) => q.eq("userId", friendId)).first();
      if ((settings?.profilePrivacy ?? "friends") === "private") return null;
      const score = scoreOnFive(rated);
      if (score === null) return null;
      const summary = await buildUserSummary(ctx, friendId, settings);
      return {
        displayName: summary.displayName, username: summary.username, avatarUrl: summary.avatarUrl,
        headRating: rated.headRating, heartRating: rated.heartRating,
        rating: rated.rating, ratingSystem: rated.ratingSystem, score,
      };
    }));
    return results.filter((row) => row !== null)
      .sort((a, b) => a.displayName.localeCompare(b.displayName) || (a.username ?? "").localeCompare(b.username ?? ""));
  },
});

/** Lightweight counts for the notification dot and profile sub-nav header. */
export const getFriendNotificationSummary = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return { incomingRequestCount: 0, friendCount: 0 };
    const [incoming, acceptedOut, acceptedIn] = await Promise.all([
      ctx.db
        .query("friendships")
        .withIndex("by_addressee_and_status", (q) =>
          q.eq("addresseeId", userId).eq("status", "pending")
        )
        .collect(),
      ctx.db
        .query("friendships")
        .withIndex("by_requester_and_status", (q) =>
          q.eq("requesterId", userId).eq("status", "accepted")
        )
        .collect(),
      ctx.db
        .query("friendships")
        .withIndex("by_addressee_and_status", (q) =>
          q.eq("addresseeId", userId).eq("status", "accepted")
        )
        .collect(),
    ]);
    return {
      incomingRequestCount: incoming.length,
      friendCount: acceptedOut.length + acceptedIn.length,
    };
  },
});

/** Cheap friend count for the signed-in user (used by the Profile header). */
export const getMyFriendCount = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return 0;
    const [asRequester, asAddressee] = await Promise.all([
      ctx.db
        .query("friendships")
        .withIndex("by_requester_and_status", (q) =>
          q.eq("requesterId", userId).eq("status", "accepted")
        )
        .collect(),
      ctx.db
        .query("friendships")
        .withIndex("by_addressee_and_status", (q) =>
          q.eq("addresseeId", userId).eq("status", "accepted")
        )
        .collect(),
    ]);
    return asRequester.length + asAddressee.length;
  },
});

/**
 * Searches for other users.
 * - An exact @username match is always returned (so people can share their
 *   handle with friends even when they are not discoverable).
 * - Name and username-prefix matches only include users who opted in via
 *   `discoverable`.
 * Uses indexes only; never scans the whole userSettings table.
 */
export const searchUsers = query({
  args: {
    query: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];

    const raw = args.query.trim().toLowerCase();
    const needle = raw.replace(/^@+/, "");
    if (needle.length < SEARCH_MIN_CHARS) return [];

    const [exact, handlePrefix, nameMatches, [asRequester, asAddressee]] = await Promise.all([
      ctx.db
        .query("userSettings")
        .withIndex("by_username", (q) => q.eq("username", needle))
        .first(),
      ctx.db
        .query("userSettings")
        .withIndex("by_discoverable_username", (q) =>
          q
            .eq("discoverable", true)
            .gte("username", needle)
            .lt("username", needle + "\uffff")
        )
        .take(SEARCH_LIMIT),
      raw.startsWith("@")
        ? Promise.resolve([] as Doc<"userSettings">[])
        : ctx.db
            .query("userSettings")
            .withSearchIndex("search_display_name", (q) =>
              q.search("displayName", needle).eq("discoverable", true)
            )
            .take(SEARCH_LIMIT),
      getFriendshipRows(ctx, userId),
    ]);

    const relationMap = new Map<
      string,
      { status: "accepted" | "pending_outgoing" | "pending_incoming"; friendshipId: Id<"friendships"> }
    >();
    for (const f of asRequester) {
      relationMap.set(f.addresseeId, {
        status: f.status === "accepted" ? "accepted" : "pending_outgoing",
        friendshipId: f._id,
      });
    }
    for (const f of asAddressee) {
      relationMap.set(f.requesterId, {
        status: f.status === "accepted" ? "accepted" : "pending_incoming",
        friendshipId: f._id,
      });
    }

    const seen = new Set<string>();
    const matches: Doc<"userSettings">[] = [];
    for (const s of [...(exact ? [exact] : []), ...handlePrefix, ...nameMatches]) {
      if (s.userId === userId || seen.has(s.userId)) continue;
      seen.add(s.userId);
      matches.push(s);
      if (matches.length >= SEARCH_LIMIT) break;
    }

    return await Promise.all(
      matches.map(async (s) => {
        const summary = await buildUserSummary(ctx, s.userId, s);
        const rel = relationMap.get(s.userId);
        return {
          ...summary,
          relation: rel?.status ?? ("none" as const),
          friendshipId: rel?.friendshipId,
        };
      })
    );
  },
});

/** Sends a friend request to another user (auto-accepts if an incoming request already exists). */
export const sendFriendRequest = mutation({
  args: {
    targetUserId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    if (args.targetUserId === userId) throw new ConvexError("You can't add yourself.");

    const target = await ctx.db.get("users", args.targetUserId);
    if (!target) throw new ConvexError("That user no longer exists.");

    const existingOut = await ctx.db
      .query("friendships")
      .withIndex("by_pair", (q) =>
        q.eq("requesterId", userId).eq("addresseeId", args.targetUserId)
      )
      .first();
    if (existingOut) return existingOut._id;

    const existingIn = await ctx.db
      .query("friendships")
      .withIndex("by_pair", (q) =>
        q.eq("requesterId", args.targetUserId).eq("addresseeId", userId)
      )
      .first();
    if (existingIn) {
      if (existingIn.status === "pending") {
        await ctx.db.patch("friendships", existingIn._id, { status: "accepted" });
      }
      return existingIn._id;
    }

    return await ctx.db.insert("friendships", {
      requesterId: userId,
      addresseeId: args.targetUserId,
      status: "pending",
      createdAt: Date.now(),
    });
  },
});

/** Accepts or declines an incoming friend request. */
export const respondToFriendRequest = mutation({
  args: {
    friendshipId: v.id("friendships"),
    accept: v.boolean(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const row = await ctx.db.get("friendships", args.friendshipId);
    if (!row) throw new ConvexError("Friend request not found.");
    if (row.addresseeId !== userId) throw new Error("Not authorized");

    if (args.accept) {
      await ctx.db.patch("friendships", args.friendshipId, { status: "accepted" });
    } else {
      await ctx.db.delete("friendships", args.friendshipId);
    }
  },
});

/** Removes a friend or cancels an outgoing friend request. */
export const removeFriend = mutation({
  args: {
    friendshipId: v.id("friendships"),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const row = await ctx.db.get("friendships", args.friendshipId);
    if (!row) throw new ConvexError("Friendship not found.");
    if (row.requesterId !== userId && row.addresseeId !== userId) {
      throw new Error("Not authorized");
    }
    await ctx.db.delete("friendships", args.friendshipId);
  },
});

export const HIDDEN_VISIBILITY = {
  showTopMovies: false,
  showJournalStats: false,
  showContributionGraph: false,
  showHeatmapAndScatter: false,
  showGoals: false,
};

export type ProfilePrivacyValue = "private" | "friends" | "public";
export type FriendRelationValue =
  | "none"
  | "accepted"
  | "pending_outgoing"
  | "pending_incoming";
export type ProfileShowcaseValue =
  | "all"
  | "each"
  | "movie"
  | "book"
  | "tvshow"
  | "videogame"
  | "boardgame";

export type ProfileFavoritesValue = Partial<Record<ProfileShowcaseValue, Id<"mediaEntries">[]>>;

export interface ProfileVisibilityValue {
  showTopMovies: boolean;
  showJournalStats: boolean;
  showContributionGraph: boolean;
  showHeatmapAndScatter: boolean;
  showGoals: boolean;
}

export interface RawProfileVisibility {
  showTopMovies: boolean;
  showJournalStats: boolean;
  showContributionGraph: boolean;
  showHeatmapAndScatter: boolean;
  showGoals?: boolean;
}

export interface RawProfileYearlyGoal {
  year: number;
  target: number;
  type?: "movie" | "book" | "tvshow" | "videogame" | "boardgame";
}

export interface RawProfileSettings<UserId extends string = string> {
  userId: UserId;
  ratingSystem?: StoredRatingSystem;
  displayName?: string;
  username?: string;
  bio?: string;
  profilePrivacy?: ProfilePrivacyValue;
  discoverable?: boolean;
  shareTags?: boolean;
  shareNotes?: boolean;
  shareWishlist?: boolean;
  profileShowcase?: ProfileShowcaseValue;
  profileFavorites?: ProfileFavoritesValue;
  profileVisibility?: RawProfileVisibility;
  yearlyGoals?: RawProfileYearlyGoal[];
}

export interface RawProfileMediaEntry<
  EntryId extends string = string,
  CatalogId extends string = string,
> {
  _id: EntryId;
  userId?: string;
  catalogId?: CatalogId;
  title: string;
  type: "movie" | "book" | "tvshow" | "videogame" | "boardgame";
  headRating?: number;
  heartRating?: number;
  rating?: number;
  ratingSystem?: StoredRatingSystem;
  dateWatched: number;
  creator?: string;
  posterUrl?: string;
  notes?: string;
  notesSpoiler?: boolean;
  releaseYear?: number;
  isFavorite?: boolean;
  tags?: string[];
  relogs?: StoredRelog[];
}

export function canViewFullProfile(opts: {
  isSelf: boolean;
  privacy: ProfilePrivacyValue;
  relation: FriendRelationValue;
}): boolean {
  return (
    opts.isSelf ||
    opts.privacy === "public" ||
    (opts.privacy === "friends" && opts.relation === "accepted")
  );
}

/**
 * Pure server-side privacy projection for `getProfileByUsername`.
 * Enforces:
 * - Never exposes `targetUserId` or `userId` to unauthenticated visitors.
 * - Returns `library: []` and `HIDDEN_VISIBILITY` when `!canViewFull`.
 * - Strips `notes` (and `relogs[].notes`) unless `isSelf || shareNotes`.
 * - Strips `isFavorite` unless `isSelf || visibility.showTopMovies`.
 * - Normalizes legacy `score_10` ratings to `stars_5` (0.5–5.0).
 */
export function projectProfileByUsername<
  UserId extends string,
  FriendshipId extends string,
  EntryId extends string,
  CatalogId extends string = string,
>(opts: {
  viewerId: UserId | null;
  settings: RawProfileSettings<UserId>;
  avatarUrl?: string;
  relation: FriendRelationValue;
  friendshipId?: FriendshipId;
  friendCount: number;
  entries: RawProfileMediaEntry<EntryId, CatalogId>[];
}) {
  const isAuthenticatedViewer = opts.viewerId !== null;
  const isSelf = Boolean(opts.viewerId && opts.viewerId === opts.settings.userId);
  const privacy: ProfilePrivacyValue = opts.settings.profilePrivacy ?? "friends";
  const relation: FriendRelationValue =
    isAuthenticatedViewer && !isSelf ? opts.relation : "none";
  const friendshipId =
    isAuthenticatedViewer && !isSelf ? opts.friendshipId : undefined;

  const canViewFull = canViewFullProfile({ isSelf, privacy, relation });
  const visibility = normalizeProfileVisibility(opts.settings.profileVisibility);
  const shareNotes = opts.settings.shareNotes ?? false;
  const includeNotes = isSelf || shareNotes;
  const includeFavorite = isSelf || visibility.showTopMovies;

  const library = canViewFull
    ? opts.entries.map((e) => {
        const normalized = normalizeMediaEntryRating(e);
        return {
          _id: e._id,
          catalogId: e.catalogId,
          title: e.title,
          type: e.type,
          headRating: e.headRating,
          heartRating: e.heartRating,
          rating: normalized.rating,
          ratingSystem: normalized.ratingSystem,
          dateWatched: e.dateWatched,
          creator: e.creator,
          posterUrl: e.posterUrl,
          notes: includeNotes ? e.notes : undefined,
          notesSpoiler: includeNotes ? e.notesSpoiler : undefined,
          releaseYear: e.releaseYear,
          isFavorite: includeFavorite ? e.isFavorite : undefined,
          tags: isSelf || opts.settings.shareTags ? e.tags : undefined,
          relogs: normalized.relogs?.map((r) => ({
            ...r,
            notes: includeNotes ? r.notes : undefined,
            notesSpoiler: includeNotes ? r.notesSpoiler : undefined,
          })),
        };
      })
    : [];

  const projectedSettings: {
    ratingSystem: ActiveRatingSystem;
    displayName: string;
    username?: string;
    bio?: string;
    avatarUrl?: string;
    profileShowcase: ProfileShowcaseValue;
    profileFavorites?: ProfileFavoritesValue;
    profileVisibility: ProfileVisibilityValue;
    yearlyGoals?: RawProfileYearlyGoal[];
    profilePrivacy?: ProfilePrivacyValue;
    discoverable?: boolean;
    shareTags?: boolean;
    shareNotes?: boolean;
    shareWishlist?: boolean;
  } = {
    ratingSystem: normalizeSettingsRatingSystem(opts.settings.ratingSystem),
    displayName: opts.settings.displayName ?? "Journaler",
    username: opts.settings.username,
    bio: opts.settings.bio,
    avatarUrl: opts.avatarUrl,
    profileShowcase: opts.settings.profileShowcase ?? "all",
    ...(includeFavorite && canViewFull && opts.settings.profileFavorites
      ? { profileFavorites: opts.settings.profileFavorites }
      : {}),
    profileVisibility: canViewFull ? visibility : HIDDEN_VISIBILITY,
    ...(canViewFull && (isSelf || visibility.showGoals) && opts.settings.yearlyGoals?.length
      ? { yearlyGoals: opts.settings.yearlyGoals }
      : {}),
    ...(isSelf
      ? {
          profilePrivacy: privacy,
          discoverable: opts.settings.discoverable ?? false,
          shareTags: opts.settings.shareTags ?? false,
          shareNotes,
          shareWishlist: opts.settings.shareWishlist ?? false,
        }
      : {}),
  };

  const result: {
    found: true;
    isSelf: boolean;
    isAuthenticatedViewer: boolean;
    targetUserId?: UserId;
    canViewFull: boolean;
    privacy: ProfilePrivacyValue;
    relation: FriendRelationValue;
    friendshipId?: FriendshipId;
    wishlistFriendshipId?: FriendshipId;
    friendCount: number;
    settings: typeof projectedSettings;
    library: typeof library;
  } = {
    found: true,
    isSelf,
    isAuthenticatedViewer,
    canViewFull,
    privacy,
    relation,
    friendCount: opts.friendCount,
    settings: projectedSettings,
    library,
  };
  if (isAuthenticatedViewer) {
    result.targetUserId = opts.settings.userId;
  }
  if (friendshipId) {
    result.friendshipId = friendshipId;
    if (relation === "accepted" && sharesWishlistWithFriends(opts.settings)) {
      result.wishlistFriendshipId = friendshipId;
    }
  }
  return result;
}

/**
 * Loads another user's profile, gated server-side by their privacy setting:
 * - "public": any signed-in user sees the full profile
 * - "friends" (default): only accepted friends see the full profile
 * - "private": nobody else sees the full profile
 * Viewers without access only get a minimal card (name, handle, bio, avatar,
 * friend count) and an empty library. Personal notes are stripped unless the
 * owner enabled `shareNotes`, and favourite flags are stripped when the Top 5
 * section is hidden.
 */
export const getPublicProfile = query({
  args: {
    targetUserId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;

    const [settings, outRel, inRel, [targetAsReq, targetAsAdd]] = await Promise.all([
      ctx.db
        .query("userSettings")
        .withIndex("by_user", (q) => q.eq("userId", args.targetUserId))
        .first(),
      ctx.db
        .query("friendships")
        .withIndex("by_pair", (q) =>
          q.eq("requesterId", userId).eq("addresseeId", args.targetUserId)
        )
        .first(),
      ctx.db
        .query("friendships")
        .withIndex("by_pair", (q) =>
          q.eq("requesterId", args.targetUserId).eq("addresseeId", userId)
        )
        .first(),
      getAcceptedFriendshipRows(ctx, args.targetUserId),
    ]);

    if (!settings) return null;

    const friendCount = targetAsReq.length + targetAsAdd.length;

    const avatarUrl = settings.avatarStorageId
      ? (await ctx.storage.getUrl(settings.avatarStorageId)) ?? undefined
      : undefined;

    let relation: "none" | "accepted" | "pending_outgoing" | "pending_incoming" = "none";
    let friendshipId: Id<"friendships"> | undefined;
    if (outRel) {
      relation = outRel.status === "accepted" ? "accepted" : "pending_outgoing";
      friendshipId = outRel._id;
    } else if (inRel) {
      relation = inRel.status === "accepted" ? "accepted" : "pending_incoming";
      friendshipId = inRel._id;
    }

    const canView = canViewFullProfile({ isSelf: userId === args.targetUserId,
      privacy: settings.profilePrivacy ?? "friends", relation });
    const entries = canView ? await ctx.db.query("mediaEntries")
      .withIndex("by_user", q => q.eq("userId", args.targetUserId)).collect() : [];
    const profile = projectProfileByUsername({
      viewerId: userId, settings, avatarUrl, relation, friendshipId, friendCount, entries,
    });
    return { ...profile, userId: args.targetUserId };
  },
});

/**
 * Loads a profile by its unique @username for shareable `/u/:username` URLs.
 * Works for BOTH signed-in AND signed-out visitors while strictly enforcing
 * privacy boundaries server-side (never leaking notes, internal userIds, or
 * library items when unauthorized).
 */
export const getProfileByUsername = query({
  args: {
    username: v.string(),
  },
  handler: async (ctx, args) => {
    const normalized = normalizeUsername(args.username);
    if (!normalized) {
      return { found: false as const };
    }

    const [settings, viewerId] = await Promise.all([
      ctx.db
        .query("userSettings")
        .withIndex("by_username", (q) => q.eq("username", normalized))
        .first(),
      getAuthUserId(ctx),
    ]);

    if (!settings) {
      return { found: false as const };
    }

    const isSelf = Boolean(viewerId && viewerId === settings.userId);
    const canCheckRelation = Boolean(viewerId && !isSelf);
    const [avatarUrl, [targetAsReq, targetAsAdd], outRel, inRel] = await Promise.all([
      settings.avatarStorageId
        ? ctx.storage.getUrl(settings.avatarStorageId).then((url) => url ?? undefined)
        : Promise.resolve(undefined),
      getAcceptedFriendshipRows(ctx, settings.userId),
      canCheckRelation
        ? ctx.db
            .query("friendships")
            .withIndex("by_pair", (q) =>
              q.eq("requesterId", viewerId!).eq("addresseeId", settings.userId)
            )
            .first()
        : Promise.resolve(null),
      canCheckRelation
        ? ctx.db
            .query("friendships")
            .withIndex("by_pair", (q) =>
              q.eq("requesterId", settings.userId).eq("addresseeId", viewerId!)
            )
            .first()
        : Promise.resolve(null),
    ]);

    const friendCount = targetAsReq.length + targetAsAdd.length;

    let relation: FriendRelationValue = "none";
    let friendshipId: Id<"friendships"> | undefined;
    if (viewerId && !isSelf) {
      if (outRel) {
        relation = outRel.status === "accepted" ? "accepted" : "pending_outgoing";
        friendshipId = outRel._id;
      } else if (inRel) {
        relation = inRel.status === "accepted" ? "accepted" : "pending_incoming";
        friendshipId = inRel._id;
      }
    }

    const privacy = settings.profilePrivacy ?? "friends";
    const canViewFull = canViewFullProfile({ isSelf, privacy, relation });

    const entries = canViewFull
      ? await ctx.db
          .query("mediaEntries")
          .withIndex("by_user", (q) => q.eq("userId", settings.userId))
          .collect()
      : [];

    return projectProfileByUsername({
      viewerId,
      settings,
      avatarUrl,
      relation,
      friendshipId,
      friendCount,
      entries,
    });
  },
});

// Always use signed-out visibility, even when called by the owner.
export const getPublicProfilePreview = query({
  args: { username: v.string() },
  handler: async (ctx, args) => {
    const username = normalizeUsername(args.username);
    if (!username) return null;
    const settings = await ctx.db.query("userSettings")
      .withIndex("by_username", q => q.eq("username", username)).first();
    if (settings?.profilePrivacy !== "public" || !await ctx.db.get("users", settings.userId)) return null;
    const { displayName, bio, avatarStorageId } = settings;
    const avatarUrl = avatarStorageId ? await ctx.storage.getUrl(avatarStorageId) : null;
    return { username, displayName, bio, avatarUrl };
  },
});
