import { useState, type ReactNode } from "react";
import type { RatingSystem, RoutePath } from "./types";

interface LandingPageProps {
  authCard: ReactNode;
  onNavigate: (path: RoutePath, hash?: string) => void;
  theme: "light" | "dark";
  onThemeToggle: () => void;
}

const PREVIEW_SYSTEMS: { value: RatingSystem; label: string }[] = [
  { value: "head_heart", label: "Head & Heart" },
  { value: "stars_5", label: "5 Stars" },
  { value: "thumbs", label: "Thumbs" },
  { value: "none", label: "Notes only" },
];

interface DemoEntry {
  title: string;
  type: "movie" | "book" | "tvshow";
  typeLabel: string;
  creator: string;
  date: string;
  status: "Done" | "In Progress";
  progress?: { label: string; pct: number };
  head?: number;
  heart?: number;
  stars?: number;
  thumb?: 0 | 1;
  note: string;
}

const DEMO_ENTRIES: DemoEntry[] = [
  {
    title: "The Good Place",
    type: "tvshow",
    typeLabel: "TV",
    creator: "Michael Schur",
    date: "4 Dec",
    status: "Done",
    head: 4,
    heart: 5,
    stars: 5,
    thumb: 1,
    note: "One of the funniest shows I've ever watched, and it has a bunch of moral messages to boot!",
  },
  {
    title: "The Left Hand of Darkness",
    type: "book",
    typeLabel: "Book",
    creator: "Ursula K. Le Guin",
    date: "1 Dec",
    status: "In Progress",
    progress: { label: "p. 142 / 304", pct: 47 },
    note: "The Gobrin Ice is one of the best elements of worldbuilding I've ever seen in the last...",
  },
  {
    title: "The Last Viking",
    type: "movie",
    typeLabel: "Movie",
    creator: "Anders Thomas Jensen",
    date: "26 Nov",
    status: "Done",
    head: 4,
    heart: 3,
    stars: 3.5,
    thumb: 1,
    note: "Sharp dark humour. It has an unexpectedly heavy deeper meaning behind it...",
  },
];

function renderDemoRating(entry: DemoEntry, system: RatingSystem) {
  if (entry.status !== "Done" || system === "none") return null;
  if (system === "head_heart" && entry.head != null && entry.heart != null) {
    const avg = ((entry.head + entry.heart) / 2).toFixed(1);
    return <span className="card-rating" style={{ color: "var(--color-accent)" }}>{avg}</span>;
  }
  if (system === "stars_5" && entry.stars != null) {
    const full = Math.floor(entry.stars);
    const hasHalf = entry.stars - full >= 0.25 && entry.stars - full < 0.75;
    const adjustedFull = entry.stars - full >= 0.75 ? full + 1 : full;
    const empty = Math.max(0, 5 - adjustedFull - (hasHalf ? 1 : 0));
    return (
      <span className="card-rating card-rating-stars" style={{ color: "var(--color-peach)" }} title={`${entry.stars} / 5`}>
        {"★".repeat(adjustedFull)}
        {hasHalf && <span className="star-half">★</span>}
        <span className="opacity-30">{"★".repeat(empty)}</span>
      </span>
    );
  }
  if (system === "thumbs" && entry.thumb != null) {
    const liked = entry.thumb === 1;
    return (
      <span
        className={`card-rating card-rating-thumb ${liked ? "thumb-up" : "thumb-down"}`}
        aria-label={liked ? "Liked" : "Disliked"}
      >
        {liked ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2.5" y="10" width="4.5" height="10.5" rx="1.8" fill="currentColor" fillOpacity="0.22" />
            <path d="M7 10.5L10.4 3.8C10.9 2.9 12.1 2.7 12.9 3.3C13.6 3.9 13.8 4.9 13.5 5.8L12.5 9H18.2C19.8 9 20.9 10.5 20.5 12.1L19.1 18.1C18.8 19.5 17.5 20.5 16.1 20.5H7V10.5Z" fill="currentColor" fillOpacity="0.14" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="17" y="3.5" width="4.5" height="10.5" rx="1.8" fill="currentColor" fillOpacity="0.22" />
            <path d="M17 13.5L13.6 20.2C13.1 21.1 11.9 21.3 11.1 20.7C10.4 20.1 10.2 19.1 10.5 18.2L11.5 15H5.8C4.2 15 3.1 13.5 3.5 11.9L4.9 5.9C5.2 4.5 6.5 3.5 7.9 3.5H17V13.5Z" fill="currentColor" fillOpacity="0.14" />
          </svg>
        )}
      </span>
    );
  }
  return null;
}

