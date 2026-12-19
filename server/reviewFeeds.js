import { pageMeta } from "./pageMeta.js";
import { reviewDate } from "../src/reviewDate.ts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.edge";
import { HeadHeartDial } from "../src/HeadHeartDial.tsx";
import { escapeHtml as escape, reviewSource } from "./reviewSource.js";

const origin = "https://headandheart.app";
const types = { movie: "Movies", book: "Books", tvshow: "TV shows", videogame: "Video games", boardgame: "Board games" };
const spoiler = "Contains spoilers. Open the review to read it.";
const reviewUrl = id => `${origin}/r/${encodeURIComponent(id)}`;

function archiveArgs(username, params) {
  if (!/^[a-z0-9_.-]{1,80}$/i.test(username)) return null;
  const args = { username };
  if (params.has("type")) {
    args.type = params.get("type");
    if (!Object.hasOwn(types, args.type)) return null;
  }
  if (params.has("limit")) {
    args.limit = Number(params.get("limit"));
    if (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 50) return null;
  }
  for (const field of ["since", "before"]) {
    if (!params.has(field)) continue;
    const raw = params.get(field);
    if (!/^\d+(\.\d+)?$/.test(raw)) return null;
    args[field] = Number(raw);
    if (!Number.isFinite(args[field])) return null;
  }
  return (args.before ?? Number.MAX_SAFE_INTEGER) > (args.since ?? 0) ? args : null;
}

function rating(row) {
  if (row.headRating != null && row.heartRating != null) return `Head ${row.headRating}/5 · Heart ${row.heartRating}/5`;
  if (row.rating == null) return "";
  if (row.ratingSystem === "thumbs") return row.rating ? "Thumbs up" : "Thumbs down";
  return `${row.rating}/5 stars`;
}

function rss(page) {
  // Strip XML 1.0 forbidden control characters before escaping text.
  const xml = text => escape(Array.from(text).filter(c => c >= " " || "\t\r\n".includes(c)).join(""));
  const channel = `${origin}/u/${encodeURIComponent(page.username)}/reviews`;
  const items = page.reviews.map(row => {
    const description = [rating(row), row.notesSpoiler ? spoiler : row.excerpt].filter(Boolean).join(" — ");
    return `<item><title>${xml(row.title)}</title><link>${row.url}</link>
      <guid isPermaLink="true">${row.url}</guid><pubDate>${new Date(row.publishedAt).toUTCString()}</pubDate>
      <description>${xml(escape(description))}</description></item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>@${xml(page.username)} reviews — Head &amp; Heart</title>
    <link>${channel}</link><description>Published reviews by @${xml(page.username)}</description>
    ${items.join("\n")}</channel></rss>`;
}

function archiveHtml(shell, page, args, next) {
  const handle = encodeURIComponent(page.username);
  const path = `/u/${handle}/reviews`;
  const title = `Reviews by @${escape(page.username)}`;
  const styles = shell.match(/<link rel="stylesheet"[^>]*>/g)?.join("") ?? "";
  const filters = Object.entries({ "": "All", ...types }).map(([type, label]) =>
    `<a class="btn btn-ghost btn-sm" ${type === (args.type ?? "") ? 'aria-current="page"' : ""}
      href="${path}${type ? "?type=" + type : ""}">${label}</a>`).join("");
  const cards = page.reviews.map(row => {
    const cover = /^https:\/\//i.test(row.posterUrl ?? "")
      ? `<img alt="" loading="lazy" src="${escape(row.posterUrl)}">` : "";
    const description = row.notesSpoiler ? spoiler : row.excerpt;
    const dial = row.headRating != null && row.heartRating != null
      ? renderToStaticMarkup(createElement(HeadHeartDial, {
          head: row.headRating, heart: row.heartRating, size: 64,
        }))
      : "";
    const metadata = [row.creator, row.releaseYear, dial ? "" : rating(row)].filter(Boolean).join(" · ");
    return `<li><a class="archive-entry" href="/r/${encodeURIComponent(row.reviewId)}">
      <div class="archive-summary">${cover}
        <div class="entry-summary"><small>${reviewDate(row.dateWatched)} · ${types[row.type]}</small>
          <h2>${escape(row.title)}</h2>
          ${metadata ? `<p>${escape(metadata)}</p>` : ""}
        </div>
        ${dial}
      </div>
      ${description ? `<p class="archive-excerpt">${escape(description)}</p>` : ""}</a></li>`;
  }).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    ${pageMeta({
      title: `Reviews by @${page.username}`, path,
      description: `Read @${page.username}’s public reviews on Head & Heart.`,
      image: page.reviews.find(row => row.posterUrl?.startsWith("https://"))?.posterUrl,
    })}
    <link rel="alternate" type="application/rss+xml" title="${title}" href="${path}.xml">
    <script src="/theme-init.js"></script>${styles}</head>
    <body><main class="collection-content page-sheet review-archive">
    <header><a href="/">Head &amp; Heart</a><nav><a href="${path}.xml">RSS</a> · <a href="/api/reviews/@${handle}">JSON</a></nav></header>
    <h1>Reviews by <a href="/u/${handle}">@${escape(page.username)}</a></h1><nav aria-label="Media type">${filters}</nav>
    <ol>${cards || "<li>No published reviews here yet.</li>"}</ol>
    ${next ? `<a class="btn btn-secondary" href="${escape(next)}">Older reviews →</a>` : ""}
    </main></body></html>`;
}

export async function serveReviews(context, format, key) {
  const { request } = context;
  const url = new URL(request.url);
  const json = format === "json" || format === "single";
  const headers = new Headers({
    "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; style-src 'self'; font-src 'self'; img-src https:; script-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  });
  if (json) headers.set("Access-Control-Allow-Origin", "*");
  function respond(body, status = 200) {
    if (status >= 400) headers.set("X-Robots-Tag", "noindex");
    const mime = json ? "application/json" : status !== 200 ? "text/plain" :
      format === "rss" ? "application/rss+xml" : "text/html";
    headers.set("Content-Type", mime + "; charset=utf-8");
    return new Response(request.method === "HEAD" ? null : json ? JSON.stringify(body) : body, { status, headers });
  }
  const error = (status, message) => respond(json ? { error: message } : message, status);
  if (!["GET", "HEAD"].includes(request.method)) return error(405, "Read-only endpoint");
  const single = format === "single";
  const args = single ? (/^[a-z0-9_-]{1,80}$/i.test(key) && { reviewId: key }) : archiveArgs(key, url.searchParams);
  if (!args) return error(400, "Invalid review request");
  try {
    const { shell, value } = await reviewSource(context, single ? "reviews:getPublicReview" : "reviews:getArchive", args);
    if (!value) return error(404, "Reviews unavailable");
    if (single) return respond({ ...value, url: reviewUrl(value.reviewId) });
    const page = {
      ...value,
      reviews: value.reviews.map(row => ({
        ...row, excerpt: row.notesSpoiler ? undefined : row.excerpt, url: reviewUrl(row.reviewId),
      })),
    };
    const params = new URLSearchParams();
    for (const field of ["type", "limit", "since"]) {
      if (args[field] !== undefined) params.set(field, String(args[field]));
    }
    if (page.nextBefore != null) params.set("before", String(page.nextBefore));
    const next = page.nextBefore == null ? null : `${url.pathname}?${params}`;
    if (format === "rss") return respond(rss(page));
    if (format === "html") return respond(archiveHtml(shell, page, args, next));
    return respond({ ...page, next });
  } catch {
    return error(503, "Reviews temporarily unavailable");
  }
}
