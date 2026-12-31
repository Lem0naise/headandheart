"use client";

import { reviewDate } from "./reviewDate";

import {
  useConvexAuth,
  useMutation,
  useQuery,
  useAction,
} from "convex/react";
import { ConvexError } from "convex/values";
import { createPortal } from "react-dom";
import type { FunctionReturnType } from "convex/server";
import { useModalDialog } from "./modalA11y";
import { useOptionalQuery } from "./useOptionalQuery";
import { getImportSource, IMPORT_SOURCES } from "./importSources";
import { sortFriendsByRatingDifference, type FriendRatingRow } from "./friendRatings";
import {
  getFriendNotificationState,
  getUnseenActivityIds,
  markFriendActivitySeen,
  readSeenActivityIds,
  subscribeSeenActivity,
  type FriendNotificationState,
} from "./friendNotifications";
import { handleRadioGroupKeyDown, handleTabListKeyDown } from "./filterNav";
import { BrandEmblem, HeadHeartDial } from "./HeadHeartDial";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { useAuthActions, useConvexAuth as useAuthProviderState } from "@convex-dev/auth/react";
import {
  Component,
  useState,
  useMemo,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  useDeferredValue,
  useId,
  useSyncExternalStore,
  lazy,
  memo,
  Suspense,
  type JSX,
  type ReactNode,
} from "react";
import {
  COLOR_THEMES,
  PROFILE_PRIVACY_OPTIONS,
  buildRatingPayload,
  filterAndSortJournalItems,
  findExistingMediaMatch,
  findLegacyMediaMatch,
  completeHeadHeartRerateEntry,
  createHeadHeartRerateState,
  getAvailableRatingCategories,
  getHeadHeartConversionQueue,
  getInitialRatingDraft,
  getNormalizedScore,
  getOriginalRatingLabel,
  getRoomPreviewItems,
  getRoomZoneItems,
  getWishlistPickCandidates,
  isHeadHeartEntry,
  mergeTags,
  normalizeTag,
  pickWishlistItem,
  reexperienceVerb,
  ROOM_ZONE_IDS,
  sortUnifiedItems,
  resolveMovedNotes,
  reviewSkippedHeadHeartEntries,
  skipHeadHeartRerateEntry,
  type ColorThemeId,
  type FriendRelation,
  type MediaEntry,
  type MediaType,
  type RatingDraftState,
  type RatingTypeFilter,
  type RoutePath,
  type CurrentlyItem,
  type SortOption,
  type AppMode,
  type StatusFilter,
  type RatingSystem,
  type RoomScreenFilter,
  type RoomZoneId,
  type UnifiedMedia,
  type UserSettings,
  type WorkspaceData,
} from "./types";
import type {
  GenericImportOptions,
  ImportedRow,
  ParseResult,
} from "./importers";
import {
  optimisticAddCurrentlyItem,
  optimisticAddDnfItem,
  optimisticAddMediaEntry,
  optimisticAddWishlistItem,
  optimisticCompleteCurrently,
  optimisticDeleteFromWorkspace,
  optimisticDropCurrently,
  optimisticMoveDnfToWishlist,
  optimisticPromoteToCurrently,
  optimisticResumeDnf,
  optimisticToggleFavorite,
  optimisticUpdateCurrentlyItem,
  optimisticUpdateDnfItem,
  optimisticUpdateMediaEntry,
  optimisticUpdateWishlistItem,
} from "./optimisticWorkspace";
import {
  friendWishlistUrl,
  mediaPageUrl,
  friendActivityMediaUrl,
  navigateClientPath,
  parseHomeState,
  parseRoutePath,
  serializeHomeState,
  type AppRoute,
  type AppView as View,
  type HomeLayout,
  type HomeUiState,
  type InspectingKey,
  type RoomZoneSort,
} from "./urlState";

const LandingPage = lazy(() => import("./LandingPage"));
const StatsView = lazy(() => import("./Stats"));
const WrappedView = lazy(() => import("./WrappedView"));
const ListsPage = lazy(() => import("./ListsPage"));
const ProfilePage = lazy(() => import("./ProfilePage"));
const loadFriendsPage = () => import("./FriendsPage");
const FriendsPage = lazy(loadFriendsPage);
function warmFriendsPage() {
  // Let the normal error boundary handle a failed import on navigation.
  void loadFriendsPage().catch(() => undefined);
}
const ExportModal = lazy(() => import("./ExportModal"));
const AboutPage = lazy(() => import("./AboutPage"));
const ImportGuidePage = lazy(() => import("./ImportGuidePage"));
const ManualReviewPage = lazy(() => import("./ManualReviewPage"));
const CompareView = lazy(() => import("./CompareView"));

function scrollToElementById(id: string, attempts = 8) {
  const el = document.getElementById(id);
  if (el) {
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  if (attempts > 0) {
    window.setTimeout(() => scrollToElementById(id, attempts - 1), 60);
  }
}

const WORKSPACE_CACHE_KEY = "headandheart_workspace_v4";
const LEGACY_WORKSPACE_CACHE_KEY = "headandheart_workspace_v3";
const PENDING_RATING_SYSTEM_KEY = "headandheart_pending_rating_system";
const PENDING_PROFILE_KEY = "headandheart_pending_profile";
const PENDING_SAVE_KEY = "headandheart_pending_save";
const PENDING_IMPORT_KEY = "headandheart_pending_import";
const COLOR_THEME_STORAGE_KEY = "headandheart_color_theme";
const LEGACY_CACHE_KEYS = [
  "headandheart_entries_cache_v2",
  "headandheart_wishlist_cache_v2",
  "headandheart_currently_cache_v2",
  "headandheart_cache_owner_v1",
];

let cacheWriteTimer: number | undefined;
let pendingCacheValue: WorkspaceData | null = null;
let lastSerializedWorkspace: string | null = null;

function isValidWorkspaceData(value: unknown): value is WorkspaceData {
  if (!value || typeof value !== "object") return false;
  const data = value as Partial<WorkspaceData>;
  return (
    typeof data.userId === "string" &&
    Array.isArray(data.library) &&
    Array.isArray(data.currently) &&
    Array.isArray(data.wishlist) &&
    (data.dnf === undefined || Array.isArray(data.dnf)) &&
    Boolean(data.settings) &&
    typeof data.settings === "object"
  );
}

/** Reads the Convex Auth JWT subject synchronously so the app can render the
 * authenticated shell and match cached data before the WebSocket auth
 * confirmation round trip completes. */
function getStoredAuthUserId(): string | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith("__convexAuthJWT_")) continue;
      const token = localStorage.getItem(key);
      if (!token) continue;
      const part = token.split(".")[1];
      if (!part) continue;
      const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
      const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
      const payload = JSON.parse(atob(padded)) as { sub?: unknown };
      if (typeof payload.sub === "string") {
        const [userId] = payload.sub.split("|");
        if (userId) return userId;
      }
    }
  } catch {
    /* storage unavailable or malformed token */
  }
  return null;
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

function getCachedWorkspace(): WorkspaceData | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_CACHE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidWorkspaceData(parsed)) {
      localStorage.removeItem(WORKSPACE_CACHE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedWorkspaceNow() {
  if (!pendingCacheValue) return;
  const value = pendingCacheValue;
  pendingCacheValue = null;
  try {
    const serialized = JSON.stringify(value);
    if (serialized === lastSerializedWorkspace) return;
    localStorage.setItem(WORKSPACE_CACHE_KEY, serialized);
    lastSerializedWorkspace = serialized;
  } catch {
    /* ignore storage quota errors */
  }
}

function scheduleCachedWorkspaceWrite(data: WorkspaceData) {
  pendingCacheValue = data;
  if (cacheWriteTimer !== undefined) {
    window.clearTimeout(cacheWriteTimer);
  }
  cacheWriteTimer = window.setTimeout(() => {
    cacheWriteTimer = undefined;
    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(() => writeCachedWorkspaceNow(), { timeout: 2000 });
    } else {
      writeCachedWorkspaceNow();
    }
  }, 400);
}

function clearWorkspaceCache() {
  if (cacheWriteTimer !== undefined) {
    window.clearTimeout(cacheWriteTimer);
    cacheWriteTimer = undefined;
  }
  pendingCacheValue = null;
  lastSerializedWorkspace = null;
  try {
    localStorage.removeItem(WORKSPACE_CACHE_KEY);
    localStorage.removeItem(LEGACY_WORKSPACE_CACHE_KEY);
  } catch {
    /* ignore */
  }
}

function clearPendingProfile() {
  try {
    sessionStorage.removeItem(PENDING_PROFILE_KEY);
    localStorage.removeItem(PENDING_PROFILE_KEY);
  } catch {
    /* ignore */
  }
}

function clearAllCaches() {
  clearWorkspaceCache();
  clearPendingProfile();
  try {
    sessionStorage.removeItem(PENDING_SAVE_KEY);
  } catch {
    /* ignore */
  }
  [
    PENDING_RATING_SYSTEM_KEY,
    COLOR_THEME_STORAGE_KEY,
    ...LEGACY_CACHE_KEYS,
  ].forEach((k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  });
  delete document.documentElement.dataset.accent;
}

const Icons = {
  menu: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <line x1="4" y1="7" x2="20" y2="7" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <line x1="4" y1="17" x2="20" y2="17" />
    </svg>
  ),
  chart: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <line x1="18" y1="20" x2="18" y2="10" />
      <line x1="12" y1="20" x2="12" y2="4" />
      <line x1="6" y1="20" x2="6" y2="14" />
    </svg>
  ),
  settings: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  ),
  close: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  ),
  signOut: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16,17 21,12 16,7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  ),
  home: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <polyline points="9,22 9,12 15,12 15,22" />
    </svg>
  ),
  plus: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  ),
  edit: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
    </svg>
  ),
  trash: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <polyline points="3,6 5,6 21,6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  ),
  movie: (
    <svg viewBox="0 0 24 24" fill="currentColor">
      <path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z" />
    </svg>
  ),
  book: (
    <svg viewBox="0 0 24 24" fill="currentColor">
      <path d="M18 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 4h5v8l-2.5-1.5L6 12V4z" />
    </svg>
  ),
  tv: (
    <svg viewBox="0 0 24 24" fill="currentColor">
      <path d="M21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h5v2h8v-2h5c1.1 0 1.99-.9 1.99-2L23 5c0-1.1-.9-2-2-2zm0 14H3V5h18v12z" />
    </svg>
  ),
  game: (
    <svg viewBox="0 0 24 24" fill="currentColor">
      <path d="M21 6H3c-1.1 0-2 .9-2 2v8c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-10 7H8v3H6v-3H3v-2h3V8h2v3h3v2zm4.5 2c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm4-3c-.83 0-1.5-.67-1.5-1.5S18.67 9 19.5 9s1.5.67 1.5 1.5-.67 1.5-1.5 1.5z" />
    </svg>
  ),
  dice: (
    <svg viewBox="0 0 24 24" fill="currentColor">
      <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM7.5 18c-.83 0-1.5-.67-1.5-1.5S6.67 15 7.5 15s1.5.67 1.5 1.5S8.33 18 7.5 18zm0-9C6.67 9 6 8.33 6 7.5S6.67 6 7.5 6 9 6.67 9 7.5 8.33 9 7.5 9zm4.5 4.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm4.5 4.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm0-9c-.83 0-1.5-.67-1.5-1.5S15.67 6 16.5 6s1.5.67 1.5 1.5S17.33 9 16.5 9z" />
    </svg>
  ),
  heart: (
    <svg viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
    </svg>
  ),
  upload: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17,8 12,3 7,8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  ),
  search: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  ),
  play: (
    <svg viewBox="0 0 24 24" fill="currentColor">
      <path d="M8 5v14l11-7z" />
    </svg>
  ),
  check: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <polyline points="20,6 9,17 4,12" />
    </svg>
  ),
  thumbUp: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="10" width="4.5" height="10.5" rx="1.8" fill="currentColor" fillOpacity="0.22" />
      <path
        d="M7 10.5L10.4 3.8C10.9 2.9 12.1 2.7 12.9 3.3C13.6 3.9 13.8 4.9 13.5 5.8L12.5 9H18.2C19.8 9 20.9 10.5 20.5 12.1L19.1 18.1C18.8 19.5 17.5 20.5 16.1 20.5H7V10.5Z"
        fill="currentColor"
        fillOpacity="0.14"
      />
    </svg>
  ),
  thumbDown: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="17" y="3.5" width="4.5" height="10.5" rx="1.8" fill="currentColor" fillOpacity="0.22" />
      <path
        d="M17 13.5L13.6 20.2C13.1 21.1 11.9 21.3 11.1 20.7C10.4 20.1 10.2 19.1 10.5 18.2L11.5 15H5.8C4.2 15 3.1 13.5 3.5 11.9L4.9 5.9C5.2 4.5 6.5 3.5 7.9 3.5H17V13.5Z"
        fill="currentColor"
        fillOpacity="0.14"
      />
    </svg>
  ),
  star: (
    <svg viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
    </svg>
  ),
  user: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  ),
  github: (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2z" />
    </svg>
  ),
  users: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  ),
  list: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="8" y1="6" x2="21" y2="6" />
      <line x1="8" y1="12" x2="21" y2="12" />
      <line x1="8" y1="18" x2="21" y2="18" />
      <line x1="3" y1="6" x2="3.01" y2="6" />
      <line x1="3" y1="12" x2="3.01" y2="12" />
      <line x1="3" y1="18" x2="3.01" y2="18" />
    </svg>
  ),
  sparkles: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" />
      <path d="M19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16z" />
    </svg>
  ),
  shelf: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 20h18" />
      <path d="M5 4v14" />
      <rect x="7.2" y="7" width="4.1" height="9" rx="0.6" />
      <rect x="12.4" y="5" width="4.4" height="11" rx="0.6" />
      <path d="M19 5v11" />
    </svg>
  ),
  journal: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M9 8h6M9 12h6M9 16h4" />
    </svg>
  ),
  repeat: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="17 1 21 5 17 9" />
      <path d="M3 11V9a4 4 0 0 1 4-4h14" />
      <polyline points="7 23 3 19 7 15" />
      <path d="M21 13v2a4 4 0 0 1-4 4H3" />
    </svg>
  ),
};

const MEDIA_TYPES: { value: MediaType; label: string; icon: JSX.Element }[] = [
  { value: "movie", label: "Movie", icon: Icons.movie },
  { value: "book", label: "Book", icon: Icons.book },
  { value: "tvshow", label: "TV", icon: Icons.tv },
  { value: "videogame", label: "Game", icon: Icons.game },
  { value: "boardgame", label: "Board", icon: Icons.dice },
];

const MEDIA_TYPE_MAP = new Map(MEDIA_TYPES.map((item) => [item.value, item] as const));

function parseReleaseYearField(raw: string | number | undefined | null): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw >= 1000 && raw <= 2100 ? raw : undefined;
  }
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const match = /^(\d{4})(?:$|[-/])/.exec(trimmed);
  if (!match) return undefined;
  const year = Number(match[1]);
  return Number.isInteger(year) && year >= 1000 && year <= 2100 ? year : undefined;
}

/**
 * Renders journal notes, keeping spoiler-marked notes hidden until the viewer
 * explicitly reveals them. Used on journal cards, detail modals, title pages,
 * and shared profile modals.
 */
function SpoilerNote({
  text,
  spoiler,
  className,
}: {
  text: string;
  spoiler?: boolean;
  className?: string;
}) {
  const [revealed, setRevealed] = useState(false);
  if (!spoiler) return <p className={className}>{text}</p>;
  if (!revealed) {
    return (
      <div className="spoiler-note">
        <p className={`${className ?? ""} spoiler-hidden`} aria-hidden="true">
          Spoiler hidden
        </p>
        <button
          type="button"
          className="spoiler-reveal-btn"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setRevealed(true);
          }}
        >
          Reveal spoiler notes
        </button>
      </div>
    );
  }
  return (
    <div className="spoiler-note is-revealed">
      <p className={className}>{text}</p>
      <button
        type="button"
        className="spoiler-hide-btn"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setRevealed(false);
        }}
      >
        Hide spoiler
      </button>
    </div>
  );
}


const RATING_SYSTEM_OPTIONS: {
  value: RatingSystem;
  label: string;
  description: string;
  preview: ReactNode;
}[] = [
  {
    value: "head_heart",
    label: "Head & Heart",
    description: "Rate craft (Head) & enjoyment (Heart) separately on a 6×6 grid",
    preview: "4.5",
  },
  {
    value: "stars_5",
    label: "5 Stars",
    description: "Classic 0.5–5 star scale with half-stars",
    preview: "★★★★½",
  },
  {
    value: "thumbs",
    label: "Thumbs",
    description: "Quick thumbs up or thumbs down",
    preview: (
      <span className="inline-flex items-center gap-1">
        <span className="thumb-preview-icon">{Icons.thumbUp}</span>
        <span className="opacity-45">/</span>
        <span className="thumb-preview-icon">{Icons.thumbDown}</span>
      </span>
    ),
  },
  {
    value: "none",
    label: "Notes only",
    description: "No scores — just dates and thoughts",
    preview: "✎",
  },
];

type Theme = "light" | "dark";

function creatorPlaceholder(type: MediaType): string {
  if (type === "movie") return "Director (optional)";
  if (type === "book") return "Author (optional)";
  if (type === "tvshow") return "Creator / Showrunner (optional)";
  if (type === "videogame") return "Developer / Studio (optional)";
  return "Designer (optional)";
}

function statusLabel(status: StatusFilter): string {
  if (status === "all") return "All";
  if (status === "library") return "Done";
  if (status === "currently") return "In Progress";
  if (status === "dnf") return "DNF";
  return "Wishlist";
}

function matchDatePhrase(item: UnifiedMedia): string {
  const dateText = formatShortDate(item.activityDate);
  if (item.status === "library") return `logged ${dateText}`;
  if (item.status === "currently") return `started ${dateText}`;
  if (item.status === "dnf") return `dropped ${dateText}`;
  return `added ${dateText}`;
}

function formatShortDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

function toLocalDateInput(timestamp = Date.now()): string {
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseLocalDateInput(dateStr: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0).getTime();
  }
  const parsed = new Date(dateStr).getTime();
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function formatRelativeDate(timestamp: number): string {
  const days = Math.floor((Date.now() - timestamp) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (days < 31) return `${weeks} ${weeks === 1 ? "week" : "weeks"} ago`;
  const months = Math.floor(days / 30);
  if (days < 365) return `${months} ${months === 1 ? "month" : "months"} ago`;
  const years = Math.floor(days / 365);
  return `${years} ${years === 1 ? "year" : "years"} ago`;
}

function getRatingColorVars(score: number): React.CSSProperties {
  const clamped = Math.max(0, Math.min(5, score));
  const hue = (clamped / 5) * 120;
  const sat = 38 + (clamped / 5) * 24;
  return { "--score-hue": hue, "--score-sat": `${sat}%` } as React.CSSProperties;
}

function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    const attr = document.documentElement.dataset.theme;
    if (attr === "light" || attr === "dark") return attr;
    const saved = localStorage.getItem("headandheart_theme");
    if (saved === "light" || saved === "dark") return saved;
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("headandheart_theme", theme);
    } catch {
      /* ignore */
    }
  }, [theme]);

  return [theme, () => setTheme((current) => (current === "light" ? "dark" : "light"))] as const;
}

function useColorTheme(workspaceColorTheme?: string) {
  const [fallbackTheme, setFallbackTheme] = useState<ColorThemeId>(() => {
    const attr = document.documentElement.dataset.accent;
    if (attr && COLOR_THEMES.some((t) => t.id === attr)) return attr as ColorThemeId;
    try {
      const saved = localStorage.getItem(COLOR_THEME_STORAGE_KEY);
      if (saved && COLOR_THEMES.some((t) => t.id === saved)) return saved as ColorThemeId;
    } catch {
      /* ignore */
    }
    return "rose";
  });

  const [optimistic, setOptimistic] = useState<{
    theme: ColorThemeId;
    from?: string;
  } | null>(null);

  const isValidWorkspace =
    Boolean(workspaceColorTheme) && COLOR_THEMES.some((t) => t.id === workspaceColorTheme);

  const effectiveColorTheme: ColorThemeId =
    optimistic && workspaceColorTheme === optimistic.from
      ? optimistic.theme
      : isValidWorkspace
      ? (workspaceColorTheme as ColorThemeId)
      : optimistic?.theme ?? fallbackTheme;

  const setOptimisticColorTheme = useCallback(
    (next: ColorThemeId | null) => {
      setOptimistic(next === null ? null : { theme: next, from: workspaceColorTheme });
    },
    [workspaceColorTheme]
  );

  const resetColorTheme = useCallback(() => {
    setFallbackTheme("rose");
    setOptimistic(null);
  }, []);

  useEffect(() => {
    if (effectiveColorTheme === "rose") {
      delete document.documentElement.dataset.accent;
      try {
        localStorage.removeItem(COLOR_THEME_STORAGE_KEY);
      } catch {
        /* ignore */
      }
    } else {
      document.documentElement.dataset.accent = effectiveColorTheme;
      try {
        localStorage.setItem(COLOR_THEME_STORAGE_KEY, effectiveColorTheme);
      } catch {
        /* ignore */
      }
    }
  }, [effectiveColorTheme]);

  return [effectiveColorTheme, setOptimisticColorTheme, resetColorTheme] as const;
}

function LoadingSkeleton() {
  return (
    <div className="journal-page loading-list" aria-label="Loading journal" role="status">
      {[...Array(5)].map((_, i) => (
        <div key={i} className="loading-item" aria-hidden="true">
          <div className="loading-copy">
            <div className="loading-line animate-pulse" style={{ width: `${46 + (i % 3) * 14}%` }} />
            <div className="loading-line loading-line-short animate-pulse" />
            <div className="loading-line loading-line-notes animate-pulse" />
          </div>
        </div>
      ))}
    </div>
  );
}

function StatsLoadingSkeleton() {
  return (
    <div className="flex flex-col gap-6 pb-12 animate-pulse">
      <div className="flex items-center gap-4">
        <div className="h-9 bg-current opacity-10 rounded w-32" />
      </div>
      {[...Array(2)].map((_, i) => (
        <div key={i} className="page-sheet">
          <div className="h-6 bg-current opacity-10 rounded w-48 mb-4" />
          <div className="h-48 bg-current opacity-10 rounded" />
        </div>
      ))}
    </div>
  );
}

class ViewErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="empty-state page-sheet">
          <p className="empty-line">This page wandered off.</p>
          <button className="btn btn-primary mt-3" onClick={() => this.setState({ failed: false })}>
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

type Recommendation = {
  title: string;
  type: MediaType;
  creator?: string;
  year?: string;
  posterUrl?: string;
  catalogId?: Id<"catalog">;
  membershipId?: string;
};

function journalUrl(status: AppMode, id: string) {
  return `/?item=${status}:${encodeURIComponent(id)}${status === "dnf" ? "&status=dnf" : ""}`;
}

function FindTitlePage({ item }: { item: Recommendation }) {
  const { isAuthenticated } = useConvexAuth();
  const resolve = useAction(api.lookup.resolveCatalog);
  const [query, setQuery] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!isAuthenticated) return null;
  if (query === null) return (
    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setQuery(item.title)}>
      Find title page
    </button>
  );
  const openTitle = async (result: SearchPickResult) => {
    setBusy(true);
    const id = result.catalogId ?? (result.providerId
      ? await resolve({ type: result.type, providerId: result.providerId }).catch(() => null)
      : null);
    if (id) window.location.assign(mediaPageUrl(id));
    else { setFailed(true); setBusy(false); }
  };
  if (busy) return <span role="status">Opening title…</span>;
  return (
    <>
      <MediaSearchAutocomplete value={query} type={item.type} onChange={setQuery}
        onPick={result => void openTitle(result)}
      />
      {failed && <p role="status">Couldn’t open that title. Try another match.</p>}
    </>
  );
}

function WishlistAction({ item, listId, workspace, extraActions }: {
  item: Recommendation;
  listId?: string;
  workspace?: WorkspaceData | null;
  extraActions?: ReactNode;
}) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const save = useMutation(api.lists.saveRecommendation);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [possible, setPossible] = useState(false);
  const [saved, setSaved] = useState<{status: AppMode; id: string} | null>(null);
  const autoSaveRan = useRef(false);

  useEffect(() => {
    if (!isAuthenticated || isLoading || autoSaveRan.current) return;
    autoSaveRan.current = true;
    let intent: {
      listId?: string;
      membershipId?: string;
      catalogId?: string;
      expectedTitle?: string;
      type?: MediaType;
      createdAt?: number;
    } | null = null;
    try {
      intent = JSON.parse(sessionStorage.getItem(PENDING_SAVE_KEY) ?? "null");
    } catch {
      intent = null;
    }
    if (!intent || !intent.createdAt || Date.now() - intent.createdAt > 30 * 60_000) {
      try { sessionStorage.removeItem(PENDING_SAVE_KEY); } catch { /* ignore */ }
      return;
    }
    const matches = listId
      ? intent.listId === listId && intent.membershipId === item.membershipId
      : item.catalogId
      ? intent.catalogId === item.catalogId
      : intent.expectedTitle === item.title && intent.type === item.type;
    if (!matches) return;
    try { sessionStorage.removeItem(PENDING_SAVE_KEY); } catch { /* ignore */ }
    void (async () => {
      await Promise.resolve();
      setBusy(true);
      try {
        const result = listId
          ? await save({ listId, membershipId: item.membershipId, expectedTitle: item.title })
          : item.catalogId
          ? await save({ catalogId: item.catalogId })
          : await save({
              title: item.title,
              type: item.type,
              creator: item.creator,
              posterUrl: item.posterUrl,
            });
        if (result.status === "ambiguous") setPossible(true);
        else setSaved({ status: result.status === "added" ? "wishlist" : result.status, id: result.id });
      } catch {
        setMessage("Signed in — tap Wishlist again to finish saving this title.");
      } finally {
        setBusy(false);
      }
    })();
  }, [isAuthenticated, isLoading, item.catalogId, item.creator, item.membershipId, item.posterUrl, item.title, item.type, listId, save]);
  const match = findExistingMediaMatch(workspace, item.title, item.type, "wishlist", item.catalogId);
  const exact = match && item.catalogId && match.catalogId === item.catalogId ? match : null;
  const current = exact
    ? { status: exact.status, id: exact._id }
    : saved ?? (!item.catalogId && match ? { status: match.status, id: match._id } : null);
  if (isLoading) {
    return (
      <div className="recommendation-actions">
        <span role="status">Loading…</span>
        {extraActions}
      </div>
    );
  }
  if (!isAuthenticated) {
    const path = window.location.pathname + window.location.search + (item.membershipId ? `#pick-${item.membershipId}` : "");
    const saveIntent = () => {
      try {
        sessionStorage.setItem(PENDING_SAVE_KEY, JSON.stringify({
          listId,
          membershipId: item.membershipId,
          catalogId: item.catalogId,
          expectedTitle: item.title,
          type: item.type,
          createdAt: Date.now(),
        }));
      } catch {
        /* ignore */
      }
    };
    return (
      <div className="recommendation-actions">
        <a
          className="btn btn-ghost btn-sm"
          href={`/?returnTo=${encodeURIComponent(path)}#auth-card`}
          onClick={saveIntent}
        >
          Sign in to save
        </a>
        {extraActions}
      </div>
    );
  }
  if (current) {
    return (
      <div className="recommendation-actions">
        <a href={journalUrl(current.status, current.id)} className="btn btn-ghost btn-sm">
          {current.status === "wishlist" ? "In Wishlist ✓" : `View your entry · ${statusLabel(current.status)}`}
        </a>
        {extraActions}
      </div>
    );
  }
  const add = async (allowSeparate = false) => {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      if (listId) {
        const result = await save({ listId, membershipId: item.membershipId, expectedTitle: item.title, allowSeparate });
        if (result.status === "ambiguous") setPossible(true);
        else setSaved({ status: result.status === "added" ? "wishlist" : result.status, id: result.id });
      } else if (item.catalogId) {
        const result = await save({ catalogId: item.catalogId, allowSeparate });
        if (result.status === "ambiguous") setPossible(true);
        else setSaved({ status: result.status === "added" ? "wishlist" : result.status, id: result.id });
      } else {
        const result = await save({
          title: item.title,
          type: item.type,
          creator: item.creator,
          posterUrl: item.posterUrl,
          allowSeparate,
        });
        if (result.status === "ambiguous") setPossible(true);
        else setSaved({ status: result.status === "added" ? "wishlist" : result.status, id: result.id });
      }
    } catch {
      setMessage("Couldn’t save this title. Check your connection or try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="recommendation-actions">
      {possible && (
        <p className="text-sm">
          Possible match in your journal.{" "}
          {match && <a className="underline" href={journalUrl(match.status, match._id)}>View entry</a>}
        </p>
      )}
      <button type="button" className="btn btn-primary btn-sm" disabled={busy}
        aria-label={possible ? `Save ${item.title} separately` : `Add ${item.title} to Wishlist`}
        onClick={() => void add(possible)}>
        {busy ? "Saving…" : possible ? "Save separately" : "+ Wishlist"}
      </button>
      {extraActions}
      {message && <p role="alert" className="text-sm">{message}</p>}
    </div>
  );
}

function useCatalogPage(id?: string, optional = false) {
  const { data: page, error } = useOptionalQuery(api.catalog.get, id ? { id } : "skip");
  const resolve = useAction(api.lookup.resolveCatalog);
  const refreshed = useRef<string | null>(null);
  useEffect(() => {
    if (!page?.needsRefresh || refreshed.current === page._id) return;
    refreshed.current = page._id;
    void resolve({ type: page.type, providerId: page.providerId }).catch(() => {
      // The previous snapshot stays visible during a provider outage.
    });
  }, [page, resolve]);
  if (error && !optional) throw error;
  return page;
}

function providerName(type: MediaType) {
  return type === "book" ? "Open Library" : type === "movie" || type === "tvshow" ? "TMDB" : "Wikipedia";
}

function MediaPage({ id, workspace, onToast, onOpenUsernameProfile }: {
  id: string;
  workspace?: WorkspaceData | null;
  onToast: (message: string) => void;
  onOpenUsernameProfile?: (username: string) => void;
}) {
  const page = useCatalogPage(id);
  const [friendRatingsReady, setFriendRatingsReady] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setFriendRatingsReady(true), 200);
    return () => window.clearTimeout(timer);
  }, []);
  const { data: friendsWhoRated, error: friendRatingsError } = useOptionalQuery(
    api.users.getFriendsWhoRated,
    workspace && page && friendRatingsReady
      ? { catalogId: page._id, title: page.title, type: page.type }
      : "skip"
  );
  const updateEntry = useMutation(api.mediaEntries.updateMediaEntry)
    .withOptimisticUpdate(optimisticUpdateMediaEntry);
  const updateCurrently = useMutation(api.currently.updateCurrentlyItem)
    .withOptimisticUpdate(optimisticUpdateCurrentlyItem);
  const updateWishlist = useMutation(api.wishlist.updateWishlistItem)
    .withOptimisticUpdate(optimisticUpdateWishlistItem);
  const updateDnf = useMutation(api.dnf.updateDnfItem)
    .withOptimisticUpdate(optimisticUpdateDnfItem);
  const [logging, setLogging] = useState(false);
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState("");
  useEffect(() => {
    if (page) document.title = `${page.title} — Head & Heart`;
  }, [page]);
  if (page === undefined) return <p className="collection-content" role="status">Loading title…</p>;
  if (!page) return <section className="collection-content page-sheet"><h1 className="text-3xl">Title unavailable</h1><a href="/">Back to Head &amp; Heart</a></section>;
  const item = { ...page, catalogId: page._id };
  const candidate = findExistingMediaMatch(workspace, page.title, page.type, "library", page._id);
  const own = candidate?.catalogId === page._id ? candidate : null;
  const legacy = own ? null : findLegacyMediaMatch(workspace, page.title, page.type, page._id);
  const journalEntry = own ?? legacy;
  const score = journalEntry?.status === "library" ? getNormalizedScore(journalEntry) : null;
  const hasEntryRating =
    journalEntry?.status === "library" &&
    (score !== null || isHeadHeartEntry(journalEntry));
  const viewerRef = journalEntry?.status === "library"
    ? { headRating: journalEntry.headRating, heartRating: journalEntry.heartRating, score }
    : null;
  const sortedFriendsWhoRated = friendsWhoRated
    ? sortFriendsByRatingDifference(friendsWhoRated, viewerRef)
    : [];
  const linkLegacy = async (entry: UnifiedMedia) => {
    if (linking) return;
    setLinking(true);
    setLinkError("");
    try {
      if (entry.status === "library") await updateEntry({ id: entry._id, catalogId: page._id });
      else if (entry.status === "currently") await updateCurrently({ id: entry._id, catalogId: page._id });
      else if (entry.status === "wishlist") await updateWishlist({ id: entry._id, catalogId: page._id });
      else await updateDnf({ id: entry._id, catalogId: page._id });
      onToast("Linked existing entry to this title page.");
    } catch {
      setLinkError("Couldn’t link that entry. Try again or edit it from your journal.");
    } finally {
      setLinking(false);
    }
  };
  const source = providerName(page.type);
  const fromParam = new URLSearchParams(window.location.search).get("from");
  const safeFrom = fromParam && fromParam.startsWith("/") && !fromParam.startsWith("//") && !fromParam.startsWith("/media/")
    ? fromParam
    : null;
  const backLabel = safeFrom?.startsWith("/lists/")
    ? "← Back to list"
    : safeFrom?.startsWith("/u/") || safeFrom?.startsWith("/compare/")
    ? "← Back to profile"
    : safeFrom === "/?view=friends"
    ? "← Back to Friends"
    : safeFrom?.startsWith("/?view=lists")
    ? "← Back to lists"
    : "← Back";
  const goBack = () => {
    if (safeFrom) {
      window.location.assign(safeFrom);
      return;
    }
    try {
      if (document.referrer && new URL(document.referrer).origin === window.location.origin && window.history.length > 1) {
        window.history.back();
        return;
      }
    } catch {
      /* fall through to home */
    }
    window.location.assign("/");
  };
  const sourceUrl = page.type === "book" ? `https://openlibrary.org/works/${page.providerId}`
    : page.type === "movie" || page.type === "tvshow"
      ? `https://www.themoviedb.org/${page.type === "movie" ? "movie" : "tv"}/${page.providerId}`
      : `https://en.wikipedia.org/?curid=${page.providerId}`;
  const media = MEDIA_TYPE_MAP.get(page.type);
  return (
    <article className="collection-content page-sheet catalog-page">
      <button type="button" className="btn btn-ghost btn-sm catalog-back-btn" onClick={goBack}>
        {backLabel}
      </button>
      <div className="catalog-hero">
        {page.posterUrl ? <img src={page.posterUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
          : <span className="catalog-placeholder" aria-hidden="true">{media?.icon}</span>}
        <div>
          <p className={`type-${page.type} catalog-kind`}>{media?.label}{page.year && ` · ${page.year}`}{page.runtimeMinutes ? ` · ${page.runtimeMinutes} min` : ""}</p>
          <h1>{page.title}</h1>
          {page.creator && <p className="text-lg">{page.creator}</p>}
          {page.genres?.length ? <p className="margin-note">{page.genres.join(" · ")}</p> : null}
        </div>
      </div>
      {!journalEntry && (
        <WishlistAction
          item={item}
          workspace={workspace}
          extraActions={workspace ? (
            <button type="button" className="btn btn-ghost btn-sm" aria-label="Log this title" onClick={() => setLogging(true)}>
              Log
            </button>
          ) : undefined}
        />
      )}
      {page.globalRating != null && (
        <a
          className="world-compare world-compare-link"
          href={sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          <span>{source} ↗</span><strong>{page.globalRating}/5</strong>
          {page.globalVotes != null && <span>({page.globalVotes.toLocaleString()})</span>}
          {score !== null && <span className="ml-auto">{score > page.globalRating ? "+" : ""}{(score - page.globalRating).toFixed(1)} vs world</span>}
        </a>
      )}
      {page.description && <p className="leading-relaxed whitespace-pre-line">{page.description}</p>}
      {page.globalRating == null && (
        <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="underline text-sm">
          {source === "Wikipedia" ? "Wikipedia contributors · source and licence" : `View on ${source}`} ↗
        </a>
      )}
      {journalEntry && (
        <section className="catalog-journal">
          <a className="catalog-journal-link" href={journalUrl(journalEntry.status, journalEntry._id)}>
            <div className="catalog-journal-head">
              <h2 className="text-2xl">Your journal</h2>
              <span className="catalog-journal-arrow" aria-hidden="true">→</span>
            </div>
            <p className="catalog-journal-meta">{statusLabel(journalEntry.status)} · {new Date(journalEntry.activityDate).toLocaleDateString()}</p>
            {journalEntry.status === "library" && hasEntryRating && (
              <div className="detail-entry-rating">
                <RatingBadge entry={journalEntry} size={44} />
              </div>
            )}
            {journalEntry.status === "library" && !!journalEntry.relogs?.length && <p>{journalEntry.relogs.length} earlier logs</p>}
          </a>
          {journalEntry.notes && (
            <SpoilerNote
              key={journalEntry._id}
              text={journalEntry.notes}
              spoiler={journalEntry.notesSpoiler}
              className="whitespace-pre-wrap mt-2"
            />
          )}
          {legacy && (
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <button type="button" className="btn btn-secondary btn-sm" disabled={linking}
                onClick={() => void linkLegacy(legacy)}>
                {linking ? "Linking…" : "Link this existing entry"}
              </button>
              <span className="margin-note">Found an older journal entry with the same title that isn’t linked yet.</span>
            </div>
          )}
          {linkError && <p role="alert" className="text-sm mt-2">{linkError}</p>}
        </section>
      )}
      {workspace && (
        <section className="catalog-friends" aria-label="Friends who rated this">
          <h2 className="text-2xl m-0">Friends who rated this</h2>
          {friendRatingsError ? (
            <p role="status" className="margin-note mt-2 mb-0">Friend ratings are unavailable right now.</p>
          ) : friendsWhoRated === undefined ? (
            <p role="status" className="margin-note mt-2 mb-0">Loading friend ratings…</p>
          ) : sortedFriendsWhoRated.length === 0 ? (
            <p className="margin-note mt-2 mb-0">No friends have rated this.</p>
          ) : (
            <FriendRatingsList
              friends={sortedFriendsWhoRated}
              onOpenProfile={onOpenUsernameProfile}
            />
          )}
        </section>
      )}
      {logging && workspace && <MediaModal initialPick={item} workspace={workspace}
        ratingSystem={workspace.settings.ratingSystem} onClose={() => setLogging(false)} onSuccess={onToast}
        onEditExisting={entry => { window.location.href = journalUrl(entry.status, entry._id); }} />}
    </article>
  );
}

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false
  );
}

function SidebarAvatar({ name, avatarUrl }: { name: string; avatarUrl?: string }) {
  const initials = (name || "?")
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  if (avatarUrl) {
    return <img src={avatarUrl} alt="" className="friend-avatar home-sidebar-avatar" loading="lazy" decoding="async" referrerPolicy="no-referrer" />;
  }
  return (
    <div className="friend-avatar-placeholder home-sidebar-avatar" aria-hidden="true">
      {initials}
    </div>
  );
}

function FriendRatingsList({
  friends,
  onOpenProfile,
}: {
  friends: FriendRatingRow[];
  onOpenProfile?: (username: string) => void;
}) {
  return (
    <div className="friend-ratings-list" aria-live="polite">
      {friends.map((friend, index) => (
        <div className="friend-rating-row" key={friend.username ?? index}>
          <SidebarAvatar name={friend.displayName} avatarUrl={friend.avatarUrl} />
          <div className="friend-rating-person">
            {friend.username ? (
              <a
                href={`/u/${encodeURIComponent(friend.username)}`}
                onClick={(event) => {
                  if (!onOpenProfile) return;
                  if (
                    event.defaultPrevented ||
                    event.button !== 0 ||
                    event.metaKey ||
                    event.altKey ||
                    event.ctrlKey ||
                    event.shiftKey
                  ) return;
                  event.preventDefault();
                  onOpenProfile(friend.username!);
                }}
              >
                {friend.displayName}
              </a>
            ) : (
              <strong>{friend.displayName}</strong>
            )}
            {friend.username && <span>@{friend.username}</span>}
          </div>
          {getNormalizedScore(friend) !== null ? (
            <RatingBadge entry={friend} size={46} />
          ) : (
            <span className="friend-rating-score">{friend.score.toFixed(1)} / 5</span>
          )}
        </div>
      ))}
    </div>
  );
}

function ActivityTitleCard({ item, workspace, onClose }: {
  item: Recommendation;
  workspace: WorkspaceData | null;
  onClose: () => void;
}) {
  const dialogRef = useModalDialog(onClose);
  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" ref={dialogRef} role="dialog" aria-modal="true" aria-label={item.title}
        tabIndex={-1} onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl">{item.title}</h2>
            <p className="margin-note">{MEDIA_TYPE_MAP.get(item.type)?.label}</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Close</button>
        </div>
        {item.posterUrl && <img className="w-32 rounded my-3" src={item.posterUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
        <WishlistAction item={item} workspace={workspace} />
        <FindTitlePage item={item} />
      </div>
    </div>,
    document.body
  );
}

type FriendActivityEvent = FunctionReturnType<typeof api.users.getFriendActivity>[number];

/** Seen friend-activity IDs for the signed-in user (localStorage-backed, synced across tabs). */
function useSeenFriendActivityIds(userId: string | null | undefined): readonly string[] | null {
  return useSyncExternalStore(
    subscribeSeenActivity,
    () => (userId ? readSeenActivityIds(userId) : null),
    () => null
  );
}

/** Small accent dot used on nav items when friends have something new. */
function NotificationDot({ state, className = "" }: { state: FriendNotificationState; className?: string }) {
  if (!state.showDot) return null;
  return (
    <>
      <span className={`notif-dot ${className}`.trim()} aria-hidden="true" />
      <span className="sr-only">{` (${state.label})`}</span>
    </>
  );
}

function FriendActivityList({
  activity,
  seenIds,
  onSeen,
  onOpenFriend,
  onPreview,
  variant = "sidebar",
}: {
  activity: FriendActivityEvent[];
  seenIds: readonly string[] | null;
  onSeen: (activityIds: string[]) => void;
  onOpenFriend: (friend: { username?: string }) => void;
  onPreview: (id: string) => void;
  variant?: "sidebar" | "page";
}) {
  const activityKey = activity.map((event) => event.id).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const activityIds = useMemo(() => activity.map((event) => event.id), [activityKey]);
  // Freeze the seen snapshot for this visit so "New" tags stay visible while reading.
  const [initialSeenIds] = useState<readonly string[] | null>(() => seenIds);
  const newIds = useMemo(
    () => new Set(getUnseenActivityIds(activityIds, initialSeenIds)),
    [activityIds, initialSeenIds]
  );

  useEffect(() => {
    onSeen(activityIds);
  }, [activityIds, onSeen]);

  const handleSpaLink = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigateClientPath(event.currentTarget.pathname + event.currentTarget.search + event.currentTarget.hash);
  };

  return (
    <div className={`home-sidebar-activity${variant === "page" ? " friend-activity-page-list" : ""}`}>
      {activity.map((event) => {
        const media = event.type ? MEDIA_TYPE_MAP.get(event.type) : undefined;
        const isNew = newIds.has(event.id);
        return (
          <div key={event.id} className={`home-sidebar-activity-item${isNew ? " is-new" : ""}`}>
            {event.posterUrl ? (
              <img src={event.posterUrl} alt="" className="home-sidebar-activity-poster" loading="lazy" referrerPolicy="no-referrer" />
            ) : (
              <span className="home-sidebar-activity-placeholder" aria-hidden="true">
                {media?.icon ?? Icons.list}
              </span>
            )}
            <span className="min-w-0 flex-1 text-left">
              <span className="home-sidebar-activity-text">
                {isNew && <span className="activity-new-tag">New<span className="sr-only">:</span></span>}
                {event.friend.username ? (
                  <button type="button" onClick={() => onOpenFriend(event.friend)}>
                    <strong>{event.friend.displayName}</strong>
                  </button>
                ) : (
                  <strong>{event.friend.displayName}</strong>
                )}{" "}
                {event.kind === "list" ? "created a new list called " : event.kind === "finished" ? "finished " : event.kind === "started" ? "started " : "added "}
                {event.listId ? (
                  <a
                    href={`/lists/${event.listId}`}
                    onClick={handleSpaLink}
                  >
                    {event.title}
                  </a>
                ) : event.catalogId ? (
                  <a
                    href={friendActivityMediaUrl(event.catalogId)}
                    onClick={handleSpaLink}
                  >
                    {event.title}
                  </a>
                ) : event.type ? (
                  <button type="button" aria-haspopup="dialog" onClick={() => onPreview(event.id)}>
                    {event.title}
                  </button>
                ) : (
                  <span>{event.title}</span>
                )}
                {event.wishlistFriendshipId ? (
                  <> to <a
                    href={friendWishlistUrl(event.wishlistFriendshipId)}
                    onClick={handleSpaLink}
                  >Wishlist</a></>
                ) : event.kind === "wishlist" ? " to Wishlist" : null}
                {event.kind === "favorite" && " to favourites"}
              </span>
              <span className="home-sidebar-activity-meta">
                {media ? `${media.label} · ` : "Public list · "}{formatRelativeDate(event.date)}
                {event.headRating != null && event.heartRating != null ? (
                  <HeadHeartDial head={event.headRating} heart={event.heartRating} size={36} />
                ) : event.score != null ? ` · ${event.score.toFixed(1)}/5` : ""}
              </span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Friend activity list shared by the desktop sidebar and the Friends page (all viewports).
 * Rendering it with data marks the shown events as seen; events that were unseen when the
 * feed first loaded keep a "new" marker for the rest of this visit.
 */
function FriendActivityFeed({
  activity,
  seenIds,
  onSeen,
  onOpenFriend,
  workspace,
  variant = "sidebar",
}: {
  activity: FriendActivityEvent[] | undefined;
  seenIds: readonly string[] | null;
  onSeen: (activityIds: string[]) => void;
  onOpenFriend: (friend: { username?: string }) => void;
  workspace: WorkspaceData | null;
  variant?: "sidebar" | "page";
}) {
  const [previewId, setPreviewId] = useState<string | null>(null);
  const preview = activity?.find((event) => event.id === previewId);
  if (activity === undefined) {
    return <p className="home-sidebar-empty" role="status">Loading activity…</p>;
  }
  if (activity.length === 0) {
    return <p className="home-sidebar-empty">Friends’ finishes, starts, wishlist additions, favourites, and public lists will show up here.</p>;
  }
  return (
    <>
      <FriendActivityList
        activity={activity}
        seenIds={seenIds}
        onSeen={onSeen}
        onOpenFriend={onOpenFriend}
        onPreview={setPreviewId}
        variant={variant}
      />
      {preview?.type && (
        <ActivityTitleCard
          item={{ title: preview.title, type: preview.type, posterUrl: preview.posterUrl }}
          workspace={workspace}
          onClose={() => setPreviewId(null)}
        />
      )}
    </>
  );
}

function SharedListPage({ listId, friendshipId, workspace, onToast }: {
  listId?: string;
  friendshipId?: string;
  workspace?: WorkspaceData | null;
  onToast?: (message: string) => void;
}) {

  const [preview, setPreview] = useState<string | null>(null);
  const [loggingItem, setLoggingItem] = useState<Recommendation | null>(null);
  const openSpaLink = (event: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigateClientPath(href);
  };
  const customList = useQuery(api.lists.getSharedList, listId ? { listId } : "skip");
  const wishlist = useQuery(api.users.getFriendWishlist, friendshipId ? { friendshipId } : "skip");
  const list = friendshipId ? wishlist : customList;
  useEffect(() => {
    if (list && window.location.hash.startsWith("#pick-")) {
      document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "center" });
    }
  }, [list]);
  if (list === undefined) return <p className="collection-content" role="status">Loading list…</p>;
  if (!list) {
    return (
      <section className="collection-content page-sheet empty-state">
        <h1 className="text-3xl mb-2">List unavailable</h1>
        <p className="margin-note mb-4">This list may have been removed or shared with a different audience.</p>
        <a className="btn btn-ghost" href="/">Go to Head &amp; Heart</a>
      </section>
    );
  }

  return (
    <section className="collection-content page-sheet shared-list">
      {list.username && (
        <a
          className="see-all-activity-btn"
          href={`/u/${encodeURIComponent(list.username)}`}
          onClick={(event) => openSpaLink(event, `/u/${encodeURIComponent(list.username!)}`)}
        >
          @{list.username}
        </a>
      )}
      <h1 className="text-3xl my-2">{list.name}</h1>
      {customList?.description && <p className="whitespace-pre-line mb-2">{customList.description}</p>}
      <p className="margin-note">
        {list.visibility === "friends" ? "Friends only" : list.visibility === "public" ? "Public" : "Private"}
        {list.isRanked && " · Ranked"} · {list.items.length} {list.items.length === 1 ? "title" : "titles"}
      </p>
      {list.items.length === 0 && <p className="mt-4">No titles yet.</p>}
      <ol>
        {list.items.map((item, index) => {
          const itemKey = "membershipId" in item ? item.membershipId : item.key;
          const media = MEDIA_TYPE_MAP.get(item.type);
          const content = (
            <>
              {item.posterUrl ? <img src={item.posterUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
                : <span className="shared-list-placeholder" aria-hidden="true">{media?.icon}</span>}
              <span className="min-w-0">
                <span className="block text-xl">{item.title}</span>
                <span className="opacity-75">{media?.label}{item.creator && ` · ${item.creator}`}</span>
              </span>
            </>
          );
          return (
            <li key={JSON.stringify([itemKey, item.title, item.catalogId])} id={`pick-${itemKey}`} className="shared-list-item">
              {list.isRanked && <span className="text-xl tabular-nums shrink-0 whitespace-nowrap">#{index + 1}</span>}
              <div className="shared-pick">
                {item.catalogId ? (
                  <a
                    className="shared-title"
                    href={mediaPageUrl(item.catalogId)}
                    onClick={(event) => openSpaLink(event, mediaPageUrl(item.catalogId!))}
                  >
                    {content}
                  </a>
                ) : (
                  <button className="shared-title" type="button" aria-expanded={preview === itemKey}
                    onClick={() => setPreview(preview === itemKey ? null : itemKey)}>
                    {content}
                  </button>
                )}
                <WishlistAction
                  item={item}
                  listId={listId}
                  workspace={workspace}
                  extraActions={workspace ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label="Log this title"
                      onClick={() => setLoggingItem(item)}
                    >
                      Log
                    </button>
                  ) : undefined}
                />
                {preview === itemKey && (
                  <div className="shared-preview">
                    <div className="shared-preview-head">
                      <div className="shared-preview-info">
                        {item.posterUrl && <img src={item.posterUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
                        <div>
                          <p className="font-semibold">{item.title}{item.creator && ` · ${item.creator}`}</p>
                          <p className="margin-note">Not matched to a title page yet.</p>
                        </div>
                      </div>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPreview(null)}>
                        Close
                      </button>
                    </div>
                    <FindTitlePage item={item} />
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {loggingItem && workspace && (
        <MediaModal
          initialPick={loggingItem}
          workspace={workspace}
          ratingSystem={workspace.settings.ratingSystem}
          onClose={() => setLoggingItem(null)}
          onSuccess={(message) => { if (message) onToast?.(message); }}
        />
      )}
    </section>
  );
}

function UserListRoute({
  listId,
  workspace,
  onToast,
  onOpenLists,
}: {
  listId: string;
  workspace?: WorkspaceData | null;
  onToast: (message: string) => void;
  onOpenLists: () => void;
}) {
  const { isAuthenticated } = useConvexAuth();
  const isOwned = useQuery(api.lists.ownsList, isAuthenticated ? { listId } : "skip");
  if (isAuthenticated && isOwned === undefined) {
    return <p className="collection-content" role="status">Loading list…</p>;
  }
  if (isOwned) {
    return (
      <Suspense fallback={<div className="collection-content"><p role="status">Loading list…</p></div>}>
        <ListsPage
          initialListId={listId}
          workspace={workspace}
          onBack={onOpenLists}
          onToast={onToast}
        />
      </Suspense>
    );
  }
  return <SharedListPage listId={listId} workspace={workspace} onToast={onToast} />;
}

function UsernameProfileRoute({
  username,
  workspace,
  backLabel,
  onBack,
  onUsernameChanged,
  onOpenCompare,
  onOpenWrapped,
  onSignIn,
  onToast,
  entryActions,
  onOpenOwnEntry,
}: {
  username: string;
  workspace?: WorkspaceData | null;
  onOpenOwnEntry?: (entry: MediaEntry) => void;
  backLabel: string;
  onBack: () => void;
  onUsernameChanged: (nextHandle: string | undefined) => void;
  onOpenCompare: (handle: string) => void;
  onOpenWrapped?: (year: number) => void;
  onSignIn: () => void;
  onToast: (msg: string) => void;
  entryActions?: (entry: MediaEntry) => ReactNode;
}) {
  const normalizedHandle = username.trim().toLowerCase().replace(/^@+/, "");
  const workspaceIsOwn =
    Boolean(workspace?.settings.username) &&
    workspace!.settings.username!.trim().toLowerCase().replace(/^@+/, "") === normalizedHandle;
  const profileQuery = useQuery(
    api.users.getProfileByUsername,
    workspaceIsOwn ? "skip" : { username }
  );
  const ownProfile = useMemo(() => {
    if (!workspaceIsOwn || !workspace) return undefined;
    return {
      found: true as const,
      isSelf: true,
      isAuthenticatedViewer: true,
      targetUserId: workspace.userId,
      canViewFull: true,
      privacy: workspace.settings.profilePrivacy ?? ("friends" as const),
      relation: "none" as const,
      friendshipId: undefined,
      wishlistFriendshipId: undefined,
      friendCount: 0,
      settings: {
        ...workspace.settings,
        displayName: workspace.settings.displayName ?? "Journaler",
        profileShowcase: workspace.settings.profileShowcase ?? ("all" as const),
        profileVisibility: workspace.settings.profileVisibility ?? {
          showTopMovies: true,
          showJournalStats: true,
          showContributionGraph: true,
          showHeatmapAndScatter: true,
          showGoals: true,
        },
      },
      library: workspace.library,
    };
  }, [workspaceIsOwn, workspace]);
  const profile = ownProfile ?? profileQuery;
  const sendFriendRequest = useMutation(api.users.sendFriendRequest);
  const respondToFriendRequest = useMutation(api.users.respondToFriendRequest);
  const removeFriend = useMutation(api.users.removeFriend);
  const [confirmRemovalId, setConfirmRemovalId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (profile && profile.found) {
      const handle = profile.settings.username ?? normalizedHandle;
      const name = profile.settings.displayName?.trim();
      document.title =
        name && name !== "Journaler"
          ? `${name} (@${handle}) — Head & Heart`
          : `@${handle} — Head & Heart`;
    } else if (profile && !profile.found) {
      document.title = `@${normalizedHandle} — Head & Heart`;
    }
  }, [profile, normalizedHandle]);

  if (profile === undefined) {
    return (
      <div className="collection-content">
        <StatsLoadingSkeleton />
      </div>
    );
  }

  if (!profile.found) {
    return (
      <div className="collection-content">
        <section className="page-sheet empty-state">
          <h1 className="text-3xl mb-2">
            No journaler found at @{normalizedHandle}
          </h1>
          <p className="margin-note mb-5">
            Double-check the handle, or head back to Head &amp; Heart.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onBack}
          >
            {backLabel}
          </button>
        </section>
      </div>
    );
  }

  const targetUserId = profile.targetUserId;
  const friendshipId = profile.friendshipId;
  const relation: FriendRelation = profile.relation;

  const extractErr = (err: unknown, fallback: string) =>
    err instanceof ConvexError && typeof err.data === "string"
      ? err.data
      : fallback;

  const handleSendRequest = async () => {
    if (!targetUserId) return;
    setBusy(true);
    try {
      await sendFriendRequest({ targetUserId: targetUserId as Id<"users"> });
      onToast("Friend request sent.");
    } catch (err) {
      console.error("Failed to send friend request:", err);
      onToast(extractErr(err, "Could not send friend request."));
    } finally {
      setBusy(false);
    }
  };

  const handleRespond = async (accept: boolean) => {
    if (!friendshipId) return;
    setBusy(true);
    try {
      await respondToFriendRequest({ friendshipId, accept });
      onToast(accept ? "Friend request accepted!" : "Request declined.");
    } catch (err) {
      console.error("Failed to respond to request:", err);
      onToast(extractErr(err, "Could not update request."));
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (label = "Removed friend.") => {
    if (!friendshipId) return;
    setBusy(true);
    try {
      await removeFriend({ friendshipId });
      setConfirmRemovalId(null);
      onToast(label);
    } catch (err) {
      console.error("Failed to remove friend:", err);
      onToast(extractErr(err, "Could not remove friend."));
    } finally {
      setBusy(false);
    }
  };

  let headerAction: ReactNode = undefined;
  if (!profile.isSelf && profile.isAuthenticatedViewer && targetUserId) {
    if (relation === "accepted") {
      const handle = profile.settings.username ?? normalizedHandle;
      headerAction = (
        <>
          {profile.canViewFull && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onOpenCompare(handle)}
            >
              Compare tastes
            </button>
          )}
          {confirmRemovalId === friendshipId ? (
            <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Remove friend?">
              <span className="text-sm opacity-75">Remove {profile.settings.displayName ?? "friend"}?</span>
              <button type="button" className="btn btn-danger btn-sm" disabled={busy}
                onClick={() => void handleRemove()}>{busy ? "…" : "Confirm removal"}</button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                onClick={() => setConfirmRemovalId(null)}>Cancel</button>
            </div>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
              onClick={() => setConfirmRemovalId(friendshipId ?? null)}>
              Friends ✓ · Remove
            </button>
          )}
        </>
      );
    } else if (relation === "pending_outgoing") {
      headerAction = (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={busy}
          onClick={() => void handleRemove("Request cancelled.")}
        >
          Request sent · Cancel
        </button>
      );
    } else if (relation === "pending_incoming") {
      headerAction = (
        <>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={() => void handleRespond(true)}
          >
            Accept
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy}
            onClick={() => void handleRespond(false)}
          >
            Decline
          </button>
        </>
      );
    } else {
      headerAction = (
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={busy}
          onClick={() => void handleSendRequest()}
        >
          + Add friend
        </button>
      );
    }
  }

  const lockedMessage = !profile.isAuthenticatedViewer
    ? profile.privacy === "private"
      ? "This journal is private."
      : `This journal is only visible to friends of @${profile.settings.username ?? normalizedHandle}.`
    : profile.privacy === "private"
    ? "This journal is private."
    : relation === "pending_outgoing"
    ? "Friend request sent. Their journal will appear here once they accept."
    : relation === "pending_incoming"
    ? "Accept their friend request to see their journal."
    : "Add them as a friend to see their journal and ratings.";

  const lockedAction =
    !profile.isAuthenticatedViewer && !profile.canViewFull ? (
      <button
        type="button"
        className="btn btn-primary btn-sm"
        onClick={onSignIn}
      >
        Sign in to connect / view this journal
      </button>
    ) : undefined;

  const footerContent =
    !profile.isAuthenticatedViewer && profile.canViewFull ? (
      <section className="page-sheet almanac-section text-center">
        <p className="text-xl mb-1">Start your own pocket media journal</p>
        <p className="margin-note mb-4">
          Track movies, books, TV shows, video games, and board games in one place — free, exportable, and shareable with friends on your terms.
        </p>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={onSignIn}
        >
          Start your journal — free
        </button>
      </section>
    ) : undefined;

  return (
    <div className="collection-content">
      <ViewErrorBoundary>
        <Suspense fallback={<StatsLoadingSkeleton />}>
          <ProfilePage
            key={profile.settings.username ?? normalizedHandle}
            entries={profile.library}
            settings={profile.settings}
            wishlistFriendshipId={profile.wishlistFriendshipId}
            readOnly={!profile.isSelf}
            locked={!profile.canViewFull}
            lockedMessage={lockedMessage}
            lockedAction={lockedAction}
            footerContent={footerContent}
            headerAction={headerAction}
            backLabel={backLabel}
            onBack={onBack}
            onToast={onToast}
            onUsernameChanged={profile.isSelf ? onUsernameChanged : undefined}
            onOpenWrapped={profile.isSelf ? onOpenWrapped : undefined}
            entryActions={entryActions}
            onOpenOwnEntry={profile.isSelf ? onOpenOwnEntry : undefined}
          />
        </Suspense>
      </ViewErrorBoundary>
    </div>
  );
}

export default function App() {
  const { isLoading: authLoading, isAuthenticated } = useConvexAuth();
  const { isAuthenticated: hasAuthToken } = useAuthProviderState();
  const storedAuthUserId = useMemo(() => {
    void isAuthenticated;
    void authLoading;
    return getStoredAuthUserId();
  }, [isAuthenticated, authLoading]);
  const [socialEnabled, setSocialEnabled] = useState(false);
  const [route, setRoute] = useState<AppRoute>(() => parseRoutePath(window.location.pathname));
  const [home, setHomeState] = useState<HomeUiState>(() => parseHomeState(window.location.search));
  const homeRef = useRef(home);
  const routeRef = useRef(route);
  useEffect(() => {
    homeRef.current = home;
  }, [home]);
  useEffect(() => {
    routeRef.current = route;
  }, [route]);
  const [profileBackView, setProfileBackView] = useState<View | null>(null);
  const [theme, toggleTheme] = useTheme();
  const searchFocusRef = useRef<(() => void) | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [importSourceHint, setImportSourceHint] = useState<string | null>(() => {
    try {
      const stored = sessionStorage.getItem(PENDING_IMPORT_KEY);
      return stored && stored !== "any" ? stored : null;
    } catch {
      return null;
    }
  });

  const {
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
    inspectingKey,
    wrappedYear,
    wrappedSlide,
  } = home;
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const socialImmediate =
    isAuthenticated && route.kind === "home" && (view === "friends" || view === "profile");

  useEffect(() => {
    if (!isAuthenticated || socialImmediate || socialEnabled) return;
    let cancelled = false;
    const enable = () => {
      if (!cancelled) setSocialEnabled(true);
    };
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(enable, { timeout: 1200 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback(id);
      };
    }
    const timer = setTimeout(enable, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isAuthenticated, socialImmediate, socialEnabled]);

  const writeHomeUrl = useCallback(
    (
      state: HomeUiState,
      mode: "push" | "replace" = "push",
      hash?: string,
      historyState?: Record<string, unknown>
    ) => {
      const url = serializeHomeState(state, hash);
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (mode === "replace") {
        window.history.replaceState(
          historyState ?? window.history.state ?? {},
          "",
          url
        );
      } else if (url !== current || historyState) {
        window.history.pushState(historyState ?? {}, "", url);
      }
    },
    []
  );

  const updateHome = useCallback(
    (
      patch: Partial<HomeUiState> | ((prev: HomeUiState) => Partial<HomeUiState>),
      mode: "push" | "replace" = "push",
      historyState?: Record<string, unknown>
    ) => {
      const prev = homeRef.current;
      const partial = typeof patch === "function" ? patch(prev) : patch;
      const next = { ...prev, ...partial };
      homeRef.current = next;
      setHomeState(next);
      if (routeRef.current.kind !== "home") {
        const nextRoute: AppRoute = { kind: "home" };
        routeRef.current = nextRoute;
        setRoute(nextRoute);
      }
      writeHomeUrl(next, mode, undefined, historyState);
    },
    [writeHomeUrl]
  );

  const navigate = useCallback(
    (path: RoutePath, hash?: string) => {
      const cleanHash = hash ? hash.replace(/^#/, "") : "";
      const nextRoute = parseRoutePath(path);
      let targetBase: string = path;
      if (nextRoute.kind === "home") {
        const nextHome = { ...homeRef.current, view: "home" as const };
        homeRef.current = nextHome;
        setHomeState(nextHome);
        targetBase = serializeHomeState(nextHome);
      }
      const targetUrl = cleanHash ? `${targetBase}#${cleanHash}` : targetBase;
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (cleanHash === "auth-card") {
        try {
          const path = `${window.location.pathname}${window.location.search}`;
          if (path !== "/" && !path.startsWith("/?")) {
            sessionStorage.setItem("headandheart_return_to", path);
          }
        } catch {
          /* ignore */
        }
      }
      if (current !== targetUrl) {
        window.history.pushState({}, "", targetUrl);
      }
      routeRef.current = nextRoute;
      setRoute(nextRoute);
      if (nextRoute.kind !== "profile" && nextRoute.kind !== "compare") {
        setProfileBackView(null);
      }
      if (cleanHash) {
        window.requestAnimationFrame(() => scrollToElementById(cleanHash));
      } else {
        window.scrollTo({ top: 0, behavior: "instant" });
      }
    },
    []
  );

  const handleSignedIn = useCallback(() => {
    let pendingImport: string | null = null;
    try {
      pendingImport = sessionStorage.getItem(PENDING_IMPORT_KEY);
      if (pendingImport) sessionStorage.removeItem(PENDING_IMPORT_KEY);
    } catch {
      /* ignore */
    }
    if (!pendingImport) return;
    // Clear any "return to /import" destination so we land on the journal and
    // open the import modal directly.
    try {
      sessionStorage.removeItem("headandheart_return_to");
    } catch {
      /* ignore */
    }
    setImportSourceHint(pendingImport === "any" ? null : pendingImport);
    navigate("/");
    setShowImport(true);
  }, [navigate]);

  useEffect(() => {
    if (!isAuthenticated || route.kind !== "home") return;
    let destination = new URLSearchParams(window.location.search).get("returnTo");
    if (!destination) {
      try {
        const remembered = sessionStorage.getItem("headandheart_return_to");
        if (remembered) {
          sessionStorage.removeItem("headandheart_return_to");
          destination = remembered;
        }
      } catch {
        /* ignore */
      }
    }
    if (!destination) return;
    if (destination === "/import") {
      navigate("/import");
      return;
    }
    if (/^\/(?:u|compare)\/[^/?#]+$/.test(destination) || /^\/(?:lists|media)\/[a-zA-Z0-9_-]{1,80}(?:#pick-[a-zA-Z0-9_-]{1,80})?$/.test(destination)) {
      window.location.replace(destination);
    }
  }, [isAuthenticated, route.kind, navigate]);

  const navigateToSignIn = useCallback(() => {
    try {
      const path = `${window.location.pathname}${window.location.search}`;
      if (path !== "/" && !path.startsWith("/?")) {
        sessionStorage.setItem("headandheart_return_to", path);
      }
    } catch {
      /* ignore */
    }
    navigate("/", "auth-card");
  }, [navigate]);

  useEffect(() => {
    const syncFromLocation = () => {
      const nextRoute = parseRoutePath(window.location.pathname);
      routeRef.current = nextRoute;
      setRoute(nextRoute);
      if (nextRoute.kind === "home") {
        const parsed = parseHomeState(window.location.search);
        homeRef.current = parsed;
        setHomeState(parsed);
      }
      const hash = window.location.hash.replace(/^#/, "");
      if (hash) {
        scrollToElementById(hash);
      }
    };
    window.addEventListener("popstate", syncFromLocation);
    window.addEventListener("hashchange", syncFromLocation);
    return () => {
      window.removeEventListener("popstate", syncFromLocation);
      window.removeEventListener("hashchange", syncFromLocation);
    };
  }, []);

  useEffect(() => {
    if (home.inspectingKey) return;
    const initialHash = window.location.hash.replace(/^#/, "");
    if (initialHash) {
      scrollToElementById(initialHash);
    }
  }, [route, home.inspectingKey]);

  useEffect(() => {
    let title = "Head & Heart — Pocket Media Journal for Movies, Books, TV & Games";
    let canonicalPath = "/";
    if (route.kind === "home" && view === "settings") title = "Settings — Head & Heart";
    if (route.kind === "manualreview") title = "Manual title review — Head & Heart";
    if (route.kind === "about") {
      title = "About Head & Heart — 2D Rating System & Cross-Media Journal";
      canonicalPath = "/about";
    } else if (route.kind === "import") {
      title = "Import from Letterboxd, Goodreads, StoryGraph, IMDb & BGG — Head & Heart";
      canonicalPath = "/import";
    } else if (route.kind === "manualreview") {
      canonicalPath = "/manualreview";
    } else if (route.kind === "profile") {
      const handle = route.username.toLowerCase();
      title = `@${handle} — Head & Heart`;
      canonicalPath = `/u/${encodeURIComponent(handle)}`;
    } else if (route.kind === "review") {
      title = "Review — Head & Heart";
      canonicalPath = `/r/${route.reviewId}`;
    } else if (route.kind === "media") {
      title = "Media — Head & Heart";
      canonicalPath = `/media/${route.id}`;
    } else if (route.kind === "friendWishlist") {
      title = "Wishlist — Head & Heart";
      canonicalPath = friendWishlistUrl(route.friendshipId);
    } else if (route.kind === "list") {
      title = "List — Head & Heart";
      canonicalPath = `/lists/${route.listId}`;
    } else if (route.kind === "compare") {
      const handle = route.username.toLowerCase();
      title = `Taste match with @${handle} — Head & Heart`;
      canonicalPath = `/compare/${encodeURIComponent(handle)}`;
    }
    if (route.kind !== "review") document.title = title;

    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    canonical.href = `https://headandheart.app${canonicalPath}`;

    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const hasFilterState =
      route.kind === "list" ||
      route.kind === "friendWishlist" ||
      route.kind === "compare" ||
      route.kind === "manualreview" ||
      (route.kind === "home" &&
      Boolean(
        layout !== "shelf" ||
          zone !== null ||
          zoneSort !== "recent" ||
          zoneScreen !== "all" ||
          statusFilter !== "all" ||
          typeFilter !== "all" ||
          tagFilter ||
          searchQuery ||
          sortOption !== "dateNewest" ||
          ratingTypeFilter !== "all" ||
          inspectingKey ||
          view !== "home" ||
          wrappedYear !== undefined ||
          wrappedSlide !== undefined
      ));
    if (hasFilterState) {
      if (!robots) {
        robots = document.createElement("meta");
        robots.name = "robots";
        document.head.appendChild(robots);
      }
      robots.content = "noindex,follow";
    } else if (robots) {
      robots.remove();
    }
  }, [route, layout, zone, zoneSort, zoneScreen, statusFilter, typeFilter, tagFilter, searchQuery, sortOption, ratingTypeFilter, inspectingKey, view, wrappedYear, wrappedSlide]);

  const [cachedWorkspace, setCachedWorkspaceState] = useState<WorkspaceData | null>(() =>
    getCachedWorkspace()
  );
  const [toast, setToast] = useState<string | null>(null);

  // Global modals lifted to App so they work from any view (Journal or Stats)
  const [showAddModal, setShowAddModal] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [recommendationLogItem, setRecommendationLogItem] = useState<Recommendation | null>(null);

  const canQueryWorkspace = isAuthenticated || hasAuthToken;
  const liveEntries = useQuery(
    api.mediaEntries.getWorkspaceData,
    canQueryWorkspace ? {} : "skip"
  ) as Omit<WorkspaceData, "settings"> | null | undefined;
  const liveSettings = useQuery(
    api.users.getUserSettings,
    canQueryWorkspace ? {} : "skip"
  ) as UserSettings | undefined;
  const liveWorkspace = useMemo<WorkspaceData | null | undefined>(() => {
    if (liveEntries === undefined || liveSettings === undefined) return undefined;
    if (liveEntries === null) return null;
    return { ...liveEntries, settings: liveSettings };
  }, [liveEntries, liveSettings]);

  // Resolve the current user ID locally from the auth token/cached workspace
  // instead of paying a separate getCurrentUserId query round-trip.
  const currentUserId: string | null =
    liveWorkspace?.userId ?? storedAuthUserId ?? cachedWorkspace?.userId ?? null;

  // Friend notification dot: pending incoming requests + unseen friend activity.
  // Same queries as the sidebar/Friends page, so Convex shares the subscriptions.
  // These social queries are deferred until idle (or until a social view opens)
  // so they never compete with the journal's first data load.
  const socialActive = isAuthenticated && (socialEnabled || socialImmediate);
  const friendNotificationsEnabled = socialActive;
  const { data: notificationSummary } = useOptionalQuery(
    api.users.getFriendNotificationSummary,
    friendNotificationsEnabled ? {} : "skip"
  );
  const { data: notificationActivity } = useOptionalQuery(
    api.users.getFriendActivity,
    friendNotificationsEnabled ? {} : "skip"
  );
  const seenActivityIds = useSeenFriendActivityIds(friendNotificationsEnabled ? currentUserId : null);
  const friendNotification = useMemo(
    () =>
      getFriendNotificationState({
        incomingRequestCount: notificationSummary?.incomingRequestCount ?? 0,
        activityIds: (notificationActivity ?? []).map((event) => event.id),
        seenIds: seenActivityIds,
      }),
    [notificationSummary, notificationActivity, seenActivityIds]
  );
  const handleFriendActivitySeen = useCallback(
    (activityIds: string[]) => {
      if (typeof currentUserId === "string") markFriendActivitySeen(currentUserId, activityIds);
    },
    [currentUserId]
  );

  const [colorTheme, setColorTheme, resetColorTheme] = useColorTheme(
    liveWorkspace?.settings.colorTheme
  );

  // Discard legacy signup drafts without applying them to another account.
  useEffect(() => {
    clearPendingProfile();
    try { localStorage.removeItem(PENDING_RATING_SYSTEM_KEY); } catch { /* storage disabled */ }
  }, []);

  // Sync live workspace into localStorage without blocking the main thread.
  useEffect(() => {
    if (liveWorkspace) {
      scheduleCachedWorkspaceWrite(liveWorkspace);
    }
  }, [liveWorkspace]);

  // Drop stale cached data when auth ends or a different user signs in.
  useEffect(() => {
    const signedOut = !authLoading && !isAuthenticated;
    const differentUser =
      isAuthenticated &&
      typeof currentUserId === "string" &&
      cachedWorkspace !== null &&
      cachedWorkspace.userId !== currentUserId;
    if (signedOut || differentUser) {
      clearWorkspaceCache();
    }
  }, [authLoading, isAuthenticated, currentUserId, cachedWorkspace]);

  // Auto-dismiss toasts
  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const cacheMatchesCurrentUser =
    cachedWorkspace === null
      ? true
      : storedAuthUserId
      ? cachedWorkspace.userId === storedAuthUserId
      : liveWorkspace?.userId
      ? cachedWorkspace.userId === liveWorkspace.userId
      : !isAuthenticated;
  const workspace = liveWorkspace ?? (cacheMatchesCurrentUser ? cachedWorkspace : null);
  const ratingSystem: RatingSystem = workspace?.settings.ratingSystem ?? "head_heart";
  // Show the persistent authenticated shell as soon as a stored token or cached
  // snapshot exists; signed-out first-time visitors see LandingPage immediately.
  const hasWorkspaceShell =
    isAuthenticated ||
    (authLoading &&
      (Boolean(storedAuthUserId) ||
        (cachedWorkspace !== null && cacheMatchesCurrentUser)));
  const showWelcome = !hasWorkspaceShell;
  const isReadOnly = !isAuthenticated;
  const renderProfileEntryActions = useCallback((entry: MediaEntry): ReactNode => {
    if (!workspace || isReadOnly) return null;
    const item: Recommendation = {
      title: entry.title,
      type: entry.type,
      creator: entry.creator,
      posterUrl: entry.posterUrl,
      catalogId: entry.catalogId,
    };
    return (
      <WishlistAction
        item={item}
        workspace={workspace}
        extraActions={(
          <button type="button" className="btn btn-ghost btn-sm" aria-label="Log this title" onClick={() => setRecommendationLogItem(item)}>
            Log
          </button>
        )}
      />
    );
  }, [workspace, isReadOnly]);
  const openOwnProfileEntry = useCallback((entry: MediaEntry) => {
    updateHome({ view: "home", inspectingKey: { id: entry._id, status: "library" } }, "push");
  }, [updateHome]);
  const myUsername = workspace?.settings.username;
  const isViewingOwnUsernameRoute =
    route.kind === "profile" &&
    Boolean(myUsername) &&
    route.username.trim().toLowerCase() === myUsername!.trim().toLowerCase();

  const showingFriends = route.kind === "home" && view === "friends";
  const showProfileNav = hasWorkspaceShell && (
    isViewingOwnUsernameRoute || (route.kind === "home" && view === "profile") || showingFriends
  );
  const myFriendCount = notificationSummary?.friendCount;

  const handleWrappedSlideChange = useCallback(
    (slide: number) => updateHome({ wrappedSlide: slide }, "replace"),
    [updateHome]
  );

  const replaceWithProfileUrl = useCallback(
    (nextHandle: string | undefined) => {
      setProfileBackView(null);
      if (nextHandle) {
        const targetPath = `/u/${encodeURIComponent(nextHandle)}` as RoutePath;
        window.history.replaceState({}, "", targetPath);
        const nextRoute: AppRoute = { kind: "profile", username: nextHandle };
        routeRef.current = nextRoute;
        setRoute(nextRoute);
      } else {
        const nextRoute: AppRoute = { kind: "home" };
        const nextHome = { ...homeRef.current, view: "profile" as const };
        routeRef.current = nextRoute;
        homeRef.current = nextHome;
        setRoute(nextRoute);
        setHomeState(nextHome);
        writeHomeUrl(nextHome, "replace");
      }
    },
    [writeHomeUrl]
  );

  const openHomeView = useCallback(
    (nextView: View) => {
      setProfileBackView(null);
      if (nextView === "profile") {
        if (myUsername) {
          navigate(`/u/${encodeURIComponent(myUsername)}`);
          return;
        }
      }
      const next =
        nextView === "home"
          ? {
              ...homeRef.current,
              view: "home" as const,
              layout: "shelf" as const,
              zone: null,
              zoneSort: "recent" as const,
              zoneScreen: "all" as const,
              statusFilter: "all" as const,
              typeFilter: "all" as const,
              tagFilter: null,
              searchQuery: "",
              sortOption: "dateNewest" as const,
              ratingTypeFilter: "all" as const,
              inspectingKey: null,
            }
          : { ...homeRef.current, view: nextView };
      homeRef.current = next;
      setHomeState(next);
      if (routeRef.current.kind !== "home") {
        const nextRoute: AppRoute = { kind: "home" };
        routeRef.current = nextRoute;
        setRoute(nextRoute);
      }
      writeHomeUrl(next, "push");
      window.scrollTo({ top: 0, behavior: "instant" });
    },
    [myUsername, navigate, writeHomeUrl]
  );

  const openFriendProfile = (handle: string) => {
    setProfileBackView("friends");
    navigate(`/u/${encodeURIComponent(handle)}`);
  };

  const handleOpenAdd = useCallback(() => {
    if (isReadOnly) return;
    if (route.kind !== "home") navigate("/");
    else updateHome({ view: "home" }, "replace");
    setShowAddModal(true);
  }, [isReadOnly, route, navigate, updateHome]);

  const handleSearchChange = useCallback(
    (q: string) => updateHome({ searchQuery: q }, "replace"),
    [updateHome]
  );
  const handleStatusFilterChange = useCallback(
    (f: StatusFilter) => updateHome({ statusFilter: f, inspectingKey: null }, "push"),
    [updateHome]
  );
  const handleTypeFilterChange = useCallback(
    (f: MediaType | "all") => updateHome({ typeFilter: f, inspectingKey: null }, "push"),
    [updateHome]
  );
  const handleTagFilterChange = useCallback(
    (t: string | null) => updateHome({ tagFilter: t, inspectingKey: null }, "push"),
    [updateHome]
  );
  const handleSortOptionChange = useCallback(
    (s: SortOption) => updateHome({ sortOption: s }, "push"),
    [updateHome]
  );
  const handleRatingTypeFilterChange = useCallback(
    (f: RatingTypeFilter) =>
      updateHome((prev) => {
        const isHeadHeartSort =
          prev.sortOption === "ratingHead" ||
          prev.sortOption === "ratingHeart" ||
          prev.sortOption === "ratingDiff";
        return {
          ratingTypeFilter: f,
          ...(isHeadHeartSort && f !== "all" && f !== "head_heart"
            ? { sortOption: "rating" as const }
            : {}),
          inspectingKey: null,
        };
      }, "push"),
    [updateHome]
  );
  const handleInspectKeyChange = useCallback(
    (next: InspectingKey | null) => {
      const currentState =
        (typeof window !== "undefined"
          ? (window.history.state as
              | { hhRoomOrigin?: boolean; hhItemFromHere?: boolean }
              | null)
          : null) ?? {};
      if (next) {
        updateHome(
          { inspectingKey: next },
          "push",
          {
            ...(currentState.hhRoomOrigin ? { hhRoomOrigin: true } : {}),
            hhItemFromHere: true,
          }
        );
        return;
      }
      if (currentState.hhItemFromHere) {
        window.history.back();
        return;
      }
      updateHome({ inspectingKey: null }, "replace");
    },
    [updateHome]
  );
  const handleLayoutChange = useCallback(
    (nextLayout: HomeLayout) => {
      updateHome(
        (prev) => ({
          layout: nextLayout,
          inspectingKey: null,
          ...(nextLayout === "shelf" && !prev.zone
            ? {
                statusFilter: "all" as const,
                typeFilter: "all" as const,
                tagFilter: null,
                ratingTypeFilter: "all" as const,
                sortOption: "dateNewest" as const,
                searchQuery: "",
              }
            : {}),
        }),
        "replace"
      );
    },
    [updateHome]
  );
  const handleOpenRoomZone = useCallback(
    (nextZone: RoomZoneId) => {
      updateHome(
        {
          view: "home",
          layout: "shelf",
          zone: nextZone,
          zoneSort: "recent",
          zoneScreen: "all",
          statusFilter: "all",
          typeFilter: "all",
          tagFilter: null,
          searchQuery: "",
          sortOption: "dateNewest",
          ratingTypeFilter: "all",
          inspectingKey: null,
        },
        "push",
        { hhRoomOrigin: true }
      );
    },
    [updateHome]
  );
  const handleExitRoomZone = useCallback(() => {
    const fromRoom =
      typeof window !== "undefined" &&
      Boolean((window.history.state as { hhRoomOrigin?: boolean } | null)?.hhRoomOrigin);
    if (fromRoom) {
      window.history.back();
      return;
    }
    updateHome(
      {
        zone: null,
        layout: "shelf",
        zoneSort: "recent",
        zoneScreen: "all",
        statusFilter: "all",
        typeFilter: "all",
        tagFilter: null,
        searchQuery: "",
        inspectingKey: null,
      },
      "replace",
      {}
    );
  }, [updateHome]);
  const handleZoneSortChange = useCallback(
    (nextSort: RoomZoneSort) => updateHome({ zoneSort: nextSort }, "replace"),
    [updateHome]
  );
  const handleZoneScreenChange = useCallback(
    (nextScreen: RoomScreenFilter) => updateHome({ zoneScreen: nextScreen }, "replace"),
    [updateHome]
  );
  const handleOpenTagJournal = useCallback(
    (tag: string) => {
      updateHome(
        {
          view: "home",
          layout: "journal",
          zone: null,
          tagFilter: tag,
          searchQuery: "",
          statusFilter: "all",
          typeFilter: "all",
          ratingTypeFilter: "all",
          inspectingKey: null,
        },
        "push"
      );
    },
    [updateHome]
  );
  const handleOpenCollection = useCallback(
    (status: "wishlist" | "dnf") => {
      setProfileBackView(null);
      updateHome(
        {
          view: "home",
          layout: "journal",
          zone: null,
          zoneSort: "recent",
          zoneScreen: "all",
          statusFilter: status,
          typeFilter: "all",
          tagFilter: null,
          searchQuery: "",
          sortOption: "dateNewest",
          ratingTypeFilter: "all",
          inspectingKey: null,
        },
        "push"
      );
      window.scrollTo({ top: 0, behavior: "instant" });
    },
    [updateHome]
  );

  return (
    <>
      <Header
        route={route}
        onNavigate={navigate}
        currentView={view}
        onViewChange={openHomeView}
        searchQuery={searchQuery}
        onSearchChange={handleSearchChange}
        searchFocusRef={searchFocusRef}
        theme={theme}
        onThemeToggle={toggleTheme}
        isEffectivelyAuthenticated={hasWorkspaceShell}
        readOnly={isReadOnly}
        friendNotification={friendNotification}
        onAddClick={handleOpenAdd}
        wishlistCount={workspace?.wishlist.length ?? 0}
        dnfCount={workspace?.dnf?.length ?? 0}
        onOpenCollection={handleOpenCollection}
        onOpenImport={() => {
          setImportSourceHint(null);
          setShowImport(true);
        }}
        onOpenExport={() => setShowExport(true)}
        onSignOut={() => {
          clearAllCaches();
          resetColorTheme();
          setCachedWorkspaceState(null);
          setSocialEnabled(false);
        }}
      />

      <main className="app-main">
        {showProfileNav && (
          <nav className="collection-content profile-subnav" aria-label="Profile sections" onKeyDown={handleTabListKeyDown}>
            <button
              type="button"
              className={`status-pill${showingFriends ? "" : " active"}`}
              aria-current={!showingFriends ? "page" : undefined}
              onClick={() => openHomeView("profile")}
            >
              Profile
            </button>
            <button
              type="button"
              className={`status-pill${showingFriends ? " active" : ""}`}
              aria-current={showingFriends ? "page" : undefined}
              onFocus={warmFriendsPage}
              onPointerEnter={warmFriendsPage}
              onClick={() => openHomeView("friends")}
            >
              Friends{myFriendCount !== undefined ? ` (${myFriendCount})` : ""}
              <NotificationDot state={friendNotification} />
            </button>
          </nav>
        )}
        {route.kind === "about" ? (
          <ViewErrorBoundary>
            <Suspense fallback={<div className="collection-content"><LoadingSkeleton /></div>}>
              <AboutPage
                isAuthenticated={hasWorkspaceShell}
                onNavigate={navigate}
                theme={theme}
                onThemeToggle={toggleTheme}
              />
            </Suspense>
          </ViewErrorBoundary>
        ) : route.kind === "import" ? (
          <ViewErrorBoundary>
            <Suspense fallback={<div className="collection-content"><LoadingSkeleton /></div>}>
              <ImportGuidePage
                isAuthenticated={hasWorkspaceShell}
                onNavigate={navigate}
                onStartImport={(sourceId) => {
                  const hint = sourceId && sourceId !== "any" ? sourceId : null;
                  setImportSourceHint(hint);
                  if (hasWorkspaceShell) {
                    navigate("/");
                    setShowImport(true);
                  } else {
                    try {
                      sessionStorage.setItem("headandheart_open_signup", "1");
                      sessionStorage.setItem(PENDING_IMPORT_KEY, hint ?? "any");
                    } catch {
                      /* ignore */
                    }
                    navigate("/", "auth-card");
                  }
                }}
                theme={theme}
                onThemeToggle={toggleTheme}
              />
            </Suspense>
          </ViewErrorBoundary>
        ) : route.kind === "manualreview" ? (
          <ViewErrorBoundary>
            <Suspense fallback={<div className="collection-content"><p role="status">Loading review…</p></div>}>
              <ManualReviewPage />
            </Suspense>
          </ViewErrorBoundary>
        ) : route.kind === "friendWishlist" ? (
          <ViewErrorBoundary>
            <SharedListPage key={route.friendshipId} friendshipId={route.friendshipId} workspace={workspace} onToast={setToast} />
          </ViewErrorBoundary>
        ) : route.kind === "list" ? (
          <ViewErrorBoundary>
            <UserListRoute listId={route.listId} workspace={workspace} onToast={setToast} onOpenLists={() => openHomeView("lists")} />
          </ViewErrorBoundary>
        ) : route.kind === "review" ? (
          <ViewErrorBoundary><PublicReviewPage key={route.reviewId} reviewId={route.reviewId} /></ViewErrorBoundary>
        ) : route.kind === "media" ? (
          <ViewErrorBoundary>
            <MediaPage
              key={route.id}
              id={route.id}
              workspace={workspace}
              onToast={setToast}
              onOpenUsernameProfile={(handle) => navigate(`/u/${encodeURIComponent(handle)}`)}
            />
          </ViewErrorBoundary>
        ) : route.kind === "compare" ? (
          <ViewErrorBoundary>
            <Suspense fallback={<div className="collection-content"><StatsLoadingSkeleton /></div>}>
              <CompareView
                username={route.username}
                isAuthenticated={isAuthenticated}
                workspace={workspace}
                onBack={() => navigate(`/u/${encodeURIComponent(route.username)}`)}
                onSignIn={navigateToSignIn}
              />
            </Suspense>
          </ViewErrorBoundary>
        ) : route.kind === "profile" ? (
          <UsernameProfileRoute
            username={route.username}
            workspace={workspace}
            backLabel={
              profileBackView === "friends" && hasWorkspaceShell
                ? "← Back to Friends"
                : hasWorkspaceShell
                ? "← Back to Room"
                : "← Back to Home"
            }
            onBack={() => {
              const targetView = profileBackView;
              setProfileBackView(null);
              if (targetView && hasWorkspaceShell) {
                openHomeView(targetView);
              } else {
                navigate("/");
              }
            }}
            onUsernameChanged={replaceWithProfileUrl}
            onOpenCompare={(handle) => navigate(`/compare/${encodeURIComponent(handle)}`)}
            onOpenWrapped={(yr) => {
              updateHome({ view: "wrapped", wrappedYear: yr, wrappedSlide: 0 }, "push");
            }}
            onSignIn={navigateToSignIn}
            onToast={(msg) => setToast(msg)}
            entryActions={renderProfileEntryActions}
            onOpenOwnEntry={openOwnProfileEntry}
          />
        ) : (
          <>
            {hasWorkspaceShell && (
              view === "home" ? (
                <div className={`home-layout ${zone ? "is-zone" : layout === "shelf" ? "is-room" : "is-journal-view"}`}>
                  <div className="home-main">
                    <Content
                      workspace={workspace}
                      layout={layout}
                      onLayoutChange={handleLayoutChange}
                      zone={zone}
                      zoneSort={zoneSort}
                      zoneScreen={zoneScreen}
                      onZoneSortChange={handleZoneSortChange}
                      onZoneScreenChange={handleZoneScreenChange}
                      onOpenZone={handleOpenRoomZone}
                      onExitZone={handleExitRoomZone}
                      onOpenTagJournal={handleOpenTagJournal}
                      statusFilter={statusFilter}
                      onStatusFilterChange={handleStatusFilterChange}
                      typeFilter={typeFilter}
                      onTypeFilterChange={handleTypeFilterChange}
                      tagFilter={tagFilter}
                      onTagFilterChange={handleTagFilterChange}
                      sortOption={sortOption}
                      onSortOptionChange={handleSortOptionChange}
                      ratingTypeFilter={ratingTypeFilter}
                      onRatingTypeFilterChange={handleRatingTypeFilterChange}
                      searchQuery={deferredSearchQuery}
                      onSearchChange={handleSearchChange}
                      onFocusSearch={() => searchFocusRef.current?.()}
                      ratingSystem={ratingSystem}
                      readOnly={isReadOnly}
                      showAddModal={showAddModal}
                      onOpenAddModal={() => setShowAddModal(true)}
                      onCloseAddModal={() => setShowAddModal(false)}
                      inspectingKey={inspectingKey}
                      onInspectKeyChange={handleInspectKeyChange}
                      onToast={setToast}
                      onOpenUsernameProfile={(handle) => {
                        setProfileBackView("home");
                        navigate(`/u/${encodeURIComponent(handle)}`);
                      }}
                    />
                  </div>
                </div>
              ) : view === "settings" ? (
                isReadOnly || !workspace ? (
                  <p role="status">Loading settings…</p>
                ) : (
                  <SettingsPage
                    ratingSystem={ratingSystem}
                    settings={workspace.settings}
                    entries={workspace.library}
                    theme={theme}
                    onThemeToggle={toggleTheme}
                    colorTheme={colorTheme}
                    onColorThemeChange={setColorTheme}
                    onOpenImport={() => {
                      setImportSourceHint(null);
                      setShowImport(true);
                    }}
                    onOpenExport={() => setShowExport(true)}
                    onToast={setToast}
                  />
                )
              ) : view === "stats" ? (
                <div className="collection-content">
                  <ViewErrorBoundary>
                    <Suspense fallback={<StatsLoadingSkeleton />}>
                      {workspace ? (
                        <StatsView
                          entries={workspace.library}
                          ratingSystem={ratingSystem}
                          statsVisibility={workspace.settings.statsVisibility}
                          readOnly={isReadOnly}
                          onBack={() => openHomeView("home")}
                          onToast={(msg) => setToast(msg)}
                        />
                      ) : (
                        <StatsLoadingSkeleton />
                      )}
                    </Suspense>
                  </ViewErrorBoundary>
                </div>
              ) : view === "wrapped" ? (
                <div className="collection-content">
                  <ViewErrorBoundary>
                    <Suspense fallback={<StatsLoadingSkeleton />}>
                      {workspace ? (
                        <WrappedView
                          entries={workspace.library}
                          initialYear={wrappedYear}
                          initialSlide={wrappedSlide ?? 0}
                          displayName={workspace.settings.displayName}
                          onSlideChange={handleWrappedSlideChange}
                          onBack={() => openHomeView("profile")}
                        />
                      ) : (
                        <StatsLoadingSkeleton />
                      )}
                    </Suspense>
                  </ViewErrorBoundary>
                </div>
              ) : view === "lists" ? (
                <div className="collection-content">
                  <ViewErrorBoundary>
                    <Suspense fallback={<StatsLoadingSkeleton />}>
                      <ListsPage
                        workspace={workspace}
                        onBack={() => openHomeView("home")}
                        onToast={(msg) => setToast(msg)}
                        onInspectItem={(itemStatus, itemId) => {
                          updateHome(
                            {
                              ...(itemStatus === "dnf" ? { statusFilter: "dnf" as const } : {}),
                              inspectingKey: { id: itemId, status: itemStatus },
                              view: "home",
                            },
                            "push"
                          );
                        }}
                      />
                    </Suspense>
                  </ViewErrorBoundary>
                </div>
              ) : view === "profile" ? (
                <div className="collection-content">
                  <ViewErrorBoundary>
                    <Suspense fallback={<StatsLoadingSkeleton />}>
                      {workspace ? (
                        <ProfilePage
                          entries={workspace.library}
                          settings={workspace.settings}
                          onBack={() => openHomeView("home")}
                          onToast={(msg) => setToast(msg)}
                          onUsernameChanged={replaceWithProfileUrl}
                          onOpenWrapped={(yr) => {
                            updateHome({ view: "wrapped", wrappedYear: yr, wrappedSlide: 0 }, "push");
                          }}
                          entryActions={renderProfileEntryActions}
                          onOpenOwnEntry={openOwnProfileEntry}
                        />
                      ) : (
                        <StatsLoadingSkeleton />
                      )}
                    </Suspense>
                  </ViewErrorBoundary>
                </div>
              ) : (
                <div className="collection-content">
                  <ViewErrorBoundary>
                    <Suspense fallback={<p className="page-sheet margin-note" role="status">Loading friends…</p>}>
                      <FriendsPage
                        onToast={(msg) => setToast(msg)}
                        onOpenUsernameProfile={openFriendProfile}
                        activitySection={(
                          <section className="page-sheet almanac-section friend-activity-section" aria-labelledby="friend-activity-heading">
                            <h2 id="friend-activity-heading" className="stats-section-title">Friend Activity</h2>
                            <FriendActivityFeed
                              variant="page"
                              activity={notificationActivity}
                              seenIds={seenActivityIds}
                              onSeen={handleFriendActivitySeen}
                              onOpenFriend={(friend) => {
                                if (!friend.username) return;
                                openFriendProfile(friend.username);
                              }}
                              workspace={workspace}
                            />
                          </section>
                        )}
                      />
                    </Suspense>
                  </ViewErrorBoundary>
                </div>
              )
            )}

            {showWelcome && (
              <ViewErrorBoundary>
                <Suspense fallback={<div className="collection-content"><LoadingSkeleton /></div>}>
                  <LandingPage
                    authCard={(
                      <SignInForm
                        importSourceName={getImportSource(importSourceHint)?.name}
                        onSignedIn={handleSignedIn}
                      />
                    )}
                    onNavigate={navigate}
                    theme={theme}
                    onThemeToggle={toggleTheme}
                  />
                </Suspense>
              </ViewErrorBoundary>
            )}
          </>
        )}
      </main>

      {/* Mobile bottom bar sits outside sticky <header> to prevent fixed-positioning glitches */}
      {hasWorkspaceShell && (route.kind === "home" || route.kind === "profile" || route.kind === "list" || route.kind === "friendWishlist" || route.kind === "media" || route.kind === "compare") && (
        <nav className="mobile-bottom-nav md:hidden" aria-label="Primary navigation">
          <button
            className={route.kind === "home" && view === "home" ? "active" : ""}
            aria-current={route.kind === "home" && view === "home" ? "page" : undefined}
            onClick={() => openHomeView("home")}
          >
            {Icons.home}
            <span>Room</span>
          </button>
          <button
            className={route.kind === "home" && view === "stats" ? "active" : ""}
            aria-current={route.kind === "home" && view === "stats" ? "page" : undefined}
            onClick={() => openHomeView("stats")}
          >
            {Icons.chart}
            <span>Stats</span>
          </button>
          <button
            className={
              (route.kind === "home" && (view === "profile" || view === "friends" || view === "wrapped")) ||
              route.kind === "compare" ||
              isViewingOwnUsernameRoute
                ? "active"
                : ""
            }
            aria-current={(route.kind === "home" && (view === "profile" || view === "friends" || view === "wrapped")) || isViewingOwnUsernameRoute ? "page" : undefined}
            onClick={() => openHomeView(friendNotification.showDot ? "friends" : "profile")}
          >
            <span className="mobile-nav-icon">
              {Icons.user}
              {friendNotification.showDot && <span className="notif-dot notif-dot-corner" aria-hidden="true" />}
            </span>
            <span>Social</span>
            {friendNotification.showDot && <span className="sr-only">{` (${friendNotification.label})`}</span>}
          </button>
          <button
            className={route.kind === "home" && view === "settings" ? "active" : ""}
            aria-current={route.kind === "home" && view === "settings" ? "page" : undefined}
            onClick={() => openHomeView("settings")}
            disabled={isReadOnly}
          >
            {Icons.settings}
            <span>Settings</span>
          </button>
        </nav>
      )}

      {!isReadOnly && showImport && (
        <ImportModal
          workspace={workspace}
          sourceHint={importSourceHint}
          onClose={() => {
            setShowImport(false);
            setImportSourceHint(null);
          }}
          onOpenImportGuide={() => {
            setShowImport(false);
            setImportSourceHint(null);
            navigate("/import");
          }}
          onToast={setToast}
        />
      )}

      {!isReadOnly && showExport && (
        <Suspense
          fallback={(
            <div className="modal-overlay">
              <div className="modal-content" role="dialog" aria-modal="true" aria-label="Export CSV">
                <p role="status">Loading export…</p>
              </div>
            </div>
          )}
        >
          <ExportModal workspace={workspace} onClose={() => setShowExport(false)} />
        </Suspense>
      )}

      {!isReadOnly && recommendationLogItem && workspace && (
        <MediaModal
          initialPick={recommendationLogItem}
          workspace={workspace}
          ratingSystem={ratingSystem}
          onClose={() => setRecommendationLogItem(null)}
          onSuccess={(message) => { if (message) setToast(message); }}
        />
      )}

      {toast && (
        <div className="toast-region" role="status" aria-live="polite">
          <div className="toast">{toast}</div>
        </div>
      )}
    </>
  );
}

function Header({
  route,
  onNavigate,
  currentView,
  onViewChange,
  searchQuery,
  onSearchChange,
  searchFocusRef,
  theme,
  onThemeToggle,
  isEffectivelyAuthenticated,
  readOnly,
  friendNotification,
  onAddClick,
  wishlistCount,
  dnfCount,
  onOpenCollection,
  onOpenImport,
  onOpenExport,
  onSignOut,
}: {
  route: AppRoute;
  onNavigate: (path: RoutePath, hash?: string) => void;
  currentView: View;
  onViewChange: (v: View) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  searchFocusRef: { current: (() => void) | null };
  theme: Theme;
  onThemeToggle: () => void;
  isEffectivelyAuthenticated: boolean;
  readOnly: boolean;
  friendNotification: FriendNotificationState;
  onAddClick: () => void;
  wishlistCount: number;
  dnfCount: number;
  onOpenCollection: (status: "wishlist" | "dnf") => void;
  onOpenImport: () => void;
  onOpenExport: () => void;
  onSignOut: () => void;
}) {
  const { signOut } = useAuthActions();
  const [menuOpen, setMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const desktopSearchRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    searchFocusRef.current = () => {
      const desktop = desktopSearchRef.current;
      const mobile = mobileSearchRef.current;
      const target =
        desktop && desktop.offsetParent !== null
          ? desktop
          : mobile && mobile.offsetParent !== null
          ? mobile
          : desktop ?? mobile;
      if (target) {
        target.focus();
        target.select();
      }
    };
    return () => {
      searchFocusRef.current = null;
    };
  }, [searchFocusRef]);

  // Close dropdown on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const handlePointer = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [menuOpen]);

  return (
    <header className="header">
      <div className="header-inner">
        <button
          type="button"
          className="logo"
          onClick={() => onViewChange("home")}
        >
          <span className="logo-icon"><BrandEmblem size={28} /></span>
          <span>Head &amp; Heart</span>
        </button>

        {isEffectivelyAuthenticated && (
          <nav className="header-primary-nav" aria-label="Primary navigation">
            {([
              ["home", "Room"],
              ["stats", "Stats"],
              ["lists", "Lists"],
              ["friends", "Friends"],
              ["profile", "Profile"],
            ] as const).map(([viewName, label]) => {
              const isActive =
                route.kind === "home" &&
                (currentView === viewName ||
                  (viewName === "profile" && currentView === "wrapped"));
              return (
                <button
                  key={viewName}
                  type="button"
                  className={`header-primary-link ${isActive ? "active" : ""}`}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => onViewChange(viewName)}
                >
                  {label}
                  {viewName === "friends" && <NotificationDot state={friendNotification} />}
                </button>
              );
            })}
          </nav>
        )}

        {isEffectivelyAuthenticated && (
          route.kind === "home" && currentView === "home" ? (
            <div className="header-search hidden md:flex">
              <span className="search-icon" aria-hidden="true">{Icons.search}</span>
              <input
                ref={desktopSearchRef}
                type="text"
                className="search-input"
                placeholder="Search titles or notes… (/)"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="search-clear"
                  aria-label="Clear search"
                  onClick={() => onSearchChange("")}
                >
                  {Icons.close}
                </button>
              )}
            </div>
          ) : (
            <div className="header-search header-search-placeholder hidden md:flex" aria-hidden="true" />
          )
        )}

        {!isEffectivelyAuthenticated && (
          <nav className="header-actions" aria-label="Public navigation">
            <a
              href="/import"
              className={`header-nav-link ${route.kind === "import" ? "active" : ""}`}
              onClick={(e) => {
                e.preventDefault();
                onNavigate("/import");
              }}
            >
              Import
            </a>
            <a
              href="/about"
              className={`header-nav-link ${route.kind === "about" ? "active" : ""}`}
              onClick={(e) => {
                e.preventDefault();
                onNavigate("/about");
              }}
            >
              About
            </a>
            <button
              type="button"
              className="menu-btn"
              aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
              onClick={onThemeToggle}
            >
              <span aria-hidden="true">{theme === "light" ? "☾" : "☀"}</span>
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                if (route.kind !== "home") {
                  onNavigate("/", "auth-card");
                } else {
                  document.getElementById("auth-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
                }
              }}
            >
              Sign in
            </button>
          </nav>
        )}

        {isEffectivelyAuthenticated && (
          <div className="header-actions">
            {!readOnly && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onAddClick}
                title="Log something new (n)"
              >
                {Icons.plus}
                <span>Log</span>
              </button>
            )}

            <div className="dropdown" ref={dropdownRef}>
              <button
                type="button"
                className="menu-btn collections-btn"
                aria-label={friendNotification.showDot ? `Collections (${friendNotification.label})` : "Collections"}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={() => setMenuOpen((o) => !o)}
              >
                <span>Collections</span>
                <span className="collections-caret" aria-hidden="true">{menuOpen ? "▴" : "▾"}</span>
                {friendNotification.showDot && !menuOpen && (
                  <span className="notif-dot notif-dot-corner menu-btn-notif-dot" aria-hidden="true" />
                )}
              </button>

              {menuOpen && (
                <div className="dropdown-menu collections-menu" role="menu">
                  <button
                    type="button"
                    className="dropdown-item collections-first"
                    role="menuitem"
                    onClick={() => { onOpenCollection("wishlist"); setMenuOpen(false); }}
                  >
                    <span className="dropdown-glyph collections-icon collections-icon-wishlist" aria-hidden="true">
                      {Icons.heart}
                    </span>
                    <span>Wishlist</span>
                    <span className="dropdown-item-count">{wishlistCount}</span>
                  </button>
                  <button
                    type="button"
                    className="dropdown-item collections-first"
                    role="menuitem"
                    onClick={() => { onOpenCollection("dnf"); setMenuOpen(false); }}
                  >
                    <span className="dropdown-glyph collections-icon collections-icon-dnf" aria-hidden="true">
                      {Icons.thumbDown}
                    </span>
                    <span>Did not finish</span>
                    <span className="dropdown-item-count">{dnfCount}</span>
                  </button>
                  <div className="dropdown-divider" />
                  <button
                    type="button"
                    className="dropdown-item dropdown-item-desktop-only"
                    role="menuitem"
                    onClick={() => { onViewChange("home"); setMenuOpen(false); }}
                  >
                    {Icons.home}
                    <span>Room</span>
                  </button>
                  <button
                    role="menuitem"
                    type="button"
                    className="dropdown-item dropdown-item-desktop-only"
                    onClick={() => { onViewChange("stats"); setMenuOpen(false); }}
                  >
                    {Icons.chart}
                    <span>Stats</span>
                  </button>
                  <button
                    role="menuitem"
                    type="button"
                    className="dropdown-item"
                    onClick={() => { onViewChange("lists"); setMenuOpen(false); }}
                  >
                    {Icons.list}
                    <span>Lists</span>
                  </button>
                  <button
                    role="menuitem"
                    type="button"
                    className="dropdown-item dropdown-item-desktop-only"
                    onClick={() => { onViewChange("profile"); setMenuOpen(false); }}
                  >
                    {Icons.user}
                    <span>Profile</span>
                  </button>
                  <button
                    role="menuitem"
                    type="button"
                    className="dropdown-item dropdown-item-desktop-only"
                    onClick={() => { onViewChange("friends"); setMenuOpen(false); }}
                  >
                    {Icons.user}
                    <span>Friends</span>
                    <NotificationDot state={friendNotification} />
                  </button>
                  {!readOnly && (
                    <button
                    role="menuitem"
                      type="button"
                      className="dropdown-item dropdown-item-desktop-only"
                      onClick={() => { onViewChange("settings"); setMenuOpen(false); }}
                    >
                      {Icons.settings}
                      <span>Settings</span>
                    </button>
                  )}
                  {!readOnly && (
                    <>
                      <div className="dropdown-divider" />
                      <button
                    role="menuitem"
                        type="button"
                        className="dropdown-item"
                        onClick={() => { onOpenImport(); setMenuOpen(false); }}
                      >
                        {Icons.upload}
                        <span>Import</span>
                      </button>
                      <button
                    role="menuitem"
                        type="button"
                        className="dropdown-item"
                        onClick={() => { onOpenExport(); setMenuOpen(false); }}
                      >
                        <span style={{ transform: "rotate(180deg)", display: "inline-flex" }}>
                          {Icons.upload}
                        </span>
                        <span>Export CSV</span>
                      </button>
                    </>
                  )}
                  <div className="dropdown-divider" />
                  <button
                    role="menuitem"
                    type="button"
                    className="dropdown-item"
                    onClick={() => { onThemeToggle(); setMenuOpen(false); }}
                  >
                    <span className="dropdown-glyph" aria-hidden="true">
                      {theme === "light" ? "☾" : "☀"}
                    </span>
                    <span>{theme === "light" ? "Dark mode" : "Light mode"}</span>
                  </button>
                  <button
                    role="menuitem"
                    type="button"
                    className="dropdown-item"
                    onClick={() => { onNavigate("/about"); setMenuOpen(false); }}
                  >
                    <span className="dropdown-glyph" aria-hidden="true">?</span>
                    <span>About</span>
                  </button>
                  <a
                    href="https://github.com/Lem0naise/headandheart"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="dropdown-item"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                  >
                    {Icons.github}
                    <span>Open Source · GitHub</span>
                  </a>
                  <div className="dropdown-divider" />
                  <button
                    role="menuitem"
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      onSignOut();
                      void signOut();
                      setMenuOpen(false);
                    }}
                  >
                    {Icons.signOut}
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Mobile Search Bar */}
      {isEffectivelyAuthenticated && route.kind === "home" && currentView === "home" && (
        <div className="header-search header-search-mobile flex md:hidden">
          <span className="search-icon" aria-hidden="true">{Icons.search}</span>
          <input
            ref={mobileSearchRef}
            type="text"
            className="search-input"
            placeholder="Search titles or notes…"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="search-clear"
              aria-label="Clear search"
              onClick={() => onSearchChange("")}
            >
              {Icons.close}
            </button>
          )}
        </div>
      )}
    </header>
  );
}

function SignInForm({
  importSourceName,
  onSignedIn,
}: {
  importSourceName?: string;
  onSignedIn?: () => void;
}) {
  const { signIn } = useAuthActions();
  const [flow, setFlow] = useState<"signIn" | "signUp">(() => {
    try {
      return sessionStorage.getItem("headandheart_open_signup") === "1" ? "signUp" : "signIn";
    } catch {
      return "signIn";
    }
  });
  useEffect(() => {
    const onOpenSignup = () => setFlow("signUp");
    window.addEventListener("hh-open-signup", onOpenSignup);
    return () => window.removeEventListener("hh-open-signup", onOpenSignup);
  }, []);
  const [selectedSystem, setSelectedSystem] = useState<RatingSystem>("head_heart");
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [debouncedUsername, setDebouncedUsername] = useState("");
  const [bio, setBio] = useState("");
  const { data: recoveryEnabled } = useOptionalQuery(api.auth.recoveryEnabled, {});
  const [recovery, setRecovery] = useState<"reset" | "reset-verification" | null>(null);
  const [resetEmail, setResetEmail] = useState("");
  const [showOptionalProfile, setShowOptionalProfile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const normalizedUsername = username.trim().toLowerCase().replace(/^@+/, "");
  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedUsername(normalizedUsername), 300);
    return () => window.clearTimeout(id);
  }, [normalizedUsername]);
  const usernameCheck = useQuery(
    api.users.checkUsernameAvailability,
    flow === "signUp" && debouncedUsername.length > 0
      ? { username: debouncedUsername }
      : "skip"
  );
  const usernameCheckSettled = normalizedUsername === debouncedUsername && usernameCheck !== undefined;

  if (recovery) {
    const verify = recovery === "reset-verification";
    return (
      <form
        className="page-sheet w-full max-w-sm flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          data.set("flow", recovery);
          const code = data.get("code");
          if (verify && typeof code === "string") data.set("code", code.trim());
          setError(null);
          setLoading(true);
          void signIn("password", data)
            .then(() => {
              if (verify) onSignedIn?.();
              else setRecovery("reset-verification");
            })
            .catch(() => {
              if (verify) setError("Check the code or request a fresh one.");
              else setRecovery("reset-verification");
            })
            .finally(() => setLoading(false));
        }}
      >
        <h2 className="text-2xl">Reset password</h2>
        <input
          className="input"
          type="email"
          name="email"
          aria-label="Email"
          placeholder="Email"
          required
          readOnly={verify}
          value={resetEmail}
          onChange={(e) => setResetEmail(e.target.value)}
        />
        {verify && (
          <>
            <p role="status">
              If this email has an account, check your inbox for a code. It expires in 10 minutes.
            </p>
            <input
              className="input"
              name="code"
              aria-label="Recovery code"
              autoComplete="one-time-code"
              required
              placeholder="Paste code"
            />
            <input
              className="input"
              name="newPassword"
              aria-label="New password"
              autoComplete="new-password"
              type="password"
              required
              minLength={8}
              placeholder="New password (8+ characters)"
            />
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="btn btn-primary" disabled={loading}>
          {verify ? "Set new password" : "Email me a code"}
        </button>
        {verify && (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={loading}
            onClick={() => {
              setError(null);
              setRecovery("reset");
            }}
          >
            Request another code
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost"
          disabled={loading}
          onClick={() => {
            setError(null);
            setRecovery(null);
          }}
        >
          Back to sign in
        </button>
      </form>
    );
  }

  return (
    <div className="page-sheet w-full max-w-sm">
      <h2 className="text-2xl mb-4 text-center">
        {flow === "signIn" ? "Sign in" : "Create your journal"}
      </h2>
      {importSourceName && (
        <div className="auth-import-banner" role="status">
          <strong>Next: drop in your {importSourceName} export</strong>
          <span>
            {flow === "signUp"
              ? "Create your free journal and we’ll take you straight to the import screen."
              : "Sign in and we’ll take you straight to the import screen."}
          </span>
        </div>
      )}
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (flow === "signUp" && !displayName.trim()) {
            setError("Please enter your name.");
            return;
          }
          if (flow === "signUp") {
            if (!normalizedUsername) {
              setError("Username is required.");
              return;
            }
            if (!usernameCheckSettled) {
              setError("Checking username… please try again in a moment.");
              return;
            }
            if (!usernameCheck?.available) {
              setError(usernameCheck?.reason ?? "That username is not available.");
              return;
            }
          }
          setLoading(true);
          setError(null);
          const formData = new FormData(e.currentTarget);
          if (flow === "signUp") {
            formData.set("username", normalizedUsername);
            formData.set("displayName", displayName.trim());
            formData.set("ratingSystem", selectedSystem);
            formData.set("bio", bio.trim());
          }
          formData.set("flow", flow);
          void signIn("password", formData)
            .then(() => {
              onSignedIn?.();
            })
            .catch(() => {
              setError(flow === "signUp"
                ? "Could not create your account. Check your username and email, or try signing in."
                : "Could not sign in. Check your email and password or try again later.");
            })
            .finally(() => setLoading(false));
        }}
      >
        {flow === "signUp" && (
          <input
            className="input"
            type="text"
            placeholder="Your name *"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
          />
        )}

        {flow === "signUp" && (
          <div>
            <input
              className="input w-full"
              type="text"
              placeholder="@username *"
              aria-label="Username"
              aria-describedby="signup-username-status"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
            <div id="signup-username-status" className="username-feedback" aria-live="polite">
              {!normalizedUsername ? (
                <span className="opacity-65">
                  Choose a @username — friends can open your profile from activity.
                </span>
              ) : !usernameCheckSettled ? (
                <span className="opacity-65">Checking…</span>
              ) : usernameCheck?.available ? (
                <span className="username-status-ok">
                  headandheart.app/u/{normalizedUsername} · Available
                </span>
              ) : (
                <span className="username-status-err">
                  {usernameCheck?.reason ?? "That username is not available."}
                </span>
              )}
            </div>
          </div>
        )}

        <input className="input" type="email" name="email" placeholder="Email" required />
        <input className="input" type="password" name="password" autoComplete={flow === "signIn" ? "current-password" : "new-password"}
          minLength={flow === "signUp" ? 8 : undefined} placeholder={flow === "signUp" ? "Password (8+ characters)" : "Password"} required />
        {flow === "signIn" && recoveryEnabled && <button type="button" className="btn btn-ghost" disabled={loading}
          onClick={() => { setRecovery("reset"); setError(null); }}>Forgot password?</button>}

        {flow === "signUp" && (
          <>
            <div className="mt-1">
              <label className="block text-xs opacity-70 mb-2">
                How do you want to rate things? (Change anytime)
              </label>
              <div className="rating-system-grid">
                {RATING_SYSTEM_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`rating-system-option ${selectedSystem === opt.value ? "selected" : ""}`}
                    onClick={() => setSelectedSystem(opt.value)}
                  >
                    <span className="rso-preview">{opt.preview}</span>
                    <span className="rso-text">
                      <strong>{opt.label}</strong>
                      <small>{opt.description}</small>
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              className="btn btn-ghost btn-sm auth-optional-toggle"
              aria-expanded={showOptionalProfile}
              onClick={() => setShowOptionalProfile((open) => !open)}
            >
              {showOptionalProfile ? "Hide bio" : "Add bio (optional)"}
            </button>

            {showOptionalProfile && (
              <>
                <small>You can add a photo from your profile after signing up.</small>
                <textarea
                  className="input resize-none"
                  rows={2}
                  placeholder="Short bio (optional)"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                />
              </>
            )}
          </>
        )}

        <button className="btn btn-primary mt-1" type="submit" disabled={loading}>
          {loading
            ? "..."
            : flow === "signIn"
            ? importSourceName
              ? "Sign in & continue to import"
              : "Sign in"
            : importSourceName
            ? "Create journal & continue to import"
            : "Start journal"}
        </button>

        <div className="text-center text-sm mt-1">
          <span className="opacity-65">
            {flow === "signIn" ? "No account? " : "Already have one? "}
          </span>
          <button
            type="button"
            className="underline cursor-pointer bg-transparent border-0 text-inherit"
            onClick={() => {
              const next = flow === "signIn" ? "signUp" : "signIn";
              try {
                if (next === "signIn") sessionStorage.removeItem("headandheart_open_signup");
              } catch { /* ignore */ }
              setFlow(next);
              setShowOptionalProfile(false);
              setError(null);
            }}
          >
            {flow === "signIn" ? "Sign up" : "Sign in"}
          </button>
        </div>

        {error && (
          <div className="error-banner">{error}</div>
        )}
      </form>
    </div>
  );
}

function isHeadHeartSortOption(
  sort: SortOption
): sort is "ratingHead" | "ratingHeart" | "ratingDiff" {
  return sort === "ratingHead" || sort === "ratingHeart" || sort === "ratingDiff";
}

const JOURNAL_PAGE_SIZE = 48;

function safeSvgId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, "");
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
  );
}

function visibleRect(rect: DOMRect): DOMRect {
  const top = Math.max(0, rect.top);
  const bottom = Math.min(window.innerHeight, rect.bottom);
  const left = Math.max(0, rect.left);
  const right = Math.min(window.innerWidth, rect.right);
  return new DOMRect(left, top, Math.max(1, right - left), Math.max(1, bottom - top));
}

function viewportInset(rect: DOMRect): string {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const top = Math.max(0, Math.min(vh, rect.top));
  const bottom = Math.max(0, Math.min(vh, vh - rect.bottom));
  const left = Math.max(0, Math.min(vw, rect.left));
  const right = Math.max(0, Math.min(vw, vw - rect.right));
  return `inset(${top}px ${right}px ${bottom}px ${left}px round 16px)`;
}

/** Clipped, inert FLIP layer used when moving between the room and a collection. */
function playRoomFlip({
  clone,
  sourceRect,
  originRect,
  destRect,
  duration,
  fadeEl,
}: {
  clone: HTMLElement;
  sourceRect: DOMRect;
  originRect: DOMRect;
  destRect: DOMRect;
  duration: number;
  fadeEl?: HTMLElement | null;
}): () => void {
  if (typeof window === "undefined" || prefersReducedMotion()) return () => {};
  let wrapperAnim: Animation | undefined;
  let innerAnim: Animation | undefined;
  let fadeAnim: Animation | undefined;
  let overlay: HTMLDivElement | undefined;
  let cancelled = false;
  const cleanup = () => {
    if (cancelled) return;
    cancelled = true;
    try {
      wrapperAnim?.cancel();
      innerAnim?.cancel();
      fadeAnim?.cancel();
    } catch {
      /* ignore already-cancelled animations */
    }
    if (fadeEl) fadeEl.style.opacity = "";
    overlay?.remove();
    window.removeEventListener("resize", onResize);
  };
  const onResize = () => cleanup();
  try {
    overlay = document.createElement("div");
    overlay.className = "room-flip-overlay";
    overlay.setAttribute("aria-hidden", "true");
    overlay.setAttribute("inert", "");
    const startClip = viewportInset(originRect);
    const endClip = viewportInset(destRect);
    overlay.style.position = "fixed";
    overlay.style.inset = "0";
    overlay.style.zIndex = "420";
    overlay.style.pointerEvents = "none";
    overlay.style.overflow = "hidden";
    overlay.style.clipPath = startClip;
    const inner = clone;
    inner.classList.add("room-flip-clone");
    inner.style.position = "fixed";
    inner.style.left = `${sourceRect.left}px`;
    inner.style.top = `${sourceRect.top}px`;
    inner.style.width = `${sourceRect.width}px`;
    inner.style.height = `${sourceRect.height}px`;
    inner.style.margin = "0";
    inner.style.transformOrigin = "0 0";
    inner.style.pointerEvents = "none";
    overlay.appendChild(inner);
    document.body.appendChild(overlay);

    const scale = Math.max(
      0.18,
      Math.min(
        2.4,
        Math.min(
          Math.abs(destRect.width) / Math.max(1, originRect.width),
          Math.abs(destRect.height) / Math.max(1, originRect.height)
        )
      )
    );
    const ox = originRect.left - sourceRect.left + originRect.width / 2;
    const oy = originRect.top - sourceRect.top + originRect.height / 2;
    const tx = destRect.left + destRect.width / 2 - sourceRect.left - scale * ox;
    const ty = destRect.top + destRect.height / 2 - sourceRect.top - scale * oy;
    const easing = "cubic-bezier(.22,.8,.24,1)";
    wrapperAnim = overlay.animate(
      [{ clipPath: startClip }, { clipPath: endClip }],
      { duration, easing, fill: "both" }
    );
    innerAnim = inner.animate(
      [
        { transform: "translate(0px, 0px) scale(1)" },
        { transform: `translate(${tx}px, ${ty}px) scale(${scale})` },
      ],
      { duration, easing, fill: "both" }
    );
    if (fadeEl) {
      fadeEl.style.opacity = "0";
      fadeAnim = fadeEl.animate(
        [{ opacity: 0 }, { opacity: 1 }],
        {
          duration: Math.max(120, duration * 0.34),
          delay: duration * 0.66,
          easing: "ease-out",
          fill: "both",
        }
      );
    }
    window.addEventListener("resize", onResize);
    const done = () => cleanup();
    Promise.allSettled([wrapperAnim.finished, innerAnim.finished]).then(done, done);
    return cleanup;
  } catch {
    cleanup();
    return () => {};
  }
}

const ZONE_META: Record<RoomZoneId, { title: string; emptyLine: string }> = {
  books: { title: "Books", emptyLine: "No finished books yet." },
  screen: { title: "Movies & TV", emptyLine: "No finished movies or shows yet." },
  games: { title: "Video games", emptyLine: "No finished video games yet." },
  boardgames: { title: "Board games", emptyLine: "No finished board games yet." },
  currently: { title: "In progress", emptyLine: "Nothing in progress right now." },
};

const ZONE_ADD_TYPE: Partial<Record<RoomZoneId, MediaType>> = {
  books: "book",
  games: "videogame",
  boardgames: "boardgame",
};

function Content({
  workspace,
  layout,
  onLayoutChange,
  zone,
  zoneSort,
  zoneScreen,
  onZoneSortChange,
  onZoneScreenChange,
  onOpenZone,
  onExitZone,
  onOpenTagJournal,
  statusFilter,
  onStatusFilterChange,
  typeFilter,
  onTypeFilterChange,
  tagFilter,
  onTagFilterChange,
  sortOption,
  onSortOptionChange,
  ratingTypeFilter,
  onRatingTypeFilterChange,
  searchQuery,
  onSearchChange,
  onFocusSearch,
  ratingSystem,
  readOnly,
  showAddModal,
  onOpenAddModal,
  onCloseAddModal,
  inspectingKey,
  onInspectKeyChange,
  onToast,
  onOpenUsernameProfile,
}: {
  workspace: WorkspaceData | null;
  layout: HomeLayout;
  onLayoutChange: (layout: HomeLayout) => void;
  zone: RoomZoneId | null;
  zoneSort: RoomZoneSort;
  zoneScreen: RoomScreenFilter;
  onZoneSortChange: (sort: RoomZoneSort) => void;
  onZoneScreenChange: (screen: RoomScreenFilter) => void;
  onOpenZone: (zone: RoomZoneId) => void;
  onExitZone: () => void;
  onOpenTagJournal: (tag: string) => void;
  statusFilter: StatusFilter;
  onStatusFilterChange: (f: StatusFilter) => void;
  typeFilter: MediaType | "all";
  onTypeFilterChange: (f: MediaType | "all") => void;
  tagFilter: string | null;
  onTagFilterChange: (t: string | null) => void;
  sortOption: SortOption;
  onSortOptionChange: (s: SortOption) => void;
  ratingTypeFilter: RatingTypeFilter;
  onRatingTypeFilterChange: (f: RatingTypeFilter) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onFocusSearch: () => void;
  ratingSystem: RatingSystem;
  readOnly: boolean;
  showAddModal: boolean;
  onOpenAddModal: () => void;
  onCloseAddModal: () => void;
  inspectingKey: InspectingKey | null;
  onInspectKeyChange: (next: InspectingKey | null) => void;
  onToast: (msg: string) => void;
  onOpenUsernameProfile?: (username: string) => void;
}) {
  const [editingItem, setEditingItem] = useState<UnifiedMedia | null>(null);
  const [completingItem, setCompletingItem] = useState<CurrentlyItem | null>(null);
  const [droppingItem, setDroppingItem] = useState<CurrentlyItem | null>(null);
  const [reexperiencingItem, setReexperiencingItem] = useState<MediaEntry | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [ratingStamp, setRatingStamp] = useState<{
    head: number;
    heart: number;
    headRating: number;
    heartRating: number;
    nonce: number;
  } | null>(null);
  const filtersPanelId = useId();

  const promoteToCurrently = useMutation(api.currently.promoteToCurrently)
    .withOptimisticUpdate(optimisticPromoteToCurrently);
  const resumeDnf = useMutation(api.dnf.resumeDnf)
    .withOptimisticUpdate(optimisticResumeDnf);

  const handleCardStart = useCallback(
    async (wishlistItemId: Id<"wishlistItems">) => {
      await promoteToCurrently({ wishlistItemId });
    },
    [promoteToCurrently]
  );
  const handleCardResumeDnf = useCallback(
    async (dnfItemId: Id<"dnfItems">) => {
      await resumeDnf({ dnfItemId });
    },
    [resumeDnf]
  );
  const handleCardInspect = useCallback(
    (id: string, status: AppMode) => onInspectKeyChange({ id, status }),
    [onInspectKeyChange]
  );
  const handleCardComplete = useCallback((item: CurrentlyItem) => {
    setCompletingItem(item);
  }, []);

  const allUnified = useMemo<UnifiedMedia[]>(() => {
    if (!workspace) return [];
    return [
      ...workspace.library.map((item) => ({
        ...item,
        status: "library" as const,
        activityDate: item.dateWatched,
      })),
      ...workspace.currently.map((item) => ({
        ...item,
        status: "currently" as const,
        activityDate: item.dateStarted,
      })),
      ...workspace.wishlist.map((item) => ({
        ...item,
        status: "wishlist" as const,
        activityDate: item.dateAdded,
      })),
      ...(workspace.dnf ?? []).map((item) => ({
        ...item,
        status: "dnf" as const,
        activityDate: item.dateDropped,
      })),
    ];
  }, [workspace]);

  const counts = useMemo(() => {
    let library = 0;
    let currently = 0;
    let wishlist = 0;
    let dnf = 0;
    if (workspace) {
      for (const i of workspace.library) if (typeFilter === "all" || i.type === typeFilter) library++;
      for (const i of workspace.currently) if (typeFilter === "all" || i.type === typeFilter) currently++;
      for (const i of workspace.wishlist) if (typeFilter === "all" || i.type === typeFilter) wishlist++;
      for (const i of workspace.dnf ?? []) if (typeFilter === "all" || i.type === typeFilter) dnf++;
    }
    return { all: library + currently + wishlist, library, currently, wishlist, dnf };
  }, [workspace, typeFilter]);

  const availableTags = useMemo(() => {
    const countsMap = new Map<string, number>();
    for (const item of allUnified) {
      for (const t of item.tags ?? []) {
        countsMap.set(t, (countsMap.get(t) ?? 0) + 1);
      }
    }
    return [...countsMap.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tag, count]) => ({ tag, count }));
  }, [allUnified]);

  const inspectingItem = useMemo(
    () =>
      inspectingKey
        ? allUnified.find((u) => u._id === inspectingKey.id && u.status === inspectingKey.status) ?? null
        : null,
    [allUnified, inspectingKey]
  );

  const libraryEntries = workspace?.library;
  const availableRatingCategories = useMemo(
    () => getAvailableRatingCategories(libraryEntries ?? []),
    [libraryEntries]
  );
  const hasAnyRatedEntries = availableRatingCategories.some((c) => c !== "unrated");
  const hasHeadHeartEntries = availableRatingCategories.includes("head_heart");
  const showRatingSort =
    (statusFilter === "all" || statusFilter === "library") && hasAnyRatedEntries;
  const showRatingTypeFilter =
    (statusFilter === "all" || statusFilter === "library") &&
    availableRatingCategories.length >= 2;
  const effectiveRatingTypeFilter: RatingTypeFilter =
    showRatingTypeFilter &&
    (ratingTypeFilter === "all" || availableRatingCategories.includes(ratingTypeFilter))
      ? ratingTypeFilter
      : "all";
  const canUseHeadHeartSorts =
    hasHeadHeartEntries &&
    (effectiveRatingTypeFilter === "all" || effectiveRatingTypeFilter === "head_heart");
  const effectiveSortOption: SortOption = !showRatingSort
    ? sortOption === "rating" ||
      sortOption === "ratingAscending" ||
      isHeadHeartSortOption(sortOption)
      ? "dateNewest"
      : sortOption
    : isHeadHeartSortOption(sortOption) && !canUseHeadHeartSorts
    ? "rating"
    : sortOption;

  const filteredItems = useMemo(
    () =>
      filterAndSortJournalItems(allUnified, {
        statusFilter,
        typeFilter,
        tagFilter,
        ratingTypeFilter: effectiveRatingTypeFilter,
        searchQuery,
        sortOption: effectiveSortOption,
      }),
    [
      allUnified,
      statusFilter,
      typeFilter,
      tagFilter,
      effectiveRatingTypeFilter,
      searchQuery,
      effectiveSortOption,
    ]
  );

  const isSearching = searchQuery.trim().length > 0;
  const searchResults = useMemo(
    () =>
      isSearching
        ? filterAndSortJournalItems(allUnified, {
            statusFilter: "all",
            typeFilter: "all",
            tagFilter: null,
            ratingTypeFilter: "all",
            searchQuery,
            sortOption: "dateNewest",
          })
        : [],
    [allUnified, isSearching, searchQuery]
  );

  const effectiveZoneSort: RoomZoneSort =
    zone === "currently" && zoneSort === "rating" ? "recent" : zoneSort;
  const zoneItems = useMemo(() => {
    if (!zone) return [];
    const membership = getRoomZoneItems(allUnified, zone, { screen: zoneScreen });
    if (effectiveZoneSort === "alpha") return sortUnifiedItems(membership, "alphaAZ");
    if (effectiveZoneSort === "rating") return sortUnifiedItems(membership, "rating");
    return membership;
  }, [allUnified, zone, zoneScreen, effectiveZoneSort]);

  const viewLayout: HomeLayout =
    layout === "shelf" &&
    !zone &&
    (statusFilter !== "all" ||
      typeFilter !== "all" ||
      tagFilter !== null ||
      effectiveRatingTypeFilter !== "all" ||
      effectiveSortOption !== "dateNewest")
      ? "journal"
      : layout;

  const activeItems = isSearching
    ? searchResults
    : zone
    ? zoneItems
    : viewLayout === "journal"
    ? filteredItems
    : [];
  const paginationKey = isSearching
    ? `search|${searchQuery}|${layout}|${zone ?? ""}`
    : zone
    ? `zone|${zone}|${layout}|${effectiveZoneSort}|${zoneScreen}`
    : `journal|${statusFilter}|${typeFilter}|${tagFilter ?? ""}|${effectiveRatingTypeFilter}|${searchQuery}|${effectiveSortOption}`;
  const [visibleJournalState, setVisibleJournalState] = useState({
    key: paginationKey,
    count: JOURNAL_PAGE_SIZE,
  });
  const visibleJournalCount =
    visibleJournalState.key === paginationKey ? visibleJournalState.count : JOURNAL_PAGE_SIZE;
  const visibleItems =
    activeItems.length > visibleJournalCount
      ? activeItems.slice(0, visibleJournalCount)
      : activeItems;
  const loadMore = () =>
    setVisibleJournalState({
      key: paginationKey,
      count: visibleJournalCount + JOURNAL_PAGE_SIZE,
    });

  const handleRatingSaved = useCallback(
    (result: {
      ratingSystem: RatingSystem;
      headRating?: number;
      heartRating?: number;
    }) => {
      if (
        result.ratingSystem === "head_heart" &&
        result.headRating != null &&
        result.heartRating != null
      ) {
        setRatingStamp({
          head: Math.max(0, Math.min(5, Math.floor(result.headRating))),
          heart: Math.max(0, Math.min(5, Math.floor(result.heartRating))),
          headRating: result.headRating,
          heartRating: result.heartRating,
          nonce: Date.now(),
        });
      }
    },
    []
  );
  useEffect(() => {
    if (!ratingStamp) return;
    const timeout = window.setTimeout(() => setRatingStamp(null), 1900);
    return () => window.clearTimeout(timeout);
  }, [ratingStamp]);

  const wishlistPickCandidates = useMemo(
    () =>
      getWishlistPickCandidates(allUnified, {
        typeFilter,
        tagFilter,
        ratingTypeFilter: effectiveRatingTypeFilter,
        searchQuery,
        sortOption: "dateNewest",
      }),
    [allUnified, typeFilter, tagFilter, effectiveRatingTypeFilter, searchQuery]
  );
  const lastWishlistPickRef = useRef<string | null>(null);
  const showWishlistPick =
    statusFilter === "wishlist" && (workspace?.wishlist.length ?? 0) > 0;
  const handlePickForMe = useCallback(() => {
    const picked = pickWishlistItem(wishlistPickCandidates, {
      excludeId: lastWishlistPickRef.current,
    });
    if (!picked) {
      onToast("No wishlist items match these filters.");
      return;
    }
    lastWishlistPickRef.current = picked._id;
    onToast(`Picked “${picked.title}” for you.`);
    onInspectKeyChange({ id: picked._id, status: "wishlist" });
  }, [wishlistPickCandidates, onInspectKeyChange, onToast]);

  // Global keyboard shortcuts: '/' or 'f' focuses search, 'n' opens quick log
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName ?? "";
      const isInput = ["INPUT", "TEXTAREA", "SELECT"].includes(tag);
      const modalOpen = Boolean(document.querySelector(".modal-overlay"));
      const key = e.key.toLowerCase();

      if ((key === "/" || key === "f") && !modalOpen && !isInput && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        onFocusSearch();
        return;
      }

      if (modalOpen || isInput) return;

      if (key === "n" && !readOnly && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        onOpenAddModal();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [readOnly, onOpenAddModal, onFocusSearch]);

  const filtersRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    filtersRef.current?.querySelectorAll<HTMLElement>(".status-pill.active").forEach((pill) => {
      const row = pill.parentElement!;
      const bounds = row.getBoundingClientRect();
      const selected = pill.getBoundingClientRect();
      if (selected.left < bounds.left) row.scrollLeft += selected.left - bounds.left;
      if (selected.right > bounds.right) row.scrollLeft += selected.right - bounds.right;
    });
  }, [statusFilter, typeFilter, layout, zone]);

  // FLIP + room return scroll/focus restoration.
  const zoneViewRef = useRef<HTMLDivElement | null>(null);
  const pendingEnterFlipRef = useRef<{
    clone: HTMLElement;
    sceneRect: DOMRect;
    originRect: DOMRect;
    zone: RoomZoneId;
  } | null>(null);
  const pendingReturnFlipRef = useRef<{
    clone: HTMLElement;
    sourceRect: DOMRect;
    originRect: DOMRect;
    zone: RoomZoneId;
  } | null>(null);
  const roomScrollRef = useRef(0);
  const pendingFocusZoneRef = useRef<RoomZoneId | null>(null);
  const activeFlipCleanupRef = useRef<(() => void) | null>(null);
  const prevZoneRef = useRef<RoomZoneId | null>(null);

  useEffect(() => () => activeFlipCleanupRef.current?.(), []);

  const handleOpenZoneFromRoom = useCallback(
    (nextZone: RoomZoneId, sourceEl: HTMLButtonElement) => {
      const livingRoom = sourceEl.closest(".living-room");
      const scene = livingRoom?.querySelector<HTMLElement>(".living-room-scene");
      const originRect = sourceEl.getBoundingClientRect();
      roomScrollRef.current = window.scrollY;
      pendingFocusZoneRef.current = nextZone;
      activeFlipCleanupRef.current?.();
      pendingEnterFlipRef.current =
        livingRoom && scene && !prefersReducedMotion()
          ? {
              clone: livingRoom.cloneNode(true) as HTMLElement,
              sceneRect: scene.getBoundingClientRect(),
              originRect,
              zone: nextZone,
            }
          : null;
      onOpenZone(nextZone);
    },
    [onOpenZone]
  );

  const handleExitZone = useCallback(() => {
    const view = zoneViewRef.current;
    const currentZone = zone;
    activeFlipCleanupRef.current?.();
    pendingReturnFlipRef.current =
      view && currentZone && !prefersReducedMotion()
        ? {
            clone: view.cloneNode(true) as HTMLElement,
            sourceRect: view.getBoundingClientRect(),
            originRect: view.getBoundingClientRect(),
            zone: currentZone,
          }
        : null;
    onExitZone();
  }, [onExitZone, zone]);

  useLayoutEffect(() => {
    const prevZone = prevZoneRef.current;
    prevZoneRef.current = zone ?? null;
    if (zone) {
      if (prevZone === zone) return;
      window.scrollTo({ top: 0, behavior: "instant" });
      const target = zoneViewRef.current;
      const pending = pendingEnterFlipRef.current;
      pendingEnterFlipRef.current = null;
      if (target && pending && pending.zone === zone) {
        activeFlipCleanupRef.current?.();
        activeFlipCleanupRef.current = playRoomFlip({
          clone: pending.clone,
          sourceRect: pending.sceneRect,
          originRect: pending.originRect,
          destRect: visibleRect(target.getBoundingClientRect()),
          duration: 420,
          fadeEl: target,
        });
      }
      window.requestAnimationFrame(() => {
        const heading = target?.querySelector<HTMLElement>("#zone-collection-title");
        heading?.focus({ preventScroll: true });
      });
    } else if (prevZone && layout === "shelf") {
      const pending = pendingReturnFlipRef.current;
      pendingReturnFlipRef.current = null;
      window.scrollTo({ top: roomScrollRef.current, behavior: "instant" });
      const targetButton = document.querySelector<HTMLElement>(
        `.room-zone[data-zone="${CSS.escape(prevZone)}"]`
      );
      const destRect = targetButton?.getBoundingClientRect();
      const roomScene = document.querySelector<HTMLElement>(".living-room-scene");
      if (roomScene && pending && pending.zone === prevZone && destRect) {
        activeFlipCleanupRef.current?.();
        activeFlipCleanupRef.current = playRoomFlip({
          clone: pending.clone,
          sourceRect: pending.sourceRect,
          originRect: visibleRect(pending.originRect),
          destRect,
          duration: 320,
          fadeEl: roomScene,
        });
      }
      const focusZone = pendingFocusZoneRef.current ?? prevZone;
      pendingFocusZoneRef.current = null;
      window.requestAnimationFrame(() => {
        const btn = document.querySelector<HTMLElement>(
          `.room-zone[data-zone="${CSS.escape(focusZone)}"]`
        );
        btn?.focus({ preventScroll: true });
      });
    }
  }, [zone, layout]);

  // Escape dismisses search first, then returns from a collection/journal to the room.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (document.querySelector("dialog[open], .modal-overlay")) return;
      if (document.querySelector(".dropdown-menu, .collections-btn[aria-expanded='true']")) return;
      if (isSearching) {
        event.preventDefault();
        onSearchChange("");
        return;
      }
      if (zone) {
        event.preventDefault();
        handleExitZone();
        return;
      }
      if (layout === "journal") {
        event.preventDefault();
        onLayoutChange("shelf");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isSearching, zone, layout, onSearchChange, handleExitZone, onLayoutChange]);

  const defaultAddStatus: AppMode =
    zone === "currently" ? "currently" : statusFilter === "all" ? "library" : statusFilter;
  const zoneLogLabel =
    zone === "currently"
      ? "Start something"
      : zone === "books"
      ? "Log a book"
      : zone === "screen"
      ? "Log a film or show"
      : zone === "games"
      ? "Log a game"
      : zone === "boardgames"
      ? "Log a board game"
      : "Log";
  const addInitialType: MediaType | undefined =
    zone === "screen"
      ? zoneScreen === "all"
        ? undefined
        : zoneScreen
      : (zone && ZONE_ADD_TYPE[zone]) || (typeFilter === "all" ? undefined : typeFilter);
  const existingTags = useMemo(() => availableTags.map((t) => t.tag), [availableTags]);
  const activeSecondaryFilterCount =
    (typeFilter !== "all" ? 1 : 0) +
    (tagFilter ? 1 : 0) +
    (effectiveRatingTypeFilter !== "all" ? 1 : 0) +
    (effectiveSortOption !== "dateNewest" ? 1 : 0);

  const handleTagNavigate = useCallback(
    (tag: string) => {
      if (zone || isSearching) {
        onOpenTagJournal(tag);
      } else {
        onTagFilterChange(tagFilter === tag ? null : tag);
        onInspectKeyChange(null);
      }
    },
    [zone, isSearching, onOpenTagJournal, onTagFilterChange, tagFilter, onInspectKeyChange]
  );

  const renderEmptyJournal = (variant: "legacy" | "search") => {
    const emptyLine =
      variant === "search"
        ? `No matches for “${searchQuery.trim()}” in your collections.`
        : tagFilter
        ? `No entries tagged #${tagFilter} in this view.`
        : typeFilter !== "all"
        ? `No ${MEDIA_TYPE_MAP.get(typeFilter)?.label.toLowerCase()} entries in ${statusLabel(statusFilter)} yet.`
        : statusFilter === "all"
        ? "Your journal is empty."
        : statusFilter === "library"
        ? "Nothing finished yet."
        : statusFilter === "currently"
        ? "Nothing in progress."
        : statusFilter === "dnf"
        ? "No dropped titles."
        : "Your wishlist is empty.";
    return (
      <div className="empty-state">
        <p className="empty-line">{emptyLine}</p>
        <p className="empty-sub">
          {variant === "search"
            ? "Try another title, creator, tag, or note."
            : tagFilter
            ? `No entries tagged #${tagFilter} here.`
            : typeFilter !== "all"
            ? "Try another media type or clear the filter."
            : "Jot down something you watched, read, or played."}
        </p>
        <div className="flex items-center justify-center gap-2 flex-wrap">
          {variant === "search" ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onSearchChange("")}
            >
              Clear search
            </button>
          ) : (
            <>
              {tagFilter && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onTagFilterChange(null)}
                >
                  Clear #{tagFilter}
                </button>
              )}
              {statusFilter !== "all" && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onStatusFilterChange("all")}
                >
                  All statuses
                </button>
              )}
              {typeFilter !== "all" && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onTypeFilterChange("all")}
                >
                  All media
                </button>
              )}
              {effectiveRatingTypeFilter !== "all" && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onRatingTypeFilterChange("all")}
                >
                  All ratings
                </button>
              )}
              {!readOnly && !searchQuery.trim() && !tagFilter && typeFilter === "all" && statusFilter !== "dnf" && effectiveRatingTypeFilter === "all" && (
                <button type="button" className="btn btn-primary btn-sm" onClick={onOpenAddModal}>
                  {Icons.plus} Log something
                </button>
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  const renderCards = (items: UnifiedMedia[], journal: boolean, showStatusBadge: boolean) =>
    items.map((item) => (
      <MediaCard
        key={`${item.status}-${item._id}`}
        item={item}
        showStatusBadge={showStatusBadge}
        activeRatingSort={
          journal && isHeadHeartSortOption(effectiveSortOption)
            ? effectiveSortOption
            : undefined
        }
        onInspect={handleCardInspect}
        onComplete={item.status === "currently" ? handleCardComplete : undefined}
        onTagClick={handleTagNavigate}
        onStart={handleCardStart}
        onResumeDnf={handleCardResumeDnf}
        onToast={onToast}
        readOnly={readOnly}
      />
    ));

  const contentModeClass = isSearching
    ? "is-search-view"
    : zone
    ? "is-zone-view"
    : viewLayout === "shelf"
    ? "is-room-view"
    : "is-legacy-journal";

  return (
    <div className={`collection-content flex flex-col gap-3 living-room-content ${contentModeClass}`}>
      {/* Unified Add / Edit / Complete / Drop / Reexperience modals */}
      {!readOnly && showAddModal && (
        <MediaModal
          initialStatus={defaultAddStatus}
          initialType={addInitialType}
          preferInitialStatus={Boolean(zone) || statusFilter !== "all"}
          preferInitialType={Boolean(addInitialType)}
          ratingSystem={ratingSystem}
          existingTags={existingTags}
          workspace={workspace}
          onLogReexperience={(entry) => {
            onCloseAddModal();
            setReexperiencingItem(entry);
          }}
          onEditExisting={(item) => {
            onCloseAddModal();
            setEditingItem(item);
          }}
          onClose={onCloseAddModal}
          onSuccess={onToast}
        />
      )}

      {!readOnly && editingItem && (
        <MediaModal
          existing={editingItem}
          ratingSystem={ratingSystem}
          existingTags={existingTags}
          onClose={() => setEditingItem(null)}
          onSuccess={onToast}
        />
      )}

      {inspectingItem && (
        <MediaDetailModal
          key={inspectingItem._id}
          item={inspectingItem}
          readOnly={readOnly}
          ratingSystem={ratingSystem}
          onRatingSaved={handleRatingSaved}
          onClose={() => onInspectKeyChange(null)}
          onEdit={() => {
            const target = inspectingItem;
            onInspectKeyChange(null);
            setEditingItem(target);
          }}
          onComplete={
            inspectingItem.status === "currently"
              ? () => {
                  const target = inspectingItem;
                  onInspectKeyChange(null);
                  setCompletingItem(target);
                }
              : undefined
          }
          onDrop={
            inspectingItem.status === "currently"
              ? () => {
                  const target = inspectingItem;
                  onInspectKeyChange(null);
                  setDroppingItem(target);
                }
              : undefined
          }
          onReexperience={
            inspectingItem.status === "library"
              ? () => {
                  const target = inspectingItem;
                  onInspectKeyChange(null);
                  setReexperiencingItem(target);
                }
              : undefined
          }
          onSelectTag={(tag) => {
            handleTagNavigate(tag);
          }}
          onToast={onToast}
          onOpenUsernameProfile={onOpenUsernameProfile}
        />
      )}

      {!readOnly && completingItem && (
        <CompleteModal
          item={completingItem}
          ratingSystem={ratingSystem}
          onClose={() => setCompletingItem(null)}
          onSuccess={onToast}
        />
      )}

      {!readOnly && droppingItem && (
        <DropModal
          item={droppingItem}
          onClose={() => setDroppingItem(null)}
          onSuccess={onToast}
        />
      )}

      {!readOnly && reexperiencingItem && (
        <ReexperienceModal
          entry={reexperiencingItem}
          ratingSystem={ratingSystem}
          onClose={() => setReexperiencingItem(null)}
          onSuccess={onToast}
        />
      )}

      {!workspace ? (
        <LoadingSkeleton />
      ) : isSearching ? (
        <section className="room-search-results" aria-label="Search results">
          <header className="room-search-head">
            <div>
              <p className="room-eyebrow">Searching every collection</p>
              <h1 className="room-collection-title">
                Notes for “{searchQuery.trim()}”
                <span className="room-collection-count">
                  {searchResults.length} {searchResults.length === 1 ? "entry" : "entries"}
                </span>
              </h1>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onSearchChange("")}>
              Clear search
            </button>
          </header>
          {searchResults.length === 0 ? (
            renderEmptyJournal("search")
          ) : (
            <>
              <div className="journal-page room-search-list">
                {renderCards(visibleItems, false, true)}
              </div>
              {activeItems.length > visibleItems.length && (
                <div className="load-more-row">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={loadMore}>
                    Show {Math.min(JOURNAL_PAGE_SIZE, activeItems.length - visibleItems.length)} more
                    <span className="opacity-60">
                      {" "}({visibleItems.length} of {activeItems.length})
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      ) : zone ? (
        <section
          className="zone-collection"
          ref={zoneViewRef}
          data-zone={zone}
          aria-labelledby="zone-collection-title"
        >
          <header className="zone-collection-header">
            <button
              type="button"
              className="zone-back-btn"
              onClick={handleExitZone}
            >
              ← Back to room
            </button>
            <div className="zone-collection-heading">
              <h1
                id="zone-collection-title"
                className="zone-collection-title"
                tabIndex={-1}
              >
                {ZONE_META[zone].title}
                <span className="zone-collection-count">
                  {zoneItems.length} {zoneItems.length === 1 ? "piece" : "pieces"}
                </span>
              </h1>
              {ratingStamp && (
                <span className="zone-collection-stamp" aria-hidden="true">
                  <TasteStamp key={ratingStamp.nonce} stamp={ratingStamp} />
                </span>
              )}
            </div>
            <div className="zone-collection-tools">
              <div className="zone-tab-group" role="group" aria-label="Sort collection">
                <button
                  type="button"
                  className={`zone-tab ${effectiveZoneSort === "recent" ? "active" : ""}`}
                  aria-pressed={effectiveZoneSort === "recent"}
                  onClick={() => onZoneSortChange("recent")}
                >
                  Recent
                </button>
                {zone !== "currently" && (
                  <button
                    type="button"
                    className={`zone-tab ${effectiveZoneSort === "rating" ? "active" : ""}`}
                    aria-pressed={effectiveZoneSort === "rating"}
                    onClick={() => onZoneSortChange("rating")}
                  >
                    Rating
                  </button>
                )}
                <button
                  type="button"
                  className={`zone-tab ${effectiveZoneSort === "alpha" ? "active" : ""}`}
                  aria-pressed={effectiveZoneSort === "alpha"}
                  onClick={() => onZoneSortChange("alpha")}
                >
                  A–Z
                </button>
              </div>
              {zone === "screen" && (
                <div className="zone-tab-group" role="group" aria-label="Filter screen collection">
                  {([
                    ["all", "All"],
                    ["movie", "Movies"],
                    ["tvshow", "TV"],
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className={`zone-tab ${zoneScreen === value ? "active" : ""}`}
                      aria-pressed={zoneScreen === value}
                      onClick={() => onZoneScreenChange(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <div className="zone-layout-toggle" role="group" aria-label="Collection layout">
                <button
                  type="button"
                  className={`zone-tab ${layout === "shelf" ? "active" : ""}`}
                  aria-pressed={layout === "shelf"}
                  onClick={() => onLayoutChange("shelf")}
                >
                  {Icons.shelf}
                  <span>Shelf</span>
                </button>
                <button
                  type="button"
                  className={`zone-tab ${layout === "journal" ? "active" : ""}`}
                  aria-pressed={layout === "journal"}
                  onClick={() => onLayoutChange("journal")}
                >
                  {Icons.journal}
                  <span>Journal</span>
                </button>
              </div>
              {!readOnly && (
                <button type="button" className="btn btn-primary btn-sm zone-log-btn" onClick={onOpenAddModal}>
                  {Icons.plus}
                  <span>{zoneLogLabel}</span>
                </button>
              )}
            </div>
          </header>
          {zoneItems.length === 0 ? (
            <div className="empty-state zone-empty-state">
              <p className="empty-line">{ZONE_META[zone].emptyLine}</p>
              <p className="empty-sub">
                {zone === "currently"
                  ? "Start something from your wishlist or log an in-progress title."
                  : "Log something finished and it will settle onto this furniture."}
              </p>
              {!readOnly && (
                <button type="button" className="btn btn-primary btn-sm" onClick={onOpenAddModal}>
                  {Icons.plus} {zoneLogLabel}
                </button>
              )}
            </div>
          ) : layout === "journal" ? (
            <>
              <div className="journal-page zone-journal-page">
                {renderCards(visibleItems, false, zone === "currently")}
              </div>
              {activeItems.length > visibleItems.length && (
                <div className="load-more-row">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={loadMore}>
                    Load more
                    <span className="opacity-60">
                      {" "}({visibleItems.length} of {activeItems.length})
                    </span>
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="zone-shelf-grid">
                {visibleItems.map((item) => (
                  <div className="zone-shelf-slot" key={`${item.status}-${item._id}`}>
                    <ShelfCase
                      item={item}
                      onOpen={(picked) => handleCardInspect(picked._id, picked.status)}
                    />
                  </div>
                ))}
              </div>
              {activeItems.length > visibleItems.length && (
                <div className="load-more-row">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={loadMore}>
                    Load more
                    <span className="opacity-60">
                      {" "}({visibleItems.length} of {activeItems.length})
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      ) : viewLayout === "shelf" ? (
        <LivingRoom allUnified={allUnified} onOpenZone={handleOpenZoneFromRoom} />
      ) : (
        <>
          {/* Legacy filtered Journal view */}
          <div className="journal-controls is-journal" ref={filtersRef}>
            <div className="journal-controls-top">
              <button
                type="button"
                className="btn btn-ghost btn-sm journal-back-room"
                onClick={() => onLayoutChange("shelf")}
              >
                ← Back to room
              </button>
              <div
                className="status-pills status-pills-primary"
                role="group"
                aria-label="Filter by status"
                onKeyDown={handleTabListKeyDown}
              >
                {(["all", "library", "currently", "wishlist", "dnf"] as StatusFilter[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={statusFilter === s}
                    className={`status-pill status-pill-${s} ${statusFilter === s ? "active" : ""}`}
                    onFocus={(e) => e.currentTarget.scrollIntoView({ inline: "nearest", block: "nearest" })}
                    onClick={() => onStatusFilterChange(s)}
                  >
                    <span>{statusLabel(s)}</span>
                    <span className="pill-count">{counts[s]}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="journal-filters-toggle"
                aria-expanded={filtersOpen}
                aria-controls={filtersPanelId}
                onClick={() => setFiltersOpen((open) => !open)}
              >
                <span>Filters</span>
                {activeSecondaryFilterCount > 0 && (
                  <span className="journal-filters-count" aria-label={`${activeSecondaryFilterCount} active`}>
                    {activeSecondaryFilterCount}
                  </span>
                )}
                <span className="journal-filters-caret" aria-hidden="true">▾</span>
              </button>
            </div>

            <div
              id={filtersPanelId}
              className={`journal-secondary-controls ${filtersOpen ? "is-open" : ""}`}
            >
              <div
                className="status-pills media-pills"
                role="group"
                aria-label="Filter by media type"
                onKeyDown={handleTabListKeyDown}
              >
                {[{ value: "all" as const, label: "All media" }, ...MEDIA_TYPES].map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={typeFilter === value}
                    className={`status-pill type-${value} ${typeFilter === value ? "active" : ""}`}
                    onFocus={(e) => e.currentTarget.scrollIntoView({ inline: "nearest", block: "nearest" })}
                    onClick={() => onTypeFilterChange(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="control-selects">
                {availableTags.length > 0 && (
                  <select
                    className="select select-compact"
                    aria-label="Filter by tag"
                    value={tagFilter ?? ""}
                    onChange={(e) => onTagFilterChange(e.target.value || null)}
                  >
                    <option value="">All tags</option>
                    {availableTags.map((t) => (
                      <option key={t.tag} value={t.tag}>
                        #{t.tag} ({t.count})
                      </option>
                    ))}
                  </select>
                )}

                {showRatingTypeFilter && (
                  <select
                    className="select select-compact"
                    aria-label="Filter by rating type"
                    value={effectiveRatingTypeFilter}
                    onChange={(e) => onRatingTypeFilterChange(e.target.value as RatingTypeFilter)}
                  >
                    <option value="all">All ratings</option>
                    {availableRatingCategories.includes("head_heart") && (
                      <option value="head_heart">Head &amp; Heart</option>
                    )}
                    {availableRatingCategories.includes("stars_5") && (
                      <option value="stars_5">5-Star</option>
                    )}
                    {availableRatingCategories.includes("thumbs") && (
                      <option value="thumbs">Thumbs</option>
                    )}
                    {availableRatingCategories.includes("unrated") && (
                      <option value="unrated">Unrated</option>
                    )}
                  </select>
                )}

                <select
                  className="select select-compact"
                  aria-label="Sort entries"
                  value={effectiveSortOption}
                  onChange={(e) => onSortOptionChange(e.target.value as SortOption)}
                >
                  <option value="dateNewest">Newest</option>
                  <option value="dateOldest">Oldest</option>
                  {showRatingSort && <option value="rating">Highest rated</option>}
                  {showRatingSort && <option value="ratingAscending">Lowest rated</option>}
                  {showRatingSort && canUseHeadHeartSorts && (
                    <option value="ratingHead">Highest Head</option>
                  )}
                  {showRatingSort && canUseHeadHeartSorts && (
                    <option value="ratingHeart">Highest Heart</option>
                  )}
                  {showRatingSort && canUseHeadHeartSorts && (
                    <option value="ratingDiff">Biggest difference</option>
                  )}
                  <option value="alphaAZ">A–Z</option>
                  <option value="alphaZA">Z–A</option>
                </select>
              </div>
            </div>

            {showWishlistPick && (
              <div className="wishlist-pick-row">
                <button
                  type="button"
                  className="btn btn-primary btn-sm wishlist-pick-btn"
                  onClick={handlePickForMe}
                  disabled={wishlistPickCandidates.length === 0}
                  title={
                    wishlistPickCandidates.length === 0
                      ? "No wishlist items match these filters"
                      : `Pick from ${wishlistPickCandidates.length} filtered wishlist ${wishlistPickCandidates.length === 1 ? "item" : "items"}`
                  }
                >
                  {Icons.dice}
                  <span>Pick for me</span>
                </button>
              </div>
            )}

            {tagFilter && (
              <div className="active-tag-row">
                <span className="opacity-65">Filtered by tag:</span>
                <button
                  type="button"
                  className="tag-chip is-active"
                  onClick={() => onTagFilterChange(null)}
                >
                  <span>#{tagFilter}</span>
                  <span aria-hidden="true">×</span>
                </button>
              </div>
            )}
          </div>

          <div className="journal-collection-heading">
            <h1 className="room-collection-title">
              {statusFilter === "all" ? "All entries" : statusLabel(statusFilter)}
              <span className="room-collection-count">
                {filteredItems.length} {filteredItems.length === 1 ? "entry" : "entries"}
              </span>
            </h1>
            {ratingStamp && (
              <span className="zone-collection-stamp" aria-hidden="true">
                <TasteStamp key={ratingStamp.nonce} stamp={ratingStamp} />
              </span>
            )}
          </div>

          {filteredItems.length === 0 ? (
            renderEmptyJournal("legacy")
          ) : (
            <>
              <div className="journal-page">
                {renderCards(visibleItems, true, statusFilter === "all")}
              </div>
              {activeItems.length > visibleItems.length && (
                <div className="load-more-row">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={loadMore}>
                    Show {Math.min(JOURNAL_PAGE_SIZE, activeItems.length - visibleItems.length)} more
                    <span className="opacity-60">
                      {" "}({visibleItems.length} of {activeItems.length})
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

function ShelfRatingChip({
  entry,
}: {
  entry: Pick<MediaEntry, "headRating" | "heartRating" | "rating" | "ratingSystem">;
}) {
  if (isHeadHeartEntry(entry)) {
    return (
      <span className="shelf-rating-chip shelf-rating-chip-dial" aria-hidden="true">
        <HeadHeartDial head={entry.headRating} heart={entry.heartRating} size={20} />
      </span>
    );
  }
  const normalizedScore = getNormalizedScore(entry);
  if (normalizedScore === null) return null;
  const effectiveSystem =
    entry.ratingSystem ??
    (entry.headRating != null && entry.heartRating != null ? "head_heart" : undefined);

  if (
    (effectiveSystem === "stars_5" || (effectiveSystem as string) === "score_10") &&
    entry.rating != null
  ) {
    const starVal =
      (effectiveSystem as string) === "score_10"
        ? Math.max(0.5, Math.min(5, Math.round(entry.rating) / 2))
        : entry.rating;
    const starText = Number.isInteger(starVal) ? String(starVal) : starVal.toFixed(1);
    return (
      <span className="shelf-rating-chip shelf-rating-chip-stars" aria-hidden="true">
        <span className="shelf-rating-star">★</span>
        {starText}
      </span>
    );
  }
  if (effectiveSystem === "thumbs" && entry.rating != null) {
    const liked = entry.rating === 1;
    return (
      <span
        className={`shelf-rating-chip shelf-rating-chip-thumb ${liked ? "thumb-up" : "thumb-down"}`}
        aria-hidden="true"
      >
        {liked ? Icons.thumbUp : Icons.thumbDown}
      </span>
    );
  }
  return (
    <span className="shelf-rating-chip shelf-rating-chip-score" aria-hidden="true">
      {normalizedScore.toFixed(1)}
    </span>
  );
}

const ShelfCover = memo(function ShelfCover({
  item,
  showBadges = true,
}: {
  item: UnifiedMedia;
  showBadges?: boolean;
}) {
  const [failedPoster, setFailedPoster] = useState<string>();
  const typeInfo = MEDIA_TYPE_MAP.get(item.type);
  const hasPoster = Boolean(item.posterUrl && failedPoster !== item.posterUrl);
  const entry = item.status === "library" ? item : null;
  const currently = item.status === "currently" ? item : null;
  const dnf = item.status === "dnf" ? item : null;
  const progressInfo = getProgressDisplay(currently ?? dnf);
  const progressPct = Math.max(
    0,
    Math.min(100, Number.isFinite(progressInfo.progressPct) ? progressInfo.progressPct : 0)
  );
  const hasNotes = Boolean(item.notes && item.notes.trim());
  const placeholderMeta = [item.creator, item.releaseYear].filter(Boolean).join(" · ");

  return (
    <>
      <span className="shelf-case-frame">
        {hasPoster ? (
          <img
            src={item.posterUrl}
            alt=""
            className="shelf-case-img"
            loading="lazy"
            decoding="async"
            width={300}
            height={450}
            referrerPolicy="no-referrer"
            draggable={false}
            onError={() => setFailedPoster(item.posterUrl)}
          />
        ) : (
          <span className="shelf-case-placeholder" aria-hidden="true">
            <span className="shelf-case-placeholder-icon">{typeInfo?.icon}</span>
            <span className="shelf-case-placeholder-inner">
              <span className="shelf-case-placeholder-title">{item.title}</span>
              {placeholderMeta && (
                <span className="shelf-case-placeholder-meta">{placeholderMeta}</span>
              )}
            </span>
          </span>
        )}
        <span className="shelf-case-shape" aria-hidden="true" />
        {currently && progressInfo.hasProgress && (
          <span className="shelf-case-progress" aria-hidden="true">
            <span
              className="shelf-case-progress-fill"
              style={{ width: `${progressPct}%` }}
            />
          </span>
        )}
        {showBadges && entry && <ShelfRatingChip entry={entry} />}
        {showBadges && hasNotes && <span className="shelf-case-note-dot" aria-hidden="true" />}
      </span>
      {item.type === "book" && <span className="shelf-case-edge" aria-hidden="true" />}
    </>
  );
});

const ShelfCase = memo(function ShelfCase({
  item,
  onOpen,
  showBadges = true,
  className = "",
}: {
  item: UnifiedMedia;
  onOpen: (item: UnifiedMedia) => void;
  showBadges?: boolean;
  className?: string;
}) {
  const typeInfo = MEDIA_TYPE_MAP.get(item.type);
  const entry = item.status === "library" ? item : null;
  const hasNotes = Boolean(item.notes && item.notes.trim());
  const ratingLabel = entry ? getOriginalRatingLabel(entry) : "";
  const ariaLabel = [
    item.title,
    typeInfo?.label ?? item.type,
    item.releaseYear ? String(item.releaseYear) : null,
    statusLabel(item.status),
    ratingLabel && ratingLabel !== "Unrated" ? ratingLabel : null,
    hasNotes ? "has notes" : null,
  ]
    .filter(Boolean)
    .join(", ");

  const classes = [
    "shelf-case",
    `shelf-case-${item.type}`,
    `type-${item.type}`,
    `is-${item.status}`,
    item.status === "wishlist" ? "is-wishlist" : "",
    item.status === "dnf" ? "is-dnf" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      className={classes}
      aria-label={ariaLabel}
      title={item.title}
      onClick={() => onOpen(item)}
    >
      <ShelfCover item={item} showBadges={showBadges} />
    </button>
  );
});


const SPINE_PALETTE = [
  "#D98B7E",
  "#7E9BB5",
  "#B58DB6",
  "#D6B56F",
  "#82A98C",
  "#C97E59",
  "#8C8BB5",
  "#B07A8E",
];

function spineColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return SPINE_PALETTE[hash % SPINE_PALETTE.length];
}

function RoomSvgDefs({ uid }: { uid: string }) {
  return (
    <svg className="room-svg-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <pattern id={`${uid}-floor-grain`} width="180" height="42" patternUnits="userSpaceOnUse">
          <path d="M2 8 L78 7 M96 10 L170 9" stroke="#81533F" strokeWidth="1.3" opacity="0.3" strokeLinecap="round" />
          <path d="M18 25 L112 24 M132 27 L176 26" stroke="#81533F" strokeWidth="1" opacity="0.24" strokeLinecap="round" />
          <path d="M6 37 C 32 33, 58 40, 84 36" fill="none" stroke="#81533F" strokeWidth="1.1" opacity="0.22" strokeLinecap="round" />
        </pattern>
        <pattern id={`${uid}-wall-hatch`} width="34" height="34" patternUnits="userSpaceOnUse" patternTransform="rotate(-7)">
          <path d="M2 30 L26 4" stroke="#291D30" strokeWidth="0.8" opacity="0.09" strokeLinecap="round" />
          <path d="M14 33 L32 15" stroke="#291D30" strokeWidth="0.6" opacity="0.06" strokeLinecap="round" />
        </pattern>
        <symbol id={`${uid}-book`} viewBox="0 0 18 54">
          <rect x="2" y="1.5" width="14" height="51" rx="2.2" fill="#B67C56" stroke="#291D30" strokeWidth="2" />
          <path d="M4.5 10 H13.5 M4.5 44 H13.5" stroke="#291D30" strokeWidth="1.2" opacity="0.7" strokeLinecap="round" />
          <rect x="6.2" y="19" width="5.6" height="16" rx="1" fill="#F7E6C9" stroke="#291D30" strokeWidth="1.1" opacity="0.8" />
        </symbol>
        <symbol id={`${uid}-leaf`} viewBox="0 0 28 18">
          <path d="M2 9 C 8 2, 20 1, 26 8 C 20 16, 9 17, 2 9 Z" fill="#78956A" stroke="#291D30" strokeWidth="1.7" strokeLinejoin="round" />
          <path d="M5 9 C 11 8, 17 8, 23 9" fill="none" stroke="#291D30" strokeWidth="1.1" opacity="0.65" strokeLinecap="round" />
        </symbol>
        <symbol id={`${uid}-case-edge`} viewBox="0 0 10 60">
          <rect x="1.5" y="1" width="7" height="58" rx="1.5" fill="#F7E6C9" stroke="#291D30" strokeWidth="1.6" />
          <path d="M3 6 V54 M5.5 5 V55 M7.5 8 V52" stroke="#81533F" strokeWidth="0.7" opacity="0.5" />
        </symbol>
        <symbol id={`${uid}-handle`} viewBox="0 0 14 14">
          <circle cx="7" cy="7" r="4.6" fill="#FFD699" stroke="#291D30" strokeWidth="1.8" />
          <path d="M4.6 7.1 L9.3 6.8" stroke="#291D30" strokeWidth="1.2" strokeLinecap="round" />
        </symbol>
        <symbol id={`${uid}-grain`} viewBox="0 0 120 18">
          <path d="M3 6 C 24 2, 42 10, 64 5 C 83 1, 101 9, 117 5" fill="none" stroke="#291D30" strokeWidth="1.2" opacity="0.25" strokeLinecap="round" />
          <path d="M12 13 C 34 10, 52 16, 78 12 C 92 10, 104 14, 112 12" fill="none" stroke="#291D30" strokeWidth="1" opacity="0.2" strokeLinecap="round" />
        </symbol>
        <symbol id={`${uid}-hatch`} viewBox="0 0 24 12">
          <path d="M2 10 L8 2 M9 10 L15 2 M16 10 L22 2" stroke="#291D30" strokeWidth="1.2" opacity="0.32" strokeLinecap="round" />
        </symbol>
      </defs>
    </svg>
  );
}

function RoomBackdrop({ variant, uid }: { variant: "desktop" | "mobile"; uid: string }) {
  if (variant === "mobile") {
    return (
      <svg
        className="room-backdrop room-backdrop-mobile"
        viewBox="0 0 390 680"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <radialGradient id={`${uid}-m-lamp`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFD699" stopOpacity="0.75" />
            <stop offset="60%" stopColor="#FFD699" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#FFD699" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${uid}-m-window`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFF7DE" />
            <stop offset="100%" stopColor="#FFD699" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width="390" height="680" fill="#E8D6BE" />
        <rect x="0" y="0" width="390" height="442" fill="#E4D1B8" />
        <rect x="0" y="0" width="390" height="442" fill={`url(#${uid}-wall-hatch)`} opacity="0.7" />
        {/* softly lit window */}
        <rect x="154" y="14" width="64" height="42" rx="3" fill="#B67C56" stroke="#291D30" strokeWidth="2.2" />
        <rect x="160" y="20" width="52" height="30" rx="1.5" fill={`url(#${uid}-m-window)`} stroke="#291D30" strokeWidth="1.4" />
        <path d="M186 20 V50 M160 35 H212" stroke="#81533F" strokeWidth="1.7" />
        <path d="M162 18 L160 8 M210 18 L214 8 M148 28 C 146 14, 154 8, 166 6" fill="none" stroke="#291D30" strokeWidth="1.5" strokeLinecap="round" opacity="0.7" />
        {/* framed artwork */}
        <rect x="304" y="16" width="72" height="52" rx="2" fill="#81533F" stroke="#291D30" strokeWidth="2.2" />
        <rect x="310" y="22" width="60" height="40" rx="1" fill="#F7E6C9" stroke="#291D30" strokeWidth="1.3" />
        <path d="M334 50 C 326 45, 322 40, 331 34 C 336 31, 341 33, 341 37 C 341 33, 346 31, 351 34 C 360 40, 356 45, 348 50 C 346 52, 344 51, 341 49 C 338 51, 336 52, 334 50 Z" fill="#F8A4C9" stroke="#291D30" strokeWidth="1.4" strokeLinejoin="round" />
        <circle cx="326" cy="34" r="5" fill="#9EC8FA" stroke="#291D30" strokeWidth="1.3" />
        <path d="M315 57 C 330 55, 348 59, 365 56" fill="none" stroke="#291D30" strokeWidth="1" opacity="0.5" strokeLinecap="round" />
        {/* tiny pleated lamp */}
        <circle cx="14" cy="250" r="70" fill={`url(#${uid}-m-lamp)`} className="room-lamp-glow" />
        <path d="M14 268 V424" stroke="#291D30" strokeWidth="4" strokeLinecap="round" />
        <ellipse cx="14" cy="427" rx="18" ry="5" fill="#81533F" stroke="#291D30" strokeWidth="1.8" />
        <path d="M-12 178 L40 178 L31 232 L-3 232 Z" fill="#FFD699" stroke="#291D30" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M-3 182 L-1 230 M6 182 L7 230 M15 182 L15 230 M24 182 L23 230 M32 182 L30 228" stroke="#291D30" strokeWidth="1" opacity="0.48" />
        {/* skirting + floor */}
        <rect x="0" y="424" width="390" height="16" fill="#D9C4A8" stroke="#291D30" strokeWidth="1.8" />
        <rect x="0" y="440" width="390" height="240" fill="#C99A72" />
        <rect x="0" y="440" width="390" height="240" fill={`url(#${uid}-floor-grain)`} opacity="0.85" />
        <path d="M0 440 H390" stroke="#291D30" strokeWidth="2.2" />
        <path d="M58 442 L12 678 M130 442 L104 678 M198 442 L198 678 M262 442 L292 678 M330 442 L378 678" stroke="#291D30" strokeWidth="1.1" opacity="0.18" />
        {/* rug */}
        <path d="M40 548 L352 548 L378 662 L10 662 Z" fill="#D9A2A0" stroke="#291D30" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M58 562 L336 562 L356 648 L30 648 Z" fill="none" stroke="#F7E6C9" strokeWidth="2" strokeDasharray="7 6" opacity="0.75" />
        <path d="M98 606 L194 576 L292 606 L196 638 Z" fill="none" stroke="#81533F" strokeWidth="1.7" opacity="0.45" />
        <path d="M8 664 L8 672 M22 664 L22 672 M338 664 L338 672 M356 664 L356 672 M372 664 L372 672" stroke="#291D30" strokeWidth="1.4" opacity="0.55" />
      </svg>
    );
  }
  return (
    <svg
      className="room-backdrop room-backdrop-desktop"
      viewBox="0 0 1440 840"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id={`${uid}-lamp-glow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFD699" stopOpacity="0.82" />
          <stop offset="55%" stopColor="#FFD699" stopOpacity="0.25" />
          <stop offset="100%" stopColor="#FFD699" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-window-glow`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFF9E8" />
          <stop offset="100%" stopColor="#FFD699" />
        </linearGradient>
        <linearGradient id={`${uid}-wall-wash`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F3E5CF" />
          <stop offset="100%" stopColor="#E3CEB4" />
        </linearGradient>
      </defs>
      {/* wall + floor */}
      <rect x="0" y="0" width="1440" height="840" fill="#E8D6BE" />
      <rect x="0" y="0" width="1440" height="596" fill={`url(#${uid}-wall-wash)`} />
      <rect x="0" y="0" width="1440" height="596" fill={`url(#${uid}-wall-hatch)`} opacity="0.75" />
      {/* softly lit window */}
      <rect x="498" y="24" width="246" height="128" rx="5" fill="#B67C56" stroke="#291D30" strokeWidth="2.6" />
      <rect x="510" y="36" width="222" height="100" rx="2" fill={`url(#${uid}-window-glow)`} stroke="#291D30" strokeWidth="1.8" />
      <path d="M621 36 V136 M510 86 H732" stroke="#81533F" strokeWidth="2.2" />
      <path d="M512 33 C 508 12, 532 8, 550 4 M728 33 C 732 12, 708 8, 690 4 M492 56 C 486 30, 502 14, 530 10 M750 56 C 756 30, 740 14, 712 10" fill="none" stroke="#291D30" strokeWidth="1.9" strokeLinecap="round" opacity="0.72" />
      {/* framed Head & Heart artwork */}
      <rect x="822" y="30" width="186" height="118" rx="3" fill="#81533F" stroke="#291D30" strokeWidth="2.6" />
      <rect x="834" y="42" width="162" height="94" rx="1.5" fill="#F7E6C9" stroke="#291D30" strokeWidth="1.6" />
      <path d="M894 108 C 872 95, 862 78, 884 65 C 900 56, 914 62, 914 74 C 914 62, 928 56, 944 65 C 966 78, 956 95, 934 108 C 928 112, 920 110, 914 105 C 908 110, 900 112, 894 108 Z" fill="#F8A4C9" stroke="#291D30" strokeWidth="2.2" strokeLinejoin="round" />
      <circle cx="870" cy="72" r="13" fill="#9EC8FA" stroke="#291D30" strokeWidth="2" />
      <path d="M870 59 V85 M857 72 H883" stroke="#291D30" strokeWidth="1.2" opacity="0.45" />
      <path d="M848 119 C 880 115, 922 122, 960 118" fill="none" stroke="#291D30" strokeWidth="1.4" opacity="0.48" strokeLinecap="round" />
      {/* skirting board */}
      <rect x="0" y="558" width="1440" height="36" fill="#D9C4A8" stroke="#291D30" strokeWidth="2.2" />
      <path d="M0 568 H1440" stroke="#291D30" strokeWidth="1" opacity="0.28" />
      <path d="M0 592 H1440" stroke="#291D30" strokeWidth="2.4" />
      {/* floor */}
      <rect x="0" y="594" width="1440" height="246" fill="#C99A72" />
      <rect x="0" y="594" width="1440" height="246" fill={`url(#${uid}-floor-grain)`} opacity="0.95" />
      <path d="M720 420 L40 838 M720 420 L285 838 M720 420 L520 838 M720 420 L900 838 M720 420 L1160 838 M720 420 L1402 838" stroke="#291D30" strokeWidth="1.2" opacity="0.14" />
      <path d="M0 684 C 420 678, 980 688, 1440 680 M0 764 C 500 758, 970 770, 1440 762" fill="none" stroke="#81533F" strokeWidth="1.1" opacity="0.18" />
      {/* patterned rug */}
      <path d="M282 618 L1158 618 L1326 828 L114 828 Z" fill="#D9A2A0" stroke="#291D30" strokeWidth="2.6" strokeLinejoin="round" />
      <path d="M322 636 L1122 636 L1258 806 L178 806 Z" fill="none" stroke="#F7E6C9" strokeWidth="2.4" strokeDasharray="10 8" opacity="0.8" />
      <path d="M520 726 L720 660 L920 726 L720 790 Z" fill="none" stroke="#81533F" strokeWidth="2" opacity="0.42" />
      <path d="M620 726 L720 692 L820 726 L720 760 Z" fill="none" stroke="#81533F" strokeWidth="1.6" opacity="0.32" />
      <path d="M300 690 L342 674 L384 690 L342 706 Z M1050 690 L1092 674 L1134 690 L1092 706 Z" fill="none" stroke="#F7E6C9" strokeWidth="1.8" opacity="0.65" />
      <path d="M114 830 L108 840 M136 830 L132 840 M158 830 L156 840 M1244 830 L1246 840 M1266 830 L1270 840 M1288 830 L1294 840 M1310 830 L1318 840" stroke="#291D30" strokeWidth="1.6" opacity="0.55" strokeLinecap="round" />
      {/* pleated floor lamp */}
      <circle cx="38" cy="234" r="112" fill={`url(#${uid}-lamp-glow)`} className="room-lamp-glow" />
      <path d="M38 258 C 42 350, 34 470, 38 588" fill="none" stroke="#291D30" strokeWidth="5.5" strokeLinecap="round" />
      <path d="M38 262 C 43 352, 33 470, 38 584" fill="none" stroke="#B67C56" strokeWidth="2.6" strokeLinecap="round" />
      <ellipse cx="38" cy="592" rx="34" ry="9" fill="#81533F" stroke="#291D30" strokeWidth="2.2" />
      <path d="M10 150 L68 150 L56 232 L22 232 Z" fill="#FFD699" stroke="#291D30" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M20 154 L25 230 M30 154 L32 230 M42 154 L42 230 M53 154 L50 230 M61 154 L57 228" stroke="#291D30" strokeWidth="1.1" opacity="0.48" />
      <path d="M14 144 C 30 140, 50 141, 66 144" fill="none" stroke="#291D30" strokeWidth="2" strokeLinecap="round" />
      {/* loose hatching / wall warmth */}
      <path d="M430 502 C 438 490, 450 488, 460 494 M980 470 C 992 456, 1006 456, 1018 464 M382 70 C 392 58, 406 57, 416 64" fill="none" stroke="#291D30" strokeWidth="1.1" opacity="0.16" strokeLinecap="round" />
    </svg>
  );
}

function RoomZone({
  zone,
  label,
  count,
  items,
  uid,
  onOpen,
}: {
  zone: RoomZoneId;
  label: string;
  count: number;
  items: UnifiedMedia[];
  uid: string;
  onOpen: (zone: RoomZoneId, el: HTMLButtonElement) => void;
}) {
  const isNarrowZone = zone === "books" || zone === "screen" || zone === "games";
  return (
    <button
      type="button"
      className={`room-zone room-zone-${zone}`}
      data-zone={zone}
      aria-label={`${label}, ${count} ${count === 1 ? "item" : "items"}. Open collection.`}
      onClick={(event) => onOpen(zone, event.currentTarget)}
    >
      <span className="room-zone-art" aria-hidden="true">
        {zone === "books" && (
          <svg viewBox="0 0 320 570" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <ellipse cx="160" cy="556" rx="138" ry="16" fill="#291D30" opacity="0.16" />
            <rect x="26" y="16" width="268" height="534" rx="7" fill="#B67C56" stroke="#291D30" strokeWidth="4.2" />
            <rect x="13" y="4" width="294" height="28" rx="6" fill="#81533F" stroke="#291D30" strokeWidth="4" />
            <rect x="42" y="38" width="236" height="128" rx="2" fill="#E7D3B7" stroke="#291D30" strokeWidth="2.2" />
            <rect x="42" y="188" width="236" height="148" rx="2" fill="#E2CCA9" stroke="#291D30" strokeWidth="2.2" />
            <rect x="42" y="362" width="236" height="154" rx="2" fill="#E7D3B7" stroke="#291D30" strokeWidth="2.2" />
            <rect x="34" y="166" width="252" height="17" rx="2.5" fill="#81533F" stroke="#291D30" strokeWidth="2.8" />
            <rect x="34" y="336" width="252" height="17" rx="2.5" fill="#81533F" stroke="#291D30" strokeWidth="2.8" />
            <rect x="34" y="516" width="252" height="18" rx="2.5" fill="#81533F" stroke="#291D30" strokeWidth="2.8" />
            <rect x="34" y="548" width="34" height="22" rx="2" fill="#81533F" stroke="#291D30" strokeWidth="2.2" />
            <rect x="250" y="548" width="34" height="22" rx="2" fill="#81533F" stroke="#291D30" strokeWidth="2.2" />
            {/* decorative spines behind the live cover previews */}
            <use href={`#${uid}-book`} x="54" y="52" width="18" height="52" />
            <use href={`#${uid}-book`} x="78" y="56" width="17" height="48" />
            <use href={`#${uid}-book`} x="100" y="50" width="19" height="54" />
            <use href={`#${uid}-book`} x="220" y="52" width="18" height="52" />
            <use href={`#${uid}-book`} x="242" y="54" width="16" height="50" />
            <use href={`#${uid}-book`} x="58" y="202" width="19" height="62" />
            <use href={`#${uid}-book`} x="232" y="203" width="18" height="61" />
            <use href={`#${uid}-book`} x="56" y="380" width="20" height="67" />
            <use href={`#${uid}-book`} x="84" y="386" width="17" height="61" />
            <use href={`#${uid}-book`} x="226" y="382" width="18" height="65" />
            {/* leaning book */}
            <g transform="rotate(-10 286 420)">
              <use href={`#${uid}-book`} x="272" y="380" width="18" height="66" />
            </g>
            {/* trailing plant */}
            <path d="M226 46 C 250 24, 282 36, 296 68 C 306 94, 296 126, 282 150" fill="none" stroke="#4F6B4A" strokeWidth="3.4" strokeLinecap="round" />
            <path d="M252 44 C 264 62, 264 84, 250 104 C 240 122, 244 144, 258 160" fill="none" stroke="#4F6B4A" strokeWidth="2.8" strokeLinecap="round" />
            <use href={`#${uid}-leaf`} x="252" y="52" width="24" height="16" transform="rotate(24 264 60)" />
            <use href={`#${uid}-leaf`} x="274" y="78" width="25" height="16" transform="rotate(48 286 86)" />
            <use href={`#${uid}-leaf`} x="252" y="108" width="23" height="15" transform="rotate(-20 264 116)" />
            <use href={`#${uid}-leaf`} x="234" y="132" width="22" height="15" transform="rotate(15 245 140)" />
            <use href={`#${uid}-leaf`} x="262" y="152" width="24" height="16" transform="rotate(34 274 160)" />
            <path d="M204 42 L232 42 L227 64 L209 64 Z" fill="#C97E59" stroke="#291D30" strokeWidth="2.4" strokeLinejoin="round" />
            <use href={`#${uid}-handle`} x="44" y="170" width="14" height="14" />
            <use href={`#${uid}-handle`} x="262" y="170" width="14" height="14" />
            <use href={`#${uid}-grain`} x="80" y="500" width="120" height="18" />
            <use href={`#${uid}-hatch`} x="270" y="520" width="24" height="12" />
            <path d="M56 292 C 80 286, 104 290, 122 286 M80 320 C 110 314, 142 319, 170 313" fill="none" stroke="#291D30" strokeWidth="1.1" opacity="0.24" strokeLinecap="round" />
          </svg>
        )}
        {zone === "screen" && (
          <svg viewBox="0 0 590 380" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <ellipse cx="296" cy="352" rx="238" ry="18" fill="#291D30" opacity="0.17" />
            {/* console */}
            <rect x="42" y="252" width="506" height="86" rx="10" fill="#B67C56" stroke="#291D30" strokeWidth="4" />
            <rect x="30" y="244" width="530" height="18" rx="6" fill="#81533F" stroke="#291D30" strokeWidth="3.4" />
            <path d="M72 274 V326 M518 274 V326" stroke="#81533F" strokeWidth="3" strokeLinecap="round" opacity="0.5" />
            <use href={`#${uid}-case-edge`} x="76" y="268" width="10" height="54" />
            <use href={`#${uid}-case-edge`} x="90" y="272" width="10" height="50" />
            <use href={`#${uid}-case-edge`} x="104" y="266" width="10" height="56" />
            <rect x="458" y="266" width="56" height="44" rx="4" fill="#F7E6C9" stroke="#291D30" strokeWidth="2.2" />
            <path d="M470 278 H502 M470 288 H494 M470 298 H500" stroke="#81533F" strokeWidth="1.6" strokeLinecap="round" opacity="0.65" />
            <use href={`#${uid}-handle`} x="162" y="284" width="14" height="14" />
            <use href={`#${uid}-handle`} x="418" y="284" width="14" height="14" />
            <use href={`#${uid}-grain`} x="220" y="292" width="120" height="18" />
            <path d="M44 338 L28 350 M546 338 L562 350" stroke="#291D30" strokeWidth="4" strokeLinecap="round" />
            {/* rounded TV */}
            <rect x="92" y="6" width="406" height="240" rx="31" fill="#81533F" stroke="#291D30" strokeWidth="4.4" />
            <rect x="104" y="18" width="382" height="216" rx="24" fill="#291D30" opacity="0.85" />
            <rect x="116" y="30" width="358" height="192" rx="18" fill="#F6D9A7" stroke="#291D30" strokeWidth="2.4" />
            <path d="M132 46 C 198 36, 292 38, 362 46 C 340 56, 188 56, 132 46 Z" fill="#FFD699" opacity="0.65" />
            <path d="M154 74 L282 54 L320 198 L196 212 Z" fill="#FFF3D8" opacity="0.26" />
            <path d="M384 56 C 454 82, 462 180, 392 218" fill="none" stroke="#81533F" strokeWidth="2" opacity="0.24" strokeLinecap="round" />
            <path d="M432 78 L442 92 M446 104 L452 122" stroke="#291D30" strokeWidth="1.6" opacity="0.35" strokeLinecap="round" />
            <circle cx="470" cy="132" r="3" fill="#FFD699" opacity="0.8" />
            <rect x="262" y="242" width="66" height="16" rx="4" fill="#81533F" stroke="#291D30" strokeWidth="2.4" />
            <path d="M130 50 C 150 36, 178 32, 202 34 M430 214 C 460 200, 476 178, 480 154" fill="none" stroke="#291D30" strokeWidth="1.2" opacity="0.28" strokeLinecap="round" />
          </svg>
        )}
        {zone === "games" && (
          <svg viewBox="0 0 310 245" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <ellipse cx="156" cy="226" rx="132" ry="12" fill="#291D30" opacity="0.16" />
            {/* low shelf */}
            <rect x="18" y="170" width="274" height="20" rx="4" fill="#81533F" stroke="#291D30" strokeWidth="3" />
            <rect x="34" y="190" width="16" height="36" rx="3" fill="#B67C56" stroke="#291D30" strokeWidth="2.4" />
            <rect x="260" y="190" width="16" height="36" rx="3" fill="#B67C56" stroke="#291D30" strokeWidth="2.4" />
            <rect x="72" y="148" width="166" height="22" rx="3" fill="#B67C56" stroke="#291D30" strokeWidth="2.4" />
            {/* console */}
            <rect x="28" y="52" width="112" height="98" rx="12" fill="#F7E6C9" stroke="#291D30" strokeWidth="3.4" />
            <rect x="40" y="66" width="88" height="50" rx="7" fill="#81533F" stroke="#291D30" strokeWidth="2.4" />
            <path d="M50 78 H116 M50 88 H100 M50 98 H112" stroke="#F7E6C9" strokeWidth="1.8" opacity="0.55" strokeLinecap="round" />
            <circle cx="46" cy="130" r="4.5" fill="#FFD699" stroke="#291D30" strokeWidth="1.6" />
            <path d="M64 130 H100" stroke="#291D30" strokeWidth="1.6" opacity="0.5" strokeLinecap="round" />
            <path d="M184 170 C 192 144, 176 132, 154 138 C 140 142, 140 158, 152 160" fill="none" stroke="#291D30" strokeWidth="2.2" strokeLinecap="round" />
            {/* wired controller */}
            <rect x="150" y="140" width="86" height="36" rx="16" fill="#B58DB6" stroke="#291D30" strokeWidth="2.8" />
            <circle cx="170" cy="158" r="7" fill="#F7E6C9" stroke="#291D30" strokeWidth="1.8" />
            <path d="M170 152 V164 M164 158 H176" stroke="#291D30" strokeWidth="1.4" />
            <circle cx="216" cy="152" r="4" fill="#F7E6C9" stroke="#291D30" strokeWidth="1.4" />
            <circle cx="224" cy="164" r="4" fill="#F7E6C9" stroke="#291D30" strokeWidth="1.4" />
            {/* upright cases + small shelf */}
            <use href={`#${uid}-case-edge`} x="240" y="96" width="10" height="54" />
            <use href={`#${uid}-case-edge`} x="254" y="102" width="10" height="48" />
            <use href={`#${uid}-case-edge`} x="268" y="92" width="10" height="58" />
            <g transform="rotate(8 288 150)">
              <use href={`#${uid}-case-edge`} x="282" y="92" width="10" height="58" />
            </g>
            <use href={`#${uid}-grain`} x="36" y="206" width="110" height="18" />
            <use href={`#${uid}-hatch`} x="232" y="198" width="24" height="12" />
            <path d="M214 74 C 224 64, 236 66, 244 74 M128 118 C 138 112, 150 114, 156 122" fill="none" stroke="#291D30" strokeWidth="1.1" opacity="0.22" strokeLinecap="round" />
          </svg>
        )}
        {zone === "boardgames" && (
          <svg viewBox="0 0 310 215" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <ellipse cx="156" cy="190" rx="132" ry="16" fill="#291D30" opacity="0.16" />
            {/* stacked boxes */}
            <rect x="20" y="130" width="270" height="48" rx="4" fill="#B67C56" stroke="#291D30" strokeWidth="3.2" />
            <path d="M20 146 H290 M132 130 V178" stroke="#291D30" strokeWidth="1.5" opacity="0.35" />
            <rect x="58" y="94" width="196" height="40" rx="4" fill="#F7E6C9" stroke="#291D30" strokeWidth="3" />
            <path d="M58 106 H254 M140 94 V134" stroke="#291D30" strokeWidth="1.3" opacity="0.32" />
            <use href={`#${uid}-grain`} x="168" y="142" width="110" height="18" />
            <use href={`#${uid}-hatch`} x="32" y="146" width="24" height="12" />
            {/* loose dice */}
            <g transform="rotate(-10 42 184)">
              <rect x="32" y="176" width="18" height="18" rx="4" fill="#F7E6C9" stroke="#291D30" strokeWidth="2" />
              <circle cx="37" cy="181" r="1.5" fill="#291D30" />
              <circle cx="42" cy="185" r="1.5" fill="#291D30" />
              <circle cx="47" cy="189" r="1.5" fill="#291D30" />
            </g>
            <g transform="rotate(12 270 186)">
              <rect x="261" y="177" width="17" height="17" rx="4" fill="#D6B56F" stroke="#291D30" strokeWidth="2" />
              <circle cx="266" cy="182" r="1.4" fill="#291D30" />
              <circle cx="273" cy="189" r="1.4" fill="#291D30" />
            </g>
            {/* wooden playing piece */}
            <path d="M238 66 C 228 66, 224 74, 228 80 C 220 86, 218 96, 224 106 L 240 106 C 246 96, 244 86, 236 80 C 240 74, 236 66, 226 66 Z" fill="#81533F" stroke="#291D30" strokeWidth="2.2" strokeLinejoin="round" transform="translate(24 -34) scale(0.95)" />
            <path d="M112 60 C 120 50, 134 50, 142 58 M22 70 C 30 62, 40 62, 48 68" fill="none" stroke="#291D30" strokeWidth="1.1" opacity="0.22" strokeLinecap="round" />
          </svg>
        )}
        {zone === "currently" && (
          <svg viewBox="0 0 640 240" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <ellipse cx="320" cy="212" rx="270" ry="20" fill="#291D30" opacity="0.16" />
            {/* low oval coffee table */}
            <ellipse cx="320" cy="176" rx="274" ry="42" fill="#81533F" stroke="#291D30" strokeWidth="4" />
            <ellipse cx="320" cy="158" rx="274" ry="44" fill="#B67C56" stroke="#291D30" strokeWidth="4.2" />
            <path d="M82 158 C 156 120, 484 120, 558 158" fill="none" stroke="#291D30" strokeWidth="1.4" opacity="0.2" />
            <path d="M86 168 C 190 204, 450 204, 554 168" fill="none" stroke="#81533F" strokeWidth="2" opacity="0.35" />
            <path d="M122 210 L110 232 M518 210 L530 232" stroke="#291D30" strokeWidth="4.2" strokeLinecap="round" />
            <use href={`#${uid}-grain`} x="220" y="188" width="180" height="18" />
            <use href={`#${uid}-hatch`} x="388" y="182" width="24" height="12" />
            {/* mug + steam + bookmarks */}
            <path d="M52 122 C 46 114, 56 108, 50 100 M66 120 C 60 112, 70 104, 64 96" fill="none" stroke="#291D30" strokeWidth="1.6" opacity="0.35" strokeLinecap="round" />
            <path d="M40 126 H78 L74 154 H44 Z" fill="#F7E6C9" stroke="#291D30" strokeWidth="2.6" strokeLinejoin="round" />
            <path d="M78 132 C 92 130, 92 148, 76 146" fill="none" stroke="#291D30" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M584 128 L602 150 L594 156 L580 134 Z" fill="#D98B7E" stroke="#291D30" strokeWidth="2" />
            <path d="M18 162 L28 184 L20 190 L12 168 Z" fill="#7E9BB5" stroke="#291D30" strokeWidth="2" />
            <path d="M604 176 C 616 166, 626 174, 620 186 C 612 194, 600 186, 604 176 Z" fill="#82A98C" stroke="#291D30" strokeWidth="2" />
          </svg>
        )}
      </span>
      <span className="room-zone-covers" aria-hidden="true">
        {items.map((item, index) => {
          const narrow = isNarrowZone && index % 4 === 3 && items.length > 4;
          if (narrow) {
            return (
              <span
                key={`${item.status}-${item._id}`}
                className={`room-spine room-object room-object-${index}`}
                style={{ "--spine-color": spineColor(item._id) } as React.CSSProperties}
              />
            );
          }
          const progress =
            zone === "currently" && item.status === "currently"
              ? getProgressDisplay(item)
              : null;
          return (
            <span
              key={`${item.status}-${item._id}`}
              className={`room-cover shelf-case-${item.type} room-object room-object-${index}`}
            >
              <ShelfCover item={item} showBadges={false} />
              {progress && (
                <span className="room-progress-marker">
                  {progress.hasProgress ? progress.progressLabel : "in progress"}
                </span>
              )}
            </span>
          );
        })}
      </span>
      <span className="room-zone-label">
        <span className="room-zone-label-title">{label}</span>
        <span className="room-zone-count">{count}</span>
      </span>
    </button>
  );
}

function LivingRoom({
  allUnified,
  onOpenZone,
}: {
  allUnified: UnifiedMedia[];
  onOpenZone: (zone: RoomZoneId, sourceEl: HTMLButtonElement) => void;
}) {
  const uid = safeSvgId(useId());
  const isMobile = useMediaQuery("(max-width: 767px)");
  const previews = useMemo(() => {
    const result = {} as Record<RoomZoneId, UnifiedMedia[]>;
    for (const zone of ROOM_ZONE_IDS) {
      result[zone] = getRoomPreviewItems(allUnified, zone, { isMobile });
    }
    return result;
  }, [allUnified, isMobile]);
  const counts = useMemo(() => {
    const result = {} as Record<RoomZoneId, number>;
    for (const zone of ROOM_ZONE_IDS) {
      result[zone] = getRoomZoneItems(allUnified, zone).length;
    }
    return result;
  }, [allUnified]);

  return (
    <section
      className={`living-room ${isMobile ? "is-mobile" : "is-desktop"}`}
      aria-label="Your living room collection"
    >
      <RoomSvgDefs uid={uid} />
      <div className="living-room-scene">
        <RoomBackdrop variant={isMobile ? "mobile" : "desktop"} uid={uid} />
        {ROOM_ZONE_IDS.map((zone) => (
          <RoomZone
            key={zone}
            zone={zone}
            label={ZONE_META[zone].title}
            count={counts[zone]}
            items={previews[zone]}
            uid={uid}
            onOpen={onOpenZone}
          />
        ))}
        {!isMobile && (
          <div className="room-dust" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <span key={index} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

interface RatingStampState {
  head: number;
  heart: number;
  headRating: number;
  heartRating: number;
  nonce: number;
}

function TasteStamp({
  stamp,
}: {
  stamp: Pick<RatingStampState, "headRating" | "heartRating">;
}) {
  return (
    <span className="taste-cell-stamp" aria-hidden="true">
      <HeadHeartDial head={stamp.headRating} heart={stamp.heartRating} size={26} />
    </span>
  );
}

function RatingBadge({
  entry,
  activeRatingSort,
  size = 34,
}: {
  entry: Pick<MediaEntry, "headRating" | "heartRating" | "rating" | "ratingSystem">;
  activeRatingSort?: SortOption;
  size?: number;
}) {
  if (isHeadHeartEntry(entry)) {
    const highlightAxis =
      activeRatingSort === "ratingHead"
        ? "head"
        : activeRatingSort === "ratingHeart"
        ? "heart"
        : "both";
    return (
      <HeadHeartDial
        head={entry.headRating}
        heart={entry.heartRating}
        size={size}
        highlightAxis={highlightAxis}
      />
    );
  }
  const normalizedScore = getNormalizedScore(entry);
  if (normalizedScore === null) return null;
  const effectiveSystem =
    entry.ratingSystem ??
    (entry.headRating != null && entry.heartRating != null ? "head_heart" : undefined);

  if ((effectiveSystem === "stars_5" || (effectiveSystem as string) === "score_10") && entry.rating != null) {
    const starVal =
      (effectiveSystem as string) === "score_10"
        ? Math.max(0.5, Math.min(5, Math.round(entry.rating) / 2))
        : entry.rating;
    const full = Math.floor(starVal);
    const hasHalf = starVal - full >= 0.25 && starVal - full < 0.75;
    const adjustedFull = starVal - full >= 0.75 ? full + 1 : full;
    const empty = Math.max(0, 5 - adjustedFull - (hasHalf ? 1 : 0));
    return (
      <span
        className="card-rating card-rating-stars"
        style={getRatingColorVars(normalizedScore)}
        title={`${starVal} / 5`}
      >
        {"★".repeat(adjustedFull)}
        {hasHalf && <span className="star-half">★</span>}
        <span className="opacity-30">{"★".repeat(empty)}</span>
      </span>
    );
  }
  if (effectiveSystem === "thumbs" && entry.rating != null) {
    const liked = entry.rating === 1;
    return (
      <span
        className={`card-rating card-rating-thumb ${liked ? "thumb-up" : "thumb-down"}`}
        aria-label={liked ? "Liked" : "Disliked"}
        title={liked ? "Liked" : "Disliked"}
      >
        {liked ? Icons.thumbUp : Icons.thumbDown}
      </span>
    );
  }
  return (
    <span className="card-rating" style={getRatingColorVars(normalizedScore)}>
      {normalizedScore.toFixed(1)}
    </span>
  );
}

function getProgressDisplay(
  item: {
    type: MediaType;
    progress?: number;
    totalPages?: number;
    totalEpisodes?: number;
    currentSeason?: number;
    currentEpisode?: number;
  } | null
) {
  if (!item || item.progress === undefined) {
    return { hasProgress: false, isSeasonEpisodeTracked: false, progressPct: 0, progressLabel: "" };
  }
  const isBookTracked = item.type === "book" && Boolean(item.totalPages && item.totalPages > 0);
  const isSeasonEpisodeTracked =
    item.type === "tvshow" && (item.currentSeason != null || item.currentEpisode != null);
  const isTVTracked =
    item.type === "tvshow" && !isSeasonEpisodeTracked && Boolean(item.totalEpisodes && item.totalEpisodes > 0);
  const progressPct = isBookTracked
    ? Math.min(100, Math.round((item.progress / item.totalPages!) * 100))
    : isTVTracked
    ? Math.min(100, Math.round((item.progress / item.totalEpisodes!) * 100))
    : item.progress;
  const progressLabel = isBookTracked
    ? `p. ${item.progress} / ${item.totalPages}`
    : isSeasonEpisodeTracked
    ? `S${item.currentSeason ?? 1}E${item.currentEpisode ?? 1}`
    : isTVTracked
    ? `Ep ${item.progress} / ${item.totalEpisodes}`
    : `${item.progress}%`;
  return { hasProgress: true, isSeasonEpisodeTracked, progressPct, progressLabel };
}

const MediaCard = memo(function MediaCard({
  item,
  showStatusBadge,
  activeRatingSort,
  onInspect,
  onComplete,
  onTagClick,
  onStart,
  onResumeDnf,
  onToast,
  readOnly,
}: {
  item: UnifiedMedia;
  showStatusBadge: boolean;
  activeRatingSort?: SortOption;
  onInspect: (id: string, status: AppMode) => void;
  onComplete?: (item: CurrentlyItem) => void;
  onTagClick?: (tag: string) => void;
  onStart: (wishlistItemId: Id<"wishlistItems">) => Promise<void>;
  onResumeDnf: (dnfItemId: Id<"dnfItems">) => Promise<void>;
  onToast?: (message: string) => void;
  readOnly?: boolean;
}) {
  const [failedPoster, setFailedPoster] = useState<string>();
  const titleRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);

  const entry = item.status === "library" ? item : null;
  const wishlist = item.status === "wishlist" ? item : null;
  const currently = item.status === "currently" ? item : null;
  const dnf = item.status === "dnf" ? item : null;
  const typeInfo = MEDIA_TYPE_MAP.get(item.type);

  const { hasProgress, isSeasonEpisodeTracked, progressPct, progressLabel } = getProgressDisplay(
    currently ?? dnf
  );

  const handleStart = async () => {
    if (!wishlist) return;
    setBusy(true);
    try {
      await onStart(wishlist._id);
      onToast?.("Moved to In Progress.");
    } catch (error) {
      console.error("Failed to start item:", error);
    } finally {
      setBusy(false);
    }
  };

  const handleResumeDnf = async () => {
    if (!dnf) return;
    setBusy(true);
    try {
      await onResumeDnf(dnf._id);
      onToast?.("Picked back up in In Progress.");
    } catch (error) {
      console.error("Failed to resume DNF item:", error);
    } finally {
      setBusy(false);
    }
  };

  const relogCount = entry?.relogs?.length ?? 0;
  const hasPoster = Boolean(item.posterUrl && failedPoster !== item.posterUrl);
  const hasRating = Boolean(
    entry && (isHeadHeartEntry(entry) || getNormalizedScore(entry) !== null)
  );
  const showInlineStatus =
    showStatusBadge && (item.status !== "library" || !hasRating);
  const hasQuickTransition =
    !readOnly && (Boolean(wishlist) || Boolean(currently && onComplete) || Boolean(dnf));

  return (
    <article
      className={`journal-entry type-${item.type} ${dnf ? "is-dnf" : ""}`}
      onClick={() => {
        titleRef.current?.focus({ preventScroll: true });
        onInspect(item._id, item.status);
      }}
    >
      <div className="entry-layout">
        {hasPoster ? (
          <div className="entry-cover">
            <img
              src={item.posterUrl}
              alt=""
              className="entry-poster"
              loading="lazy"
              decoding="async"
              width={60}
              height={90}
              referrerPolicy="no-referrer"
              onError={() => setFailedPoster(item.posterUrl)}
            />
          </div>
        ) : (
          <div className="entry-cover">
            <span className="entry-poster entry-poster-placeholder" aria-hidden="true">
              {typeInfo?.icon}
            </span>
          </div>
        )}

        <div className="entry-summary">
          {/* Row 1: Big Title (+ relog badge & rating badge if applicable) */}
          <div className="entry-title-row">
            <h3 className="entry-title">
              <button type="button" ref={titleRef} aria-haspopup="dialog">{item.title}</button>
            </h3>
            {entry && relogCount > 0 && (
              <span
                className="relog-pill"
                title={`Logged ${1 + relogCount} times`}
              >
                ↻ {1 + relogCount}×
              </span>
            )}
            {entry && !isHeadHeartEntry(entry) && <RatingBadge entry={entry} activeRatingSort={activeRatingSort} />}
          </div>

          <div className="entry-meta">
            <span className="meta-type-status">
              <span className="meta-type">
                {typeInfo?.icon}
                <span>{typeInfo?.label}</span>
              </span>
              {showInlineStatus && (
                <>
                  <span className="meta-dot" aria-hidden="true">·</span>
                  <span className={`meta-status meta-status-${item.status}`}>
                    {statusLabel(item.status)}
                  </span>
                </>
              )}
            </span>
            {item.releaseYear && (
              <>
                <span className="meta-dot" aria-hidden="true">·</span>
                <span className="meta-year" title="Release year">{item.releaseYear}</span>
              </>
            )}
            <span className="meta-dot" aria-hidden="true">·</span>
            <span className="meta-date" title={formatRelativeDate(item.activityDate)}>
              {dnf ? `Dropped ${formatShortDate(item.activityDate)}` : formatShortDate(item.activityDate)}
            </span>
            <span className="meta-rel">({formatRelativeDate(item.activityDate)})</span>
          </div>

          {/* Progress bar for In Progress or saved progress on DNF */}
          {(currently || (dnf && hasProgress && (dnf.progress ?? 0) > 0)) && (
            <div className="entry-progress">
              {!isSeasonEpisodeTracked && (
                <div className="progress-bar">
                  <div className="progress-fill" style={{ width: `${progressPct}%` }} />
                </div>
              )}
              <span className="progress-text">
                {dnf ? `Stopped at ${progressLabel}` : progressLabel}
              </span>
            </div>
          )}

          {/* DNF Reason */}
          {dnf?.reason && (
            <p className="dnf-reason-line">Reason: {dnf.reason}</p>
          )}
        </div>

        {entry && isHeadHeartEntry(entry) && (
          <div className="entry-rating">
            <RatingBadge entry={entry} activeRatingSort={activeRatingSort} size={64} />
          </div>
        )}

        {/* Review / Note */}
        {item.notes && (
          <SpoilerNote
            key={item._id}
            text={item.notes}
            spoiler={item.notesSpoiler}
            className="entry-note"
          />
        )}

        {/* Clickable #tags */}
        {item.tags && item.tags.length > 0 && (
          <div className="entry-tags" onClick={(e) => e.stopPropagation()}>
            {item.tags.slice(0, 5).map((tag) => (
              <button
                key={tag}
                type="button"
                className="tag-chip"
                onClick={() => onTagClick?.(tag)}
              >
                #{tag}
              </button>
            ))}
          </div>
        )}

        {/* 1-click transition: top-right on desktop, below card content on mobile */}
        {hasQuickTransition && (
          <div className="entry-controls" onClick={(e) => e.stopPropagation()}>
            <div className="entry-actions-bar">
              {wishlist && (
                <button
                  type="button"
                  className="action-btn action-btn-accent"
                  onClick={() => void handleStart()}
                  disabled={busy}
                >
                  {Icons.play}
                  <span>Start</span>
                </button>
              )}
              {currently && onComplete && (
                <button
                  type="button"
                  className="action-btn action-btn-accent"
                  onClick={() => onComplete(currently)}
                >
                  {Icons.check}
                  <span>Finish</span>
                </button>
              )}
              {dnf && (
                <button
                  type="button"
                  className="action-btn"
                  onClick={() => void handleResumeDnf()}
                  disabled={busy}
                >
                  {Icons.play}
                  <span>Resume</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </article>
  );
});

/** Detail modal opened when clicking a card — preserves list scroll position on close. */
function ReviewPublisher({ entry }: { entry: MediaEntry }) {
  const entryId = entry._id;
  const { data: review, error } = useOptionalQuery(api.reviews.getMyReview, { entryId });
  const publish = useMutation(api.reviews.publish);
  const unpublish = useMutation(api.reviews.unpublish);
  const setSync = useMutation(api.reviews.setSync);
  const [autoSync, setAutoSync] = useState(false);
  const sync = review ? Boolean(review.sync) : autoSync;
  const setAttribution = useMutation(api.reviews.setAttribution);
  const [named, setNamed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const canPublish = Boolean(entry.notes?.trim());
  if (error) return <p role="status">Publishing is unavailable right now.</p>;
  if (review === undefined || (!canPublish && !review)) return null;
  const showUsername = review?.showUsername ?? named;
  const url = review ? new URL(`/r/${review.reviewId}`, window.location.origin).href : "";
  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setMessage("");
    try {
      await action();
      setMessage(success);
    } catch {
      setMessage("Couldn’t complete that action. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="review-publisher">
      <summary>{review ? "Published review" : "Publish review"}</summary>
      <p>Anyone can read and search for this page, even if your profile is private. It includes the title, cover, creator, year, date logged, rating and main notes.</p>
      <p>Other sites may keep previews after you unpublish.</p>
      <label>
        <input type="checkbox" disabled={busy} checked={showUsername} onChange={event => {
          const checked = event.target.checked;
          if (review) void run(() => setAttribution({ entryId, showUsername: checked }), "Byline updated.");
          else setNamed(checked);
        }} /> Show my username and profile link
      </label>
      <label>
        <input type="checkbox" checked={sync} disabled={busy || (!canPublish && !sync)}
          onChange={event => {
            const checked = event.target.checked;
            if (!review) setAutoSync(checked);
            else void run(() => setSync({ entryId, sync: checked }),
              checked ? "Review updated and syncing." : "Automatic updates off.");
          }} /> Keep published review in sync
      </label>
      <p>Sync shares the current entry and future edits and re-logs immediately. Clearing the main notes unpublishes the review. With sync off, use Update from entry to share changes.</p>
      <label>
        <input type="checkbox" role="switch" checked={Boolean(review)} disabled={busy}
          onChange={() => {
            if (review) {
              if (window.confirm("Unpublish this review? Its current link will stop working.")) {
                void run(() => unpublish({ entryId }), "Review unpublished.");
              }
            } else void run(() => publish({ entryId, showUsername, sync }), "Review published.");
          }} /> Publish review
      </label>
      {review && <>
        <a className="review-link" href={url} target="_blank" rel="noopener noreferrer">{url}</a>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary btn-sm" disabled={busy}
            onClick={() => void run(() => navigator.clipboard.writeText(url), "Link copied.")}>Copy link</button>
          {canPublish && !sync && <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
            onClick={() => void run(() => publish({ entryId, showUsername }), "Published review updated.")}>Update from entry</button>}
        </div>
      </>}
      <span role="status">{message}</span>
    </details>
  );
}

function PublicReviewPage({ reviewId }: { reviewId: string }) {
  const review = useQuery(api.reviews.getPublicReview, { reviewId });
  useEffect(() => {
    document.title = review ? `${review.title} — Review${review.username ? " by @" + review.username : ""} — Head & Heart` : "Review — Head & Heart";
  }, [review]);
  if (review === undefined) return <p className="collection-content" role="status">Loading review…</p>;
  if (!review) return <section className="collection-content page-sheet empty-state">
    <h1 className="text-3xl">Review unavailable</h1>
    <p>This link may have been removed.</p><a className="btn btn-ghost" href="/">Go to Head &amp; Heart</a>
  </section>;
  const media = MEDIA_TYPE_MAP.get(review.type);
  return (
    <article className={`collection-content page-sheet review-sheet type-${review.type}`}>
      <div className="review-byline">
        {review.username && <a className="see-all-activity-btn" href={`/u/${encodeURIComponent(review.username)}`}>@{review.username}</a>}
        <span>{media?.label} review · {reviewDate(review.dateWatched)}</span>
      </div>
      <div className="review-work">
        {review.posterUrl && <img alt="" src={review.posterUrl} loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
        <div className="min-w-0">
          <h1>{review.catalogId
            ? <a href={mediaPageUrl(review.catalogId)}>{review.title}</a>
            : review.title}</h1>
          <p>{[review.creator, review.releaseYear].filter(Boolean).join(" · ")}</p>
          <div className="review-score">
            <RatingBadge entry={review} size={62} />
          </div>
        </div>
      </div>
      {review.notes && <SpoilerNote text={review.notes} spoiler={review.notesSpoiler} className="review-body" />}
      {review.archiveUsername && (
        <a className="review-more" href={`/u/${encodeURIComponent(review.archiveUsername)}/reviews`}>
          More reviews by @{review.archiveUsername} →
        </a>
      )}
    </article>
  );
}

function MediaDetailModal({
  item,
  readOnly,
  ratingSystem = "head_heart",
  onRatingSaved,
  onClose,
  onEdit,
  onComplete,
  onDrop,
  onReexperience,
  onSelectTag,
  onToast,
  onOpenUsernameProfile,
}: {
  item: UnifiedMedia;
  readOnly?: boolean;
  ratingSystem?: RatingSystem;
  onRatingSaved?: (result: {
    ratingSystem: RatingSystem;
    headRating?: number;
    heartRating?: number;
    rating?: number;
  }) => void;
  onClose: () => void;
  onEdit: () => void;
  onComplete?: () => void;
  onDrop?: () => void;
  onReexperience?: () => void;
  onSelectTag?: (tag: string) => void;
  onToast?: (message: string) => void;
  onOpenUsernameProfile?: (username: string) => void;
}) {
  const updateEntry = useMutation(api.mediaEntries.updateMediaEntry)
    .withOptimisticUpdate(optimisticUpdateMediaEntry);
  const deleteEntry = useMutation(api.mediaEntries.deleteMediaEntry)
    .withOptimisticUpdate((store, args) => optimisticDeleteFromWorkspace(store, "library", args.id));
  const deleteWishlistItem = useMutation(api.wishlist.deleteWishlistItem)
    .withOptimisticUpdate((store, args) => optimisticDeleteFromWorkspace(store, "wishlist", args.id));
  const deleteCurrentlyItem = useMutation(api.currently.deleteCurrentlyItem)
    .withOptimisticUpdate((store, args) => optimisticDeleteFromWorkspace(store, "currently", args.id));
  const deleteDnfItem = useMutation(api.dnf.deleteDnfItem)
    .withOptimisticUpdate((store, args) => optimisticDeleteFromWorkspace(store, "dnf", args.id));
  const resumeDnf = useMutation(api.dnf.resumeDnf)
    .withOptimisticUpdate(optimisticResumeDnf);
  const moveDnfToWishlist = useMutation(api.dnf.moveDnfToWishlist)
    .withOptimisticUpdate(optimisticMoveDnfToWishlist);
  const promoteToCurrently = useMutation(api.currently.promoteToCurrently)
    .withOptimisticUpdate(optimisticPromoteToCurrently);
  const toggleFavorite = useMutation(api.mediaEntries.toggleFavorite)
    .withOptimisticUpdate(optimisticToggleFavorite);
  const deleteRelog = useMutation(api.mediaEntries.deleteRelog);
  const addItemToList = useMutation(api.lists.addItemToList);
  const removeItemFromList = useMutation(api.lists.removeItemFromList);
  const createList = useMutation(api.lists.createList);
  const getGlobalRating = useAction(api.lookup.getGlobalRating);

  const { data: listMembership, error: listError } = useOptionalQuery(
    api.lists.getListsForItem,
    !readOnly ? { itemId: item._id } : "skip"
  );

  const [showFriendRatings, setShowFriendRatings] = useState(false);
  const { data: friendsWhoRated, error: friendRatingsError } = useOptionalQuery(api.users.getFriendsWhoRated,
    !readOnly && showFriendRatings
      ? { title: item.title, type: item.type, catalogId: item.catalogId }
      : "skip");
  const friendRatingsBackRef = useRef<HTMLButtonElement>(null);
  const friendRatingsTriggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (showFriendRatings) friendRatingsBackRef.current?.focus();
  }, [showFriendRatings]);
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [listsExpanded, setListsExpanded] = useState(false);
  const [quickListName, setQuickListName] = useState("");
  const [legacyRating, setGlobalRating] = useState<{
    rating: number | null;
    votes: number | null;
    source: string;
  } | null>(null);
  const [loadingGlobal, setLoadingGlobal] = useState(
    () =>
      !item.catalogId &&
      Boolean(item.title) &&
      item.status === "library" &&
      getNormalizedScore(item) !== null &&
      ["movie", "tvshow", "book"].includes(item.type)
  );
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const requestClose = useCallback(() => {
    if (closing) return;
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) {
      onClose();
      return;
    }
    setClosing(true);
    closeTimerRef.current = setTimeout(() => {
      onClose();
    }, 110);
  }, [closing, onClose]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  const entry = item.status === "library" ? item : null;
  const wishlist = item.status === "wishlist" ? item : null;
  const currently = item.status === "currently" ? item : null;
  const dnf = item.status === "dnf" ? item : null;
  const ratingBaselineRef = useRef<RatingDraftState>(
    getInitialRatingDraft(entry, ratingSystem)
  );
  const [ratingEditorOpen, setRatingEditorOpen] = useState(false);
  const [ratingDraft, setRatingDraft] = useState<RatingDraftState>(() =>
    getInitialRatingDraft(entry, ratingSystem)
  );
  const [ratingCleared, setRatingCleared] = useState(false);
  const [ratingSaving, setRatingSaving] = useState(false);
  const [ratingError, setRatingError] = useState<string | null>(null);
  const openRatingEditor = () => {
    if (!entry) return;
    const baseline = getInitialRatingDraft(entry, ratingSystem);
    ratingBaselineRef.current = baseline;
    setRatingDraft(baseline);
    setRatingCleared(false);
    setRatingError(null);
    setRatingEditorOpen(true);
  };
  const closeRatingEditor = () => {
    setRatingEditorOpen(false);
    setRatingError(null);
    setRatingCleared(false);
    setRatingDraft(ratingBaselineRef.current);
  };
  const handleDraftSystemChange = (nextSystem: RatingSystem) => {
    setRatingError(null);
    setRatingCleared(nextSystem === "none");
    setRatingDraft((prev) => {
      if (nextSystem === prev.system) return prev;
      if (nextSystem === "none") {
        return { ...prev, system: "none", hasRating: false };
      }
      const baseline = ratingBaselineRef.current;
      if (nextSystem === baseline.system && baseline.hasRating) {
        return { ...baseline };
      }
      return {
        ...prev,
        system: nextSystem,
        hasRating: false,
        simpleRating: nextSystem === "thumbs" ? 1 : nextSystem === "stars_5" ? 4 : prev.simpleRating,
      };
    });
  };
  const canSaveRating = ratingDraft.hasRating || ratingCleared;
  const handleSaveRating = async () => {
    if (!entry || ratingSaving || !canSaveRating) return;
    setRatingSaving(true);
    setRatingError(null);
    const draft = ratingDraft;
    const payload = buildRatingPayload(draft);
    try {
      await updateEntry({ id: entry._id, ...payload });
      onRatingSaved?.({
        ratingSystem:
          draft.hasRating && draft.system !== "none" ? draft.system : "none",
        headRating: payload.headRating,
        heartRating: payload.heartRating,
        rating: payload.rating,
      });
      onToast?.(payload.clearRating ? "Rating cleared." : "Rating saved.");
      onClose();
    } catch (error) {
      console.error("Failed to save rating:", error);
      setRatingError("Couldn't save that rating. Your draft is still here — try again.");
      onToast?.("Could not save rating.");
    } finally {
      setRatingSaving(false);
    }
  };
  const typeInfo = MEDIA_TYPES.find((t) => t.value === item.type);
  const normalizedScore = entry ? getNormalizedScore(entry) : null;
  const viewerRef = entry
    ? {
        headRating: entry.headRating,
        heartRating: entry.heartRating,
        score: normalizedScore,
      }
    : null;
  const sortedFriendsWhoRated = friendsWhoRated
    ? sortFriendsByRatingDifference(friendsWhoRated, viewerRef)
    : [];
  const { hasProgress, isSeasonEpisodeTracked, progressPct, progressLabel } = getProgressDisplay(
    currently ?? dnf
  );

  const dialogRef = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const catalog = useCatalogPage(item.catalogId, true);
  const globalRating = item.catalogId ? (catalog ? {
    rating: catalog.globalRating, votes: catalog.globalVotes, source: providerName(catalog.type),
  } : null) : legacyRating;
  const expectsGlobalRating =
    normalizedScore !== null && ["movie", "tvshow", "book"].includes(item.type);
  const isLoadingGlobal =
    expectsGlobalRating &&
    (item.catalogId ? catalog === undefined : loadingGlobal);
  const lookupTitle = item.catalogId ? undefined : entry?.title;
  const lookupType = entry?.type;
  const canCompare = normalizedScore !== null;
  useEffect(() => {
    if (!lookupTitle || !lookupType || !canCompare || !["movie", "tvshow", "book"].includes(lookupType)) {
      return;
    }
    let cancelled = false;
    setGlobalRating(null);
    setLoadingGlobal(true);
    getGlobalRating({ title: lookupTitle, type: lookupType })
      .then((r) => {
        if (!cancelled) {
          setGlobalRating({ rating: r.globalRating, votes: r.globalVotes, source: r.source });
        }
      })
      .catch(() => {
        if (!cancelled) setGlobalRating(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingGlobal(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lookupTitle, lookupType, canCompare, getGlobalRating]);

  const handleStart = async () => {
    if (!wishlist || busy) return;
    setBusy(true);
    try {
      await promoteToCurrently({ wishlistItemId: wishlist._id });
      onToast?.("Moved to In Progress.");
      onClose();
    } catch (error) {
      console.error("Failed to start item:", error);
    } finally {
      setBusy(false);
    }
  };

  const handleResumeDnf = async () => {
    if (!dnf || busy) return;
    setBusy(true);
    try {
      await resumeDnf({ dnfItemId: dnf._id });
      onToast?.("Picked back up in In Progress.");
      onClose();
    } catch (error) {
      console.error("Failed to resume item:", error);
    } finally {
      setBusy(false);
    }
  };

  const handleDnfToWishlist = async () => {
    if (!dnf || busy) return;
    setBusy(true);
    try {
      await moveDnfToWishlist({ dnfItemId: dnf._id });
      onToast?.("Moved to Wishlist.");
      onClose();
    } catch (error) {
      console.error("Failed to move item to wishlist:", error);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (entry) await deleteEntry({ id: entry._id });
      else if (wishlist) await deleteWishlistItem({ id: wishlist._id });
      else if (currently) await deleteCurrentlyItem({ id: currently._id });
      else if (dnf) await deleteDnfItem({ id: dnf._id });
      onToast?.("Deleted.");
      onClose();
    } catch (error) {
      console.error("Failed to delete item:", error);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleList = async (listId: Id<"lists">, isMember: boolean) => {
    try {
      if (isMember) {
        await removeItemFromList({ listId, itemId: item._id });
      } else {
        await addItemToList({ listId, itemStatus: item.status, itemId: item._id });
      }
    } catch (error) {
      console.error("Failed to update list membership:", error);
      onToast?.("Could not update list.");
    }
  };

  const handleQuickCreateList = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickListName.trim();
    if (!trimmed) return;
    try {
      const newId = await createList({ name: trimmed, isRanked: false });
      await addItemToList({ listId: newId, itemStatus: item.status, itemId: item._id });
      setQuickListName("");
      onToast?.(`Added to "${trimmed}".`);
    } catch (error) {
      console.error("Failed to create list:", error);
      onToast?.("Could not create list.");
    }
  };

  const memberSet = new Set(listMembership?.memberListIds ?? []);
  const relogCount = entry?.relogs?.length ?? 0;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="media-detail-title"
      className={`modal-overlay ${closing ? "is-closing" : ""}`}
      onClick={requestClose}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
    >
      <div className="modal-content detail-modal-content" onClick={(e) => e.stopPropagation()}>
        {showFriendRatings ? (
          <section className="friend-ratings-view" aria-label={`Friends who rated ${item.title}`}>
            <div className="modal-header">
              <button ref={friendRatingsBackRef} type="button" className="btn btn-ghost btn-sm" onClick={() => {
                setShowFriendRatings(false);
                requestAnimationFrame(() => friendRatingsTriggerRef.current?.focus());
              }}>← Back to entry</button>
              <button type="button" className="icon-close-btn" aria-label="Close" onClick={requestClose}>{Icons.close}</button>
            </div>
            <h2 id="media-detail-title" className="detail-title">Friends who rated it</h2>
            <div className="friend-ratings-title">
              {item.posterUrl && <img src={item.posterUrl} alt="" className="detail-poster" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
              <div className="min-w-0 flex-1">
                <h3>{item.title}</h3>
                {item.creator && <p>{item.creator}</p>}
              </div>
              {entry && (normalizedScore !== null || isHeadHeartEntry(entry)) && (
                <div className="friend-ratings-self" title="Your rating" aria-label="Your rating">
                  <RatingBadge entry={entry} size={46} />
                </div>
              )}
            </div>
            {friendRatingsError ? (
              <p role="status" className="margin-note">Friend ratings are unavailable right now.</p>
            ) : friendsWhoRated === undefined ? (
              <p role="status" className="margin-note">Loading friend ratings…</p>
            ) : sortedFriendsWhoRated.length === 0 ? (
              <p className="margin-note">No friends have rated this.</p>
            ) : (
              <FriendRatingsList
                friends={sortedFriendsWhoRated}
                onOpenProfile={onOpenUsernameProfile ? (username) => {
                  onClose();
                  onOpenUsernameProfile(username);
                } : undefined}
              />
            )}
          </section>
        ) : (<>
        <div className="modal-header">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            {!entry && (
              <span className={`status-tag status-tag-${item.status}`}>
                {statusLabel(item.status)}
              </span>
            )}
            {entry && relogCount > 0 && (
              <span className="relog-pill">↻ {1 + relogCount}×</span>
            )}
            {entry && !readOnly && (
              <button
                type="button"
                className={`fav-btn ${entry.isFavorite ? "is-fav" : ""}`}
                disabled={busy}
                onClick={() => {
                  const next = !entry.isFavorite;
                  setBusy(true);
                  void toggleFavorite({ id: entry._id, isFavorite: next })
                    .then(() => {
                      onToast?.(next ? "Marked as favourite." : "Removed from favourites.");
                    })
                    .catch((err) => {
                      console.error("Failed to toggle favourite:", err);
                      onToast?.("Could not update favourite.");
                    })
                    .finally(() => setBusy(false));
                }}
              >
                <span>{entry.isFavorite ? "★" : "☆"}</span>
                <span>Favourite</span>
              </button>
            )}
            {item.catalogId && (
              <a className="header-utility-link" href={mediaPageUrl(item.catalogId)}>
                Title page →
              </a>
            )}
          </div>
          <button type="button" className="icon-close-btn shrink-0 self-start" onClick={requestClose} aria-label="Close">
            {Icons.close}
          </button>
        </div>

        <div className="detail-body">
          <div className="detail-head">
            {item.posterUrl && (
              <img
                src={item.posterUrl}
                alt=""
                className="detail-poster"
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
              />
            )}
            <div className="min-w-0 flex-1">
              <h2 id="media-detail-title" className="detail-title">{item.title}</h2>
              <div className={`entry-meta type-${item.type}`}>
                <span className="meta-type">
                  {typeInfo?.icon}
                  <span>{typeInfo?.label}</span>
                </span>
                {item.releaseYear && (
                  <>
                    <span className="meta-dot" aria-hidden="true">·</span>
                    <span className="meta-year" title="Release year">{item.releaseYear}</span>
                  </>
                )}
                {item.creator && (
                  <>
                    <span className="meta-dot" aria-hidden="true">·</span>
                    <span className="meta-creator">{item.creator}</span>
                  </>
                )}
              </div>
              <div className="detail-dates">
                <span>
                  {item.status === "library"
                    ? relogCount > 0
                      ? `Latest ${reexperienceVerb(item.type).toLowerCase()}`
                      : "Finished"
                    : item.status === "currently"
                    ? "Started"
                    : item.status === "dnf"
                    ? "Dropped"
                    : "Added"}{" "}
                  {formatShortDate(item.activityDate)} ({formatRelativeDate(item.activityDate)})
                </span>
              </div>
            </div>
          </div>

          {(entry
            ? !readOnly || normalizedScore !== null || isHeadHeartEntry(entry)
            : !readOnly) && (
            <div className={`detail-scorecard ${ratingEditorOpen ? "is-rating" : ""}`}>
              <div className="detail-scorecard-main">
                {entry && <RatingBadge entry={entry} size={44} />}
                <div className="detail-scorecard-actions">
                  {entry && !readOnly && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm detail-rate-toggle"
                      aria-expanded={ratingEditorOpen}
                      onClick={() =>
                        ratingEditorOpen ? closeRatingEditor() : openRatingEditor()
                      }
                    >
                      {ratingEditorOpen
                        ? "Close rating"
                        : normalizedScore !== null || isHeadHeartEntry(entry)
                        ? "Change rating"
                        : "Rate"}
                    </button>
                  )}
                  {!readOnly && (
                    <button
                      ref={friendRatingsTriggerRef}
                      type="button"
                      className="friend-ratings-link"
                      onClick={() => setShowFriendRatings(true)}
                    >
                      Friends who rated this →
                    </button>
                  )}
                </div>
              </div>
              {entry && !readOnly && ratingEditorOpen && (
                <div className="detail-rating-editor">
                  <FlexibleRatingPicker
                    system={ratingDraft.system}
                    hasRating={ratingDraft.hasRating}
                    headRating={ratingDraft.headRating}
                    heartRating={ratingDraft.heartRating}
                    simpleRating={ratingDraft.simpleRating}
                    onChangeSystem={handleDraftSystemChange}
                    onChangeHeadHeart={(head, heart) => {
                      setRatingError(null);
                      setRatingCleared(false);
                      setRatingDraft((prev) => ({
                        ...prev,
                        headRating: head,
                        heartRating: heart,
                        hasRating: true,
                      }));
                    }}
                    onChangeSimple={(value) => {
                      setRatingError(null);
                      setRatingCleared(false);
                      setRatingDraft((prev) => ({
                        ...prev,
                        simpleRating: value,
                        hasRating: true,
                      }));
                    }}
                    onClear={() => {
                      setRatingError(null);
                      setRatingCleared(true);
                      setRatingDraft((prev) => ({ ...prev, hasRating: false }));
                    }}
                  />
                  {ratingError && (
                    <p className="detail-rating-error" role="alert">
                      {ratingError}
                    </p>
                  )}
                  <div className="detail-rating-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={closeRatingEditor}
                      disabled={ratingSaving}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => void handleSaveRating()}
                      disabled={ratingSaving || !canSaveRating}
                    >
                      {ratingSaving ? "Saving…" : "Save rating"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {(currently || (dnf && hasProgress && (dnf.progress ?? 0) > 0)) && (
            <div className="entry-progress mt-3">
              {!isSeasonEpisodeTracked && (
                <div className="progress-bar">
                  <div className="progress-fill" style={{ width: `${progressPct}%` }} />
                </div>
              )}
              <span className="progress-text">
                {dnf ? `Stopped at ${progressLabel}` : progressLabel}
              </span>
            </div>
          )}

          {dnf?.reason && (
            <div className="dnf-reason-box mt-3">
              <span className="text-xs uppercase tracking-wide opacity-65 block mb-0.5">
                Why I dropped it
              </span>
              <p className="text-sm m-0">{dnf.reason}</p>
            </div>
          )}

          {item.notes ? (
            <SpoilerNote
              key={item._id}
              text={item.notes}
              spoiler={item.notesSpoiler}
              className={`detail-note type-${item.type}`}
            />
          ) : (
            !dnf?.reason && <p className="text-xs opacity-45 mt-3 mb-0">No notes yet.</p>
          )}

          {entry && !readOnly && <ReviewPublisher key={`publish-${entry._id}`} entry={entry} />}

          {item.tags && item.tags.length > 0 && (
            <div className="entry-tags mt-3">
              {item.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className="tag-chip"
                  onClick={() => onSelectTag?.(tag)}
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}

          {/* Rewatch / Reread / Replay History */}
          {entry && entry.relogs && entry.relogs.length > 0 && (
            <div className="relog-history mt-4">
              <div className="text-xs uppercase tracking-wide opacity-65 mb-2">
                Previous {reexperienceVerb(entry.type).toLowerCase()}s ({entry.relogs.length})
              </div>
              <div className="flex flex-col gap-2">
                {entry.relogs.map((r) => {
                  const prevEntry: MediaEntry = {
                    ...entry,
                    dateWatched: r.date,
                    headRating: r.headRating,
                    heartRating: r.heartRating,
                    rating: r.rating,
                    ratingSystem: r.ratingSystem,
                    notes: r.notes,
                  };
                  return (
                    <div key={r.id} className="relog-history-row">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <span className="text-xs opacity-75">{formatShortDate(r.date)}</span>
                          <RatingBadge entry={prevEntry} />
                        </div>
                        {!readOnly && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm !py-0.5 !px-1.5 text-xs opacity-60"
                            title="Delete this past log"
                            disabled={busy}
                            onClick={() => {
                              setBusy(true);
                              void deleteRelog({ id: entry._id, relogId: r.id })
                                .then(() => onToast?.("Removed past log."))
                                .catch((err) => {
                                  console.error("Failed to remove past log:", err);
                                  onToast?.("Could not remove past log.");
                                })
                                .finally(() => setBusy(false));
                            }}
                          >
                            ×
                          </button>
                        )}
                      </div>
                      {r.notes && (
                        <SpoilerNote
                          key={r.id}
                          text={r.notes}
                          spoiler={Boolean(r.notesSpoiler || item.notesSpoiler)}
                          className="text-xs opacity-80 mt-1 mb-0"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {normalizedScore !== null && (isLoadingGlobal || globalRating?.rating != null) && (
            <div className="detail-world-row">
              {globalRating?.rating != null ? (
                <>
                  <span className="opacity-65">{globalRating.source}:</span>
                  <strong>{globalRating.rating}/5</strong>
                  {globalRating.votes != null && (
                    <span className="opacity-60 text-xs">
                      ({globalRating.votes.toLocaleString()})
                    </span>
                  )}
                  <span className="ml-auto opacity-75">
                    {normalizedScore - globalRating.rating > 0 ? "+" : ""}
                    {(normalizedScore - globalRating.rating).toFixed(1)} vs world
                  </span>
                </>
              ) : (
                <span className="text-xs opacity-60">Checking global rating…</span>
              )}
            </div>
          )}

        </div>

        {!readOnly && (
          <div className="detail-footer">
            {listsExpanded && (
              <div className="list-picker-box w-full">
                {listMembership && listMembership.lists.length > 0 ? (
                  <div className="flex flex-col gap-1.5 mb-2">
                    {listMembership.lists.map((l) => {
                      const checked = memberSet.has(l._id);
                      return (
                        <label key={l._id} className="flex items-center justify-between gap-2 text-sm cursor-pointer">
                          <span className="truncate">
                            {l.name}
                            {l.isRanked && <span className="text-xs opacity-55 ml-1.5">Ranked</span>}
                          </span>
                          <span className="ml-auto text-xs capitalize">{l.visibility}</span>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => void handleToggleList(l._id, checked)}
                          />
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs opacity-65 mb-2">{listError ? "Lists are unavailable right now." : "No lists yet — create your first one below."}</p>
                )}

                <form onSubmit={(e) => void handleQuickCreateList(e)} className="flex gap-1.5">
                  <input
                    type="text"
                    className="input text-xs min-w-0 flex-1 !py-1.5"
                    placeholder="New private list…"
                    value={quickListName}
                    onChange={(e) => setQuickListName(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    disabled={!quickListName.trim()}
                  >
                    + Add
                  </button>
                </form>
              </div>
            )}

            <div className="detail-footer-row">
              <div className="detail-footer-left">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-expanded={listsExpanded}
                  onClick={() => setListsExpanded((o) => !o)}
                >
                  {Icons.list}
                  <span>
                    {memberSet.size > 0 ? `In ${memberSet.size} list${memberSet.size === 1 ? "" : "s"}` : "Add to list"}
                  </span>
                </button>
                {confirmDelete ? (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm opacity-75">Delete?</span>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => void handleDelete()}
                      disabled={busy}
                    >
                      {busy ? "…" : "Confirm"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setConfirmDelete(false)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm detail-delete"
                    onClick={() => setConfirmDelete(true)}
                    aria-label={`Delete ${item.title}`}
                  >
                    {Icons.trash}
                    <span>Delete</span>
                  </button>
                )}
              </div>

              <div className="detail-footer-right">
                {entry && (
                  <>
                    {onReexperience && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={onReexperience}>
                        {Icons.repeat}
                        <span>{reexperienceVerb(entry.type)}</span>
                      </button>
                    )}
                    <button type="button" className="btn btn-primary btn-sm" onClick={onEdit}>
                      {Icons.edit}
                      <span>Edit</span>
                    </button>
                  </>
                )}
                {currently && (
                  <>
                    {onDrop && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={onDrop}>
                        Drop
                      </button>
                    )}
                    <button type="button" className="btn btn-ghost btn-sm" onClick={onEdit}>
                      {Icons.edit}
                      <span>Edit</span>
                    </button>
                    {onComplete && (
                      <button type="button" className="btn btn-accent btn-sm" onClick={onComplete}>
                        {Icons.check}
                        <span>Finish</span>
                      </button>
                    )}
                  </>
                )}
                {wishlist && (
                  <>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={onEdit}>
                      {Icons.edit}
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-accent btn-sm"
                      onClick={() => void handleStart()}
                      disabled={busy}
                    >
                      {Icons.play}
                      <span>Start</span>
                    </button>
                  </>
                )}
                {dnf && (
                  <>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void handleDnfToWishlist()}
                      disabled={busy}
                    >
                      Wishlist
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={onEdit}>
                      {Icons.edit}
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-accent btn-sm"
                      onClick={() => void handleResumeDnf()}
                      disabled={busy}
                    >
                      {Icons.play}
                      <span>Pick back up</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
        </>)}
      </div>
    </dialog>
  );
}

/** Modal for dropping an In Progress item to DNF with an optional reason. */
function DropModal({
  item,
  onClose,
  onSuccess,
}: {
  item: CurrentlyItem;
  onClose: () => void;
  onSuccess?: (msg: string) => void;
}) {
  const dropCurrently = useMutation(api.dnf.dropCurrently)
    .withOptimisticUpdate(optimisticDropCurrently);
  const [reason, setReason] = useState("");
  const [dateStr, setDateStr] = useState(() => toLocalDateInput());
  const [saving, setSaving] = useState(false);

  const dialogRef = useModalDialog(onClose);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await dropCurrently({
        currentlyItemId: item._id,
        reason: reason.trim() || undefined,
        dateDropped: parseLocalDateInput(dateStr),
      });
      onSuccess?.(`Moved "${item.title}" to DNF.`);
      onClose();
    } catch (err) {
      console.error("Failed to drop item:", err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" ref={dialogRef} role="dialog" aria-modal="true" aria-label="Mark as Did Not Finish" tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Mark as Did Not Finish</h2>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="Close">
            {Icons.close}
          </button>
        </div>

        <p className="text-sm opacity-75 mb-3">
          <strong>{item.title}</strong> — your progress and notes will be preserved quietly in DNF (excluded from Finished stats).
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3">
          <input
            type="date"
            className="input w-full"
            aria-label="Date dropped"
            value={dateStr}
            onChange={(e) => setDateStr(e.target.value)}
          />
          <textarea
            className="input w-full resize-none"
            rows={3}
            aria-label="Reason for dropping"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why did you stop? (optional — e.g. pacing dragged, not in the mood right now)"
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? "Saving…" : "Move to DNF"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Modal for logging a rewatch / reread / replay on a finished entry. */
function ReexperienceModal({
  entry,
  ratingSystem,
  onClose,
  onSuccess,
}: {
  entry: MediaEntry;
  ratingSystem: RatingSystem;
  onClose: () => void;
  onSuccess?: (msg: string) => void;
}) {
  const logReexperience = useMutation(api.mediaEntries.logReexperience);
  const verb = reexperienceVerb(entry.type);

  const initialSystem: RatingSystem = (() => {
    const raw =
      entry.ratingSystem ??
      (entry.headRating != null && entry.heartRating != null ? "head_heart" : ratingSystem);
    return (raw as string) === "score_10" ? "stars_5" : raw;
  })();
  const initialHasRating =
    (entry.headRating != null && entry.heartRating != null) || entry.rating != null;
  const initialSimpleRating =
    entry.rating != null
      ? (entry.ratingSystem as string) === "score_10"
        ? Math.max(0.5, Math.min(5, Math.round(entry.rating) / 2))
        : entry.rating
      : initialSystem === "thumbs"
        ? 1
        : 4;

  const [activeSystem, setActiveSystem] = useState<RatingSystem>(initialSystem);
  const [dateStr, setDateStr] = useState(() => toLocalDateInput());
  const [hasRating, setHasRating] = useState(initialHasRating);
  const [headRating, setHeadRating] = useState(entry.headRating ?? 3);
  const [heartRating, setHeartRating] = useState(entry.heartRating ?? 3);
  const [simpleRating, setSimpleRating] = useState(initialSimpleRating);

  const handleChangeSystem = (next: RatingSystem) => {
    if (next === activeSystem) return;
    setActiveSystem(next);
    if (next === "none") {
      setHasRating(false);
    } else if (next === initialSystem && initialHasRating) {
      setHasRating(true);
      if (next === "head_heart") {
        setHeadRating(entry.headRating ?? 3);
        setHeartRating(entry.heartRating ?? 3);
      } else {
        setSimpleRating(initialSimpleRating);
      }
    } else {
      setHasRating(false);
      if (next === "thumbs") setSimpleRating(1);
      else if (next === "stars_5") setSimpleRating(4);
    }
  };
  const [notes, setNotes] = useState("");
  const [notesSpoiler, setNotesSpoiler] = useState(false);
  const [saving, setSaving] = useState(false);

  const dialogRef = useModalDialog(onClose);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const payload =
        !hasRating || activeSystem === "none"
          ? { clearRating: true }
          : activeSystem === "head_heart"
          ? { ratingSystem: "head_heart" as const, headRating, heartRating }
          : { ratingSystem: activeSystem, rating: simpleRating };

      await logReexperience({
        id: entry._id,
        dateWatched: parseLocalDateInput(dateStr),
        ...payload,
        notes: notes.trim() || undefined,
        notesSpoiler: notes.trim() ? notesSpoiler : false,
      });
      onSuccess?.(`${verb} logged for "${entry.title}".`);
      onClose();
    } catch (err) {
      console.error("Failed to log re-experience:", err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" ref={dialogRef} role="dialog" aria-modal="true" aria-label={`Log ${verb}`} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Log {verb}</h2>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="Close">
            {Icons.close}
          </button>
        </div>

        <p className="text-sm opacity-75 mb-3">
          <strong>{entry.title}</strong> — your previous log ({formatShortDate(entry.dateWatched)}) will be saved in History so you can compare how your thoughts evolved.
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="date"
              className="input flex-1 min-w-[140px]"
              value={dateStr}
              onChange={(e) => setDateStr(e.target.value)}
            />
            <div className="quick-picks">
              <button type="button" onClick={() => setDateStr(toLocalDateInput())}>
                Today
              </button>
              <button
                type="button"
                onClick={() => setDateStr(toLocalDateInput(Date.now() - 86_400_000))}
              >
                Yesterday
              </button>
            </div>
          </div>

          <FlexibleRatingPicker
            system={activeSystem}
            hasRating={hasRating}
            headRating={headRating}
            heartRating={heartRating}
            simpleRating={simpleRating}
            onChangeSystem={handleChangeSystem}
            onChangeHeadHeart={(h, hr) => {
              setHeadRating(h);
              setHeartRating(hr);
              setHasRating(true);
            }}
            onChangeSimple={(val) => {
              setSimpleRating(val);
              setHasRating(true);
            }}
            onClear={() => setHasRating(false)}
          />

          <textarea
            className="input input-note w-full resize-none"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={`Fresh thoughts on this ${verb.toLowerCase()} (optional)…`}
          />
          <label className="spoiler-control">
            <input
              type="checkbox"
              checked={notesSpoiler}
              onChange={(e) => setNotesSpoiler(e.target.checked)}
            />
            <span>Hide these notes behind a spoiler reveal</span>
          </label>

          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? "Saving…" : `Save ${verb}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

type SearchPickResult = {
  catalogId?: Id<"catalog">;
  providerId?: string;
  title: string;
  year?: string;
  poster?: string;
  creator?: string;
  tmdbId?: number;
  type: MediaType;
};

type CatalogResolution = { id: Id<"catalog">; creator?: string; year?: string };
type PendingCatalog = { version: number; promise: Promise<CatalogResolution | null> };

function escapeSearchRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function HighlightedSearchText({ text, query }: { text: string; query: string }) {
  const rawTokens = query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  if (rawTokens.length === 0) return <>{text}</>;
  const pattern = new RegExp(
    `(${rawTokens.map(escapeSearchRegExp).join("|")})`,
    "gi"
  );
  const tokenSet = new Set(rawTokens.map((token) => token.toLowerCase()));
  const parts = text.split(pattern);
  return (
    <>
      {parts.map((part, index) =>
        tokenSet.has(part.toLowerCase()) ? (
          <mark key={index} className="autocomplete-match">{part}</mark>
        ) : (
          <span key={index}>{part}</span>
        )
      )}
    </>
  );
}

function MediaSearchAutocomplete({
  value,
  type,
  onChange,
  onPick,
  autoFocus = true,
}: {
  value: string;
  type: MediaType;
  onChange: (title: string) => void;
  onPick?: (result: SearchPickResult) => void;
  autoFocus?: boolean;
}) {
  const searchMedia = useAction(api.lookup.searchMedia);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [external, setExternal] = useState<{ key: string; results: SearchPickResult[] } | null>(null);
  const [more, setMore] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const text = value.trim();
  const debouncedText = useDebouncedValue(text, 160);
  const key = `${type}:${debouncedText}`;
  const active = open && text.length >= 2 && text.length <= 80 && debouncedText.length >= 2 && debouncedText.length <= 80;
  const local = useQuery(api.catalog.search, active ? { type, text: debouncedText } : "skip");
  const needProvider = active && (more || debouncedText.length >= 3);
  const remote = external?.key === key ? external.results : null;
  const seen = new Set(local?.map(result => result.providerId));
  const results: SearchPickResult[] = [
    ...(local ?? []),
    ...(remote ?? []).filter(result => !result.providerId || !seen.has(result.providerId)),
  ];

  const safeActiveIndex = results.length > 0 ? Math.min(activeIndex, results.length - 1) : 0;

  useEffect(() => {
    if (!active) return;
    const activeOption = dropdownRef.current?.querySelector<HTMLElement>(
      `[data-autocomplete-index="${safeActiveIndex}"]`
    );
    activeOption?.scrollIntoView({ block: "nearest" });
  }, [active, safeActiveIndex]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (!needProvider || remote) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchMedia({ query: debouncedText, type })
        .then(results => { if (!cancelled) setExternal({ key, results }); })
        .catch(() => { if (!cancelled) setExternal({ key, results: [] }); });
    }, more ? 0 : 200);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [needProvider, key, remote, more, searchMedia, type, debouncedText]);

  const pickResult = (result: SearchPickResult) => {
    onChange(result.title);
    onPick?.(result);
    setOpen(false);
    setMore(false);
  };

  return (
    <div
      className="autocomplete-wrapper"
      ref={wrapperRef}
      onBlur={e => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <input
        className="input w-full"
        type="text"
        role="combobox"
        aria-label="Title"
        aria-autocomplete="list"
        aria-expanded={active}
        aria-controls={listId}
        aria-activedescendant={active && results.length > 0 ? `${listId}-option-${safeActiveIndex}` : undefined}
        value={value}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onKeyDown={e => {
          if (e.key === "Escape") {
            if (active) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
            return;
          }
          if (!active || results.length === 0) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIndex(index => (index + 1) % results.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIndex(index => (index - 1 + results.length) % results.length);
          } else if (e.key === "Enter") {
            const result = results[safeActiveIndex] ?? results[0];
            if (result) {
              e.preventDefault();
              pickResult(result);
            }
          }
        }}
        onChange={e => {
          onChange(e.target.value);
          setActiveIndex(0);
          setOpen(true);
          setMore(false);
        }}
        placeholder={`Title of ${MEDIA_TYPE_MAP.get(type)?.label.toLowerCase() ?? "title"}…`}
        autoFocus={autoFocus}
      />
      {active && (
        <div className="autocomplete-dropdown" ref={dropdownRef}>
          <div id={listId} role="listbox">
          {results.map((result, index) => {
            return (
              <div
                className={`autocomplete-row flex items-center ${index === safeActiveIndex ? "is-active" : ""}`}
                key={result.providerId ?? index}
                onMouseEnter={() => setActiveIndex(index)}
              >
                <button
                  type="button"
                  role="option"
                  id={`${listId}-option-${index}`}
                  aria-selected={index === safeActiveIndex}
                  tabIndex={-1}
                  data-autocomplete-index={index}
                  className="autocomplete-item text-left flex items-center gap-2 flex-1 min-w-0"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => pickResult(result)}
                >
                  {result.poster && <img src={result.poster} alt="" className="w-7 h-10 rounded object-cover shrink-0" loading="lazy" decoding="async" />}
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">
                      <HighlightedSearchText text={result.title} query={debouncedText} />
                    </span>
                    <span className="autocomplete-meta block text-xs opacity-75">
                      {[result.creator, result.year, MEDIA_TYPE_MAP.get(result.type)?.label].filter(Boolean).join(" · ")}
                      <span aria-hidden="true">·</span>
                      <span className="autocomplete-source">
                        {providerName(result.type)}
                      </span>
                    </span>
                  </span>
                </button>
                {result.catalogId && (
                  <a
                    className="catalog-link p-2"
                    aria-label={`Open ${result.title} title page`}
                    href={mediaPageUrl(result.catalogId)}
                    onClick={() => setOpen(false)}
                  >
                    View ↗
                  </a>
                )}
              </div>
            );
          })}
          </div>
          {!local || (needProvider && !remote) ? <p className="p-2 text-sm" role="status">Searching…</p>
            : !remote ? <button type="button" className="autocomplete-item w-full text-left"
              onMouseDown={e => e.preventDefault()}
              onClick={() => { setActiveIndex(0); setMore(true); }}>
              Search more on {providerName(type)} →
            </button>
            : !results.length && <p className="p-2 text-sm">No matches. You can still save this title manually.</p>}
        </div>
      )}
    </div>
  );
}

/** Unified Add / Edit modal supporting all statuses and any rating system (optional). */
function MediaModal({
  initialPick,
  existing,
  initialStatus = "library",
  initialType,
  preferInitialStatus = false,
  preferInitialType = false,
  ratingSystem,
  existingTags = [],
  workspace,
  onLogReexperience,
  onEditExisting,
  onClose,
  onSuccess,
}: {
  initialPick?: Recommendation;
  existing?: UnifiedMedia;
  initialStatus?: AppMode;
  initialType?: MediaType;
  preferInitialStatus?: boolean;
  preferInitialType?: boolean;
  ratingSystem: RatingSystem;
  existingTags?: string[];
  workspace?: WorkspaceData | null;
  onLogReexperience?: (entry: MediaEntry) => void;
  onEditExisting?: (item: UnifiedMedia) => void;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}) {
  const addEntry = useMutation(api.mediaEntries.addMediaEntry)
    .withOptimisticUpdate(optimisticAddMediaEntry);
  const updateEntry = useMutation(api.mediaEntries.updateMediaEntry)
    .withOptimisticUpdate(optimisticUpdateMediaEntry);
  const addCurrently = useMutation(api.currently.addCurrentlyItem)
    .withOptimisticUpdate(optimisticAddCurrentlyItem);
  const updateCurrently = useMutation(api.currently.updateCurrentlyItem)
    .withOptimisticUpdate(optimisticUpdateCurrentlyItem);
  const bulkAddCurrently = useMutation(api.currently.bulkAddCurrentlyItems);
  const addWishlist = useMutation(api.wishlist.addWishlistItem)
    .withOptimisticUpdate(optimisticAddWishlistItem);
  const updateWishlist = useMutation(api.wishlist.updateWishlistItem)
    .withOptimisticUpdate(optimisticUpdateWishlistItem);
  const bulkAddWishlist = useMutation(api.wishlist.bulkAddWishlistItems);
  const addDnf = useMutation(api.dnf.addDnfItem)
    .withOptimisticUpdate(optimisticAddDnfItem);
  const updateDnf = useMutation(api.dnf.updateDnfItem)
    .withOptimisticUpdate(optimisticUpdateDnfItem);
  const moveItemStatus = useMutation(api.mediaEntries.moveItemStatus);
  const resolveCatalog = useAction(api.lookup.resolveCatalogDetails);
  const [catalogId, setCatalogId] = useState(existing?.catalogId ?? initialPick?.catalogId);
  const [matchFailed, setMatchFailed] = useState(false);
  const selectionVersion = useRef(0);
  const pendingCatalogRef = useRef<PendingCatalog | null>(null);
  const clearPick = () => {
    selectionVersion.current++;
    pendingCatalogRef.current = null;
    setCatalogId(undefined);
    setLoadingCreator(false);
    setMatchFailed(false);
  };

  const isEditing = Boolean(existing);
  const existingEntry = existing?.status === "library" ? existing : undefined;
  const existingCurrently = existing?.status === "currently" ? existing : undefined;
  const existingDnf = existing?.status === "dnf" ? existing : undefined;

  const [status, setStatus] = useState<AppMode>(() => {
    if (existing) return existing.status;
    if (initialPick) return initialStatus;
    if (preferInitialStatus) return initialStatus;
    try {
      const remembered = localStorage.getItem("headandheart_last_status") as AppMode | null;
      if (remembered && ["library", "currently", "wishlist", "dnf"].includes(remembered)) return remembered;
    } catch {
      /* ignore */
    }
    return initialStatus;
  });
  const [title, setTitle] = useState(initialPick?.title ?? existing?.title ?? "");
  const [creator, setCreator] = useState(initialPick?.creator ?? existing?.creator ?? "");
  const [loadingCreator, setLoadingCreator] = useState(false);
  const [type, setType] = useState<MediaType>(() => {
    if (existing) return existing.type;
    if (initialPick) return initialPick.type;
    if (preferInitialType && initialType) return initialType;
    try {
      const remembered = localStorage.getItem("headandheart_last_media_type") as MediaType | null;
      if (remembered && MEDIA_TYPES.some((m) => m.value === remembered)) return remembered;
    } catch {
      /* ignore */
    }
    return initialType ?? "movie";
  });
  const [dateStr, setDateStr] = useState(() => toLocalDateInput(existing?.activityDate ?? Date.now()));
  const [releaseYearInput, setReleaseYearInput] = useState(() => {
    const initialYear = existing?.releaseYear ?? parseReleaseYearField(initialPick?.year);
    return initialYear !== undefined ? String(initialYear) : "";
  });
  const [releaseYearError, setReleaseYearError] = useState<string | null>(null);
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [notesSpoiler, setNotesSpoiler] = useState(existing?.notesSpoiler ?? false);
  const [reason, setReason] = useState(existingDnf?.reason ?? "");
  const [posterUrl, setPosterUrl] = useState(initialPick?.posterUrl ?? existing?.posterUrl);
  const [isFavorite, setIsFavorite] = useState<boolean>(existingEntry?.isFavorite ?? false);
  const [tags, setTags] = useState<string[]>(existing?.tags ?? []);
  const [tagInput, setTagInput] = useState("");

  // Rating state — optional on every entry; defaults to Settings when creating, entry's scale when editing
  const initialRatingSystem: RatingSystem = (() => {
    const raw =
      existingEntry?.ratingSystem ??
      (existingEntry && existingEntry.headRating != null && existingEntry.heartRating != null
        ? "head_heart"
        : ratingSystem);
    return (raw as string) === "score_10" ? "stars_5" : raw;
  })();
  const initialHasRating = Boolean(
    existingEntry &&
      ((existingEntry.headRating != null && existingEntry.heartRating != null) ||
        existingEntry.rating != null)
  );
  const initialSimpleRating =
    existingEntry?.rating != null
      ? (existingEntry.ratingSystem as string) === "score_10"
        ? Math.max(0.5, Math.min(5, Math.round(existingEntry.rating) / 2))
        : existingEntry.rating
      : initialRatingSystem === "thumbs"
        ? 1
        : 4;

  const [activeRatingSystem, setActiveRatingSystem] = useState<RatingSystem>(initialRatingSystem);
  const [hasRating, setHasRating] = useState<boolean>(initialHasRating);
  const [headRating, setHeadRating] = useState<number>(existingEntry?.headRating ?? 3);
  const [heartRating, setHeartRating] = useState<number>(existingEntry?.heartRating ?? 3);
  const [simpleRating, setSimpleRating] = useState<number>(initialSimpleRating);

  const handleChangeRatingSystem = (next: RatingSystem) => {
    if (next === activeRatingSystem) return;
    setActiveRatingSystem(next);
    if (next === "none") {
      setHasRating(false);
    } else if (next === initialRatingSystem && initialHasRating) {
      setHasRating(true);
      if (next === "head_heart") {
        setHeadRating(existingEntry?.headRating ?? 3);
        setHeartRating(existingEntry?.heartRating ?? 3);
      } else {
        setSimpleRating(initialSimpleRating);
      }
    } else {
      setHasRating(false);
      if (next === "thumbs") setSimpleRating(1);
      else if (next === "stars_5") setSimpleRating(4);
    }
  };

  // Progress state for In Progress / DNF
  const [progress, setProgress] = useState(existingCurrently?.progress ?? existingDnf?.progress ?? 0);
  const [totalPages, setTotalPages] = useState(existingCurrently?.totalPages ?? existingDnf?.totalPages ?? 0);
  const [totalEpisodes, setTotalEpisodes] = useState(existingCurrently?.totalEpisodes ?? existingDnf?.totalEpisodes ?? 0);
  const [currentSeason, setCurrentSeason] = useState(existingCurrently?.currentSeason ?? existingDnf?.currentSeason ?? 0);
  const [currentEpisode, setCurrentEpisode] = useState(existingCurrently?.currentEpisode ?? existingDnf?.currentEpisode ?? 0);
  const [useSeasonEpisode, setUseSeasonEpisode] = useState(() => {
    const src = existingCurrently ?? existingDnf;
    if (src) {
      return src.currentSeason != null || src.currentEpisode != null;
    }
    try {
      return localStorage.getItem("headandheart_last_tv_season_ep") === "1";
    } catch {
      return false;
    }
  });

  const commitTag = (raw: string) => {
    const cleaned = normalizeTag(raw);
    if (!cleaned) return;
    setTags((prev) => (prev.includes(cleaned) || prev.length >= 10 ? prev : [...prev, cleaned]));
    setTagInput("");
  };

  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [loading, setLoading] = useState(false);
  const [linkingExisting, setLinkingExisting] = useState(false);
  const [moveChoice, setMoveChoice] = useState<{ key: string; move: boolean } | null>(null);

  const existingMatch = useMemo(
    () => (isEditing ? null : findExistingMediaMatch(workspace, title, type, status, catalogId)),
    [isEditing, workspace, title, type, status, catalogId]
  );

  const canLinkExistingMatch = Boolean(
    existingMatch && catalogId && existingMatch.catalogId !== catalogId
  );
  const linkExistingMatch = async () => {
    if (!existingMatch || !catalogId || linkingExisting) return;
    setLinkingExisting(true);
    try {
      if (existingMatch.status === "library") await updateEntry({ id: existingMatch._id, catalogId });
      else if (existingMatch.status === "currently") await updateCurrently({ id: existingMatch._id, catalogId });
      else if (existingMatch.status === "wishlist") await updateWishlist({ id: existingMatch._id, catalogId });
      else await updateDnf({ id: existingMatch._id, catalogId });
      onSuccess?.("Linked existing entry to this title page.");
      onClose();
    } catch (error) {
      console.error("Failed to link existing entry:", error);
    } finally {
      setLinkingExisting(false);
    }
  };

  const canMoveExistingMatch = Boolean(
    existingMatch && existingMatch.status !== "library" && existingMatch.status !== status
  );
  const matchKey = existingMatch ? `${existingMatch.status}:${existingMatch._id}:${catalogId ?? ""}` : null;
  const shouldMoveExisting =
    canMoveExistingMatch && matchKey !== null &&
    (moveChoice?.key === matchKey ? moveChoice.move : Boolean(catalogId && catalogId === existingMatch?.catalogId));

  const dialogRef = useModalDialog(onClose);

  const ratingPayload = () =>
    buildRatingPayload({
      system: activeRatingSystem,
      hasRating,
      headRating,
      heartRating,
      simpleRating,
    });

  type SavedTarget = { status: AppMode; id: string };

  const attachCatalogInBackground = (
    target: SavedTarget,
    pending: PendingCatalog | null,
    fillCreator: boolean,
    fillReleaseYear: boolean
  ) => {
    if (!pending) return;
    void pending.promise
      .then(async (resolved) => {
        if (!resolved) return;
        const resolvedYear = parseReleaseYearField(resolved.year);
        const extra = {
          ...(fillCreator && resolved.creator ? { creator: resolved.creator } : {}),
          ...(fillReleaseYear && resolvedYear !== undefined ? { releaseYear: resolvedYear } : {}),
        };
        try {
          if (target.status === "library") {
            await updateEntry({
              id: target.id as Id<"mediaEntries">,
              catalogId: resolved.id,
              ...extra,
            });
          } else if (target.status === "currently") {
            await updateCurrently({
              id: target.id as Id<"currentlyItems">,
              catalogId: resolved.id,
              ...extra,
            });
          } else if (target.status === "wishlist") {
            await updateWishlist({
              id: target.id as Id<"wishlistItems">,
              catalogId: resolved.id,
              ...extra,
            });
          } else {
            await updateDnf({
              id: target.id as Id<"dnfItems">,
              catalogId: resolved.id,
              ...extra,
            });
          }
        } catch {
          // The entry is already saved; it can still be linked manually from its edit modal.
        }
      })
      .catch(() => {
        // Resolution failures leave the entry unlinked rather than blocking the save.
      });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle || loading) return;
    setLoading(true);
    const timestamp = parseLocalDateInput(dateStr);
    const trimmedCreator = creator.trim() || undefined;
    const trimmedNotes = notes.trim() || undefined;
    const parsedReleaseYear = releaseYearInput.trim()
      ? parseReleaseYearField(releaseYearInput)
      : undefined;
    if (releaseYearInput.trim() && parsedReleaseYear === undefined) {
      setReleaseYearError("Enter a 4-digit release year between 1000 and 2100.");
      setLoading(false);
      return;
    }
    setReleaseYearError(null);
    const trimmedReason = reason.trim() || undefined;
    const pendingTag = normalizeTag(tagInput);
    const finalTags =
      pendingTag && !tags.includes(pendingTag) && tags.length < 10
        ? [...tags, pendingTag]
        : tags;
    const backgroundCatalog = !catalogId && pendingCatalogRef.current ? pendingCatalogRef.current : null;
    const fillCreatorFromCatalog = !trimmedCreator;
    const fillReleaseYearFromCatalog = !releaseYearInput.trim();

    try {
      if (isEditing && existing) {
        if (existing.status !== status) {
          const r = ratingPayload();
          const movedId = await moveItemStatus({
            fromStatus: existing.status,
            toStatus: status,
            libraryId: existing.status === "library" ? existing._id : undefined,
            currentlyId: existing.status === "currently" ? existing._id : undefined,
            wishlistId: existing.status === "wishlist" ? existing._id : undefined,
            dnfId: existing.status === "dnf" ? existing._id : undefined,
            catalogId: catalogId ?? null,
            title: trimmedTitle,
            type,
            date: timestamp,
            creator: trimmedCreator,
            notes: trimmedNotes,
            notesSpoiler,
            releaseYear: parsedReleaseYear ?? null,
            reason: status === "dnf" ? trimmedReason : undefined,
            posterUrl,
            headRating: r.headRating,
            heartRating: r.heartRating,
            rating: r.rating,
            ratingSystem: r.ratingSystem,
            isFavorite: status === "library" ? isFavorite : undefined,
            progress,
            totalPages: type === "book" && totalPages > 0 ? totalPages : undefined,
            totalEpisodes: type === "tvshow" && totalEpisodes > 0 ? totalEpisodes : undefined,
            currentSeason: type === "tvshow" && useSeasonEpisode && currentSeason > 0 ? currentSeason : undefined,
            currentEpisode: type === "tvshow" && useSeasonEpisode && currentEpisode > 0 ? currentEpisode : undefined,
            tags: finalTags,
          });
          attachCatalogInBackground({ status, id: movedId }, backgroundCatalog, fillCreatorFromCatalog, fillReleaseYearFromCatalog);
          onSuccess?.(`Moved to ${statusLabel(status)}.`);
        } else if (existing.status === "library") {
          const r = ratingPayload();
          await updateEntry({
            id: existing._id,
            catalogId: catalogId ?? null,
            title: trimmedTitle,
            type,
            dateWatched: timestamp,
            creator: trimmedCreator ?? "",
            notes: trimmedNotes ?? "",
            notesSpoiler,
            releaseYear: parsedReleaseYear ?? null,
            posterUrl,
            headRating: r.headRating,
            heartRating: r.heartRating,
            rating: r.rating,
            ratingSystem: r.ratingSystem,
            clearRating: r.clearRating,
            isFavorite,
            tags: finalTags,
          });
          attachCatalogInBackground({ status: existing.status, id: existing._id }, backgroundCatalog, fillCreatorFromCatalog, fillReleaseYearFromCatalog);
          onSuccess?.("Saved.");
        } else if (existing.status === "currently") {
          await updateCurrently({
            id: existing._id,
            catalogId: catalogId ?? null,
            title: trimmedTitle,
            type,
            dateStarted: timestamp,
            progress,
            creator: trimmedCreator ?? "",
            notes: trimmedNotes ?? "",
            notesSpoiler,
            releaseYear: parsedReleaseYear ?? null,
            posterUrl,
            totalPages: type === "book" && totalPages > 0 ? totalPages : undefined,
            totalEpisodes: type === "tvshow" && totalEpisodes > 0 ? totalEpisodes : undefined,
            currentSeason: type === "tvshow" && useSeasonEpisode && currentSeason > 0 ? currentSeason : undefined,
            currentEpisode: type === "tvshow" && useSeasonEpisode && currentEpisode > 0 ? currentEpisode : undefined,
            tags: finalTags,
          });
          attachCatalogInBackground({ status: existing.status, id: existing._id }, backgroundCatalog, fillCreatorFromCatalog, fillReleaseYearFromCatalog);
          onSuccess?.("Saved.");
        } else if (existing.status === "dnf") {
          await updateDnf({
            id: existing._id,
            catalogId: catalogId ?? null,
            title: trimmedTitle,
            type,
            dateDropped: timestamp,
            progress,
            creator: trimmedCreator ?? "",
            notes: trimmedNotes ?? "",
            notesSpoiler,
            releaseYear: parsedReleaseYear ?? null,
            reason: trimmedReason ?? "",
            posterUrl,
            totalPages: type === "book" && totalPages > 0 ? totalPages : undefined,
            totalEpisodes: type === "tvshow" && totalEpisodes > 0 ? totalEpisodes : undefined,
            currentSeason: type === "tvshow" && useSeasonEpisode && currentSeason > 0 ? currentSeason : undefined,
            currentEpisode: type === "tvshow" && useSeasonEpisode && currentEpisode > 0 ? currentEpisode : undefined,
            tags: finalTags,
          });
          attachCatalogInBackground({ status: existing.status, id: existing._id }, backgroundCatalog, fillCreatorFromCatalog, fillReleaseYearFromCatalog);
          onSuccess?.("Saved.");
        } else {
          await updateWishlist({
            id: existing._id,
            catalogId: catalogId ?? null,
            title: trimmedTitle,
            type,
            dateAdded: timestamp,
            creator: trimmedCreator ?? "",
            notes: trimmedNotes ?? "",
            notesSpoiler,
            releaseYear: parsedReleaseYear ?? null,
            posterUrl,
            tags: finalTags,
          });
          attachCatalogInBackground({ status: existing.status, id: existing._id }, backgroundCatalog, fillCreatorFromCatalog, fillReleaseYearFromCatalog);
          onSuccess?.("Saved.");
        }
      } else if (
        shouldMoveExisting &&
        existingMatch &&
        existingMatch.status !== "library" &&
        existingMatch.status !== status
      ) {
        const r = status === "library" ? ratingPayload() : null;
        const mergedTags = mergeTags(existingMatch.tags, finalTags);
        const mergedNotes = resolveMovedNotes(existingMatch.notes, trimmedNotes);
        const mergedReleaseYear = parsedReleaseYear ?? existingMatch.releaseYear;
        const mergedNotesSpoiler = trimmedNotes
          ? notesSpoiler
          : notesSpoiler || Boolean(existingMatch.notesSpoiler);
        const mergedCreator = trimmedCreator ?? existingMatch.creator;
        const mergedPosterUrl = posterUrl ?? existingMatch.posterUrl;
        const matchProgressSource =
          existingMatch.status === "currently" || existingMatch.status === "dnf"
            ? existingMatch
            : undefined;
        const userEnteredProgress =
          progress > 0 || (useSeasonEpisode && (currentSeason > 0 || currentEpisode > 0));
        const resolvedProgress =
          status === "currently"
            ? userEnteredProgress
              ? progress
              : matchProgressSource?.progress ?? 0
            : status === "dnf"
              ? userEnteredProgress
                ? progress > 0
                  ? progress
                  : undefined
                : matchProgressSource?.progress
              : undefined;
        const resolvedTotalPages =
          type === "book"
            ? totalPages > 0
              ? totalPages
              : matchProgressSource?.totalPages
            : undefined;
        const resolvedTotalEpisodes =
          type === "tvshow"
            ? totalEpisodes > 0
              ? totalEpisodes
              : matchProgressSource?.totalEpisodes
            : undefined;
        const resolvedSeason =
          type === "tvshow"
            ? userEnteredProgress
              ? useSeasonEpisode && currentSeason > 0
                ? currentSeason
                : undefined
              : matchProgressSource?.currentSeason
            : undefined;
        const resolvedEpisode =
          type === "tvshow"
            ? userEnteredProgress
              ? useSeasonEpisode && currentEpisode > 0
                ? currentEpisode
                : undefined
              : matchProgressSource?.currentEpisode
            : undefined;

        const movedId = await moveItemStatus({
          fromStatus: existingMatch.status,
          toStatus: status,
          libraryId: undefined,
          currentlyId: existingMatch.status === "currently" ? existingMatch._id : undefined,
          wishlistId: existingMatch.status === "wishlist" ? existingMatch._id : undefined,
          dnfId: existingMatch.status === "dnf" ? existingMatch._id : undefined,
          catalogId,
          title: trimmedTitle,
          type,
          date: timestamp,
          creator: mergedCreator,
          notes: mergedNotes,
          notesSpoiler: mergedNotesSpoiler,
          releaseYear: mergedReleaseYear ?? null,
          reason: status === "dnf" ? trimmedReason : undefined,
          posterUrl: mergedPosterUrl,
          headRating: r?.headRating,
          heartRating: r?.heartRating,
          rating: r?.rating,
          ratingSystem: r?.ratingSystem,
          isFavorite: status === "library" ? isFavorite : undefined,
          progress: resolvedProgress,
          totalPages: resolvedTotalPages,
          totalEpisodes: resolvedTotalEpisodes,
          currentSeason: resolvedSeason,
          currentEpisode: resolvedEpisode,
          tags: mergedTags.length > 0 ? mergedTags : undefined,
        });
        attachCatalogInBackground({ status, id: movedId }, backgroundCatalog, fillCreatorFromCatalog, fillReleaseYearFromCatalog);
        onSuccess?.(`Moved from ${statusLabel(existingMatch.status)} to ${statusLabel(status)}.`);
      } else {
        if (status === "library") {
          const r = ratingPayload();
          const createdId = await addEntry({
            catalogId,
            title: trimmedTitle,
            type,
            dateWatched: timestamp,
            creator: trimmedCreator,
            notes: trimmedNotes,
            notesSpoiler: notesSpoiler ? true : undefined,
            releaseYear: parsedReleaseYear,
            posterUrl,
            headRating: r.headRating,
            heartRating: r.heartRating,
            rating: r.rating,
            ratingSystem: r.ratingSystem,
            isFavorite: isFavorite || undefined,
            tags: finalTags.length > 0 ? finalTags : undefined,
          });
          attachCatalogInBackground({ status, id: createdId }, backgroundCatalog, fillCreatorFromCatalog, fillReleaseYearFromCatalog);
        } else if (status === "currently") {
          const createdId = await addCurrently({
            catalogId,
            title: trimmedTitle,
            type,
            dateStarted: timestamp,
            progress,
            creator: trimmedCreator,
            notes: trimmedNotes,
            notesSpoiler: notesSpoiler ? true : undefined,
            releaseYear: parsedReleaseYear,
            posterUrl,
            totalPages: type === "book" && totalPages > 0 ? totalPages : undefined,
            totalEpisodes: type === "tvshow" && totalEpisodes > 0 ? totalEpisodes : undefined,
            currentSeason: type === "tvshow" && useSeasonEpisode && currentSeason > 0 ? currentSeason : undefined,
            currentEpisode: type === "tvshow" && useSeasonEpisode && currentEpisode > 0 ? currentEpisode : undefined,
            tags: finalTags.length > 0 ? finalTags : undefined,
          });
          attachCatalogInBackground({ status, id: createdId }, backgroundCatalog, fillCreatorFromCatalog, fillReleaseYearFromCatalog);
        } else if (status === "dnf") {
          const createdId = await addDnf({
            catalogId,
            title: trimmedTitle,
            type,
            dateDropped: timestamp,
            progress: progress > 0 ? progress : undefined,
            creator: trimmedCreator,
            notes: trimmedNotes,
            notesSpoiler: notesSpoiler ? true : undefined,
            releaseYear: parsedReleaseYear,
            reason: trimmedReason,
            posterUrl,
            totalPages: type === "book" && totalPages > 0 ? totalPages : undefined,
            totalEpisodes: type === "tvshow" && totalEpisodes > 0 ? totalEpisodes : undefined,
            currentSeason: type === "tvshow" && useSeasonEpisode && currentSeason > 0 ? currentSeason : undefined,
            currentEpisode: type === "tvshow" && useSeasonEpisode && currentEpisode > 0 ? currentEpisode : undefined,
            tags: finalTags.length > 0 ? finalTags : undefined,
          });
          attachCatalogInBackground({ status, id: createdId }, backgroundCatalog, fillCreatorFromCatalog, fillReleaseYearFromCatalog);
        } else {
          const createdId = await addWishlist({
            catalogId,
            title: trimmedTitle,
            type,
            dateAdded: timestamp,
            creator: trimmedCreator,
            notes: trimmedNotes,
            notesSpoiler: notesSpoiler ? true : undefined,
            releaseYear: parsedReleaseYear,
            posterUrl,
            tags: finalTags.length > 0 ? finalTags : undefined,
          });
          attachCatalogInBackground({ status, id: createdId }, backgroundCatalog, fillCreatorFromCatalog, fillReleaseYearFromCatalog);
        }
        onSuccess?.("Added.");
      }

      try {
        localStorage.setItem("headandheart_last_status", status);
        localStorage.setItem("headandheart_last_media_type", type);
        if (type === "tvshow" && status === "currently") {
          localStorage.setItem("headandheart_last_tv_season_ep", useSeasonEpisode ? "1" : "0");
        }
      } catch {
        /* ignore */
      }
      onClose();
    } catch (error) {
      console.error("Failed to save item:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleBulkAdd = async () => {
    const lines = bulkText
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length === 0 || loading) return;
    setLoading(true);
    const timestamp = parseLocalDateInput(dateStr);
    try {
      if (status === "wishlist") {
        await bulkAddWishlist({
          items: lines.map((t) => ({ title: t, type, dateAdded: timestamp })),
        });
      } else if (status === "currently") {
        await bulkAddCurrently({
          items: lines.map((t) => ({ title: t, type, dateStarted: timestamp, progress: 0 })),
        });
      }
      try {
        localStorage.setItem("headandheart_last_status", status);
        localStorage.setItem("headandheart_last_media_type", type);
      } catch {
        /* ignore */
      }
      onSuccess?.(`Added ${lines.length} items.`);
      onClose();
    } catch (error) {
      console.error("Failed bulk add:", error);
    } finally {
      setLoading(false);
    }
  };

  const canBulk = !isEditing && (status === "wishlist" || status === "currently");

  return (
    <div className="modal-overlay" onClick={(e) => {
      if (e.target === e.currentTarget && !isEditing && !title.trim()) onClose();
    }}>
      <div
        className="modal-content media-modal-content"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={isEditing ? "Edit entry" : "Log media"}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2>{isEditing ? "Edit entry" : "Log media"}</h2>
          <div className="flex items-center gap-2">
            {canBulk && (
              <button
                type="button"
                className="btn btn-ghost btn-sm text-xs"
                onClick={() => { setBulkMode((b) => !b); setBulkText(""); }}
              >
                {bulkMode ? "Single" : "Bulk add"}
              </button>
            )}
            <button type="button" className="icon-close-btn" onClick={onClose} aria-label="Close">
              {Icons.close}
            </button>
          </div>
        </div>

        {/* Status segmented picker */}
        <div className="segmented-control mb-3" role="radiogroup" aria-label="Status" onKeyDown={handleRadioGroupKeyDown}>
          {(["library", "currently", "wishlist", "dnf"] as AppMode[]).map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={status === s}
              className={`segment-btn ${status === s ? `active segment-${s}` : ""}`}
              onClick={() => {
                setStatus(s);
                if (s === "library" || s === "dnf") setBulkMode(false);
              }}
            >
              {statusLabel(s)}
            </button>
          ))}
        </div>

        {isEditing && existingEntry?.relogs && existingEntry.relogs.length > 0 && status !== "library" && (
          <div className="error-banner mb-3 text-xs">
            Moving this entry out of Done will remove its {existingEntry.relogs.length} saved{" "}
            {reexperienceVerb(existingEntry.type).toLowerCase()} history log
            {existingEntry.relogs.length === 1 ? "" : "s"}. To log another{" "}
            {reexperienceVerb(existingEntry.type).toLowerCase()}, use the {reexperienceVerb(existingEntry.type)} button on the detail card instead.
          </div>
        )}

        {bulkMode && canBulk ? (
          <div className="flex flex-col gap-3">
            <div className="type-chips">
              {MEDIA_TYPES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  className={`type-chip ${type === t.value ? "active" : ""}`}
                  onClick={() => { if (type !== t.value) clearPick(); setType(t.value); }}
                >
                  {t.icon}
                  <span>{t.label}</span>
                </button>
              ))}
            </div>
            <textarea
              className="input w-full resize-none"
              rows={7}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={"One title per line…\nDune\nFoundation\nNeuromancer"}
              autoFocus
            />
            <div className="flex gap-2 justify-end">
              <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Cancel</button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleBulkAdd()}
                disabled={loading || !bulkText.trim()}
              >
                {loading ? "…" : `Add ${bulkText.split("\n").filter((l) => l.trim()).length || 0}`}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3">
            {/* Media type quick chips */}
            <div className="type-chips" role="radiogroup" aria-label="Media type" onKeyDown={handleRadioGroupKeyDown}>
              {MEDIA_TYPES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  role="radio"
                  aria-checked={type === t.value}
                  className={`type-chip ${type === t.value ? "active" : ""}`}
                  onClick={() => { if (type !== t.value) clearPick(); setType(t.value); }}
                >
                  {t.icon}
                  <span>{t.label}</span>
                </button>
              ))}
            </div>

            {/* Title autocomplete */}
            <MediaSearchAutocomplete
              value={title}
              type={type}
              autoFocus={!isEditing && !initialPick}
              onChange={(value) => { clearPick(); setTitle(value); }}
              onPick={(result) => {
                selectionVersion.current++;
                const version = selectionVersion.current;
                pendingCatalogRef.current = null;
                setMatchFailed(false);
                setLoadingCreator(false);
                setPosterUrl(result.poster);
                setType(result.type);
                setCreator(result.creator ?? "");
                const pickedYear = parseReleaseYearField(result.year);
                setReleaseYearInput(pickedYear !== undefined ? String(pickedYear) : "");
                setCatalogId(result.catalogId);
                if (!result.providerId || result.catalogId) return;
                setLoadingCreator(true);
                const promise: Promise<CatalogResolution | null> = resolveCatalog({
                  type: result.type,
                  providerId: result.providerId,
                })
                  .then((doc) => {
                    if (!doc) {
                      if (selectionVersion.current === version) setMatchFailed(true);
                      return null;
                    }
                    const id = doc._id;
                    if (selectionVersion.current === version) {
                      setCatalogId(id);
                      if (doc.creator) setCreator(old => old || doc.creator || "");
                      const resolvedYear = parseReleaseYearField(doc.year);
                      if (resolvedYear !== undefined) {
                        setReleaseYearInput(old => old || String(resolvedYear));
                      }
                    }
                    return { id, creator: doc.creator, year: doc.year };
                  })
                  .catch(() => {
                    if (selectionVersion.current === version) setMatchFailed(true);
                    return null;
                  })
                  .finally(() => {
                    if (selectionVersion.current === version) setLoadingCreator(false);
                  });
                pendingCatalogRef.current = { version, promise };
              }}
            />
            {loadingCreator && <span role="status">Fetching title details… <button type="button" className="btn btn-ghost btn-sm" onClick={clearPick}>Cancel</button></span>}
            {catalogId && (
              <div className="flex gap-3 items-center">
                <a className="catalog-link" href={mediaPageUrl(catalogId)}>View title page →</a>
                <button type="button" className="btn btn-ghost btn-sm" onClick={clearPick}>Unlink</button>
              </div>
            )}
            {matchFailed && <p role="status">Couldn’t confirm this match. You can still save it manually.</p>}

            {/* Live existing-item match banner when creating a new entry */}
            {!isEditing && existingMatch && (
              <div className="match-banner" role="status">
                {canMoveExistingMatch ? (
                  <>
                    <div className="match-banner-title">
                      Already in your <strong>{statusLabel(existingMatch.status)}</strong> (
                      {matchDatePhrase(existingMatch)}) — Move to{" "}
                      <strong>{statusLabel(status)}</strong> instead of creating a duplicate
                    </div>
                    <label className="match-banner-toggle">
                      <input
                        type="checkbox"
                        checked={shouldMoveExisting}
                        onChange={(e) => setMoveChoice({ key: matchKey!, move: e.target.checked })}
                      />
                      <span>Move existing item (keeps tags &amp; list memberships)</span>
                    </label>
                    {shouldMoveExisting && existingMatch.notes && !notes.trim() && (
                      <div className="match-banner-hint">
                        Existing notes will be kept if left blank.
                      </div>
                    )}
                    {canLinkExistingMatch && (
                      <div className="match-banner-actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={linkingExisting}
                          onClick={() => void linkExistingMatch()}
                        >
                          {linkingExisting ? "Linking…" : "Link existing entry"}
                        </button>
                        <span className="match-banner-hint">
                          Attach your existing {statusLabel(existingMatch.status).toLowerCase()} entry to this title page.
                        </span>
                      </div>
                    )}
                  </>
                ) : existingMatch.status === "library" ? (
                  <>
                    <div className="match-banner-title">
                      Already in your <strong>Library</strong> ({matchDatePhrase(existingMatch)})
                    </div>
                    <div className="match-banner-actions">
                      {canLinkExistingMatch && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={linkingExisting}
                          onClick={() => void linkExistingMatch()}
                        >
                          {linkingExisting ? "Linking…" : "Link existing entry"}
                        </button>
                      )}
                      {onLogReexperience && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => onLogReexperience(existingMatch)}
                        >
                          Log as {reexperienceVerb(existingMatch.type)}
                        </button>
                      )}
                      <span className="match-banner-hint">
                        {" "}Or save below as a separate entry.
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="match-banner-title">
                      Already in your <strong>{statusLabel(existingMatch.status)}</strong> (
                      {matchDatePhrase(existingMatch)})
                    </div>
                    <div className="match-banner-actions">
                      {canLinkExistingMatch && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={linkingExisting}
                          onClick={() => void linkExistingMatch()}
                        >
                          {linkingExisting ? "Linking…" : "Link existing entry"}
                        </button>
                      )}
                      {onEditExisting && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onEditExisting(existingMatch)}
                        >
                          Edit existing
                        </button>
                      )}
                      <span className="match-banner-hint">
                        You can still add below if this is a separate entry.
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Optional Creator (Director / Author / Developer / Designer) */}
            <input
              className="input w-full"
              type="text"
              value={creator}
              onChange={(e) => setCreator(e.target.value)}
              placeholder={creatorPlaceholder(type)}
              aria-label="Creator / director / author"
            />

            {/* Optional release year */}
            <div className="flex flex-col gap-1">
              <label className="flex items-center gap-2 text-xs">
                <span className="shrink-0 opacity-75">Release year</span>
                <input
                  className="input flex-1 min-w-0"
                  type="number"
                  inputMode="numeric"
                  min={1000}
                  max={2100}
                  step={1}
                  value={releaseYearInput}
                  onChange={(e) => {
                    setReleaseYearInput(e.target.value);
                    if (releaseYearError) setReleaseYearError(null);
                  }}
                  placeholder="Optional — e.g. 1999"
                  aria-label="Release year"
                />
              </label>
              {releaseYearError && (
                <p className="text-xs m-0" role="alert" style={{ color: "var(--color-negative)" }}>
                  {releaseYearError}
                </p>
              )}
            </div>

            {/* Date + quick shortcuts */}
            <div className="flex items-center gap-2 flex-wrap">
              <input
                className="input flex-1 min-w-[140px]"
                type="date"
                aria-label="Date finished"
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
              />
              <div className="quick-picks">
                <button type="button" onClick={() => setDateStr(toLocalDateInput())}>
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setDateStr(toLocalDateInput(Date.now() - 86_400_000))}
                >
                  Yesterday
                </button>
              </div>
            </div>

            {/* Optional Rating section for Done items */}
            {status === "library" && (
              <FlexibleRatingPicker
                system={activeRatingSystem}
                hasRating={hasRating}
                headRating={headRating}
                heartRating={heartRating}
                simpleRating={simpleRating}
                onChangeSystem={handleChangeRatingSystem}
                onChangeHeadHeart={(h, hr) => {
                  setHeadRating(h);
                  setHeartRating(hr);
                  setHasRating(true);
                }}
                onChangeSimple={(val) => {
                  setSimpleRating(val);
                  setHasRating(true);
                }}
                onClear={() => setHasRating(false)}
              />
            )}

            {status === "library" && (
              <label className="profile-toggle-item">
                <span>★ Mark as favourite</span>
                <input
                  type="checkbox"
                  checked={isFavorite}
                  onChange={(e) => setIsFavorite(e.target.checked)}
                />
              </label>
            )}

            {/* Progress section for In Progress or DNF items */}
            {(status === "currently" || status === "dnf") && (
              <ProgressInputs
                type={type}
                progress={progress}
                totalPages={totalPages}
                totalEpisodes={totalEpisodes}
                currentSeason={currentSeason}
                currentEpisode={currentEpisode}
                useSeasonEpisode={useSeasonEpisode}
                onProgressChange={setProgress}
                onTotalPagesChange={setTotalPages}
                onTotalEpisodesChange={setTotalEpisodes}
                onSeasonChange={setCurrentSeason}
                onEpisodeChange={setCurrentEpisode}
                onUseSeasonEpisodeChange={setUseSeasonEpisode}
              />
            )}

            {status === "dnf" && (
              <input
                className="input w-full"
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Why did you stop? (optional)"
              />
            )}

            {/* Notes / Review */}
            <textarea
              className="input input-note w-full resize-none"
              rows={3}
              aria-label={status === "library" ? "Review or notes" : "Notes"}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={status === "library" ? "Jot a short review or thought (optional)…" : "Notes (optional)…"}
            />
            <label className="spoiler-control">
              <input
                type="checkbox"
                checked={notesSpoiler}
                onChange={(e) => setNotesSpoiler(e.target.checked)}
              />
              <span>Hide notes behind a spoiler reveal</span>
            </label>

            {/* Optional #tags input */}
            <div className="tag-editor">
              {tags.length > 0 && (
                <div className="entry-tags mb-1.5">
                  {tags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      className="tag-chip is-active"
                      onClick={() => setTags((prev) => prev.filter((t) => t !== tag))}
                      title="Remove tag"
                    >
                      <span>#{tag}</span>
                      <span aria-hidden="true">×</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="flex gap-1.5">
                <input
                  className="input text-xs flex-1 !py-1.5"
                  type="text"
                  aria-label="Add tag"
                  value={tagInput}
                  disabled={tags.length >= 10}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val.endsWith(",")) {
                      commitTag(val.slice(0, -1));
                    } else {
                      setTagInput(val);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitTag(tagInput);
                    }
                  }}
                  placeholder={tags.length >= 10 ? "Max 10 tags" : "Add #tag (press Enter or comma)…"}
                />
                {tagInput.trim() && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => commitTag(tagInput)}
                  >
                    + Tag
                  </button>
                )}
              </div>
              {existingTags.filter((t) => !tags.includes(t)).length > 0 && tags.length < 10 && (
                <div className="entry-tags mt-1.5">
                  {existingTags
                    .filter((t) => !tags.includes(t))
                    .slice(0, 6)
                    .map((sug) => (
                      <button
                        key={sug}
                        type="button"
                        className="tag-chip opacity-65"
                        onClick={() => commitTag(sug)}
                      >
                        + #{sug}
                      </button>
                    ))}
                </div>
              )}
            </div>

            <div className="flex gap-2 justify-end pt-1 modal-sticky-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={loading || !title.trim()}
              >
                {loading
                  ? "…"
                  : isEditing
                    ? "Save"
                    : shouldMoveExisting
                      ? `Move to ${statusLabel(status)}`
                      : "Add"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function ProgressInputs({
  type,
  progress,
  totalPages,
  totalEpisodes,
  currentSeason,
  currentEpisode,
  useSeasonEpisode,
  onProgressChange,
  onTotalPagesChange,
  onTotalEpisodesChange,
  onSeasonChange,
  onEpisodeChange,
  onUseSeasonEpisodeChange,
}: {
  type: MediaType;
  progress: number;
  totalPages: number;
  totalEpisodes: number;
  currentSeason: number;
  currentEpisode: number;
  useSeasonEpisode: boolean;
  onProgressChange: (v: number) => void;
  onTotalPagesChange: (v: number) => void;
  onTotalEpisodesChange: (v: number) => void;
  onSeasonChange: (v: number) => void;
  onEpisodeChange: (v: number) => void;
  onUseSeasonEpisodeChange: (v: boolean) => void;
}) {
  if (type === "book" || type === "tvshow") {
    return (
      <div className="progress-box">
        {type === "tvshow" && (
          <label className="flex items-center gap-2 text-xs opacity-75 mb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={useSeasonEpisode}
              onChange={(e) => onUseSeasonEpisodeChange(e.target.checked)}
            />
            Track by season & episode
          </label>
        )}
        {type === "tvshow" && useSeasonEpisode ? (
          <div className="progress-grid">
            <label className="progress-field">
              <span>Season</span>
              <input
                className="input w-full min-w-0"
                type="number"
                min="1"
                value={currentSeason || ""}
                onChange={(e) => onSeasonChange(Number(e.target.value))}
                placeholder="1"
              />
            </label>
            <label className="progress-field">
              <span>Episode</span>
              <input
                className="input w-full min-w-0"
                type="number"
                min="1"
                value={currentEpisode || ""}
                onChange={(e) => onEpisodeChange(Number(e.target.value))}
                placeholder="1"
              />
            </label>
          </div>
        ) : (
          <div className="progress-grid">
            <label className="progress-field">
              <span>{type === "book" ? "Current page" : "Current ep"}</span>
              <input
                className="input w-full min-w-0"
                type="number"
                min="0"
                value={progress || ""}
                onChange={(e) => onProgressChange(Number(e.target.value))}
                placeholder="0"
              />
            </label>
            <label className="progress-field">
              <span>{type === "book" ? "Total pages" : "Total eps"}</span>
              <input
                className="input w-full min-w-0"
                type="number"
                min="1"
                value={type === "book" ? (totalPages || "") : (totalEpisodes || "")}
                onChange={(e) =>
                  type === "book"
                    ? onTotalPagesChange(Number(e.target.value))
                    : onTotalEpisodesChange(Number(e.target.value))
                }
                placeholder="Total"
              />
            </label>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="progress-box">
      <div className="flex justify-between items-center mb-1 text-xs opacity-75">
        <span>Progress</span>
        <strong>{progress}%</strong>
      </div>
      <input
        type="range"
        min="0"
        max="100"
        value={progress}
        onChange={(e) => onProgressChange(Number(e.target.value))}
        className="slider w-full"
      />
    </div>
  );
}

const PICKER_SYSTEM_CHOICES: { value: RatingSystem; label: string }[] = [
  { value: "head_heart", label: "Head & Heart" },
  { value: "stars_5", label: "5 Stars" },
  { value: "thumbs", label: "Thumbs" },
  { value: "none", label: "None" },
];

function FlexibleRatingPicker({
  system,
  hasRating,
  headRating,
  heartRating,
  simpleRating,
  onChangeSystem,
  onChangeHeadHeart,
  onChangeSimple,
  onClear,
}: {
  system: RatingSystem;
  hasRating: boolean;
  headRating: number;
  heartRating: number;
  simpleRating: number;
  onChangeSystem?: (next: RatingSystem) => void;
  onChangeHeadHeart: (head: number, heart: number) => void;
  onChangeSimple: (val: number) => void;
  onClear: () => void;
}) {
  const [hoverStar, setHoverStar] = useState<number | null>(null);

  if (system === "none" && !onChangeSystem) return null;

  const displayedStar = hoverStar ?? (hasRating ? simpleRating : 0);

  return (
    <div className="rating-picker-box">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
        <span className="text-xs opacity-70">
          Rating <span className="opacity-60">(optional)</span>
        </span>
        {hasRating && system !== "none" && (
          <button
            type="button"
            className="text-xs underline opacity-65 hover:opacity-100 bg-transparent border-0 text-inherit cursor-pointer"
            onClick={() => {
              setHoverStar(null);
              onClear();
            }}
          >
            Clear rating
          </button>
        )}
      </div>

      {onChangeSystem && (
        <div
          className="rating-system-switch"
          role="radiogroup"
          onKeyDown={handleRadioGroupKeyDown}
          aria-label="Rating system for this entry"
        >
          {PICKER_SYSTEM_CHOICES.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={system === opt.value}
              className={`rating-system-chip ${system === opt.value ? "active" : ""}`}
              onClick={() => onChangeSystem(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {system === "head_heart" && (
        <RatingGrid
          headRating={hasRating ? headRating : null}
          heartRating={hasRating ? heartRating : null}
          onSelect={onChangeHeadHeart}
        />
      )}

      {system === "stars_5" && (
        <div
          className="star-picker"
          role="radiogroup"
          aria-label="Star rating (supports half stars)"
          onMouseLeave={() => setHoverStar(null)}
        >
          {[1, 2, 3, 4, 5].map((star) => {
            const halfVal = star - 0.5;
            const isFull = displayedStar >= star;
            const isHalf = !isFull && displayedStar >= halfVal;
            return (
              <span key={star} className="star-slot">
                <span
                  className={`star-visual ${isFull ? "active" : isHalf ? "half" : ""}`}
                  aria-hidden="true"
                >
                  ★
                </span>
                <button
                  type="button"
                  role="radio"
                  aria-checked={hasRating && simpleRating === halfVal}
                  aria-label={`${halfVal} stars`}
                  className="star-hit star-hit-left"
                  onMouseEnter={() => setHoverStar(halfVal)}
                  onFocus={() => setHoverStar(halfVal)}
                  onBlur={() => setHoverStar(null)}
                  onClick={() => {
                    setHoverStar(null);
                    onChangeSimple(halfVal);
                  }}
                />
                <button
                  type="button"
                  role="radio"
                  aria-checked={hasRating && simpleRating === star}
                  aria-label={`${star} star${star === 1 ? "" : "s"}`}
                  className="star-hit star-hit-right"
                  onMouseEnter={() => setHoverStar(star)}
                  onFocus={() => setHoverStar(star)}
                  onBlur={() => setHoverStar(null)}
                  onClick={() => {
                    setHoverStar(null);
                    onChangeSimple(star);
                  }}
                />
              </span>
            );
          })}
          {(hasRating || hoverStar !== null) && (
            <span className="text-sm opacity-75 ml-2">
              {displayedStar % 1 === 0 ? displayedStar : displayedStar.toFixed(1)}/5
            </span>
          )}
        </div>
      )}

      {system === "thumbs" && (
        <div className="thumbs-picker" role="radiogroup" aria-label="Thumbs rating" onKeyDown={handleRadioGroupKeyDown}>
          <button
            type="button"
            className={`thumb-btn ${hasRating && simpleRating === 1 ? "active thumb-up" : ""}`}
            onClick={() => onChangeSimple(1)}
          >
            {Icons.thumbUp}
            <span>Liked</span>
          </button>
          <button
            type="button"
            className={`thumb-btn ${hasRating && simpleRating === 0 ? "active thumb-down" : ""}`}
            onClick={() => onChangeSimple(0)}
          >
            {Icons.thumbDown}
            <span>Disliked</span>
          </button>
        </div>
      )}
    </div>
  );
}

function CompleteModal({
  item,
  ratingSystem,
  onClose,
  onSuccess,
}: {
  item: CurrentlyItem;
  ratingSystem: RatingSystem;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}) {
  const completeCurrently = useMutation(api.currently.completeCurrently)
    .withOptimisticUpdate(optimisticCompleteCurrently);
  const [selectedSystem, setSelectedSystem] = useState<RatingSystem>(() =>
    (ratingSystem as string) === "score_10" ? "stars_5" : ratingSystem
  );
  const [hasRating, setHasRating] = useState(false);
  const [headRating, setHeadRating] = useState(3);
  const [heartRating, setHeartRating] = useState(3);
  const [simpleRating, setSimpleRating] = useState(selectedSystem === "thumbs" ? 1 : 4);
  const [dateWatched, setDateWatched] = useState(() => toLocalDateInput());
  const [notes, setNotes] = useState(item.notes ?? "");
  const [notesSpoiler, setNotesSpoiler] = useState(item.notesSpoiler ?? false);
  const [loading, setLoading] = useState(false);

  const handleChangeSystem = (next: RatingSystem) => {
    if (next === selectedSystem) return;
    setSelectedSystem(next);
    setHasRating(false);
    if (next === "thumbs") setSimpleRating(1);
    else if (next === "stars_5") setSimpleRating(4);
  };

  const dialogRef = useModalDialog(onClose);

  const handleComplete = async () => {
    setLoading(true);
    try {
      await completeCurrently({
        currentlyItemId: item._id,
        headRating: hasRating && selectedSystem === "head_heart" ? headRating : undefined,
        heartRating: hasRating && selectedSystem === "head_heart" ? heartRating : undefined,
        rating:
          hasRating && selectedSystem !== "head_heart" && selectedSystem !== "none"
            ? simpleRating
            : undefined,
        ratingSystem: hasRating && selectedSystem !== "none" ? selectedSystem : undefined,
        dateWatched: parseLocalDateInput(dateWatched),
        notes: notes.trim() || undefined,
        notesSpoiler: notes.trim() ? notesSpoiler : false,
      });
      onSuccess?.("Finished!");
      onClose();
    } catch (error) {
      console.error("Failed to complete:", error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" ref={dialogRef} role="dialog" aria-modal="true" aria-label={`Finish ${item.title}`} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Finish “{item.title}”</h2>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="Close">
            {Icons.close}
          </button>
        </div>

        <div className="flex flex-col gap-3">
          <FlexibleRatingPicker
            system={selectedSystem}
            hasRating={hasRating}
            headRating={headRating}
            heartRating={heartRating}
            simpleRating={simpleRating}
            onChangeSystem={handleChangeSystem}
            onChangeHeadHeart={(h, hr) => {
              setHeadRating(h);
              setHeartRating(hr);
              setHasRating(true);
            }}
            onChangeSimple={(v) => {
              setSimpleRating(v);
              setHasRating(true);
            }}
            onClear={() => setHasRating(false)}
          />

          <div className="flex items-center gap-2 flex-wrap">
            <input
              className="input flex-1"
              type="date"
              value={dateWatched}
              onChange={(e) => setDateWatched(e.target.value)}
            />
            <div className="quick-picks">
              <button type="button" onClick={() => setDateWatched(toLocalDateInput())}>
                Today
              </button>
              <button
                type="button"
                onClick={() => setDateWatched(toLocalDateInput(Date.now() - 86_400_000))}
              >
                Yesterday
              </button>
            </div>
          </div>

          <textarea
            className="input input-note w-full resize-none"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Jot a short review or thought (optional)…"
          />
          <label className="spoiler-control">
            <input
              type="checkbox"
              checked={notesSpoiler}
              onChange={(e) => setNotesSpoiler(e.target.checked)}
            />
            <span>Hide notes behind a spoiler reveal</span>
          </label>

          <div className="flex gap-2 justify-end pt-1">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-accent btn-sm"
              onClick={() => void handleComplete()}
              disabled={loading}
            >
              {loading ? "…" : "Mark Done"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SettingsPage({
  ratingSystem,
  settings,
  entries,
  theme,
  onThemeToggle,
  colorTheme,
  onColorThemeChange,
  onOpenImport,
  onOpenExport,
  onToast,
}: {
  ratingSystem: RatingSystem;
  settings: UserSettings;
  entries: MediaEntry[];
  theme: Theme;
  onThemeToggle: () => void;
  colorTheme: ColorThemeId;
  onColorThemeChange: (next: ColorThemeId | null) => void;
  onOpenImport: () => void;
  onOpenExport: () => void;
  onToast: (msg: string) => void;
}) {
  const updateUserSettings = useMutation(api.users.updateUserSettings);
  const updateUserProfile = useMutation(api.users.updateUserProfile);
  const [saving, setSaving] = useState(false);
  const [showRerateQueue, setShowRerateQueue] = useState(false);
  const conversionQueue = useMemo(() => getHeadHeartConversionQueue(entries), [entries]);
  const [savingTheme, setSavingTheme] = useState(false);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [privacy, setPrivacy] = useState(settings.profilePrivacy ?? "friends");
  const [privacyVisibility, setPrivacyVisibility] = useState(
    settings.profileVisibility ?? {
      showTopMovies: true, showJournalStats: true, showContributionGraph: true, showHeatmapAndScatter: true, showGoals: true,
    }
  );
  const [discoverable, setDiscoverable] = useState(settings.discoverable ?? false);
  const [shareTags, setShareTags] = useState(settings.shareTags ?? false);
  const [publicReviewArchive, setPublicReviewArchive] = useState(settings.publicReviewArchive ?? false);
  const [shareNotes, setShareNotes] = useState(settings.shareNotes ?? false);
  const [shareWishlist, setShareWishlist] = useState(settings.shareWishlist ?? false);

  const handleSavePrivacy = async () => {
    if (savingPrivacy) return;
    setSavingPrivacy(true);
    try {
      await updateUserProfile({
        displayName: settings.displayName?.trim() || "Journaler",
        profilePrivacy: privacy,
        profileVisibility: privacyVisibility,
        discoverable,
        shareTags,
        shareNotes,
        publicReviewArchive,
        shareWishlist,
      });
      onToast("Privacy settings updated.");
    } catch (error) {
      console.error("Failed to update privacy:", error);
      onToast("Failed to update privacy settings.");
    } finally {
      setSavingPrivacy(false);
    }
  };

  const handlePickSystem = async (next: RatingSystem) => {
    if (next === ratingSystem || saving) return;
    setSaving(true);
    try {
      await updateUserSettings({ ratingSystem: next });
      onToast("Rating system updated.");
    } catch (error) {
      console.error("Failed to update settings:", error);
      onToast("Failed to update rating system.");
    } finally {
      setSaving(false);
    }
  };

  const handlePickColorTheme = async (next: ColorThemeId) => {
    if (next === colorTheme || savingTheme) return;
    setSavingTheme(true);
    onColorThemeChange(next);
    try {
      await updateUserSettings({ colorTheme: next });
      onToast("Colour theme updated.");
    } catch (error) {
      onColorThemeChange(null);
      console.error("Failed to update colour theme:", error);
      onToast("Failed to update colour theme.");
    } finally {
      setSavingTheme(false);
    }
  };

  return (
    <section className="collection-content" aria-labelledby="settings-title">
      <h1 id="settings-title" className="text-3xl mb-4">Settings</h1>
      <div className="page-sheet flex flex-col gap-5">
        <div>
          <h2 className="text-xl mb-1">Rating system</h2>
          <p className="text-sm opacity-75 mb-3">
            Choose how you rate finished items. Existing entries keep their original ratings, and rating is always optional.
          </p>
          <div className="rating-system-grid">
            {RATING_SYSTEM_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={ratingSystem === opt.value}
                disabled={saving}
                className={`rating-system-option ${ratingSystem === opt.value ? "selected" : ""}`}
                onClick={() => void handlePickSystem(opt.value)}
              >
                <span className="rso-preview">{opt.preview}</span>
                <span className="rso-text">
                  <strong>{opt.label}</strong>
                  <small>{opt.description}</small>
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="rerate-settings-section">
          <h2 className="text-xl mb-1">Convert to Head &amp; Heart</h2>
          <p className="text-sm opacity-75 mb-3">
            Saving a Head &amp; Heart rating replaces the original score. Skip an entry to keep its current rating.
          </p>
          <div className="rerate-settings-card">
            <span className="rerate-settings-count">
              {conversionQueue.length > 0
                ? `${conversionQueue.length} single-score ${conversionQueue.length === 1 ? "entry" : "entries"} ready to re-rate`
                : "No single-score entries need converting."}
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={conversionQueue.length === 0}
              onClick={() => setShowRerateQueue(true)}
            >
              Start re-rating queue
            </button>
          </div>
        </div>
        <div className="settings-row">
          <div>
            <h2 className="text-xl">Appearance</h2>
            <div className="text-sm opacity-75">Switch between dark and light paper</div>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onThemeToggle}>
            {theme === "light" ? "☾ Dark" : "☀ Light"}
          </button>
        </div>
        <div>
          <h2 className="text-xl mb-1">Colour theme</h2>
          <p className="text-sm opacity-75 mb-3">
            Pick an accent palette for your journal and contribution graph.
          </p>
          <div className="color-theme-grid">
            {COLOR_THEMES.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={colorTheme === opt.id}
                disabled={savingTheme}
                className={`color-theme-chip ${colorTheme === opt.id ? "selected" : ""}`}
                onClick={() => void handlePickColorTheme(opt.id)}
              >
                <span className="color-theme-dot" style={{ backgroundColor: opt.swatch }} />
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <h2 className="text-xl mb-1">Profile &amp; privacy</h2>
          <p className="text-sm opacity-75 mb-3">
            Control who can see your journal and which profile sections are visible.
          </p>
          <h3>Who can find you</h3>
          <div className="profile-toggle-grid mt-2">
            <label className="profile-toggle-item">
              <span>Let people find me by name<small className="block opacity-75">People can still look up your exact @username.</small></span>
              <input type="checkbox" checked={discoverable} onChange={(e) => setDiscoverable(e.target.checked)} />
            </label>
          </div>
          <h3 className="mt-4">Journal visibility</h3>
          {privacy === "private" && <p className="text-sm opacity-75">Only you can see journal entries and stats. Lists and reviews keep their own sharing settings.</p>}
          <div className="profile-toggle-grid">
            <label className="profile-toggle-item">
              <span>Who can see my journal</span>
              <select
                className="select"
                aria-label="Who can see my journal"
                value={privacy}
                onChange={(e) => setPrivacy(e.target.value as typeof privacy)}
              >
                {PROFILE_PRIVACY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </label>
            <label className="profile-toggle-item">
              <span>Show my tags to journal viewers</span>
              <input type="checkbox" checked={shareTags} onChange={e => setShareTags(e.target.checked)} />
            </label>
            <label className="profile-toggle-item">
              <span>Show my notes to viewers</span>
              <input type="checkbox" checked={shareNotes} onChange={(e) => setShareNotes(e.target.checked)} />
            </label>
            <label className="profile-toggle-item">
              <span>
                Share my Wishlist with friends
                <small className="block opacity-75">
                  {privacy === "private" ? "Hidden while your journal is private." : "Includes additions in Friend activity."}
                </small>
              </span>
              <input type="checkbox" checked={shareWishlist} onChange={(e) => setShareWishlist(e.target.checked)} />
            </label>
          </div>
          <h3 className="mt-4">Publishing</h3>
          <div className="profile-toggle-grid">
            <label className="profile-toggle-item">
              <span>Public review archive
                <small className="block opacity-75">
                  List all published reviews that show your username, including past reviews, on the web, in RSS and in a JSON feed.
                  This works with a private journal. Anonymous reviews stay out.
                </small>
              </span>
              <input type="checkbox" checked={publicReviewArchive} onChange={e => setPublicReviewArchive(e.target.checked)} />
            </label>
          </div>
          <p className="margin-note">Turning this off keeps individual links working. Copies on other sites may remain.</p>
          {settings.publicReviewArchive && settings.username && (
            <nav className="flex flex-wrap gap-4 mt-2 underline" aria-label="Public review links">
              <a href={`/u/${settings.username}/reviews`}>Review archive</a>
              <a href={`/u/${settings.username}/reviews.xml`}>RSS feed</a>
              <a href={`/api/reviews/@${settings.username}`}>JSON feed</a>
              <a href="https://github.com/Lem0naise/headandheart/blob/main/docs/review-integration.md">API guide</a>
            </nav>
          )}
          <h3 className="mt-4">What appears on your profile</h3>
          <div className="profile-toggle-grid mt-2">
            {([
              ["showTopMovies", "Show top favourites"],
              ["showJournalStats", "Show journal stats"],
              ["showContributionGraph", "Show contribution graph"],
              ["showHeatmapAndScatter", "Show heatmap"],
              ["showGoals", "Show yearly goals"],
            ] as const).map(([key, label]) => (
              <label key={key} className="profile-toggle-item">
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={privacyVisibility[key]}
                  onChange={(e) =>
                    setPrivacyVisibility((current) => ({ ...current, [key]: e.target.checked }))
                  }
                />
              </label>
            ))}
          </div>
          <div className="flex justify-end mt-3">
            <button type="button" className="btn btn-primary btn-sm" disabled={savingPrivacy} onClick={() => void handleSavePrivacy()}>
              {savingPrivacy ? "Saving…" : "Save privacy settings"}
            </button>
          </div>
        </div>
        <div className="settings-row">
          <div>
            <h2 className="text-xl">Import &amp; backup</h2>
            <div className="text-sm opacity-75">Letterboxd, Goodreads, StoryGraph, IMDb, BGG, or CSV</div>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenImport}>
              Import
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenExport}>
              Export
            </button>
          </div>
        </div>
      </div>
      {showRerateQueue && (
        <HeadHeartRerateModal
          entries={entries}
          onClose={() => setShowRerateQueue(false)}
          onToast={onToast}
        />
      )}
    </section>
  );
}

/** One-at-a-time queue converting single-score entries to Head & Heart without touching other fields. */
function HeadHeartRerateModal({
  entries,
  onClose,
  onToast,
}: {
  entries: MediaEntry[];
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const updateEntry = useMutation(api.mediaEntries.updateMediaEntry)
    .withOptimisticUpdate(optimisticUpdateMediaEntry);
  const dialogRef = useModalDialog(onClose);
  const [state, setState] = useState(() => createHeadHeartRerateState(entries));
  const [headRating, setHeadRating] = useState<number | null>(null);
  const [heartRating, setHeartRating] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const { queue, index, skipped, convertedIds } = state;
  const current = index < queue.length ? queue[index] : null;
  const isLast = index >= queue.length - 1;

  const advance = () => {
    setHeadRating(null);
    setHeartRating(null);
  };

  const handleSkip = () => {
    if (!current || saving) return;
    setState((prev) => skipHeadHeartRerateEntry(prev));
    advance();
  };

  const handleConvert = async () => {
    if (!current || saving || headRating === null || heartRating === null) return;
    const entryId = current._id;
    const title = current.title;
    setSaving(true);
    try {
      await updateEntry({
        id: current._id,
        ratingSystem: "head_heart",
        headRating,
        heartRating,
        clearRating: false,
      });
      setState((prev) => completeHeadHeartRerateEntry(prev, entryId));
      onToast(`Converted “${title}” to Head & Heart.`);
      advance();
    } catch (error) {
      console.error("Failed to convert entry rating:", error);
      onToast("Could not convert that rating. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleReviewSkipped = () => {
    if (skipped.length === 0) return;
    setState((prev) => reviewSkippedHeadHeartEntries(prev));
    advance();
  };

  const progress = queue.length > 0 ? Math.min(100, Math.round((index / queue.length) * 100)) : 100;
  const typeInfo = current ? MEDIA_TYPE_MAP.get(current.type) : undefined;

  return (
    <div
      className="modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-content rerate-modal-content"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rerate-modal-title"
        tabIndex={-1}
      >
        <div className="modal-header">
          <h2 id="rerate-modal-title">
            {current ? "Convert to Head & Heart" : "Re-rating complete"}
          </h2>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="Close">
            {Icons.close}
          </button>
        </div>

        {!current ? (
          <div className="rerate-done">
            <p className="rerate-done-summary">
              Converted {convertedIds.length} {convertedIds.length === 1 ? "entry" : "entries"}
              {skipped.length > 0 ? ` and skipped ${skipped.length}` : ""}.
            </p>
            <p className="rerate-preserve-note">
              Skipped entries keep their original single-score ratings.
            </p>
            <div className="rerate-footer">
              <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
                Close
              </button>
              {skipped.length > 0 && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleReviewSkipped}
                >
                  Review skipped ({skipped.length})
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="rerate-progress-row">
              <span>
                Entry {index + 1} of {queue.length}
              </span>
              <span>{progress}%</span>
            </div>
            <div className="progress-bar rerate-progress-bar" aria-hidden="true">
              <div className="progress-fill" style={{ width: `${progress}%` }} />
            </div>

            <div className="rerate-entry">
              {current.posterUrl && (
                <img
                  src={current.posterUrl}
                  alt=""
                  className="detail-poster"
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                />
              )}
              <div className="min-w-0 flex-1">
                <h3 className="detail-title">{current.title}</h3>
                <div className={`entry-meta type-${current.type}`}>
                  <span className="meta-type">
                    {typeInfo?.icon}
                    <span>{typeInfo?.label}</span>
                  </span>
                  {current.creator && (
                    <>
                      <span className="meta-dot" aria-hidden="true">·</span>
                      <span className="meta-creator">{current.creator}</span>
                    </>
                  )}
                  <span className="meta-dot" aria-hidden="true">·</span>
                  <span>{formatShortDate(current.dateWatched)}</span>
                </div>
              </div>
            </div>

            <div className="rerate-original">
              <div>
                <span className="rerate-original-label">Original score</span>
                <div className="rerate-original-value">
                  <RatingBadge entry={current} size={38} />
                  <strong>{getOriginalRatingLabel(current)}</strong>
                </div>
              </div>
            </div>

            {current.notes && (
              <details key={current._id} className="rerate-entry-note">
                <summary>Show journal notes (may contain spoilers)</summary>
                <p>{current.notes}</p>
              </details>
            )}

            <div className="rating-picker-box rerate-picker">
              <div className="rerate-picker-label">
                New Head &amp; Heart rating
              </div>
              <RatingGrid
                headRating={headRating}
                heartRating={heartRating}
                onSelect={(head, heart) => {
                  setHeadRating(head);
                  setHeartRating(heart);
                }}
              />
            </div>

            <div className="rerate-footer">
              <div className="rerate-footer-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleSkip}
                  disabled={saving}
                >
                  Skip
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleConvert()}
                  disabled={saving || headRating === null || heartRating === null}
                >
                  {saving ? "Saving…" : isLast ? "Convert rating" : "Convert & next"}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function RatingGrid({
  headRating,
  heartRating,
  onSelect,
}: {
  headRating: number | null;
  heartRating: number | null;
  onSelect: (head: number, heart: number) => void;
}) {
  const [preview, setPreview] = useState<{ head: number; heart: number } | null>(null);
  const selected =
    headRating !== null && heartRating !== null
      ? { head: headRating, heart: heartRating }
      : null;
  const shown = preview ?? selected;
  const cells = [];
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 6; col++) {
      const heart = col;
      const head = 5 - row;
      const isSelected = Boolean(selected && selected.head === head && selected.heart === heart);
      const isPreviewed = Boolean(preview && preview.head === head && preview.heart === heart);
      const index = row * 6 + col;
      const isTabStop = isSelected || (selected === null && index === 0);
      cells.push(
        <button
          key={`${head}-${heart}`}
          type="button"
          className={`rating-cell ${isSelected ? "selected" : ""} ${isPreviewed ? "previewed" : ""}`}
          onClick={() => onSelect(head, heart)}
          onMouseEnter={() => setPreview({ head, heart })}
          onFocus={() => setPreview({ head, heart })}
          onBlur={(event) => {
            const grid = event.currentTarget.closest(".rating-grid");
            if (!grid?.contains(event.relatedTarget as Node | null)) setPreview(null);
          }}
          title={`Head ${head}, Heart ${heart}`}
          aria-label={`Head ${head}, Heart ${heart}`}
          aria-pressed={isSelected}
          tabIndex={isTabStop ? 0 : -1}
          onKeyDown={(event) => {
            const grid = event.currentTarget.closest(".rating-grid");
            if (!grid) return;
            const buttons = Array.from(grid.querySelectorAll<HTMLButtonElement>(".rating-cell"));
            let next = index;
            if (event.key === "ArrowRight") next = row * 6 + Math.min(5, col + 1);
            else if (event.key === "ArrowLeft") next = row * 6 + Math.max(0, col - 1);
            else if (event.key === "ArrowDown") next = Math.min(35, index + 6);
            else if (event.key === "ArrowUp") next = Math.max(0, index - 6);
            else if (event.key === "Home") next = 0;
            else if (event.key === "End") next = 35;
            else return;
            event.preventDefault();
            buttons[next]?.focus();
          }}
        />
      );
    }
  }

  return (
    <div className="rating-grid-wrapper">
      <div className="rating-grid-container">
        <div className="rating-axis left">Head</div>
        <div className="rating-axis bottom">Heart</div>
        <div className="rating-grid" onMouseLeave={() => setPreview(null)}>
          {cells}
        </div>
      </div>
      <div className="rating-display">
        {shown ? (
          <>
            <HeadHeartDial head={shown.head} heart={shown.heart} size={64} />
            <span className="rating-display-caption">
              {preview ? "Preview" : "Selected"} · Head {shown.head} · Heart {shown.heart}
            </span>
          </>
        ) : (
          "Tap a square to rate, or leave blank"
        )}
        <span className="sr-only" aria-live="polite">
          {shown
            ? `${preview ? "Preview" : "Selected"}: Head ${shown.head}, Heart ${shown.heart}`
            : ""}
        </span>
      </div>
    </div>
  );
}

interface BackfillTarget {
  id: string;
  status: "library" | "currently" | "wishlist" | "dnf";
  title: string;
  type: MediaType;
  needsPoster: boolean;
  needsCreator: boolean;
  needsCatalog: boolean;
  needsReleaseYear: boolean;
}

const IMPORT_CHUNK_SIZE = 250;

const SUPPORTED_IMPORT_SOURCES = [
  "Letterboxd (.zip / CSV)",
  "Goodreads",
  "StoryGraph",
  "IMDb",
  "BoardGameGeek",
  "Any CSV / backup",
];

function normalizeTitleKey(title: string): string {
  return title.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function summarizeImportRows(rows: ImportedRow[]) {
  let library = 0;
  let currently = 0;
  let wishlist = 0;
  let dnf = 0;
  let rated = 0;
  let withNotes = 0;
  let withReleaseYears = 0;
  let missingPosters = 0;
  for (const row of rows) {
    if (row.status === "library") {
      library++;
      if (
        (row.headRating !== undefined && row.heartRating !== undefined) ||
        row.rating !== undefined
      ) {
        rated++;
      }
    } else if (row.status === "currently") {
      currently++;
    } else if (row.status === "dnf") {
      dnf++;
    } else {
      wishlist++;
    }
    if (row.notes) withNotes++;
    if (row.releaseYear !== undefined) withReleaseYears++;
    if (!row.posterUrl) missingPosters++;
  }
  return { total: rows.length, library, currently, wishlist, dnf, rated, withNotes, withReleaseYears, missingPosters };
}

function ImportModal({
  workspace,
  sourceHint,
  onClose,
  onOpenImportGuide,
  onToast,
}: {
  workspace: WorkspaceData | null;
  sourceHint?: string | null;
  onClose: () => void;
  onOpenImportGuide: () => void;
  onToast: (msg: string) => void;
}) {
  const importRows = useMutation(api.mediaImport.importMediaRows);
  const startBackfillJob = useMutation(api.mediaImport.startBackfillJob);
  const cancelBackfillJob = useMutation(api.mediaImport.cancelBackfillJob);
  const sourceMeta = getImportSource(sourceHint);
  const quickLinks = sourceMeta?.exportUrl
    ? [{ label: sourceMeta.shortName, href: sourceMeta.exportUrl }]
    : IMPORT_SOURCES.filter((source) => source.exportUrl).map((source) => ({
        label: source.shortName,
        href: source.exportUrl!,
      }));

  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const [includeDnf, setIncludeDnf] = useState(false);
  const [genericOptions, setGenericOptions] = useState<GenericImportOptions>({
    defaultType: "movie",
    defaultStatus: "library",
  });

  const [importMode, setImportMode] = useState<"skip" | "update" | "replace">("skip");
  const [confirmedReplace, setConfirmedReplace] = useState(false);

  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [completedStats, setCompletedStats] = useState<{
    imported: number;
    updated: number;
    skipped: number;
  } | null>(null);
  const [activeBackfillJobId, setActiveBackfillJobId] = useState<Id<"importJobs"> | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backfillJob = useQuery(
    api.mediaImport.getBackfillJob,
    activeBackfillJobId ? { jobId: activeBackfillJobId } : {}
  );
  const backfillActive =
    backfillJob?.status === "pending" || backfillJob?.status === "running";

  const isBusy = importing || parsing;

  const handleClose = useCallback(() => {
    if (isBusy) return;
    onClose();
  }, [isBusy, onClose]);

  const dialogRef = useModalDialog(handleClose);

  const existingKeys = useMemo(() => {
    const set = new Set<string>();
    if (!workspace) return set;
    const add = (status: AppMode, i: { type: MediaType; title: string; catalogId?: string }) => {
      set.add(`${status}|${i.type}|title:${normalizeTitleKey(i.title)}`);
      if (i.catalogId) set.add(`${status}|${i.type}|catalog:${i.catalogId}`);
    };
    workspace.library.forEach((i) => add("library", i));
    workspace.currently.forEach((i) => add("currently", i));
    workspace.wishlist.forEach((i) => add("wishlist", i));
    (workspace.dnf ?? []).forEach((i) => add("dnf", i));
    return set;
  }, [workspace]);

  const existingMissingCovers = useMemo<BackfillTarget[]>(() => {
    if (!workspace) return [];
    const supportsCreator = (t: MediaType) => t === "movie" || t === "tvshow" || t === "book";
    const list: BackfillTarget[] = [];
    workspace.library.forEach((i) => {
      const needsPoster = !i.posterUrl;
      const needsCreator = supportsCreator(i.type) && !i.creator;
      const needsCatalog = !i.catalogId;
      const needsReleaseYear = i.releaseYear === undefined;
      if (needsPoster || needsCreator || needsCatalog || needsReleaseYear) {
        list.push({
          id: i._id,
          status: "library",
          title: i.title,
          type: i.type,
          needsPoster,
          needsCreator,
          needsCatalog,
          needsReleaseYear,
        });
      }
    });
    workspace.currently.forEach((i) => {
      const needsPoster = !i.posterUrl;
      const needsCreator = supportsCreator(i.type) && !i.creator;
      const needsCatalog = !i.catalogId;
      const needsReleaseYear = i.releaseYear === undefined;
      if (needsPoster || needsCreator || needsCatalog || needsReleaseYear) {
        list.push({
          id: i._id,
          status: "currently",
          title: i.title,
          type: i.type,
          needsPoster,
          needsCreator,
          needsCatalog,
          needsReleaseYear,
        });
      }
    });
    workspace.wishlist.forEach((i) => {
      const needsPoster = !i.posterUrl;
      const needsCreator = supportsCreator(i.type) && !i.creator;
      const needsCatalog = !i.catalogId;
      const needsReleaseYear = i.releaseYear === undefined;
      if (needsPoster || needsCreator || needsCatalog || needsReleaseYear) {
        list.push({
          id: i._id,
          status: "wishlist",
          title: i.title,
          type: i.type,
          needsPoster,
          needsCreator,
          needsCatalog,
          needsReleaseYear,
        });
      }
    });
    (workspace.dnf ?? []).forEach((i) => {
      const needsPoster = !i.posterUrl;
      const needsCreator = supportsCreator(i.type) && !i.creator;
      const needsCatalog = !i.catalogId;
      const needsReleaseYear = i.releaseYear === undefined;
      if (needsPoster || needsCreator || needsCatalog || needsReleaseYear) {
        list.push({
          id: i._id,
          status: "dnf",
          title: i.title,
          type: i.type,
          needsPoster,
          needsCreator,
          needsCatalog,
          needsReleaseYear,
        });
      }
    });
    return list;
  }, [workspace]);

  const activeRows: ImportedRow[] = useMemo(() => {
    if (!parsed) return [];
    return includeDnf && parsed.dnfRows.length > 0
      ? [...parsed.rows, ...parsed.dnfRows]
      : parsed.rows;
  }, [parsed, includeDnf]);

  const summary = useMemo(() => summarizeImportRows(activeRows), [activeRows]);

  const { dedupedRows, newRows, existingMatchCount, intraFileDupeCount } = useMemo(() => {
    const seen = new Set<string>();
    const deduped: ImportedRow[] = [];
    const fresh: ImportedRow[] = [];
    let existingMatches = 0;
    let intraDupes = 0;

    for (const row of activeRows) {
      const titleKey = `${row.status}|${row.type}|title:${normalizeTitleKey(row.title)}`;
      const k = row.catalogId ? `${row.status}|${row.type}|catalog:${row.catalogId}` : titleKey;
      if (seen.has(k)) {
        intraDupes++;
        continue;
      }
      seen.add(k);
      deduped.push(row);
      if (existingKeys.has(k) || existingKeys.has(titleKey)) {
        existingMatches++;
      } else {
        fresh.push(row);
      }
    }
    return {
      dedupedRows: deduped,
      newRows: fresh,
      existingMatchCount: existingMatches,
      intraFileDupeCount: intraDupes,
    };
  }, [activeRows, existingKeys]);

  const rowsToSend = useMemo(() => {
    if (importMode === "skip") return newRows;
    return dedupedRows;
  }, [importMode, newRows, dedupedRows]);

  const processFile = useCallback(
    async (file: File, options = genericOptions) => {
      if (isBusy) return;
      setParsing(true);
      setParsed(null);
      setMessage("Reading your export…");
      setCompletedStats(null);
      setActiveBackfillJobId(null);
      setIncludeDnf(false);
      setConfirmedReplace(false);
      setFileName(file.name);
      setSourceFile(file);
      let worker: Worker | undefined;
      try {
        worker = new Worker(new URL("./import.worker.ts", import.meta.url), { type: "module" });
        const parser = worker;
        const result = await new Promise<ParseResult>((resolve, reject) => {
          parser.onmessage = ({ data }) =>
            data.error ? reject(new Error(data.error)) : resolve(data.result);
          parser.onerror = () => reject(new Error("Could not read this export. Try a smaller CSV."));
          parser.postMessage({ file, options });
        });
        setParsed(result);
        setMessage(
          result.rows.length || result.dnfRows.length ? null : "No valid rows found in that file.",
        );
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Could not read that file.");
      } finally {
        worker?.terminate();
        setParsing(false);
      }
    },
    [genericOptions, isBusy],
  );

  const handleGenericOptionChange = (next: GenericImportOptions) => {
    setGenericOptions(next);
    if (sourceFile && parsed?.source === "generic") void processFile(sourceFile, next);
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void processFile(file);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (isBusy) return;
    const file = event.dataTransfer.files?.[0];
    if (file) void processFile(file);
  };

  const enqueueBackfill = async (targets: BackfillTarget[]) => {
    if (targets.length === 0) return null;
    try {
      const jobId = await startBackfillJob({
        targets: targets.map((target) => ({ status: target.status, id: target.id })),
      });
      if (jobId) setActiveBackfillJobId(jobId);
      return jobId;
    } catch (error) {
      console.error("Failed to start background backfill:", error);
      setMessage(
        error instanceof Error
          ? `Could not start background linking: ${error.message}`
          : "Could not start background linking."
      );
      return null;
    }
  };

  const cancelBackfill = async () => {
    if (!backfillJob) return;
    try {
      await cancelBackfillJob({ jobId: backfillJob._id });
    } catch (error) {
      console.error("Failed to cancel background backfill:", error);
      setMessage("Could not stop background linking.");
    }
  };

  const handleImport = async () => {
    if (importMode === "replace" && !confirmedReplace) return;
    if (rowsToSend.length === 0) return;

    setImporting(true);
    setMessage(null);
    setImportProgress({ done: 0, total: rowsToSend.length });

    let totalImported = 0;
    let totalUpdated = 0;
    let totalSkipped =
      importMode === "skip"
        ? existingMatchCount + intraFileDupeCount
        : intraFileDupeCount;
    const collectedBackfill: BackfillTarget[] = [];

    try {
      for (let i = 0; i < rowsToSend.length; i += IMPORT_CHUNK_SIZE) {
        const chunk = rowsToSend.slice(i, i + IMPORT_CHUNK_SIZE);
        const isFirstChunk = i === 0;
        const mode: "add" | "replace" =
          importMode === "replace" && isFirstChunk ? "replace" : "add";
        const duplicateStrategy: "skip" | "update" | "allow" =
          importMode === "replace" ? "skip" : importMode;

        const res = await importRows({
          mode,
          duplicateStrategy,
          rows: chunk,
        });

        totalImported += res.imported;
        totalUpdated += res.updated;
        totalSkipped += res.skipped;
        collectedBackfill.push(...res.backfillTargets);
        setImportProgress({
          done: Math.min(i + chunk.length, rowsToSend.length),
          total: rowsToSend.length,
        });
      }

      const parts: string[] = [];
      if (totalImported > 0) parts.push(`${totalImported} added`);
      if (totalUpdated > 0) parts.push(`${totalUpdated} updated`);
      if (totalSkipped > 0) parts.push(`${totalSkipped} skipped`);
      const backgroundNote =
        collectedBackfill.length > 0
          ? " Adding covers & details in the background."
          : "";
      onToast(`Import complete: ${parts.join(", ") || "0 changes"}.${backgroundNote}`);

      setCompletedStats({
        imported: totalImported,
        updated: totalUpdated,
        skipped: totalSkipped,
      });

      if (collectedBackfill.length === 0) {
        onClose();
      } else {
        await enqueueBackfill(collectedBackfill);
      }
    } catch (error) {
      const baseMsg = error instanceof Error ? error.message : "Import failed.";
      const savedCount = totalImported + totalUpdated;
      if (savedCount > 0) {
        setMessage(
          `${baseMsg} (${totalImported} added${totalUpdated > 0 ? `, ${totalUpdated} updated` : ""} before failure.)`
        );
      } else {
        setMessage(baseMsg);
      }
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const resetImport = () => {
    setParsed(null);
    setSourceFile(null);
    setFileName(null);
    setCompletedStats(null);
    setActiveBackfillJobId(null);
    setMessage(null);
    setIncludeDnf(false);
    setConfirmedReplace(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const backfillPercent = backfillJob
    ? Math.round(
        ((backfillActive || backfillJob.status === "cancelled"
          ? backfillJob.processed
          : backfillJob.enriched) /
          Math.max(1, backfillJob.total)) *
          100
      )
    : 0;
  const backfillUnresolved = backfillJob
    ? Math.max(0, backfillJob.processed - backfillJob.enriched)
    : 0;
  const backfillLabel = !backfillJob
    ? "Getting started…"
    : backfillActive
    ? backfillJob.status === "pending"
      ? "Getting started…"
      : `Finding covers & details: ${backfillJob.processed} / ${backfillJob.total}${backfillJob.currentTitle ? ` · ${backfillJob.currentTitle}` : ""}`
    : backfillJob.status === "cancelled"
    ? `Stopped after ${backfillJob.processed} / ${backfillJob.total} · ${backfillJob.enriched} updated`
    : `Finished ${backfillJob.processed} / ${backfillJob.total} · ${backfillJob.enriched} updated${backfillUnresolved > 0 ? ` · ${backfillUnresolved} still need details` : ""}`;

  const renderBackfillProgress = () => (
    <div className="flex flex-col gap-1">
      <div
        className={`import-progress-bar${
          backfillJob?.status === "done" && backfillUnresolved > 0 ? " is-partial" : ""
        }`}
      >
        <div
          className="progress-fill"
          style={{ width: `${backfillPercent}%` }}
        />
      </div>
      <p className="text-xs opacity-70 truncate">{backfillLabel}</p>
    </div>
  );

  const modalTitle = sourceMeta ? `Import from ${sourceMeta.name}` : "Import Journal";

  return (
    <div className="modal-overlay" onClick={handleClose}>
      <div className="modal-content !max-w-xl" ref={dialogRef} role="dialog" aria-modal="true" aria-label={modalTitle} tabIndex={-1} onClick={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <h2>{modalTitle}</h2>
          <button
            type="button"
            className="icon-close-btn"
            onClick={handleClose}
            disabled={isBusy}
            aria-label="Close"
          >
            {Icons.close}
          </button>
        </div>

        <div className="flex flex-col gap-3">
          {!completedStats && !parsed && (
            <p className="import-modal-lead">
              {sourceMeta
                ? `Drop your ${sourceMeta.shortName === "CSV" ? "CSV or Head & Heart backup" : `${sourceMeta.shortName} export`} below. We’ll skip duplicates, keep your dates and notes, and add covers & details in the background.`
                : "Drop one export file below. We’ll skip duplicates, keep your dates and notes, and add covers & details in the background."}
            </p>
          )}
          {completedStats ? (
            <>
              <div className="import-summary-card">
                <div className="text-sm font-semibold">Import complete</div>
                <p className="text-xs opacity-75 mt-1">
                  {completedStats.imported} added
                  {completedStats.updated > 0 ? ` · ${completedStats.updated} updated` : ""}
                  {completedStats.skipped > 0 ? ` · ${completedStats.skipped} skipped` : ""}
                </p>
              </div>

              {(backfillJob || activeBackfillJobId) && (
                <div className="import-summary-card flex flex-col gap-2.5">
                  <div>
                    <div className="text-sm font-semibold">
                      {backfillActive || !backfillJob
                        ? "Adding covers & details in the background"
                        : backfillJob.status === "cancelled"
                        ? "Background details stopped"
                        : "Covers & details finished"}
                    </div>
                    <p className="text-xs opacity-70 mt-0.5">
                      {backfillActive || !backfillJob
                        ? "We’re matching your imported titles to entries already in Head & Heart first, then fetching anything still missing — like covers, creators, and ratings. You can close this window and keep journaling; this keeps running in the background."
                        : backfillJob.status === "cancelled"
                        ? `Stopped after ${backfillJob.processed} / ${backfillJob.total}. You can reopen this screen to add any remaining details later.`
                        : `${backfillJob.enriched} item${backfillJob.enriched === 1 ? "" : "s"} updated with covers or details.${backfillUnresolved > 0 ? ` ${backfillUnresolved} still need details — you can retry those below.` : ""}`}
                    </p>
                  </div>

                  {renderBackfillProgress()}

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleClose}
                    >
                      View journal
                    </button>
                    {backfillJob?.status === "done" &&
                      backfillUnresolved > 0 &&
                      existingMissingCovers.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void enqueueBackfill(existingMissingCovers)}
                        >
                          Retry missing details ({existingMissingCovers.length})
                        </button>
                      )}
                    {backfillActive && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void cancelBackfill()}
                      >
                        Stop
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={resetImport}
                    >
                      Import another file
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="import-quick-links" aria-label="Direct export links">
                <span className="import-quick-links-label">
                  {sourceMeta?.exportUrl ? `Get your ${sourceMeta.name} export:` : "Get your export file:"}
                </span>
                {quickLinks.map((item, idx) => (
                  <span key={item.label} className="inline-flex items-center gap-1">
                    {idx > 0 && <span aria-hidden="true">·</span>}
                    <a href={item.href} target="_blank" rel="noopener noreferrer">
                      {item.label}
                    </a>
                  </span>
                ))}
                <a
                  href="/import"
                  className="import-quick-links-guide"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenImportGuide();
                  }}
                >
                  Import guide →
                </a>
              </div>

              <div
                className={`import-dropzone ${dragging ? "is-dragging" : ""} ${isBusy ? "opacity-50 pointer-events-none" : ""}`}
                onDragOver={(e) => {
                  if (isBusy) return;
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                onClick={() => {
                  if (!isBusy) fileInputRef.current?.click();
                }}
                role="button"
                tabIndex={isBusy ? -1 : 0}
                onKeyDown={(e) => {
                  if (!isBusy && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv,.zip,application/zip,application/x-zip-compressed"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <div className="text-sm font-semibold">
                  {fileName
                    ? fileName
                    : sourceMeta
                    ? sourceMeta.dropHint
                    : "Drop a CSV or Letterboxd .zip here, or click to browse"}
                </div>
                <div className="import-source-pills">
                  {sourceMeta ? (
                    <span className="import-source-pill">
                      {sourceMeta.name} · {sourceMeta.format}
                    </span>
                  ) : (
                    SUPPORTED_IMPORT_SOURCES.map((label) => (
                      <span key={label} className="import-source-pill">
                        {label}
                      </span>
                    ))
                  )}
                </div>
              </div>

              {parsed && (
                <>
                  <div className="import-summary-card flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-semibold uppercase tracking-wide opacity-80">
                        Detected: {parsed.sourceLabel}
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm !py-0.5 !px-2 text-xs"
                        disabled={importing}
                        onClick={resetImport}
                      >
                        Change file
                      </button>
                    </div>

                    <div className="import-stats-row">
                      <span><strong>{summary.library}</strong> Done</span>
                      {summary.currently > 0 && <span><strong>{summary.currently}</strong> In Progress</span>}
                      {summary.wishlist > 0 && <span><strong>{summary.wishlist}</strong> Wishlist</span>}
                      {summary.dnf > 0 && <span><strong>{summary.dnf}</strong> DNF</span>}
                      {summary.rated > 0 && <span><strong>{summary.rated}</strong> Rated</span>}
                      {summary.withNotes > 0 && <span><strong>{summary.withNotes}</strong> Notes</span>}
                      {summary.withReleaseYears > 0 && <span><strong>{summary.withReleaseYears}</strong> Release years</span>}
                    </div>

                    {parsed.warnings.map((w, idx) => (
                      <p key={idx} className="text-xs opacity-75">
                        • {w}
                      </p>
                    ))}
                  </div>

                  {parsed.source === "generic" && (
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-xs">
                        <span className="block opacity-70 mb-1">Default media type</span>
                        <select
                          className="select w-full text-sm"
                          disabled={importing}
                          value={genericOptions.defaultType}
                          onChange={(e) =>
                            handleGenericOptionChange({
                              ...genericOptions,
                              defaultType: e.target.value as MediaType,
                            })
                          }
                        >
                          {MEDIA_TYPES.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs">
                        <span className="block opacity-70 mb-1">Default status</span>
                        <select
                          className="select w-full text-sm"
                          disabled={importing}
                          value={genericOptions.defaultStatus}
                          onChange={(e) =>
                            handleGenericOptionChange({
                              ...genericOptions,
                              defaultStatus: e.target.value as GenericImportOptions["defaultStatus"],
                            })
                          }
                        >
                          <option value="library">Done</option>
                          <option value="currently">In Progress</option>
                          <option value="wishlist">Wishlist</option>
                          <option value="dnf">Did Not Finish</option>
                        </select>
                      </label>
                    </div>
                  )}

                  {parsed.dnfRows.length > 0 && (
                    <label className="flex gap-2 items-center text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeDnf}
                        disabled={importing}
                        onChange={(e) => setIncludeDnf(e.target.checked)}
                      />
                      Include {parsed.dnfRows.length} &ldquo;Did Not Finish&rdquo; book
                      {parsed.dnfRows.length === 1 ? "" : "s"} in Wishlist (tagged [DNF])
                    </label>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={`btn btn-sm ${importMode === "skip" ? "btn-primary" : "btn-ghost"}`}
                      onClick={() => {
                        setImportMode("skip");
                        setConfirmedReplace(false);
                      }}
                      disabled={importing}
                    >
                      Add new only
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${importMode === "update" ? "btn-primary" : "btn-ghost"}`}
                      onClick={() => {
                        setImportMode("update");
                        setConfirmedReplace(false);
                      }}
                      disabled={importing}
                    >
                      Add &amp; update matches
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${importMode === "replace" ? "btn-danger" : "btn-ghost"}`}
                      onClick={() => setImportMode("replace")}
                      disabled={importing}
                    >
                      Replace everything
                    </button>
                  </div>

                  {rowsToSend.length === 0 && dedupedRows.length > 0 && importMode === "skip" && (
                    <p className="text-xs opacity-80">
                      Everything in this file is already in your journal. Choose{" "}
                      <strong>Add &amp; update matches</strong> to fill in anything missing.
                    </p>
                  )}

                  <p className="text-xs opacity-70">
                    {dedupedRows.length} item{dedupedRows.length === 1 ? "" : "s"} found
                    {intraFileDupeCount > 0
                      ? ` (${intraFileDupeCount} duplicate${intraFileDupeCount === 1 ? "" : "s"} in file collapsed)`
                      : ""}
                    .{" "}
                    {importMode === "skip" &&
                      `${existingMatchCount} existing item${existingMatchCount === 1 ? "" : "s"} will be skipped.`}
                    {importMode === "update" &&
                      `${newRows.length} new will be added and ${existingMatchCount} matching item${existingMatchCount === 1 ? "" : "s"} will be updated with missing ratings, notes, creators, or release years.`}
                    {importMode === "replace" &&
                      "This will erase your journal and unpublish all review links before importing."}
                  </p>

                  {importMode === "replace" && (
                    <label className="flex gap-2 items-center text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmedReplace}
                        disabled={importing}
                        onChange={(event) => setConfirmedReplace(event.target.checked)}
                      />
                      I understand this erases all my existing media.
                    </label>
                  )}

                  {importProgress && (
                    <div className="flex flex-col gap-1">
                      <div className="import-progress-bar">
                        <div
                          className="progress-fill"
                          style={{
                            width: `${Math.round((importProgress.done / Math.max(1, importProgress.total)) * 100)}%`,
                          }}
                        />
                      </div>
                      <p className="text-xs opacity-70">
                        Importing {importProgress.done} / {importProgress.total}…
                      </p>
                    </div>
                  )}

                  <button
                    type="button"
                    className={`btn btn-sm ${importMode === "replace" ? "btn-danger" : "btn-primary"}`}
                    disabled={
                      importing ||
                      rowsToSend.length === 0 ||
                      (importMode === "replace" && !confirmedReplace)
                    }
                    onClick={() => void handleImport()}
                  >
                    {importing
                      ? "Importing…"
                      : importMode === "replace"
                      ? `Erase and import ${rowsToSend.length} items`
                      : importMode === "update"
                      ? `Import & update ${rowsToSend.length} items`
                      : `Import ${rowsToSend.length} new item${rowsToSend.length === 1 ? "" : "s"}`}
                  </button>
                </>
              )}

              {!parsed && (existingMissingCovers.length > 0 || backfillJob) && (
                <div className="import-summary-card flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs opacity-75">
                      {existingMissingCovers.length > 0
                        ? `${existingMissingCovers.length} item${existingMissingCovers.length === 1 ? "" : "s"} in your journal ${existingMissingCovers.length === 1 ? "is" : "are"} missing a cover, creator, release year, or extra details.`
                        : "All items in your journal have covers and details."}
                    </span>
                    {!backfillActive && existingMissingCovers.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void enqueueBackfill(existingMissingCovers)}
                      >
                        Add missing details
                      </button>
                    )}
                    {backfillActive && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => void cancelBackfill()}
                      >
                        Stop
                      </button>
                    )}
                  </div>
                  {backfillJob && renderBackfillProgress()}
                </div>
              )}
            </>
          )}

          {message && <p className="text-sm opacity-75">{message}</p>}
        </div>
      </div>
    </div>
  );
}
