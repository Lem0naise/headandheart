export type CompareMediaType = "movie" | "book" | "tvshow" | "videogame" | "boardgame";
export type CompareRatingSystem = "head_heart" | "stars_5" | "thumbs" | "none" | "score_10";

export interface CompareEntryInput {
  catalogId?: string;
  title: string;
  type: CompareMediaType;
  headRating?: number;
  heartRating?: number;
  rating?: number;
  ratingSystem?: CompareRatingSystem;
  dateWatched: number;
  creator?: string;
  posterUrl?: string;
  isFavorite?: boolean;
}

export interface CompareTitle {
  title: string;
  type: CompareMediaType;
  creator?: string;
  posterUrl?: string;
  viewerScore: number | null;
  friendScore: number | null;
  viewerHead?: number;
  viewerHeart?: number;
  friendHead?: number;
  friendHeart?: number;
  delta: number | null;
  isFavoriteByViewer: boolean;
  isFavoriteByFriend: boolean;
  latestDate: number;
}

export interface CompareRecommendation {
  title: string;
  type: CompareMediaType;
  creator?: string;
  posterUrl?: string;
  friendScore: number;
  friendHead?: number;
  friendHeart?: number;
}

export interface CompareResult {
  sharedCount: number;
  viewerCount: number;
  friendCount: number;
  onlyViewerCount: number;
  onlyFriendCount: number;
  unionCount: number;
  overlapPercent: number;
  sharedRatedCount: number;
  tasteMatchPercent: number | null;
  averageViewerScore: number | null;
  averageFriendScore: number | null;
  averageAbsDelta: number | null;
  disagreements: CompareTitle[];
  agreements: CompareTitle[];
  sharedFavorites: CompareTitle[];
  recommendations: CompareRecommendation[];
  sharedTypeCounts: { type: CompareMediaType; count: number }[];
}

export function normalizeCompareTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

function entryKey(
  entry: Pick<CompareEntryInput, "type" | "title" | "catalogId">
): string {
  // A verified catalog reference is the strongest identity: linked entries match
  // only by their catalogId, so two different remakes with the same title never
  // merge, while entries without a catalogId keep the title + type fallback.
  if (entry.catalogId) {
    return `catalog:${entry.catalogId}`;
  }
  return `${entry.type}|${normalizeCompareTitle(entry.title)}`;
}

export function scoreOnFive(entry: CompareEntryInput): number | null {
  const sys =
    entry.ratingSystem ??
    (entry.headRating != null && entry.heartRating != null ? "head_heart" : undefined);
  if (sys === "head_heart" && entry.headRating != null && entry.heartRating != null) {
    return (entry.headRating + entry.heartRating) / 2;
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
    return (entry.headRating + entry.heartRating) / 2;
  }
  return null;
}

function dedupeLatest(entries: CompareEntryInput[]): Map<string, CompareEntryInput> {
  const map = new Map<string, CompareEntryInput>();
  for (const entry of entries) {
    const key = entryKey(entry);
    const existing = map.get(key);
    if (!existing || entry.dateWatched >= existing.dateWatched) {
      map.set(key, entry);
    }
  }
  return map;
}

function toCompareTitle(
  viewer: CompareEntryInput | undefined,
  friend: CompareEntryInput | undefined
): CompareTitle {
  const base = (viewer ?? friend)!;
  const viewerScore = viewer ? scoreOnFive(viewer) : null;
  const friendScore = friend ? scoreOnFive(friend) : null;
  return {
    title: base.title,
    type: base.type,
    creator: viewer?.creator ?? friend?.creator,
    posterUrl: viewer?.posterUrl ?? friend?.posterUrl,
    viewerScore,
    friendScore,
    viewerHead: viewer?.headRating,
    viewerHeart: viewer?.heartRating,
    friendHead: friend?.headRating,
    friendHeart: friend?.heartRating,
    delta:
      viewerScore !== null && friendScore !== null ? viewerScore - friendScore : null,
    isFavoriteByViewer: Boolean(viewer?.isFavorite),
    isFavoriteByFriend: Boolean(friend?.isFavorite),
    latestDate: Math.max(viewer?.dateWatched ?? 0, friend?.dateWatched ?? 0),
  };
}

