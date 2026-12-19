import { previewPage } from "../../server/pageMeta.js";

export function onRequest(context) {
  const listId = context.params.id;
  return previewPage(context, "lists:getSharedList", { listId }, list => list.visibility === "public" && ({
    title: list.name + (list.username ? " by @" + list.username : ""),
    description: list.description?.trim() || `Explore ${list.name} on Head & Heart.`,
    image: list.items.find(item => item.posterUrl?.startsWith("https://"))?.posterUrl,
    path: "/lists/" + encodeURIComponent(listId),
  }));
}
