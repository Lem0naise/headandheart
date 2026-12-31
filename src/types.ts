import type { Id } from "../convex/_generated/dataModel";

export type MediaType = "movie" | "book" | "tvshow" | "videogame" | "boardgame";

export type MediaTypeFilter = "all" | MediaType;

export type RoutePath = "/" | "/about" | "/import" | "/manualreview" | `/u/${string}` | `/compare/${string}` | `/lists/${string}` | `/media/${string}` | `/r/${string}`;

export type RatingSystem = "head_heart" | "stars_5" | "thumbs" | "none";

export type ColorThemeId =
  | "rose"
  | "ocean"
  | "forest"
  | "lavender"
  | "amber"
  | "coral"
  | "teal"
  | "crimson"
  | "indigo"
  | "mono";

export const COLOR_THEMES: { id: ColorThemeId; label: string; swatch: string }[] = [
  { id: "rose", label: "Blush Rose", swatch: "#f8a4c9" },
  { id: "ocean", label: "Ocean Blue", swatch: "#7eb8f7" },
  { id: "forest", label: "Sage Forest", swatch: "#98d89e" },
  { id: "lavender", label: "Soft Lavender", swatch: "#c4b5e0" },
  { id: "amber", label: "Warm Amber", swatch: "#f2c57c" },
  { id: "coral", label: "Terracotta", swatch: "#f39c86" },
  { id: "teal", label: "Seafoam Teal", swatch: "#7dd4c8" },
  { id: "crimson", label: "Crimson", swatch: "#f08a99" },
  { id: "indigo", label: "Indigo", swatch: "#96a7f5" },
  { id: "mono", label: "Ink & Paper", swatch: "#d4ccc4" },
];

export type ProfileShowcaseMode = "all" | "each" | MediaType;
export type ProfileFavorites = Partial<Record<ProfileShowcaseMode, Id<"mediaEntries">[]>>;

export const PROFILE_SHOWCASE_OPTIONS: {
  value: ProfileShowcaseMode;
  label: string;
  heading: string;
}[] = [
  { value: "all", label: "Top 5 Overall", heading: "Top 5 Favourites" },
  { value: "each", label: "Top 1 of Each Media", heading: "Top 1 of Each Media" },
  { value: "movie", label: "Top 5 Movies", heading: "Top 5 Movies" },
  { value: "book", label: "Top 5 Books", heading: "Top 5 Books" },
  { value: "tvshow", label: "Top 5 TV Shows", heading: "Top 5 TV Shows" },
  { value: "videogame", label: "Top 5 Video Games", heading: "Top 5 Video Games" },
  { value: "boardgame", label: "Top 5 Board Games", heading: "Top 5 Board Games" },
];

export interface ProfileVisibility {
  showTopMovies: boolean;
  showJournalStats: boolean;
  showContributionGraph: boolean;
  showHeatmapAndScatter: boolean;
  showGoals: boolean;
}

export const DEFAULT_PROFILE_VISIBILITY: ProfileVisibility = {
  showTopMovies: true,
  showJournalStats: true,
  showContributionGraph: true,
  showHeatmapAndScatter: true,
  showGoals: true,
};

export type StatsSectionId =
  | "journalStats"
  | "headHeart"
  | "favourites"
  | "logsOverTime"
  | "headHeartBars"
  | "starDistribution"
  | "byType"
  | "journey"
  | "vsWorld"
  | "releaseDecades";

export interface StatsVisibility {
  journalStats: boolean;
  headHeart: boolean;
  favourites: boolean;
  logsOverTime: boolean;
  headHeartBars: boolean;
  starDistribution: boolean;
  byType: boolean;
  journey: boolean;
  vsWorld: boolean;
  releaseDecades: boolean;
}

export const DEFAULT_STATS_VISIBILITY: StatsVisibility = {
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

export interface YearlyGoal {
  year: number;
  target: number;
  type?: MediaType;
}

export interface RelogEntry {
  id: string;
  date: number;
  headRating?: number;
  heartRating?: number;
  rating?: number;
  ratingSystem?: RatingSystem;
  notes?: string;
  notesSpoiler?: boolean;
}

export interface UserSettings {
  ratingSystem: RatingSystem;
  colorTheme?: string;
  displayName?: string;
  username?: string;
  profilePrivacy?: ProfilePrivacy;
  discoverable?: boolean;
  shareTags?: boolean;
  shareNotes?: boolean;
  publicReviewArchive?: boolean;
  shareWishlist?: boolean;
  bio?: string;
  avatarUrl?: string;
  profileShowcase?: ProfileShowcaseMode;
  profileFavorites?: ProfileFavorites;
  profileVisibility?: ProfileVisibility;
  statsVisibility?: StatsVisibility;
  yearlyGoals?: YearlyGoal[];
}

/** Who can open a user's full profile: only them, accepted friends, or any signed-in user. */
export type ProfilePrivacy = "private" | "friends" | "public";

export const PROFILE_PRIVACY_OPTIONS: { value: ProfilePrivacy; label: string }[] = [
  { value: "friends", label: "Friends only" },
  { value: "public", label: "Everyone" },
  { value: "private", label: "Only me" },
];

export type FriendRelation =
  | "none"
  | "accepted"
  | "pending_outgoing"
  | "pending_incoming";

export interface FriendSummary {
  userId: string;
  friendshipId?: string;
  displayName: string;
  username?: string;
  bio?: string;
  avatarUrl?: string;
  relation?: FriendRelation;
}

export interface PublicProfileData {
  userId: string;
  /** False when the viewer may only see the minimal card (name, handle, bio, avatar). */
  canViewFull: boolean;
  privacy: ProfilePrivacy;
  settings: UserSettings;
  library: MediaEntry[];
  relation: FriendRelation;
  friendshipId?: string;
  wishlistFriendshipId?: string;
  friendCount?: number;
}

export interface MediaEntry {
  catalogId?: Id<"catalog">;
  _id: Id<"mediaEntries">;
  title: string;
  type: MediaType;
  headRating?: number;
  heartRating?: number;
  rating?: number;
  ratingSystem?: RatingSystem;
  dateWatched: number;
  wishlistedAt?: number;
  startedAt?: number;
  creator?: string;
  notes?: string;
  notesSpoiler?: boolean;
  releaseYear?: number;
  posterUrl?: string;
  isFavorite?: boolean;
  tags?: string[];
  relogs?: RelogEntry[];
}

export interface WishlistItem {
  catalogId?: Id<"catalog">;
  _id: Id<"wishlistItems">;
  title: string;
  type: MediaType;
  dateAdded: number;
  startedAt?: number;
  creator?: string;
  notes?: string;
  notesSpoiler?: boolean;
  releaseYear?: number;
  posterUrl?: string;
  tags?: string[];
}

export interface CurrentlyItem {
  catalogId?: Id<"catalog">;
  _id: Id<"currentlyItems">;
  title: string;
  type: MediaType;
  dateStarted: number;
  wishlistedAt?: number;
  progress: number;
  creator?: string;
  notes?: string;
  notesSpoiler?: boolean;
  releaseYear?: number;
  totalPages?: number;
  totalEpisodes?: number;
  currentSeason?: number;
  currentEpisode?: number;
  posterUrl?: string;
  tags?: string[];
}

export interface DnfItem {
  catalogId?: Id<"catalog">;
  _id: Id<"dnfItems">;
  title: string;
  type: MediaType;
  dateDropped: number;
  startedAt?: number;
  wishlistedAt?: number;
  progress?: number;
  totalPages?: number;
  totalEpisodes?: number;
  currentSeason?: number;
  currentEpisode?: number;
  creator?: string;
  notes?: string;
  notesSpoiler?: boolean;
  releaseYear?: number;
  reason?: string;
  posterUrl?: string;
  tags?: string[];
}

export interface HydratedListItem {
  catalogId?: Id<"catalog">;
  listItemId: Id<"listItems">;
  listId: Id<"lists">;
  itemId: string;
  itemStatus: AppMode;
  position: number;
  note?: string;
  addedAt: number;
  title: string;
  type: MediaType;
  creator?: string;
  posterUrl?: string;
  releaseYear?: number;
  activityDate: number;
  headRating?: number;
  heartRating?: number;
  rating?: number;
  ratingSystem?: RatingSystem;
}

export type ListVisibility = "private" | "friends" | "public";

export interface HydratedList {
  visibility?: ListVisibility;
  showUsername?: boolean;
  _id: Id<"lists">;
  name: string;
  description?: string;
  isRanked: boolean;
  createdAt: number;
  updatedAt: number;
  items: HydratedListItem[];
}

export type SortOption =
  | "dateNewest"
  | "dateOldest"
  | "alphaAZ"
  | "alphaZA"
  | "rating"
  | "ratingAscending"
  | "ratingHead"
  | "ratingHeart"
  | "ratingDiff";

export type AppMode = "library" | "currently" | "wishlist" | "dnf";
export type StatusFilter = "all" | AppMode;

export type RatingTypeFilter = "all" | "head_heart" | "stars_5" | "thumbs" | "unrated";

export type UnifiedMedia =
  | (MediaEntry & { status: "library"; activityDate: number })
  | (CurrentlyItem & { status: "currently"; activityDate: number })
  | (WishlistItem & { status: "wishlist"; activityDate: number })
  | (DnfItem & { status: "dnf"; activityDate: number });

export interface WorkspaceData {
  userId: string;
  library: MediaEntry[];
  currently: CurrentlyItem[];
  wishlist: WishlistItem[];
  dnf?: DnfItem[];
  settings: UserSettings;
}

export function reexperienceVerb(type: MediaType): "Rewatch" | "Reread" | "Replay" {
  if (type === "book") return "Reread";
  if (type === "videogame" || type === "boardgame") return "Replay";
  return "Rewatch";
}

export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, "")
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 32);
}

