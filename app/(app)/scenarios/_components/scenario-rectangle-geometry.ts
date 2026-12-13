import type { ScenarioNode } from "@/lib/market-analysis/scenarios";

export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; r: number; b: number };
type Corner = "lt" | "rt" | "lb" | "rb";
export type RectangleHandle = Corner | "move";
export type ScenarioBounds = Pick<ScenarioNode, "start" | "end" | "high" | "low">;

export const corners = (g: Rect): [number, number, Corner][] => [
  [g.x, g.y, "lt"],
  [g.r, g.y, "rt"],
  [g.x, g.b, "lb"],
  [g.r, g.b, "rb"],
];

export function hitScenarioRectangle(
  nodes: readonly ScenarioNode[],
  selected: string | null,
  geometry: (node: ScenarioNode) => Rect | null,
  point: Point,
  coarse: boolean,
): { node: ScenarioNode; handle: RectangleHandle } | null {
  const active = nodes.find((node) => node.id === selected);
  const activeRect = active && geometry(active);
  if (active && activeRect) {
    let nearest: Corner | null = null;
    // Keep a move target in the center even when a rectangle is zoomed out.
    let distance = Math.min(
      coarse ? 18 : 8,
      Math.hypot(activeRect.r - activeRect.x, activeRect.b - activeRect.y) / 2,
    );
    for (const [x, y, corner] of corners(activeRect)) {
      const d = Math.hypot(point.x - x, point.y - y);
      if (d < distance) {
        nearest = corner;
        distance = d;
      }
    }
    if (nearest) return { node: active, handle: nearest };
  }
  const hitsBody = (g: Rect) =>
    Math.hypot(
      Math.max(g.x - point.x, 0, point.x - g.r),
      Math.max(g.y - point.y, 0, point.y - g.b),
    ) <= (coarse ? 10.5 : 6);
  if (active && activeRect && hitsBody(activeRect)) return { node: active, handle: "move" };
  // Match paint order. Selected rectangle is painted on top, then newest wins.
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if (node === active) continue;
    const rect = geometry(node);
    if (rect && hitsBody(rect)) return { node, handle: "move" };
  }
  return null;
}

export function moveScenarioBounds(
  original: ScenarioBounds,
  handle: RectangleHandle,
  target: ScenarioBounds,
): ScenarioBounds | null {
  const { start, end, high, low } = original;
  const minTime = Math.min(60, end - start);
  const minPrice = Math.min(0.00001, high - low);
  const bounds =
    handle === "move"
      ? target
      : {
          start: handle[0] === "l" ? Math.min(end - minTime, target.start) : start,
          end: handle[0] === "r" ? Math.max(start + minTime, target.end) : end,
          high: handle[1] === "t" ? Math.max(low + minPrice, target.high) : high,
          low: handle[1] === "b" ? Math.min(high - minPrice, target.low) : low,
        };
  if (
    !Object.values(bounds).every(Number.isFinite) ||
    bounds.start >= bounds.end ||
    bounds.low >= bounds.high
  )
    return null;
  if (bounds.start === start && bounds.end === end && bounds.high === high && bounds.low === low)
    return null;
  return bounds;
}

/** Project the displaced edges independently because time is nonlinear across gaps. */
export function dragScenarioRectangle(
  node: ScenarioBounds,
  handle: RectangleHandle,
  rect: Rect,
  delta: Point,
  world: (point: Point) => { time: number; price: number } | null,
): ScenarioBounds | null {
  const left = world({ x: rect.x + delta.x, y: rect.y + delta.y });
  const right = world({ x: rect.r + delta.x, y: rect.b + delta.y });
  if (!left || !right) return null;
  return moveScenarioBounds(node, handle, {
    start: left.time,
    end: right.time,
    high: left.price,
    low: right.price,
  });
}
