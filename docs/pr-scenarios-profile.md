# Scenarios analysis profile

Scenarios has its own view in the application navigation. The existing frozen-snapshot Analysis view remains separate.

## Scope

- Single full-size pane, M3 default and M15 switch; shared dashboard history/recent queries. Candle timestamps are bar-open times and the latest bar may be provisional.
- One EURUSD tree per signed-in account in Supabase, shared by M3 and M15. UTC epoch seconds and absolute prices; parent IDs define edges.
- KDE key levels from confirmed swings and closes, default 0.6-pip half-width. Lookback limits the calculation to the latest N loaded bars, including the provisional bar; zero uses all loaded bars. Grid accumulation is bounded; scores are relative density, not reversal probability.
- Select, move, and resize rectangles directly on the chart with mouse, touch, or pen. Use Add root to start a scenario. Selecting a rectangle opens the floating toolbar for child branches, labels and colors, focus, and subtree deletion. Scenario settings contains JSON import/export and key-level controls.
- Scenario storage uses the authenticated Supabase client and row-level security.

## Implementation notes

The dedicated scenario chart uses a canvas overlay and a cancellable animation loop, matching the reference HTML. Timestamp interpolation uses actual loaded candle timestamps, with timeframe-duration extrapolation outside the loaded range. Future positions are approximate across market closures until actual candles are available. Imported JSON uses the new timestamp format, not the prototype's logical-index format. Apply `migrations/020_scenario_trees.sql` before deploying scenario persistence. Use **Scenario settings → Import scenarios from this browser** to transfer a legacy tree into an empty account tree. A revision check prevents one session from overwriting changes saved by another. If a save conflicts, export the in-memory edits before reloading. The localhost auth bypass continues to use browser storage for development.

## Validation

Run `pnpm test:browser --scenarios` for drag, resize, cancellation, pinch takeover, chart pan, and persistence checks with seeded candles.

Run `pnpm test:market-analysis`, `pnpm typecheck`, and `pnpm lint` with installed dependencies. Manual browser checks: switch M3/M15 and verify same nodes and edges; pan/load older candles and verify timestamp anchors; reload and verify storage; drag/resize using mouse and tablet; clear selection and pan/zoom; test JSON import/export and malformed import; verify existing dual-pane profiles.
