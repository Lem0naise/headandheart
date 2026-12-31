import { useEffect, useMemo, useRef, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useModalDialog } from "./modalA11y";
import { HeadHeartDial } from "./HeadHeartDial";
import { friendWishlistUrl, mediaPageUrl, navigateClientPath } from "./urlState";
import { api } from "../convex/_generated/api";
import { handleTabListKeyDown } from "./filterNav";
import type { Id } from "../convex/_generated/dataModel";
import {
  DEFAULT_PROFILE_VISIBILITY,
  PROFILE_SHOWCASE_OPTIONS,
  computeJournalStats,
  filterEntriesByMediaType,
  friendlyType,
  getAvailableYears,
  getNormalizedScore,
  isHeadHeartEntry,
  reexperienceVerb,
  resizeAvatarFile,
  type MediaEntry,
  type MediaType,
  type MediaTypeFilter,
  type ProfileShowcaseMode,
  type UserSettings,
} from "./types";
import {
  ContributionGraph,
  MediaTypeFilterBar,
  Section,
  StatCard,
  RatingSummary,
  TasteGalaxy,
  YearlyGoalsSection,
} from "./Stats";

interface ProfilePageProps {
  entries: MediaEntry[];
  settings: UserSettings;
  wishlistFriendshipId?: string;
  onBack: () => void;
  onToast: (msg: string) => void;
  readOnly?: boolean;
  backLabel?: string;
  headerAction?: React.ReactNode;
  /** Viewer may only see the minimal card (enforced server-side; this just renders the notice). */
  locked?: boolean;
  lockedMessage?: string;
  /** Optional action rendered inside the locked card (e.g. sign-in CTA for signed-out visitors). */
  lockedAction?: React.ReactNode;
  /** Optional footer block rendered below profile sections. */
  footerContent?: React.ReactNode;
  /** Invoked after saving when the user's handle changed or was cleared. */
  onUsernameChanged?: (nextUsername: string | undefined) => void;
  onOpenWrapped?: (year: number) => void;
  /** Optional inline actions (Wishlist, Log, etc.) shown in the entry detail modal. */
  entryActions?: (entry: MediaEntry) => React.ReactNode;
  onOpenOwnEntry?: (entry: MediaEntry) => void;
}

type ActivitySort =
  | "dateNewest"
  | "dateOldest"
  | "ratingDesc"
  | "ratingAsc"
  | "alphaAZ"
  | "alphaZA";

const ACTIVITY_TYPE_TABS: { value: "all" | MediaType; label: string }[] = [
  { value: "all", label: "All" },
  { value: "movie", label: "Movies" },
  { value: "tvshow", label: "TV" },
  { value: "book", label: "Books" },
  { value: "videogame", label: "Games" },
  { value: "boardgame", label: "Board" },
];

function mediaShortLabel(type: MediaType): string {
  switch (type) {
    case "movie":
      return "Movie";
    case "tvshow":
      return "TV";
    case "book":
      return "Book";
    case "videogame":
      return "Game";
    case "boardgame":
      return "Board";
  }
}

function mediaFallbackEmoji(type: MediaType): string {
  switch (type) {
    case "movie":
      return "🎬";
    case "tvshow":
      return "📺";
    case "book":
      return "📖";
    case "videogame":
      return "🎮";
    case "boardgame":
      return "🎲";
  }
}

function CompactPosterRating({ entry, showFavorite = true }: { entry: MediaEntry; showFavorite?: boolean }) {
  const score = getNormalizedScore(entry);
  const sys =
    entry.ratingSystem ??
    (entry.headRating != null && entry.heartRating != null ? "head_heart" : undefined);

  if (score === null) {
    return (
      <span className="lb-rating-row">
        <span className="opacity-40">—</span>
        {showFavorite && entry.isFavorite && <span className="lb-fav-star" title="Favourite">★</span>}
      </span>
    );
  }

  if (sys === "thumbs" && entry.rating != null) {
    return (
      <span className="lb-rating-row" title={entry.rating === 1 ? "Liked" : "Disliked"}>
        <span>{entry.rating === 1 ? "👍" : "👎"}</span>
        {showFavorite && entry.isFavorite && <span className="lb-fav-star" title="Favourite">★</span>}
      </span>
    );
  }

  if (isHeadHeartEntry(entry)) {
    return (
      <span className="lb-rating-row">
        <HeadHeartDial head={entry.headRating} heart={entry.heartRating} size={48} />
        {showFavorite && entry.isFavorite && <span className="lb-fav-star" title="Favourite">★</span>}
      </span>
    );
  }

  const roundedHalf = Math.round(score * 2) / 2;
  const fullStars = Math.floor(roundedHalf);
  const hasHalf = roundedHalf - fullStars === 0.5;
  const tooltip = `${score.toFixed(1)}/5`;

  return (
    <span className="lb-rating-row" title={tooltip}>
      <span className="lb-stars" aria-label={tooltip}>
        {"★".repeat(fullStars)}
        {hasHalf ? "½" : ""}
      </span>
      {showFavorite && entry.isFavorite && <span className="lb-fav-star" title="Favourite">★</span>}
    </span>
  );
}

