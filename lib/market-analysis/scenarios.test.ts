import { test } from "node:test";
import assert from "node:assert/strict";
import { keyLevels, levelDefaults, parseTree, deleteSubtree } from "./scenarios";
const root = {
  id: "root",
  parentId: null,
  label: "Root",
  color: "#123456",
  start: 100,
  end: 200,
  low: 1,
  high: 2,
};
test("tree round trip and descendant deletion", () => {
  const child = {
    ...root,
    id: "child",
    parentId: "root",
    description: "Wait for a retest.\nCheck the close.",
  };
  const nodes = [root, child];
  assert.deepEqual(parseTree(JSON.stringify({ version: 1, nodes })), nodes);
  assert.deepEqual(deleteSubtree(nodes, "root"), []);
  assert.deepEqual(deleteSubtree(nodes, "child"), [root]);
});
test("reject cycles and missing parents", () => {
  for (const parentId of ["root", "missing"])
    assert.throws(() => parseTree(JSON.stringify({ version: 1, nodes: [{ ...root, parentId }] })));
});
test("reject malformed and duplicate scenario nodes", () => {
  for (const nodes of [
    [{ ...root, id: "" }],
    [root, root],
    [{ ...root, color: null }],
    [{ ...root, description: 42 }],
    [{ ...root, start: root.end }],
  ]) {
    assert.throws(() => parseTree(JSON.stringify({ version: 1, nodes })));
  }
});
test("levels have thin nonoverlapping zones and independent visits", () => {
  const bars = Array.from({ length: 100 }, (_, i) => {
    const close = 1.08 + (i % 10 < 5 ? 0 : 0.001);
    return {
      close,
      open: close,
      low: close - 0.00001,
      high: close + 0.00001,
      closeTime: new Date(i * 180000).toISOString(),
    };
  });
  const levels = keyLevels(bars);
  assert.ok(levels.length >= 2);
  for (const z of levels) {
    assert.ok(Math.abs(z.high - z.low - 2 * levelDefaults.bandwidth * 0.0001) < 1e-10);
    assert.ok(z.visits >= 3);
    assert.ok(z.score <= 100);
    assert.ok(!levels.some((other) => other !== z && other.low < z.high && other.high > z.low));
  }
  assert.deepEqual(keyLevels([]), []);
});

test("lookback uses only the latest requested bars for all level calculations", () => {
  const bars = Array.from({ length: 200 }, (_, i) => {
    const close = (i < 100 ? 1.08 : 1.12) + (i % 10 < 5 ? 0 : 0.001);
    return {
      open: close,
      high: close + 0.00001,
      low: close - 0.00001,
      close,
      closeTime: new Date(i * 180000).toISOString(),
    };
  });
  const recent = keyLevels(bars, { ...levelDefaults, lookback: 100 });
  assert.ok(recent.length > 0);
  assert.ok(recent.every((level) => level.low > 1.1));
  assert.deepEqual(recent, keyLevels(bars.slice(-100)));
  assert.deepEqual(keyLevels(bars, { ...levelDefaults, lookback: 500 }), keyLevels(bars));
  assert.throws(() => keyLevels(bars, { ...levelDefaults, lookback: -1 }));
});
