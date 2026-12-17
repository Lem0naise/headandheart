import { strFromU8, Unzip, UnzipInflate } from "fflate";
import type { Id } from "../convex/_generated/dataModel";
import { normalizeTag, type MediaType, type RatingSystem, type RelogEntry } from "./types";

export type ImportSourceId =
  | "headandheart"
  | "letterboxd_zip"
  | "letterboxd_csv"
  | "goodreads"
  | "storygraph"
  | "imdb"
  | "bgg"
  | "generic";

export type ImportedRow =
  | {
      status: "library";
      catalogId?: Id<"catalog">;
      title: string;
      type: MediaType;
      date: number;
      wishlistedAt?: number;
      startedAt?: number;
      creator?: string;
      notes?: string;
      notesSpoiler?: boolean;
      releaseYear?: number;
      posterUrl?: string;
      tags?: string[];
      headRating?: number;
      heartRating?: number;
      rating?: number;
      ratingSystem?: RatingSystem;
      isFavorite?: boolean;
      relogs?: RelogEntry[];
    }
  | {
      status: "wishlist";
      catalogId?: Id<"catalog">;
      title: string;
      type: MediaType;
      date: number;
      startedAt?: number;
      creator?: string;
      notes?: string;
      notesSpoiler?: boolean;
      releaseYear?: number;
      posterUrl?: string;
      tags?: string[];
    }
  | {
      status: "currently";
      catalogId?: Id<"catalog">;
      title: string;
      type: MediaType;
      date: number;
      wishlistedAt?: number;
      creator?: string;
      notes?: string;
      notesSpoiler?: boolean;
      releaseYear?: number;
      posterUrl?: string;
      tags?: string[];
      progress: number;
      totalPages?: number;
      totalEpisodes?: number;
      currentSeason?: number;
      currentEpisode?: number;
    }
  | {
      status: "dnf";
      catalogId?: Id<"catalog">;
      title: string;
      type: MediaType;
      date: number;
      wishlistedAt?: number;
      startedAt?: number;
      creator?: string;
      notes?: string;
      notesSpoiler?: boolean;
      releaseYear?: number;
      reason?: string;
      posterUrl?: string;
      tags?: string[];
      progress?: number;
      totalPages?: number;
      totalEpisodes?: number;
      currentSeason?: number;
      currentEpisode?: number;
    };

export interface ImportSummary {
  total: number;
  library: number;
  currently: number;
  wishlist: number;
  dnf: number;
  rated: number;
  withNotes: number;
  missingPosters: number;
}

export interface ParseResult {
  source: ImportSourceId;
  sourceLabel: string;
  rows: ImportedRow[];
  dnfRows: ImportedRow[];
  warnings: string[];
  summary: ImportSummary;
}

export interface GenericImportOptions {
  defaultType: MediaType;
  defaultStatus: "library" | "currently" | "wishlist" | "dnf";
}

const VALID_MEDIA_TYPES: readonly MediaType[] = [
  "movie",
  "book",
  "tvshow",
  "videogame",
  "boardgame",
];

const VALID_RATING_SYSTEMS: readonly RatingSystem[] = [
  "head_heart",
  "stars_5",
  "thumbs",
  "none",
];

const CANONICAL_REQUIRED_HEADERS = [
  "status",
  "title",
  "type",
  "headrating",
  "heartrating",
  "date",
  "notes",
  "posterurl",
  "progress",
  "totalpages",
  "totalepisodes",
];

export function normalizeTitleKey(title: string): string {
  return title
    .trim()
    .toLocaleLowerCase()
    .replace(/\s+/g, " ");
}

function normalizeHeaderKey(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function parseCsvRecords(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, "");
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      record.push(field);
      field = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[i + 1] === "\n") i++;
      record.push(field);
      field = "";
      if (record.some((value) => value.trim())) records.push(record);
      record = [];
    } else {
      field += char;
    }
  }
  record.push(field);
  if (record.some((value) => value.trim())) records.push(record);
  return records;
}

interface CsvTable {
  headers: string[];
  rawHeaders: string[];
  rows: string[][];
  col: (row: string[], ...candidates: string[]) => string;
  hasAny: (...candidates: string[]) => boolean;
}

function toCsvTable(text: string): CsvTable {
  const records = parseCsvRecords(text);
  const rawHeaders = records.shift()?.map((h) => h.replace(/^\uFEFF/, "").trim()) ?? [];
  const headers = rawHeaders.map(normalizeHeaderKey);
  const indexMap = new Map<string, number>();
  headers.forEach((h, idx) => {
    if (h && !indexMap.has(h)) indexMap.set(h, idx);
  });

  const col = (row: string[], ...candidates: string[]) => {
    for (const candidate of candidates) {
      const idx = indexMap.get(normalizeHeaderKey(candidate));
      if (idx !== undefined) {
        const val = row[idx]?.trim() ?? "";
        if (val !== "") return val;
      }
    }
    return "";
  };

  const hasAny = (...candidates: string[]) =>
    candidates.some((c) => indexMap.has(normalizeHeaderKey(c)));

  return { headers, rawHeaders, rows: records, col, hasAny };
}

function parseFlexibleDate(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  // Handle YYYY/MM/DD or YYYY-MM-DD cleanly in UTC noon to avoid timezone date shifts
  const ymd = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return Date.UTC(year, month - 1, day, 12, 0, 0);
    }
  }

  // Handle YYYY/MM or YYYY-MM
  const ym = /^(\d{4})[-/](\d{1,2})$/.exec(trimmed);
  if (ym) {
    const year = Number(ym[1]);
    const month = Number(ym[2]);
    if (month >= 1 && month <= 12) {
      return Date.UTC(year, month - 1, 15, 12, 0, 0);
    }
  }

  // Handle plain 4-digit year
  const yOnly = /^(\d{4})$/.exec(trimmed);
  if (yOnly) {
    return Date.UTC(Number(yOnly[1]), 5, 15, 12, 0, 0);
  }

  const parsed = new Date(trimmed).getTime();
  return Number.isFinite(parsed) ? parsed : undefined;
}

