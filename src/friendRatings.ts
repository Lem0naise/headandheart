export interface FriendRatingRow {
  displayName: string;
  username?: string;
  avatarUrl?: string;
  headRating?: number;
  heartRating?: number;
  rating?: number;
  ratingSystem?: "head_heart" | "stars_5" | "thumbs" | "none";
  score: number;
}

export interface ViewerRatingRef {
  headRating?: number;
  heartRating?: number;
  score: number | null;
}

/**
 * Measures how differently a friend rated a title compared to the viewer.
 * Both 2D Head & Heart ratings use the normalized Euclidean distance so the
 * result stays on the same 0–5 scale as a 1D score difference and captures
 * off-diagonal disagreement (e.g. Head 5 / Heart 1 vs Head 1 / Heart 5).
 * Returns null when the viewer has not rated the title.
 */
export function computeRatingDifference(
  friend: FriendRatingRow,
  viewer: ViewerRatingRef | null | undefined
): number | null {
  if (!viewer || viewer.score === null) return null;
  if (
    friend.headRating != null &&
    friend.heartRating != null &&
    viewer.headRating != null &&
    viewer.heartRating != null
  ) {
    return (
      Math.hypot(
        friend.headRating - viewer.headRating,
        friend.heartRating - viewer.heartRating
      ) / Math.SQRT2
    );
  }
  return Math.abs(friend.score - viewer.score);
}

function compareNames(
  a: Pick<FriendRatingRow, "displayName" | "username">,
  b: Pick<FriendRatingRow, "displayName" | "username">
): number {
  return (
    a.displayName.localeCompare(b.displayName) ||
    (a.username ?? "").localeCompare(b.username ?? "")
  );
}

/**
 * Returns a new array of friends ordered by how differently they rated the
 * title compared to the viewer (most different first). Falls back to highest
 * friend score when the viewer has not rated the title.
 */
export function sortFriendsByRatingDifference<T extends FriendRatingRow>(
  friends: readonly T[],
  viewer: ViewerRatingRef | null | undefined
): T[] {
  const sorted = [...friends];
  if (!viewer || viewer.score === null) {
    sorted.sort(
      (a, b) =>
        b.score - a.score ||
        compareNames(a, b)
    );
    return sorted;
  }
  sorted.sort((a, b) => {
    const diffA = computeRatingDifference(a, viewer) ?? -Infinity;
    const diffB = computeRatingDifference(b, viewer) ?? -Infinity;
    return diffB - diffA || compareNames(a, b);
  });
  return sorted;
}
