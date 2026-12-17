import { serveReviews } from "../../../server/reviewFeeds.js";

export function onRequest(context) {
  const { resource, username } = context.params;
  if (resource === "reviews") return serveReviews(context, "html", username);
  if (resource === "reviews.xml") return serveReviews(context, "rss", username);
  return context.next();
}
