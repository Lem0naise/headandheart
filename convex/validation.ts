const MAX_TITLE = 300;
const MAX_CREATOR = 200;
const MAX_NOTES = 10_000;
const MAX_REASON = 2_000;
const MAX_POSTER_URL = 1_000;
const MAX_TAGS = 20;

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
  validatePosterUrl(input.posterUrl);
  if (input.tags && input.tags.length > MAX_TAGS) {
    throw new Error(`At most ${MAX_TAGS} tags are allowed`);
  }
  for (const tag of input.tags ?? []) checkLength(tag, "Tag", 64);
}

export function validateChatText(value: string, field: string, max: number) {
  checkLength(value, field, max);
}