function cleanHtmlNotes(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const cleaned = trimmed
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned || undefined;
}

function roundHalfStar(value: number): number {
  const rounded = Math.round(value * 2) / 2;
  return Math.max(0.5, Math.min(5, rounded));
}

function score10ToHalfStars(value: number): number {
  return roundHalfStar(value / 2);
}

function parsePositiveInt(raw: string): number | undefined {
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
}

export function summarizeRows(rows: ImportedRow[]): ImportSummary {
  let library = 0;
  let currently = 0;
  let wishlist = 0;
  let dnf = 0;
  let rated = 0;
  let withNotes = 0;
  let missingPosters = 0;

  for (const row of rows) {
    if (row.status === "library") {
      library++;
      if (
        (row.headRating !== undefined && row.heartRating !== undefined) ||
        row.rating !== undefined
      ) {
        rated++;
      }
    } else if (row.status === "currently") {
      currently++;
    } else if (row.status === "dnf") {
      dnf++;
    } else {
      wishlist++;
    }
    if (row.notes) withNotes++;
    if (!row.posterUrl) missingPosters++;
  }

  return {
    total: rows.length,
    library,
    currently,
    wishlist,
    dnf,
    rated,
    withNotes,
    missingPosters,
  };
}

function parseReleaseYearInput(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const match = /^(\d{4})(?:$|[-/])/.exec(trimmed);
  if (!match) return undefined;
  const year = Number(match[1]);
  return Number.isInteger(year) && year >= 1000 && year <= 2100 ? year : undefined;
}

function parseBooleanFlag(raw: string): boolean | undefined {
  const normalized = raw.trim().toLowerCase();
  if (["true", "1", "yes", "y"].includes(normalized)) return true;
  if (["false", "0", "no", "n"].includes(normalized)) return false;
  return undefined;
}

function parseTagList(raw: string): string[] | undefined {
  if (!raw.trim()) return undefined;
  const parts = raw
    .split(/[|,]/)
    .map((t) => normalizeTag(t))
    .filter(Boolean);
  const unique = Array.from(new Set(parts)).slice(0, 10);
  return unique.length > 0 ? unique : undefined;
}

function parseCanonicalRelogs(raw: string): RelogEntry[] | undefined {
  if (!raw.trim()) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return undefined;
    const valid: RelogEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const date = typeof obj.date === "number" && Number.isFinite(obj.date) ? obj.date : undefined;
      if (date === undefined) continue;

      const rawRatingSystem = typeof obj.ratingSystem === "string" ? obj.ratingSystem : undefined;
      const isLegacyScore10 = rawRatingSystem === "score_10";
      const ratingSystem: RatingSystem | undefined = isLegacyScore10
        ? "stars_5"
        : rawRatingSystem && VALID_RATING_SYSTEMS.includes(rawRatingSystem as RatingSystem)
          ? (rawRatingSystem as RatingSystem)
          : undefined;

      const headRating =
        typeof obj.headRating === "number" &&
        Number.isInteger(obj.headRating) &&
        obj.headRating >= 0 &&
        obj.headRating <= 5
          ? obj.headRating
          : undefined;
      const heartRating =
        typeof obj.heartRating === "number" &&
        Number.isInteger(obj.heartRating) &&
        obj.heartRating >= 0 &&
        obj.heartRating <= 5
          ? obj.heartRating
          : undefined;

      let rating: number | undefined;
      if (typeof obj.rating === "number" && Number.isFinite(obj.rating)) {
        if (isLegacyScore10) {
          rating = score10ToHalfStars(obj.rating);
        } else if (ratingSystem === "stars_5") {
          rating = obj.rating > 0 ? roundHalfStar(obj.rating) : undefined;
        } else if (ratingSystem === "thumbs") {
          rating = obj.rating ? 1 : 0;
        }
      }

      valid.push({
        id:
          typeof obj.id === "string" && obj.id
            ? obj.id
            : `relog-${date}-${valid.length}`,
        date,
        headRating,
        heartRating,
        rating,
        ratingSystem,
        notes: typeof obj.notes === "string" && obj.notes.trim() ? obj.notes.trim() : undefined,
        notesSpoiler: obj.notesSpoiler === true ? true : undefined,
      });
    }
    valid.sort((a, b) => b.date - a.date);
    return valid.length > 0 ? valid : undefined;
  } catch {
    return undefined;
  }
}

