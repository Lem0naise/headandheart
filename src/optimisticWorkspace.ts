import type { OptimisticLocalStore } from "convex/browser";
import type { FunctionReturnType } from "convex/server";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";

type Workspace = NonNullable<FunctionReturnType<typeof api.mediaEntries.getWorkspaceData>>;

function readWorkspace(localStore: OptimisticLocalStore): Workspace | undefined {
  return localStore.getQuery(api.mediaEntries.getWorkspaceData, {}) ?? undefined;
}

function writeWorkspace(localStore: OptimisticLocalStore, workspace: Workspace) {
  localStore.setQuery(api.mediaEntries.getWorkspaceData, {}, workspace as never);
}

function patchWorkspace(
  localStore: OptimisticLocalStore,
  updater: (workspace: Workspace) => Workspace
) {
  const workspace = readWorkspace(localStore);
  if (!workspace) return;
  writeWorkspace(localStore, updater(workspace));
}

/** Apply a partial field patch to items in one workspace collection. */
function patchCollectionItem<T extends { _id: string }>(
  items: T[],
  id: string,
  args: Record<string, unknown>
): T[] {
  return items.map((item) => {
    if (item._id !== id) return item;
    const next: Record<string, unknown> = { ...item };
    const ratingSystemArg = args.ratingSystem as string | undefined;
    const clearRatingArg = args.clearRating === true || ratingSystemArg === "none";
    const ratingModeHandled = clearRatingArg || ratingSystemArg !== undefined;
    if (clearRatingArg) {
      delete next.headRating;
      delete next.heartRating;
      delete next.rating;
      delete next.ratingSystem;
    } else if (ratingSystemArg === "head_heart") {
      next.ratingSystem = "head_heart";
      next.headRating = args.headRating;
      next.heartRating = args.heartRating;
      delete next.rating;
    } else if (ratingSystemArg !== undefined) {
      next.ratingSystem = ratingSystemArg;
      next.rating = args.rating;
      delete next.headRating;
      delete next.heartRating;
    }
    for (const [key, value] of Object.entries(args)) {
      if (value === undefined) continue;
      if (ratingModeHandled && (key === "headRating" || key === "heartRating" || key === "rating" || key === "ratingSystem")) {
        continue;
      }
      if (key === "clearRating" || key === "id" || key === "notesSpoiler" || key === "isFavorite") {
        if (key === "notesSpoiler") next.notesSpoiler = value ? true : undefined;
        else if (key === "isFavorite") {
          next.isFavorite = value ? true : undefined;
          next.favoritedAt = value ? Date.now() : undefined;
        }
      } else if (key === "catalogId" || key === "releaseYear") {
        next[key] = value === null ? undefined : value;
      } else {
        next[key] = value;
      }
    }
    return next as T;
  });
}

export function optimisticPromoteToCurrently(
  localStore: OptimisticLocalStore,
  args: { wishlistItemId: string }
) {
  patchWorkspace(localStore, (workspace) => {
    const item = workspace.wishlist.find((row) => row._id === args.wishlistItemId);
    if (!item) return workspace;
    const now = Date.now();
    const moved = {
      _id: `optimistic-currently-${item._id}`,
      _creationTime: now,
      title: item.title,
      type: item.type,
      dateStarted: now,
      wishlistedAt: item.dateAdded,
      progress: 0,
      creator: item.creator,
      notes: item.notes,
      notesSpoiler: item.notesSpoiler,
      releaseYear: item.releaseYear,
      posterUrl: item.posterUrl,
      tags: item.tags,
      catalogId: item.catalogId,
      startedAt: item.startedAt,
    };
    return {
      ...workspace,
      wishlist: workspace.wishlist.filter((row) => row._id !== args.wishlistItemId),
      currently: [moved as never, ...workspace.currently],
    };
  });
}

