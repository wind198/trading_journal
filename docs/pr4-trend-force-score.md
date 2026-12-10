# PR4 — Force Score in Trend Integrity

Reuse the Workspace ForceScorePrimitive and shared calculateForceScores algorithm in Analysis M3 and M15. Match Workspace by excluding the newest candle, and map scores to Analysis close-time coordinates. Attach the primitive once per chart lifecycle; clear scores when switching to Force clusters. No additional data acquisition, settings, dependencies or algorithm changes. Existing green/red bars, 0–100 scoring and dashed 50 reference are unchanged.

## Validation

Run live-profile and PoV tests. In browser compare Workspace and Analysis score bars for identical candle history; verify timestamp alignment, profile switching, pagination, polling and mobile chart readability. Full build and browser validation remain required.
