import {
  ROOM_ZONE_IDS,
  type AppMode,
  type MediaType,
  type RatingTypeFilter,
  type RoomScreenFilter,
  type RoomZoneId,
  type RoutePath,
  type SortOption,
  type StatusFilter,
} from "./types";

export type AppView = "home" | "stats" | "wrapped" | "lists" | "profile" | "friends" | "settings";

export type AppRoute =
  | { kind: "home" }
  | { kind: "about" }
  | { kind: "import" }
  | { kind: "manualreview" }
  | { kind: "profile"; username: string }
  | { kind: "review"; reviewId: string }
  | { kind: "media"; id: string }
  | { kind: "list"; listId: string }
  | { kind: "friendWishlist"; friendshipId: string }
  | { kind: "compare"; username: string };

export interface InspectingKey {
  id: string;
  status: AppMode;
}

export type HomeLayout = "shelf" | "journal";
export type RoomZoneSort = "recent" | "rating" | "alpha";

export interface HomeUiState {
  view: AppView;
  layout: HomeLayout;
  zone: RoomZoneId | null;
  zoneSort: RoomZoneSort;
  zoneScreen: RoomScreenFilter;
  statusFilter: StatusFilter;
  typeFilter: MediaType | "all";
  tagFilter: string | null;
  searchQuery: string;
  sortOption: SortOption;
  ratingTypeFilter: RatingTypeFilter;
  headWeight: number;
  inspectingKey: InspectingKey | null;
  wrappedYear?: number;
  wrappedSlide?: number;
}

export const DEFAULT_HOME_UI_STATE: HomeUiState = {
  view: "home",
  layout: "shelf",
  zone: null,
  zoneSort: "recent",
  zoneScreen: "all",
  statusFilter: "all",
  typeFilter: "all",
  tagFilter: null,
  searchQuery: "",
  sortOption: "dateNewest",
  ratingTypeFilter: "all",
  headWeight: 50,
  inspectingKey: null,
};

const APP_VIEWS: readonly AppView[] = ["home", "stats", "wrapped", "lists", "profile", "friends", "settings"];
const STATUS_FILTERS: readonly StatusFilter[] = ["all", "library", "currently", "wishlist", "dnf"];
const MEDIA_TYPES: readonly MediaType[] = ["movie", "book", "tvshow", "videogame", "boardgame"];
const SORT_OPTIONS: readonly SortOption[] = [
  "dateNewest",
  "dateOldest",
  "alphaAZ",
  "alphaZA",
  "rating",
  "ratingAscending",
  "ratingHead",
  "ratingHeart",
  "ratingDiff",
];
const RATING_TYPE_FILTERS: readonly Exclude<RatingTypeFilter, "all">[] = [
  "head_heart",
  "stars_5",
  "thumbs",
  "unrated",
];
const ITEM_STATUSES: readonly AppMode[] = ["library", "currently", "wishlist", "dnf"];

const MAX_QUERY_LENGTH = 200;
const MAX_TAG_LENGTH = 64;
const MAX_ITEM_ID_LENGTH = 80;

export function friendWishlistUrl(friendshipId: string): `/lists/${string}` {
  return `/lists/wishlist-${encodeURIComponent(friendshipId)}`;
}

export function parseRoutePath(pathname: string): AppRoute {
  const trimmed = pathname.replace(/\/+$/, "") || "/";
  if (trimmed === "/about") return { kind: "about" };
  if (trimmed === "/import") return { kind: "import" };
  if (trimmed === "/manualreview") return { kind: "manualreview" };
  const review = /^\/r\/([a-zA-Z0-9_-]{1,80})$/.exec(trimmed);
  if (review) return { kind: "review", reviewId: review[1] };
  const media = /^\/media\/([a-zA-Z0-9_-]{1,80})$/.exec(trimmed);
  if (media) return { kind: "media", id: media[1] };
  const wishlist = /^\/lists\/wishlist-([a-zA-Z0-9_-]{1,80})$/.exec(trimmed);
  if (wishlist) return { kind: "friendWishlist", friendshipId: wishlist[1] };
  const listMatch = /^\/lists\/([a-zA-Z0-9_-]{1,80})$/.exec(trimmed);
  if (listMatch) return { kind: "list", listId: listMatch[1] };
  const profileMatch = /^\/u\/([^/]+)$/.exec(trimmed) ?? /^\/compare\/([^/]+)$/.exec(trimmed);
  if (profileMatch) {
    let decoded = profileMatch[1];
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      /* keep raw segment if malformed percent-encoding */
    }
    const handle = decoded.trim().replace(/^@+/, "");
    if (handle) {
      return trimmed.startsWith("/compare/")
        ? { kind: "compare", username: handle }
        : { kind: "profile", username: handle };
    }
  }
  return { kind: "home" };
}

