"use client";

import {
  useConvexAuth,
  useMutation,
  useQuery,
  useAction,
} from "convex/react";
import { api } from "../convex/_generated/api";
import { useAuthActions } from "@convex-dev/auth/react";
import {
  Component,
  useState,
  useMemo,
  useEffect,
  useRef,
  useCallback,
  useDeferredValue,
  lazy,
  Suspense,
  type JSX,
  type ReactNode,
} from "react";
import {
  getNormalizedScore,
  type MediaType,
  type CurrentlyItem,
  type SortOption,
  type AppMode,
  type StatusFilter,
  type RatingSystem,
  type UnifiedMedia,
  type WorkspaceData,
} from "./types";

const StatsView = lazy(() => import("./Stats"));
const ExportModal = lazy(() => import("./ExportModal"));
const LandingPage = lazy(() => import("./LandingPage"));
const AboutPage = lazy(() => import("./AboutPage"));

type RoutePath = "/" | "/about";

function readRoutePath(): RoutePath {
  return window.location.pathname.replace(/\/+$/, "") === "/about" ? "/about" : "/";
}

const WORKSPACE_CACHE_KEY = "headandheart_workspace_v3";
const PENDING_RATING_SYSTEM_KEY = "headandheart_pending_rating_system";
const LEGACY_CACHE_KEYS = [
  "headandheart_entries_cache_v2",
  "headandheart_wishlist_cache_v2",
  "headandheart_currently_cache_v2",
  "headandheart_cache_owner_v1",
];

