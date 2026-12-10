# PR2 — shared tick-volume acquisition

- Split price histogram and time histogram acquisition. Preserve the combined endpoint and time-only mode; add authenticated price-only mode using the same price RPC and grid validation.
- Both Workspace volume profile and initial Analysis scan use the existing QueryClient for time buckets, keyed by symbol, interval and exclusive millisecond bounds. Price grids never participate in time-count identity.
- Reuse only non-invalidated windows acquired within 25 seconds. Cross-range reuse requires complete aligned buckets and request start after bucket close; missing ranges are fetched via time-only mode. Empty bins are covered, not missing. Exact active windows may be reused briefly, but refresh after a close.
- Keep current polling and foreground behavior. Shared time requests can finish when a scan is abandoned; the scan cannot commit after abort. Workspace price requests still honor cancellation. Hard market reload clears both caches. New volume profile key avoids restoring old combined payloads.
- Preserve frozen scan snapshot, price grid, existing exclusive end convention and missing-volume behavior. Live VW force incremental refresh remains unchanged: it intentionally re-reads recent candles and tick corrections, and requires a separate cursor/correction contract before sharing.
- No migrations or dependencies. Cold Workspace performs two parallel HTTP requests instead of one, but still executes the same two RPCs. Warm overlap can avoid time RPCs; disjoint gaps may require multiple requests. No measured latency claim.

## Verification

Run volume coverage tests; validate both navigation directions with matching M3 intervals, grid changes, stale cache, partial boundaries, market closures, hard reload and live candle close. Compare exact price/time payload against legacy combined API. Run typecheck/build/browser checks before merge.
