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
  dt: number,
  dp: number,
): ScenarioBounds | null {
  const { start, end, high, low } = original;
  const minTime = Math.min(60, end - start);
  const minPrice = Math.min(0.00001, high - low);
  const bounds =
    handle === "move"
      ? { start: start + dt, end: end + dt, high: high + dp, low: low + dp }
      : {
          start: handle[0] === "l" ? Math.min(end - minTime, start + dt) : start,
          end: handle[0] === "r" ? Math.max(start + minTime, end + dt) : end,
          high: handle[1] === "t" ? Math.max(low + minPrice, high + dp) : high,
          low: handle[1] === "b" ? Math.min(high - minPrice, low + dp) : low,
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
