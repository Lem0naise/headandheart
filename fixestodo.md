# Fixes to decide / plan later

These are items from the UX audit that need a product/design decision or were explicitly deferred.

## 1. Forgot password / account recovery
- Deferred by owner until auth recovery approach is decided.
- Current auth uses `@convex-dev/auth` Password provider with no verified email/OTP flow.
- Options:
  1. Add a verified email/OTP reset flow via `@convex-dev/auth`.
  2. Use passwordless magic-link/OTP sign-in as the primary auth method.
  3. Keep password auth and document support-led recovery.
- Needs decision before implementation.

## 2. Show times as well as dates
- Owner idea: “add timings as well as dates maybe? to all new things?”
- Existing entries store timestamps (`dateWatched`, `dateAdded`, `dateStarted`, `dateDropped`, `_creationTime`), but many imports and date-only inputs use local noon; showing times blindly could imply precision that isn’t there.
- Suggested plan:
  - Show relative time for recent activity (`today 14:32`, `yesterday 09:15`) with exact date+time in tooltip/title.
  - Show full local date+time on detail/activity rows when timestamp is meaningful; keep date-only entries as dates unless created/logged with a time.
  - Add explicit `loggedAt`/`updatedAt` only if needed; avoid fabricating time for imported historical watches.
- Needs decision on where time should appear and how to treat legacy/imported date-only entries.

## 3. Media page vs detail modal pattern
- Detail modal is convenient for quick viewing; `/media/:id` is a full page and partly duplicates metadata. Links to title pages open in-tab from detail and in new tab from edit.
- Options:
  1. Keep full title page for sharing/catalogue info, strengthen modal actions, and add consistent back/source context.
  2. Make title page the canonical detail surface and reduce modal to quick preview actions.
- Needs product decision on canonical navigation pattern.

## 4. Post-auth automatic save for shared-list picks
- “Sign in to save” currently returns to the item but does not complete the save.
- Options: persist pending save through auth and auto-complete it after sign-in, or label the CTA explicitly as a two-step flow.
- Needs decision on persistence/security (pending intent stored client-side vs one-time token).

---

## Subagent analysis & recommended plans

### 1. Password recovery — recommended plan
Keep Password auth; add verified email OTP reset via `@convex-dev/auth` (`Password({ reset: Email(...) })`) rather than switching to passwordless auth.
- Choose an email sender (Resend/Postmark), add API key env; configure reset email callback.
- Add “Forgot password?” to `SignInForm`: email → code + new password, using `flow: "reset"` / `"reset-verification"`.
- Use neutral responses for unknown emails; handle invalid/expired code + throttling.
- Interim alternative if email infrastructure is unwanted: a short “Contact support to reset password” note — do not ship a dead reset link.

### 2. Times as well as dates — recommended plan
Do not infer times from legacy/imported timestamps (noon placeholders). Add explicit precision.
- Add shared local-day date formatters and tooltips first.
- Add optional `datePrecision: "date" | "datetime"` (or `timeKnown`) to entries and relogs; absent = date-only. No backfill.
- In Log/Edit/Complete/Drop/Rewatch forms, add optional “Add time” toggle; date-only stays default and stores noon as today.
- Display time only when `datetime` (e.g. `today 14:32`); show `_creationTime` separately as “Added to journal …” where useful.

### 3. Media page vs detail modal — recommended plan
Keep both with distinct roles: modal = quick journal entry/actions; `/media/:id` = catalogue/sharing page.
- Keep all personal actions in the modal; title page shows catalogue metadata + journal summary/open-entry/log actions.
- Make link behavior consistent: both modal and edit should open title page in same tab (provider links remain external `↗`).
- Add source/back context on title pages (history back with home fallback) so return to filters/list is preserved.

### 4. Post-auth automatic save — recommended plan
Persist pending save intent in `sessionStorage` (tab-scoped, ~30 min TTL) and auto-complete after auth.
- Store list/catalog IDs + expected title before redirect; server re-validates visibility/ownership/duplicates already.
- On return, consume intent once, run `saveRecommendation`, show saving state.
- Auto-complete only unambiguous `added`/existing-match outcomes; if `ambiguous`, leave the “Save separately” choice to the user.