export function optimisticResumeDnf(
  localStore: OptimisticLocalStore,
  args: { dnfItemId: string }
) {
  patchWorkspace(localStore, (workspace) => {
    const item = (workspace.dnf ?? []).find((row) => row._id === args.dnfItemId);
    if (!item) return workspace;
    const now = Date.now();
    const moved = {
      _id: `optimistic-currently-${item._id}`,
      _creationTime: now,
      title: item.title,
      type: item.type,
      dateStarted: now,
      wishlistedAt: item.wishlistedAt,
      progress: item.progress ?? 0,
      creator: item.creator,
      notes: item.notes,
      notesSpoiler: item.notesSpoiler,
      releaseYear: item.releaseYear,
      totalPages: item.totalPages,
      totalEpisodes: item.totalEpisodes,
      currentSeason: item.currentSeason,
      currentEpisode: item.currentEpisode,
      posterUrl: item.posterUrl,
      tags: item.tags,
      catalogId: item.catalogId,
    };
    return {
      ...workspace,
      dnf: (workspace.dnf ?? []).filter((row) => row._id !== args.dnfItemId),
      currently: [moved as never, ...workspace.currently],
    };
  });
}

export function optimisticDeleteFromWorkspace(
  localStore: OptimisticLocalStore,
  status: "library" | "currently" | "wishlist" | "dnf",
  id: string
) {
  patchWorkspace(localStore, (workspace) => {
    if (status === "library") {
      return { ...workspace, library: workspace.library.filter((row) => row._id !== id) };
    }
    if (status === "currently") {
      return { ...workspace, currently: workspace.currently.filter((row) => row._id !== id) };
    }
    if (status === "wishlist") {
      return { ...workspace, wishlist: workspace.wishlist.filter((row) => row._id !== id) };
    }
    return { ...workspace, dnf: (workspace.dnf ?? []).filter((row) => row._id !== id) };
  });
}

export function optimisticToggleFavorite(
  localStore: OptimisticLocalStore,
  args: { id: string }
) {
  patchWorkspace(localStore, (workspace) => ({
    ...workspace,
    library: workspace.library.map((item) => {
      if (item._id !== args.id) return item;
      const nextFavorite = !item.isFavorite;
      return {
        ...item,
        isFavorite: nextFavorite ? true : undefined,
        favoritedAt: nextFavorite ? Date.now() : undefined,
      };
    }),
  }));
}

export function optimisticUpdateMediaEntry(
  localStore: OptimisticLocalStore,
  args: Record<string, unknown> & { id: string }
) {
  patchWorkspace(localStore, (workspace) => ({
    ...workspace,
    library: patchCollectionItem(workspace.library, args.id, args),
  }));
}

export function optimisticUpdateCurrentlyItem(
  localStore: OptimisticLocalStore,
  args: Record<string, unknown> & { id: string }
) {
  patchWorkspace(localStore, (workspace) => ({
    ...workspace,
    currently: patchCollectionItem(workspace.currently, args.id, args),
  }));
}

export function optimisticUpdateWishlistItem(
  localStore: OptimisticLocalStore,
  args: Record<string, unknown> & { id: string }
) {
  patchWorkspace(localStore, (workspace) => ({
    ...workspace,
    wishlist: patchCollectionItem(workspace.wishlist, args.id, args),
  }));
}

export function optimisticUpdateDnfItem(
  localStore: OptimisticLocalStore,
  args: Record<string, unknown> & { id: string }
) {
  patchWorkspace(localStore, (workspace) => ({
    ...workspace,
    dnf: patchCollectionItem(workspace.dnf ?? [], args.id, args),
  }));
}

