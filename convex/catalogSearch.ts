const STOP_WORDS = new Set([
  "a", "an", "and", "at", "by", "for", "from", "in", "of", "on", "the", "to", "with",
]);

export function normalizeSearchTitle(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['\u2019]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titleTokens(raw: string): string[] {
  const normalized = normalizeSearchTitle(raw);
  return normalized ? normalized.split(" ") : [];
}

/**
 * Filters and ranks search-index candidates in application code.
 * Convex's full-text index can return documents matching only a common word
 * (e.g. "of" in "House of Leaves"); only titles covering every meaningful
 * query token should be treated as existing catalogue matches.
 */
export function rankCatalogMatches<T extends { title: string }>(
  matches: T[],
  query: string
): T[] {
  const queryAll = titleTokens(query);
  if (queryAll.length === 0) return [];
  const meaningful = queryAll.filter((token) => !STOP_WORDS.has(token));
  const required = meaningful.length > 0 ? meaningful : queryAll;
  const normalizedQuery = queryAll.join(" ");

  const ranked: { item: T; score: number; index: number }[] = [];
  matches.forEach((item, index) => {
    const tokens = titleTokens(item.title);
    if (tokens.length === 0) return;
    let score = 0;
    for (const token of required) {
      if (tokens.includes(token)) {
        score += 20;
      } else if (token.length >= 2 && tokens.some((candidate) => candidate.startsWith(token))) {
        score += 10;
      } else {
        return;
      }
    }
    if (normalizeSearchTitle(item.title) === normalizedQuery) score += 1000;
    if (tokens[0]?.startsWith(required[0] ?? "")) score += 5;
    score -= Math.abs(tokens.length - required.length) * 2;
    ranked.push({ item, score, index });
  });

  return ranked
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ item }) => item);
}
