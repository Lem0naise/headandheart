import { serveReviews } from "../../../server/reviewFeeds.js";

export function onRequest(context) {
  const { key } = context.params;
  return key.startsWith("@")
    ? serveReviews(context, "json", key.slice(1))
    : serveReviews(context, "single", key);
}
