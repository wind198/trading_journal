# PR1 — shared market candle acquisition

- Use the authenticated layout's existing QueryClient and persistence. Keep the dashboard query module as a compatibility re-export.
- Latest scans acquire the same 1,000-bar history pages and 10-bar recent query as Workspace. Use fresh cache entries; refresh recent data if it predates the completed bucket. Require overlap before merging history and recent windows; never assume market closures are missing data.
- Historical scans reuse covered history; fetch an exact exclusive-cutoff range when coverage is unknown. For a covered but short window fetch only the missing older tail. Do not seed latest queries with historical data.
- Preserve 800 completed candles per timeframe, one cutoff, snapshot ID, and existing analysis algorithms. Run analysis in a dedicated worker; terminate it on route exit. Shared in-flight query requests are allowed to finish to warm the cache; an aborted scan cannot commit a snapshot.
- Keep the existing scan API for compatibility. Retrieve tick counts via existing time-only volume-profile API; failures remain nonfatal. Cross-screen volume cache reuse is PR2.
- Recent query mount refetch follows freshness instead of unconditional reload. Explicit Workspace hard reload still clears shared market keys without invalidating a committed Analysis snapshot.

## Validation

Run candle coverage tests, existing market-analysis tests, typecheck, lint and production build. Browser acceptance: Workspace → Analysis with warm cache, Analysis → Workspace cold start, old cutoff, stale/disconnected recent data, explicit reload, worker abort, tick-volume failure. Inspect network calls and compare analysis output against the legacy scan for the same cutoff. No changes to UI or trade evaluation.