function parseCanonicalTable(table: CsvTable): ParseResult {
  const rows: ImportedRow[] = [];
  const warnings: string[] = [];
  let skippedInvalid = 0;

  for (const row of table.rows) {
    const status = table.col(row, "status");
    const title = table.col(row, "title");
    const type = table.col(row, "type") as MediaType;
    if (
      !title ||
      !["library", "wishlist", "currently", "dnf"].includes(status) ||
      !VALID_MEDIA_TYPES.includes(type)
    ) {
      skippedInvalid++;
      continue;
    }

    const date = parseFlexibleDate(table.col(row, "date")) ?? Date.now();
    const wishlistedAt = parseFlexibleDate(table.col(row, "wishlistedAt"));
    const startedAt = parseFlexibleDate(table.col(row, "startedAt"));
    const catalogId = table.col(row, "catalogId") || undefined;
    const common = {
      title,
      type,
      date,
      creator: table.col(row, "creator") || undefined,
      notes: table.col(row, "notes") || undefined,
      notesSpoiler: parseBooleanFlag(table.col(row, "notesSpoiler")) ? true : undefined,
      releaseYear: parseReleaseYearInput(table.col(row, "releaseYear", "Year")),
      posterUrl: table.col(row, "posterUrl") || undefined,
      tags: parseTagList(table.col(row, "tags")),
      catalogId: catalogId as Id<"catalog"> | undefined,
    };

    if (status === "library") {
      const hrRaw = table.col(row, "headRating");
      const htrRaw = table.col(row, "heartRating");
      const rRaw = table.col(row, "rating");
      const rsRaw = table.col(row, "ratingSystem");
      const isLegacyScore10 = rsRaw === "score_10";

      const headNum = hrRaw ? Number(hrRaw) : undefined;
      const heartNum = htrRaw ? Number(htrRaw) : undefined;
      const headRating =
        headNum !== undefined && Number.isInteger(headNum) && headNum >= 0 && headNum <= 5
          ? headNum
          : undefined;
      const heartRating =
        heartNum !== undefined && Number.isInteger(heartNum) && heartNum >= 0 && heartNum <= 5
          ? heartNum
          : undefined;

      const ratingSystem: RatingSystem | undefined = isLegacyScore10
        ? "stars_5"
        : rsRaw && VALID_RATING_SYSTEMS.includes(rsRaw as RatingSystem)
          ? (rsRaw as RatingSystem)
          : undefined;
      const rNum = rRaw ? Number(rRaw) : undefined;
      let rating = rNum !== undefined && Number.isFinite(rNum) ? rNum : undefined;
      if (rating !== undefined && isLegacyScore10) {
        rating = score10ToHalfStars(rating);
      } else if (rating !== undefined && ratingSystem === "stars_5") {
        rating = rating > 0 ? roundHalfStar(rating) : undefined;
      } else if (rating !== undefined && ratingSystem === "thumbs") {
        rating = rating ? 1 : 0;
      } else {
        rating = undefined;
      }

      const favRaw = table.col(row, "isFavorite").toLowerCase();
      const isFavorite = favRaw === "true" || favRaw === "1" ? true : undefined;
      const relogs = parseCanonicalRelogs(table.col(row, "relogs"));

      rows.push({
        status: "library",
        ...common,
        wishlistedAt,
        startedAt,
        headRating,
        heartRating,
        rating,
        ratingSystem,
        isFavorite,
        relogs,
      });
    } else if (status === "currently") {
      const numOrUndef = (key: string) => {
        const raw = table.col(row, key);
        if (!raw) return undefined;
        const n = Number(raw);
        return Number.isFinite(n) ? n : undefined;
      };
      rows.push({
        status: "currently",
        ...common,
        wishlistedAt,
        progress: numOrUndef("progress") ?? 0,
        totalPages: numOrUndef("totalPages"),
        totalEpisodes: numOrUndef("totalEpisodes"),
        currentSeason: numOrUndef("currentSeason"),
        currentEpisode: numOrUndef("currentEpisode"),
      });
    } else if (status === "dnf") {
      const numOrUndef = (key: string) => {
        const raw = table.col(row, key);
        if (!raw) return undefined;
        const n = Number(raw);
        return Number.isFinite(n) ? n : undefined;
      };
      rows.push({
        status: "dnf",
        ...common,
        wishlistedAt,
        startedAt,
        reason: table.col(row, "reason") || undefined,
        progress: numOrUndef("progress"),
        totalPages: numOrUndef("totalPages"),
        totalEpisodes: numOrUndef("totalEpisodes"),
        currentSeason: numOrUndef("currentSeason"),
        currentEpisode: numOrUndef("currentEpisode"),
      });
    } else {
      rows.push({
        status: "wishlist",
        ...common,
        startedAt,
      });
    }
  }

  if (skippedInvalid > 0) {
    warnings.push(`Skipped ${skippedInvalid} row${skippedInvalid === 1 ? "" : "s"} missing required fields.`);
  }

  return {
    source: "headandheart",
    sourceLabel: "Head & Heart CSV",
    rows,
    dnfRows: [],
    warnings,
    summary: summarizeRows(rows),
  };
}

function parseGoodreadsTable(table: CsvTable): ParseResult {
  const rows: ImportedRow[] = [];
  const warnings: string[] = [];

  for (const row of table.rows) {
    const title = table.col(row, "Title");
    if (!title) continue;

    const shelf = table.col(row, "Exclusive Shelf").toLowerCase();
    const author = table.col(row, "Author", "Author l-f") || undefined;
    const dateRead = parseFlexibleDate(table.col(row, "Date Read"));
    const dateAdded = parseFlexibleDate(table.col(row, "Date Added"));
    const ratingNum = Number(table.col(row, "My Rating"));
    const hasRating = Number.isFinite(ratingNum) && ratingNum >= 1 && ratingNum <= 5;
    const totalPages = parsePositiveInt(table.col(row, "Number of Pages"));

    const review = cleanHtmlNotes(table.col(row, "My Review"));
    const privateNotes = cleanHtmlNotes(table.col(row, "Private Notes"));
    const notes = [review, privateNotes].filter(Boolean).join("\n\n") || undefined;
    const releaseYear = parseReleaseYearInput(
      table.col(row, "Original Publication Year", "Publication Year", "Year Published", "Published", "Year")
    );

    if (shelf === "currently-reading") {
      rows.push({
        status: "currently",
        title,
        type: "book",
        date: dateAdded ?? Date.now(),
        creator: author,
        notes,
        releaseYear,
        progress: 0,
        totalPages,
      });
    } else if (shelf === "to-read" || (!shelf && !hasRating && !dateRead)) {
      rows.push({
        status: "wishlist",
        title,
        type: "book",
        date: dateAdded ?? Date.now(),
        creator: author,
        notes,
        releaseYear,
      });
    } else if (shelf === "read" || hasRating || dateRead) {
      const finishedDate = dateRead ?? dateAdded ?? Date.now();
      rows.push({
        status: "library",
        title,
        type: "book",
        date: finishedDate,
        wishlistedAt: dateAdded && dateRead && dateAdded < dateRead ? dateAdded : undefined,
        creator: author,
        notes,
        releaseYear,
        rating: hasRating ? roundHalfStar(ratingNum) : undefined,
        ratingSystem: hasRating ? "stars_5" : undefined,
      });
    } else {
      // Custom exclusive shelf without rating/date -> wishlist
      rows.push({
        status: "wishlist",
        title,
        type: "book",
        date: dateAdded ?? Date.now(),
        creator: author,
        notes,
        releaseYear,
      });
    }
  }

  return {
    source: "goodreads",
    sourceLabel: "Goodreads Export",
    rows,
    dnfRows: [],
    warnings,
    summary: summarizeRows(rows),
  };
}