/** Normalizes a media title for duplicate / existing-item matching. */
export function normalizeMediaTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Finds an existing unlinked journal item whose title/type match a title page.
 * Items already linked to a different catalogue work are ignored. Prefers the
 * Library entry so the page can show the user's rating, then pipeline items.
 */
export function findLegacyMediaMatch(
  workspace: WorkspaceData | null | undefined,
  title: string,
  type: MediaType,
  catalogId?: Id<"catalog">
): UnifiedMedia | null {
  if (!workspace) return null;
  const normalized = normalizeMediaTitle(title);
  if (!normalized) return null;
  const matches = (item: { title: string; type: MediaType; catalogId?: Id<"catalog"> }) =>
    item.type === type &&
    !item.catalogId &&
    normalizeMediaTitle(item.title) === normalized;

  const library = workspace.library
    .filter((item) => matches(item) && (!catalogId || item.catalogId !== catalogId))
    .sort((a, b) => b.dateWatched - a.dateWatched)[0];
  if (library) return { ...library, status: "library", activityDate: library.dateWatched };

  const currently = workspace.currently
    .filter((item) => matches(item))
    .sort((a, b) => b.dateStarted - a.dateStarted)[0];
  if (currently) return { ...currently, status: "currently", activityDate: currently.dateStarted };

  const wishlist = workspace.wishlist
    .filter((item) => matches(item))
    .sort((a, b) => b.dateAdded - a.dateAdded)[0];
  if (wishlist) return { ...wishlist, status: "wishlist", activityDate: wishlist.dateAdded };

  const dnf = (workspace.dnf ?? [])
    .filter((item) => matches(item))
    .sort((a, b) => b.dateDropped - a.dateDropped)[0];
  if (dnf) return { ...dnf, status: "dnf", activityDate: dnf.dateDropped };

  return null;
}

/**
 * Finds an existing item matching `(title, type)` in the user's workspace.
 * - Normalizes title (trimmed, lowercased, collapsed whitespace) and requires matching `type`.
 * - When logging as `library` (or without a target status), prioritizes active/queued statuses
 *   (`currently`, `wishlist`, `dnf`) ahead of `library` so existing pipeline items graduate cleanly.
 * - When targeting `wishlist`, `currently`, or `dnf`, checks that same status first to surface
 *   same-status duplicates immediately.
 */
export function findExistingMediaMatch(
  workspace: WorkspaceData | null | undefined,
  title: string,
  type: MediaType,
  targetStatus?: AppMode,
  catalogId?: Id<"catalog">
): UnifiedMedia | null {
  if (!workspace) return null;
  const normalized = normalizeMediaTitle(title);
  if (!normalized) return null;

  const order: AppMode[] =
    targetStatus === "wishlist"
      ? ["wishlist", "currently", "dnf", "library"]
      : targetStatus === "dnf"
        ? ["dnf", "currently", "wishlist", "library"]
        : ["currently", "wishlist", "dnf", "library"];

  if (catalogId) {
    for (const status of order) {
      const match = workspace[status]?.find(item => item.catalogId === catalogId);
      if (match) {
        const activityDate = "dateWatched" in match ? match.dateWatched
          : "dateAdded" in match ? match.dateAdded
          : "dateDropped" in match ? match.dateDropped : match.dateStarted;
        return { ...match, status, activityDate } as UnifiedMedia;
      }
    }
  }

  const pickBest = <T extends { title: string; type: MediaType; catalogId?: Id<"catalog"> }>(
    items: T[] | undefined,
    getDate: (item: T) => number
  ): T | null => {
    if (!items || items.length === 0) return null;
    let best: T | null = null;
    let bestDate = -Infinity;
    for (const item of items) {
      if (item.type !== type || (catalogId && item.catalogId && catalogId !== item.catalogId)) continue;
      if (normalizeMediaTitle(item.title) !== normalized) continue;
      const d = getDate(item);
      if (!best || d > bestDate) {
        best = item;
        bestDate = d;
      }
    }
    return best;
  };

  for (const status of order) {
    if (status === "currently") {
      const hit = pickBest(workspace.currently, (i) => i.dateStarted);
      if (hit) return { ...hit, status: "currently", activityDate: hit.dateStarted };
    } else if (status === "wishlist") {
      const hit = pickBest(workspace.wishlist, (i) => i.dateAdded);
      if (hit) return { ...hit, status: "wishlist", activityDate: hit.dateAdded };
    } else if (status === "dnf") {
      const hit = pickBest(workspace.dnf, (i) => i.dateDropped);
      if (hit) return { ...hit, status: "dnf", activityDate: hit.dateDropped };
    } else {
      const hit = pickBest(workspace.library, (i) => i.dateWatched);
      if (hit) return { ...hit, status: "library", activityDate: hit.dateWatched };
    }
  }

  return null;
}

/** Merges existing item tags with newly entered tags (normalized, deduplicated, max 10). */
export function mergeTags(existingTags?: string[], newTags?: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [...(existingTags ?? []), ...(newTags ?? [])]) {
    const cleaned = normalizeTag(raw);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= 10) break;
  }
  return out;
}

/** Resolves notes when moving an existing item: uses new notes if provided, otherwise preserves existing notes. */
export function resolveMovedNotes(
  existingNotes?: string,
  newNotes?: string
): string | undefined {
  const next = newNotes?.trim();
  if (next) return next;
  const prev = existingNotes?.trim();
  return prev || undefined;
}

export type RatingFields = Pick<
  MediaEntry,
  "headRating" | "heartRating" | "rating" | "ratingSystem"
>;

/**
 * Computes a normalized 0–5 numeric score for sorting and color-coding any rated entry.
 * Returns null if the entry has no rating.
 */
