import { useState, type ReactNode } from "react";
import type { RatingSystem } from "./types";

interface LandingPageProps {
  authCard: ReactNode;
  onNavigate: (path: "/" | "/about") => void;
  theme: "light" | "dark";
  onThemeToggle: () => void;
}

const PREVIEW_SYSTEMS: { value: RatingSystem; label: string }[] = [
  { value: "head_heart", label: "Head & Heart" },
  { value: "stars_5", label: "5 Stars" },
  { value: "score_10", label: "Out of 10" },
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
  score10?: number;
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
    score10: 10,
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
    stars: 4,
    score10: 7,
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
    return (
      <span className="card-rating card-rating-stars" style={{ color: "var(--color-peach)" }}>
        {"★".repeat(entry.stars)}
        <span className="opacity-30">{"★".repeat(5 - entry.stars)}</span>
      </span>
    );
  }
  if (system === "score_10" && entry.score10 != null) {
    return (
      <span className="card-rating" style={{ color: "var(--color-accent)" }}>
        {entry.score10}<span className="card-rating-denom">/10</span>
      </span>
    );
  }
  if (system === "thumbs" && entry.thumb != null) {
    return <span className="card-rating card-rating-thumb">{entry.thumb === 1 ? "👍" : "👎"}</span>;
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
    document.getElementById("auth-card")?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <div className="landing-wrap">
      {/* Hero */}
      <section className="landing-hero">
        <p className="landing-kicker">Movies · Books · TV · Video Games · Board Games</p>
        <h1 className="landing-title">
          One pocket journal for everything you watch, read, and play.
        </h1>
        <p className="landing-lead">
          I love tracking books and movies - but hate spreading everything across Goodreads, Storygraph, and Letterboxd. Keep it simple and put everything into HeadandHeart!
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
                <div className="entry-top">
                  <h3 className="entry-title">{entry.title}</h3>
                  <div className="entry-top-right">
                    <div className="entry-badges">
                      <span
                        className={`status-tag ${
                          entry.status === "Done" ? "status-tag-library" : "status-tag-currently"
                        }`}
                      >
                        {entry.status}
                      </span>
                      {renderDemoRating(entry, previewSystem)}
                    </div>
                  </div>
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
          <h2 className="text-2xl mb-1">What's &ldquo;Head &amp; Heart&rdquo;?</h2>
          <p className="opacity-75 mb-4">
            You can use any rating system you want in HeadandHeart. However, we recommend using the Head vs Heart system! A single star rating can often hide nuance: when you want to be clearer,
            you can rate rate intellectual craft (<strong>Head</strong>) separately from emotional resonance (
            <strong>Heart</strong>). <a href='https://indigo.spot/headandheart' className="underline">Read more about the rating method here!</a>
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
              <p>Terrible plot, horrific acting - but you still love it.</p>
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
          <a href="https://indigo.spot" target="_blank" rel="noopener noreferrer">
            Made by Indigo
          </a>
          <span aria-hidden="true">·</span>
          <button type="button" className="footer-btn" onClick={onThemeToggle}>
            {theme === "light" ? "Dark paper" : "Light paper"}
          </button>
        </div>
        <p className="footer-note">Head &amp; Heart. Your private pocket media journal.</p>
      </footer>
    </div>
  );
}
