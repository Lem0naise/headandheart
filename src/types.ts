import { Id } from "../convex/_generated/dataModel";

export type MediaType = "movie" | "book" | "tvshow" | "videogame" | "boardgame";

export type RatingSystem = "head_heart" | "stars_5" | "score_10" | "thumbs" | "none";

export interface UserSettings {
  ratingSystem: RatingSystem;
}

export interface MediaEntry {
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
  posterUrl?: string;
}

export interface WishlistItem {
  _id: Id<"wishlistItems">;
  title: string;
  type: MediaType;
  dateAdded: number;
  startedAt?: number;
  creator?: string;
  notes?: string;
  posterUrl?: string;
}

export interface CurrentlyItem {
  _id: Id<"currentlyItems">;
  title: string;
  type: MediaType;
  dateStarted: number;
  wishlistedAt?: number;
  progress: number;
  creator?: string;
  notes?: string;
  totalPages?: number;
  totalEpisodes?: number;
  currentSeason?: number;
  currentEpisode?: number;
  posterUrl?: string;
}

export type SortOption =
  | "dateNewest"
  | "dateOldest"
  | "alphaAZ"
  | "alphaZA"
  | "rating"
  | "ratingAscending";

export type AppMode = "library" | "currently" | "wishlist";
export type StatusFilter = "all" | AppMode;

export type UnifiedMedia =
  | (MediaEntry & { status: "library"; activityDate: number })
  | (CurrentlyItem & { status: "currently"; activityDate: number })
  | (WishlistItem & { status: "wishlist"; activityDate: number });

export interface WorkspaceData {
  userId: string;
  library: MediaEntry[];
  currently: CurrentlyItem[];
  wishlist: WishlistItem[];
  settings: UserSettings;
}

/**
 * Computes a normalized 0–5 numeric score for sorting and color-coding any rated MediaEntry.
 * Returns null if the entry has no rating.
 */
export function getNormalizedScore(entry: MediaEntry, headWeight = 50): number | null {
  const sys = entry.ratingSystem ?? (entry.headRating != null && entry.heartRating != null ? "head_heart" : undefined);
  if (sys === "head_heart" && entry.headRating != null && entry.heartRating != null) {
    return (entry.headRating * headWeight + entry.heartRating * (100 - headWeight)) / 100;
  }
  if (sys === "stars_5" && entry.rating != null) {
    return entry.rating;
  }
  if (sys === "score_10" && entry.rating != null) {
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
