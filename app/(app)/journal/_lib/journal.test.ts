import assert from "node:assert/strict";
import test from "node:test";
import { dateBounds, emptyChecklist, localDay, parseR, snapshotColumn, summarize, type Review } from "./journal";

test("all checklist conditions start unchecked", () => {
  assert.deepEqual(Object.values(emptyChecklist()), [false, false, false, false, false]);
  assert.equal(snapshotColumn("plan"), "plan_snapshot_path");
  assert.equal(snapshotColumn("result"), "result_snapshot_path");
});
test("date range includes the entire selected local day", () => {
  const bounds = dateBounds("2026-12-15", "2026-12-15");
  assert.equal(localDay(new Date(bounds.start!)), "2026-12-15");
  assert.equal(localDay(new Date(bounds.end!)), "2026-12-16");
  assert.throws(() => dateBounds("2026-12-16", "2026-12-15"));
});
test("R is optional and only recorded for completed trades", () => {
  assert.equal(parseR("+2.5", "WIN"), 2.5);
  assert.equal(parseR("-1", "LOSS"), -1);
  assert.equal(parseR("0", "BREAKEVEN"), 0);
  assert.equal(parseR("", "WIN"), null);
  assert.equal(parseR("1", "SKIPPED"), null);
  assert.equal(parseR("1", "PENDING"), null);
  assert.throws(() => parseR("Infinity", "WIN"));
  assert.throws(() => parseR("1.12345", "WIN"));
});
test("summary excludes pending and skipped trades and distinguishes missing reviews", () => {
  const entry = (result: Review["result"], realized_r: number | null, followed_plan: boolean | null): Review => ({ result, realized_r, followed_plan, review_note: null });
  assert.deepEqual(summarize([entry("WIN", 2, true), entry("LOSS", -1, false), entry("BREAKEVEN", null, null), entry("PENDING", null, null), entry("SKIPPED", null, null)]), { count: 5, closed: 3, winRate: 1 / 3, netR: 1, recordedR: 2, adherence: 0.5 });
  assert.deepEqual(summarize([]), { count: 0, closed: 0, winRate: null, netR: null, recordedR: 0, adherence: null });
});
