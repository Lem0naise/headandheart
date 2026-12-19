import { escapeHtml, reviewSource } from "./reviewSource.js";

export function pageMeta({ title, description, path, image, type = "website" }) {
  const name = escapeHtml(title + " — Head & Heart");
  const summary = escapeHtml(description.trim().replace(/\s+/g, " ").slice(0, 200));
  const url = escapeHtml("https://headandheart.app" + path);
  const cover = /^https:\/\//i.test(image ?? "");
  const src = cover ? escapeHtml(image) : "https://headandheart.app/og-image.jpg";
  return `<title>${name}</title>
    <link rel="canonical" href="${url}">
    <meta name="description" content="${summary}">
    <meta property="og:type" content="${type}">
    <meta property="og:site_name" content="Head &amp; Heart">
    <meta property="og:url" content="${url}">
    <meta property="og:title" content="${name}">
    <meta property="og:description" content="${summary}">
    <meta property="og:image" content="${src}">
    <meta property="og:image:alt" content="${cover ? escapeHtml(title) : "Head &amp; Heart"}">
    <meta name="twitter:card" content="${cover ? "summary" : "summary_large_image"}">
    <meta name="twitter:title" content="${name}">
    <meta name="twitter:description" content="${summary}">
    <meta name="twitter:image" content="${src}">`;
}

export function pageHtml(shell, meta, body = "") {
  return shell.replace(/<title>[\s\S]*?<meta name="twitter:image:alt"[^>]*>/, () => meta)
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, "")
    .replace(/<div id="root">[\s\S]*?<\/noscript>/, () => `<div id="root">${body}</div>`);
}

export async function previewPage(context, query, args, project) {
  // Keep the SPA available for authorized visitors even on private links.
  let shell, data, asset;
  try {
    const source = await reviewSource(context, query, args);
    asset = source.asset;
    shell = source.shell;
    data = source.value && project(source.value);
  } catch {
    asset ??= await context.env.ASSETS.fetch(new URL("/", context.request.url));
    shell ??= await asset.text();
  }
  const headers = new Headers(asset.headers);
  for (const key of ["etag", "last-modified", "content-length", "content-encoding"]) headers.delete(key);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("Referrer-Policy", "no-referrer");
  if (!data) headers.set("X-Robots-Tag", "noindex");
  const meta = data ? pageMeta(data) : '<title>Head &amp; Heart</title><meta name="robots" content="noindex">';
  return new Response(context.request.method === "HEAD" ? null : pageHtml(shell, meta), { headers });
}
