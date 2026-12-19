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

import { onRequest as apiRequest } from "../../functions/api/reviews/[key].js";
import { onRequest as archiveRequest } from "../../functions/u/[username]/[resource].js";

test("archive HTML, RSS and JSON share the same opt-in query and escape review text", async t => {
  const row = {
    reviewId: "abc", dateWatched: Date.UTC(2020, 0, 2), publishedAt: 1700000000000.25, title: 'A & B <script>',
    type: "book", headRating: 5, heartRating: 4, notesSpoiler: true, excerpt: "secret ending",
  };
  const env = { ASSETS: { fetch: () => new Response(shell) } };
  const run = (resource, query = "") => archiveRequest({
    env, request: new Request("https://headandheart.app/u/alex/" + resource + query),
    params: { username: "alex", resource },
  });
  const api = (key, query = "") => apiRequest({
    env, request: new Request("https://headandheart.app/api/reviews/" + key + query), params: { key },
  });
  let archive = { username: "alex", reviews: [row], nextBefore: row.publishedAt };
  const mock = t.mock.method(globalThis, "fetch", async (_, init) => {
    const { path } = JSON.parse(init.body);
    return Response.json({ status: "success", value: path === "reviews:getArchive" ? archive : row });
  });
  for (const resource of ["reviews", "reviews.xml"]) {
    const response = await run(resource);
    const body = await response.text();
    assert.match(body, /A &amp; B &lt;script&gt;/);
    assert.match(body, /Contains spoilers/);
    assert.doesNotMatch(body, /secret ending/);
    assert.match(body, /\/r\/abc/);
    if (resource === "reviews.xml") {
      assert.match(response.headers.get("content-type"), /application\/rss\+xml/);
      assert.match(body, /<guid isPermaLink="true">/);
      assert.doesNotMatch(body, /<svg/);
      assert.match(body, /Head 5\/5 · Heart 4\/5/);
    } else {
      assert.ok(body.includes('href="/u/alex">@alex</a>'));
      assert.ok(body.includes("2 Jan 2020"));
      assert.ok(body.includes('rel="canonical" href="https://headandheart.app/u/alex/reviews"'));
      assert.match(body, /twitter:description/);
      assert.match(body, /rel="alternate"/);
      assert.match(body, /<svg class="hh-dial" width="64" height="64"/);
      assert.match(body, /aria-label="Head 5 of 5, Heart 4 of 5"/);
      assert.match(body, /<line [^>]*x1="20"[^>]*x2="20"[^>]*aria-hidden="true"/);
      assert.match(body, /font-family="var\(--font-hand\)" font-size="14\.5"/);
      assert.match(body, /<text [^>]*fill="var\(--hh-head\)"[^>]*>5<\/text>/);
      assert.match(body, /<text [^>]*fill="var\(--hh-heart\)"[^>]*>4<\/text>/);
      assert.doesNotMatch(body, /average 4.5|>4\.5<|>9\/10</);
      assert.doesNotMatch(body, /<p>[^<]*Head 5/);
    }
  }
  const feed = await api("@alex", "?type=book&since=100&limit=1");
  assert.equal(feed.headers.get("access-control-allow-origin"), "*");
  const data = await feed.json();
  assert.equal(data.reviews[0].excerpt, undefined);
  assert.equal(data.next, "/api/reviews/@alex?type=book&limit=1&since=100&before=1700000000000.25");
  assert.equal(data.reviews[0].url, "https://headandheart.app/r/abc");
  assert.deepEqual(JSON.parse(mock.mock.calls.at(-1).arguments[1].body).args,
    { username: "alex", type: "book", since: 100, limit: 1 });
  assert.equal((await (await api("abc")).json()).url, data.reviews[0].url);
  archive = null;
  assert.equal((await api("@alex")).status, 404);
  assert.equal((await run("reviews")).status, 404);
  assert.equal((await run("reviews.xml")).status, 404);
  for (const invalid of ["?limit=51", "?type=unknown", "?before=4&since=5", "?limit=0"]) {
    assert.equal((await api("@alex", invalid)).status, 400);
  }
});

test("only authors with a public archive get a more reviews link", () => {
  const review = { title: "Arrival", notes: "Loved it." };
  for (const username of [undefined, "alex"]) {
    assert.doesNotMatch(reviewHtml(shell, { ...review, username }, "abc"), /More reviews/);
  }
  assert.match(reviewHtml(shell, { ...review, username: "alex", archiveUsername: "alex" }, "abc"),
    /href="\/u\/alex\/reviews">More reviews by @alex/);
});

import { onRequest as media } from "../../functions/media/[id].js";
import { onRequest as list } from "../../functions/lists/[id].js";
import { onRequest as profile } from "../../functions/u/[username]/index.js";

test("public previews escape metadata and restricted pages retain only a generic shell", async t => {
  const env = { ASSETS: { fetch: () => new Response(shell) } };
  const ctx = { env, request: new Request("https://headandheart.app/"), params: { id: "abc", username: "alex" } };
  let value;
  t.mock.method(globalThis, "fetch", async () => Response.json({ status: "success", value }));
  for (const [handler, path, fields, title] of [
    [media, "media/abc", { title: "Arrival", year: 2016, type: "movie", creator: "Denis", posterUrl: "https://img/cover" }, "Arrival (2016)"],
    [profile, "u/alex", { username: "alex", displayName: "A & B", bio: "Reader", avatarUrl: "https://img/cover" }, "A &amp; B (@alex)"],
    [list, "lists/abc", { name: "Books", visibility: "public", items: [{ posterUrl: "https://img/cover" }] }, "Books"],
  ]) {
    value = { ...fields, notes: "secret", description: "<script>" };
    const html = await (await handler(ctx)).text();
    assert.ok(html.includes("<title>" + title));
    assert.ok(html.includes('rel="canonical" href="https://headandheart.app/' + path + '"'));
    assert.ok(html.includes('name="twitter:image" content="https://img/cover"'));
    assert.doesNotMatch(html, /secret|Landing page|WebApplication|content="<script>/);
    if (handler === list) assert.doesNotMatch(html, /alex/);
    value = handler === list ? { ...fields, visibility: "friends" } : null;
    const restricted = await handler(ctx);
    assert.equal(restricted.headers.get("X-Robots-Tag"), "noindex");
    assert.doesNotMatch(await restricted.text(), /alex|Arrival|Books|og:title|canonical/);
  }
});
