import type { RoutePath } from "./types";

interface AboutPageProps {
  isAuthenticated: boolean;
  onNavigate: (path: RoutePath, hash?: string) => void;
  theme: "light" | "dark";
  onThemeToggle: () => void;
}

const COLLABORATORS = [
  {
    name: "Kai Patel",
    url: "https://kaipatel.me",
    urlLabel: "kaipatel.me",
  },
] as const;

const FAQS = [
  {
    q: "Is Head & Heart free?",
    a: "Yes. Head & Heart is free to use with no ads and no paywalled stats.",
  },
  {
    q: "What media types can I track?",
    a: "You can track movies, books, TV shows, video games, and board games in a single timeline across Done, In Progress, Wishlist, and Did Not Finish.",
  },
  {
    q: "Do I have to use the 2D Head & Heart rating grid?",
    a: "Not at all. Pick Head & Heart (2D), 5 Stars (with half-stars), Thumbs up/down, or Notes only in Settings or during sign-up — and rating is always optional on every entry.",
  },
  {
    q: "Can I export my data?",
    a: "Yes. You can export your entire journal (or any status or media type) to a standard CSV file at any time, and import from Letterboxd, Goodreads, The StoryGraph, IMDb, BoardGameGeek, or CSV.",
  },
  {
    q: "Is my journal public or private?",
    a: "Your choice — keep your journal private, share with friends, or publish a shareable /u/username profile. Personal notes stay private unless you opt in.",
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
      </header>

      <section id="method" className="page-sheet about-section">
        <h2>What if we could rate media in 2D?</h2>
        <p>
          Standard 5-star or out-of-ten scales tend to flatten two very different reactions into a single rating.
        </p>
        <ul className="about-list">
          <li>
            <strong>Head:</strong> the quality of the media, i.e. how much you respect it and recognise
            its craftsmanship.
          </li>
          <li>
            <strong>Heart:</strong> how much you personally enjoyed it, regardless of other people&apos;s
            view on its &lsquo;quality&rsquo;.
          </li>
        </ul>
        <p className="mt-3">
          Splitting the two freed me from the normal pressure of &ldquo;objective&rdquo; reviews. It let me finally say that I respect something intellectually, but I just couldn&apos;t get behind it myself. It also allows me to rate guilty pleasures that I know are terrible but I can&apos;t help but love!
        </p>
        <p className="mt-3">
          However, Head &amp; Heart has grown into a personal pocket journal for{" "}
          <strong>movies, books, TV shows, video games, and board games</strong> all in one place. So, if
          you&apos;d rather use 5 Stars (with half-stars), Thumbs, or just notes with no rating at all, you
          can switch anytime in Settings or on any entry.
        </p>
      </section>

      <section className="page-sheet about-section">
        <h2>Owning your data</h2>
        <p>
          The point of tracking isn&apos;t just to have a boring list.
          The Stats view turns your journal into a 6×6 taste heatmap, histograms, logs over time,
          Wrapped, and a comparison against wider crowd ratings (via TMDB and OpenLibrary).
        </p>
        <p>
          And you can export to CSV at any time, or bring your history over from Letterboxd, Goodreads, The StoryGraph, IMDb, BoardGameGeek, or any CSV —{" "}
          <a
            href="/import"
            className="underline"
            onClick={(e) => {
              e.preventDefault();
              onNavigate("/import");
            }}
          >
            see the 60-second import guide
          </a>
          .
        </p>
      </section>

      <section className="page-sheet about-section maker-card">
        <h2>Made by Indigo Nolan</h2>
        <p>
          Head &amp; Heart is a project by <strong>Indigo Nolan</strong>.
        </p>
        <div className="flex flex-wrap gap-2 mt-3">
          <a
            href="https://indigo.spot/headandheart"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary btn-sm"
          >
            Read the original blog post →
          </a>
          <a
            href="https://indigo.spot"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-ghost btn-sm"
          >
            Visit indigo.spot
          </a>
        </div>
        {COLLABORATORS.length > 0 && (
          <div className="maker-collaborators">
            <h3>Collaborators</h3>
            <ul className="maker-collaborators-list">
              {COLLABORATORS.map((collaborator) => (
                <li key={collaborator.name} className="maker-collaborator-row">
                  <span className="maker-collaborator-name">{collaborator.name}</span>
                  {collaborator.url && (
                    <a
                      href={collaborator.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-ghost btn-sm"
                    >
                      {collaborator.urlLabel} ↗
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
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
            if (!isAuthenticated) {
              try {
                sessionStorage.setItem("headandheart_open_signup", "1");
              } catch {
                /* ignore */
              }
              onNavigate("/", "auth-card");
            } else {
              onNavigate("/");
            }
          }}
        >
          {isAuthenticated ? "Open your journal" : "Start your journal — free"}
        </a>
      </div>

      <section className="page-sheet">
        <h2 className="text-2xl mb-3">Catalogue credits</h2>
        <a href="https://www.themoviedb.org/"><img src="/tmdb.svg" width="112" alt="TMDB" /></a>
        <p className="mt-2">This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
        <p className="mt-2">
          Book information comes from <a className="underline" href="https://openlibrary.org/">Open Library</a>.
          Game summaries are from Wikipedia contributors under{" "}
          <a className="underline" href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.
          Each title page links to its source.
        </p>
      </section>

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
            href="/import"
            onClick={(e) => {
              e.preventDefault();
              onNavigate("/import");
            }}
          >
            Import Guide
          </a>
          <span aria-hidden="true">·</span>
          <a href="https://indigo.spot/headandheart" target="_blank" rel="noopener noreferrer">
            Blog post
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
        <p className="footer-note">Head &amp; Heart — your pocket media journal, solo or with friends.</p>
      </footer>
    </article>
  );
}
