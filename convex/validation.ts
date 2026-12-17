const MAX_TITLE = 300;
const MAX_CREATOR = 200;
const MAX_NOTES = 10_000;
const MAX_REASON = 2_000;
const MAX_POSTER_URL = 1_000;
const MAX_TAGS = 20;
const MIN_RELEASE_YEAR = 1000;
const MAX_RELEASE_YEAR = 2100;

export const MAX_IMPORT_ROWS_PER_BATCH = 2_000;

/**
 * Canonical title key used for cross-user work matching: trims, applies NFKC
 * compatibility normalization, lowercases, and collapses whitespace runs.
 */
export function normalizeMediaTitle(title: string): string {
  return title.trim().normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
}

export interface MediaTextFieldInput {
  title?: string;
  creator?: string;
  notes?: string;
  reason?: string;
  posterUrl?: string;
  tags?: string[];
  releaseYear?: number | null;
}

/** Validates and normalizes an optional release year (4-digit calendar year). */
export function normalizeReleaseYear(
  value: number | null | undefined
): number | undefined {
  if (value === null || value === undefined) return undefined;
  if (
    !Number.isInteger(value) ||
    value < MIN_RELEASE_YEAR ||
    value > MAX_RELEASE_YEAR
  ) {
    throw new Error(
      `Release year must be a whole year between ${MIN_RELEASE_YEAR} and ${MAX_RELEASE_YEAR}`
    );
  }
  return value;
}

/** Best-effort parse of a provider/import year string (e.g. "1994", "1994-09-23"). */
export function parseReleaseYear(
  raw: string | number | null | undefined
): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw >= MIN_RELEASE_YEAR && raw <= MAX_RELEASE_YEAR
      ? raw
      : undefined;
  }
  const match = /^(\d{4})(?:$|[-/])/.exec(raw.trim());
  if (!match) return undefined;
  const year = Number(match[1]);
  return year >= MIN_RELEASE_YEAR && year <= MAX_RELEASE_YEAR ? year : undefined;
}

function checkLength(value: string | undefined, field: string, max: number) {
  if (value === undefined) return;
  if (value.length > max) {
    throw new Error(`${field} must be ${max} characters or fewer`);
  }
}

function validatePosterUrl(value: string | undefined) {
  if (value === undefined || value.trim() === "") return;
  const trimmed = value.trim();
  if (trimmed.length > MAX_POSTER_URL) {
    throw new Error(`Poster URL must be ${MAX_POSTER_URL} characters or fewer`);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Poster URL is invalid");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Poster URL must use http or https");
  }
}

/** Server-side bounds for user-supplied media text and URLs. */
export function validateMediaFields(input: MediaTextFieldInput) {
  if (input.title !== undefined && input.title.trim().length === 0) {
    throw new Error("Title is required");
  }
  checkLength(input.title, "Title", MAX_TITLE);
  checkLength(input.creator, "Creator", MAX_CREATOR);
  checkLength(input.notes, "Notes", MAX_NOTES);
  checkLength(input.reason, "Reason", MAX_REASON);
  normalizeReleaseYear(input.releaseYear);
  validatePosterUrl(input.posterUrl);
  if (input.tags && input.tags.length > MAX_TAGS) {
    throw new Error(`At most ${MAX_TAGS} tags are allowed`);
  }
  for (const tag of input.tags ?? []) checkLength(tag, "Tag", 64);
}

export function validateChatText(value: string, field: string, max: number) {
  checkLength(value, field, max);
}
