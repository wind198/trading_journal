import type { IChartApi, LogicalRange } from "lightweight-charts";
import type { ScenarioNode } from "@/lib/market-analysis/scenarios";
import { ChartPointerAdapter } from "../../trading-dashboard/_components/chart/chart-pointer-adapter";
import { isCoarsePointerEvent } from "../../trading-dashboard/_components/chart/chart-pointer-gesture";
import {
  hitScenarioRectangle,
  dragScenarioRectangle,
  type Point,
  type Rect,
  type RectangleHandle,
  type ScenarioBounds,
} from "./scenario-rectangle-geometry";

type WorldPoint = { time: number; price: number };
type Gesture = {
  pointerId: number;
  node: ScenarioNode;
  handle: RectangleHandle;
  start: Point;
  slop: number;
  rect: Rect;
  point: Point;
  dragging: boolean;
};

export function bindScenarioRectangleInteraction({
  host,
  chart,
  geometry,
  world,
  snapshot,
  select,
  commit,
}: {
  host: HTMLElement;
  chart: IChartApi;
  geometry: (node: ScenarioNode) => Rect | null;
  world: (point: Point) => WorldPoint | null;
  snapshot: () => { visible: boolean; nodes: readonly ScenarioNode[]; selected: string | null };
  select: (id: string | null) => void;
  commit: (original: ScenarioNode, bounds: ScenarioBounds) => void;
}) {
  const pointer = new ChartPointerAdapter(host, { current: null });
  const coarsePointer = matchMedia("(pointer: coarse)");
  const timeScale = chart.timeScale();
  const listeners = new AbortController();
  const capture = { capture: true, signal: listeners.signal };
  const touchCapture = { ...capture, passive: false };
  let active: Gesture | null = null;
  let ownedTouch = false;
  let pinch: { range: LogicalRange; distance: number; fraction: number; width: number } | null =
    null;

  const cancel = () => {
    pinch = null;
    if (!active) return;
    const { pointerId } = active;
    active = null;
    pointer.releaseById(pointerId);
  };
  const inPane = (p: Point) =>
    p.x >= 0 && p.x < timeScale.width() && p.y >= 0 && p.y < (chart.panes()[0]?.getHeight() ?? 0);

  const trackPointer = (event: PointerEvent, gesture: Gesture) => {
    gesture.point = pointer.localPoint(event);
    gesture.dragging ||=
      Math.hypot(gesture.point.x - gesture.start.x, gesture.point.y - gesture.start.y) >
      gesture.slop;
  };

  const previewBounds = (gesture: Gesture) => {
    if (!gesture.dragging) return null;
    const delta = {
      x: gesture.point.x - gesture.start.x,
      y: gesture.point.y - gesture.start.y,
    };
    if (delta.x === 0 && delta.y === 0) return null;
    return dragScenarioRectangle(gesture.node, gesture.handle, gesture.rect, delta, world);
  };

  host.addEventListener(
    "pointerdown",
    (event) => {
      if (ownedTouch || active || !event.isPrimary || event.button !== 0) return;
      const state = snapshot();
      if (!state.visible) return;
      const point = pointer.localPoint(event);
      if (!inPane(point)) return;
      const coarse = isCoarsePointerEvent(event, coarsePointer.matches);
      const hit = hitScenarioRectangle(state.nodes, state.selected, geometry, point, coarse);
      const rect = hit && geometry(hit.node);
      if (!hit || !rect || !world(point)) return;
      pointer.capture(event, host);
      active = {
        pointerId: event.pointerId,
        node: hit.node,
        handle: hit.handle,
        start: point,
        slop: coarse ? 12 : 3,
        rect,
        point,
        dragging: false,
      };
      ownedTouch = event.pointerType === "touch";
      select(hit.node.id);
      // Suppress compatibility mouse events for the claimed press.
      event.preventDefault();
    },
    capture,
  );

  host.addEventListener(
    "pointermove",
    (event) => {
      if (active?.pointerId === event.pointerId) trackPointer(event, active);
    },
    capture,
  );

  host.addEventListener(
    "pointerup",
    (event) => {
      const gesture = active;
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      trackPointer(event, gesture);
      const bounds = previewBounds(gesture);
      cancel();
      if (bounds) commit(gesture.node, bounds);
    },
    capture,
  );

  const cancelPointer = (event: PointerEvent) => {
    if (active?.pointerId === event.pointerId) cancel();
  };
  host.addEventListener("pointercancel", cancelPointer, capture);
  host.addEventListener("lostpointercapture", cancelPointer, capture);
  host.addEventListener("wheel", cancel, capture);
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && active) cancel();
    },
    capture,
  );
  const interrupt = () => {
    cancel();
    ownedTouch = false;
  };
  window.addEventListener("blur", interrupt, capture);
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) interrupt();
    },
    capture,
  );

  const touchPair = (event: TouchEvent) => {
    const [first, second] = Array.from(event.touches);
    const left = host.getBoundingClientRect().left;
    return {
      center: (first.clientX + second.clientX) / 2 - left,
      distance: Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY),
    };
  };
  const consumeTouch = (event: TouchEvent) => {
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
  };

  // Lightweight Charts locks out native pinch after a single touch has moved.
  // Route touch events for a claimed rectangle press through release, including pinch takeover.
  // Touch sequences that start on chart background go directly to the chart.
  window.addEventListener(
    "touchstart",
    (event) => {
      if (!ownedTouch) return;
      consumeTouch(event);
      if (event.touches.length < 2) return;
      cancel();
      if (event.touches.length !== 2 || !snapshot().visible) return;
      const range = timeScale.getVisibleLogicalRange();
      const width = timeScale.width();
      const { center, distance } = touchPair(event);
      if (range && width && distance > 0)
        pinch = { range, distance, fraction: center / width, width };
    },
    touchCapture,
  );

  window.addEventListener(
    "touchmove",
    (event) => {
      if (!ownedTouch) return;
      consumeTouch(event);
      if (!pinch || event.touches.length !== 2) return;
      const { center, distance } = touchPair(event);
      if (distance <= 0) return;
      const { range, width, fraction } = pinch;
      const initialSpan = range.to - range.from;
      const span = (initialSpan * pinch.distance) / distance;
      const from = range.from + initialSpan * fraction - (span * center) / width;
      timeScale.setVisibleLogicalRange({ from, to: from + span });
    },
    touchCapture,
  );

  window.addEventListener(
    "touchend",
    (event) => {
      if (!ownedTouch) return;
      consumeTouch(event);
      pinch = null;
      if (!event.touches.length) ownedTouch = false;
    },
    touchCapture,
  );
  window.addEventListener(
    "touchcancel",
    (event) => {
      if (!ownedTouch) return;
      consumeTouch(event);
      cancel();
      if (!event.touches.length) ownedTouch = false;
    },
    touchCapture,
  );

  const chartClick: Parameters<IChartApi["subscribeClick"]>[0] = ({ point }) => {
    if (point && snapshot().visible) select(null);
  };
  chart.subscribeClick(chartClick);

  return {
    cancel,
    preview: () => {
      const bounds = active && previewBounds(active);
      return active && bounds ? { id: active.node.id, bounds } : null;
    },
    dispose: () => {
      listeners.abort();
      chart.unsubscribeClick(chartClick);
      interrupt();
    },
  };
}
