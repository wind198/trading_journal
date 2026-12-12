import assert from "node:assert/strict";
import test from "node:test";
import { hitScenarioRectangle, moveScenarioBounds } from "./scenario-rectangle-geometry";

const node = {
  id: "parent",
  parentId: null,
  label: "Parent",
  color: "#60a5fa",
  start: 100,
  end: 200,
  high: 2,
  low: 1,
};
const child = { ...node, id: "child", parentId: node.id };
const rect = { x: 20, y: 20, r: 70, b: 60 };

test("rectangle hits follow paint order and only expose selected handles", () => {
  const nodes = [node, child];
  const hit = (selected: string | null, x: number, y: number, coarse = false) =>
    hitScenarioRectangle(nodes, selected, () => rect, { x, y }, coarse);
  assert.deepEqual(hit(null, 20, 20), { node: child, handle: "move" });
  assert.deepEqual(hit(node.id, 45, 40), { node, handle: "move" });
  assert.deepEqual(hit(node.id, 20, 20), { node, handle: "lt" });
  assert.equal(hit(node.id, 10, 20), null);
  assert.deepEqual(hit(node.id, 10, 20, true), { node, handle: "lt" });
  assert.equal(hit(null, 0, 0, true), null);
});

test("tight rectangles still have a move target and choose nearest corner", () => {
  const small = { x: 0, y: 0, r: 12, b: 12 };
  const hit = (x: number, y: number) =>
    hitScenarioRectangle([node], node.id, () => small, { x, y }, true)?.handle;
  assert.equal(hit(6, 6), "move");
  assert.equal(hit(7, 2), "rt");
  assert.equal(hit(6, 2), "lt");
});

test("bounds edits preserve opposite corners, clamp crossing, and accept existing narrow nodes", () => {
  assert.deepEqual(moveScenarioBounds(node, "move", 10, -0.5), {
    start: 110,
    end: 210,
    high: 1.5,
    low: 0.5,
  });
  assert.deepEqual(moveScenarioBounds(node, "lt", 999, -10), {
    start: 140,
    end: 200,
    high: 1.00001,
    low: 1,
  });
  assert.equal(moveScenarioBounds(node, "move", Infinity, 0), null);
  assert.equal(moveScenarioBounds(node, "lt", 0, 0), null);
  const narrow = { start: 100, end: 110, high: 1.000001, low: 1 };
  assert.equal(moveScenarioBounds(narrow, "lt", 20, -1), null);
});
