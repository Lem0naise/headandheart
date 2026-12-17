# HeadAndHeart — Repository Guide

HeadAndHeart is a minimalist pocket media journal for tracking movies, books, TV shows, video games, and board games across **Done**, **In Progress**, and **Wishlist** (internally `library`, `currently`, and `wishlist`). Users can pick their preferred rating system (`head_heart`, `stars_5`, `score_10`, `thumbs`, or `none`) in Settings or during sign-up, and ratings are always optional on any entry.

## Commands

```bash
npm run dev          # Vite + Convex dev servers
npm run build        # TypeScript project build + Vite production build
npm run lint         # TypeScript checks + ESLint (zero warnings)
npx convex codegen   # regenerate generated Convex types after backend/schema edits
```

## Structure

```text
src/
  App.tsx          # App shell, unified workspace query/cache, routing (/ and /about), MediaCard, MediaModal, SettingsModal
  LandingPage.tsx  # Lazy-loaded public landing page with interactive rating-system preview
  AboutPage.tsx    # Lazy-loaded About & FAQ page (/about)
  Stats.tsx        # Lazy-loaded journal & rating analysis
  ExportModal.tsx  # Lazy-loaded CSV export modal
  types.ts         # Shared frontend models, RatingSystem, UnifiedMedia, getNormalizedScore
  index.css        # Pocket-journal design tokens (Patrick Hand), responsive layout
  main.tsx         # React root and Convex provider
about/
  index.html       # Static HTML entry for /about with dedicated SEO metadata & FAQPage JSON-LD
public/
  robots.txt       # Crawler rules + sitemap pointer
  sitemap.xml      # Canonical URLs (/ and /about)
  og-image.jpg     # Open Graph / Twitter social preview card
convex/
  schema.ts        # Database schema (userSettings, mediaEntries, currentlyItems, wishlistItems)
  users.ts         # Auth user ID + getUserSettings / updateUserSettings
  mediaEntries.ts  # getWorkspaceData, library CRUD, and atomic moveItemStatus
  currently.ts     # In-progress operations and pipeline transitions
  wishlist.ts      # Wishlist operations
  mediaImport.ts   # Canonical CSV import mutation
  lookup.ts        # External media lookup proxy/actions (TMDB, OpenLibrary, RAWG)
```

## UX and UI conventions

- The home view shows a unified **All** journal with status filter pills (**All**, **Done**, **In Progress**, **Wishlist**) showing live counts, plus media-type filter, sort, and instant client-side search.
- One unified `MediaModal` handles adding and editing any status (including moving an existing item across statuses).
- `MediaCard` displays the title large at the top, `Media type · Date` in the subtitle, optional rating badge on the right, and notes in a handwritten pocket-journal block below.
- All styling lives in `src/index.css` with dark and light themes (`Patrick Hand` for handwritten headings/notes, `DM Sans` for crisp UI controls).
- Keep `mobile-bottom-nav` outside the sticky `<header>` so fixed positioning never glitches.
- **Friend notification dot** (`src/friendNotifications.ts`): a small accent dot on the header **Friends** link (≥900px), the menu button (768–899px), the bottom-nav **Social** tab (<768px) and the **Friends** sub-tab. It shows while there are pending incoming friend requests (cleared only by accepting/declining) or friend-activity events the user hasn't seen. Activity counts as seen once the feed is on screen: the desktop Journal sidebar (≥1024px) or the **Friend Activity** section on the Friends page (all viewports). Seen event IDs are stored per user in `localStorage` (`headandheart_friend_activity_seen_v1:<userId>`), synced across tabs; events that were new when the feed opened get a "New" tag for that visit. When the dot is showing, the mobile **Social** tab opens Friends directly instead of Profile.

## Data and behavior invariants

- Convex keeps the three statuses in separate tables (`mediaEntries`, `currentlyItems`, `wishlistItems`) plus `userSettings`.
- `api.mediaEntries.getWorkspaceData` loads the four journal collections while `api.users.getUserSettings` loads settings/avatar separately; the frontend combines them and caches a stale-while-revalidate snapshot in `localStorage` (`headandheart_workspace_v4`, written asynchronously). Lists reuse that live workspace to hydrate `api.lists.getListsStructure` membership rows locally (`src/listHydration.ts`), falling back to server-hydrated `api.lists.getLists` when no workspace is loaded. See `docs/performance.md` for list/friend-activity query scaling tradeoffs.
- Home UI state (view, filters, search, sort, weight, selected item) is synced to validated URL query params via `src/urlState.ts`; use `history.pushState` for meaningful navigation and `replaceState` for transient input.
- External lookup actions in `convex/lookup.ts` require auth, are per-instance rate limited, cached/coalesced, and support `TMDB_READ_ACCESS_TOKEN` (Bearer header) ahead of the legacy query-string `TMDB_API_KEY`.
- Keep a single persistent `<Content>` tree across `authLoading` transitions so browser tab switches or Convex reconnects never unmount modals or reset state.
- CSV imports reuse existing catalog links from the user's journal and existing `mediaEntries` matches by normalized title + type during import. Remaining metadata/backfill linking runs server-side in scheduled `importJobs` batches (see `convex/mediaImport.ts` + `lookup.processImportBackfill`) so closing the import modal does not stop it; provider lookups only run for items that still lack metadata after local matching.
- All Convex functions authorize with `getAuthUserId(ctx)`. All `ctx.db.get`, `patch`, and `delete` calls require an explicit table name as the first argument.
- Never hand-edit `convex/_generated/`; regenerate it with `npx convex codegen` after schema or Convex API changes.
- `Stats.tsx` and `ExportModal.tsx` remain lazy-loaded.

## Environment

The TMDB API key is `TMDB_API_KEY` in `.env.local`, consumed by the Convex backend (not Vite). Other media lookup providers include OpenLibrary and RAWG.

## Deployment (Cloudflare Pages + Convex)

- Cloudflare Pages project serves `headandheart.app` from the production branch `main`.
- Build command: `npm run build:pages`
- Output directory: `dist`
- Required Production environment variable: `CONVEX_DEPLOY_KEY` (generate a Production Deploy Key in the Convex dashboard under the production deployment → Settings → Deploy Key; it must begin with `prod:`). With this key set, the Pages build runs `npx convex deploy --cmd "npm run build"` so Convex functions/schema deploy before the frontend builds. A production build on `main` without a key or with a dev/preview/project key fails loudly instead of shipping a frontend-only deploy or targeting the wrong Convex deployment.
- Optional Preview environment variable: a Convex Preview Deploy Key, if preview branches should deploy isolated Convex preview deployments. Preview branches without a deploy key skip `npx convex deploy` and only run `npm run build`.
- Local `npm run build` stays fast and local-safe: it never runs `convex deploy`.

### List editing and friend navigation

The journal picker searches titles and creators locally across the four statuses,
renders 40 rows at a time and preserves selections across filters. The atomic
`lists.addItemsToList` mutation accepts 1–100 items, validates ownership before
writing, and reports duplicates separately. Reordering requires a complete
permutation. Shared links use `lists.ownsList` before loading the owner's editor.
Accepted friends open profiles directly when a username exists. Removal is in the
row's actions popover and requires confirmation.
