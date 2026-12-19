import { pageHtml, pageMeta } from "../../server/pageMeta.js";
import { escapeHtml, reviewSource } from "../../server/reviewSource.js";

export function reviewHtml(shell, review, id) {
  const by = review.username ? ` by @${review.username}` : "";
  const description = review.notesSpoiler
    ? "This review contains spoilers. Open the page to reveal them."
    : review.notes?.trim() || `A review of ${review.title}${by} on Head & Heart.`;
  const meta = pageMeta({
    title: `${review.title} — Review${by}`, description, type: "article",
    path: "/r/" + encodeURIComponent(id), image: review.posterUrl,
  });
  const body = `<article class="collection-content page-sheet review-sheet">
    <h1>${escapeHtml(review.title)}</h1><p>Review${escapeHtml(by)}</p>
    <p class="review-body">${review.notesSpoiler ? description : escapeHtml(review.notes ?? "")}</p>
    ${review.archiveUsername ? `<a class="review-more" href="/u/${encodeURIComponent(review.archiveUsername)}/reviews">More reviews by @${escapeHtml(review.archiveUsername)} →</a>` : ""}
  </article>`;
  return pageHtml(shell, meta, body);
}

export async function onRequest({ request, env, params }) {
  const unavailable = status => new Response(status === 404 ? "Review unavailable" : "Please try again later", {
    status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
  const reviewId = params.reviewId;
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(reviewId)) return unavailable(404);
  try {
    const { asset, shell, value } = await reviewSource({ request, env }, "reviews:getPublicReview", { reviewId });
    if (!value) return unavailable(404);
    const headers = new Headers(asset.headers);
    for (const key of ["etag", "last-modified", "content-length", "content-encoding"]) headers.delete(key);
    headers.set("Cache-Control", "no-store");
    headers.set("Referrer-Policy", "no-referrer");
    return new Response(reviewHtml(shell, value, reviewId), { headers });
  } catch {
    return unavailable(503);
  }
}
