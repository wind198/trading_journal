import assert from "node:assert/strict";
import { test } from "node:test";
import { liveProfileBars } from "./live-profile";
const bar = (time: number, close = 1) => ({ time, open: 1, high: 2, low: 1, close });
test("merges paginated history and recent corrections in timestamp order", () => {
  const bars = liveProfileBars([[bar(180), bar(360)], [bar(0)]], [bar(360, 2), bar(540)], "3m");
  assert.deepEqual(bars.map((b) => Date.parse(b.closeTime)), [180000, 360000, 540000, 720000]);
  assert.deepEqual(bars.map((b) => b.close), [1, 1, 2, 1]);
});
test("includes active candles and updates their OHLC without appending duplicates", () => {
  const first = liveProfileBars([], [bar(900)], "15m");
  const next = liveProfileBars([], [bar(900, 2)], "15m");
  assert.equal(first[0].closeTime, next[0].closeTime);
  assert.equal(next[0].close, 2);
  assert.equal(next.length, 1);
});
test("empty cache produces no synthetic candles", () => {
  assert.deepEqual(liveProfileBars([], [], "3m"), []);
});
