import assert from "node:assert/strict";
import { test } from "node:test";
import { planTickCoverage, type TickWindow } from "./volume-coverage";
const step = 180_000;
const window = (from: number, to: number, startedAt = to): TickWindow => ({
  from, to, startedAt, bins: [{ time: from / 1000, tickCount: 42 }],
});
test("analysis range supplies complete workspace buckets", () => {
  const result = planTickCoverage({ from: 0, to: step * 2 }, 180, [window(0, step * 3)]);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.bins, [{ time: 0, tickCount: 42 }]);
});
test("workspace window supplies interior analysis buckets, not partial tail", () => {
  const result = planTickCoverage({ from: 0, to: step * 4 }, 180, [window(step, step * 3 - 1)]);
  assert.deepEqual(result.missing, [{ from: 0, to: step }, { from: step * 2, to: step * 4 }]);
});
test("formerly active bucket is not reusable after close", () => {
  assert.deepEqual(planTickCoverage({ from: 0, to: step * 2 }, 180, [window(0, step * 2, step + 1)]).missing,
    [{ from: step, to: step * 2 }]);
});
test("overlapping windows never duplicate counts and empty covered ranges are valid", () => {
  const a = window(0, step * 2);
  const b = { ...window(step, step * 3), bins: [] };
  const result = planTickCoverage({ from: 0, to: step * 3 }, 180, [a, b, a]);
  assert.deepEqual(result.missing, []);
  assert.equal(result.bins.length, 1);
});
test("partial requested edge is fetched rather than slicing a whole bin", () => {
  assert.deepEqual(planTickCoverage({ from: 1, to: step * 2 - 1 }, 180, [window(0, step * 2)]).missing,
    [{ from: 1, to: step * 2 - 1 }]);
});