function parseInspectingKey(raw: string | null): InspectingKey | null {
  if (!raw) return null;
  const separator = raw.indexOf(":");
  if (separator <= 0) return null;
  const status = raw.slice(0, separator);
  const id = raw.slice(separator + 1);
  if (!ITEM_STATUSES.includes(status as AppMode)) return null;
  if (!id || id.length > MAX_ITEM_ID_LENGTH) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return null;
  return { id, status: status as AppMode };
}

export function parseHomeState(search: string): HomeUiState {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return { ...DEFAULT_HOME_UI_STATE };
  }

  const viewRaw = params.get("view");
  const view = viewRaw && APP_VIEWS.includes(viewRaw as AppView) ? (viewRaw as AppView) : "home";

  const layoutRaw = params.get("layout");
  const layout: HomeLayout = layoutRaw === "journal" ? "journal" : "shelf";

  const zoneRaw = params.get("zone");
  const zone: RoomZoneId | null =
    zoneRaw && (ROOM_ZONE_IDS as readonly string[]).includes(zoneRaw)
      ? (zoneRaw as RoomZoneId)
      : null;

  const zoneSortRaw = params.get("zoneSort");
  const zoneSort: RoomZoneSort =
    zoneSortRaw === "rating" || zoneSortRaw === "alpha" ? zoneSortRaw : "recent";

  const zoneScreenRaw = params.get("screen");
  const zoneScreen: RoomScreenFilter =
    zoneScreenRaw === "movie" || zoneScreenRaw === "tvshow" ? zoneScreenRaw : "all";

  const statusRaw = params.get("status");
  const statusFilter =
    statusRaw && STATUS_FILTERS.includes(statusRaw as StatusFilter)
      ? (statusRaw as StatusFilter)
      : "all";

  const typeRaw = params.get("type");
  const typeFilter =
    typeRaw && MEDIA_TYPES.includes(typeRaw as MediaType) ? (typeRaw as MediaType) : "all";

  const tagRaw = params.get("tag")?.trim().replace(/^#+/, "").slice(0, MAX_TAG_LENGTH) ?? "";
  const tagFilter = tagRaw || null;

  const searchQuery = (params.get("q") ?? "").slice(0, MAX_QUERY_LENGTH);

  const ratingTypeRaw = params.get("ratingType");
  const ratingTypeFilter: RatingTypeFilter =
    ratingTypeRaw &&
    RATING_TYPE_FILTERS.includes(ratingTypeRaw as Exclude<RatingTypeFilter, "all">)
      ? (ratingTypeRaw as Exclude<RatingTypeFilter, "all">)
      : "all";

  const sortRaw = params.get("sort");
  let sortOption: SortOption =
    sortRaw && SORT_OPTIONS.includes(sortRaw as SortOption)
      ? (sortRaw as SortOption)
      : "dateNewest";

  const weightRaw = params.get("weight");
  let headWeight = 50;
  let legacyWeight: number | null = null;
  if (weightRaw !== null) {
    const parsed = Number.parseInt(weightRaw, 10);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) {
      headWeight = parsed;
      legacyWeight = parsed;
    }
  }
  // Legacy ?sort=rating&weight= URLs: map strongly skewed weights to the
  // dedicated Head/Heart sorts, which now replace weight bias.
  if (sortRaw === "rating" && legacyWeight !== null) {
    if (legacyWeight >= 75) sortOption = "ratingHead";
    else if (legacyWeight <= 25) sortOption = "ratingHeart";
  }

  const inspectingKey = parseInspectingKey(params.get("item"));

  const yearRaw = params.get("year");
  let wrappedYear: number | undefined;
  if (yearRaw) {
    const parsed = Number.parseInt(yearRaw, 10);
    if (Number.isInteger(parsed) && parsed >= 1900 && parsed <= 2200) {
      wrappedYear = parsed;
    }
  }
  const slideRaw = params.get("slide");
  let wrappedSlide: number | undefined;
  if (slideRaw) {
    const parsed = Number.parseInt(slideRaw, 10);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 4) {
      wrappedSlide = parsed;
    }
  }

  return {
    view,
    layout,
    zone,
    zoneSort,
    zoneScreen,
    statusFilter,
    typeFilter,
    tagFilter,
    searchQuery,
    sortOption,
    ratingTypeFilter,
    headWeight,
    inspectingKey,
    wrappedYear,
    wrappedSlide,
  };
}