function parseStoryGraphDatesRead(raw: string): { startedAt?: number; finishedAt?: number } {
  if (!raw.trim()) return {};
  // StoryGraph formats Dates Read like "2024/03/01-2024/03/12", "2024/05/12-" (open-ended), or comma-separated spans
  const spans = raw.split(",").map((s) => s.trim()).filter(Boolean);
  const lastSpan = spans[spans.length - 1];
  if (!lastSpan) return {};

  const matches = lastSpan.match(/\d{4}[/-]\d{1,2}[/-]\d{1,2}/g);
  if (!matches || matches.length === 0) {
    return { finishedAt: parseFlexibleDate(lastSpan) };
  }
  if (matches.length >= 2) {
    return {
      startedAt: parseFlexibleDate(matches[0]),
      finishedAt: parseFlexibleDate(matches[matches.length - 1]),
    };
  }
  // Single date token: trailing hyphen ("2024/05/12-") means started & still open; leading hyphen ("-2024/05/12") means finished
  const token = matches[0];
  const afterToken = lastSpan.slice(lastSpan.indexOf(token) + token.length).trim();
  if (afterToken.startsWith("-")) {
    return { startedAt: parseFlexibleDate(token) };
  }
  return { finishedAt: parseFlexibleDate(token) };
}

function parseStoryGraphTable(table: CsvTable): ParseResult {
  const rows: ImportedRow[] = [];
  const warnings: string[] = [];
  let roundedQuarterStars = 0;

  for (const row of table.rows) {
    const title = table.col(row, "Title");
    if (!title) continue;

    const statusRaw = table.col(row, "Read Status").toLowerCase();
    const author =
      table.col(row, "Authors", "Authors and Contributors") || undefined;
    const dateAdded = parseFlexibleDate(table.col(row, "Date Added"));
    const lastDateRead = parseFlexibleDate(table.col(row, "Last Date Read"));
    const parsedRange = parseStoryGraphDatesRead(table.col(row, "Dates Read"));

    const review = cleanHtmlNotes(table.col(row, "Review"));
    const moods = table.col(row, "Moods");
    const pace = table.col(row, "Pace");
    const tags = parseTagList(table.col(row, "Tags"));
    const metaParts: string[] = [];
    if (moods) metaParts.push(`Moods: ${moods}`);
    if (pace) metaParts.push(`Pace: ${pace}`);
    const noteParts = [review, metaParts.length ? metaParts.join(" · ") : ""].filter(Boolean);
    const notes = noteParts.join("\n\n") || undefined;
    const releaseYear = parseReleaseYearInput(
      table.col(row, "Publication Year", "Original Publication Year", "Year Published", "Year")
    );

    if (statusRaw === "did-not-finish") {
      rows.push({
        status: "dnf",
        title,
        type: "book",
        date: lastDateRead ?? dateAdded ?? Date.now(),
        startedAt: parsedRange.startedAt,
        wishlistedAt: dateAdded,
        creator: author,
        notes,
        releaseYear,
        tags,
      });
      continue;
    }

    if (statusRaw === "currently-reading") {
      rows.push({
        status: "currently",
        title,
        type: "book",
        date: parsedRange.startedAt ?? dateAdded ?? Date.now(),
        wishlistedAt: dateAdded,
        creator: author,
        notes,
        releaseYear,
        tags,
        progress: 0,
      });
    } else if (statusRaw === "to-read") {
      rows.push({
        status: "wishlist",
        title,
        type: "book",
        date: dateAdded ?? Date.now(),
        creator: author,
        notes,
        releaseYear,
        tags,
      });
    } else {
      const starRaw = table.col(row, "Star Rating");
      const starNum = starRaw ? Number(starRaw) : NaN;
      const hasRating = Number.isFinite(starNum) && starNum > 0 && starNum <= 5;
      let roundedRating: number | undefined;
      if (hasRating) {
        roundedRating = roundHalfStar(starNum);
        if (Math.abs(roundedRating - starNum) > 0.01) {
          roundedQuarterStars++;
        }
      }

      const finishedDate = lastDateRead ?? parsedRange.finishedAt ?? dateAdded ?? Date.now();
      rows.push({
        status: "library",
        title,
        type: "book",
        date: finishedDate,
        startedAt: parsedRange.startedAt,
        wishlistedAt: dateAdded && dateAdded < finishedDate ? dateAdded : undefined,
        creator: author,
        notes,
        releaseYear,
        tags,
        rating: roundedRating,
        ratingSystem: roundedRating !== undefined ? "stars_5" : undefined,
      });
    }
  }

  if (roundedQuarterStars > 0) {
    warnings.push(
      `Rounded ${roundedQuarterStars} quarter-star rating${roundedQuarterStars === 1 ? "" : "s"} to the nearest half-star.`
    );
  }

  return {
    source: "storygraph",
    sourceLabel: "The StoryGraph Export",
    rows,
    dnfRows: [],
    warnings,
    summary: summarizeRows(rows),
  };
}

function mapImdbMediaType(raw: string): MediaType {
  const lower = raw.trim().toLowerCase();
  if (
    lower.includes("tv series") ||
    lower.includes("tvseries") ||
    lower.includes("mini") ||
    lower.includes("episode") ||
    lower.includes("tv special")
  ) {
    return "tvshow";
  }
  if (lower.includes("video game") || lower.includes("videogame")) {
    return "videogame";
  }
  return "movie";
}

