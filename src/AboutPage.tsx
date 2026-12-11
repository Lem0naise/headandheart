interface AboutPageProps {
  isAuthenticated: boolean;
  onNavigate: (path: "/" | "/about") => void;
  theme: "light" | "dark";
  onThemeToggle: () => void;
}

const FAQS = [
  {
    q: "Is Head & Heart free?",
    a: "Yes — completely free to use, with no ads, no paywalled stats, and no social feeds.",
  },
  {
    q: "What media types can I track?",
    a: "Movies, books, TV shows, video games, and board games — all in one searchable timeline across Done, In Progress, and Wishlist.",
  },
  {
    q: "Do I have to use the 2D Head & Heart rating grid?",
    a: "Not at all. Pick Head & Heart (2D), 5 Stars, Out of 10, Thumbs up/down, or Notes only during sign-up or anytime in Settings. Even with a rating system active, rating is always optional.",
  },
  {
    q: "Can I export my data?",
    a: "Yes. You can export your entire journal (or any status or media type) to a standard CSV file in one click, and import it back whenever you like.",
  },
  {
    q: "Is my journal public or private?",
    a: "Completely private. Your entries, ratings, and notes are only visible to you — no follower counts, no algorithms, no performative reviews.",
  },
];

export default function AboutPage({
  isAuthenticated,
  onNavigate,
  theme,
  onThemeToggle,
}: AboutPageProps) {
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
        <h1>About Head &amp; Heart</h1>
        <p className="about-subtitle">
          A quiet pocket notebook for everything you watch, read, and play.
        </p>
      </header>

      <section className="page-sheet about-section">
        <h2>Why it exists</h2>
        <p>
          Most media trackers force you to split your memory across five different apps — one for
          movies, another for books, another for TV shows, another for video games, and a
          spreadsheet for board games. Worse, many of them feel like noisy social networks where
          logging a film or a short story turns into filling out a form for an audience.
        </p>
        <p>
          <strong>Head &amp; Heart</strong> is built around a simpler idea: when you look back on a
          year, you remember the mix of stories that shaped it together. You deserve one fast,
          private place where pressing <code>n</code> lets you jot down a title, a sentence you
          actually mean, and move on with your day.
        </p>
      </section>

      <section className="page-sheet about-section">
        <h2>How it works</h2>
        <ul className="about-list">
          <li>
            <strong>One timeline, three lightweight states:</strong> Filter between{" "}
            <em>All</em>, <em>Done</em>, <em>In Progress</em> (with page or season/episode
            tracking), and <em>Wishlist</em>.
          </li>
          <li>
            <strong>Your rating scale, never mandatory:</strong> Choose the signature 2D{" "}
            <em>Head &amp; Heart</em> grid (intellectual craft vs. emotional impact), 5 Stars, Out
            of 10, Thumbs, or pure Notes only — and skip rating any entry whenever you want.
          </li>
          <li>
            <strong>Quick lookup, zero lock-in:</strong> Search auto-fills posters, directors, and
            authors from TMDB and OpenLibrary, and your full journal exports to CSV in one click.
          </li>
        </ul>
      </section>

      <section className="page-sheet about-section maker-card">
        <h2>Made by Indigo</h2>
        <p>
          Head &amp; Heart is an independent personal project built by <strong>Indigo</strong> —
          originally made to scratch my own itch for a cozy, no-nonsense media diary that feels
          like a pocket notebook instead of a social feed.
        </p>
        <div className="mt-3">
          <a
            href="https://indigo.spot"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-ghost btn-sm"
          >
            Visit indigo.spot →
          </a>
        </div>
      </section>

      <section className="page-sheet about-section">
        <h2>Frequently asked questions</h2>
        <div className="faq-list">
          {FAQS.map((item) => (
            <div key={item.q} className="faq-item">
              <h3>{item.q}</h3>
              <p>{item.a}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="about-cta">
        <a
          href="/"
          className="btn btn-primary"
          onClick={(e) => {
            e.preventDefault();
            onNavigate("/");
          }}
        >
          {isAuthenticated ? "Open your journal" : "Start your journal — free"}
        </a>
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
          <a href="https://indigo.spot" target="_blank" rel="noopener noreferrer">
            indigo.spot
          </a>
          <span aria-hidden="true">·</span>
          <button type="button" className="footer-btn" onClick={onThemeToggle}>
            {theme === "light" ? "Dark paper" : "Light paper"}
          </button>
        </div>
        <p className="footer-note">Head &amp; Heart — your private pocket media journal.</p>
      </footer>
    </article>
  );
}
