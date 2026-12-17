import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { onRequest, reviewHtml } from "../../functions/r/[reviewId].js";

const shell = readFileSync("index.html", "utf8")
  .replace("%VITE_CONVEX_URL%", "https://example.convex.cloud")
  .replace('<div id="root"></div>', '<div id="root"><div>Landing page</div></div>');

test("review HTML replaces the landing page and escapes user text in previews", () => {
  const html = reviewHtml(shell, {
    title: 'Ice & "Snow"', username: "alex", notes: '</title><script>alert(1)</script> $&',
    posterUrl: "https://example.org/cover.jpg",
  }, "abc");
  assert.match(html, /Ice &amp; &quot;Snow&quot; — Review by @alex/);
  assert.match(html, /og:image" content="https:\/\/example.org\/cover.jpg"/);
  assert.match(html, /canonical" href="https:\/\/headandheart.app\/r\/abc"/);
  assert.match(html, /&lt;script&gt;alert/);
  assert.doesNotMatch(html, /Landing page|<script>alert|WebApplication|og-image.jpg/);
  assert.equal(html.match(/og:title/g).length, 1);
});

test("Pages serves spoiler-safe anonymous HTML, hard 404s and retryable errors", async t => {
  const env = { ASSETS: { fetch: () => new Response(shell, { headers: { "Content-Type": "text/html" } }) } };
  const request = new Request("https://headandheart.app/r/abc");
  const run = () => onRequest({ request, env, params: { reviewId: "abc" } });
  let value = { title: "Arrival", notes: "secret ending", notesSpoiler: true };
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json({ status: "success", value }));
  const response = await run();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const html = await response.text();
  assert.match(html, /contains spoilers/);
  assert.doesNotMatch(html, /secret ending|by @/);
  value = null;
  assert.equal((await run()).status, 404);
  mock.mock.mockImplementation(async () => Response.error());
  assert.equal((await run()).status, 503);
});