function parseImdbTable(table: CsvTable, fileName?: string): ParseResult {
  const rows: ImportedRow[] = [];
  const lowerName = (fileName ?? "").toLowerCase();
  const isWatchlistFile =
    lowerName.includes("watchlist") ||
    (table.hasAny("Position", "Created") && !table.hasAny("Date Rated"));

  for (const row of table.rows) {
    const title = table.col(row, "Title", "Original Title");
    if (!title) continue;

    const type = mapImdbMediaType(table.col(row, "Title Type"));
    const ratingRaw = table.col(row, "Your Rating");
    const ratingNum = ratingRaw ? Number(ratingRaw) : NaN;
    const hasRating = Number.isFinite(ratingNum) && ratingNum >= 1 && ratingNum <= 10;

    const dateRated = parseFlexibleDate(table.col(row, "Date Rated"));
    const created = parseFlexibleDate(table.col(row, "Created"));
    const directors = table.col(row, "Directors") || undefined;
    const description = cleanHtmlNotes(table.col(row, "Description"));
    const releaseYear = parseReleaseYearInput(table.col(row, "Year", "Release Date"));

    if (hasRating || (!isWatchlistFile && dateRated)) {
      rows.push({
        status: "library",
        title,
        type,
        date: dateRated ?? created ?? Date.now(),
        creator: directors,
        notes: description,
        releaseYear,
        rating: hasRating ? score10ToHalfStars(ratingNum) : undefined,
        ratingSystem: hasRating ? "stars_5" : undefined,
      });
    } else {
      rows.push({
        status: "wishlist",
        title,
        type,
        date: created ?? Date.now(),
        creator: directors,
        notes: description,
        releaseYear,
      });
    }
  }

  return {
    source: "imdb",
    sourceLabel: isWatchlistFile ? "IMDb Watchlist" : "IMDb Export",
    rows,
    dnfRows: [],
    warnings: [],
    summary: summarizeRows(rows),
  };
}

function parseBggTable(table: CsvTable): ParseResult {
  const rows: ImportedRow[] = [];
  const warnings: string[] = [];
  let roundedRatings = 0;

  for (const row of table.rows) {
    const title = table.col(row, "objectname", "name");
    if (!title) continue;

    const ratingRaw = table.col(row, "rating");
    const ratingNum = ratingRaw && ratingRaw.toUpperCase() !== "N/A" ? Number(ratingRaw) : NaN;
    const hasRating = Number.isFinite(ratingNum) && ratingNum >= 1 && ratingNum <= 10;
    let starRating: number | undefined;
    if (hasRating) {
      starRating = score10ToHalfStars(ratingNum);
      if (Math.abs(starRating * 2 - ratingNum) > 0.01) roundedRatings++;
    }

    const numPlays = parsePositiveInt(table.col(row, "numplays")) ?? 0;
    const wantToPlay = table.col(row, "wanttoplay") === "1";
    const wishlistFlag =
      table.col(row, "wishlist") === "1" ||
      table.col(row, "wanttobuy") === "1" ||
      table.col(row, "preordered") === "1";
    const comment = cleanHtmlNotes(table.col(row, "comment", "wishlistcomment"));
    const lastModified = parseFlexibleDate(table.col(row, "lastmodified")) ?? Date.now();
    const releaseYear = parseReleaseYearInput(table.col(row, "yearpublished", "Year Published", "Year"));

    if (hasRating || numPlays > 0) {
      rows.push({
        status: "library",
        title,
        type: "boardgame",
        date: lastModified,
        notes: comment,
        releaseYear,
        rating: starRating,
        ratingSystem: starRating !== undefined ? "stars_5" : undefined,
      });
    } else if (wantToPlay || wishlistFlag || table.col(row, "own") === "1") {
      rows.push({
        status: "wishlist",
        title,
        type: "boardgame",
        date: lastModified,
        notes: comment,
        releaseYear,
      });
    }
  }

  if (roundedRatings > 0) {
    warnings.push(
      `Converted BGG 1–10 ratings to 5-star scale (rounded ${roundedRatings} decimal rating${roundedRatings === 1 ? "" : "s"} to the nearest half-star).`
    );
  }

  return {
    source: "bgg",
    sourceLabel: "BoardGameGeek Collection",
    rows,
    dnfRows: [],
    warnings,
    summary: summarizeRows(rows),
  };
}

interface LetterboxdMergedFilm {
  title: string;
  year?: string;
  date?: number;
  watchedDate?: number;
  rating?: number;
  ratingDate?: number;
  creator?: string;
  review?: string;
  reviewDate?: number;
  tags?: string;
  rewatch?: boolean;
  diaryLogs: { date: number; rating?: number; review?: string }[];
}

function letterboxdFilmKey(name: string, year: string, uri?: string): string {
  const norm = `${normalizeTitleKey(name)}|${year.trim()}`;
  if (norm !== "|") return norm;
  return uri?.trim().toLowerCase() || normalizeTitleKey(name);
}

function mergeLetterboxdCsvIntoMap(
  films: Map<string, LetterboxdMergedFilm>,
  table: CsvTable,
  kind: "diary" | "ratings" | "reviews" | "watched"
) {
  for (const row of table.rows) {
    const name = table.col(row, "Name", "Title");
    if (!name) continue;
    const year = table.col(row, "Year");
    const uri = table.col(row, "Letterboxd URI", "LetterboxdURI");
    const key = letterboxdFilmKey(name, year, uri);

    const existing = films.get(key) ?? {
      title: name,
      year: year || undefined,
      diaryLogs: [],
    };
    const logDate = parseFlexibleDate(table.col(row, "Date"));
    const watchedDate = parseFlexibleDate(table.col(row, "Watched Date", "WatchedDate"));
    const effectiveDate = watchedDate ?? logDate;
    const ratingRaw = table.col(row, "Rating");
    const ratingNum = ratingRaw ? Number(ratingRaw) : NaN;
    const hasRating = Number.isFinite(ratingNum) && ratingNum > 0 && ratingNum <= 5;
    const rounded = hasRating ? roundHalfStar(ratingNum) : undefined;
    const directors = table.col(row, "Directors") || undefined;
    const review = cleanHtmlNotes(table.col(row, "Review"));
    const tags = table.col(row, "Tags") || undefined;
    const rewatch = table.col(row, "Rewatch").toLowerCase() === "yes";

    if (kind === "diary" && effectiveDate !== undefined) {
      existing.diaryLogs.push({ date: effectiveDate, rating: rounded, review });
    } else if (kind === "reviews" && effectiveDate !== undefined) {
      const sameDayLog = existing.diaryLogs.find((l) => Math.abs(l.date - effectiveDate) < 86_400_000);
      if (sameDayLog) {
        if (review && !sameDayLog.review) sameDayLog.review = review;
        if (rounded !== undefined && sameDayLog.rating === undefined) sameDayLog.rating = rounded;
      } else {
        existing.diaryLogs.push({ date: effectiveDate, rating: rounded, review });
      }
    }

    // Prefer the most recent Watched Date from diary/reviews over generic Date
    if (watchedDate && (!existing.watchedDate || watchedDate > existing.watchedDate)) {
      existing.watchedDate = watchedDate;
    }
    if (logDate && (!existing.date || logDate > existing.date)) {
      existing.date = logDate;
    }
    if (rounded !== undefined) {
      // ratings.csv always wins (represents current overall film rating);
      // otherwise prefer the newest watch/review rating
      if (
        kind === "ratings" ||
        existing.rating === undefined ||
        (effectiveDate !== undefined &&
          (existing.ratingDate === undefined || effectiveDate >= existing.ratingDate))
      ) {
        existing.rating = rounded;
        existing.ratingDate = effectiveDate ?? existing.ratingDate;
      }
    }
    if (directors && !existing.creator) {
      existing.creator = directors;
    }
    if (review) {
      if (
        !existing.review ||
        (effectiveDate !== undefined &&
          (existing.reviewDate === undefined || effectiveDate >= existing.reviewDate))
      ) {
        existing.review = review;
        existing.reviewDate = effectiveDate ?? existing.reviewDate;
      }
    }
    if (tags) {
      existing.tags = existing.tags ? `${existing.tags},${tags}` : tags;
    }
    if (rewatch) {
      existing.rewatch = true;
    }

    films.set(key, existing);
  }
}