function getCachedWorkspace(): WorkspaceData | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WorkspaceData;
    if (!parsed || !Array.isArray(parsed.library)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function setCachedWorkspace(data: WorkspaceData) {
  try {
    localStorage.setItem(WORKSPACE_CACHE_KEY, JSON.stringify(data));
  } catch {
    /* ignore storage quota errors */
  }
}

function clearAllCaches() {
  [WORKSPACE_CACHE_KEY, PENDING_RATING_SYSTEM_KEY, ...LEGACY_CACHE_KEYS].forEach((k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  });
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
};

const MEDIA_TYPES: { value: MediaType; label: string; icon: JSX.Element }[] = [
  { value: "movie", label: "Movie", icon: Icons.movie },
  { value: "book", label: "Book", icon: Icons.book },
  { value: "tvshow", label: "TV", icon: Icons.tv },
  { value: "videogame", label: "Game", icon: Icons.game },
  { value: "boardgame", label: "Board", icon: Icons.dice },
];

const RATING_SYSTEM_OPTIONS: {
  value: RatingSystem;
  label: string;
  description: string;
  preview: ReactNode;
}[] = [
  {
    value: "head_heart",
    label: "Head & Heart",
    description: "",
    preview: "4.5",
  },
  {
    value: "stars_5",
    label: "5 Stars",
    description: "",
    preview: "★★★★☆",
  },
  {
    value: "score_10",
    label: "Out of 10",
    description: "",
    preview: "8/10",
  },
  {
    value: "thumbs",
    label: "Thumbs",
    description: "",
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
    description: "",
    preview: "✎",
  },
];

type View = "home" | "stats";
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
  return "Wishlist";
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

export default function App() {
  const { isLoading: authLoading, isAuthenticated } = useConvexAuth();
  const [route, setRoute] = useState<RoutePath>(() => readRoutePath());
  const [view, setView] = useState<View>("home");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [theme, toggleTheme] = useTheme();
  const deferredSearchQuery = useDeferredValue(searchQuery);

  const navigate = useCallback((path: RoutePath) => {
    if (window.location.pathname.replace(/\/+$/, "") !== (path === "/" ? "" : path)) {
      window.history.pushState({}, "", path);
    }
    setRoute(path);
    if (path === "/") setView("home");
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(readRoutePath());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    document.title =
      route === "/about"
        ? "About Head & Heart — A Quiet Pocket Media Journal"
        : "Head & Heart — Pocket Media Journal for Movies, Books, TV & Games";
  }, [route]);

  const [cachedWorkspace, setCachedWorkspaceState] = useState<WorkspaceData | null>(() =>
    getCachedWorkspace()
  );

  // Global modals lifted to App so they work from any view (Journal or Stats)
  const [showAddModal, setShowAddModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const liveWorkspace = useQuery(
    api.mediaEntries.getWorkspaceData,
    isAuthenticated ? {} : "skip"
  ) as WorkspaceData | null | undefined;

  const updateUserSettings = useMutation(api.users.updateUserSettings);

  // Sync live workspace into localStorage (stale-while-revalidate)
  useEffect(() => {
    if (liveWorkspace) {
      setCachedWorkspace(liveWorkspace);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate fallback cache from live query
      setCachedWorkspaceState(liveWorkspace);
    }
  }, [liveWorkspace]);

  // Apply pending rating system chosen during sign-up
  useEffect(() => {
    if (!isAuthenticated || !liveWorkspace) return;
    try {
      const pending = localStorage.getItem(PENDING_RATING_SYSTEM_KEY) as RatingSystem | null;
      if (
        pending &&
        ["head_heart", "stars_5", "score_10", "thumbs", "none"].includes(pending)
      ) {
        localStorage.removeItem(PENDING_RATING_SYSTEM_KEY);
        if (pending !== liveWorkspace.settings.ratingSystem) {
          void updateUserSettings({ ratingSystem: pending });
        }
      }
    } catch {
      /* ignore */
    }
  }, [isAuthenticated, liveWorkspace, updateUserSettings]);

  // Auto-dismiss toasts
  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const workspace = liveWorkspace ?? cachedWorkspace;
  const ratingSystem: RatingSystem = workspace?.settings.ratingSystem ?? "head_heart";

  // Show the persistent authenticated shell if signed in OR while auth resolves with a cached snapshot.
  const hasWorkspaceShell = isAuthenticated || (authLoading && cachedWorkspace !== null);
  const showFirstTimeLoading = authLoading && cachedWorkspace === null;
  const showWelcome = !authLoading && !isAuthenticated;
  const isReadOnly = !isAuthenticated;

  const handleOpenAdd = useCallback(() => {
    if (isReadOnly) return;
    if (route !== "/") navigate("/");
    setView("home");
    setShowAddModal(true);
  }, [isReadOnly, route, navigate]);

  return (
    <>
      <Header
        route={route}
        onNavigate={navigate}
        currentView={view}
        onViewChange={(v) => {
          if (route !== "/") navigate("/");
          setView(v);
        }}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        theme={theme}
        onThemeToggle={toggleTheme}
        isEffectivelyAuthenticated={hasWorkspaceShell}
        readOnly={isReadOnly}
        onAddClick={handleOpenAdd}
        onOpenSettings={() => setShowSettings(true)}
        onOpenImport={() => setShowImport(true)}
        onOpenExport={() => setShowExport(true)}
      />

      <main className="app-main">
        {route === "/about" ? (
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
        ) : (
          <>
            {showFirstTimeLoading && (
              <div className="collection-content">
                <LoadingSkeleton />
              </div>
            )}

            {hasWorkspaceShell && (
              view === "home" ? (
                <Content
                  workspace={workspace}
                  statusFilter={statusFilter}
                  onStatusFilterChange={setStatusFilter}
                  searchQuery={deferredSearchQuery}
                  onSearchChange={setSearchQuery}
                  ratingSystem={ratingSystem}
                  readOnly={isReadOnly}
                  showAddModal={showAddModal}
                  onOpenAddModal={() => setShowAddModal(true)}
                  onCloseAddModal={() => setShowAddModal(false)}
                  onToast={setToast}
                />
              ) : (
                <div className="collection-content">
                  <ViewErrorBoundary>
                    <Suspense fallback={<StatsLoadingSkeleton />}>
                      {workspace ? (
                        <StatsView
                          entries={workspace.library}
                          ratingSystem={ratingSystem}
                          onBack={() => setView("home")}
                        />
                      ) : (
                        <StatsLoadingSkeleton />
                      )}
                    </Suspense>
                  </ViewErrorBoundary>
                </div>
              )
            )}

            {showWelcome && (
              <ViewErrorBoundary>
                <Suspense fallback={<div className="collection-content"><LoadingSkeleton /></div>}>
                  <LandingPage
                    authCard={<SignInForm />}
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
      {hasWorkspaceShell && route === "/" && (
        <nav className="mobile-bottom-nav md:hidden" aria-label="Primary navigation">
          <button
            className={view === "home" ? "active" : ""}
            onClick={() => setView("home")}
          >
            {Icons.home}
            <span>Journal</span>
          </button>
          <button
            className="mobile-log-btn"
            onClick={handleOpenAdd}
            disabled={isReadOnly}
          >
            {Icons.plus}
            <span>Log</span>
          </button>
          <button
            className={view === "stats" ? "active" : ""}
            onClick={() => setView("stats")}
          >
            {Icons.chart}
            <span>Stats</span>
          </button>
          <button
            onClick={() => setShowSettings(true)}
            disabled={isReadOnly}
          >
            {Icons.settings}
            <span>Settings</span>
          </button>
        </nav>
      )}

      {!isReadOnly && showSettings && (
        <SettingsModal
          ratingSystem={ratingSystem}
          theme={theme}
          onThemeToggle={toggleTheme}
          onOpenImport={() => { setShowSettings(false); setShowImport(true); }}
          onOpenExport={() => { setShowSettings(false); setShowExport(true); }}
          onClose={() => setShowSettings(false)}
          onToast={setToast}
        />
      )}

      {!isReadOnly && showImport && (
        <ImportModal
          workspace={workspace}
          onClose={() => setShowImport(false)}
          onToast={setToast}
        />
      )}

      {!isReadOnly && showExport && (
        <Suspense fallback={null}>
          <ExportModal onClose={() => setShowExport(false)} />
        </Suspense>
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
  theme,
  onThemeToggle,
  isEffectivelyAuthenticated,
  readOnly,
  onAddClick,
  onOpenSettings,
  onOpenImport,
  onOpenExport,
}: {
  route: RoutePath;
  onNavigate: (path: RoutePath) => void;
  currentView: View;
  onViewChange: (v: View) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  theme: Theme;
  onThemeToggle: () => void;
  isEffectivelyAuthenticated: boolean;
  readOnly: boolean;
  onAddClick: () => void;
  onOpenSettings: () => void;
  onOpenImport: () => void;
  onOpenExport: () => void;
}) {
  const { signOut } = useAuthActions();
  const [menuOpen, setMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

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
          <span className="logo-icon">{Icons.heart}</span>
          <span>HeadandHeart</span>
        </button>

        {isEffectivelyAuthenticated && route === "/" && currentView === "home" && (
          <div className="header-search hidden md:flex">
            <span className="search-icon" aria-hidden="true">{Icons.search}</span>
            <input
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
        )}

        {!isEffectivelyAuthenticated && (
          <nav className="header-actions" aria-label="Public navigation">
            <a
              href="/about"
              className={`header-nav-link ${route === "/about" ? "active" : ""}`}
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
                if (route !== "/") {
                  onNavigate("/");
                  setTimeout(() => {
                    document.getElementById("auth-card")?.scrollIntoView({ behavior: "smooth", block: "center" });
                  }, 120);
                } else {
                  document.getElementById("auth-card")?.scrollIntoView({ behavior: "smooth", block: "center" });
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
                className="btn btn-primary btn-sm hidden md:inline-flex"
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
                className="menu-btn"
                aria-label="Menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((o) => !o)}
              >
                {menuOpen ? Icons.close : Icons.menu}
              </button>

              {menuOpen && (
                <div className="dropdown-menu" role="menu">
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => { onViewChange("home"); setMenuOpen(false); }}
                  >
                    {Icons.home}
                    <span>Journal</span>
                  </button>
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => { onViewChange("stats"); setMenuOpen(false); }}
                  >
                    {Icons.chart}
                    <span>Stats</span>
                  </button>
                  {!readOnly && (
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => { onOpenSettings(); setMenuOpen(false); }}
                    >
                      {Icons.settings}
                      <span>Settings</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => { onNavigate("/about"); setMenuOpen(false); }}
                  >
                    <span className="dropdown-glyph" aria-hidden="true">?</span>
                    <span>About</span>
                  </button>
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => { onThemeToggle(); setMenuOpen(false); }}
                  >
                    <span className="dropdown-glyph" aria-hidden="true">
                      {theme === "light" ? "☾" : "☀"}
                    </span>
                    <span>{theme === "light" ? "Dark mode" : "Light mode"}</span>
                  </button>
                  {!readOnly && (
                    <>
                      <div className="dropdown-divider" />
                      <button
                        type="button"
                        className="dropdown-item"
                        onClick={() => { onOpenImport(); setMenuOpen(false); }}
                      >
                        {Icons.upload}
                        <span>Import CSV</span>
                      </button>
                      <button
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
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      clearAllCaches();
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
      {isEffectivelyAuthenticated && route === "/" && currentView === "home" && (
        <div className="header-search header-search-mobile flex md:hidden">
          <span className="search-icon" aria-hidden="true">{Icons.search}</span>
          <input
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

function SignInForm() {
  const { signIn } = useAuthActions();
  const [flow, setFlow] = useState<"signIn" | "signUp">("signIn");
  const [selectedSystem, setSelectedSystem] = useState<RatingSystem>("head_heart");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  return (
    <div className="page-sheet w-full max-w-sm">
      <h2 className="text-2xl mb-4 text-center">
        {flow === "signIn" ? "Sign in" : "Create your journal"}
      </h2>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setLoading(true);
          setError(null);
          if (flow === "signUp") {
            try {
              localStorage.setItem(PENDING_RATING_SYSTEM_KEY, selectedSystem);
            } catch {
              /* ignore */
            }
          }
          const formData = new FormData(e.target as HTMLFormElement);
          formData.set("flow", flow);
          void signIn("password", formData)
            .catch((err: Error) => {
              const msg = err.message;
              if (msg === "InvalidAccountId" || msg.includes("Invalid credentials")) {
                setError("No account found with that email.");
              } else if (msg === "InvalidSecret") {
                setError("Incorrect password.");
              } else if (msg === "TooManyFailedAttempts") {
                setError("Too many attempts. Please try again later.");
              } else {
                setError(msg);
              }
            })
            .finally(() => setLoading(false));
        }}
      >
        <input className="input" type="email" name="email" placeholder="Email" required />
        <input className="input" type="password" name="password" placeholder="Password" required />

        {flow === "signUp" && (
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
        )}

        <button className="btn btn-primary mt-1" type="submit" disabled={loading}>
          {loading ? "..." : flow === "signIn" ? "Sign in" : "Start journal"}
        </button>

        <div className="text-center text-sm mt-1">
          <span className="opacity-65">
            {flow === "signIn" ? "No account? " : "Already have one? "}
          </span>
          <button
            type="button"
            className="underline cursor-pointer bg-transparent border-0 text-inherit"
            onClick={() => {
              setFlow(flow === "signIn" ? "signUp" : "signIn");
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

function Content({
  workspace,
  statusFilter,
  onStatusFilterChange,
  searchQuery,
  onSearchChange,
  ratingSystem,
  readOnly,
  showAddModal,
  onOpenAddModal,
  onCloseAddModal,
  onToast,
}: {
  workspace: WorkspaceData | null;
  statusFilter: StatusFilter;
  onStatusFilterChange: (f: StatusFilter) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  ratingSystem: RatingSystem;
  readOnly: boolean;
  showAddModal: boolean;
  onOpenAddModal: () => void;
  onCloseAddModal: () => void;
  onToast: (msg: string) => void;
}) {
  const [typeFilter, setTypeFilter] = useState<MediaType | "all">("all");
  const [sortOption, setSortOption] = useState<SortOption>("dateNewest");
  const [headWeight, setHeadWeight] = useState(50);
  const [editingItem, setEditingItem] = useState<UnifiedMedia | null>(null);
  const [inspectingItem, setInspectingItem] = useState<UnifiedMedia | null>(null);
  const [completingItem, setCompletingItem] = useState<CurrentlyItem | null>(null);

  const counts = useMemo(() => {
    const matchesType = (t: MediaType) => typeFilter === "all" || t === typeFilter;
    const library = (workspace?.library ?? []).filter((i) => matchesType(i.type)).length;
    const currently = (workspace?.currently ?? []).filter((i) => matchesType(i.type)).length;
    const wishlist = (workspace?.wishlist ?? []).filter((i) => matchesType(i.type)).length;
    return {
      all: library + currently + wishlist,
      library,
      currently,
      wishlist,
    };
  }, [workspace, typeFilter]);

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
    ];
  }, [workspace]);

  const hasHeadHeartEntries = useMemo(
    () => (workspace?.library ?? []).some((e) => e.headRating != null && e.heartRating != null),
    [workspace]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = allUnified;

    if (statusFilter !== "all") {
      list = list.filter((item) => item.status === statusFilter);
    }
    if (typeFilter !== "all") {
      list = list.filter((item) => item.type === typeFilter);
    }
    if (q) {
      list = list.filter((item) => {
        const typeInfo = MEDIA_TYPES.find((t) => t.value === item.type);
        return (
          item.title.toLowerCase().includes(q) ||
          item.creator?.toLowerCase().includes(q) ||
          item.notes?.toLowerCase().includes(q) ||
          typeInfo?.label.toLowerCase().includes(q)
        );
      });
    }

    const sorted = [...list];
    switch (sortOption) {
      case "dateNewest":
        sorted.sort((a, b) => b.activityDate - a.activityDate);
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
      case "rating":
      case "ratingAscending": {
        const dir = sortOption === "rating" ? -1 : 1;
        sorted.sort((a, b) => {
          const scoreA = a.status === "library" ? getNormalizedScore(a, headWeight) : null;
          const scoreB = b.status === "library" ? getNormalizedScore(b, headWeight) : null;
          if (scoreA === null && scoreB === null) return b.activityDate - a.activityDate;
          if (scoreA === null) return 1;
          if (scoreB === null) return -1;
          return (scoreA - scoreB) * dir;
        });
        break;
      }
    }
    return sorted;
  }, [allUnified, statusFilter, typeFilter, searchQuery, sortOption, headWeight]);

  // Global keyboard shortcuts: '/' or 'f' focuses search, 'n' opens quick log
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName ?? "";
      const isInput = ["INPUT", "TEXTAREA", "SELECT"].includes(tag);
      const modalOpen = Boolean(document.querySelector(".modal-overlay"));
      const key = e.key.toLowerCase();

      if ((key === "/" || key === "f") && !modalOpen && !isInput && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const searchInput = document.querySelector<HTMLInputElement>("header .search-input");
        if (searchInput) {
          e.preventDefault();
          searchInput.focus();
          searchInput.select();
        }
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
  }, [readOnly, onOpenAddModal]);

  const showRatingSort =
    (statusFilter === "all" || statusFilter === "library") && ratingSystem !== "none";
  const isSortingByRating = sortOption === "rating" || sortOption === "ratingAscending";

  const defaultAddStatus: AppMode = statusFilter === "all" ? "library" : statusFilter;

  return (
    <div className="collection-content flex flex-col gap-3">
      {/* Status filter pills + controls */}
      <div className="journal-controls">
        <div className="status-pills" role="tablist" aria-label="Filter by status">
          {(["all", "library", "currently", "wishlist"] as StatusFilter[]).map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={statusFilter === s}
              className={`status-pill status-pill-${s} ${statusFilter === s ? "active" : ""}`}
              onClick={() => onStatusFilterChange(s)}
            >
              <span>{statusLabel(s)}</span>
              <span className="pill-count">{counts[s]}</span>
            </button>
          ))}
        </div>

        <div className="control-selects">
          <select
            className="select select-compact"
            aria-label="Filter by media type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as MediaType | "all")}
          >
            <option value="all">All media</option>
            {MEDIA_TYPES.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>

          <select
            className="select select-compact"
            aria-label="Sort entries"
            value={sortOption}
            onChange={(e) => setSortOption(e.target.value as SortOption)}
          >
            <option value="dateNewest">Newest</option>
            <option value="dateOldest">Oldest</option>
            <option value="alphaAZ">A–Z</option>
            <option value="alphaZA">Z–A</option>
            {showRatingSort && <option value="rating">Highest rated</option>}
            {showRatingSort && <option value="ratingAscending">Lowest rated</option>}
          </select>
        </div>

        {isSortingByRating && hasHeadHeartEntries && (
          <div className="weight-slider w-full justify-center">
            <span style={{ color: "var(--color-secondary)" }}>Head {headWeight}%</span>
            <input
              type="range"
              min="0"
              max="100"
              value={headWeight}
              onChange={(e) => setHeadWeight(Number(e.target.value))}
              className="slider"
              aria-label="Head versus heart weighting"
            />
            <span style={{ color: "var(--color-primary)" }}>{100 - headWeight}% Heart</span>
          </div>
        )}
      </div>

      {/* Unified Add / Edit / Complete modals */}
      {!readOnly && showAddModal && (
        <MediaModal
          initialStatus={defaultAddStatus}
          initialType={typeFilter === "all" ? undefined : typeFilter}
          ratingSystem={ratingSystem}
          onClose={onCloseAddModal}
          onSuccess={onToast}
        />
      )}

      {!readOnly && editingItem && (
        <MediaModal
          existing={editingItem}
          ratingSystem={ratingSystem}
          onClose={() => setEditingItem(null)}
          onSuccess={onToast}
        />
      )}

      {inspectingItem && (
        <MediaDetailModal
          item={inspectingItem}
          readOnly={readOnly}
          onClose={() => setInspectingItem(null)}
          onEdit={() => {
            const target = inspectingItem;
            setInspectingItem(null);
            setEditingItem(target);
          }}
          onComplete={
            inspectingItem.status === "currently"
              ? () => {
                  const target = inspectingItem;
                  setInspectingItem(null);
                  setCompletingItem(target);
                }
              : undefined
          }
          onToast={onToast}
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

      {/* Journal list */}
      {!workspace ? (
        <LoadingSkeleton />
      ) : filteredItems.length === 0 ? (
        <div className="empty-state">
          <p className="empty-line">
            {searchQuery.trim()
              ? "No matches in this view."
              : statusFilter === "all"
              ? "Your journal is empty."
              : statusFilter === "library"
              ? "Nothing finished yet."
              : statusFilter === "currently"
              ? "Nothing in progress."
              : "Your wishlist is empty."}
          </p>
          <p className="empty-sub">
            {searchQuery.trim()
              ? statusFilter !== "all"
                ? "Try searching across All statuses."
                : "Try a different title or clear the filter."
              : typeFilter !== "all"
              ? "Try another media type or clear the filter."
              : "Jot down something you watched, read, or played."}
          </p>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            {searchQuery.trim() && statusFilter !== "all" && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onStatusFilterChange("all")}
              >
                Search All
              </button>
            )}
            {searchQuery.trim() && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onSearchChange("")}
              >
                Clear search
              </button>
            )}
            {typeFilter !== "all" && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setTypeFilter("all")}
              >
                All media
              </button>
            )}
            {!readOnly && !searchQuery.trim() && typeFilter === "all" && (
              <button type="button" className="btn btn-primary btn-sm" onClick={onOpenAddModal}>
                {Icons.plus} Log something
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="journal-page">
          {filteredItems.map((item) => (
            <MediaCard
              key={`${item.status}-${item._id}`}
              item={item}
              showStatusBadge={statusFilter === "all"}
              headWeight={isSortingByRating ? headWeight : 50}
              onInspect={() => setInspectingItem(item)}
              onComplete={
                item.status === "currently" ? () => setCompletingItem(item) : undefined
              }
              onToast={onToast}
              readOnly={readOnly}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function RatingBadge({
  entry,
  headWeight = 50,
}: {
  entry: UnifiedMedia & { status: "library" };
  headWeight?: number;
}) {
  const normalizedScore = getNormalizedScore(entry, headWeight);
  if (normalizedScore === null) return null;
  const effectiveSystem =
    entry.ratingSystem ??
    (entry.headRating != null && entry.heartRating != null ? "head_heart" : undefined);

  if (effectiveSystem === "stars_5" && entry.rating != null) {
    const filled = Math.round(entry.rating);
    return (
      <span
        className="card-rating card-rating-stars"
        style={getRatingColorVars(normalizedScore)}
        title={`${entry.rating} / 5`}
      >
        {"★".repeat(filled)}
        <span className="opacity-30">{"★".repeat(Math.max(0, 5 - filled))}</span>
      </span>
    );
  }
  if (effectiveSystem === "score_10" && entry.rating != null) {
    return (
      <span className="card-rating" style={getRatingColorVars(normalizedScore)}>
        {entry.rating}
        <span className="card-rating-denom">/10</span>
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

function getCurrentlyProgress(currently: (UnifiedMedia & { status: "currently" }) | null) {
  if (!currently) return { isSeasonEpisodeTracked: false, progressPct: 0, progressLabel: "" };
  const isSeasonEpisodeTracked = Boolean(
    currently.type === "tvshow" &&
      (currently.currentSeason != null || currently.currentEpisode != null)
  );
  const isBookTracked = Boolean(
    currently.type === "book" && currently.totalPages != null && currently.totalPages > 0
  );
  const isTVTracked = Boolean(
    currently.type === "tvshow" && currently.totalEpisodes != null && currently.totalEpisodes > 0
  );
  const progressPct = isBookTracked
    ? Math.min(100, Math.round((currently.progress / (currently.totalPages || 1)) * 100))
    : isTVTracked
    ? Math.min(100, Math.round((currently.progress / (currently.totalEpisodes || 1)) * 100))
    : currently.progress;
  const progressLabel = isBookTracked
    ? `p. ${currently.progress} / ${currently.totalPages}`
    : isSeasonEpisodeTracked
    ? `S${currently.currentSeason ?? 1} E${currently.currentEpisode ?? currently.progress}`
    : isTVTracked
    ? `Ep ${currently.progress} / ${currently.totalEpisodes}`
    : `${currently.progress}%`;
  return { isSeasonEpisodeTracked, progressPct, progressLabel };
}

function MediaCard({
  item,
  showStatusBadge,
  headWeight = 50,
  onInspect,
  onComplete,
  onToast,
  readOnly,
}: {
  item: UnifiedMedia;
  showStatusBadge: boolean;
  headWeight?: number;
  onInspect: () => void;
  onComplete?: () => void;
  onToast?: (message: string) => void;
  readOnly?: boolean;
}) {
  const promoteToCurrently = useMutation(api.currently.promoteToCurrently);

  const [busy, setBusy] = useState(false);

  const entry = item.status === "library" ? item : null;
  const wishlist = item.status === "wishlist" ? item : null;
  const currently = item.status === "currently" ? item : null;
  const typeInfo = MEDIA_TYPES.find((t) => t.value === item.type);

  const effectiveSystem = entry
    ? entry.ratingSystem ??
      (entry.headRating != null && entry.heartRating != null ? "head_heart" : undefined)
    : undefined;

  const { isSeasonEpisodeTracked, progressPct, progressLabel } = getCurrentlyProgress(currently);

  const handleStart = async () => {
    if (!wishlist) return;
    setBusy(true);
    try {
      await promoteToCurrently({ wishlistItemId: wishlist._id });
      onToast?.("Moved to In Progress.");
    } catch (error) {
      console.error("Failed to start item:", error);
    } finally {
      setBusy(false);
    }
  };

  const hasQuickTransition = !readOnly && (Boolean(wishlist) || Boolean(currently && onComplete));

  return (
    <article
      className={`journal-entry type-${item.type}`}
      onClick={onInspect}
    >
      <div className="entry-layout">
        {item.posterUrl && (
          <img
            src={item.posterUrl}
            alt=""
            className="entry-poster"
            loading="lazy"
            decoding="async"
          />
        )}

        <div className="entry-body">
          {/* Row 1: Big Title (+ rating badge if rated) */}
          <div className="entry-title-row">
            <h3 className="entry-title">{item.title}</h3>
            {entry && <RatingBadge entry={entry} headWeight={headWeight} />}
          </div>

          {/* Status tag & 1-click transition: top-right on desktop, below card content on mobile */}
          {(showStatusBadge || hasQuickTransition) && (
            <div className="entry-controls" onClick={(e) => e.stopPropagation()}>
              {showStatusBadge && (
                <span className={`status-tag status-tag-${item.status}`}>
                  {statusLabel(item.status)}
                </span>
              )}
              {hasQuickTransition && (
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
                      onClick={onComplete}
                    >
                      {Icons.check}
                      <span>Finish</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Row 2: Media Type · Creator (if set) · Date (+ Head/Heart breakdown if applicable) */}
          <div className="entry-meta">
            <span className="meta-type">
              {typeInfo?.icon}
              <span>{typeInfo?.label}</span>
            </span>
            {item.creator && (
              <>
                <span className="meta-dot" aria-hidden="true">·</span>
                <span className="meta-creator">{item.creator}</span>
              </>
            )}
            <span className="meta-dot" aria-hidden="true">·</span>
            <span className="meta-date" title={formatRelativeDate(item.activityDate)}>
              {formatShortDate(item.activityDate)}
            </span>
            <span className="meta-rel">({formatRelativeDate(item.activityDate)})</span>
            {entry && effectiveSystem === "head_heart" && entry.headRating != null && entry.heartRating != null && (
              <>
                <span className="meta-dot" aria-hidden="true">·</span>
                <span className="meta-hh">
                  Head {entry.headRating} · Heart {entry.heartRating}
                </span>
              </>
            )}
          </div>

          {/* In Progress bar */}
          {currently && (
            <div className="entry-progress">
              {!isSeasonEpisodeTracked && (
                <div className="progress-bar">
                  <div className="progress-fill" style={{ width: `${progressPct}%` }} />
                </div>
              )}
              <span className="progress-text">{progressLabel}</span>
            </div>
          )}

          {/* Review / Note */}
          {item.notes && (
            <p className="entry-note">{item.notes}</p>
          )}
        </div>
      </div>
    </article>
  );
}

/** Detail modal opened when clicking a card — preserves list scroll position on close. */
function MediaDetailModal({
  item,
  readOnly,
  onClose,
  onEdit,
  onComplete,
  onToast,
}: {
  item: UnifiedMedia;
  readOnly?: boolean;
  onClose: () => void;
  onEdit: () => void;
  onComplete?: () => void;
  onToast?: (message: string) => void;
}) {
  const deleteEntry = useMutation(api.mediaEntries.deleteMediaEntry);
  const deleteWishlistItem = useMutation(api.wishlist.deleteWishlistItem);
  const deleteCurrentlyItem = useMutation(api.currently.deleteCurrentlyItem);
  const promoteToCurrently = useMutation(api.currently.promoteToCurrently);
  const getGlobalRating = useAction(api.lookup.getGlobalRating);

  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [globalRating, setGlobalRating] = useState<{
    rating: number | null;
    votes: number | null;
    source: string;
  } | null>(null);
  const [loadingGlobal, setLoadingGlobal] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const requestClose = useCallback(() => {
    if (closing) return;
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
  const typeInfo = MEDIA_TYPES.find((t) => t.value === item.type);
  const normalizedScore = entry ? getNormalizedScore(entry) : null;
  const effectiveSystem = entry
    ? entry.ratingSystem ??
      (entry.headRating != null && entry.heartRating != null ? "head_heart" : undefined)
    : undefined;
  const { isSeasonEpisodeTracked, progressPct, progressLabel } = getCurrentlyProgress(currently);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [requestClose]);

  useEffect(() => {
    if (!entry || normalizedScore === null || !["movie", "tvshow", "book"].includes(entry.type)) {
      return;
    }
    let cancelled = false;
    setLoadingGlobal(true);
    getGlobalRating({ title: entry.title, type: entry.type })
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
  }, [entry, normalizedScore, getGlobalRating]);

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

  const handleDelete = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (entry) await deleteEntry({ id: entry._id });
      else if (wishlist) await deleteWishlistItem({ id: wishlist._id });
      else if (currently) await deleteCurrentlyItem({ id: currently._id });
      onToast?.("Deleted.");
      onClose();
    } catch (error) {
      console.error("Failed to delete item:", error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`modal-overlay ${closing ? "is-closing" : ""}`} onClick={requestClose}>
      <div className="modal-content detail-modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`status-tag status-tag-${item.status}`}>
              {statusLabel(item.status)}
            </span>
            {entry && <RatingBadge entry={entry} />}
          </div>
          <button type="button" className="icon-close-btn" onClick={requestClose} aria-label="Close">
            {Icons.close}
          </button>
        </div>

        <div className="detail-body" onClick={requestClose}>
          <div className="detail-head">
            {item.posterUrl && (
              <img src={item.posterUrl} alt="" className="detail-poster" />
            )}
            <div className="min-w-0 flex-1">
              <h2 className="detail-title">{item.title}</h2>
              <div className={`entry-meta type-${item.type}`}>
                <span className="meta-type">
                  {typeInfo?.icon}
                  <span>{typeInfo?.label}</span>
                </span>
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
                    ? "Finished"
                    : item.status === "currently"
                    ? "Started"
                    : "Added"}{" "}
                  {formatShortDate(item.activityDate)} ({formatRelativeDate(item.activityDate)})
                </span>
                {entry && effectiveSystem === "head_heart" && entry.headRating != null && entry.heartRating != null && (
                  <span>Head {entry.headRating}/5 · Heart {entry.heartRating}/5</span>
                )}
              </div>
            </div>
          </div>

          {currently && (
            <div className="entry-progress mt-3">
              {!isSeasonEpisodeTracked && (
                <div className="progress-bar">
                  <div className="progress-fill" style={{ width: `${progressPct}%` }} />
                </div>
              )}
              <span className="progress-text">{progressLabel}</span>
            </div>
          )}

          {item.notes ? (
            <p className={`detail-note type-${item.type}`}>{item.notes}</p>
          ) : (
            <p className="text-sm opacity-50 mt-3 mb-0">No notes yet.</p>
          )}

          {entry && normalizedScore !== null && ["movie", "tvshow", "book"].includes(entry.type) && (
            <div className="entry-expanded-meta">
              {globalRating?.rating != null ? (
                <div className="world-compare">
                  <span className="opacity-65">{globalRating.source}:</span>
                  <strong>{globalRating.rating}/5</strong>
                  {globalRating.votes != null && (
                    <span className="opacity-45 text-xs">
                      ({globalRating.votes.toLocaleString()})
                    </span>
                  )}
                  <span className="ml-auto opacity-75">
                    {normalizedScore - globalRating.rating > 0 ? "+" : ""}
                    {(normalizedScore - globalRating.rating).toFixed(1)} vs world
                  </span>
                </div>
              ) : loadingGlobal ? (
                <div className="text-xs opacity-50">Checking global rating…</div>
              ) : null}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 mt-4 pt-3 border-t flex-wrap" style={{ borderColor: "var(--app-rule)" }}>
          {!readOnly ? (
            confirmDelete ? (
              <div className="flex items-center gap-2">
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
                className="btn btn-ghost btn-sm"
                onClick={() => setConfirmDelete(true)}
                aria-label={`Delete ${item.title}`}
              >
                {Icons.trash}
                <span>Delete</span>
              </button>
            )
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            {!readOnly && wishlist && (
              <button
                type="button"
                className="btn btn-accent btn-sm"
                onClick={() => void handleStart()}
                disabled={busy}
              >
                {Icons.play}
                <span>Start</span>
              </button>
            )}
            {!readOnly && currently && onComplete && (
              <button type="button" className="btn btn-accent btn-sm" onClick={onComplete}>
                {Icons.check}
                <span>Finish</span>
              </button>
            )}
            {!readOnly && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onEdit}>
                {Icons.edit}
                <span>Edit</span>
              </button>
            )}
            <button type="button" className="btn btn-primary btn-sm" onClick={requestClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

type SearchPickResult = {
  title: string;
  year?: string;
  poster?: string;
  creator?: string;
  tmdbId?: number;
  type: MediaType;
};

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
  const [results, setResults] = useState<SearchPickResult[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const previousTypeRef = useRef(type);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const doSearch = useCallback(
    (q: string, searchType = type) => {
      if (q.length < 2) {
        setResults([]);
        setOpen(false);
        setSearched(false);
        return;
      }
      setLoading(true);
      setSearched(false);
      searchMedia({ query: q, type: searchType })
        .then((r) => {
          setResults(r);
          setSearched(true);
          setOpen(r.length > 0);
        })
        .catch(() => {
          setResults([]);
          setSearched(true);
          setOpen(false);
        })
        .finally(() => setLoading(false));
    },
    [searchMedia, type]
  );

  useEffect(() => {
    if (previousTypeRef.current === type) return;
    previousTypeRef.current = type;
    if (value.length < 2) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => doSearch(value, type), 200);
  }, [type, value, doSearch]);

  const handleInputChange = (q: string) => {
    onChange(q);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => doSearch(q), 380);
  };

  return (
    <div className="autocomplete-wrapper" ref={wrapperRef}>
      <input
        className="input w-full"
        type="text"
        value={value}
        onChange={(e) => handleInputChange(e.target.value)}
        placeholder={`Title of ${MEDIA_TYPES.find((item) => item.value === type)?.label.toLowerCase() ?? "title"}…`}
        autoFocus={autoFocus}
      />
      {loading && <div className="text-xs opacity-50 mt-1">Searching…</div>}
      {searched && !loading && results.length === 0 && value.length >= 2 && (
        <div className="text-xs opacity-50 mt-1">No lookup matches — you can still save it as typed.</div>
      )}
      {open && results.length > 0 && (
        <div className="autocomplete-dropdown">
          {results.map((r, i) => (
            <div
              key={i}
              className="autocomplete-item"
              onClick={() => {
                onChange(r.title);
                onPick?.(r);
                setOpen(false);
                setSearched(false);
              }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {r.poster && (
                  <img
                    src={r.poster}
                    alt=""
                    className="w-7 h-10 rounded object-cover shrink-0"
                    style={{ background: "var(--tape)" }}
                  />
                )}
                <div className="min-w-0">
                  <div className="truncate font-medium">{r.title}</div>
                  <div className="text-xs opacity-55 truncate">
                    {r.creator ? `${r.creator} · ` : ""}
                    {r.year ? `${r.year} · ` : ""}
                    {MEDIA_TYPES.find((m) => m.value === r.type)?.label}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Unified Add / Edit modal supporting all three statuses and any rating system (optional). */
function MediaModal({
  existing,
  initialStatus = "library",
  initialType,
  ratingSystem,
  onClose,
  onSuccess,
}: {
  existing?: UnifiedMedia;
  initialStatus?: AppMode;
  initialType?: MediaType;
  ratingSystem: RatingSystem;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}) {
  const addEntry = useMutation(api.mediaEntries.addMediaEntry);
  const updateEntry = useMutation(api.mediaEntries.updateMediaEntry);
  const addCurrently = useMutation(api.currently.addCurrentlyItem);
  const updateCurrently = useMutation(api.currently.updateCurrentlyItem);
  const bulkAddCurrently = useMutation(api.currently.bulkAddCurrentlyItems);
  const addWishlist = useMutation(api.wishlist.addWishlistItem);
  const updateWishlist = useMutation(api.wishlist.updateWishlistItem);
  const bulkAddWishlist = useMutation(api.wishlist.bulkAddWishlistItems);
  const moveItemStatus = useMutation(api.mediaEntries.moveItemStatus);
  const getMediaCreator = useAction(api.lookup.getMediaCreator);

  const isEditing = Boolean(existing);
  const existingEntry = existing?.status === "library" ? existing : undefined;
  const existingCurrently = existing?.status === "currently" ? existing : undefined;

  const [status, setStatus] = useState<AppMode>(() => {
    if (existing) return existing.status;
    try {
      const remembered = localStorage.getItem("headandheart_last_status") as AppMode | null;
      if (remembered && ["library", "currently", "wishlist"].includes(remembered)) return remembered;
    } catch {
      /* ignore */
    }
    return initialStatus;
  });
  const [title, setTitle] = useState(existing?.title ?? "");
  const [creator, setCreator] = useState(existing?.creator ?? "");
  const [loadingCreator, setLoadingCreator] = useState(false);
  const [type, setType] = useState<MediaType>(() => {
    if (existing) return existing.type;
    try {
      const remembered = localStorage.getItem("headandheart_last_media_type") as MediaType | null;
      if (remembered && MEDIA_TYPES.some((m) => m.value === remembered)) return remembered;
    } catch {
      /* ignore */
    }
    return initialType ?? "movie";
  });
  const [dateStr, setDateStr] = useState(() => {
    const ts = existing?.activityDate ?? Date.now();
    return new Date(ts).toISOString().split("T")[0];
  });
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [posterUrl, setPosterUrl] = useState(existing?.posterUrl);

  // Rating state — optional on every entry
  const activeRatingSystem: RatingSystem =
    existingEntry?.ratingSystem ??
    (existingEntry && existingEntry.headRating != null && existingEntry.heartRating != null
      ? "head_heart"
      : ratingSystem);

  const [hasRating, setHasRating] = useState<boolean>(() => {
    if (!existingEntry) return false;
    return (
      (existingEntry.headRating != null && existingEntry.heartRating != null) ||
      existingEntry.rating != null
    );
  });
  const [headRating, setHeadRating] = useState<number>(existingEntry?.headRating ?? 3);
  const [heartRating, setHeartRating] = useState<number>(existingEntry?.heartRating ?? 3);
  const [simpleRating, setSimpleRating] = useState<number>(
    existingEntry?.rating ?? (activeRatingSystem === "score_10" ? 7 : activeRatingSystem === "thumbs" ? 1 : 4)
  );

  // Progress state for In Progress
  const [progress, setProgress] = useState(existingCurrently?.progress ?? 0);
  const [totalPages, setTotalPages] = useState(existingCurrently?.totalPages ?? 0);
  const [totalEpisodes, setTotalEpisodes] = useState(existingCurrently?.totalEpisodes ?? 0);
  const [currentSeason, setCurrentSeason] = useState(existingCurrently?.currentSeason ?? 0);
  const [currentEpisode, setCurrentEpisode] = useState(existingCurrently?.currentEpisode ?? 0);
  const [useSeasonEpisode, setUseSeasonEpisode] = useState(() => {
    if (existingCurrently) {
      return existingCurrently.currentSeason != null || existingCurrently.currentEpisode != null;
    }
    try {
      return localStorage.getItem("headandheart_last_tv_season_ep") === "1";
    } catch {
      return false;
    }
  });

  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [loading, setLoading] = useState(false);

  // Escape to close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const buildRatingPayload = () => {
    if (!hasRating || activeRatingSystem === "none") {
      return {
        headRating: undefined,
        heartRating: undefined,
        rating: undefined,
        ratingSystem: undefined,
        clearRating: true,
      };
    }
    if (activeRatingSystem === "head_heart") {
      return {
        headRating,
        heartRating,
        rating: undefined,
        ratingSystem: "head_heart" as const,
        clearRating: false,
      };
    }
    return {
      headRating: undefined,
      heartRating: undefined,
      rating: simpleRating,
      ratingSystem: activeRatingSystem,
      clearRating: false,
    };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle || loading) return;
    setLoading(true);
    const timestamp = new Date(dateStr).getTime();
    const trimmedCreator = creator.trim() || undefined;
    const trimmedNotes = notes.trim() || undefined;

    try {
      if (isEditing && existing) {
        if (existing.status !== status) {
          const r = buildRatingPayload();
          await moveItemStatus({
            fromStatus: existing.status,
            toStatus: status,
            libraryId: existing.status === "library" ? existing._id : undefined,
            currentlyId: existing.status === "currently" ? existing._id : undefined,
            wishlistId: existing.status === "wishlist" ? existing._id : undefined,
            title: trimmedTitle,
            type,
            date: timestamp,
            creator: trimmedCreator,
            notes: trimmedNotes,
            posterUrl,
            headRating: r.headRating,
            heartRating: r.heartRating,
            rating: r.rating,
            ratingSystem: r.ratingSystem,
            progress,
            totalPages: type === "book" && totalPages > 0 ? totalPages : undefined,
            totalEpisodes: type === "tvshow" && totalEpisodes > 0 ? totalEpisodes : undefined,
            currentSeason: type === "tvshow" && useSeasonEpisode && currentSeason > 0 ? currentSeason : undefined,
            currentEpisode: type === "tvshow" && useSeasonEpisode && currentEpisode > 0 ? currentEpisode : undefined,
          });
          onSuccess?.(`Moved to ${statusLabel(status)}.`);
        } else if (existing.status === "library") {
          const r = buildRatingPayload();
          await updateEntry({
            id: existing._id,
            title: trimmedTitle,
            type,
            dateWatched: timestamp,
            creator: trimmedCreator ?? "",
            notes: trimmedNotes ?? "",
            posterUrl,
            headRating: r.headRating,
            heartRating: r.heartRating,
            rating: r.rating,
            ratingSystem: r.ratingSystem,
            clearRating: r.clearRating,
          });
          onSuccess?.("Saved.");
        } else if (existing.status === "currently") {
          await updateCurrently({
            id: existing._id,
            title: trimmedTitle,
            type,
            dateStarted: timestamp,
            progress,
            creator: trimmedCreator ?? "",
            notes: trimmedNotes ?? "",
            posterUrl,
            totalPages: type === "book" && totalPages > 0 ? totalPages : undefined,
            totalEpisodes: type === "tvshow" && totalEpisodes > 0 ? totalEpisodes : undefined,
            currentSeason: type === "tvshow" && useSeasonEpisode && currentSeason > 0 ? currentSeason : undefined,
            currentEpisode: type === "tvshow" && useSeasonEpisode && currentEpisode > 0 ? currentEpisode : undefined,
          });
          onSuccess?.("Saved.");
        } else {
          await updateWishlist({
            id: existing._id,
            title: trimmedTitle,
            type,
            dateAdded: timestamp,
            creator: trimmedCreator ?? "",
            notes: trimmedNotes ?? "",
            posterUrl,
          });
          onSuccess?.("Saved.");
        }
      } else {
        if (status === "library") {
          const r = buildRatingPayload();
          await addEntry({
            title: trimmedTitle,
            type,
            dateWatched: timestamp,
            creator: trimmedCreator,
            notes: trimmedNotes,
            posterUrl,
            headRating: r.headRating,
            heartRating: r.heartRating,
            rating: r.rating,
            ratingSystem: r.ratingSystem,
          });
        } else if (status === "currently") {
          await addCurrently({
            title: trimmedTitle,
            type,
            dateStarted: timestamp,
            progress,
            creator: trimmedCreator,
            notes: trimmedNotes,
            posterUrl,
            totalPages: type === "book" && totalPages > 0 ? totalPages : undefined,
            totalEpisodes: type === "tvshow" && totalEpisodes > 0 ? totalEpisodes : undefined,
            currentSeason: type === "tvshow" && useSeasonEpisode && currentSeason > 0 ? currentSeason : undefined,
            currentEpisode: type === "tvshow" && useSeasonEpisode && currentEpisode > 0 ? currentEpisode : undefined,
          });
        } else {
          await addWishlist({
            title: trimmedTitle,
            type,
            dateAdded: timestamp,
            creator: trimmedCreator,
            notes: trimmedNotes,
            posterUrl,
          });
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
    const timestamp = new Date(dateStr).getTime();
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
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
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
        <div className="segmented-control mb-3" role="radiogroup" aria-label="Status">
          {(["library", "currently", "wishlist"] as AppMode[]).map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={status === s}
              className={`segment-btn ${status === s ? `active segment-${s}` : ""}`}
              onClick={() => {
                setStatus(s);
                if (s === "library") setBulkMode(false);
              }}
            >
              {statusLabel(s)}
            </button>
          ))}
        </div>

        {bulkMode && canBulk ? (
          <div className="flex flex-col gap-3">
            <div className="type-chips">
              {MEDIA_TYPES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  className={`type-chip ${type === t.value ? "active" : ""}`}
                  onClick={() => setType(t.value)}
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
            <div className="type-chips" role="radiogroup" aria-label="Media type">
              {MEDIA_TYPES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  role="radio"
                  aria-checked={type === t.value}
                  className={`type-chip ${type === t.value ? "active" : ""}`}
                  onClick={() => setType(t.value)}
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
              autoFocus={!isEditing}
              onChange={setTitle}
              onPick={(result) => {
                setPosterUrl(result.poster);
                setType(result.type);
                if (result.creator) {
                  setCreator(result.creator);
                } else if (result.tmdbId && (result.type === "movie" || result.type === "tvshow")) {
                  setLoadingCreator(true);
                  void getMediaCreator({ type: result.type, tmdbId: result.tmdbId })
                    .then((found) => {
                      if (found) setCreator(found);
                    })
                    .catch(() => {})
                    .finally(() => setLoadingCreator(false));
                }
              }}
            />

            {/* Optional Creator (Director / Author / Developer / Designer) */}
            <input
              className="input w-full"
              type="text"
              value={creator}
              onChange={(e) => setCreator(e.target.value)}
              placeholder={loadingCreator ? "Looking up creator…" : creatorPlaceholder(type)}
            />

            {/* Date + quick shortcuts */}
            <div className="flex items-center gap-2 flex-wrap">
              <input
                className="input flex-1 min-w-[140px]"
                type="date"
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
              />
              <div className="quick-picks">
                <button type="button" onClick={() => setDateStr(new Date().toISOString().split("T")[0])}>
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setDateStr(new Date(Date.now() - 86_400_000).toISOString().split("T")[0])}
                >
                  Yesterday
                </button>
              </div>
            </div>

            {/* Optional Rating section for Done items */}
            {status === "library" && activeRatingSystem !== "none" && (
              <FlexibleRatingPicker
                system={activeRatingSystem}
                hasRating={hasRating}
                headRating={headRating}
                heartRating={heartRating}
                simpleRating={simpleRating}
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

            {/* Progress section for In Progress items */}
            {status === "currently" && (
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

            {/* Notes / Review */}
            <textarea
              className="input input-note w-full resize-none"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={status === "library" ? "Jot a short review or thought (optional)…" : "Notes (optional)…"}
            />

            <div className="flex gap-2 justify-end pt-1">
              <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={loading || !title.trim()}
              >
                {loading ? "…" : isEditing ? "Save" : "Add"}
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

function FlexibleRatingPicker({
  system,
  hasRating,
  headRating,
  heartRating,
  simpleRating,
  onChangeHeadHeart,
  onChangeSimple,
  onClear,
}: {
  system: RatingSystem;
  hasRating: boolean;
  headRating: number;
  heartRating: number;
  simpleRating: number;
  onChangeHeadHeart: (head: number, heart: number) => void;
  onChangeSimple: (val: number) => void;
  onClear: () => void;
}) {
  if (system === "none") return null;

  return (
    <div className="rating-picker-box">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs opacity-70">
          Rating <span className="opacity-60">(optional)</span>
        </span>
        {hasRating && (
          <button
            type="button"
            className="text-xs underline opacity-65 hover:opacity-100 bg-transparent border-0 text-inherit cursor-pointer"
            onClick={onClear}
          >
            Clear rating
          </button>
        )}
      </div>

      {system === "head_heart" && (
        <RatingGrid
          headRating={hasRating ? headRating : null}
          heartRating={hasRating ? heartRating : null}
          onSelect={onChangeHeadHeart}
        />
      )}

      {system === "stars_5" && (
        <div className="star-picker" role="radiogroup" aria-label="Star rating">
          {[1, 2, 3, 4, 5].map((star) => {
            const active = hasRating && simpleRating >= star;
            return (
              <button
                key={star}
                type="button"
                className={`star-btn ${active ? "active" : ""}`}
                onClick={() => onChangeSimple(star)}
                aria-label={`${star} star${star === 1 ? "" : "s"}`}
              >
                ★
              </button>
            );
          })}
          {hasRating && <span className="text-sm opacity-75 ml-2">{simpleRating}/5</span>}
        </div>
      )}

      {system === "score_10" && (
        <div className="score10-picker" role="radiogroup" aria-label="Score out of 10">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => (
            <button
              key={num}
              type="button"
              className={`score10-btn ${hasRating && simpleRating === num ? "active" : ""}`}
              onClick={() => onChangeSimple(num)}
            >
              {num}
            </button>
          ))}
        </div>
      )}

      {system === "thumbs" && (
        <div className="thumbs-picker" role="radiogroup" aria-label="Thumbs rating">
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
  const completeCurrently = useMutation(api.currently.completeCurrently);
  const [hasRating, setHasRating] = useState(false);
  const [headRating, setHeadRating] = useState(3);
  const [heartRating, setHeartRating] = useState(3);
  const [simpleRating, setSimpleRating] = useState(
    ratingSystem === "score_10" ? 7 : ratingSystem === "thumbs" ? 1 : 4
  );
  const [dateWatched, setDateWatched] = useState(new Date().toISOString().split("T")[0]);
  const [notes, setNotes] = useState(item.notes ?? "");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleComplete = async () => {
    setLoading(true);
    try {
      await completeCurrently({
        currentlyItemId: item._id,
        headRating: hasRating && ratingSystem === "head_heart" ? headRating : undefined,
        heartRating: hasRating && ratingSystem === "head_heart" ? heartRating : undefined,
        rating:
          hasRating && ratingSystem !== "head_heart" && ratingSystem !== "none"
            ? simpleRating
            : undefined,
        ratingSystem: hasRating && ratingSystem !== "none" ? ratingSystem : undefined,
        dateWatched: new Date(dateWatched).getTime(),
        notes: notes.trim() || undefined,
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
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Finish “{item.title}”</h2>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="Close">
            {Icons.close}
          </button>
        </div>

        <div className="flex flex-col gap-3">
          {ratingSystem !== "none" && (
            <FlexibleRatingPicker
              system={ratingSystem}
              hasRating={hasRating}
              headRating={headRating}
              heartRating={heartRating}
              simpleRating={simpleRating}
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
          )}

          <div className="flex items-center gap-2 flex-wrap">
            <input
              className="input flex-1"
              type="date"
              value={dateWatched}
              onChange={(e) => setDateWatched(e.target.value)}
            />
            <div className="quick-picks">
              <button type="button" onClick={() => setDateWatched(new Date().toISOString().split("T")[0])}>
                Today
              </button>
              <button
                type="button"
                onClick={() => setDateWatched(new Date(Date.now() - 86_400_000).toISOString().split("T")[0])}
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

function SettingsModal({
  ratingSystem,
  theme,
  onThemeToggle,
  onOpenImport,
  onOpenExport,
  onClose,
  onToast,
}: {
  ratingSystem: RatingSystem;
  theme: Theme;
  onThemeToggle: () => void;
  onOpenImport: () => void;
  onOpenExport: () => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const updateUserSettings = useMutation(api.users.updateUserSettings);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handlePickSystem = async (next: RatingSystem) => {
    if (next === ratingSystem || saving) return;
    setSaving(true);
    try {
      await updateUserSettings({ ratingSystem: next });
      onToast("Rating system updated.");
    } catch (error) {
      console.error("Failed to update settings:", error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Settings</h2>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="Close">
            {Icons.close}
          </button>
        </div>

        <div className="flex flex-col gap-5">
          <div>
            <h3 className="text-sm font-semibold opacity-80 mb-1">Rating system</h3>
            <p className="text-xs opacity-60 mb-3">
              Choose how you rate finished items. Existing entries keep their original ratings, and rating is always optional.
            </p>
            <div className="rating-system-grid">
              {RATING_SYSTEM_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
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

          <div className="settings-row">
            <div>
              <div className="text-sm font-semibold">Appearance</div>
              <div className="text-xs opacity-60">Switch between dark and light paper</div>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onThemeToggle}>
              {theme === "light" ? "☾ Dark" : "☀ Light"}
            </button>
          </div>

          <div className="settings-row">
            <div>
              <div className="text-sm font-semibold">Data backup</div>
              <div className="text-xs opacity-60">Import or export your journal as CSV</div>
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
  const cells = [];
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 6; col++) {
      const heart = col;
      const head = 5 - row;
      const isSelected = headRating !== null && heartRating !== null && head === headRating && heart === heartRating;
      cells.push(
        <div
          key={`${head}-${heart}`}
          className={`rating-cell ${isSelected ? "selected" : ""}`}
          onClick={() => onSelect(head, heart)}
          title={`Head ${head}, Heart ${heart}`}
          role="button"
          aria-label={`Head ${head}, Heart ${heart}`}
          aria-pressed={isSelected}
        />
      );
    }
  }

  return (
    <div className="rating-grid-wrapper">
      <div className="rating-grid-container">
        <div className="rating-axis left">Head</div>
        <div className="rating-axis bottom">Heart</div>
        <div className="rating-grid">{cells}</div>
      </div>
      <div className="rating-display">
        {headRating !== null && heartRating !== null
          ? `Head ${headRating}/5 · Heart ${heartRating}/5`
          : "Tap a square to rate, or leave blank"}
      </div>
    </div>
  );
}

type ImportedRow =
  | {
      status: "library";
      title: string;
      type: MediaType;
      date: number;
      wishlistedAt?: number;
      startedAt?: number;
      creator?: string;
      notes?: string;
      posterUrl?: string;
      headRating?: number;
      heartRating?: number;
      rating?: number;
      ratingSystem?: RatingSystem;
    }
  | { status: "wishlist"; title: string; type: MediaType; date: number; startedAt?: number; creator?: string; notes?: string; posterUrl?: string }
  | {
      status: "currently";
      title: string;
      type: MediaType;
      date: number;
      wishlistedAt?: number;
      creator?: string;
      notes?: string;
      posterUrl?: string;
      progress: number;
      totalPages?: number;
      totalEpisodes?: number;
      currentSeason?: number;
      currentEpisode?: number;
    };

const csvHeaders = [
  "status",
  "title",
  "type",
  "headRating",
  "heartRating",
  "date",
  "notes",
  "posterUrl",
  "progress",
  "totalPages",
  "totalEpisodes",
  "currentSeason",
  "currentEpisode",
  "rating",
  "ratingSystem",
  "creator",
  "wishlistedAt",
  "startedAt",
] as const;
const requiredCsvHeaders = csvHeaders.slice(0, 11);

function parseCsvRecords(text: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      record.push(field);
      field = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[i + 1] === "\n") i++;
      record.push(field);
      field = "";
      if (record.some((value) => value.trim())) records.push(record);
      record = [];
    } else {
      field += char;
    }
  }
  record.push(field);
  if (record.some((value) => value.trim())) records.push(record);
  return records;
}

function parseCanonicalCsv(text: string): ImportedRow[] {
  const records = parseCsvRecords(text);
  const header = records.shift()?.map((value) => value.trim());
  if (!header || !requiredCsvHeaders.every((key) => header.includes(key))) {
    throw new Error("Use a Head & Heart export CSV with the canonical header.");
  }
  const cell = (row: string[], name: (typeof csvHeaders)[number]) => {
    const idx = header.indexOf(name);
    return idx >= 0 ? row[idx]?.trim() ?? "" : "";
  };
  return records.flatMap((row): ImportedRow[] => {
    const status = cell(row, "status");
    const title = cell(row, "title");
    const type = cell(row, "type") as MediaType;
    const date = new Date(cell(row, "date")).getTime();
    if (!title || !["library", "wishlist", "currently"].includes(status) || !MEDIA_TYPES.some((item) => item.value === type)) {
      return [];
    }
    const parseOptDate = (name: "wishlistedAt" | "startedAt") => {
      const raw = cell(row, name);
      if (!raw) return undefined;
      const t = new Date(raw).getTime();
      return Number.isFinite(t) ? t : undefined;
    };
    const common = {
      title,
      type,
      date: Number.isFinite(date) ? date : Date.now(),
      creator: cell(row, "creator") || undefined,
      notes: cell(row, "notes") || undefined,
      posterUrl: cell(row, "posterUrl") || undefined,
    };
    if (status === "library") {
      const hrRaw = cell(row, "headRating");
      const htrRaw = cell(row, "heartRating");
      const rRaw = cell(row, "rating");
      const rsRaw = cell(row, "ratingSystem") as RatingSystem | "";
      const headRating = hrRaw ? Number(hrRaw) : undefined;
      const heartRating = htrRaw ? Number(htrRaw) : undefined;
      const rating = rRaw ? Number(rRaw) : undefined;
      const ratingSystem =
        rsRaw && ["head_heart", "stars_5", "score_10", "thumbs", "none"].includes(rsRaw)
          ? rsRaw
          : undefined;
      return [{
        status,
        ...common,
        wishlistedAt: parseOptDate("wishlistedAt"),
        startedAt: parseOptDate("startedAt"),
        headRating,
        heartRating,
        rating,
        ratingSystem,
      }];
    }
    if (status === "currently") {
      const number = (name: "progress" | "totalPages" | "totalEpisodes" | "currentSeason" | "currentEpisode") => {
        const raw = cell(row, name);
        if (!raw) return undefined;
        const value = Number(raw);
        return Number.isFinite(value) ? value : undefined;
      };
      return [
        {
          status,
          ...common,
          wishlistedAt: parseOptDate("wishlistedAt"),
          progress: number("progress") ?? 0,
          totalPages: number("totalPages"),
          totalEpisodes: number("totalEpisodes"),
          currentSeason: number("currentSeason"),
          currentEpisode: number("currentEpisode"),
        },
      ];
    }
    return [{ status: "wishlist", ...common, startedAt: parseOptDate("startedAt") }];
  });
}

function ImportModal({
  workspace,
  onClose,
  onToast,
}: {
  workspace: WorkspaceData | null;
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const importRows = useMutation(api.mediaImport.importMediaRows);
  const [rows, setRows] = useState<ImportedRow[]>([]);
  const [mode, setMode] = useState<"add" | "replace">("add");
  const [confirmedReplace, setConfirmedReplace] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const existing = useMemo(() => {
    const set = new Set<string>();
    if (!workspace) return set;
    workspace.library.forEach((i) => set.add(`library|${i.type}|${i.title.trim().toLocaleLowerCase()}`));
    workspace.currently.forEach((i) => set.add(`currently|${i.type}|${i.title.trim().toLocaleLowerCase()}`));
    workspace.wishlist.forEach((i) => set.add(`wishlist|${i.type}|${i.title.trim().toLocaleLowerCase()}`));
    return set;
  }, [workspace]);

  const rowsToImport =
    mode === "replace"
      ? rows
      : rows.filter((row) => !existing.has(`${row.status}|${row.type}|${row.title.trim().toLocaleLowerCase()}`));

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseCanonicalCsv(typeof reader.result === "string" ? reader.result : "");
        setRows(parsed);
        setMessage(parsed.length ? null : "No valid rows found. Check the file values.");
      } catch (error) {
        setRows([]);
        setMessage(error instanceof Error ? error.message : "Could not read that CSV.");
      }
    };
    reader.readAsText(file);
  };

  const handleImport = async () => {
    if (mode === "replace" && !confirmedReplace) return;
    setLoading(true);
    try {
      const count = await importRows({ mode, rows: rowsToImport });
      onToast(`Imported ${count} item${count === 1 ? "" : "s"}.`);
      onClose();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Import failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content !max-w-xl" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <h2>Import CSV</h2>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="Close">
            {Icons.close}
          </button>
        </div>
        <div className="flex flex-col gap-3">
          <label className="block">
            <span className="block mb-1 opacity-70 text-xs">Head & Heart export CSV</span>
            <input type="file" accept=".csv,text/csv" onChange={handleFileUpload} className="input w-full text-sm" />
          </label>
          {rows.length > 0 && (
            <>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={`btn btn-sm ${mode === "add" ? "btn-primary" : "btn-ghost"}`}
                  onClick={() => setMode("add")}
                >
                  Add new rows
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${mode === "replace" ? "btn-danger" : "btn-ghost"}`}
                  onClick={() => setMode("replace")}
                >
                  Replace everything
                </button>
              </div>
              <p className="text-xs opacity-70">
                {rows.length} rows found.{" "}
                {mode === "add"
                  ? `${rows.length - rowsToImport.length} duplicates will be skipped.`
                  : "This will erase Done, In Progress, and Wishlist before restoring."}
              </p>
              {mode === "replace" && (
                <label className="flex gap-2 items-center text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmedReplace}
                    onChange={(event) => setConfirmedReplace(event.target.checked)}
                  />
                  I understand this erases all my existing media.
                </label>
              )}
              <button
                type="button"
                className={`btn btn-sm ${mode === "replace" ? "btn-danger" : "btn-primary"}`}
                disabled={loading || rowsToImport.length === 0 || (mode === "replace" && !confirmedReplace)}
                onClick={() => void handleImport()}
              >
                {loading
                  ? "Importing…"
                  : mode === "replace"
                  ? "Erase and import"
                  : `Import ${rowsToImport.length} new rows`}
              </button>
            </>
          )}
          {message && <p className="text-sm opacity-75">{message}</p>}
        </div>
      </div>
    </div>
  );
}
