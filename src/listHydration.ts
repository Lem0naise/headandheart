import type {
  AppMode,
  HydratedList,
  HydratedListItem,
  MediaType,
  RatingSystem,
  WorkspaceData,
} from "./types";

/** Membership/list rows from `api.lists.getListsStructure` (no journal fields). */
export interface ListStructureItem {
  listItemId: HydratedListItem["listItemId"];
  listId: HydratedListItem["listId"];
  itemId: string;
  itemStatus: AppMode;
  position: number;
  note?: string;
  addedAt: number;
}

export interface ListStructure {
  visibility?: HydratedList["visibility"];
  showUsername?: HydratedList["showUsername"];
  _id: HydratedList["_id"];
  name: string;
  description?: string;
  isRanked: boolean;
  createdAt: number;
  updatedAt: number;
  items: ListStructureItem[];
}

type ResolvedWorkspaceItem = {
  status: AppMode;
  title: string;
  type: MediaType;
  creator?: string;
  posterUrl?: string;
  activityDate: number;
  headRating?: number;
  heartRating?: number;
  rating?: number;
  ratingSystem?: RatingSystem;
};

/** Drops undefined fields the same way Convex query serialization does. */
function compactUndefined<T extends object>(value: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry !== undefined) out[key] = entry;
  }
  return out as T;
}

/**
 * Hydrates list memberships from a list structure plus the already-loaded
 * workspace, mirroring the server's `getLists` projection. Missing/orphan
 * memberships (including items deleted or owned by someone else) are dropped.
 */
export function hydrateListsFromWorkspace(
  structure: ListStructure[],
  workspace: WorkspaceData | null | undefined
): HydratedList[] {
  if (!workspace) return [];

  const itemMap = new Map<string, ResolvedWorkspaceItem>();
  for (const entry of workspace.library) {
    itemMap.set(entry._id, {
      status: "library",
      title: entry.title,
      type: entry.type,
      creator: entry.creator,
      posterUrl: entry.posterUrl,
      activityDate: entry.dateWatched,
      headRating: entry.headRating,
      heartRating: entry.heartRating,
      rating: entry.rating,
      ratingSystem: entry.ratingSystem,
    });
  }
  for (const item of workspace.currently) {
    itemMap.set(item._id, {
      status: "currently",
      title: item.title,
      type: item.type,
      creator: item.creator,
      posterUrl: item.posterUrl,
      activityDate: item.dateStarted,
    });
  }
  for (const item of workspace.wishlist) {
    itemMap.set(item._id, {
      status: "wishlist",
      title: item.title,
      type: item.type,
      creator: item.creator,
      posterUrl: item.posterUrl,
      activityDate: item.dateAdded,
    });
  }
  for (const item of workspace.dnf ?? []) {
    itemMap.set(item._id, {
      status: "dnf",
      title: item.title,
      type: item.type,
      creator: item.creator,
      posterUrl: item.posterUrl,
      activityDate: item.dateDropped,
    });
  }

  return structure.map((list) => {
    const items = list.items
      .map((membership): HydratedListItem | null => {
        const resolved = itemMap.get(membership.itemId);
        if (!resolved) return null;
        return compactUndefined({
          listItemId: membership.listItemId,
          listId: membership.listId,
          itemId: membership.itemId,
          itemStatus: resolved.status,
          position: membership.position,
          note: membership.note,
          addedAt: membership.addedAt,
          title: resolved.title,
          type: resolved.type,
          creator: resolved.creator,
          posterUrl: resolved.posterUrl,
          activityDate: resolved.activityDate,
          headRating: resolved.headRating,
          heartRating: resolved.heartRating,
          rating: resolved.rating,
          ratingSystem: resolved.ratingSystem,
        });
      })
      .filter((item): item is HydratedListItem => item !== null);

    return compactUndefined({
      _id: list._id,
      name: list.name,
      description: list.description,
      isRanked: list.isRanked,
      visibility: list.visibility ?? "private",
      showUsername: list.showUsername ?? true,
      createdAt: list.createdAt,
      updatedAt: list.updatedAt,
      items,
    });
  });
}
