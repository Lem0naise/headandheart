import { v } from "convex/values";

export type ActiveRatingSystem = "head_heart" | "stars_5" | "thumbs" | "none";
export type StoredRatingSystem = ActiveRatingSystem | "score_10";

/** Validator for active rating systems accepted by mutations. */
export const activeRatingSystemValidator = v.union(
  v.literal("head_heart"),
  v.literal("stars_5"),
  v.literal("thumbs"),
  v.literal("none")
);

/**
 * Converts a legacy 1-10 score to a half-star 0.5-5 rating.
 * Exact 1-to-1 mapping: 1 -> 0.5, 2 -> 1, ..., 9 -> 4.5, 10 -> 5.
 */
export function convertLegacyScore10ToStars(score: number): number {
  const clamped = Math.max(1, Math.min(10, Math.round(score)));
  return clamped / 2;
}

/** Normalizes a stored userSettings rating system (migrating legacy score_10 -> stars_5). */
export function normalizeSettingsRatingSystem(
  sys?: StoredRatingSystem
): ActiveRatingSystem {
  if (!sys) return "head_heart";
  if (sys === "score_10") return "stars_5";
  return sys;
}

/** Normalizes a stored entry/relog rating pair (migrating legacy score_10 -> stars_5 and snapping legacy stars_5). */
export function normalizeStoredRating(
  rating?: number,
  ratingSystem?: StoredRatingSystem
): { rating?: number; ratingSystem?: ActiveRatingSystem } {
  if (ratingSystem === "score_10") {
    if (rating !== undefined && Number.isFinite(rating)) {
      return {
        rating: convertLegacyScore10ToStars(rating),
        ratingSystem: "stars_5",
      };
    }
    return {
      rating: undefined,
      ratingSystem: "stars_5",
    };
  }
  if (ratingSystem === "stars_5") {
    if (rating !== undefined && Number.isFinite(rating) && rating > 0) {
      const snapped = Math.max(0.5, Math.min(5, Math.round(rating * 2) / 2));
      return { rating: snapped, ratingSystem: "stars_5" };
    }
    return { rating: undefined, ratingSystem: "stars_5" };
  }
  return { rating, ratingSystem };
}

export interface StoredRelog {
  id: string;
  date: number;
  headRating?: number;
  heartRating?: number;
  rating?: number;
  ratingSystem?: StoredRatingSystem;
  notes?: string;
  notesSpoiler?: boolean;
}

export interface NormalizedRelog {
  id: string;
  date: number;
  headRating?: number;
  heartRating?: number;
  rating?: number;
  ratingSystem?: ActiveRatingSystem;
  notes?: string;
  notesSpoiler?: boolean;
}

/** Normalizes legacy score_10 ratings on a media entry and its relogs on read. */
export function normalizeMediaEntryRating<
  T extends {
    rating?: number;
    ratingSystem?: StoredRatingSystem;
    relogs?: StoredRelog[];
  },
>(
  entry: T
): Omit<T, "rating" | "ratingSystem" | "relogs"> & {
  rating?: number;
  ratingSystem?: ActiveRatingSystem;
  relogs?: NormalizedRelog[];
} {
  const normalized = normalizeStoredRating(entry.rating, entry.ratingSystem);
  const relogs = entry.relogs?.map((r) => {
    const nr = normalizeStoredRating(r.rating, r.ratingSystem);
    return {
      ...r,
      rating: nr.rating,
      ratingSystem: nr.ratingSystem,
    };
  });
  return {
    ...entry,
    rating: normalized.rating,
    ratingSystem: normalized.ratingSystem,
    relogs,
  };
}

/** Validates rating fields before persisting to Convex. */
export function validateRatings(args: {
  headRating?: number;
  heartRating?: number;
  rating?: number;
  ratingSystem?: ActiveRatingSystem;
}) {
  if (
    (args.headRating !== undefined || args.heartRating !== undefined) &&
    args.ratingSystem !== undefined &&
    args.ratingSystem !== "head_heart"
  ) {
    throw new Error("Head and Heart ratings can only be used with the head_heart rating system");
  }
  if (
    args.headRating !== undefined &&
    (!Number.isInteger(args.headRating) || args.headRating < 0 || args.headRating > 5)
  ) {
    throw new Error("Head rating must be an integer between 0 and 5");
  }
  if (
    args.heartRating !== undefined &&
    (!Number.isInteger(args.heartRating) || args.heartRating < 0 || args.heartRating > 5)
  ) {
    throw new Error("Heart rating must be an integer between 0 and 5");
  }
  if (args.rating !== undefined) {
    if (!Number.isFinite(args.rating)) {
      throw new Error("Rating must be a finite number");
    }
    if (args.ratingSystem === "stars_5") {
      if (
        args.rating < 0.5 ||
        args.rating > 5 ||
        !Number.isInteger(args.rating * 2)
      ) {
        throw new Error("Star rating must be between 0.5 and 5 in 0.5-star increments");
      }
    } else if (args.ratingSystem === "thumbs") {
      if (args.rating !== 0 && args.rating !== 1) {
        throw new Error("Thumbs rating must be 0 or 1");
      }
    } else {
      throw new Error("Rating requires a valid single-axis rating system (stars_5 or thumbs)");
    }
  }
}
