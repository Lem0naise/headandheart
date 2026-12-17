# Query performance notes

This document records the query-scaling tradeoffs for large journals and large
friend groups. The guiding rule is to keep Convex's reactive reads intact: every
document a result depends on must still be read (or watched through an existing
live query) so edits, privacy changes, and friendship changes take effect
immediately.

## Custom lists (`convex/lists.ts`, `src/ListsPage.tsx`)

### Before

`api.lists.getLists` collected the user's four entire journal tables
(`mediaEntries`, `currentlyItems`, `wishlistItems`, `dnfItems`) on every query
run and built an in-memory map, even when a list referenced only a handful of
items. That made list rendering O(total journal size) in document reads and wire
work. `ListsPage` also always called that hydrated query even though the app
already had a live `getWorkspaceData` subscription with the same journal items.

### Now

- `getLists` still returns the same `HydratedList[]` shape, but it reads only
  the user's `lists` and `listItems` rows, then resolves each uniquely
  referenced journal document with targeted `ctx.db.get` calls (deduplicated
  across lists). List cost now scales with the number of list memberships
  rather than total journal size.
- Hydration still verifies `doc.userId === userId`, drops missing/orphan
  memberships, normalizes stored ratings, and preserves list/item ordering and
  the existing response shape. A stale/corrupt membership status falls back to
  the other status tables, matching the previous behavior.
- `getListsStructure` is a new lightweight query returning only list metadata
  and membership rows (never journal fields). `ListsPage` uses it together with
  the already-loaded live workspace to hydrate items locally via
  `hydrateListsFromWorkspace`. If no workspace is available yet, the page falls
  back to the original `getLists` query, preserving the existing API and
  behavior for callers that only need server hydration.
- **Live updates:** `getLists` reads each referenced item document directly, so
  Convex tracks those documents and recomputes when they change. The workspace
  path is backed by the live workspace subscription plus the live structure
  query; item edits, status moves (which migrate membership rows), list edits,
  and reordering all invalidate the same reactive result.

### Tradeoffs

- Targeted reads make sparse lists much cheaper on large journals, but a list
  containing many items now issues one bounded document read per unique
  referenced item instead of four full-table scans. That is still bounded by
  list size and is always ≤ the old full-journal read set.
- The structure query returns membership metadata (`itemId`, `itemStatus`,
  `note`, etc.) but not titles or ratings. Untrusted clients could already read
  their own structure through `getLists`; only the owner can query it
  (`getAuthUserId`), and no other user's data is exposed.
- Client-side hydration depends on the workspace being loaded. The fallback
  keeps `/lists` and `/lists/:id` working before that cache is ready.

## Friend activity (`convex/users.ts`)

### Before

`api.users.getFriendActivity` collected all accepted and pending friendship
rows, then for each friend queried settings, built an avatar-backed summary,
and queried up to five activity categories. Avatar URL resolution ran inside
that per-friend sequence even for friends with no events, and settings waited
before any category query could start.

### Now

- Accepted friendships are fetched through the existing
  `by_requester_and_status` / `by_addressee_and_status` indexes, so large
  pending-request queues are not collected.
- Reads run in two bounded concurrent phases: first each friend's settings and
  public lists (public lists are visible even when the profile is private),
  then only the categories allowed by current privacy/sharing settings
  (journal entries/currently/favorites require a non-private profile; favorites
  also require `showTopMovies`; wishlist requires opt-in wishlist sharing and a
  non-private profile). Every category query remains an indexed `.take(2)`.
- Events are assembled with minimal friend metadata first, globally sorted and
  capped at 8 using the existing deterministic tie-breaker, and profile/avatar
  summaries (`buildUserSummary`, including storage URL resolution) are resolved
  only for the friends represented in that final feed.
- **Privacy/completeness/live updates:** privacy gating is evaluated on every
  read against current `userSettings`, every event category and deterministic
  ID format is unchanged, and all reads are reactive Convex document/index
  reads. Settings, friendship, list visibility, favorite, and journal changes
  still update or remove feed events immediately.

### Tradeoffs

- Cost is now bounded per friend by at most 1 settings read, 1 public-list scan
  (`.take(2)`), and up to 4 privacy-gated category scans (`.take(2)` each),
  down from an unconditional settings → avatar → 5-category fanout. Inactive
  friends no longer trigger storage URL work.
- It remains O(accepted friends) indexed reads: a truly large friend list still
  issues one small read per friend/category. A materialized per-viewer or
  per-user activity table could collapse that read fanout further, but it would
  add cross-cutting write fanout and invalidation/backfill work for privacy
  toggles, unfriending, list visibility changes, and item moves — risking the
  live privacy guarantees above. The current approach keeps correctness simple
  and avoids maintaining a second source of truth.
