import assert from "node:assert/strict";
import test from "node:test";
import {
  dragScenarioRectangle,
  hitScenarioRectangle,
  moveScenarioBounds,
} from "./scenario-rectangle-geometry";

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
  assert.deepEqual(
    moveScenarioBounds(node, "move", { start: 110, end: 210, high: 1.5, low: 0.5 }),
    {
      start: 110,
      end: 210,
      high: 1.5,
      low: 0.5,
    },
  );
  assert.deepEqual(moveScenarioBounds(node, "lt", { ...node, start: 1099, high: -8 }), {
    start: 140,
    end: 200,
    high: 1.00001,
    low: 1,
  });
  assert.equal(moveScenarioBounds(node, "move", { ...node, start: Infinity }), null);
  assert.equal(moveScenarioBounds(node, "lt", node), null);
  const narrow = { start: 100, end: 110, high: 1.000001, low: 1 };
  assert.equal(moveScenarioBounds(narrow, "lt", { ...narrow, start: 120, high: 0.000001 }), null);
});

test("a held drag follows displaced edges across a nonlinear time scale", () => {
  const world = ({ x, y }: { x: number; y: number }) => ({
    time: x <= 50 ? 5 * x : 250 + 40 * (x - 50),
    price: 130 - y,
  });
  const rect = { x: 20, y: 30, r: 40, b: 50 };
  const original = { start: 100, end: 200, high: 100, low: 80 };
  const delta = { x: 20, y: 10 };
  assert.deepEqual(dragScenarioRectangle(original, "move", rect, delta, world), {
    start: 200,
    end: 650,
    high: 90,
    low: 70,
  });
  assert.deepEqual(dragScenarioRectangle(original, "rb", rect, delta, world), {
    start: 100,
    end: 650,
    high: 100,
    low: 70,
  });
});