export default function LandingPage({
  authCard,
  onNavigate,
  theme,
  onThemeToggle,
}: LandingPageProps) {
  const [previewSystem, setPreviewSystem] = useState<RatingSystem>("head_heart");

  const scrollToAuth = () => {
    try {
      sessionStorage.setItem("headandheart_open_signup", "1");
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new Event("hh-open-signup"));
    document.getElementById("auth-card")?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <div className="landing-wrap">
      {/* Hero */}
      <section className="landing-hero">
        <p className="landing-kicker">Movies · Books · TV · Video Games · Board Games</p>
        <h1 className="landing-title">
          Head &amp; Heart — One pocket media journal &amp; tracker for movies, books, TV, and games.
        </h1>
        <p className="landing-lead">
          I love tracking books and movies — but hate spreading everything across Goodreads, The StoryGraph, and Letterboxd. Keep it simple and put everything into Head &amp; Heart!
        </p>
        <div className="landing-ctas">
          <button type="button" className="btn btn-primary" onClick={scrollToAuth}>
            Start your journal — free
          </button>
          <a
            href="/about"
            className="btn btn-ghost"
            onClick={(e) => {
              e.preventDefault();
              onNavigate("/about");
            }}
          >
            Why I built this →
          </a>
        </div>
      </section>

      {/* Import Callout */}
      <section className="landing-section">
        <div className="page-sheet landing-import-callout">
          <div>
            <h2 className="text-2xl mb-1">Coming from Letterboxd, Goodreads, or StoryGraph?</h2>
            <p className="opacity-75 m-0">
              Bring your existing movies, books, TV shows, and board games in with one upload — including ratings, reviews, watchlists, and automatic cover art backfill.
            </p>
          </div>
          <a
            href="/import"
            className="btn btn-secondary btn-sm shrink-0"
            onClick={(e) => {
              e.preventDefault();
              onNavigate("/import");
            }}
          >
            See the 60-second import guide →
          </a>
        </div>
      </section>

      {/* Interactive Journal Preview */}
      <section className="landing-section" aria-label="Interactive journal preview">
        <div className="preview-header">
          <span className="preview-label">Try switching rating styles:</span>
          <div className="preview-switcher" role="tablist" aria-label="Preview rating system">
            {PREVIEW_SYSTEMS.map((sys) => (
              <button
                key={sys.value}
                type="button"
                role="tab"
                aria-selected={previewSystem === sys.value}
                className={`status-pill ${previewSystem === sys.value ? "active" : ""}`}
                onClick={() => setPreviewSystem(sys.value)}
              >
                {sys.label}
              </button>
            ))}
          </div>
        </div>

        <div className="journal-page preview-sheet">
          {DEMO_ENTRIES.map((entry) => (
            <article key={entry.title} className={`journal-entry preview-entry type-${entry.type}`}>
              <div className="entry-body">
                <div className="entry-title-row">
                  <h3 className="entry-title">{entry.title}</h3>
                  {renderDemoRating(entry, previewSystem)}
                </div>
                <div className="entry-controls">
                  <span
                    className={`status-tag ${
                      entry.status === "Done" ? "status-tag-library" : "status-tag-currently"
                    }`}
                  >
                    {entry.status}
                  </span>
                </div>
                <div className="entry-meta">
                  <span className="meta-type">{entry.typeLabel}</span>
                  <span className="meta-dot">·</span>
                  <span className="meta-creator">{entry.creator}</span>
                  <span className="meta-dot">·</span>
                  <span className="meta-date">{entry.date}</span>
                  {previewSystem === "head_heart" && entry.head != null && entry.heart != null && (
                    <>
                      <span className="meta-dot">·</span>
                      <span className="meta-hh">
                        Head {entry.head} · Heart {entry.heart}
                      </span>
                    </>
                  )}
                </div>
                {entry.progress && (
                  <div className="entry-progress">
                    <div className="progress-bar">
                      <div className="progress-fill" style={{ width: `${entry.progress.pct}%` }} />
                    </div>
                    <span className="progress-text">{entry.progress.label}</span>
                  </div>
                )}
                <p className="entry-note">{entry.note}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Head & Heart 2D Explainer */}
      <section className="landing-section">
        <div className="page-sheet">
          <h2 className="text-2xl mb-1">What&apos;s &ldquo;Head &amp; Heart&rdquo;?</h2>
          <p className="opacity-75 mb-4">
            You can use any rating system you want in Head &amp; Heart. However, we recommend using the Head vs Heart system! A single star rating can often hide nuance: when you want to be clearer,
            you can rate intellectual craft (<strong>Head</strong>) separately from emotional resonance (
            <strong>Heart</strong>).{" "}
            <a
              href="/about#method"
              className="underline"
              onClick={(e) => {
                e.preventDefault();
                onNavigate("/about", "method");
              }}
            >
              Read more about the rating method
            </a>
            .
          </p>
          <div className="quadrant-grid">
            <div className="quadrant-item">
              <span className="quadrant-score">Head 5 · Heart 2</span>
              <strong>Brilliantly crafted</strong>
              <p>Impressive craft, but maybe not enjoyable, or upsetting to watch.</p>
            </div>
            <div className="quadrant-item">
              <span className="quadrant-score">Head 2 · Heart 5</span>
              <strong>Guilty pleasure</strong>
              <p>Terrible plot, horrific acting — but you still love it.</p>
            </div>
            <div className="quadrant-item">
              <span className="quadrant-score">Head 5 · Heart 5</span>
              <strong>All-time favorite</strong>
              <p>The rare masterpiece which you have no criticism for.</p>
            </div>
            <div className="quadrant-item">
              <span className="quadrant-score">No rating</span>
              <strong>Simple and easy</strong>
              <p>Sometimes you just want to write your thoughts!</p>
            </div>
          </div>
        </div>
      </section>

      {/* Sign In / Sign Up */}
      <section id="auth-card" className="landing-auth">
        <div className="text-center mb-4">
          <h2 className="text-3xl">Open your notebook</h2>
        </div>
        {authCard}
      </section>

      {/* Footer */}
      <footer className="site-footer">
        <div className="footer-links">
          <a
            href="/about"
            onClick={(e) => {
              e.preventDefault();
              onNavigate("/about");
            }}
          >
            About
          </a>
          <span aria-hidden="true">·</span>
          <a
            href="/import"
            onClick={(e) => {
              e.preventDefault();
              onNavigate("/import");
            }}
          >
            Import Guide
          </a>
          <span aria-hidden="true">·</span>
          <a href="https://indigo.spot" target="_blank" rel="noopener noreferrer">
            Made by Indigo
          </a>
          <span aria-hidden="true">·</span>
          <button type="button" className="footer-btn" onClick={onThemeToggle}>
            {theme === "light" ? "Dark paper" : "Light paper"}
          </button>
        </div>
        <p className="footer-note">Head &amp; Heart — your pocket media journal, solo or with friends.</p>
      </footer>
    </div>
  );
}