function buildLetterboxdRelogs(film: LetterboxdMergedFilm): RelogEntry[] | undefined {
  if (film.diaryLogs.length <= 1) return undefined;
  // Sort newest first; index 0 corresponds to the top-level dateWatched, indices 1..N are prior watches
  const sorted = film.diaryLogs.slice().sort((a, b) => b.date - a.date);
  const prior = sorted.slice(1).map((log, idx) => ({
    id: `lb-relog-${log.date}-${idx}`,
    date: log.date,
    rating: log.rating,
    ratingSystem: log.rating !== undefined ? ("stars_5" as const) : undefined,
    notes: log.review,
  }));
  return prior.length > 0 ? prior : undefined;
}

const IGNORED_LETTERBOXD_DIRS = new Set(["__macosx", "deleted", "orphaned", "lists", "likes"]);

export function parseLetterboxdZip(bytes: Uint8Array): ParseResult {
  if (bytes.length > MAX_IMPORT_BYTES) throw new Error("Choose a ZIP under 20 MB.");
  const archive: Record<string, Uint8Array> = Object.create(null);
  let expanded = 0;
  let count = 0;
  let pending = 0;
  const stream = new Unzip((file) => {
    if (++count > 2000) throw new Error("Too many files in this ZIP.");
    const name = file.name.replace(/\\/g, "/");
    if (
      !/^(?:[^/]+\/)?(?:diary|ratings|reviews|watched|watchlist)\.csv$/i.test(name) ||
      IGNORED_LETTERBOXD_DIRS.has(name.split("/")[0].toLowerCase())
    )
      return;
    pending++;
    const chunks: Uint8Array[] = [];
    let size = 0;
    file.ondata = (error, chunk, final) => {
      if (error) throw new Error("Could not read the Letterboxd ZIP.");
      expanded += chunk.length;
      if (expanded > 32 * 1024 * 1024)
        throw new Error("Extracted CSVs exceed 32 MB. Import them individually.");
      chunks.push(chunk);
      size += chunk.length;
      if (final) {
        const csv = new Uint8Array(size);
        let offset = 0;
        for (const part of chunks) {
          csv.set(part, offset);
          offset += part.length;
        }
        archive[name] = csv;
        pending--;
      }
    };
    file.start();
  });
  stream.register(UnzipInflate);
  for (let i = 0; i < bytes.length; i += 4096) {
    stream.push(bytes.subarray(i, i + 4096), i + 4096 >= bytes.length);
  }
  if (!count || pending)
    throw new Error("Could not unpack that ZIP archive. Choose a complete Letterboxd export.");

  const findCsv = (basename: string): CsvTable | null => {
    const target = basename.toLowerCase();
    let rootMatch: Uint8Array | null = null;
    let folderMatch: Uint8Array | null = null;

    for (const [path, data] of Object.entries(archive)) {
      const normalized = path.replace(/\\/g, "/").toLowerCase();
      const parts = normalized.split("/").filter(Boolean);
      if (parts.length === 0 || parts.length > 2) continue;
      if (parts.some((segment) => IGNORED_LETTERBOXD_DIRS.has(segment))) continue;

      const file = parts[parts.length - 1];
      if (file !== target) continue;

      if (parts.length === 1) {
        rootMatch = data;
        break;
      } else if (!folderMatch) {
        folderMatch = data;
      }
    }

    const chosen = rootMatch ?? folderMatch;
    return chosen ? toCsvTable(strFromU8(chosen)) : null;
  };

  const diary = findCsv("diary.csv");
  const ratings = findCsv("ratings.csv");
  const reviews = findCsv("reviews.csv");
  const watched = findCsv("watched.csv");
  const watchlist = findCsv("watchlist.csv");

  if (!diary && !ratings && !reviews && !watched && !watchlist) {
    throw new Error(
      "No Letterboxd CSV files (diary.csv, ratings.csv, reviews.csv, watched.csv, watchlist.csv) found inside that ZIP."
    );
  }

  const films = new Map<string, LetterboxdMergedFilm>();
  if (watched) mergeLetterboxdCsvIntoMap(films, watched, "watched");
  if (diary) mergeLetterboxdCsvIntoMap(films, diary, "diary");
  if (reviews) mergeLetterboxdCsvIntoMap(films, reviews, "reviews");
  if (ratings) mergeLetterboxdCsvIntoMap(films, ratings, "ratings");

  const rows: ImportedRow[] = [];
  const watchedKeys = new Set<string>();
  const watchedTitlesWithoutYear = new Set<string>();

  for (const [key, film] of films.entries()) {
    watchedKeys.add(key);
    if (!film.year) watchedTitlesWithoutYear.add(normalizeTitleKey(film.title));
    rows.push({
      status: "library",
      title: film.title,
      type: "movie",
      date: film.watchedDate ?? film.date ?? Date.now(),
      creator: film.creator,
      notes: film.review,
      releaseYear: parseReleaseYearInput(film.year ?? ""),
      tags: film.tags ? parseTagList(film.tags) : undefined,
      rating: film.rating,
      ratingSystem: film.rating !== undefined ? "stars_5" : undefined,
      relogs: buildLetterboxdRelogs(film),
    });
  }

  if (watchlist) {
    for (const row of watchlist.rows) {
      const name = tableColSafe(watchlist, row, "Name", "Title");
      if (!name) continue;
      const year = tableColSafe(watchlist, row, "Year");
      const key = letterboxdFilmKey(name, year, tableColSafe(watchlist, row, "Letterboxd URI", "LetterboxdURI"));
      const normTitle = normalizeTitleKey(name);
      if (watchedKeys.has(key) || watchedTitlesWithoutYear.has(normTitle)) continue;
      rows.push({
        status: "wishlist",
        title: name,
        type: "movie",
        date: parseFlexibleDate(tableColSafe(watchlist, row, "Date")) ?? Date.now(),
        releaseYear: parseReleaseYearInput(year),
      });
    }
  }

  const includedFiles = [
    diary && "diary.csv",
    ratings && "ratings.csv",
    reviews && "reviews.csv",
    watched && "watched.csv",
    watchlist && "watchlist.csv",
  ].filter(Boolean);

  return {
    source: "letterboxd_zip",
    sourceLabel: `Letterboxd Archive (${includedFiles.join(", ")})`,
    rows,
    dnfRows: [],
    warnings: [],
    summary: summarizeRows(rows),
  };
}