function ProfileSpoilerNote({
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

function ProfileEntryModal({
  entry,
  onClose,
  actions,
}: {
  entry: MediaEntry;
  onClose: () => void;
  actions?: React.ReactNode;
}) {
  const dialogRef = useModalDialog(onClose);
  const relogCount = entry.relogs?.length ?? 0;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content detail-modal-content"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={entry.title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            {relogCount > 0 && (
              <span className="relog-pill" title={`${1 + relogCount} logs (${reexperienceVerb(entry.type)} ×${relogCount})`}>
                ↻ {1 + relogCount}×
              </span>
            )}
            {entry.isFavorite && <span className="fav-btn is-fav cursor-default">★ Favourite</span>}
            {entry.catalogId && (
              <a className="header-utility-link" href={mediaPageUrl(entry.catalogId)}>
                Title page →
              </a>
            )}
          </div>
          <button
            type="button"
            className="icon-close-btn shrink-0 self-start"
            onClick={onClose}
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        <div className="detail-body">
          <div className="detail-head">
            {entry.posterUrl && (
              <img src={entry.posterUrl} alt="" className="detail-poster" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
            )}
            <div className="min-w-0 flex-1">
              <h2 className="detail-title">{entry.title}</h2>
              <p className="text-sm opacity-75 capitalize">
                {friendlyType(entry.type)}
                {entry.releaseYear ? ` · ${entry.releaseYear}` : ""}
                {entry.creator ? ` · ${entry.creator}` : ""}
              </p>
              <p className="detail-dates">
                Logged {new Date(entry.dateWatched).toLocaleDateString(undefined, {
                  month: "short", day: "numeric", year: "numeric",
                })}
              </p>
            </div>
          </div>
          <div className="detail-scorecard">
            <div className="detail-scorecard-main">
              {isHeadHeartEntry(entry) ? (
                <HeadHeartDial head={entry.headRating} heart={entry.heartRating} size={44} />
              ) : (
                <CompactPosterRating entry={entry} showFavorite={false} />
              )}
            </div>
          </div>
          {entry.notes && (
            <ProfileSpoilerNote
              key={entry._id}
              text={entry.notes}
              spoiler={entry.notesSpoiler}
              className={`detail-note type-${entry.type}`}
            />
          )}
        </div>
        {actions && (
          <div className="detail-footer">
            <div className="profile-entry-actions">{actions}</div>
          </div>
        )}
      </div>
    </div>
  );
}

const MEDIA_TYPE_ORDER: MediaType[] = [
  "movie",
  "book",
  "tvshow",
  "videogame",
  "boardgame",
];

function sortFavorites(list: MediaEntry[]) {
  return list
    .map((entry) => ({ entry, score: getNormalizedScore(entry) }))
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.entry.dateWatched - a.entry.dateWatched);
}

function getLegacyShowcaseItems(entries: MediaEntry[], mode: ProfileShowcaseMode) {
  const favs = entries.filter((entry) => entry.isFavorite === true);
  if (mode === "all") return sortFavorites(favs).slice(0, 5);
  if (mode === "each") {
    return MEDIA_TYPE_ORDER.flatMap((type) => {
      const best = sortFavorites(favs.filter((entry) => entry.type === type))[0];
      return best ? [best] : [];
    });
  }
  return sortFavorites(favs.filter((entry) => entry.type === mode)).slice(0, 5);
}

