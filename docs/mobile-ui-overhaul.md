# PR proposal — Make the journal easier to scan and navigate on mobile

Keep the existing typography, palette and desktop navigation. Use the seven annotated phone screenshots as the baseline. Ship the UI in four reviewable commits, with shared rating storage evaluated separately.

## 1. Journal and detail view · 42187, 42190, 42193

In `src/App.tsx` and `src/index.css`:

- Replace the media dropdown with a second single-select pill row matching the status controls. Start with All media, then use the existing media types. Keep status counts and separate tag and sort controls. Give each row an accessible name, visible focus and independent horizontal scrolling. Bring a selected pill into view on URL restore.
- Give each entry a fixed-width left column for cover and media label. When artwork is absent or fails, show the media icon and label once in that same column. Align title starts across rows and keep the score at the right edge. Put date and Head/Heart scores under the title. Keep creator information in details. Span the note across both columns below the artwork, retaining the existing preview limit and status.
- In details, remove the redundant Done badge when the finish date conveys completion. Retain other states. Keep score, favourite and dismiss at the top, then artwork, title, creator, dates, ratings and full note. Show the world comparison before actions. Move Add to list alongside Delete in the footer, visually separate Delete and retain confirmation. Keep Rewatch, Edit and Close together where space permits. Preserve read-only restrictions and focus return.

Check long titles, no score, unavailable ratings, missing artwork, all statuses, combined filters and browser Back. Opening a different item must never show the previous comparison.

## 2. Profiles and Friends · 42200, 42203, 42206

Update `src/App.tsx`, `src/ProfilePage.tsx` and `src/FriendsPage.tsx` together.

- Keep one Profile/Friends switcher mounted above the changing panel. The current views render separate lazy pages. Move the loading boundary inside the switcher, select the requested tab immediately and show a local loading state until the friends query resolves. Warm the Friends module on focus or pointer intent. Keep URL navigation and history working. Never flash an empty list during loading.
- On your profile put avatar, display name and handle at top left, with Edit profile and Copy link stacked at right and the bio below. Remove Back to Journal where persistent navigation already provides it.
- On another profile use the same top alignment with a right-aligned vertical list of comparison, relationship, copy and return actions. Preserve Back to Friends and standalone public navigation. Keep removal distinct from comparison. Allow wrapping on narrow screens.
- Keep favourites first, then Recent Activity before Journal Stats. Preserve privacy checks for every section.

Check cold and repeat switches with slow data, direct profile links, pending requests, empty friends, long names, private profiles, and returning from a comparison. The switcher must stay visible and stationary while loading.

## 3. Wrapped and Stats · 42196

- In `src/WrappedView.tsx` and `src/index.css`, size story mode to the available dynamic viewport (100dvh less persistent app chrome and safe areas). Reserve rows for compact progress, content and navigation. Keep Next or the final action at bottom right on every slide. Use one progress indicator on phones.
- Compact all five slides, especially the records and Top Creators slide. Use short record rows and show the top three creators on small screens. Keep the full ranking in the continuous view. At enlarged text sizes allow the content region to scroll without moving navigation or clipping text.
- In `src/Stats.tsx` remove the scatter plot from Stats. Both charts use Head/Heart pairs, but the scatter plot also distinguishes individual entries by media type. Keep the heat map and retain the shared scatter component for Profile pending separate feedback.

Check all slides at 320×568, 390×844 and desktop with dense and sparse years. At default text size require no story scrolling and a consistent Next position. Verify continuous view still scrolls normally.

## 4. Settings as a destination

Add Settings to the existing view allowlist in `src/urlState.ts` and render the existing settings controls in the app shell in `src/App.tsx`. Route menu and bottom navigation to `?view=settings`. Show the active destination, use a page heading, and remove overlay dismissal and focus trapping from the page. Preserve nested dialogs, save feedback, existing settings entry points and return paths.

Check direct load, refresh, Back/Forward, editing from Profile, save failure, and leaving with unsaved changes. Add URL round-trip tests.

## Rating cache decision

Both entry details and Stats call `getGlobalRating` in `convex/lookup.ts`. It already coalesces concurrent requests and caches results for one hour by media type and sanitized lower-case title. Those maps live in process memory. Users can share a warm hit, but separate runtimes and cold starts can repeat upstream work. Authentication and rate limiting occur before cache lookup.

Keep this PR independent of infrastructure changes. Measure provider calls versus action calls without logging journal titles. If repeated misses warrant it, add an indexed Convex cache behind the existing action, using provider and stable media ID where available, with a type/title fallback. Store only public rating data and freshness timestamps. Start with a 24-hour lifetime for successful results, avoid persisting transient errors and compute personal differences locally. Test cross-user reuse, expiry, provider failure and same-title collisions. No Cloudflare proxy is needed.

## Before opening the PR

Run npm test, npm run lint and npm run build. Attach matching before/after phone screenshots for the seven references plus Settings, and a short recording of a cold Friends switch. Check keyboard navigation, visible focus, 200% text, touch targets and horizontal overflow outside intended scrolling rows. Verify journal mutations, profile permissions and settings persistence with test data.

## Review captures

[Compare the mobile layouts](mobile-review/comparison.webp). Each pair shows the previous layout on the left and this branch on the right. The rows cover Journal and details, both profile views, then Wrapped and Settings.

[Watch the Friends switch](mobile-review/friends.gif) with a simulated 550 ms delay loading the Friends module. The animation uses selected frames from the Chromium recording. All captures use synthetic journal data, placeholder artwork and mocked Convex responses.
