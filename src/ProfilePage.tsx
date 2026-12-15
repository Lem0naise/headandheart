import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";
import { handleTabListKeyDown } from "./filterNav";
import type { Id } from "../convex/_generated/dataModel";
import {
  DEFAULT_PROFILE_VISIBILITY,
  PROFILE_PRIVACY_OPTIONS,
  PROFILE_SHOWCASE_OPTIONS,
  computeJournalStats,
  filterEntriesByMediaType,
  friendlyType,
  getNormalizedScore,
  isHeadHeartEntry,
  reexperienceVerb,
  resizeAvatarFile,
  type MediaEntry,
  type MediaType,
  type MediaTypeFilter,
  type ProfilePrivacy,
  type ProfileShowcaseMode,
  type ProfileVisibility,
  type UserSettings,
} from "./types";
import {
  ContributionGraph,
  MediaTypeFilterBar,
  Section,
  StatCard,
  TasteGalaxy,
} from "./Stats";

interface ProfilePageProps {
  entries: MediaEntry[];
  settings: UserSettings;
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
  /** Optional inline actions (Wishlist, Log, etc.) shown in the entry detail modal. */
  entryActions?: (entry: MediaEntry) => React.ReactNode;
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

function CompactPosterRating({ entry }: { entry: MediaEntry }) {
  const score = getNormalizedScore(entry);
  const sys =
    entry.ratingSystem ??
    (entry.headRating != null && entry.heartRating != null ? "head_heart" : undefined);

  if (score === null) {
    return (
      <span className="lb-rating-row">
        <span className="opacity-40">—</span>
        {entry.isFavorite && <span className="lb-fav-star" title="Favourite">★</span>}
      </span>
    );
  }

  if (sys === "thumbs" && entry.rating != null) {
    return (
      <span className="lb-rating-row" title={entry.rating === 1 ? "Liked" : "Disliked"}>
        <span>{entry.rating === 1 ? "👍" : "👎"}</span>
        {entry.isFavorite && <span className="lb-fav-star" title="Favourite">★</span>}
      </span>
    );
  }

  // For stars_5 and head_heart, display compact Letterboxd-style stars (with ½) + numeric tooltip
  const roundedHalf = Math.round(score * 2) / 2;
  const fullStars = Math.floor(roundedHalf);
  const hasHalf = roundedHalf - fullStars === 0.5;
  const tooltip =
    sys === "head_heart" && entry.headRating != null && entry.heartRating != null
      ? `Head ${entry.headRating} · Heart ${entry.heartRating} (${score.toFixed(1)}/5)`
      : `${score.toFixed(1)}/5`;

  return (
    <span className="lb-rating-row" title={tooltip}>
      <span className="lb-stars" aria-label={tooltip}>
        {"★".repeat(fullStars)}
        {hasHalf ? "½" : ""}
      </span>
      {sys === "head_heart" && (
        <span className="lb-score-num">{score.toFixed(1)}</span>
      )}
      {entry.isFavorite && <span className="lb-fav-star" title="Favourite">★</span>}
    </span>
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
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const relogCount = entry.relogs?.length ?? 0;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="truncate">{entry.title}</h2>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        <div className="flex gap-4 items-start">
          {entry.posterUrl && (
            <img
              src={entry.posterUrl}
              alt={entry.title}
              className="w-24 rounded-lg border shrink-0"
              style={{ aspectRatio: "2 / 3", objectFit: "cover", borderColor: "var(--app-border)" }}
            />
          )}
          <div className="min-w-0 flex-1 flex flex-col gap-1.5">
            <p className="text-sm opacity-75 capitalize">
              {friendlyType(entry.type)}
              {entry.creator ? ` · ${entry.creator}` : ""}
            </p>
            <div className="text-base flex flex-wrap items-center gap-2">
              <CompactPosterRating entry={entry} />
              {relogCount > 0 && (
                <span
                  className="inline-flex items-center px-2 py-0.5 rounded-full text-xs"
                  style={{
                    background: "var(--paper-raised)",
                    border: "1px solid var(--app-border)",
                    color: "var(--app-muted)",
                  }}
                  title={`${1 + relogCount} logs (${reexperienceVerb(entry.type)} ×${relogCount})`}
                >
                  ↻ {1 + relogCount}×
                </span>
              )}
            </div>
            {entry.headRating != null && entry.heartRating != null && (
              <p className="text-xs opacity-70">
                Head {entry.headRating}/5 · Heart {entry.heartRating}/5
              </p>
            )}
            <p className="text-xs opacity-60">
              Logged {new Date(entry.dateWatched).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
                year: "numeric",
              })}
            </p>
            {entry.notes && (
              <p className="entry-note mt-2">{entry.notes}</p>
            )}
            {(entry.catalogId || actions) && (
              <div className="profile-entry-actions">
                {actions}
                {entry.catalogId && (
                  <a
                    href={`/media/${entry.catalogId}`}
                    className="text-sm font-medium"
                    style={{ color: "var(--color-accent)" }}
                  >
                    View media page <span aria-hidden="true">→</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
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

export default function ProfilePage({
  entries,
  settings,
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
  entryActions,
}: ProfilePageProps) {
  const generateUploadUrl = useMutation(api.users.generateUploadUrl);
  const updateUserProfile = useMutation(api.users.updateUserProfile);
  const updateUserSettings = useMutation(api.users.updateUserSettings);

  const initialVisibility: ProfileVisibility =
    settings.profileVisibility ?? DEFAULT_PROFILE_VISIBILITY;
  const savedShowcase: ProfileShowcaseMode = settings.profileShowcase ?? "all";

  const [editing, setEditing] = useState(false);
  const isEditing = !readOnly && (editing || !settings.displayName);
  const [activityOpen, setActivityOpen] = useState(false);
  const [activityTypeFilter, setActivityTypeFilter] = useState<"all" | MediaType>("all");
  const [activitySort, setActivitySort] = useState<ActivitySort>("dateNewest");
  const [heatmapMediaFilter, setHeatmapMediaFilter] = useState<MediaTypeFilter>("all");
  const [selectedEntry, setSelectedEntry] = useState<MediaEntry | null>(null);

  const [displayName, setDisplayName] = useState(settings.displayName ?? "");
  const [username, setUsername] = useState(settings.username ?? "");
  const [bio, setBio] = useState(settings.bio ?? "");
  const [avatarPreview, setAvatarPreview] = useState<string | undefined>(settings.avatarUrl);
  const [pendingBlob, setPendingBlob] = useState<Blob | null>(null);
  // Remembers the upload for the current pendingBlob so a failed save (e.g. a
  // taken username) doesn't upload the same avatar again on retry.
  const uploadedAvatarRef = useRef<{ blob: Blob; storageId: Id<"_storage"> } | null>(null);
  const [clearAvatar, setClearAvatar] = useState(false);
  const [visibility, setVisibility] = useState<ProfileVisibility>(initialVisibility);
  const [editShowcase, setEditShowcase] = useState<ProfileShowcaseMode>(savedShowcase);
  const [optimisticShowcase, setOptimisticShowcase] = useState<{
    mode: ProfileShowcaseMode;
    from: ProfileShowcaseMode;
  } | null>(null);
  const [savingShowcase, setSavingShowcase] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [privacy, setPrivacy] = useState<ProfilePrivacy>(settings.profilePrivacy ?? "friends");
  const [discoverable, setDiscoverable] = useState(settings.discoverable ?? false);
  const [shareNotes, setShareNotes] = useState(settings.shareNotes ?? false);

  const cleanedUsername = username.trim().toLowerCase().replace(/^@+/, "");
  const [debouncedUsername, setDebouncedUsername] = useState(cleanedUsername);
  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedUsername(cleanedUsername), 300);
    return () => window.clearTimeout(id);
  }, [cleanedUsername]);

  const savedUsername = settings.username ?? "";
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

  const showcaseItems = useMemo(() => {
    const favs = entries.filter((entry) => entry.isFavorite === true);
    if (activeShowcase === "all") {
      return sortFavorites(favs).slice(0, 5);
    }
    if (activeShowcase === "each") {
      return MEDIA_TYPE_ORDER.flatMap((type) => {
        const best = sortFavorites(favs.filter((entry) => entry.type === type))[0];
        return best ? [best] : [];
      });
    }
    return sortFavorites(favs.filter((entry) => entry.type === activeShowcase)).slice(0, 5);
  }, [entries, activeShowcase]);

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
    if (
      cleanedUsername.length > 0 &&
      !isUnchangedUsername &&
      cleanedUsername === debouncedUsername &&
      usernameAvailability &&
      !usernameAvailability.available
    ) {
      setError(usernameAvailability.reason ?? "That username is not available.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      // The server validates and normalises the handle (and reports why it was rejected).
      const cleanUsername = username.trim().replace(/^@+/, "");

      let avatarStorageId: Id<"_storage"> | undefined;
      if (pendingBlob && uploadedAvatarRef.current?.blob === pendingBlob) {
        avatarStorageId = uploadedAvatarRef.current.storageId;
      } else if (pendingBlob) {
        const uploadUrl = await generateUploadUrl({});
        const res = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": pendingBlob.type || "image/jpeg" },
          body: pendingBlob,
        });
        if (!res.ok) throw new Error("Upload failed");
        const json = (await res.json()) as { storageId: Id<"_storage"> };
        avatarStorageId = json.storageId;
        uploadedAvatarRef.current = { blob: pendingBlob, storageId: json.storageId };
      }

      await updateUserProfile({
        displayName: trimmedName,
        username: cleanUsername,
        bio: bio.trim(),
        avatarStorageId,
        clearAvatar: clearAvatar && !avatarStorageId ? true : undefined,
        profileShowcase: editShowcase,
        profileVisibility: visibility,
        profilePrivacy: privacy,
        discoverable,
        shareNotes,
      });

      setPendingBlob(null);
      setClearAvatar(false);
      setEditing(false);
      const nextHandle = cleanedUsername || undefined;
      if (nextHandle !== settings.username) {
        onUsernameChanged?.(nextHandle);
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
    setVisibility(settings.profileVisibility ?? DEFAULT_PROFILE_VISIBILITY);
    setPrivacy(settings.profilePrivacy ?? "friends");
    setDiscoverable(settings.discoverable ?? false);
    setShareNotes(settings.shareNotes ?? false);
    setEditShowcase(settings.profileShowcase ?? "all");
    setError(null);
    setEditing(true);
  };

  const activeVisibility = isEditing
    ? visibility
    : (settings.profileVisibility ?? DEFAULT_PROFILE_VISIBILITY);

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
              onClick={() => setActivityOpen(false)}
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
                  onClick={() => setSelectedEntry(entry)}
                  title={entry.title}
                >
                  <div className="lb-poster-frame">
                    {entry.posterUrl ? (
                      <img
                        src={entry.posterUrl}
                        alt={entry.title}
                        className="lb-poster-img"
                        loading="lazy"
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
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 pb-12">
      <section className="page-sheet profile-header-card">
        <h1 className="sr-only">{readOnly ? (settings.displayName || "Profile") : "Profile"}</h1>
        {!isEditing ? (
          <div className="profile-header-top">
            <div className="profile-identity">
              {settings.avatarUrl ? (
                <img src={settings.avatarUrl} alt="" className="profile-avatar-lg" />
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
                <img src={avatarPreview} alt="Avatar preview" className="avatar-preview-sm" />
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
                Username (optional, unlocks your shareable profile link)
              </label>
              <input
                id="profile-username-input"
                type="text"
                className="input w-full"
                placeholder="@yourhandle"
                aria-describedby="profile-username-status"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
              <div id="profile-username-status" className="username-feedback" aria-live="polite">
                {!cleanedUsername ? (
                  <span className="opacity-65">
                    Set a @username to unlock your shareable{" "}
                    <span className="username-url-preview">headandheart.app/u/username</span> link.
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
              <label className="block text-xs opacity-75 mb-1">Top 5 showcase</label>
              <select
                className="select w-full"
                aria-label="Top 5 showcase mode"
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

            <div>
              <label className="block text-xs opacity-75 mb-2">Show on profile</label>
              <div className="profile-toggle-grid">
                <label className="profile-toggle-item">
                  <span>Top 5 showcase</span>
                  <input
                    type="checkbox"
                    checked={visibility.showTopMovies}
                    onChange={(e) =>
                      setVisibility((v) => ({ ...v, showTopMovies: e.target.checked }))
                    }
                  />
                </label>
                <label className="profile-toggle-item">
                  <span>Journal stats</span>
                  <input
                    type="checkbox"
                    checked={visibility.showJournalStats}
                    onChange={(e) =>
                      setVisibility((v) => ({ ...v, showJournalStats: e.target.checked }))
                    }
                  />
                </label>
                <label className="profile-toggle-item">
                  <span>Contribution graph</span>
                  <input
                    type="checkbox"
                    checked={visibility.showContributionGraph}
                    onChange={(e) =>
                      setVisibility((v) => ({ ...v, showContributionGraph: e.target.checked }))
                    }
                  />
                </label>
                <label className="profile-toggle-item">
                  <span>Heatmap</span>
                  <input
                    type="checkbox"
                    checked={visibility.showHeatmapAndScatter}
                    onChange={(e) =>
                      setVisibility((v) => ({ ...v, showHeatmapAndScatter: e.target.checked }))
                    }
                  />
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs opacity-75 mb-2">Privacy</label>
              <div className="profile-toggle-grid">
                <label className="profile-toggle-item">
                  <span>Who can see my journal</span>
                  <select
                    className="select"
                    aria-label="Who can see my journal"
                    value={privacy}
                    onChange={(e) => setPrivacy(e.target.value as ProfilePrivacy)}
                  >
                    {PROFILE_PRIVACY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="profile-toggle-item">
                  <span>Let people find me by name</span>
                  <input
                    type="checkbox"
                    checked={discoverable}
                    onChange={(e) => setDiscoverable(e.target.checked)}
                  />
                </label>
                <label className="profile-toggle-item">
                  <span>Show my notes to viewers</span>
                  <input
                    type="checkbox"
                    checked={shareNotes}
                    onChange={(e) => setShareNotes(e.target.checked)}
                  />
                </label>
              </div>
              <p className="text-xs opacity-60 mt-1.5">
                Anyone with your @username can see your name, bio and photo.
                Each list has its own visibility setting, even when your journal is private.
              </p>
            </div>

            {error && <div className="error-banner">{error}</div>}

            <div className="flex justify-end gap-2">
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

      {profileLists && profileLists.length > 0 && (
        <section className="page-sheet almanac-section">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-2xl">Lists</h2>
            {!readOnly && <a className="see-all-activity-btn" href="/?view=lists">Manage lists →</a>}
          </div>
          {profileLists.map((list) => (
            <a key={list._id} className="profile-list-link" href={`/lists/${list._id}`}>
              <div className="min-w-0">
                <h3 className="text-xl">{list.name}</h3>
                {list.description && <p className="line-clamp-2 opacity-75">{list.description}</p>}
                <p className="text-sm opacity-75 capitalize">
                  {list.visibility === "friends" ? "Friends only" : list.visibility}
                  {list.isRanked && " · Ranked"}
                </p>
              </div>
              <span aria-hidden="true">→</span>
            </a>
          ))}
        </section>
      )}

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
            )}
          </div>
          {showcaseItems.length === 0 ? (
            <p className="margin-note">
              {activeShowcase === "all"
                ? "No favourites yet. Mark entries as favourite in your journal to feature up to 5 here."
                : activeShowcase === "each"
                ? "No favourites yet. Mark entries as favourite in your journal to feature your #1 pick for each media type."
                : `No favourite ${friendlyType(activeShowcase)} yet. Mark ${friendlyType(activeShowcase)} as favourite in your journal to feature up to 5 here.`}
            </p>
          ) : (
            <div className="top-movies-row">
              {showcaseItems.map(({ entry, score }, index) => (
                <button
                  type="button"
                  className="top-movie-card lb-recent-btn"
                  key={entry._id}
                  onClick={() => setSelectedEntry(entry)}
                  title={entry.title}
                >
                  <div className="top-movie-poster-wrap">
                    {entry.posterUrl ? (
                      <img src={entry.posterUrl} alt={entry.title} className="top-movie-poster" />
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
                  {score !== null && (
                    <span className="top-movie-score">{score.toFixed(1)}</span>
                  )}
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
                setActivityOpen(true);
                window.scrollTo({ top: 0, behavior: "smooth" });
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
                  onClick={() => setSelectedEntry(entry)}
                  title={entry.title}
                >
                  <div className="top-movie-poster-wrap">
                    {entry.posterUrl ? (
                      <img src={entry.posterUrl} alt={entry.title} className="top-movie-poster" />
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

      {activeVisibility.showJournalStats && (
        <Section title="Journal Stats">
          <div className="stats-grid">
            <StatCard label="Finished" value={stats.total.toString()} detail="entries" />
            <StatCard
              label="Average"
              value={stats.ratedCount > 0 ? stats.averageRating.toFixed(1) : "—"}
              detail={stats.ratedCount > 0 ? `across ${stats.ratedCount} rated` : "no ratings yet"}
            />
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
        <Section title="Heatmap">
          {hhEntries.length === 0 ? (
            <p className="margin-note">Log a Head &amp; Heart rating to see your heatmap.</p>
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
