import { previewPage } from "../../server/pageMeta.js";

const types = { movie: "Film", book: "Book", tvshow: "TV show", videogame: "Video game", boardgame: "Board game" };

export function onRequest(context) {
  const { id } = context.params;
  return previewPage(context, "catalog:get", { id }, item => ({
    title: item.title + (item.year ? ` (${item.year})` : ""),
    description: [types[item.type], item.creator, item.description || item.title].filter(Boolean).join(" · "),
    image: item.posterUrl,
    path: "/media/" + encodeURIComponent(id),
  }));
}
