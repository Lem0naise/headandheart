import { useEffect, useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import {
  buildFriendComparison,
  type CompareEntryInput,
  type CompareMediaType,
  type CompareTitle,
} from "../convex/compareLogic";
import type { WorkspaceData } from "./types";
import { parseCompareSlide, serializeCompareUrl } from "./urlState";
import { HeadHeartDial } from "./HeadHeartDial";

interface CompareViewProps {
  username: string;
  isAuthenticated: boolean;
  workspace?: WorkspaceData | null;
  onBack: () => void;
  onSignIn: () => void;
}

const SLIDES = ["cover", "overlap", "disagreements", "agreements", "recommendations"] as const;
const SLIDE_LABELS = [
  "Cover & match",
  "Overlap",
  "Biggest disagreements",
  "Same wavelength",
  "Worth trying",
] as const;

function mediaEmoji(type: CompareMediaType): string {
  switch (type) {
    case "movie":
      return "🎬";
    case "book":
      return "📖";
    case "tvshow":
      return "📺";
    case "videogame":
      return "🎮";
    case "boardgame":
      return "🎲";
  }
}

function mediaLabel(type: CompareMediaType): string {
  switch (type) {
    case "movie":
      return "Movie";
    case "book":
      return "Book";
    case "tvshow":
      return "TV";
    case "videogame":
      return "Game";
    case "boardgame":
      return "Board";
  }
}

function comparisonRating(head: number | undefined, heart: number | undefined, score: number | null) {
  if (head != null && heart != null) {
    return <HeadHeartDial head={head} heart={heart} size={44} />;
  }
  return <strong>{score === null ? "Unrated" : `${score.toFixed(1)} / 5`}</strong>;
}

function CompareTitleCard({
  item,
  viewerName,
  friendName,
  showDelta,
}: {
  item: CompareTitle;
  viewerName: string;
  friendName: string;
  showDelta?: boolean;
}) {
  const delta = item.delta;
  let deltaText = "Same overall score";
  let deltaTone = "flat";
  if (delta !== null && Math.abs(delta) > 0.001) {
    const leader = delta > 0 ? viewerName : friendName;
    deltaText = `${leader} +${Math.abs(delta).toFixed(1)}`;
    deltaTone = delta > 0 ? "viewer" : "friend";
  }
  return (
    <article className="compare-title-card">
      <div className="compare-poster-wrap">
        {item.posterUrl ? (
          <img
            src={item.posterUrl}
            alt={item.title}
            className="compare-poster"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="compare-poster-fallback" aria-hidden="true">
            <span>{mediaEmoji(item.type)}</span>
          </div>
        )}
      </div>
      <div className="compare-title-info">
        <div className="compare-title-heading">
          <h3 className="compare-title">{item.title}</h3>
          <span className="compare-type-chip">
            {mediaLabel(item.type)}
          </span>
        </div>
        {item.creator && <p className="compare-creator">{item.creator}</p>}
        <div className="compare-scores-row">
          <div className="compare-score-box viewer">
            <span className="compare-score-label">{viewerName}</span>
            <span className="compare-score-main">
              {comparisonRating(item.viewerHead, item.viewerHeart, item.viewerScore)}
            </span>
          </div>
          <div className="compare-score-box friend">
            <span className="compare-score-label">{friendName}</span>
            <span className="compare-score-main">
              {comparisonRating(item.friendHead, item.friendHeart, item.friendScore)}
            </span>
          </div>
        </div>
        {showDelta && (
          <span className={`compare-delta-chip ${deltaTone}`}>{deltaText}</span>
        )}
      </div>
    </article>
  );
}

export default function CompareView({
  username,
  isAuthenticated,
  workspace,
  onBack,
  onSignIn,
}: CompareViewProps) {
  const queryResult = useQuery(
    api.compare.getFriendComparisonData,
    isAuthenticated ? { username } : "skip"
  );
  const result = useMemo(() => {
    if (!queryResult) return queryResult;
    if (!queryResult.available) return queryResult;
    if (!workspace) return undefined;
    const viewerEntries: CompareEntryInput[] = workspace.library.map((entry) => ({
      catalogId: entry.catalogId,
      title: entry.title,
      type: entry.type,
      headRating: entry.headRating,
      heartRating: entry.heartRating,
      rating: entry.rating,
      ratingSystem: entry.ratingSystem,
      dateWatched: entry.dateWatched,
      creator: entry.creator,
      posterUrl: entry.posterUrl,
      isFavorite: entry.isFavorite,
    }));
    return {
      available: true as const,
      viewer: queryResult.viewer,
      friend: queryResult.friend,
      comparison: buildFriendComparison(viewerEntries, queryResult.friendEntries),
    };
  }, [queryResult, workspace]);
  const [slideIndex, setSlideIndex] = useState(() =>
    parseCompareSlide(typeof window === "undefined" ? "" : window.location.search)
  );
  const [viewMode, setViewMode] = useState<"slides" | "sheet">("slides");

  const goToSlide = (next: number) => {
    const clamped = Math.max(0, Math.min(SLIDES.length - 1, next));
    setSlideIndex(clamped);
    if (typeof window !== "undefined") {
      const url = serializeCompareUrl(username, clamped);
      if (`${window.location.pathname}${window.location.search}` !== url) {
        window.history.replaceState({}, "", url);
      }
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector(".modal-overlay")) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        onBack();
        return;
      }
      if (viewMode !== "slides") return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setSlideIndex((prev) => {
          const next = Math.min(SLIDES.length - 1, prev + 1);
          const url = serializeCompareUrl(username, next);
          window.history.replaceState({}, "", url);
          return next;
        });
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setSlideIndex((prev) => {
          const next = Math.max(0, prev - 1);
          const url = serializeCompareUrl(username, next);
          window.history.replaceState({}, "", url);
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onBack, username, viewMode]);

  const viewerName =
    result && result.available ? result.viewer.displayName || "You" : "You";

  const matchPercent =
    result && result.available ? result.comparison.tasteMatchPercent : null;

  const ringStyle = useMemo(
    () => ({
      background: `conic-gradient(var(--color-primary) ${matchPercent ?? 0}%, var(--tape) 0)`,
    }),
    [matchPercent]
  );

  if (!isAuthenticated) {
    return (
      <div className="collection-content">
        <section className="page-sheet empty-state">
          <p className="empty-line">Sign in to compare your journal with a friend.</p>
          <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
            <button type="button" className="btn btn-primary btn-sm" onClick={onSignIn}>
              Sign in
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
              ← Back
            </button>
          </div>
        </section>
      </div>
    );
  }

  if (result === undefined) {
    return (
      <div className="collection-content">
        <div className="page-sheet compare-loading" role="status" aria-label="Loading comparison">
          <div className="loading-line animate-pulse" style={{ width: "45%" }} />
          <div className="loading-line loading-line-notes animate-pulse" style={{ width: "75%" }} />
          <div className="loading-line loading-line-short animate-pulse" style={{ width: "55%" }} />
        </div>
      </div>
    );
  }

  if (!result.available) {
    const message =
      result.reason === "friends_only"
        ? `Compare is only available with accepted friends. Add @${username} as a friend first.`
        : result.reason === "private"
        ? "This journal is private."
        : result.reason === "self"
        ? "You can't compare your journal with yourself — pick a friend's profile."
        : result.reason === "sign_in"
        ? "Sign in to compare journals."
        : `No journaler found at @${username}.`;
    return (
      <div className="collection-content">
        <section className="page-sheet empty-state">
          <p className="empty-line">{message}</p>
          <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
            {result.reason === "sign_in" && (
              <button type="button" className="btn btn-primary btn-sm" onClick={onSignIn}>
                Sign in
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
              ← Back
            </button>
          </div>
        </section>
      </div>
    );
  }

  const { comparison, friend, viewer } = result;
  const maxSharedType = Math.max(
    1,
    ...comparison.sharedTypeCounts.map((item) => item.count)
  );
  const totalSharedTypes = Math.max(
    1,
    comparison.sharedTypeCounts.reduce((sum, item) => sum + item.count, 0)
  );

  const renderCover = () => (
    <article key="cover" className="page-sheet compare-slide">
      <div className="compare-slide-topline">
        <span className="compare-kicker">Taste check</span>
        <span className="margin-note text-sm">@{friend.username ?? username}</span>
      </div>
      <div className="compare-cover-grid">
        <div className="compare-cover-copy">
          <h1 className="compare-heading">
            You &amp; {friend.displayName}
          </h1>
          <p className="compare-lead">
            {comparison.sharedCount === 0
              ? "You haven't logged any of the same finished titles yet — add a few and check back."
              : comparison.sharedCount === 1
              ? "You've both finished 1 of the same title."
              : `You've both finished ${comparison.sharedCount} of the same titles.`}
          </p>
          <div className="compare-avatars-row">
            <div className="compare-avatar-chip">
              {viewer.avatarUrl ? (
                <img src={viewer.avatarUrl} alt="" className="compare-avatar" loading="lazy" decoding="async" />
              ) : (
                <span className="compare-avatar-placeholder">
                  {(viewer.displayName || "Y").slice(0, 1).toUpperCase()}
                </span>
              )}
              <span>{viewer.displayName || "You"}</span>
            </div>
            <span className="compare-avatar-amp" aria-hidden="true">&amp;</span>
            <div className="compare-avatar-chip">
              {friend.avatarUrl ? (
                <img src={friend.avatarUrl} alt="" className="compare-avatar" loading="lazy" decoding="async" />
              ) : (
                <span className="compare-avatar-placeholder">
                  {(friend.displayName || "?").slice(0, 1).toUpperCase()}
                </span>
              )}
              <span>{friend.displayName}</span>
            </div>
          </div>
        </div>
        <div className="compare-match-wrap">
          <div
            className="compare-match-ring"
            style={ringStyle}
            role="img"
            aria-label={
              matchPercent === null
                ? "No shared ratings yet"
                : `${matchPercent}% taste match`
            }
          >
            <div className="compare-match-inner">
              <strong>{matchPercent === null ? "—" : `${matchPercent}%`}</strong>
              <span>taste match</span>
            </div>
          </div>
          <p className="compare-match-caption">
            {matchPercent === null
              ? "Rate a few shared titles to unlock your match score."
              : `Based on ${comparison.sharedRatedCount} shared rated ${
                  comparison.sharedRatedCount === 1 ? "title" : "titles"
                }.`}
          </p>
        </div>
      </div>
    </article>
  );

  const renderOverlap = () => (
    <article key="overlap" className="page-sheet compare-slide">
      <div className="compare-slide-topline">
        <span className="compare-kicker">02 · Overlap</span>
      </div>
      <h2 className="compare-slide-heading">How much you have in common</h2>
      <div className="compare-stat-grid">
        <div className="compare-stat-card">
          <span>Shared</span>
          <strong>{comparison.sharedCount}</strong>
          <small>finished titles</small>
        </div>
        <div className="compare-stat-card">
          <span>Overlap</span>
          <strong>{comparison.overlapPercent}%</strong>
          <small>of {comparison.unionCount} combined</small>
        </div>
        <div className="compare-stat-card">
          <span>Only you</span>
          <strong>{comparison.onlyViewerCount}</strong>
          <small>unique to your journal</small>
        </div>
        <div className="compare-stat-card">
          <span>Only {friend.displayName}</span>
          <strong>{comparison.onlyFriendCount}</strong>
          <small>unique to theirs</small>
        </div>
      </div>

      <div className="compare-section-block">
        <h3 className="stats-section-title !mb-2">Shared media mix</h3>
        {comparison.sharedTypeCounts.length === 0 ? (
          <p className="margin-note">No shared titles yet.</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {comparison.sharedTypeCounts.map((row) => {
              const share = Math.round((row.count / totalSharedTypes) * 100);
              return (
                <div key={row.type} className="flex flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="font-medium">{mediaLabel(row.type)}</span>
                    <span style={{ color: "var(--app-muted)" }}>
                      <strong style={{ color: "var(--app-text)" }}>{row.count}</strong> ({share}%)
                    </span>
                  </div>
                  <div className="chart-bar-track !h-2">
                    <div
                      className="chart-bar-fill"
                      style={{
                        width: `${Math.max(8, Math.round((row.count / maxSharedType) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </article>
  );

  const renderDisagreements = () => (
    <article key="disagreements" className="page-sheet compare-slide">
      <div className="compare-slide-topline">
        <span className="compare-kicker">03 · Biggest disagreements</span>
      </div>
      <h2 className="compare-slide-heading">Where your tastes split</h2>
      {comparison.disagreements.length === 0 ? (
        <p className="margin-note">
          {comparison.sharedRatedCount === 0
            ? "You don't have any shared rated titles yet. Rate some of the same things to compare."
            : "Your overall scores match on every shared title."}
        </p>
      ) : (
        <div className="compare-title-list">
          {comparison.disagreements.map((item) => (
            <CompareTitleCard
              key={`${item.type}-${item.title}`}
              item={item}
              viewerName={viewerName}
              friendName={friend.displayName}
              showDelta
            />
          ))}
        </div>
      )}
    </article>
  );

  const renderAgreements = () => (
    <article key="agreements" className="page-sheet compare-slide">
      <div className="compare-slide-topline">
        <span className="compare-kicker">04 · Same wavelength</span>
      </div>
      <h2 className="compare-slide-heading">Your closest calls</h2>
      {comparison.agreements.length === 0 ? (
        <p className="margin-note">
          Once you both rate the same title, your closest opinions will land here.
        </p>
      ) : (
        <div className="compare-title-list compact">
          {comparison.agreements.map((item) => (
            <CompareTitleCard
              key={`${item.type}-${item.title}`}
              item={item}
              viewerName={viewerName}
              friendName={friend.displayName}
              showDelta
            />
          ))}
        </div>
      )}
      {comparison.sharedFavorites.length > 0 && (
        <div className="compare-section-block">
          <h3 className="stats-section-title !mb-2">Shared favourites</h3>
          <div className="compare-chip-row">
            {comparison.sharedFavorites.map((item) => (
              <span key={`${item.type}-${item.title}`} className="compare-fav-chip">
                ★ {item.title}
              </span>
            ))}
          </div>
        </div>
      )}
    </article>
  );

  const renderRecommendations = () => (
    <article key="recommendations" className="page-sheet compare-slide">
      <div className="compare-slide-topline">
        <span className="compare-kicker">05 · Worth trying</span>
      </div>
      <h2 className="compare-slide-heading">Loved by {friend.displayName}</h2>
      {comparison.recommendations.length === 0 ? (
        <p className="margin-note">
          Nothing new to recommend — you've already logged everything they rated highly.
        </p>
      ) : (
        <div className="compare-recs">
          {comparison.recommendations.map((item) => (
            <div key={`${item.type}-${item.title}`} className="compare-rec-card">
              <div className="compare-rec-poster">
                {item.posterUrl ? (
                  <img
                    src={item.posterUrl}
                    alt={item.title}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span aria-hidden="true">{mediaEmoji(item.type)}</span>
                )}
              </div>
              <div className="min-w-0">
                <strong className="compare-rec-title">{item.title}</strong>
                <div className="compare-rec-meta">
                  {item.creator ? `${item.creator} · ` : ""}
                  {mediaLabel(item.type)}
                </div>
                <span className="compare-rec-score">
                  {friend.displayName}: {comparisonRating(item.friendHead, item.friendHeart, item.friendScore)}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </article>
  );

  const slides = [
    renderCover(),
    renderOverlap(),
    renderDisagreements(),
    renderAgreements(),
    renderRecommendations(),
  ];

  return (
    <div
      className={
        viewMode === "slides"
          ? "collection-content compare-view compare-story"
          : "collection-content compare-view"
      }
    >
      <div className="compare-toolbar">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
          ← Back to profile
        </button>
        <div className="flex items-center gap-2">
          <span className="margin-note text-sm hidden sm:inline">
            {SLIDE_LABELS[slideIndex]}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setViewMode(viewMode === "slides" ? "sheet" : "slides")}
          >
            {viewMode === "slides" ? "View all" : "Slides"}
          </button>
        </div>
      </div>

      {viewMode === "slides" ? (
        <>
          {slides[slideIndex]}
          <div className="compare-nav">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => goToSlide(slideIndex - 1)}
              disabled={slideIndex === 0}
            >
              ← Previous
            </button>
            <div className="compare-dots" role="tablist" aria-label="Comparison slides">
              {SLIDES.map((id, idx) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={slideIndex === idx}
                  aria-label={SLIDE_LABELS[idx]}
                  className={`compare-dot ${slideIndex === idx ? "active" : ""}`}
                  onClick={() => goToSlide(idx)}
                />
              ))}
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => goToSlide(slideIndex + 1)}
              disabled={slideIndex === SLIDES.length - 1}
            >
              Next →
            </button>
          </div>
        </>
      ) : (
        <div className="compare-sheet">
          {slides.map((slide, idx) => (
            <div key={SLIDES[idx]}>{slide}</div>
          ))}
        </div>
      )}
    </div>
  );
}