export function getNormalizedScore<T extends RatingFields>(
  entry: T,
  headWeight = 50
): number | null {
  const sys = entry.ratingSystem ?? (entry.headRating != null && entry.heartRating != null ? "head_heart" : undefined);
  if (sys === "head_heart" && entry.headRating != null && entry.heartRating != null) {
    return (entry.headRating * headWeight + entry.heartRating * (100 - headWeight)) / 100;
  }
  if (sys === "stars_5" && entry.rating != null) {
    return entry.rating;
  }
  if ((sys as string) === "score_10" && entry.rating != null) {
    return entry.rating / 2;
  }
  if (sys === "thumbs" && entry.rating != null) {
    return entry.rating === 1 ? 5 : 1;
  }
  if (entry.headRating != null && entry.heartRating != null) {
    return (entry.headRating * headWeight + entry.heartRating * (100 - headWeight)) / 100;
  }
  return null;
}

export type HeadHeartEntry = MediaEntry & { headRating: number; heartRating: number };

export function isHeadHeartEntry<T extends RatingFields>(
  e: T
): e is T & { headRating: number; heartRating: number } {
  return e.headRating != null && e.heartRating != null;
}

export interface TasteCoordinate {
  head: number;
  heart: number;
}

export interface TasteGridCell {
  /** Head axis coordinate, 0–5 (higher is more craft / thought). */
  head: number;
  /** Heart axis coordinate, 0–5 (higher is more enjoyment / love). */
  heart: number;
  count: number;
  /** Most recently finished entry in this cell. */
  latest: HeadHeartEntry | null;
  /** All entries in this cell, newest finish first. */
  entries: HeadHeartEntry[];
}

export interface TasteGrid {
  /** Six rows from Head 5 (top) down to Head 0 (bottom). */
  rows: TasteGridCell[][];
  /** Total Head & Heart entries placed on the grid. */
  ratedCount: number;
  occupiedCells: number;
  maxCount: number;
}

/**
 * Returns the 6×6 grid coordinate for a Head & Heart entry.
 * Stars, thumbs, unrated entries, and stale mismatched systems return null —
 * we never infer a second axis for a single-axis rating.
 */
export function getHeadHeartCell(entry: RatingFields): TasteCoordinate | null {
  if (!isHeadHeartEntry(entry)) return null;
  if (entry.ratingSystem && entry.ratingSystem !== "head_heart") return null;
  const head = Math.floor(entry.headRating);
  const heart = Math.floor(entry.heartRating);
  if (head < 0 || head > 5 || heart < 0 || heart > 5) return null;
  return { head, heart };
}

/**
 * Buckets Head & Heart entries into the shared 6×6 taste grid.
 * Rows run top (Head 5) to bottom (Head 0); columns run left (Heart 0) to
 * right (Heart 5). Entries inside each cell are sorted newest finish first.
 */
export function buildTasteGrid(entries: readonly MediaEntry[]): TasteGrid {
  const rows: TasteGridCell[][] = Array.from({ length: 6 }, (_, row) =>
    Array.from({ length: 6 }, (_, col) => ({
      head: 5 - row,
      heart: col,
      count: 0,
      latest: null as HeadHeartEntry | null,
      entries: [] as HeadHeartEntry[],
    }))
  );

  let ratedCount = 0;
  for (const entry of entries) {
    const coord = getHeadHeartCell(entry);
    if (!coord) continue;
    const cell = rows[5 - coord.head][coord.heart];
    cell.entries.push(entry as HeadHeartEntry);
    ratedCount++;
  }

  let occupiedCells = 0;
  let maxCount = 0;
  for (const row of rows) {
    for (const cell of row) {
      if (cell.entries.length === 0) continue;
      cell.entries.sort(
        (a, b) =>
          b.dateWatched - a.dateWatched ||
          a.title.localeCompare(b.title) ||
          a._id.localeCompare(b._id)
      );
      cell.count = cell.entries.length;
      cell.latest = cell.entries[0];
      occupiedCells++;
      if (cell.count > maxCount) maxCount = cell.count;
    }
  }

  return { rows, ratedCount, occupiedCells, maxCount };
}

/** Filters a unified collection to entries filed at one Head & Heart coordinate. */
export function filterUnifiedByTasteCell(
  items: readonly UnifiedMedia[],
  head: number,
  heart: number
): UnifiedMedia[] {
  return items.filter((item) => {
    if (item.status !== "library") return false;
    const coord = getHeadHeartCell(item);
    return coord !== null && coord.head === head && coord.heart === heart;
  });
}

/** Deterministic handwritten caption for a taste-map cell. */
export function describeTasteCell(head: number, heart: number, count: number): string {
  const prefix = `Head ${head} · Heart ${heart}`;
  if (count <= 0) return `${prefix} — nothing filed here yet.`;
  const noun = count === 1 ? "thing" : "things";
  let clause: string;
  if (head >= 3 && heart >= 3) {
    clause = "you loved with your whole heart.";
  } else if (head >= 3 && heart <= 2) {
    clause = "you admired more than you enjoyed.";
  } else if (head <= 2 && heart >= 3) {
    clause = "you adored despite yourself.";
  } else {
    clause = "that never quite won you over.";
  }
  return `${prefix} — ${count} ${noun} ${clause}`;
}

export interface RatingDraftState {
  system: RatingSystem;
  hasRating: boolean;
  headRating: number;
  heartRating: number;
  simpleRating: number;
}

export interface EntryRatingPayload {
  headRating: number | undefined;
  heartRating: number | undefined;
  rating: number | undefined;
  ratingSystem: Exclude<RatingSystem, "none"> | undefined;
  clearRating: boolean;
}

export function normalizeEditableRatingSystem(
  system: string | undefined,
  fallback: RatingSystem = "head_heart"
): RatingSystem {
  const raw = system ?? fallback;
  if (raw === "score_10") return "stars_5";
  if (raw === "head_heart" || raw === "stars_5" || raw === "thumbs" || raw === "none") {
    return raw;
  }
  return fallback;
}

/** Initial draft state for editing an entry's rating in a picker. */
export function getInitialRatingDraft(
  entry: RatingFields | null | undefined,
  defaultSystem: RatingSystem
): RatingDraftState {
  const fallback = normalizeEditableRatingSystem(defaultSystem, "head_heart");
  const rawSystem =
    entry?.ratingSystem ??
    (entry && entry.headRating != null && entry.heartRating != null
      ? "head_heart"
      : fallback);
  const system = normalizeEditableRatingSystem(rawSystem, fallback);
  const hasHeadHeart = entry?.headRating != null && entry?.heartRating != null;
  const hasSimple = entry?.rating != null;
  const hasRating =
    system === "none"
      ? false
      : system === "head_heart"
      ? hasHeadHeart
      : hasSimple;
  const rawSimple = entry?.rating;
  const simpleRating =
    system === "thumbs"
      ? rawSimple === 0
        ? 0
        : 1
      : rawSimple != null
      ? (entry?.ratingSystem as string) === "score_10"
        ? Math.max(0.5, Math.min(5, Math.round(rawSimple) / 2))
        : Math.max(0.5, Math.min(5, rawSimple))
      : 4;
  return {
    system,
    hasRating,
    headRating: entry?.headRating ?? 3,
    heartRating: entry?.heartRating ?? 3,
    simpleRating,
  };
}

/** Builds the exact rating mutation payload used by MediaModal and inline rating. */
export function buildRatingPayload(draft: RatingDraftState): EntryRatingPayload {
  if (!draft.hasRating || draft.system === "none") {
    return {
      headRating: undefined,
      heartRating: undefined,
      rating: undefined,
      ratingSystem: undefined,
      clearRating: true,
    };
  }
  if (draft.system === "head_heart") {
    return {
      headRating: draft.headRating,
      heartRating: draft.heartRating,
      rating: undefined,
      ratingSystem: "head_heart",
      clearRating: false,
    };
  }
  return {
    headRating: undefined,
    heartRating: undefined,
    rating: draft.simpleRating,
    ratingSystem: draft.system,
    clearRating: false,
  };
}

