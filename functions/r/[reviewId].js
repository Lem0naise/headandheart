// Use the same deployment as the built SPA, including on branch previews.
// Convex deploy supplies VITE_CONVEX_URL at build time only.
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

export function reviewHtml(shell, review, id) {
  const by = review.username ? ` by @${review.username}` : "";
  const title = escapeHtml(`${review.title} — Review${by} — Head & Heart`);
  const description = escapeHtml(review.notesSpoiler
    ? "This review contains spoilers. Open the page to reveal them."
    : review.notes?.trim().replace(/\s+/g, " ").slice(0, 180) || `A review of ${review.title}${by} on Head & Heart.`);
  const url = `https://headandheart.app/r/${encodeURIComponent(id)}`;
  const poster = /^https:\/\//i.test(review.posterUrl ?? "");
  const image = poster ? escapeHtml(review.posterUrl) : "https://headandheart.app/og-image.jpg";
  const meta = `<title>${title}</title>
    <link rel="canonical" href="${url}">
    <meta name="description" content="${description}">
    <meta property="og:type" content="article">
    <meta property="og:site_name" content="Head &amp; Heart">
    <meta property="og:url" content="${url}">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <meta property="og:image" content="${image}">
    <meta property="og:image:alt" content="${poster ? escapeHtml(review.title) : "Head &amp; Heart"}">
    <meta name="twitter:card" content="${poster ? "summary" : "summary_large_image"}">
    <meta name="twitter:title" content="${title}">
    <meta name="twitter:description" content="${description}">
    <meta name="twitter:image" content="${image}">`;
  const body = `<article class="collection-content page-sheet review-sheet">
    <h1>${escapeHtml(review.title)}</h1><p>Review${escapeHtml(by)}</p>
    <p class="review-body">${review.notesSpoiler ? description : escapeHtml(review.notes ?? "")}</p>
    <a href="/">Head &amp; Heart</a></article>`;
  return shell.replace(/<title>[\s\S]*?<meta name="twitter:image:alt"[^>]*>/, () => meta)
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, "")
    .replace(/<div id="root">[\s\S]*?<\/noscript>/, () => `<div id="root">${body}</div>`);
}

export async function onRequest({ request, env, params }) {
  const unavailable = status => new Response(status === 404 ? "Review unavailable" : "Please try again later", {
    status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
  const reviewId = params.reviewId;
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(reviewId)) return unavailable(404);
  try {
    const asset = await env.ASSETS.fetch(new URL("/", request.url));
    const shell = await asset.text();
    const deployment = shell.match(/<meta name="convex-url" content="(https:\/\/[\w-]+\.convex\.cloud)"/)?.[1];
    if (!deployment) return unavailable(503);
    const result = await fetch(`${deployment}/api/query`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: "reviews:getPublicReview", args: { reviewId }, format: "json" }),
    });
    if (!result.ok) return unavailable(503);
    const data = await result.json();
    if (data.status !== "success") return unavailable(503);
    if (!data.value) return unavailable(404);
    const headers = new Headers(asset.headers);
    for (const key of ["etag", "last-modified", "content-length", "content-encoding"]) headers.delete(key);
    headers.set("Cache-Control", "no-store");
    headers.set("Referrer-Policy", "no-referrer");
    return new Response(reviewHtml(shell, data.value, reviewId), { headers });
  } catch {
    return unavailable(503);
  }
}
