# Trading journal — quick plan and review

## Deployment

Apply `migrations/022_trading_journal_entries.sql` in the existing Supabase project before deploying the frontend. It creates a new table and private bucket, leaving the legacy `trading_journal` table and the timetable feature intact. No dependency or environment variable changes. The app uses the existing authenticated browser client. The Journal navigation item opens `/journal`.

## User flow

1. Choose New plan. Timestamp defaults to the current local time, instrument to EURUSD and timeframe to M3. Choose Buy/Sell and Sub-impulse/C wave; five unchecked flags, note and image are optional. Save before trading. No trading execution is involved.
2. Review later: choose Pending/Win/Loss/Breakeven/Skipped, optionally enter realized R and plan adherence, add a review note and result image. Original plan fields remain read-only. Attachments can be added, replaced or removed explicitly; the original plan image is not versioned.
3. Entries are grouped by device-local calendar date and ordered newest first. Default range is the last 30 days; change or clear dates for history. Filter by setup, direction and result. The four summary metrics use the selected entries. Win rate includes breakeven in the denominator; pending/skipped are excluded. Net R sums only recorded completed R values and shows coverage; plan adherence excludes unassessed reviews.
4. Journal refreshes on entry, focus, every 30 seconds while foregrounded (React Query defaults) and after successful writes. No offline write queue, merge automation or realtime subscription. Reopen on revision conflict.

## Snapshot lifecycle and access

Images can be pasted into the focused upload area, dropped or selected from device. Accept PNG/JPEG/WebP up to 5 MiB. A browser canvas attempts WebP compression, limiting the long edge to 1920 pixels; it retains the original if conversion is unavailable or larger. Actual compressed size varies; chart readability is more important than a fixed size. An object URL provides an immediate local preview. The private bucket serves images via signed URLs valid for 15 minutes, requested on demand. No signed URL is saved to the DB or persisted by the query cache. Existing signed URLs remain valid until expiration even after sign-out, unless the object is removed.

Object keys are `{user_id}/{entry_id}/{plan|result}-{uuid}.{extension}`. Unique paths avoid overwriting an image that another device is using. A save first commits plan/review independently of optional image upload. Attach uploads a new object, conditionally updates the row using its revision, then attempts to remove the previous object. Detach clears the row first, then removes the object; entry deletion follows the same ordering. A known revision conflict removes an unreferenced newly uploaded object. A network failure with uncertain commit intentionally retains the object rather than risking a broken reference. Retrying a plan uses the same ID. Attachment errors retain the selected image in the open editor; the entry is already saved. A revision conflict requires reopening the entry with the latest state.

Storage and database operations are not atomic. Cleanup failures are surfaced; orphaned objects can remain after a browser closes, an ambiguous response or account deletion. For MVP, operators should periodically compare private-bucket object names with non-null snapshot paths in the table (and only remove unreferenced objects older than 24 hours, after confirming no upload is in progress). Remove via Storage API, not direct SQL on `storage.objects`. There is no automated orphan reaper or user-account deletion cleanup in this PR. A service-side cleanup job is a follow-up if required.

Database RLS scopes entries to the authenticated owner; Storage RLS scopes objects to the user ID prefix. Objects are immutable at a given path (no UPDATE policy); replace by uploading a new object. The DB also checks that each referenced path begins with the correct owner, entry and slot. Existing broad Storage policies, if any, must be reviewed before deployment because permissive RLS policies combine with OR. Never expose a service-role key to the browser.

## Validation gates

- `pnpm test:journal` (pure unit tests and storage mock tests).
- `pnpm typecheck`, `pnpm lint`, `pnpm build` with installed dependencies.
- In a test Supabase project apply migration and test RLS with anonymous user and users A/B, including listing, inserting, updating, deleting, signing URLs, attempting cross-owner paths, and verifying disallowed MIME types / oversized files.
- Browser: desktop, tablet and 320/390px mobile. Verify defaults, keyboard/touch controls, pasting/dropping/uploading, preview, full-size view, record persistence without image, retry after image failure, replacement, removal, deletion, signed URL renewal, date boundaries, filters and summaries.
- Two devices: verify same-account refresh and stale-write conflict; verify different accounts do not see each other's rows or images. Regression check Workspace, Analysis, Scenarios, Time Table and Calculator navigation.

No live Supabase database, installed project dependencies or browser session was available in the editing environment. Production build, full typecheck, browser validation and live RLS/storage tests are pending.