const RATING_TYPE_ORDER: readonly Exclude<RatingTypeFilter, "all">[] = [
  "head_heart",
  "stars_5",
  "thumbs",
  "unrated",
];

/** Classifies a media entry into a single rating-type bucket. */
export function getEntryRatingCategory(
  entry: MediaEntry
): Exclude<RatingTypeFilter, "all"> {
  if (isHeadHeartEntry(entry)) return "head_heart";
  const ratingSystem = entry.ratingSystem as string | undefined;
  if (
    (ratingSystem === "stars_5" || ratingSystem === "score_10") &&
    typeof entry.rating === "number"
  ) {
    return "stars_5";
  }
  if (ratingSystem === "thumbs" && (entry.rating === 0 || entry.rating === 1)) {
    return "thumbs";
  }
  return "unrated";
}

/** Returns the rating-type buckets present in `entries`, in canonical order. */
export function getAvailableRatingCategories(
  entries: MediaEntry[]
): Exclude<RatingTypeFilter, "all">[] {
  const present = new Set<Exclude<RatingTypeFilter, "all">>();
  for (const entry of entries) {
    present.add(getEntryRatingCategory(entry));
  }
  return RATING_TYPE_ORDER.filter((category) => present.has(category));
}

/** True for finished entries holding a single-axis score (stars or thumbs) that can be converted to Head & Heart. */
export function isHeadHeartConversionCandidate(entry: MediaEntry): boolean {
  const category = getEntryRatingCategory(entry);
  return category === "stars_5" || category === "thumbs";
}

/** Returns single-score library entries in a stable newest-first queue for Head & Heart re-rating. */
export function getHeadHeartConversionQueue(entries: readonly MediaEntry[]): MediaEntry[] {
  return entries
    .filter(isHeadHeartConversionCandidate)
    .sort(
      (a, b) =>
        b.dateWatched - a.dateWatched ||
        a.title.localeCompare(b.title) ||
        a._id.localeCompare(b._id)
    );
}

export interface HeadHeartRerateState {
  queue: MediaEntry[];
  index: number;
  skipped: MediaEntry[];
  convertedIds: string[];
}

/** Initial state for the one-at-a-time Head & Heart re-rating queue. */
export function createHeadHeartRerateState(entries: readonly MediaEntry[]): HeadHeartRerateState {
  return {
    queue: getHeadHeartConversionQueue(entries),
    index: 0,
    skipped: [],
    convertedIds: [],
  };
}

/** Skips the current entry without changing it, keeping it available to review later. */
export function skipHeadHeartRerateEntry(state: HeadHeartRerateState): HeadHeartRerateState {
  const current = state.queue[state.index];
  if (!current) return state;
  return {
    ...state,
    index: state.index + 1,
    skipped: [...state.skipped, current],
  };
}

/** Records the current entry as converted and moves to the next one. */
export function completeHeadHeartRerateEntry(
  state: HeadHeartRerateState,
  entryId: string
): HeadHeartRerateState {
  const current = state.queue[state.index];
  if (!current || current._id !== entryId) return state;
  return {
    ...state,
    index: state.index + 1,
    convertedIds: [...state.convertedIds, entryId],
  };
}

/** Requeues entries skipped during this session so they can be revisited. */
export function reviewSkippedHeadHeartEntries(state: HeadHeartRerateState): HeadHeartRerateState {
  if (state.skipped.length === 0) return state;
  return {
    ...state,
    queue: state.skipped,
    index: 0,
    skipped: [],
  };
}

/** Human-readable label for an entry's original score, preserving legacy 1-10 scale context. */
export function getOriginalRatingLabel(entry: MediaEntry): string {
  const category = getEntryRatingCategory(entry);
  if (category === "stars_5") {
    const raw =
      (entry.ratingSystem as string) === "score_10" && entry.rating != null
        ? entry.rating / 2
        : entry.rating;
    if (raw == null || !Number.isFinite(raw)) return "Unrated";
    const value = Number.isInteger(raw) ? String(raw) : raw.toFixed(1);
    return `${value} / 5 stars`;
  }
  if (category === "thumbs") {
    return entry.rating === 1 ? "Thumbs up" : "Thumbs down";
  }
  if (category === "head_heart") {
    return `Head ${entry.headRating} / Heart ${entry.heartRating}`;
  }
  return "Unrated";
}

/** Returns wishlist candidates matching the active journal filters, ignoring the status tab itself. */
export function getWishlistPickCandidates(
  items: readonly UnifiedMedia[],
  options: JournalFilterOptions = {}
): WishlistItem[] {
  return filterAndSortJournalItems(items, { ...options, statusFilter: "wishlist" })
    .filter((item): item is UnifiedMedia & { status: "wishlist" } => item.status === "wishlist")
    .map((item) => item);
}

/**
 * Randomly picks one item, optionally avoiding the previous pick so repeated
 * presses shuffle through choices instead of repeating the same one.
 */
export function pickWishlistItem<T extends { _id: string }>(
  items: readonly T[],
  options: { excludeId?: string | null; random?: () => number } = {}
): T | null {
  if (items.length === 0) return null;
  let pool: readonly T[] = items;
  if (options.excludeId) {
    const withoutPrevious = items.filter((item) => item._id !== options.excludeId);
    if (withoutPrevious.length > 0) pool = withoutPrevious;
  }
  const random = options.random ?? Math.random;
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)));
  return pool[index];
}

const JOURNAL_TYPE_LABELS: Record<MediaType, string> = {
  movie: "Movie",
  book: "Book",
  tvshow: "TV",
  videogame: "Game",
  boardgame: "Board",
};

function journalSearchHaystack(item: UnifiedMedia): string {
  const tags = item.tags ?? [];
  const dnfReason = item.status === "dnf" ? item.reason : undefined;
  const typeLabel = JOURNAL_TYPE_LABELS[item.type] ?? "";
  return [
    item.title,
    item.creator ?? "",
    item.releaseYear != null ? String(item.releaseYear) : "",
    item.notes ?? "",
    dnfReason ?? "",
    tags.join(" "),
    tags.map((t) => `#${t}`).join(" "),
    typeLabel,
  ]
    .join("\n")
    .toLowerCase();
}

export interface JournalFilterOptions {
  statusFilter?: StatusFilter;
  typeFilter?: MediaType | "all";
  tagFilter?: string | null;
  ratingTypeFilter?: RatingTypeFilter;
  searchQuery?: string;
  sortOption?: SortOption;
}

