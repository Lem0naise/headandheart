import { IMPORT_SOURCES } from "./importSources";
import type { RoutePath } from "./types";

interface ImportGuidePageProps {
  isAuthenticated: boolean;
  onNavigate: (path: RoutePath, hash?: string) => void;
  onStartImport: (sourceId?: string) => void;
  theme: "light" | "dark";
  onThemeToggle: () => void;
}

const IMPORT_FAQS = [
  {
    q: "Do I need to unzip my Letterboxd export first?",
    a: "No. Drop the entire Letterboxd .zip archive straight into Head & Heart — it merges watched.csv, diary.csv, ratings.csv, reviews.csv, and watchlist.csv automatically, including rewatches.",
  },
  {
    q: "What happens if I import the same file twice?",
    a: "By default, Head & Heart skips duplicates matching the same status, media type, and title. You can also choose to update existing entries or replace your journal.",
  },
  {
    q: "How are 1–10 ratings from IMDb or BoardGameGeek converted?",
    a: "IMDb and BoardGameGeek 1–10 scores are automatically converted to the 5-star scale with half-stars (0.5 to 5.0), and you can re-rate any entry in 2D Head & Heart whenever you like.",
  },
  {
    q: "Will my imported movies and books have cover art?",
    a: "Yes. Head & Heart matches titles already in the app first, then automatically fetches missing covers, creators, and ratings in the background — you can close the import screen and keep journaling while it finishes.",
  },
];

export default function ImportGuidePage({
  isAuthenticated,
  onNavigate,
  onStartImport,
  theme,
  onThemeToggle,
}: ImportGuidePageProps) {
  return (
    <article className="about-wrap">
      <div className="about-back">
        <a
          href="/"
          className="btn btn-ghost btn-sm"
          onClick={(e) => {
            e.preventDefault();
            onNavigate("/");
          }}
        >
          ← {isAuthenticated ? "Back to Journal" : "Back to Home"}
        </a>
      </div>

      <header className="about-hero">
        <h1>Import your library in 60 seconds</h1>
        <p className="about-subtitle">
          Bring your movies, books, TV shows, and board games from Letterboxd, Goodreads, The
          StoryGraph, IMDb, BoardGameGeek, or any CSV into one quiet journal.
        </p>
      </header>

      <section className="page-sheet about-section import-guide-how">
        <h2>How it works</h2>
        <ol className="import-guide-how-steps">
          <li>
            <span className="import-guide-how-num">1</span>
            <div>
              <strong>Download your export</strong>
              <p>Pick your app below and use its direct export link.</p>
            </div>
          </li>
          <li>
            <span className="import-guide-how-num">2</span>
            <div>
              <strong>{isAuthenticated ? "Open your journal" : "Create your free journal"}</strong>
              <p>
                {isAuthenticated
                  ? "One click takes you straight to the import screen."
                  : "It only takes a moment — then we’ll take you straight to the import screen."}
              </p>
            </div>
          </li>
          <li>
            <span className="import-guide-how-num">3</span>
            <div>
              <strong>Drop your file</strong>
              <p>We skip duplicates, keep your dates and notes, and add covers & details in the background.</p>
            </div>
          </li>
        </ol>
      </section>

      <section className="page-sheet about-section">
        <div className="import-guide-jump-head">
          <h2>Jump to your source</h2>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => onStartImport()}
          >
            {isAuthenticated ? "Open Import" : "Create journal & import →"}
          </button>
        </div>
        <div className="import-guide-pills">
          {IMPORT_SOURCES.map((source) => (
            <a key={source.id} href={`#${source.id}`} className="import-guide-pill">
              {source.shortName}
            </a>
          ))}
        </div>
        <p className="mt-3">
          Imports skip duplicates by default, preserve your original dates, notes, tags, and
          ratings, and automatically add missing covers &amp; details after import.
        </p>
      </section>

      {IMPORT_SOURCES.map((source) => (
        <section key={source.id} id={source.id} className="page-sheet about-section">
          <div className="import-guide-card-head">
            <div>
              <h2>{source.name}</h2>
              <div className="import-guide-meta">
                <span className="import-source-pill">{source.format}</span>
                <span className="import-source-pill">{source.mediaLabel}</span>
              </div>
            </div>
            {source.exportUrl && source.exportLabel && (
              <a
                href={source.exportUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                {source.exportLabel}
              </a>
            )}
          </div>

          <ol className="import-guide-steps">
            {source.steps.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>

          <p className="import-guide-imports">
            <strong>What imports:</strong> {source.imports}
          </p>

          <div className="import-guide-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onStartImport(source.id)}
            >
              {isAuthenticated
                ? `Import ${source.shortName} →`
                : `Create journal & import ${source.shortName} →`}
            </button>
          </div>
        </section>
      ))}

      <section className="page-sheet about-section">
        <h2>Frequently asked import questions</h2>
        <div className="faq-list">
          {IMPORT_FAQS.map((item) => (
            <div key={item.q} className="faq-item">
              <h3>{item.q}</h3>
              <p>{item.a}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="about-cta">
        <button type="button" className="btn btn-primary" onClick={() => onStartImport()}>
          {isAuthenticated ? "Open Import" : "Create your free journal & import"}
        </button>
      </div>

      <footer className="site-footer">
        <div className="footer-links">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate("/");
            }}
          >
            Home
          </a>
          <span aria-hidden="true">·</span>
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
        <p className="footer-note">Head &amp; Heart, your pocket media journal, solo or with friends.</p>
      </footer>
    </article>
  );
}
