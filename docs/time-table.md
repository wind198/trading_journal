# Time Table

Open **Time Table** from the desktop navigation or the application menu. Create separate schedules and switch between them with the Timetable selector. Each schedule has its own activities, recurring every day or on one weekday. Times use a 24-hour local clock. Overlaps are allowed and the end must be later than the start on the same day.

The list sorts activities by recurrence and start time. Forms keep edits in a draft until Save succeeds. Deleting a timetable also deletes its activities. The first remaining timetable becomes selected when the active one is deleted.

## Storage

The route stores a versioned JSON snapshot at `trading-journal:time-tables:v1` in browser localStorage. The snapshot contains the schedules, their activities and the last selection. A failed write keeps the previous selection and activities visible, along with the draft if a dialog is open. A failed read or invalid snapshot disables editing and leaves the saved bytes in place.

Schedules are shared by sign-ins on the same browser profile and origin. Clearing site data removes them. Simultaneous edits in separate tabs can overwrite each other. Duplicate timetable names are allowed. The first version uses one recurrence per activity and same-day time ranges.

## Checks

- `pnpm test:time-table` exercises the model, schema validation, immutable updates, selection and sorting.
- `pnpm test:browser --time-table` exercises the feature in the existing Chromium fixture at 320, 390, 768, 844 and 1440 pixels wide. It covers desktop links and the compact menu, keyboard dialog entry and cancellation, focus restoration, activity and timetable changes, schedule isolation, refresh, route changes and storage failures. The fixture writes screenshots and a report under `artifacts/browser/time-table/`.
- `pnpm test:browser` also runs the Workspace regression checks. The browser fixture uses the existing localhost auth bypass, so the checks do not exercise a signed-in session or sign-out.

The production build, Time Table unit tests, targeted Chromium checks, Scenarios browser checks and Calculator unit tests passed. The full repository gates remain open. The frozen install rejects the placeholder build setting for `@scarf/scarf`. ESLint exits in the Minimatch dependency, and TypeScript reports errors elsewhere in the repository. The UI and market-analysis suites report failures outside Time Table. The Workspace browser regression encounters a chart layout popover that intercepts the test's tap target at 320px and 390px. It passes at the other three tested widths.
