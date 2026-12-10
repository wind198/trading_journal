# PR3 — live analysis profiles

Analysis is a read-only live market view. It observes the same EURUSD M3/M15 history and recent query options as Workspace (1,000-bar pages, 10 recent bars, 25-second freshness, 30-second foreground polling and existing focus/reconnect policy). No manual scan, frozen historical cutoff, entry selection, order proposal, search or submission remains in the screen. Obsolete trade-proposal UI components are deleted. The old scan API and pure trade-evaluation modules stay available for compatibility; Workspace execution is untouched.

Trend integrity and Force clusters share the same candle stream; their per-timeframe settings and profile choice survive navigation via the existing session provider. Active candles participate in display-only calculations and are provisional. Close timestamps remain the overlay coordinate convention. The former scan report/evidence dialog is removed with the scan workflow; no report or tick-volume acquisition is required for the two profiles. Chart instances survive polling, profile changes and settings changes, with explicit viewport reset and older-page loading near the left edge. Cache invalidation/persistence remain owned by the shared QueryClient. The existing Workspace convention of merging history and rolling recent pages is retained; recovery of disconnected windows after long gaps is not changed in this PR.

## Verification

Run live-profile and PoV tests; check shared network requests in both navigation directions, active-bar corrections, profile switching without fetches, left-edge pagination, expanded/hidden panes, viewport preservation, refresh errors, responsive layout, and absence of order controls. Build/typecheck/browser tests required before merge.