function FavoritePickerModal({
  mode,
  entries,
  initialIds,
  onClose,
  onToast,
}: {
  mode: ProfileShowcaseMode;
  entries: MediaEntry[];
  initialIds: Id<"mediaEntries">[];
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const saveFavorites = useMutation(api.users.updateProfileFavorites);
  const dialogRef = useModalDialog(onClose);
  const [selectedIds, setSelectedIds] = useState<Id<"mediaEntries">[]>(initialIds);
  const [typeFilter, setTypeFilter] = useState<"all" | MediaType>(
    mode === "all" || mode === "each" ? "all" : mode
  );
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canFilterTypes = mode === "all" || mode === "each";
  const title = "Edit favourites";

  const byId = useMemo(() => new Map(entries.map((entry) => [entry._id, entry])), [entries]);
  const visibleEntries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return entries
      .filter((entry) => canFilterTypes || entry.type === mode)
      .filter((entry) => !canFilterTypes || typeFilter === "all" || entry.type === typeFilter)
      .filter(
        (entry) =>
          !needle ||
          entry.title.toLowerCase().includes(needle) ||
          (entry.creator ?? "").toLowerCase().includes(needle)
      )
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [entries, mode, canFilterTypes, typeFilter, query]);

  const toggleEntry = (entry: MediaEntry) => {
    setError(null);
    setSelectedIds((prev) => {
      if (prev.includes(entry._id)) return prev.filter((id) => id !== entry._id);
      if (mode === "each") {
        const existingSameType = prev.find((id) => byId.get(id)?.type === entry.type);
        if (existingSameType) {
          return prev.map((id) => (id === existingSameType ? entry._id : id));
        }
        return [...prev, entry._id];
      }
      if (prev.length >= 5) return prev;
      return [...prev, entry._id];
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      await saveFavorites({ mode, entryIds: selectedIds });
      onToast("Favourites updated.");
      onClose();
    } catch (err) {
      console.error("Failed to update favourites:", err);
      setError(
        err instanceof ConvexError && typeof err.data === "string"
          ? err.data
          : "Could not save favourites."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content favorite-picker-modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="favorite-picker-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="favorite-picker-title">{title}</h2>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="favorite-picker-toolbar">
          <input
            className="input favorite-picker-search"
            type="search"
            placeholder="Search your journal…"
            aria-label="Search your journal"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="favorite-picker-count" aria-live="polite">
            {selectedIds.length}/5
          </span>
        </div>

        {canFilterTypes && (
          <div className="favorite-picker-types" role="group" aria-label="Filter by media type">
            {(
              [
                { value: "all", label: "All" },
                ...MEDIA_TYPE_ORDER.map((type) => ({
                  value: type,
                  label: mediaShortLabel(type),
                })),
              ] as { value: "all" | MediaType; label: string }[]
            ).map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={typeFilter === option.value}
                className={`favorite-picker-type ${typeFilter === option.value ? "active" : ""}`}
                onClick={() => setTypeFilter(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}

        <div className="favorite-picker-list">
          {visibleEntries.length === 0 ? (
            <p className="margin-note py-6 text-center">No entries found.</p>
          ) : (
            visibleEntries.map((entry) => {
              const selected = selectedIds.includes(entry._id);
              const position = selectedIds.indexOf(entry._id);
              const atLimit = mode !== "each" && selectedIds.length >= 5 && !selected;
              return (
                <button
                  key={entry._id}
                  type="button"
                  className={`favorite-picker-row ${selected ? "selected" : ""}`}
                  aria-pressed={selected}
                  disabled={atLimit}
                  onClick={() => toggleEntry(entry)}
                >
                  {entry.posterUrl ? (
                    <img
                      src={entry.posterUrl}
                      alt=""
                      className="favorite-picker-poster"
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="favorite-picker-poster favorite-picker-poster-fallback" aria-hidden="true">
                      {mediaFallbackEmoji(entry.type)}
                    </span>
                  )}
                  <span className="favorite-picker-info">
                    <strong>{entry.title}</strong>
                    <small>
                      {mediaShortLabel(entry.type)}
                      {entry.releaseYear ? ` · ${entry.releaseYear}` : ""}
                    </small>
                  </span>
                  <span className="favorite-picker-state" aria-hidden="true">
                    {selected ? (mode === "each" ? "✓" : position + 1) : "+"}
                  </span>
                  {selected && (
                    <span className="sr-only">
                      {mode === "each" ? "Selected" : `Favourite ${position + 1}`}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        {error && <p className="favorite-picker-error" role="alert">{error}</p>}

        <div className="favorite-picker-footer">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={selectedIds.length === 0 || saving}
            onClick={() => {
              setSelectedIds([]);
              setError(null);
            }}
          >
            Clear
          </button>
          <div className="favorite-picker-footer-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={saving}
              onClick={() => void handleSave()}
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ProfilePage({
  entries,
  settings,
  wishlistFriendshipId,
  onBack,
  onToast,
  readOnly = false,
  backLabel = "← Back",
  headerAction,
  locked = false,
  lockedMessage,
  lockedAction,
  footerContent,
  onUsernameChanged,
  onOpenWrapped,
  entryActions,
  onOpenOwnEntry,
}: ProfilePageProps) {
  const uploadAvatar = useAction(api.users.uploadAvatar);
  const updateUserProfile = useMutation(api.users.updateUserProfile);
  const updateUserSettings = useMutation(api.users.updateUserSettings);

  const savedShowcase: ProfileShowcaseMode = settings.profileShowcase ?? "all";
  const latestWrappedYear = useMemo(() => getAvailableYears(entries)[0], [entries]);

  const [editing, setEditing] = useState(false);
  const isEditing = !readOnly && (editing || !settings.displayName || !settings.username);
  const initialActivityParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const [activityOpen, setActivityOpen] = useState(
    () => initialActivityParams.get("activity") === "1"
  );
  const [activityTypeFilter, setActivityTypeFilter] = useState<"all" | MediaType>(() => {
    const value = initialActivityParams.get("activityType");
    return ACTIVITY_TYPE_TABS.some((tab) => tab.value === value) ? (value as "all" | MediaType) : "all";
  });
  const [activitySort, setActivitySort] = useState<ActivitySort>(() => {
    const value = initialActivityParams.get("activitySort");
    return ["dateNewest", "dateOldest", "ratingDesc", "ratingAsc", "alphaAZ", "alphaZA"].includes(value ?? "")
      ? (value as ActivitySort)
      : "dateNewest";
  });
  const activityScrollRef = useRef(0);
  const [heatmapMediaFilter, setHeatmapMediaFilter] = useState<MediaTypeFilter>("all");
  const [selectedEntry, setSelectedEntry] = useState<MediaEntry | null>(null);
  const [editingFavorites, setEditingFavorites] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (activityOpen) {
      params.set("activity", "1");
      if (activityTypeFilter !== "all") params.set("activityType", activityTypeFilter);
      else params.delete("activityType");
      if (activitySort !== "dateNewest") params.set("activitySort", activitySort);
      else params.delete("activitySort");
    } else {
      params.delete("activity");
      params.delete("activityType");
      params.delete("activitySort");
    }
    const query = params.toString();
    const nextUrl = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) window.history.replaceState({}, "", nextUrl);
  }, [activityOpen, activityTypeFilter, activitySort]);

  const openActivity = () => {
    activityScrollRef.current = window.scrollY;
    setActivityOpen(true);
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const closeActivity = () => {
    setActivityOpen(false);
    window.requestAnimationFrame(() => window.scrollTo({ top: activityScrollRef.current, behavior: "instant" }));
  };

  const [displayName, setDisplayName] = useState(settings.displayName ?? "");
  const [username, setUsername] = useState(settings.username ?? "");
  const [bio, setBio] = useState(settings.bio ?? "");
  const [avatarPreview, setAvatarPreview] = useState<string | undefined>(settings.avatarUrl);
  const [pendingBlob, setPendingBlob] = useState<Blob | null>(null);
  // Remembers the upload for the current pendingBlob so a failed save (e.g. a
  // taken username) doesn't upload the same avatar again on retry.
  const uploadedAvatarRef = useRef<{ blob: Blob; storageId: Id<"_storage"> } | null>(null);
  const [clearAvatar, setClearAvatar] = useState(false);
  const [editShowcase, setEditShowcase] = useState<ProfileShowcaseMode>(savedShowcase);
  const [optimisticShowcase, setOptimisticShowcase] = useState<{
    mode: ProfileShowcaseMode;
    from: ProfileShowcaseMode;
  } | null>(null);
  const [savingShowcase, setSavingShowcase] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);


  const cleanedUsername = username.trim().toLowerCase().replace(/^@+/, "");
  const [debouncedUsername, setDebouncedUsername] = useState(cleanedUsername);
  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedUsername(cleanedUsername), 300);
    return () => window.clearTimeout(id);
  }, [cleanedUsername]);

  const savedUsername = settings.username ?? "";
  const [showAllLists, setShowAllLists] = useState(false);
  const archive = useQuery(api.reviews.getArchive,
    savedUsername ? { username: savedUsername, limit: 3 } : "skip");
  const profileLists = useQuery(
    api.lists.getProfileLists,
    savedUsername ? { username: savedUsername } : "skip"
  );
  const isUnchangedUsername = Boolean(cleanedUsername && cleanedUsername === savedUsername);
  const shouldCheckAvailability =
    isEditing && debouncedUsername.length > 0 && debouncedUsername !== savedUsername;
  const usernameAvailability = useQuery(
    api.users.checkUsernameAvailability,
    shouldCheckAvailability ? { username: debouncedUsername } : "skip"
  );
  const isCheckingUsername =
    isEditing &&
    cleanedUsername.length > 0 &&
    !isUnchangedUsername &&
    (cleanedUsername !== debouncedUsername || usernameAvailability === undefined);

  const handleCopyProfileLink = async (handle: string) => {
    const url = `${window.location.origin}/u/${handle}`;
    try {
      await navigator.clipboard.writeText(url);
      onToast("Profile link copied.");
    } catch {
      onToast(`Profile link: ${url}`);
    }
  };

  const activeShowcase: ProfileShowcaseMode = isEditing
    ? editShowcase
    : optimisticShowcase && savedShowcase === optimisticShowcase.from
    ? optimisticShowcase.mode
    : savedShowcase;

  const stats = useMemo(() => computeJournalStats(entries), [entries]);
  const hhEntries = useMemo(() => entries.filter(isHeadHeartEntry), [entries]);
  const filteredHhEntries = useMemo(
    () => filterEntriesByMediaType(hhEntries, heatmapMediaFilter),
    [hhEntries, heatmapMediaFilter]
  );

  const savedFavoritesForMode = settings.profileFavorites?.[activeShowcase];
  const showcaseItems = useMemo(() => {
    if (savedFavoritesForMode !== undefined) {
      const seenTypes = new Set<MediaType>();
      const items: { entry: MediaEntry; score: number | null }[] = [];
      for (const id of savedFavoritesForMode) {
        const entry = entries.find((candidate) => candidate._id === id);
        if (!entry) continue;
        if (activeShowcase === "each") {
          if (seenTypes.has(entry.type)) continue;
          seenTypes.add(entry.type);
        } else if (activeShowcase !== "all" && entry.type !== activeShowcase) {
          continue;
        }
        items.push({ entry, score: getNormalizedScore(entry) });
      }
      return items.slice(0, 5);
    }
    return getLegacyShowcaseItems(entries, activeShowcase);
  }, [entries, activeShowcase, savedFavoritesForMode]);

  const favoritePickerInitialIds = useMemo<Id<"mediaEntries">[]>(() => {
    if (savedFavoritesForMode !== undefined) return savedFavoritesForMode;
    return getLegacyShowcaseItems(entries, activeShowcase).map(({ entry }) => entry._id);
  }, [entries, activeShowcase, savedFavoritesForMode]);

  const showcaseOption =
    PROFILE_SHOWCASE_OPTIONS.find((opt) => opt.value === activeShowcase) ??
    PROFILE_SHOWCASE_OPTIONS[0];

  const handleQuickShowcaseChange = async (next: ProfileShowcaseMode) => {
    if (next === activeShowcase || savingShowcase) return;
    if (isEditing) {
      setEditShowcase(next);
      return;
    }
    setSavingShowcase(true);
    setOptimisticShowcase({ mode: next, from: savedShowcase });
    try {
      await updateUserSettings({ profileShowcase: next });
    } catch (err) {
      setOptimisticShowcase(null);
      console.error("Failed to update showcase mode:", err);
      onToast("Could not update showcase preference.");
    } finally {
      setSavingShowcase(false);
    }
  };

  const recentActivity = useMemo(
    () => [...entries].sort((a, b) => b.dateWatched - a.dateWatched).slice(0, 5),
    [entries]
  );

  const filteredActivity = useMemo(() => {
    const subset =
      activityTypeFilter === "all"
        ? entries
        : entries.filter((e) => e.type === activityTypeFilter);

    return [...subset].sort((a, b) => {
      if (activitySort === "dateNewest") return b.dateWatched - a.dateWatched;
      if (activitySort === "dateOldest") return a.dateWatched - b.dateWatched;
      if (activitySort === "alphaAZ") return a.title.localeCompare(b.title);
      if (activitySort === "alphaZA") return b.title.localeCompare(a.title);
      const sa = getNormalizedScore(a);
      const sb = getNormalizedScore(b);
      if (activitySort === "ratingDesc") {
        if (sa === null && sb === null) return b.dateWatched - a.dateWatched;
        if (sa === null) return 1;
        if (sb === null) return -1;
        return sb - sa || b.dateWatched - a.dateWatched;
      }
      // ratingAsc
      if (sa === null && sb === null) return b.dateWatched - a.dateWatched;
      if (sa === null) return 1;
      if (sb === null) return -1;
      return sa - sb || b.dateWatched - a.dateWatched;
    });
  }, [entries, activityTypeFilter, activitySort]);

  const typeCounts = useMemo(() => {
    const counts: Record<"all" | MediaType, number> = {
      all: entries.length,
      movie: 0,
      book: 0,
      tvshow: 0,
      videogame: 0,
      boardgame: 0,
    };
    entries.forEach((e) => {
      counts[e.type]++;
    });
    return counts;
  }, [entries]);

  const handleAvatarChange = async (file: File | null) => {
    if (!file) return;
    try {
      const { blob, dataUrl } = await resizeAvatarFile(file, 256);
      setPendingBlob(blob);
      setAvatarPreview(dataUrl);
      setClearAvatar(false);
      setError(null);
    } catch {
      setError("Could not process that image. Please try another file.");
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setError("Name is required.");
      return;
    }
    if (!cleanedUsername) {
      setError("Username is required.");
      return;
    }
    if (
      !isUnchangedUsername &&
      (cleanedUsername !== debouncedUsername || usernameAvailability === undefined)
    ) {
      setError("Checking username… please try again in a moment.");
      return;
    }
    if (!isUnchangedUsername && usernameAvailability && !usernameAvailability.available) {
      setError(usernameAvailability.reason ?? "That username is not available.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      // The server validates and normalises the handle (and reports why it was rejected).
      const cleanUsername = cleanedUsername;

      let avatarStorageId: Id<"_storage"> | undefined;
      if (pendingBlob && uploadedAvatarRef.current?.blob === pendingBlob) {
        avatarStorageId = uploadedAvatarRef.current.storageId;
      } else if (pendingBlob) {
        avatarStorageId = await uploadAvatar({ bytes: await pendingBlob.arrayBuffer() });
        uploadedAvatarRef.current = { blob: pendingBlob, storageId: avatarStorageId };
      }

      await updateUserProfile({
        displayName: trimmedName,
        username: cleanUsername,
        bio: bio.trim(),
        avatarStorageId,
        clearAvatar: clearAvatar && !avatarStorageId ? true : undefined,
        profileShowcase: editShowcase,
      });

      setPendingBlob(null);
      setClearAvatar(false);
      setEditing(false);
      if (cleanedUsername !== settings.username) {
        onUsernameChanged?.(cleanedUsername);
      }
      onToast("Profile updated.");
    } catch (err) {
      console.error("Failed to save profile:", err);
      setError(
        err instanceof ConvexError && typeof err.data === "string"
          ? err.data
          : "Failed to save profile. Please try again."
      );
    } finally {
      setSaving(false);
    }
  };

  const startEdit = () => {
    setDisplayName(settings.displayName ?? "");
    setUsername(settings.username ?? "");
    setBio(settings.bio ?? "");
    setAvatarPreview(settings.avatarUrl);
    setPendingBlob(null);
    setClearAvatar(false);
    setEditShowcase(settings.profileShowcase ?? "all");
    setError(null);
    setEditing(true);
  };

  const activeVisibility = {
    ...DEFAULT_PROFILE_VISIBILITY,
    ...(settings.profileVisibility ?? {}),
  };

  const computeInitials = (name: string) =>
    (name.trim() || "?")
      .split(/\s+/)
      .map((p) => p[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();

  const initials = computeInitials(settings.displayName || "?");
  const editInitials = computeInitials(displayName.trim() || settings.displayName || "?");

  if (activityOpen && !locked) {
    return (
      <div className="flex flex-col gap-4 pb-12">
        <section className="page-sheet">
          {/* Letterboxd-style top navigation header */}
          <div className="lb-header-bar">
            <button
              type="button"
              className="lb-back-btn"
              onClick={closeActivity}
            >
              ‹ {settings.displayName || "Profile"}
            </button>
            <h1 className="lb-header-title">
              {activityTypeFilter === "all"
                ? "All Activity"
                : ACTIVITY_TYPE_TABS.find((t) => t.value === activityTypeFilter)?.label ?? "Activity"}
            </h1>
            <select
              className="select lb-sort-select"
              aria-label="Sort activity"
              value={activitySort}
              onChange={(e) => setActivitySort(e.target.value as ActivitySort)}
            >
              <option value="dateNewest">Date: Newest</option>
              <option value="dateOldest">Date: Oldest</option>
              <option value="ratingDesc">Rating: Highest → Lowest</option>
              <option value="ratingAsc">Rating: Lowest → Highest</option>
              <option value="alphaAZ">Title: A → Z</option>
              <option value="alphaZA">Title: Z → A</option>
            </select>
          </div>

          {/* Media type filter bar */}
          <div
            className="lb-type-bar"
            role="group"
            aria-label="Filter by media type"
            onKeyDown={handleTabListKeyDown}
          >
            {ACTIVITY_TYPE_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                aria-pressed={activityTypeFilter === tab.value}
                className={`lb-type-pill ${activityTypeFilter === tab.value ? "active" : ""}`}
                onFocus={(e) => e.currentTarget.scrollIntoView({ inline: "nearest", block: "nearest" })}
                onClick={() => setActivityTypeFilter(tab.value)}
              >
                <span>{tab.label}</span>
                <span className="lb-type-count">{typeCounts[tab.value]}</span>
              </button>
            ))}
          </div>

          {/* Letterboxd-style 4-column poster grid */}
          {filteredActivity.length === 0 ? (
            <p className="margin-note py-8 text-center">No entries in this category yet.</p>
          ) : (
            <div className="lb-poster-grid">
              {filteredActivity.map((entry) => (
                <button
                  key={entry._id}
                  type="button"
                  className="lb-poster-tile"
                  onClick={() => onOpenOwnEntry ? onOpenOwnEntry(entry) : setSelectedEntry(entry)}
                  title={entry.title}
                >
                  <div className="lb-poster-frame">
                    {entry.posterUrl ? (
                      <img
                        src={entry.posterUrl}
                        alt={entry.title}
                        className="lb-poster-img"
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <div className="lb-poster-fallback">
                        <span className="text-2xl" aria-hidden="true">
                          {mediaFallbackEmoji(entry.type)}
                        </span>
                        <span className="lb-poster-fallback-title">{entry.title}</span>
                      </div>
                    )}
                    <span className={`lb-type-badge type-${entry.type}`}>
                      <span className="lb-type-dot" aria-hidden="true" />
                      {mediaShortLabel(entry.type)}
                    </span>
                  </div>
                  <CompactPosterRating entry={entry} />
                </button>
              ))}
            </div>
          )}
        </section>

        {footerContent}

      {selectedEntry && (
          <ProfileEntryModal
            entry={selectedEntry}
            onClose={() => setSelectedEntry(null)}
            actions={entryActions?.(selectedEntry)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 pb-12">
      <section className={`page-sheet profile-header-card${isEditing ? " is-editing" : ""}`}>
        <h1 className="sr-only">{readOnly ? (settings.displayName || "Profile") : "Profile"}</h1>
        {!isEditing ? (
          <div className="profile-header-top">
            <div className="profile-identity">
              {settings.avatarUrl ? (
                <img src={settings.avatarUrl} alt="" className="profile-avatar-lg" loading="lazy" decoding="async" />
              ) : (
                <div className="profile-avatar-placeholder" aria-hidden="true">
                  {initials}
                </div>
              )}
              <div className="min-w-0">
                <h2 className="text-2xl">{settings.displayName || "Set up your name"}</h2>
                {settings.username && (
                  <p className="text-sm opacity-70">@{settings.username}</p>
                )}
              </div>
            </div>
            <p className="profile-bio margin-note whitespace-pre-line">
              {settings.bio || (readOnly ? "No bio yet." : "No bio yet. Click Edit profile to add one.")}
            </p>
            <div className="profile-actions">
              {headerAction}
              {!readOnly && (
                <button type="button" onClick={startEdit} className="btn btn-primary btn-sm">
                  Edit profile
                </button>
              )}
              {!readOnly && onOpenWrapped && latestWrappedYear !== undefined && (
                <button
                  type="button"
                  className="btn btn-sm btn-wrapped"
                  onClick={() => onOpenWrapped(latestWrappedYear)}
                >
                  ✨ {latestWrappedYear} Wrapped
                </button>
              )}
              {settings.username && (
                <button
                  type="button"
                  onClick={() => void handleCopyProfileLink(settings.username!)}
                  className="btn btn-ghost btn-sm"
                >
                  Copy link
                </button>
              )}
              {readOnly && (
                <button type="button" onClick={onBack} className="btn btn-ghost btn-sm">
                  {backLabel}
                </button>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSave(e)} className="flex flex-col gap-4">
            <div className="avatar-upload-row">
              {avatarPreview ? (
                <img src={avatarPreview} alt="Avatar preview" className="avatar-preview-sm" loading="lazy" decoding="async" />
              ) : (
                <div className="profile-avatar-placeholder" style={{ width: "3rem", height: "3rem", fontSize: "1.2rem" }}>
                  {editInitials}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <label className="btn btn-ghost btn-sm cursor-pointer">
                  <span>{avatarPreview ? "Change photo" : "Upload photo"}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void handleAvatarChange(e.target.files?.[0] ?? null)}
                  />
                </label>
                {avatarPreview && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setAvatarPreview(undefined);
                      setPendingBlob(null);
                      setClearAvatar(true);
                    }}
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs opacity-75 mb-1">Name *</label>
              <input
                type="text"
                className="input w-full"
                placeholder="Your name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
            </div>

            <div>
              <label htmlFor="profile-username-input" className="block text-xs opacity-75 mb-1">
                Username *
              </label>
              <input
                id="profile-username-input"
                type="text"
                className="input w-full"
                placeholder="@yourhandle"
                aria-describedby="profile-username-status"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
              <div id="profile-username-status" className="username-feedback" aria-live="polite">
                {!cleanedUsername ? (
                  <span className="opacity-65">
                    Required — choose a @username for your profile link and friend activity.
                  </span>
                ) : (
                  <>
                    <span className="username-url-preview">
                      headandheart.app/u/{cleanedUsername}
                    </span>
                    <span className="opacity-50" aria-hidden="true"> · </span>
                    {isUnchangedUsername ? (
                      <span className="username-status-ok">Your current link</span>
                    ) : isCheckingUsername ? (
                      <span className="opacity-65">Checking…</span>
                    ) : usernameAvailability?.available ? (
                      <span className="username-status-ok">Available</span>
                    ) : (
                      <span className="username-status-err">
                        {usernameAvailability?.reason ?? "Unavailable"}
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs opacity-75 mb-1">Bio</label>
              <textarea
                className="input w-full resize-none"
                rows={3}
                placeholder="A short bio about what you love to watch, read, or play…"
                value={bio}
                onChange={(e) => setBio(e.target.value)}
              />
            </div>

            <div>
              <label className="block text-xs opacity-75 mb-1">Showcase section</label>
              <select
                className="select w-full"
                aria-label="Showcase section"
                value={editShowcase}
                onChange={(e) => setEditShowcase(e.target.value as ProfileShowcaseMode)}
              >
                {PROFILE_SHOWCASE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {error && <div className="error-banner">{error}</div>}

            <div className="flex justify-end gap-2 profile-edit-actions">
              {settings.displayName && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setEditing(false)}
                  disabled={saving}
                >
                  Cancel
                </button>
              )}
              <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
                {saving ? "Saving…" : "Save profile"}
              </button>
            </div>
          </form>
        )}
      </section>

      {!!archive?.reviews.length && (
        <section className="page-sheet almanac-section">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-xl">Public reviews</h2>
            <a className="see-all-activity-btn" href={`/u/${archive.username}/reviews`}>All reviews →</a>
          </div>
          {archive.reviews.map(review => (
            <a className="block py-2 underline" key={review.reviewId} href={`/r/${review.reviewId}`}>
              {review.title}{review.releaseYear ? ` (${review.releaseYear})` : ""}
            </a>
          ))}
        </section>
      )}

      {(wishlistFriendshipId || !!profileLists?.length) && (() => {
        const listItems = [
          ...(wishlistFriendshipId
            ? [{
                key: `wishlist:${wishlistFriendshipId}`,
                href: friendWishlistUrl(wishlistFriendshipId),
                name: "Wishlist",
                meta: "Friends only",
              }]
            : []),
          ...(profileLists ?? []).map((list) => ({
            key: list._id,
            href: `/lists/${list._id}`,
            name: list.name,
            meta: `${list.visibility === "friends" ? "Friends only" : list.visibility}${list.isRanked ? " · Ranked" : ""}`,
          })),
        ];
        const PREVIEW_LIMIT = 4;
        const visibleItems = showAllLists ? listItems : listItems.slice(0, PREVIEW_LIMIT);
        const hiddenCount = Math.max(0, listItems.length - PREVIEW_LIMIT);
        const openSpaLink = (event: React.MouseEvent<HTMLAnchorElement>, href: string) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          navigateClientPath(href);
        };

        return (
          <section className="page-sheet almanac-section profile-lists-section">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-xl">Lists</h2>
              {!readOnly && (
                <a
                  className="see-all-activity-btn"
                  href="/?view=lists"
                  onClick={(event) => openSpaLink(event, "/?view=lists")}
                >
                  Manage lists →
                </a>
              )}
            </div>
            <div className={`profile-lists-grid${showAllLists ? " is-expanded" : ""}`}>
              {visibleItems.map((item) => (
                <a
                  key={item.key}
                  className="profile-list-chip"
                  href={item.href}
                  onClick={(event) => openSpaLink(event, item.href)}
                >
                  <div className="min-w-0">
                    <h3 className="profile-list-chip-title">{item.name}</h3>
                    <p className="profile-list-chip-meta capitalize">{item.meta}</p>
                  </div>
                  <span className="shrink-0 opacity-60" aria-hidden="true">→</span>
                </a>
              ))}
            </div>
            {hiddenCount > 0 && (
              <div className="mt-2.5 flex justify-end">
                <button
                  type="button"
                  className="see-all-activity-btn"
                  onClick={() => setShowAllLists((prev) => !prev)}
                >
                  {showAllLists ? "Show fewer lists" : `Show all ${listItems.length} lists (+${hiddenCount})`}
                </button>
              </div>
            )}
          </section>
        );
      })()}

      {locked && (
        <section className="page-sheet almanac-section">
          <p className="margin-note">
            🔒 {lockedMessage ?? "This journal is only visible to friends."}
          </p>
          {lockedAction && <div className="mt-3">{lockedAction}</div>}
        </section>
      )}

      {!locked && activeVisibility.showTopMovies && (
        <section className="page-sheet almanac-section">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="stats-section-title" style={{ marginBottom: 0 }}>
              {showcaseOption.heading}
            </h2>
            {!readOnly && (
              <div className="profile-showcase-controls">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setEditingFavorites(true)}
                >
                  Edit favourites
                </button>
                <select
                  className="select lb-sort-select"
                  aria-label="Showcase mode"
                  value={activeShowcase}
                  disabled={savingShowcase}
                  onChange={(e) => void handleQuickShowcaseChange(e.target.value as ProfileShowcaseMode)}
                >
                  {PROFILE_SHOWCASE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          {showcaseItems.length === 0 ? (
            <p className="margin-note">No favourites picked yet.</p>
          ) : (
            <div className="top-movies-row">
              {showcaseItems.map(({ entry }, index) => (
                <button
                  type="button"
                  className="top-movie-card lb-recent-btn"
                  key={entry._id}
                  onClick={() => onOpenOwnEntry ? onOpenOwnEntry(entry) : setSelectedEntry(entry)}
                  title={entry.title}
                >
                  <div className="top-movie-poster-wrap">
                    {entry.posterUrl ? (
                      <img src={entry.posterUrl} alt={entry.title} className="top-movie-poster" loading="lazy" decoding="async" />
                    ) : (
                      <div className="top-movie-poster-fallback" aria-hidden="true">
                        <span>{mediaFallbackEmoji(entry.type)}</span>
                      </div>
                    )}
                    {activeShowcase !== "each" && (
                      <span className="top-movie-rank">{index + 1}</span>
                    )}
                    {(activeShowcase === "all" || activeShowcase === "each") && (
                      <span className={`lb-type-badge type-${entry.type}`}>
                        <span className="lb-type-dot" aria-hidden="true" />
                        {mediaShortLabel(entry.type)}
                      </span>
                    )}
                  </div>
                  <p className="top-movie-title" title={entry.title}>
                    {entry.title}
                  </p>
                  <CompactPosterRating entry={entry} />
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {!locked && (
        <section className="page-sheet almanac-section">
          <div className="flex items-baseline justify-between gap-3 mb-4">
            <h2 className="stats-section-title" style={{ marginBottom: 0 }}>
              Recent Activity
            </h2>
            <button
              type="button"
              className="see-all-activity-btn"
              onClick={() => {
                setActivityTypeFilter("all");
                openActivity();
              }}
            >
              <span>See all activity</span>
              <span aria-hidden="true">→</span>
            </button>
          </div>

          {recentActivity.length === 0 ? (
            <p className="margin-note">No activity logged yet.</p>
          ) : (
            <div className="top-movies-row">
              {recentActivity.map((entry) => (
                <button
                  type="button"
                  className="top-movie-card lb-recent-btn"
                  key={entry._id}
                  onClick={() => onOpenOwnEntry ? onOpenOwnEntry(entry) : setSelectedEntry(entry)}
                  title={entry.title}
                >
                  <div className="top-movie-poster-wrap">
                    {entry.posterUrl ? (
                      <img src={entry.posterUrl} alt={entry.title} className="top-movie-poster" loading="lazy" decoding="async" />
                    ) : (
                      <div className="top-movie-poster-fallback" aria-hidden="true">
                        <span>{mediaFallbackEmoji(entry.type)}</span>
                      </div>
                    )}
                    <span className={`lb-type-badge type-${entry.type}`}>
                      <span className="lb-type-dot" aria-hidden="true" />
                      {mediaShortLabel(entry.type)}
                    </span>
                  </div>
                  <div className="mt-1.5">
                    <CompactPosterRating entry={entry} />
                  </div>
                  <p className="top-movie-title" title={entry.title}>
                    {entry.title}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {!locked && (!readOnly || activeVisibility.showGoals) && (
        <YearlyGoalsSection
          entries={entries}
          yearlyGoals={settings.yearlyGoals}
          readOnly={readOnly}
          onToast={onToast}
        />
      )}

      {activeVisibility.showJournalStats && (
        <Section title="Journal Stats">
          <div className="stats-grid">
            <StatCard label="Finished" value={stats.total.toString()} detail="entries" />
            <RatingSummary stats={stats} />
            <StatCard label="Top type" value={stats.topTypeLabel} detail={`${stats.topTypeCount} logged`} />
            <StatCard label="Streak" value={`${stats.currentStreak}`} detail="weeks" />
          </div>
        </Section>
      )}

      {activeVisibility.showContributionGraph && (
        <Section title="Logs over time">
          <ContributionGraph entries={entries} />
        </Section>
      )}

      {activeVisibility.showHeatmapAndScatter && (
        <Section title="Head & Heart grid">
          {hhEntries.length === 0 ? (
            <p className="margin-note">Log a Head &amp; Heart rating to see your Head &amp; Heart grid.</p>
          ) : (
            <>
              <MediaTypeFilterBar
                entries={hhEntries}
                value={heatmapMediaFilter}
                onChange={setHeatmapMediaFilter}
                ariaLabel="Filter heatmap by media type"
              />
              {filteredHhEntries.length === 0 ? (
                <p className="margin-note py-4">
                  No Head &amp; Heart ratings for {friendlyType(heatmapMediaFilter)} yet.
                </p>
              ) : (
                <div className="flex justify-center pb-4">
                  <TasteGalaxy entries={filteredHhEntries} />
                </div>
              )}
            </>
          )}
        </Section>
      )}

      {footerContent}

      {editingFavorites && (
        <FavoritePickerModal
          mode={activeShowcase}
          entries={entries}
          initialIds={favoritePickerInitialIds}
          onClose={() => setEditingFavorites(false)}
          onToast={onToast}
        />
      )}

      {selectedEntry && (
        <ProfileEntryModal
          entry={selectedEntry}
          onClose={() => setSelectedEntry(null)}
          actions={entryActions?.(selectedEntry)}
        />
      )}
    </div>
  );
}
