import type { RoutePath } from "./types";

interface ImportGuidePageProps {
  isAuthenticated: boolean;
  onNavigate: (path: RoutePath, hash?: string) => void;
  onStartImport: () => void;
  theme: "light" | "dark";
  onThemeToggle: () => void;
}

interface SourceGuide {
  id: string;
  name: string;
  format: string;
  mediaLabel: string;
  exportUrl?: string;
  exportLabel?: string;
  steps: string[];
  imports: string;
}

const SOURCE_GUIDES: SourceGuide[] = [
  {
    id: "letterboxd",
    name: "Letterboxd",
    format: ".zip or .csv",
    mediaLabel: "Movies",
    exportUrl: "https://letterboxd.com/settings/data/",
    exportLabel: "Open Letterboxd export →",
    steps: [
      "Sign in and open Settings → Data (or use the direct link).",
      "Click Export Your Data to download your Letterboxd .zip archive.",
      "Drop the entire .zip straight into Head & Heart — no unzipping needed (or upload any individual CSV like diary.csv, ratings.csv, reviews.csv, watched.csv, or watchlist.csv).",
    ],
    imports:
      "Watched films, half-star ratings, written reviews/notes, tags, watchlist, and diary rewatch history.",
  },
  {
    id: "goodreads",
    name: "Goodreads",
    format: ".csv",
    mediaLabel: "Books",
    exportUrl: "https://www.goodreads.com/review/import",
    exportLabel: "Open Goodreads export →",
    steps: [
      "Open Goodreads Import / Export using the direct link.",
      "Click Export Library at the top of the page and wait a few seconds for the download link to appear.",
      "Download the CSV and drop it into Head & Heart.",
    ],
    imports:
      "Read, currently-reading, and to-read shelves, star ratings, reviews & private notes, authors, page counts, and dates.",
  },
  {
    id: "storygraph",
    name: "The StoryGraph",
    format: ".csv",
    mediaLabel: "Books",
    exportUrl: "https://app.thestorygraph.com/user-export",
    exportLabel: "Open StoryGraph export →",
    steps: [
      "Go to Manage Account → Export (or use the direct link).",
      "Generate your StoryGraph library export CSV and download it.",
      "Upload the CSV to Head & Heart.",
    ],
    imports:
      "Read, currently reading, to-read, and Did Not Finish (DNF) books, half-star ratings (quarter-stars round to the nearest half-star), reviews, tags, moods & pace notes, and read dates.",
  },
  {
    id: "imdb",
    name: "IMDb",
    format: ".csv",
    mediaLabel: "Movies · TV · Games",
    exportUrl: "https://www.imdb.com/exports/",
    exportLabel: "Open IMDb exports →",
    steps: [
      "Open IMDb Exports (or open Your Ratings / Watchlist and click Export in the menu).",
      "Download the Ratings or Watchlist CSV once it finishes generating.",
      "Drop the CSV into Head & Heart — you can import Ratings and Watchlist one after another.",
    ],
    imports:
      "Movies, TV shows, and video games, directors, watchlist entries, notes, and 1–10 scores converted automatically to half-stars (0.5–5.0).",
  },
  {
    id: "bgg",
    name: "BoardGameGeek",
    format: ".csv",
    mediaLabel: "Board Games",
    exportUrl: "https://boardgamegeek.com/",
    exportLabel: "Open BoardGameGeek →",
    steps: [
      "Sign in on BoardGameGeek and open your Collection page.",
      "Click the Download / menu button and select Download all items (.csv).",
      "Drop the downloaded collection CSV into Head & Heart.",
    ],
    imports:
      "Played and rated games into Done, want-to-play / wishlist / owned-unplayed items into Wishlist, comments, and 1–10 ratings converted to half-stars.",
  },
  {
    id: "generic",
    name: "Generic CSV & Head & Heart Backup",
    format: ".csv",
    mediaLabel: "All media types",
    steps: [
      "Export any spreadsheet (Notion, Google Sheets, Excel) as a CSV with at least a Title (or Name) column, or pick a previous Head & Heart CSV backup.",
      "Drop the file into Import Journal — Head & Heart auto-detects Type, Status, Creator/Author/Director, Rating, Notes, and Date columns.",
      "Pick a default media type and status if your spreadsheet doesn't have those columns, choose how to handle duplicates, and click Import.",
    ],
    imports:
      "Any mix of movies, books, TV shows, video games, and board games, with automatic duplicate skipping/updating and optional cover art & creator backfill.",
  },
];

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
    a: "Yes. Right after importing, Head & Heart offers a one-click cover and creator backfill powered by TMDB, OpenLibrary, and Wikipedia.",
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

      <section className="page-sheet about-section">
        <div className="import-guide-jump-head">
          <h2>Jump to your source</h2>
          <button type="button" className="btn btn-primary btn-sm" onClick={onStartImport}>
            {isAuthenticated ? "Open Import Modal" : "Start your journal & import →"}
          </button>
        </div>
        <div className="import-guide-pills">
          {SOURCE_GUIDES.map((source) => (
            <a key={source.id} href={`#${source.id}`} className="import-guide-pill">
              {source.name}
            </a>
          ))}
        </div>
        <p className="mt-3">
          Imports skip duplicates by default, preserve your original dates, notes, tags, and
          ratings, and let you backfill missing cover art &amp; creators in one click via TMDB,
          OpenLibrary, and Wikipedia.
        </p>
      </section>

      {SOURCE_GUIDES.map((source) => (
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
        <button type="button" className="btn btn-primary" onClick={onStartImport}>
          {isAuthenticated ? "Open Import Modal" : "Create your free journal & import"}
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
        <p className="footer-note">Head &amp; Heart — your pocket media journal, solo or with friends.</p>
      </footer>
    </article>
  );
}