function tableColSafe(table: CsvTable, row: string[], ...candidates: string[]): string {
  return table.col(row, ...candidates);
}

function parseLetterboxdCsvTable(table: CsvTable, fileName?: string): ParseResult {
  const lowerName = (fileName ?? "").toLowerCase();
  const isWatchlist = lowerName.includes("watchlist");

  if (isWatchlist) {
    const rows: ImportedRow[] = [];
    for (const row of table.rows) {
      const name = table.col(row, "Name", "Title");
      if (!name) continue;
      rows.push({
        status: "wishlist",
        title: name,
        type: "movie",
        date: parseFlexibleDate(table.col(row, "Date")) ?? Date.now(),
        releaseYear: parseReleaseYearInput(table.col(row, "Year")),
      });
    }
    return {
      source: "letterboxd_csv",
      sourceLabel: "Letterboxd Watchlist CSV",
      rows,
      dnfRows: [],
      warnings: [],
      summary: summarizeRows(rows),
    };
  }

  const films = new Map<string, LetterboxdMergedFilm>();
  const kind = table.hasAny("Review")
    ? "reviews"
    : table.hasAny("Watched Date", "WatchedDate")
    ? "diary"
    : table.hasAny("Rating")
    ? "ratings"
    : "watched";
  mergeLetterboxdCsvIntoMap(films, table, kind);

  const rows: ImportedRow[] = [];
  for (const film of films.values()) {
    rows.push({
      status: "library",
      title: film.title,
      type: "movie",
      date: film.watchedDate ?? film.date ?? Date.now(),
      creator: film.creator,
      notes: film.review,
      releaseYear: parseReleaseYearInput(film.year ?? ""),
      tags: film.tags ? parseTagList(film.tags) : undefined,
      rating: film.rating,
      ratingSystem: film.rating !== undefined ? "stars_5" : undefined,
      relogs: buildLetterboxdRelogs(film),
    });
  }

  const labelMap = {
    diary: "Letterboxd Diary CSV",
    ratings: "Letterboxd Ratings CSV",
    reviews: "Letterboxd Reviews CSV",
    watched: "Letterboxd Watched CSV",
  };

  return {
    source: "letterboxd_csv",
    sourceLabel: labelMap[kind],
    rows,
    dnfRows: [],
    warnings: [],
    summary: summarizeRows(rows),
  };
}

function mapGenericType(raw: string, fallback: MediaType): MediaType {
  const v = raw.trim().toLowerCase();
  if (!v) return fallback;
  if (v === "movie" || v === "film" || v === "movies" || v === "films") return "movie";
  if (v === "book" || v === "books" || v === "novel" || v === "audiobook") return "book";
  if (v === "tv" || v === "tvshow" || v === "tv show" || v === "series" || v === "show" || v === "anime") {
    return "tvshow";
  }
  if (v === "videogame" || v === "video game" || v === "game" || v === "games") return "videogame";
  if (v === "boardgame" || v === "board game" || v === "board games" || v === "tabletop") return "boardgame";
  return fallback;
}

function mapGenericStatus(
  raw: string,
  fallback: "library" | "currently" | "wishlist" | "dnf"
): "library" | "currently" | "wishlist" | "dnf" {
  const v = raw.trim().toLowerCase();
  if (!v) return fallback;
  if (["done", "finished", "library", "watched", "read", "played", "completed"].includes(v)) {
    return "library";
  }
  if (["currently", "in progress", "inprogress", "reading", "watching", "playing"].includes(v)) {
    return "currently";
  }
  if (["dnf", "did not finish", "did-not-finish", "dropped", "abandoned"].includes(v)) {
    return "dnf";
  }
  if (["wishlist", "watchlist", "to-read", "toread", "backlog", "planned", "want"].includes(v)) {
    return "wishlist";
  }
  return fallback;
}

