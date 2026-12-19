# Publish reviews on a personal website

Write a review in the main notes of a finished entry. A rating alone cannot be published. Expand **Publish review**, choose whether to show your username and turn on publishing. Use **Update from entry** to refresh that page without changing its URL. By default, edits stay private. **Keep published review in sync** immediately shares the current entry and subsequent edits and re-logs. Clearing synced notes unpublishes the page. Turning sync off keeps the last public version. Review pages and archives display `dateWatched` in UTC. Pagination and RSS publication times still use `publishedAt`.

Enable **Public review archive** in privacy settings and save. This includes all past and future publications with your byline, even with a private profile. Turning the archive off disables all three username routes. Individual pages and their JSON stay public until unpublished. Removing the byline removes that review from the archive. A username change moves the archive, while individual links keep working.

## Public routes on headandheart.app

| Route | Content |
| --- | --- |
| `/u/indigo/reviews` | HTML archive with media filters, pagination and RSS discovery |
| `/u/indigo/reviews.xml` | RSS 2.0, newest 20 publications by default |
| `/api/reviews/@indigo` | JSON archive of attributed reviews |
| `/api/reviews/REVIEW_ID` | One public snapshot, including full notes even for spoilers |
| `/r/REVIEW_ID` | Permanent reader link while published |

Replace `indigo` with your handle. The archive routes accept `type` (movie, book, tvshow, videogame or boardgame), `limit` (1–50), `since` (inclusive) and `before` (exclusive). Times are Unix milliseconds for first publication, independent of the journal date. JSON returns `username`, `reviews`, `nextBefore` and a relative `next` URL or null. Follow the URL as given to retain fractional milliseconds. Updates keep the original date and RSS GUID.

Each summary includes `reviewId`, `url`, `publishedAt`, `dateWatched`, `username`, `title` and `type`. Optional fields include `creator`, `posterUrl`, `releaseYear`, `catalogId`, `ratingSystem`, `headRating`, `heartRating`, `rating`, `notesSpoiler` and a 280-character `excerpt`. Spoilers have no excerpt. Render all text as plain text. The JSON endpoints allow cross-origin GET without credentials. Invalid filters return 400, missing or disabled resources return 404 and upstream failures return 503.

## Static site example

For a Jekyll site, run this Node script before building. It refreshes the entire collection so revoked or anonymised reviews disappear on the next build. Add selected IDs to `featured` to pin cards without duplicating them. A disabled archive clears the collection. Other errors fail the build.

```js
import { mkdir, writeFile } from "node:fs/promises";

const origin = "https://headandheart.app";
const featured = new Set(["REVIEW_ID"]);
const rows = [];
let next = "/api/reviews/@indigo?limit=50";
while (next) {
  const response = await fetch(new URL(next, origin));
  if (response.status === 404) {
    rows.length = 0;
    break;
  }
  if (!response.ok) throw new Error("Review feed failed " + response.status);
  const page = await response.json();
  rows.push(...page.reviews);
  next = page.next;
}
rows.sort((a, b) => Number(featured.has(b.reviewId)) - Number(featured.has(a.reviewId)));
await mkdir("_data", { recursive: true });
await writeFile("_data/reviews.json", JSON.stringify(rows));
```

Use your own site styles with this Liquid template.

```liquid
{% for review in site.data.reviews %}
  <article class="review">
    <h2><a href="{{ review.url | escape }}">{{ review.title | escape }}</a></h2>
    {% if review.headRating and review.heartRating %}
      <p>Head {{ review.headRating }} / 5 · Heart {{ review.heartRating }} / 5</p>
    {% elsif review.ratingSystem == "stars_5" %}
      <p>{{ review.rating }} / 5 stars</p>
    {% elsif review.ratingSystem == "thumbs" %}
      <p>{% if review.rating == 1 %}Thumbs up{% else %}Thumbs down{% endif %}</p>
    {% endif %}
    <p>{% if review.notesSpoiler %}Contains spoilers{% else %}{{ review.excerpt | escape }}{% endif %}</p>
  </article>
{% endfor %}
```

Schedule a rebuild on your site or trigger one after publishing. Feed readers and external sites can retain older copies. These endpoints run on Cloudflare Pages with the Convex deployment selected by the frontend build. Static Vite previews alone do not serve the Functions routes.
