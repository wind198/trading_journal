# Timetable cloud persistence

Apply `migrations/021_time_tables.sql` to the existing Supabase database before deploying the frontend. Use the existing public Supabase URL and publishable key; no service role key or new dependency is required.

One JSONB snapshot per authenticated user preserves the existing v1 timetable shape, including selection, recurring activities, notes and IDs. RLS restricts access to the authenticated owner's row. Application validation is reused; the database validates the snapshot envelope only. Revision-based conditional writes prevent silent lost updates; a retry of an uncertain write reuses the same revision. Conflicts require reloading and reapplying edits; automatic merging is intentionally out of scope.

The page loads cloud state on entry, on window focus and every 30 seconds while visible and idle. Saves are acknowledged before the UI commits them. Refresh is suppressed during editing or unresolved writes. No offline write queue or realtime subscription is included. Times retain the existing wall-clock semantics.

Legacy browser data can be explicitly imported only when no cloud row exists. The confirmation identifies the signed-in account as destination. Local storage is not deleted and is not updated by cloud writes. A cloud row containing an empty timetable collection is still authoritative and does not trigger re-import. Concurrent first imports are protected by the primary key.

## Validation

- `pnpm test:time-table`: seven unit tests passed using the equivalent Node command (including two new mocked storage tests).
- Before deployment: `pnpm typecheck`, `pnpm lint`, `pnpm build`.
- Apply SQL in a test Supabase project; verify anonymous access fails, users A and B cannot read or modify one another's rows, and same-account desktop/mobile sessions see edits after focus or the polling interval.
- Verify import, edit, delete, active selection, stale revision conflict, failed network save/retry, and no re-import after deleting all timetables.
- Full build, browser verification and actual database RLS checks were not run in the editing environment; dependencies and a configured test database were unavailable.