/** Returns a new array of journal items sorted by the requested sort option. */
export function sortUnifiedItems(
  items: readonly UnifiedMedia[],
  sortOption: SortOption = "dateNewest"
): UnifiedMedia[] {
  const sorted = [...items];

  if (sortOption === "rating" || sortOption === "ratingAscending") {
    const dir = sortOption === "rating" ? -1 : 1;
    const decorated = sorted.map((item) => ({
      item,
      score: item.status === "library" ? getNormalizedScore(item, 50) : null,
      specificity:
        item.status === "library" && item.ratingSystem !== "thumbs" ? 1 : 0,
    }));
    decorated.sort((a, b) => {
      if (a.score === null && b.score === null) {
        return b.item.activityDate - a.item.activityDate;
      }
      if (a.score === null) return 1;
      if (b.score === null) return -1;
      if (a.score !== b.score) return (a.score - b.score) * dir;
      if (dir === -1 && a.specificity !== b.specificity) {
        return b.specificity - a.specificity;
      }
      return b.item.activityDate - a.item.activityDate;
    });
    return decorated.map((entry) => entry.item);
  }

  if (
    sortOption === "ratingHead" ||
    sortOption === "ratingHeart" ||
    sortOption === "ratingDiff"
  ) {
    const decorated = sorted.map((item) => {
      if (item.status !== "library" || !isHeadHeartEntry(item)) {
        return { item, values: null as number[] | null };
      }
      const head = item.headRating;
      const heart = item.heartRating;
      if (sortOption === "ratingHead") {
        return { item, values: [head, heart] };
      }
      if (sortOption === "ratingHeart") {
        return { item, values: [heart, head] };
      }
      return {
        item,
        values: [
          Math.abs(head - heart),
          Math.max(head, heart),
          getNormalizedScore(item, 50) ?? 0,
        ],
      };
    });
    decorated.sort((a, b) => {
      if (a.values === null && b.values === null) {
        return b.item.activityDate - a.item.activityDate;
      }
      if (a.values === null) return 1;
      if (b.values === null) return -1;
      for (let i = 0; i < a.values.length; i++) {
        if (a.values[i] !== b.values[i]) return b.values[i] - a.values[i];
      }
      return b.item.activityDate - a.item.activityDate;
    });
    return decorated.map((entry) => entry.item);
  }

  switch (sortOption) {
    case "dateNewest":
      sorted.sort((a, b) => {
        const byActivity = b.activityDate - a.activityDate;
        if (byActivity !== 0) return byActivity;
        return (
          ((b as { _creationTime?: number })._creationTime ?? 0) -
          ((a as { _creationTime?: number })._creationTime ?? 0)
        );
      });
      break;
    case "dateOldest":
      sorted.sort((a, b) => a.activityDate - b.activityDate);
      break;
    case "alphaAZ":
      sorted.sort((a, b) => a.title.localeCompare(b.title));
      break;
    case "alphaZA":
      sorted.sort((a, b) => b.title.localeCompare(a.title));
      break;
  }
  return sorted;
}

export type RoomZoneId = "books" | "screen" | "games" | "boardgames" | "currently";

export const ROOM_ZONE_IDS: readonly RoomZoneId[] = [
  "books",
  "screen",
  "games",
  "boardgames",
  "currently",
];

export type RoomScreenFilter = "all" | "movie" | "tvshow";

function roomZonePool(
  items: readonly UnifiedMedia[],
  zone: RoomZoneId,
  screen: RoomScreenFilter = "all"
): UnifiedMedia[] {
  switch (zone) {
    case "books":
      return items.filter((item) => item.status === "library" && item.type === "book");
    case "screen":
      return items.filter(
        (item) =>
          item.status === "library" &&
          (item.type === "movie" || item.type === "tvshow") &&
          (screen === "all" || item.type === screen)
      );
    case "games":
      return items.filter((item) => item.status === "library" && item.type === "videogame");
    case "boardgames":
      return items.filter((item) => item.status === "library" && item.type === "boardgame");
    case "currently":
      return items.filter((item) => item.status === "currently");
  }
}

/** Full collection membership for one piece of living-room furniture. */
export function getRoomZoneItems(
  items: readonly UnifiedMedia[],
  zone: RoomZoneId,
  options: { screen?: RoomScreenFilter } = {}
): UnifiedMedia[] {
  return sortUnifiedItems(
    roomZonePool(items, zone, options.screen ?? "all"),
    "dateNewest"
  );
}

function selectPreviewWithReserve(
  pool: readonly UnifiedMedia[],
  limit: number,
  reserve: number
): UnifiedMedia[] {
  if (pool.length <= limit) return sortUnifiedItems(pool, "dateNewest");
  const recent = sortUnifiedItems(pool, "dateNewest");
  const recentSlots = Math.max(0, limit - reserve);
  const selected: UnifiedMedia[] = recent.slice(0, recentSlots);
  const seen = new Set(selected.map((item) => item._id));
  const library = pool.filter((item) => item.status === "library");
  const rated = sortUnifiedItems(library, "rating");
  for (const item of rated) {
    if (selected.length >= limit) break;
    if (seen.has(item._id)) continue;
    selected.push(item);
    seen.add(item._id);
  }
  for (const item of recent) {
    if (selected.length >= limit) break;
    if (seen.has(item._id)) continue;
    selected.push(item);
    seen.add(item._id);
  }
  return selected;
}

/**
 * Preview objects placed on a furniture piece. Newest activity leads, with two
 * slots reserved for the highest-rated remaining library entries. Mobile rooms
 * show at most four objects per zone.
 */
export function getRoomPreviewItems(
  items: readonly UnifiedMedia[],
  zone: RoomZoneId,
  options: { isMobile?: boolean; screen?: RoomScreenFilter } = {}
): UnifiedMedia[] {
  const pool = getRoomZoneItems(items, zone, { screen: options.screen });
  if (pool.length === 0) return [];
  const desktopLimits: Record<RoomZoneId, number> = {
    books: 8,
    screen: 8,
    games: 6,
    boardgames: 5,
    currently: 6,
  };
  const limit = options.isMobile ? 4 : desktopLimits[zone];

  if (zone === "screen") {
    const half = Math.max(1, Math.floor(limit / 2));
    const movies = selectPreviewWithReserve(
      pool.filter((item) => item.type === "movie"),
      half,
      Math.min(1, half)
    );
    const shows = selectPreviewWithReserve(
      pool.filter((item) => item.type === "tvshow"),
      half,
      Math.min(1, half)
    );
    const combined = sortUnifiedItems([...movies, ...shows], "dateNewest");
    if (combined.length >= limit) return combined.slice(0, limit);
    const seen = new Set(combined.map((item) => item._id));
    const extra = sortUnifiedItems(pool, "dateNewest").filter((item) => !seen.has(item._id));
    return [...combined, ...extra].slice(0, limit);
  }

  return selectPreviewWithReserve(pool, limit, Math.min(2, limit));
}

