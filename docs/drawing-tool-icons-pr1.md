# PR1 — Geometry-based drawing icons

## Scope

Keep `drawing-tool-catalog.ts` as the shared source of drawing labels and icons.
Use geometry-specific SVGs for channel, trendline, rectangle, Fibonacci range,
Fibonacci extension, polyline arrow and warning circle. Keep Lucide for text,
measure, markers and generic actions. Use currentColor and the same 24px grid.

Use the catalog in the drawing menu (including active marker), favorite list,
floating favorites and selected-drawing indicator beside the existing delete
button. Resolve legacy persisted marker kinds through the existing marker
variant resolver. The baseline has no separate persisted-object list; do not
introduce one in this PR.

No changes to drawing IDs, favorite storage, primitives, creation/edit runtime,
chart gestures or database. Polyline touch creation and time Fibonacci are
separate PRs.

## Acceptance checks

- Every favorite ID has exactly one catalog entry; existing order and labels remain.
- Range/extension and channel/polyline have distinct, recognizable silhouettes.
- Active marker and selected legacy marker use the correct directional icon.
- Existing delete, cancel, selection and favorite behavior remain unchanged.
- Check menu, favorites and selected-object indicator on desktop and tablet;
  check compact viewport overflow, contrast and keyboard accessibility.
- Run workspace/chart tests, typecheck, lint and browser checks before merge.