function parseGenericTable(table: CsvTable, options: GenericImportOptions): ParseResult {
  if (!table.hasAny("Title", "Name", "ObjectName")) {
    throw new Error(
      "Could not detect a known export format or a Title/Name column in this CSV."
    );
  }

  const usesTenPointScale = table.rows.some((r) => {
    const raw = table.col(r, "Rating", "Score", "Stars", "My Rating");
    if (!raw) return false;
    const n = Number(raw);
    return Number.isFinite(n) && n > 5 && n <= 10;
  });

  const rows: ImportedRow[] = [];
  for (const row of table.rows) {
    const title = table.col(row, "Title", "Name", "ObjectName");
    if (!title) continue;

    const type = mapGenericType(table.col(row, "Type", "Media Type", "Category"), options.defaultType);
    const status = mapGenericStatus(table.col(row, "Status", "Shelf", "List"), options.defaultStatus);
    const creator =
      table.col(row, "Creator", "Author", "Authors", "Director", "Directors", "Developer", "Designer") ||
      undefined;
    const notes = cleanHtmlNotes(table.col(row, "Notes", "Review", "Comment", "Comments", "Description"));
    const notesSpoiler = parseBooleanFlag(
      table.col(row, "Notes Spoiler", "notesSpoiler", "Spoiler")
    ) ? true : undefined;
    const releaseYear = parseReleaseYearInput(
      table.col(row, "Release Year", "Year", "Publication Year", "Original Publication Year", "Year Published", "Published")
    );
    const date =
      parseFlexibleDate(
        table.col(row, "Date", "Date Watched", "Date Read", "Date Finished", "Date Added", "Completed", "Created")
      ) ?? Date.now();

    const ratingRaw = table.col(row, "Rating", "Score", "Stars", "My Rating");
    const ratingNum = ratingRaw ? Number(ratingRaw) : NaN;
    let rating: number | undefined;
    let ratingSystem: RatingSystem | undefined;
    if (Number.isFinite(ratingNum) && ratingNum > 0 && ratingNum <= 10) {
      if (usesTenPointScale) {
        rating = score10ToHalfStars(ratingNum);
        ratingSystem = "stars_5";
      } else if (ratingNum <= 5) {
        rating = roundHalfStar(ratingNum);
        ratingSystem = "stars_5";
      }
    }

    if (status === "library") {
      rows.push({
        status: "library",
        title,
        type,
        date,
        creator,
        notes,
        notesSpoiler,
        releaseYear,
        rating,
        ratingSystem,
      });
    } else if (status === "currently") {
      rows.push({
        status: "currently",
        title,
        type,
        date,
        creator,
        notes,
        notesSpoiler,
        releaseYear,
        progress: 0,
      });
    } else if (status === "dnf") {
      rows.push({
        status: "dnf",
        title,
        type,
        date,
        creator,
        notes,
        notesSpoiler,
        releaseYear,
      });
    } else {
      rows.push({
        status: "wishlist",
        title,
        type,
        date,
        creator,
        notes,
        notesSpoiler,
        releaseYear,
      });
    }
  }

  return {
    source: "generic",
    sourceLabel: "Generic CSV",
    rows,
    dnfRows: [],
    warnings: [
      "Format wasn't matched to a specific platform — verify the default media type and status below.",
    ],
    summary: summarizeRows(rows),
  };
}

function detectCsvSourceFromTable(table: CsvTable): ImportSourceId {
  const headerSet = new Set(table.headers);

  // 1. Head & Heart canonical CSV
  if (CANONICAL_REQUIRED_HEADERS.every((key) => headerSet.has(key))) {
    return "headandheart";
  }

  // 2. Goodreads export
  if (
    headerSet.has("title") &&
    (headerSet.has("exclusiveshelf") || (headerSet.has("bookid") && headerSet.has("myrating")))
  ) {
    return "goodreads";
  }

  // 3. The StoryGraph export
  if (
    headerSet.has("title") &&
    headerSet.has("readstatus") &&
    (headerSet.has("starrating") || headerSet.has("lastdateread") || headerSet.has("datesread"))
  ) {
    return "storygraph";
  }

  // 4. IMDb export (ratings.csv / watchlist.csv)
  if (
    headerSet.has("const") &&
    headerSet.has("titletype") &&
    (headerSet.has("yourrating") || headerSet.has("imdbrating"))
  ) {
    return "imdb";
  }

  // 5. BoardGameGeek collection CSV
  if (
    headerSet.has("objectname") &&
    (headerSet.has("objectid") || headerSet.has("own") || headerSet.has("numplays") || headerSet.has("wanttoplay"))
  ) {
    return "bgg";
  }

  // 6. Letterboxd single CSV
  if (
    (headerSet.has("letterboxduri") && headerSet.has("name")) ||
    (headerSet.has("name") && headerSet.has("year") && (headerSet.has("watcheddate") || headerSet.has("rewatch")))
  ) {
    return "letterboxd_csv";
  }

  return "generic";
}

export function detectCsvSource(text: string): ImportSourceId {
  return detectCsvSourceFromTable(toCsvTable(text));
}

export function parseCsvImport(
  text: string,
  fileName?: string,
  genericOptions: GenericImportOptions = { defaultType: "movie", defaultStatus: "library" }
): ParseResult {
  const table = toCsvTable(text);
  const source = detectCsvSourceFromTable(table);

  switch (source) {
    case "headandheart":
      return parseCanonicalTable(table);
    case "goodreads":
      return parseGoodreadsTable(table);
    case "storygraph":
      return parseStoryGraphTable(table);
    case "imdb":
      return parseImdbTable(table, fileName);
    case "bgg":
      return parseBggTable(table);
    case "letterboxd_csv":
      return parseLetterboxdCsvTable(table, fileName);
    default:
      return parseGenericTable(table, genericOptions);
  }
}

const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

export async function parseImportFile(
  file: File,
  genericOptions?: GenericImportOptions
): Promise<ParseResult> {
  if (file.size > MAX_IMPORT_BYTES) throw new Error("Choose a file under 20 MB.");
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".zip") || file.type === "application/zip" || file.type === "application/x-zip-compressed") {
    const buf = await file.arrayBuffer();
    return parseLetterboxdZip(new Uint8Array(buf));
  }
  const text = await file.text();
  return parseCsvImport(text, file.name, genericOptions);
}
