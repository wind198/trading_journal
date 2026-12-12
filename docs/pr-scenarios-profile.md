# Scenarios analysis profile

Scenarios has its own view in the application navigation. The existing frozen-snapshot Analysis view remains separate.

## Scope

- Single full-size pane, M3 default and M15 switch; shared dashboard history/recent queries. Candle timestamps are bar-open times and the latest bar may be provisional.
- One EURUSD tree persisted in versioned browser localStorage, independent of timeframe. UTC epoch seconds and absolute prices; parent IDs define edges.
- KDE key levels from confirmed swings and closes, default 0.6-pip half-width. Lookback limits the calculation to the latest N loaded bars, including the provisional bar; zero uses all loaded bars. Grid accumulation is bounded; scores are relative density, not reversal probability.
- Collapsible editor, navigation/edit modes, roots/children, touch/pointer drag and resize, keyboard-editable bounds, labels/colors, focus, subtree deletion and JSON import/export.
- No backend or dependency changes. Existing PoV profiles remain separate.

## Implementation notes

The dedicated scenario chart uses a canvas overlay and a cancellable animation loop, matching the reference HTML. Timestamp interpolation uses actual loaded candle timestamps, with timeframe-duration extrapolation outside the loaded range. Future positions are approximate across market closures until actual candles are available. Imported JSON uses the new timestamp format, not the prototype's logical-index format. Invalid persisted trees are preserved rather than overwritten; a valid import can recover storage.

## Validation

Run `pnpm test:market-analysis`, `pnpm typecheck`, and `pnpm lint` with installed dependencies. Manual browser checks: switch M3/M15 and verify same nodes and edges; pan/load older candles and verify timestamp anchors; reload and verify storage; drag/resize using mouse and tablet; collapse editor and pan/zoom; test JSON import/export and malformed import; verify existing dual-pane profiles.