export function isDefaultHomeState(state: HomeUiState): boolean {
  return (
    state.view === DEFAULT_HOME_UI_STATE.view &&
    state.layout === DEFAULT_HOME_UI_STATE.layout &&
    state.zone === DEFAULT_HOME_UI_STATE.zone &&
    state.zoneSort === DEFAULT_HOME_UI_STATE.zoneSort &&
    state.zoneScreen === DEFAULT_HOME_UI_STATE.zoneScreen &&
    state.statusFilter === DEFAULT_HOME_UI_STATE.statusFilter &&
    state.typeFilter === DEFAULT_HOME_UI_STATE.typeFilter &&
    state.tagFilter === null &&
    state.searchQuery === "" &&
    state.sortOption === DEFAULT_HOME_UI_STATE.sortOption &&
    state.ratingTypeFilter === DEFAULT_HOME_UI_STATE.ratingTypeFilter &&
    state.headWeight === DEFAULT_HOME_UI_STATE.headWeight &&
    state.inspectingKey === null &&
    state.wrappedYear === undefined &&
    (state.wrappedSlide === undefined || state.wrappedSlide === 0)
  );
}

/** Serializes UI state into a clean, shareable home URL, omitting defaults. */
export function serializeHomeState(state: HomeUiState, hash?: string): string {
  const params = new URLSearchParams();
  if (state.zone) params.set("zone", state.zone);
  if (state.zoneSort !== "recent") params.set("zoneSort", state.zoneSort);
  if (state.zoneScreen !== "all") params.set("screen", state.zoneScreen);
  if (state.layout === "journal") params.set("layout", "journal");
  if (state.statusFilter !== "all") params.set("status", state.statusFilter);
  if (state.typeFilter !== "all") params.set("type", state.typeFilter);
  if (state.tagFilter) params.set("tag", state.tagFilter);
  if (state.searchQuery) params.set("q", state.searchQuery);
  if (state.sortOption !== "dateNewest") params.set("sort", state.sortOption);
  if (state.ratingTypeFilter !== "all") params.set("ratingType", state.ratingTypeFilter);
  if (state.inspectingKey) {
    params.set("item", `${state.inspectingKey.status}:${state.inspectingKey.id}`);
  }
  if (state.view !== "home") params.set("view", state.view);
  if (state.wrappedYear !== undefined) params.set("year", String(state.wrappedYear));
  if (state.wrappedSlide !== undefined && state.wrappedSlide !== 0) params.set("slide", String(state.wrappedSlide));

  const query = params.toString();
  const base = query ? `/?${query}` : "/";
  const cleanHash = hash ? `#${hash.replace(/^#/, "")}` : "";
  return `${base}${cleanHash}`;
}

/** SPA navigation for plain anchors when a RoutePath callback isn't threaded through. */
export function navigateClientPath(path: string): void {
  if (typeof window === "undefined") return;
  window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo({ top: 0, behavior: "instant" });
}

export function routeToPath(route: AppRoute): RoutePath {
  if (route.kind === "about") return "/about";
  if (route.kind === "import") return "/import";
  if (route.kind === "manualreview") return "/manualreview";
  if (route.kind === "profile") return `/u/${encodeURIComponent(route.username)}`;
  if (route.kind === "review") return `/r/${route.reviewId}`;
  if (route.kind === "media") return `/media/${route.id}`;
  if (route.kind === "friendWishlist") return friendWishlistUrl(route.friendshipId);
  if (route.kind === "list") return `/lists/${route.listId}`;
  if (route.kind === "compare") return `/compare/${encodeURIComponent(route.username)}`;
  return "/";
}

export function parseCompareSlide(search: string): number {
  try {
    const raw = new URLSearchParams(search).get("slide");
    if (!raw) return 0;
    const parsed = Number.parseInt(raw, 10);
    return Number.isInteger(parsed) && parsed >= 0 && parsed <= 4 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function serializeCompareUrl(username: string, slide = 0): string {
  const base = `/compare/${encodeURIComponent(username)}`;
  return slide > 0 ? `${base}?slide=${slide}` : base;
}


/** Builds a same-tab title-page URL that remembers the current app location for Back. */
export function mediaPageUrl(id: string, from?: string): string {
  const source =
    from ??
    (typeof window !== "undefined"
      ? `${window.location.pathname}${window.location.search}${window.location.hash}`
      : "");
  if (!source || source.startsWith("/media/")) return `/media/${id}`;
  return `/media/${id}?from=${encodeURIComponent(source)}`;
}

export function friendActivityMediaUrl(id: string): string {
  return mediaPageUrl(id, "/?view=friends");
}