export function optimisticAddMediaEntry(
  localStore: OptimisticLocalStore,
  args: Record<string, unknown> & { dateWatched: number; title: string; type: Workspace["library"][number]["type"] }
) {
  patchWorkspace(localStore, (workspace) => {
    const now = Date.now();
    const item = {
      _id: `optimistic-library-${now}`,
      _creationTime: now,
      title: args.title,
      type: args.type,
      dateWatched: args.dateWatched,
      headRating: args.headRating,
      heartRating: args.heartRating,
      rating: args.rating,
      ratingSystem: args.ratingSystem,
      creator: args.creator,
      notes: args.notes,
      notesSpoiler: args.notesSpoiler === true ? true : undefined,
      releaseYear: args.releaseYear,
      posterUrl: args.posterUrl,
      isFavorite: args.isFavorite === true ? true : undefined,
      tags: args.tags,
      catalogId: args.catalogId,
    };
    return { ...workspace, library: [item as never, ...workspace.library] };
  });
}

export function optimisticAddWishlistItem(
  localStore: OptimisticLocalStore,
  args: Record<string, unknown> & { dateAdded: number; title: string; type: Workspace["wishlist"][number]["type"] }
) {
  patchWorkspace(localStore, (workspace) => {
    const now = Date.now();
    const item = {
      _id: `optimistic-wishlist-${now}`,
      _creationTime: now,
      title: args.title,
      type: args.type,
      dateAdded: args.dateAdded,
      startedAt: args.startedAt,
      creator: args.creator,
      notes: args.notes,
      notesSpoiler: args.notesSpoiler === true ? true : undefined,
      releaseYear: args.releaseYear,
      posterUrl: args.posterUrl,
      tags: args.tags,
      catalogId: args.catalogId,
    };
    return { ...workspace, wishlist: [item as never, ...workspace.wishlist] };
  });
}

export function optimisticAddCurrentlyItem(
  localStore: OptimisticLocalStore,
  args: Record<string, unknown> & { dateStarted: number; title: string; progress: number; type: Workspace["currently"][number]["type"] }
) {
  patchWorkspace(localStore, (workspace) => {
    const now = Date.now();
    const item = {
      _id: `optimistic-currently-${now}`,
      _creationTime: now,
      title: args.title,
      type: args.type,
      dateStarted: args.dateStarted,
      progress: args.progress,
      creator: args.creator,
      notes: args.notes,
      notesSpoiler: args.notesSpoiler === true ? true : undefined,
      releaseYear: args.releaseYear,
      totalPages: args.totalPages,
      totalEpisodes: args.totalEpisodes,
      currentSeason: args.currentSeason,
      currentEpisode: args.currentEpisode,
      posterUrl: args.posterUrl,
      tags: args.tags,
      catalogId: args.catalogId,
    };
    return { ...workspace, currently: [item as never, ...workspace.currently] };
  });
}

export function optimisticAddDnfItem(
  localStore: OptimisticLocalStore,
  args: Record<string, unknown> & { dateDropped: number; title: string; type: Workspace["library"][number]["type"] }
) {
  patchWorkspace(localStore, (workspace) => {
    const now = Date.now();
    const item = {
      _id: `optimistic-dnf-${now}`,
      _creationTime: now,
      title: args.title,
      type: args.type,
      dateDropped: args.dateDropped,
      startedAt: args.startedAt,
      wishlistedAt: args.wishlistedAt,
      progress: args.progress,
      totalPages: args.totalPages,
      totalEpisodes: args.totalEpisodes,
      currentSeason: args.currentSeason,
      currentEpisode: args.currentEpisode,
      creator: args.creator,
      notes: args.notes,
      notesSpoiler: args.notesSpoiler === true ? true : undefined,
      releaseYear: args.releaseYear,
      reason: args.reason,
      posterUrl: args.posterUrl,
      tags: args.tags,
      catalogId: args.catalogId,
    };
    return { ...workspace, dnf: [item as never, ...(workspace.dnf ?? [])] };
  });
}

export function optimisticDeleteMediaEntry(
  localStore: OptimisticLocalStore,
  args: { id: Id<"mediaEntries"> | string }
) {
  optimisticDeleteFromWorkspace(localStore, "library", args.id);
}

