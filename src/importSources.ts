export interface ImportSource {
  id: string;
  name: string;
  shortName: string;
  format: string;
  mediaLabel: string;
  exportUrl?: string;
  exportLabel?: string;
  steps: string[];
  imports: string;
  dropHint: string;
}

export const IMPORT_SOURCES: ImportSource[] = [
  {
    id: "letterboxd",
    name: "Letterboxd",
    shortName: "Letterboxd",
    format: ".zip or .csv",
    mediaLabel: "Movies",
    exportUrl: "https://letterboxd.com/settings/data/",
    exportLabel: "Open Letterboxd export →",
    steps: [
      "Sign in to Letterboxd and open Settings → Data (or use the direct link).",
      "Click Export Your Data to download your Letterboxd .zip archive.",
      "Once your journal is open, drop the .zip or any CSV (diary.csv, ratings.csv, reviews.csv, watched.csv, watchlist.csv) into the import box — no unzipping needed.",
    ],
    imports:
      "Watched films, half-star ratings, written reviews/notes, release years, tags, watchlist, and diary rewatch history.",
    dropHint: "Drop your Letterboxd .zip or .csv here, or click to browse",
  },
  {
    id: "goodreads",
    name: "Goodreads",
    shortName: "Goodreads",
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
      "Read, currently-reading, and to-read shelves, star ratings, reviews & private notes, authors, publication years, page counts, and dates.",
    dropHint: "Drop your Goodreads export CSV here, or click to browse",
  },
  {
    id: "storygraph",
    name: "The StoryGraph",
    shortName: "StoryGraph",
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
    dropHint: "Drop your StoryGraph export CSV here, or click to browse",
  },
  {
    id: "imdb",
    name: "IMDb",
    shortName: "IMDb",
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
      "Movies, TV shows, and video games, directors, release years, watchlist entries, notes, and 1–10 scores converted automatically to half-stars (0.5–5.0).",
    dropHint: "Drop your IMDb Ratings or Watchlist CSV here, or click to browse",
  },
  {
    id: "bgg",
    name: "BoardGameGeek",
    shortName: "BoardGameGeek",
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
    dropHint: "Drop your BoardGameGeek collection CSV here, or click to browse",
  },
  {
    id: "generic",
    name: "Generic CSV & Head & Heart Backup",
    shortName: "CSV",
    format: ".csv",
    mediaLabel: "All media types",
    steps: [
      "Export any spreadsheet (Notion, Google Sheets, Excel) as a CSV with at least a Title (or Name) column, or pick a previous Head & Heart CSV backup.",
      "Head & Heart auto-detects Type, Status, Creator/Author/Director, Rating, Notes, Release Year, and Date columns.",
      "Pick a default media type and status if your spreadsheet doesn't have those columns, choose how to handle duplicates, and click Import.",
    ],
    imports:
      "Any mix of movies, books, TV shows, video games, and board games, with automatic duplicate skipping/updating and optional cover art & creator backfill.",
    dropHint: "Drop a CSV or Head & Heart backup here, or click to browse",
  },
];

export function getImportSource(id?: string | null): ImportSource | null {
  if (!id) return null;
  return IMPORT_SOURCES.find((source) => source.id === id) ?? null;
}
