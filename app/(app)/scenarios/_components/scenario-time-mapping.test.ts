import assert from "node:assert/strict";
import test from "node:test";
import { createScenarioTimeMapping } from "./scenario-time-mapping";

const origin = 1_800_000_000;
const candles = (step: number, count: number) =>
  Array.from({ length: count }, (_, index) => ({ time: origin + index * step }));

test("future rectangle edges stay in the same slots as regular M3 candles arrive", () => {
  for (const step of [180, 300]) {
    const start = origin + step * 2.5;
    const end = start + 900;
    for (const count of [4, 5, 8, 10]) {
      const mapping = createScenarioTimeMapping(candles(step, count), "M3")!;
      for (const edge of [start, end]) {
        const logical = (edge - origin) / step;
        assert.equal(mapping.logicalAtTime(edge), logical);
        assert.equal(mapping.timeAtLogical(logical), edge);
      }
    }
  }
});

test("a gap can compress the rectangle without changing the UTC anchors", () => {
  const edge = origin + 600;
  const history = candles(300, 2);
  const before = createScenarioTimeMapping(history, "M3")!;
  const after = createScenarioTimeMapping([...history, { time: origin + 1200 }], "M3")!;
  assert.equal(before.logicalAtTime(edge), 2);
  assert.equal(after.logicalAtTime(edge), 1 + 1 / 3);
  assert.equal(after.timeAtLogical(after.logicalAtTime(edge)), edge);
  assert.equal(after.logicalAtTime(origin + 1500), 3, "the gap is not used as the cadence");
});

test("empty and sparse series use the timeframe fallback when needed", () => {
  assert.equal(createScenarioTimeMapping([], "M3"), null);
  const m3 = createScenarioTimeMapping(candles(180, 1), "M3")!;
  const m15 = createScenarioTimeMapping(candles(900, 3), "M15")!;
  assert.equal(m3.logicalAtTime(origin + 900), 5);
  assert.equal(m15.logicalAtTime(origin + 900), 1);
  assert.equal(m3.timeAtLogical(5), m15.timeAtLogical(1));
});
