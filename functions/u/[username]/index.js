import { previewPage } from "../../../server/pageMeta.js";

export function onRequest(context) {
  return previewPage(context, "users:getPublicProfilePreview", { username: context.params.username }, profile => ({
    title: profile.displayName ? `${profile.displayName} (@${profile.username})` : "@" + profile.username,
    description: profile.bio?.trim() || `Explore @${profile.username}’s media journal on Head & Heart.`,
    image: profile.avatarUrl,
    type: "profile",
    path: "/u/" + encodeURIComponent(profile.username),
  }));
}