export function optimisticCompleteCurrently(
  localStore: OptimisticLocalStore,
  args: {
    currentlyItemId: string;
    headRating?: number;
    heartRating?: number;
    rating?: number;
    ratingSystem?: "head_heart" | "stars_5" | "thumbs" | "none";
    dateWatched: number;
    notes?: string;
    notesSpoiler?: boolean;
  }
) {
  patchWorkspace(localStore, (workspace) => {
    const item = workspace.currently.find((row) => row._id === args.currentlyItemId);
    if (!item) return workspace;
    const now = Date.now();
    const completed = {
      _id: `optimistic-library-${item._id}`,
      _creationTime: now,
      title: item.title,
      type: item.type,
      dateWatched: args.dateWatched,
      wishlistedAt: item.wishlistedAt,
      startedAt: item.dateStarted,
      headRating: args.headRating,
      heartRating: args.heartRating,
      rating: args.rating,
      ratingSystem: args.ratingSystem,
      creator: item.creator,
      notes: args.notes ?? item.notes,
      notesSpoiler: args.notesSpoiler !== undefined
        ? (args.notesSpoiler ? true : undefined)
        : item.notesSpoiler,
      releaseYear: item.releaseYear,
      posterUrl: item.posterUrl,
      tags: item.tags,
      catalogId: item.catalogId,
    };
    return {
      ...workspace,
      currently: workspace.currently.filter((row) => row._id !== args.currentlyItemId),
      library: [completed as never, ...workspace.library],
    };
  });
}

export function optimisticDropCurrently(
  localStore: OptimisticLocalStore,
  args: { currentlyItemId: string; reason?: string; dateDropped?: number }
) {
  patchWorkspace(localStore, (workspace) => {
    const item = workspace.currently.find((row) => row._id === args.currentlyItemId);
    if (!item) return workspace;
    const now = Date.now();
    const dropped = {
      _id: `optimistic-dnf-${item._id}`,
      _creationTime: now,
      title: item.title,
      type: item.type,
      dateDropped: args.dateDropped ?? now,
      startedAt: item.dateStarted,
      wishlistedAt: item.wishlistedAt,
      progress: item.progress,
      totalPages: item.totalPages,
      totalEpisodes: item.totalEpisodes,
      currentSeason: item.currentSeason,
      currentEpisode: item.currentEpisode,
      creator: item.creator,
      notes: item.notes,
      notesSpoiler: item.notesSpoiler,
      releaseYear: item.releaseYear,
      reason: args.reason?.trim() || undefined,
      posterUrl: item.posterUrl,
      tags: item.tags,
      catalogId: item.catalogId,
    };
    return {
      ...workspace,
      currently: workspace.currently.filter((row) => row._id !== args.currentlyItemId),
      dnf: [dropped as never, ...(workspace.dnf ?? [])],
    };
  });
}

export function optimisticMoveDnfToWishlist(
  localStore: OptimisticLocalStore,
  args: { dnfItemId: string }
) {
  patchWorkspace(localStore, (workspace) => {
    const item = (workspace.dnf ?? []).find((row) => row._id === args.dnfItemId);
    if (!item) return workspace;
    const now = Date.now();
    const moved = {
      _id: `optimistic-wishlist-${item._id}`,
      _creationTime: now,
      title: item.title,
      type: item.type,
      dateAdded: item.wishlistedAt ?? now,
      startedAt: item.startedAt,
      creator: item.creator,
      notes: item.notes,
      notesSpoiler: item.notesSpoiler,
      releaseYear: item.releaseYear,
      posterUrl: item.posterUrl,
      tags: item.tags,
      catalogId: item.catalogId,
    };
    return {
      ...workspace,
      dnf: (workspace.dnf ?? []).filter((row) => row._id !== args.dnfItemId),
      wishlist: [moved as never, ...workspace.wishlist],
    };
  });
}
