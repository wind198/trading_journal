import assert from "node:assert/strict";
import { test } from "node:test";
import { liveProfileBars, liveProfileForceScores } from "./live-profile";
import { calculateForceScores } from "../market-indicators/force-candles";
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

test("force histogram matches Workspace scores with close-time coordinates for both timeframes", () => {
  for (const [tf, step] of [["3m", 180], ["15m", 900]] as const) {
    const candles = Array.from({ length: 105 }, (_, i) => ({ ...bar(i * step), close: i % 2 ? 1.8 : 1.2 }));
    const expected = calculateForceScores(candles.slice(0, -1));
    assert.ok(expected.length > 0);
    assert.deepEqual(liveProfileForceScores(liveProfileBars([candles], [], tf)),
      expected.map((point) => ({ ...point, time: point.time + step })));
  }
});
test("force histogram excludes newest candle and handles empty history", () => {
  const candles = Array.from({ length: 105 }, (_, i) => bar(i * 180, 1.5));
  const before = liveProfileBars([candles], [], "3m");
  const after = liveProfileBars([candles], [bar(104 * 180, 1.9)], "3m");
  assert.deepEqual(liveProfileForceScores(before), liveProfileForceScores(after));
  assert.deepEqual(liveProfileForceScores([]), []);
});
