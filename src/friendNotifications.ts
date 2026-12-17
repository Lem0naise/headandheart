/**
 * Friend notification dot: unseen friend activity + pending incoming requests.
 *
 * UX rules:
 * - Pending incoming friend requests always show the dot until they are accepted
 *   or declined. They need an action, so merely looking at them does not clear it.
 * - Friend activity shows the dot when the feed contains an event the user has not
 *   seen yet. Activity counts as seen when the feed is shown on screen: the Friends
 *   page (all viewports) or the desktop Journal sidebar.
 * - Seen state is stored per signed-in user in localStorage as the opaque feed event
 *   IDs already viewed (capped), so it survives reloads and syncs across tabs. Event
 *   IDs are stable per event, so a new event re-raises the dot even when older events
 *   fall out of the feed.
 */

export const FRIEND_ACTIVITY_SEEN_KEY_PREFIX = "headandheart_friend_activity_seen_v1:";
/** Upper bound on remembered event IDs; the feed itself returns at most 8 events. */
export const MAX_SEEN_ACTIVITY_IDS = 64;

export function friendActivitySeenKey(userId: string): string {
  return `${FRIEND_ACTIVITY_SEEN_KEY_PREFIX}${userId}`;
}

/** Parses stored seen IDs, tolerating missing or corrupt values. `null` = never viewed. */
export function parseSeenActivityIds(raw: string | null | undefined): string[] | null {
  if (raw == null || raw === "") return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((id): id is string => typeof id === "string" && id.length > 0);
  } catch {
    return null;
  }
}

/** IDs in the current feed that the user has not seen yet. */
export function getUnseenActivityIds(
  activityIds: readonly string[],
  seenIds: readonly string[] | null
): string[] {
  if (activityIds.length === 0) return [];
  const seen = new Set(seenIds ?? []);
  return activityIds.filter((id) => !seen.has(id));
}

export function hasUnseenActivity(
  activityIds: readonly string[],
  seenIds: readonly string[] | null
): boolean {
  return getUnseenActivityIds(activityIds, seenIds).length > 0;
}

/**
 * Records the current feed as seen. Newest-viewed IDs come first and the list is
 * capped so storage stays bounded. Returns the same array when nothing changes.
 */
export function mergeSeenActivityIds(
  seenIds: readonly string[] | null,
  activityIds: readonly string[],
  cap = MAX_SEEN_ACTIVITY_IDS
): string[] {
  const limit = Math.max(0, Math.floor(cap));
  const previous = seenIds ?? [];
  if (seenIds && activityIds.every((id) => previous.includes(id))) return seenIds as string[];
  if (limit === 0) return [];
  const merged: string[] = [];
  const added = new Set<string>();
  for (const id of [...activityIds, ...previous]) {
    if (added.has(id)) continue;
    added.add(id);
    merged.push(id);
    if (merged.length >= limit) break;
  }
  return merged;
}

export interface FriendNotificationState {
  incomingRequestCount: number;
  unseenActivityCount: number;
  showDot: boolean;
  label: string | null;
}

/** Combines pending requests and unseen activity into the dot state + an accessible label. */
export function getFriendNotificationState({
  incomingRequestCount,
  activityIds,
  seenIds,
}: {
  incomingRequestCount: number;
  activityIds: readonly string[];
  seenIds: readonly string[] | null;
}): FriendNotificationState {
  const requests = Math.max(0, Math.floor(incomingRequestCount || 0));
  const unseenActivityCount = getUnseenActivityIds(activityIds, seenIds).length;
  const parts: string[] = [];
  if (requests > 0) parts.push(`${requests} pending friend request${requests === 1 ? "" : "s"}`);
  if (unseenActivityCount > 0) parts.push("new friend activity");
  return {
    incomingRequestCount: requests,
    unseenActivityCount,
    showDot: parts.length > 0,
    label: parts.length > 0 ? parts.join(", ") : null,
  };
}

/* ---------- localStorage-backed store (shared by every subscriber in the app) ---------- */

type StorageLike = Pick<Storage, "getItem" | "setItem">;

const listeners = new Set<() => void>();
const snapshotCache = new Map<string, { raw: string | null; ids: string[] | null }>();

function getStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Stable snapshot for `useSyncExternalStore`: same array identity until storage changes. */
export function readSeenActivityIds(userId: string, storage: StorageLike | null = getStorage()): string[] | null {
  const key = friendActivitySeenKey(userId);
  let raw: string | null = null;
  try {
    raw = storage?.getItem(key) ?? null;
  } catch {
    raw = null;
  }
  const cached = snapshotCache.get(key);
  if (cached && cached.raw === raw) return cached.ids;
  const ids = parseSeenActivityIds(raw);
  snapshotCache.set(key, { raw, ids });
  return ids;
}

/** Marks the given feed events as seen for `userId`; no-op when already seen. */
export function markFriendActivitySeen(
  userId: string,
  activityIds: readonly string[],
  storage: StorageLike | null = getStorage()
): void {
  if (!storage || activityIds.length === 0) return;
  const current = readSeenActivityIds(userId, storage);
  const next = mergeSeenActivityIds(current, activityIds);
  if (next === current) return;
  try {
    storage.setItem(friendActivitySeenKey(userId), JSON.stringify(next));
  } catch {
    /* storage full or unavailable: dot simply stays until next successful write */
    return;
  }
  listeners.forEach((listener) => listener());
}

export function subscribeSeenActivity(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(FRIEND_ACTIVITY_SEEN_KEY_PREFIX)) listener();
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}