export function buildFriendComparison(
  viewerEntries: CompareEntryInput[],
  friendEntries: CompareEntryInput[]
): CompareResult {
  const viewerMap = dedupeLatest(viewerEntries);
  const friendMap = dedupeLatest(friendEntries);

  const sharedKeys: string[] = [];
  let onlyViewerCount = 0;
  let onlyFriendCount = 0;

  for (const key of viewerMap.keys()) {
    if (friendMap.has(key)) sharedKeys.push(key);
    else onlyViewerCount++;
  }
  for (const key of friendMap.keys()) {
    if (!viewerMap.has(key)) onlyFriendCount++;
  }

  const shared = sharedKeys.map((key) =>
    toCompareTitle(viewerMap.get(key), friendMap.get(key))
  );
  const ratedShared = shared.filter(
    (item) => item.viewerScore !== null && item.friendScore !== null
  );

  let averageViewerScore: number | null = null;
  let averageFriendScore: number | null = null;
  let averageAbsDelta: number | null = null;
  let tasteMatchPercent: number | null = null;

  if (ratedShared.length > 0) {
    const viewerSum = ratedShared.reduce((sum, item) => sum + (item.viewerScore ?? 0), 0);
    const friendSum = ratedShared.reduce((sum, item) => sum + (item.friendScore ?? 0), 0);
    const deltaSum = ratedShared.reduce(
      (sum, item) => sum + Math.abs(item.delta ?? 0),
      0
    );
    averageViewerScore = viewerSum / ratedShared.length;
    averageFriendScore = friendSum / ratedShared.length;
    averageAbsDelta = deltaSum / ratedShared.length;
    tasteMatchPercent = Math.round(
      Math.max(0, Math.min(100, 100 - (averageAbsDelta / 5) * 100))
    );
  }

  const byAbsDeltaDesc = [...ratedShared].sort(
    (a, b) =>
      Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0) ||
      b.latestDate - a.latestDate ||
      a.title.localeCompare(b.title)
  );
  const disagreements = byAbsDeltaDesc
    .filter((item) => Math.abs(item.delta ?? 0) > 0.001)
    .slice(0, 3);

  const byAbsDeltaAsc = [...ratedShared].sort(
    (a, b) =>
      Math.abs(a.delta ?? 0) - Math.abs(b.delta ?? 0) ||
      b.latestDate - a.latestDate ||
      a.title.localeCompare(b.title)
  );
  const agreements = byAbsDeltaAsc.slice(0, 3);

  const sharedFavorites = shared
    .filter((item) => item.isFavoriteByViewer && item.isFavoriteByFriend)
    .sort((a, b) => b.latestDate - a.latestDate)
    .slice(0, 3);

  const recommendations: CompareRecommendation[] = [];
  for (const [key, entry] of friendMap) {
    if (viewerMap.has(key)) continue;
    const score = scoreOnFive(entry);
    if (score === null || score < 4) continue;
    recommendations.push({
      title: entry.title,
      type: entry.type,
      creator: entry.creator,
      posterUrl: entry.posterUrl,
      friendScore: score,
      friendHead: entry.headRating,
      friendHeart: entry.heartRating,
    });
  }
  recommendations.sort(
    (a, b) => b.friendScore - a.friendScore || a.title.localeCompare(b.title)
  );

  const typeCounts = new Map<CompareMediaType, number>();
  for (const item of shared) {
    typeCounts.set(item.type, (typeCounts.get(item.type) ?? 0) + 1);
  }
  const sharedTypeCounts = [...typeCounts.entries()]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count);

  const unionCount = shared.length + onlyViewerCount + onlyFriendCount;
  return {
    sharedCount: shared.length,
    viewerCount: viewerMap.size,
    friendCount: friendMap.size,
    onlyViewerCount,
    onlyFriendCount,
    unionCount,
    overlapPercent: unionCount > 0 ? Math.round((shared.length / unionCount) * 100) : 0,
    sharedRatedCount: ratedShared.length,
    tasteMatchPercent,
    averageViewerScore,
    averageFriendScore,
    averageAbsDelta,
    disagreements,
    agreements,
    sharedFavorites,
    recommendations: recommendations.slice(0, 3),
    sharedTypeCounts,
  };
}
