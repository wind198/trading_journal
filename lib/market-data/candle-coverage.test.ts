import assert from "node:assert/strict";
import { test } from "node:test";
import { coveredCandles } from "./candle-coverage";
const bar = (time: number, close = 1) => ({ time, open: 1, high: 2, low: 1, close });
test("historical cutoff excludes history head and future bars", () => {
  assert.deepEqual(coveredCandles([[bar(0), bar(180), bar(360)]], [], 360, 0), [bar(0), bar(180)]);
});
test("fresh overlapping recent bars finalize history head and exclude active bar", () => {
  assert.deepEqual(coveredCandles([[bar(0), bar(180)]], [bar(180, 2), bar(360), bar(540)], 540, 540000), [bar(0), bar(180, 2), bar(360)]);
});
test("disconnected or stale recent window is not coverage", () => {
  assert.equal(coveredCandles([[bar(0), bar(180)]], [bar(360), bar(540)], 720, 720000), null);
  assert.equal(coveredCandles([[bar(0), bar(180)]], [bar(180), bar(360)], 540, 539999), null);
});
test("market closure gaps within a provider page are allowed", () => {
  assert.deepEqual(coveredCandles([[bar(0), bar(180), bar(3600)]], [], 3600, 0), [bar(0), bar(180)]);
});