/** Filters the unified journal list and returns it sorted by `sortOption`. */
export function filterAndSortJournalItems(
  items: readonly UnifiedMedia[],
  options: JournalFilterOptions = {}
): UnifiedMedia[] {
  const statusFilter = options.statusFilter ?? "all";
  const typeFilter = options.typeFilter ?? "all";
  const tagFilter = options.tagFilter ?? null;
  const ratingTypeFilter = options.ratingTypeFilter ?? "all";
  const searchQuery = options.searchQuery ?? "";
  const sortOption = options.sortOption ?? "dateNewest";

  const q = searchQuery.trim().toLowerCase();
  const qTag = q.replace(/^#+/, "");
  const matchesQuery = (haystack: string) =>
    haystack.includes(q) || (qTag !== q && haystack.includes(qTag));

  let filtered = [...items];

  if (statusFilter === "all") {
    // Keep the default All feed uncluttered: DNF items appear under the DNF tab,
    // or when searching / filtering by tag.
    if (!q && !tagFilter) {
      filtered = filtered.filter((item) => item.status !== "dnf");
    }
  } else {
    filtered = filtered.filter((item) => item.status === statusFilter);
  }

  if (typeFilter !== "all") {
    filtered = filtered.filter((item) => item.type === typeFilter);
  }
  if (tagFilter) {
    filtered = filtered.filter((item) => item.tags?.includes(tagFilter));
  }
  if (ratingTypeFilter !== "all") {
    filtered = filtered.filter(
      (item) =>
        item.status === "library" &&
        getEntryRatingCategory(item) === ratingTypeFilter
    );
  }
  if (q) {
    filtered = filtered.filter((item) =>
      matchesQuery(journalSearchHaystack(item))
    );
  }

  return sortUnifiedItems(filtered, sortOption);
}

function escapeCsvField(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/** Serializes unified journal items to the canonical Head & Heart CSV format. */
export function buildJournalCsv(items: readonly UnifiedMedia[]): string {
  const header =
    "status,title,type,headRating,heartRating,date,notes,posterUrl,progress,totalPages,totalEpisodes,currentSeason,currentEpisode,rating,ratingSystem,creator,wishlistedAt,startedAt,isFavorite,tags,reason,relogs,catalogId,releaseYear,notesSpoiler";
  const rows = items.map((item) => {
    const library = item.status === "library" ? item : null;
    const current = item.status === "currently" ? item : null;
    const dnf = item.status === "dnf" ? item : null;
    const wishlist = item.status === "wishlist" ? item : null;
    const date = new Date(item.activityDate).toISOString().split("T")[0];
    const wishlistedAt = library?.wishlistedAt ?? current?.wishlistedAt ?? dnf?.wishlistedAt;
    const startedAt = library?.startedAt ?? wishlist?.startedAt ?? dnf?.startedAt;
    const tagsStr = item.tags?.length ? item.tags.join("|") : "";
    const relogsStr = library?.relogs?.length ? JSON.stringify(library.relogs) : "";
    return [
      item.status,
      escapeCsvField(item.title),
      item.type,
      library?.headRating ?? "",
      library?.heartRating ?? "",
      date,
      item.notes ? escapeCsvField(item.notes) : "",
      item.posterUrl ? escapeCsvField(item.posterUrl) : "",
      current?.progress ?? dnf?.progress ?? "",
      current?.totalPages ?? dnf?.totalPages ?? "",
      current?.totalEpisodes ?? dnf?.totalEpisodes ?? "",
      current?.currentSeason ?? dnf?.currentSeason ?? "",
      current?.currentEpisode ?? dnf?.currentEpisode ?? "",
      library?.rating ?? "",
      library?.ratingSystem ?? "",
      item.creator ? escapeCsvField(item.creator) : "",
      wishlistedAt ? new Date(wishlistedAt).toISOString().split("T")[0] : "",
      startedAt ? new Date(startedAt).toISOString().split("T")[0] : "",
      item.status === "library" && item.isFavorite ? "true" : "",
      tagsStr ? escapeCsvField(tagsStr) : "",
      dnf?.reason ? escapeCsvField(dnf.reason) : "",
      relogsStr ? escapeCsvField(relogsStr) : "",
      item.catalogId ?? "",
      item.releaseYear ?? "",
      item.notesSpoiler ? "true" : "",
    ].join(",");
  });
  return [header, ...rows].join("\n");
}

export function friendlyType(type: string) {
  return type === "tvshow" ? "TV shows" : type === "videogame" ? "video games" : type === "boardgame" ? "board games" : `${type}s`;
}

export function filterEntriesByMediaType<T extends { type: MediaType }>(
  entries: readonly T[],
  filter: MediaTypeFilter
): T[] {
  if (filter === "all") return [...entries];
  return entries.filter((entry) => entry.type === filter);
}

export function countEntriesByMediaType(
  entries: readonly { type: MediaType }[]
): Record<MediaTypeFilter, number> {
  const counts: Record<MediaTypeFilter, number> = {
    all: entries.length,
    movie: 0,
    book: 0,
    tvshow: 0,
    videogame: 0,
    boardgame: 0,
  };
  for (const entry of entries) {
    counts[entry.type]++;
  }
  return counts;
}


export interface ReleaseDecadeStat {
  decade: number;
  label: string;
  count: number;
  ratedCount: number;
  averageRating: number | null;
  axisAverages: { head: number; heart: number; count: number } | null;
}

/** Groups entries with a valid optional release year into chronological decade buckets. */
export function computeReleaseDecadeStats(entries: MediaEntry[]): ReleaseDecadeStat[] {
  const buckets = new Map<number, { count: number; ratedCount: number; scoreSum: number; head: number; heart: number; paired: number }>();
  for (const entry of entries) {
    const year = entry.releaseYear;
    if (year === undefined || !Number.isInteger(year) || year < 1000 || year > 2100) continue;
    const decade = Math.floor(year / 10) * 10;
    const bucket = buckets.get(decade) ?? { count: 0, ratedCount: 0, scoreSum: 0, head: 0, heart: 0, paired: 0 };
    if (isHeadHeartEntry(entry)) {
      bucket.head += entry.headRating;
      bucket.heart += entry.heartRating;
      bucket.paired++;
    }
    bucket.count++;
    const score = getNormalizedScore(entry);
    if (score !== null) {
      bucket.ratedCount++;
      bucket.scoreSum += score;
    }
    buckets.set(decade, bucket);
  }
  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([decade, bucket]) => ({
      decade,
      label: `${decade}s`,
      count: bucket.count,
      ratedCount: bucket.ratedCount,
      axisAverages: bucket.paired ? {
        head: bucket.head / bucket.paired,
        heart: bucket.heart / bucket.paired,
        count: bucket.paired,
      } : null,
      averageRating: bucket.ratedCount > 0 ? bucket.scoreSum / bucket.ratedCount : null,
    }));
}

export function computeJournalStats(entries: MediaEntry[]) {
  const hhEntries = entries.filter(isHeadHeartEntry);
  const ratedEntries = entries
    .map((entry) => ({ entry, score: getNormalizedScore(entry) }))
    .filter((x): x is { entry: MediaEntry; score: number } => x.score !== null);

  if (entries.length === 0) {
    return {
      hhEntries,
      ratedCount: 0,
      hotZone: "N/A",
      voidZone: "All",
      perType: [] as { type: string; count: number; hhCount: number; avgHead: number; avgHeart: number; best: string | null }[],
      total: 0,
      averageHead: 0,
      averageHeart: 0,
      averageRating: 0,
      headDistribution: [0, 0, 0, 0, 0, 0],
      heartDistribution: [0, 0, 0, 0, 0, 0],
      topTypeLabel: "—",
      topTypeCount: 0,
      currentStreak: 0,
      personality: { title: "Balanced", icon: "❀" },
      headHeartInsight: "Log a rating to begin.",
      favorites: [] as { entry: MediaEntry; score: number | null }[],
      releaseDecades: [] as ReleaseDecadeStat[],
      journey: {
        hasAny: false,
        avgFinishMs: null as number | null,
        finishCount: 0,
        avgWishlistMs: null as number | null,
        wishlistCount: 0,
        fastestFinish: null as { title: string; ms: number } | null,
        longestInProgress: null as { title: string; ms: number } | null,
        longestWishlist: null as { title: string; ms: number } | null,
        byType: [] as { type: string; avgMs: number; count: number }[],
      },
    };
  }

  const counts: Record<string, number> = {};
  hhEntries.forEach((e) => {
    const key = `${Math.floor(e.headRating)}-${Math.floor(e.heartRating)}`;
    counts[key] = (counts[key] || 0) + 1;
  });
  let maxCell = "";
  let maxCount = 0;
  Object.entries(counts).forEach(([k, v]) => {
    if (v > maxCount) {
      maxCount = v;
      maxCell = k;
    }
  });
  const hotZone = maxCell ? `Head ${maxCell.split("-")[0]} / Heart ${maxCell.split("-")[1]}` : "N/A";

  const corners = { tl: 0, tr: 0, bl: 0, br: 0 };
  hhEntries.forEach((e) => {
    if (e.headRating >= 3 && e.heartRating <= 2) corners.tl++;
    if (e.headRating >= 3 && e.heartRating >= 3) corners.tr++;
    if (e.headRating <= 2 && e.heartRating <= 2) corners.bl++;
    if (e.headRating <= 2 && e.heartRating >= 3) corners.br++;
  });
  const voidZone =
    Object.entries(corners)
      .filter(([, count]) => count === 0)
      .map(([k]) => (k === "tl" ? "Academic" : k === "tr" ? "Masterpiece" : k === "bl" ? "Trash" : "Guilty Pleasure"))
      .join(", ") || "None";

  const types = Array.from(new Set(entries.map((e) => e.type)));
  const perType = types.map((t) => {
    const subset = entries.filter((e) => e.type === t);
    const subsetHH = subset.filter(isHeadHeartEntry);
    const avgHead = subsetHH.length ? subsetHH.reduce((s, e) => s + e.headRating, 0) / subsetHH.length : 0;
    const avgHeart = subsetHH.length ? subsetHH.reduce((s, e) => s + e.heartRating, 0) / subsetHH.length : 0;
    const subsetRated = subset
      .map((e) => ({ e, s: getNormalizedScore(e) }))
      .filter((x): x is { e: MediaEntry; s: number } => x.s !== null);
    const best = subsetRated.length
      ? subsetRated.reduce((a, b) => (a.s >= b.s ? a : b)).e.title
      : null;
    return { type: t, count: subset.length, hhCount: subsetHH.length, avgHead, avgHeart, best };
  });

  const averageHead = hhEntries.length ? hhEntries.reduce((s, e) => s + e.headRating, 0) / hhEntries.length : 0;
  const averageHeart = hhEntries.length ? hhEntries.reduce((s, e) => s + e.heartRating, 0) / hhEntries.length : 0;
  const averageRating = ratedEntries.length
    ? ratedEntries.reduce((s, x) => s + x.score, 0) / ratedEntries.length
    : 0;

  const headDistribution = Array.from({ length: 6 }, (_, i) => hhEntries.filter((e) => Math.round(e.headRating) === i).length);
  const heartDistribution = Array.from({ length: 6 }, (_, i) => hhEntries.filter((e) => Math.round(e.heartRating) === i).length);
  const topType = [...perType].sort((a, b) => b.count - a.count)[0];

  const favorites = entries
    .filter((entry) => entry.isFavorite === true)
    .map((entry) => ({ entry, score: getNormalizedScore(entry) }))
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.entry.dateWatched - a.entry.dateWatched)
    .slice(0, 5);

  const weekKey = (date: Date) => {
    const monday = new Date(date);
    monday.setHours(0, 0, 0, 0);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    return `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
  };
  const loggedWeeks = new Set<string>();
  entries.forEach((entry) => {
    loggedWeeks.add(weekKey(new Date(entry.dateWatched)));
    entry.relogs?.forEach((r) => loggedWeeks.add(weekKey(new Date(r.date))));
  });
  let currentStreak = 0;
  const week = new Date();
  while (loggedWeeks.has(weekKey(week))) {
    currentStreak++;
    week.setDate(week.getDate() - 7);
  }

  const difference = averageHeart - averageHead;
  const personality =
    difference > 0.35
      ? { title: "Heart-leaning", icon: "♡" }
      : difference < -0.35
      ? { title: "Head-leaning", icon: "✦" }
      : { title: "Balanced", icon: "❀" };
  const headHeartInsight =
    difference === 0
      ? "Head and Heart averages match."
      : `${Math.abs(difference).toFixed(1)} point${Math.abs(difference) >= 1 ? "s" : ""} toward ${difference > 0 ? "Heart" : "Head"}.`;

  const finishDurations = entries
    .filter((e): e is MediaEntry & { startedAt: number } => e.startedAt != null && e.dateWatched >= e.startedAt)
    .map((e) => ({ title: e.title, type: e.type, ms: e.dateWatched - e.startedAt }));

  const wishlistToFinish = entries
    .filter((e): e is MediaEntry & { wishlistedAt: number } => e.wishlistedAt != null && e.dateWatched >= e.wishlistedAt)
    .map((e) => ({ title: e.title, type: e.type, ms: e.dateWatched - e.wishlistedAt }));

  const wishlistWait = entries
    .filter((e): e is MediaEntry & { wishlistedAt: number } => e.wishlistedAt != null && (e.startedAt ?? e.dateWatched) >= e.wishlistedAt)
    .map((e) => ({ title: e.title, ms: (e.startedAt ?? e.dateWatched) - e.wishlistedAt }));

  const avgFinishMs = finishDurations.length
    ? finishDurations.reduce((sum, x) => sum + x.ms, 0) / finishDurations.length
    : null;
  const avgWishlistMs = wishlistWait.length
    ? wishlistWait.reduce((sum, x) => sum + x.ms, 0) / wishlistWait.length
    : null;
  const fastestFinish = finishDurations.length
    ? finishDurations.reduce((a, b) => (a.ms <= b.ms ? a : b))
    : null;
  const longestInProgress = finishDurations.length
    ? finishDurations.reduce((a, b) => (a.ms >= b.ms ? a : b))
    : null;
  const longestWishlist = wishlistToFinish.length
    ? wishlistToFinish.reduce((a, b) => (a.ms >= b.ms ? a : b))
    : null;

  const finishByTypeMap = new Map<string, { sum: number; count: number }>();
  finishDurations.forEach((d) => {
    const cur = finishByTypeMap.get(d.type) ?? { sum: 0, count: 0 };
    finishByTypeMap.set(d.type, { sum: cur.sum + d.ms, count: cur.count + 1 });
  });
  const journeyByType = [...finishByTypeMap.entries()]
    .map(([t, v]) => ({ type: t, avgMs: v.sum / v.count, count: v.count }))
    .sort((a, b) => b.count - a.count);

  const journey = {
    hasAny: finishDurations.length > 0 || wishlistToFinish.length > 0,
    avgFinishMs,
    finishCount: finishDurations.length,
    avgWishlistMs,
    wishlistCount: wishlistWait.length,
    fastestFinish,
    longestInProgress,
    longestWishlist,
    byType: journeyByType,
  };

  return {
    hhEntries,
    ratedCount: ratedEntries.length,
    hotZone,
    voidZone,
    perType,
    total: entries.length,
    averageHead,
    averageHeart,
    averageRating,
    headDistribution,
    heartDistribution,
    topTypeLabel: topType ? friendlyType(topType.type) : "—",
    topTypeCount: topType?.count ?? 0,
    currentStreak,
    personality,
    headHeartInsight,
    favorites,
    releaseDecades: computeReleaseDecadeStats(entries),
    journey,
  };
}

/** Collects all calendar years that contain at least one watch/read/play (including relogs), newest first. */
export function getAvailableYears(entries: MediaEntry[]): number[] {
  const years = new Set<number>();
  for (const e of entries) {
    const y = new Date(e.dateWatched).getFullYear();
    if (Number.isFinite(y) && y >= 1970 && y <= 2100) years.add(y);
    if (e.relogs) {
      for (const r of e.relogs) {
        const ry = new Date(r.date).getFullYear();
        if (Number.isFinite(ry) && ry >= 1970 && ry <= 2100) years.add(ry);
      }
    }
  }
  return Array.from(years).sort((a, b) => b - a);
}

/**
 * Returns entries experienced during `year` (using the matching relog snapshot if the
 * entry's top-level `dateWatched` was in a different year).
 */
export function getEntriesForYear(
  entries: MediaEntry[],
  year: number
): (MediaEntry & { isReexperienceInYear?: boolean })[] {
  const out: (MediaEntry & { isReexperienceInYear?: boolean })[] = [];
  for (const e of entries) {
    const topYear = new Date(e.dateWatched).getFullYear();
    if (topYear === year) {
      const hadEarlierLog = (e.relogs ?? []).some((r) => r.date < e.dateWatched);
      out.push({ ...e, isReexperienceInYear: hadEarlierLog });
      continue;
    }
    const matchingRelogs = (e.relogs ?? [])
      .filter((r) => new Date(r.date).getFullYear() === year)
      .sort((a, b) => b.date - a.date);
    if (matchingRelogs.length > 0) {
      const latest = matchingRelogs[0];
      const hadEarlierLog = (e.relogs ?? []).some((r) => r.date < latest.date);
      out.push({
        ...e,
        dateWatched: latest.date,
        headRating: latest.headRating,
        heartRating: latest.heartRating,
        rating: latest.rating,
        ratingSystem: latest.ratingSystem,
        notes: latest.notes,
        notesSpoiler: latest.notesSpoiler ?? e.notesSpoiler,
        isReexperienceInYear: hadEarlierLog,
      });
    }
  }
  return out.sort((a, b) => b.dateWatched - a.dateWatched);
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Computes the longest consecutive active-week streak inside `year` (including all relogs, DST-safe). */
export function computeYearLongestWeekStreak(allEntries: MediaEntry[], year: number): number {
  const weekSet = new Set<number>();
  const jan1Utc = Date.UTC(year, 0, 1);

  for (const e of allEntries) {
    const dates = [e.dateWatched, ...(e.relogs ?? []).map((r) => r.date)];
    for (const ts of dates) {
      const d = new Date(ts);
      if (d.getFullYear() !== year) continue;
      const dayOfYear = Math.round(
        (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - jan1Utc) / 86_400_000
      );
      weekSet.add(Math.floor(dayOfYear / 7));
    }
  }

  const sortedWeeks = Array.from(weekSet).sort((a, b) => a - b);
  let longestWeekStreak = 0;
  let curRun = 0;
  let prevWeek = -99;
  for (const w of sortedWeeks) {
    curRun = w === prevWeek + 1 ? curRun + 1 : 1;
    if (curRun > longestWeekStreak) longestWeekStreak = curRun;
    prevWeek = w;
  }
  return longestWeekStreak;
}

/** Computes rich Year in Review ("Wrapped") highlights for a specific year. */
export function computeWrappedStats(allEntries: MediaEntry[], year: number) {
  const yearEntries = getEntriesForYear(allEntries, year);
  const yearStats = computeJournalStats(yearEntries);
  const allTimeStats = computeJournalStats(allEntries);

  // Count total log events in this year (including multiple rewatches of same title in same year)
  let totalLogEvents = 0;
  let reexperienceCount = 0;
  const monthCounts = Array.from({ length: 12 }, () => 0);
  const activeDayKeys = new Set<string>();

  for (const e of allEntries) {
    const logs: { date: number; isPrior: boolean }[] = [
      { date: e.dateWatched, isPrior: false },
      ...(e.relogs ?? []).map((r) => ({ date: r.date, isPrior: true })),
    ].sort((a, b) => a.date - b.date);

    logs.forEach((log, idx) => {
      const d = new Date(log.date);
      if (d.getFullYear() !== year) return;
      totalLogEvents++;
      if (idx > 0) reexperienceCount++;
      monthCounts[d.getMonth()]++;
      activeDayKeys.add(`${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`);
    });
  }

  let busiestMonthIdx = 0;
  for (let i = 1; i < 12; i++) {
    if (monthCounts[i] > monthCounts[busiestMonthIdx]) busiestMonthIdx = i;
  }
  const busiestMonth =
    monthCounts[busiestMonthIdx] > 0
      ? { name: MONTH_NAMES[busiestMonthIdx], count: monthCounts[busiestMonthIdx] }
      : null;

  const longestWeekStreak = computeYearLongestWeekStreak(allEntries, year);

  // Podium: #1 highest-rated entry per media type in that year
  const podium = (["movie", "book", "tvshow", "videogame", "boardgame"] as MediaType[])
    .map((type) => {
      const subset = yearEntries
        .filter((e) => e.type === type)
        .map((entry) => ({ entry, score: getNormalizedScore(entry) }))
        .sort(
          (a, b) =>
            (b.score ?? -1) - (a.score ?? -1) ||
            (b.entry.isFavorite ? 1 : 0) - (a.entry.isFavorite ? 1 : 0) ||
            b.entry.dateWatched - a.entry.dateWatched
        );
      if (subset.length === 0) return null;
      return { type, count: subset.length, winner: subset[0].entry, score: subset[0].score };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  // Head vs Heart splits (requires Head & Heart ratings)
  const hhEntries = yearEntries.filter(isHeadHeartEntry);
  let biggestHeadOverHeart: { entry: HeadHeartEntry; gap: number } | null = null;
  let biggestHeartOverHead: { entry: HeadHeartEntry; gap: number } | null = null;
  for (const e of hhEntries) {
    const headMinusHeart = e.headRating - e.heartRating;
    if (headMinusHeart > 0 && (!biggestHeadOverHeart || headMinusHeart > biggestHeadOverHeart.gap)) {
      biggestHeadOverHeart = { entry: e, gap: headMinusHeart };
    }
    const heartMinusHead = e.heartRating - e.headRating;
    if (heartMinusHead > 0 && (!biggestHeartOverHead || heartMinusHead > biggestHeartOverHead.gap)) {
      biggestHeartOverHead = { entry: e, gap: heartMinusHead };
    }
  }

  // Biggest rewatch / reread glow-up (score increased compared to an earlier relog)
  let biggestGlowUp: {
    entry: MediaEntry;
    bothStars: boolean;
    previousScore: number;
    currentScore: number;
    delta: number;
  } | null = null;
  for (const e of yearEntries) {
    if (!e.relogs || e.relogs.length === 0) continue;
    const curScore = getNormalizedScore(e);
    if (curScore === null) continue;
    for (const r of e.relogs) {
      if (r.date >= e.dateWatched) continue;
      const prevScore = getNormalizedScore({
        ...e,
        headRating: r.headRating,
        heartRating: r.heartRating,
        rating: r.rating,
        ratingSystem: r.ratingSystem,
      });
      if (prevScore === null) continue;
      const delta = curScore - prevScore;
      if (delta > 0 && (!biggestGlowUp || delta > biggestGlowUp.delta)) {
        biggestGlowUp = { entry: e, bothStars: e.ratingSystem === "stars_5" && r.ratingSystem === "stars_5", previousScore: prevScore, currentScore: curScore, delta };
      }
    }
  }

  // Top creators & top tags in this year
  const creatorCounts = new Map<string, number>();
  const tagCounts = new Map<string, number>();
  for (const e of yearEntries) {
    const c = e.creator?.trim();
    if (c) creatorCounts.set(c, (creatorCounts.get(c) ?? 0) + 1);
    for (const t of e.tags ?? []) {
      tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
    }
  }
  const topCreators = [...creatorCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([name, count]) => ({ name, count }));
  const topTags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([tag, count]) => ({ tag, count }));

  const headDeltaVsAllTime =
    yearStats.hhEntries.length > 0 && allTimeStats.hhEntries.length > 0
      ? yearStats.averageHead - allTimeStats.averageHead
      : null;
  const heartDeltaVsAllTime =
    yearStats.hhEntries.length > 0 && allTimeStats.hhEntries.length > 0
      ? yearStats.averageHeart - allTimeStats.averageHeart
      : null;

  return {
    year,
    entries: yearEntries,
    stats: yearStats,
    totalLogEvents,
    uniqueCount: yearEntries.length,
    reexperienceCount,
    activeDays: activeDayKeys.size,
    monthCounts,
    busiestMonth,
    longestWeekStreak,
    podium,
    biggestHeadOverHeart,
    biggestHeartOverHead,
    biggestGlowUp,
    topCreators,
    topTags,
    headDeltaVsAllTime,
    heartDeltaVsAllTime,
  };
}

/**
 * Resizes an uploaded image file to a square-bounded JPEG data URL + Blob for avatar uploads.
 */
export function resizeAvatarFile(
  file: File,
  maxSize = 256
): Promise<{ blob: Blob; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file"));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable"));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        canvas.toBlob(
          (blob) => {
            if (!blob) reject(new Error("Failed to encode image"));
            else resolve({ blob, dataUrl });
          },
          "image/jpeg",
          0.85
        );
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
