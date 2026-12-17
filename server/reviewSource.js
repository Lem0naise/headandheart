// Use the same deployment as the built SPA, including on branch previews.
// Convex deploy supplies VITE_CONVEX_URL at build time only.
export const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

export async function reviewSource({ request, env }, path, args) {
  const asset = await env.ASSETS.fetch(new URL("/", request.url));
  const shell = await asset.text();
  const deployment = shell.match(/<meta name="convex-url" content="(https:\/\/[\w-]+\.convex\.cloud)"/)?.[1];
  if (!deployment) throw new Error("Review source unavailable");
  const result = await fetch(`${deployment}/api/query`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, args, format: "json" }),
  });
  if (!result.ok) throw new Error("Review source unavailable");
  const data = await result.json();
  if (data.status !== "success") throw new Error("Review source unavailable");
  return { asset, shell, value: data.value };
}
