"use client";
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import {
  CandlestickSeries,
  createChart,
  ColorType,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
  type LogicalRange,
  type Logical,
} from "lightweight-charts";
import { Button } from "@/components/ui/button";
import {
  keyLevels,
  levelDefaults,
  parseTree,
  deleteSubtree,
  scenarioStorageKey,
  type ScenarioNode,
} from "@/lib/market-analysis/scenarios";
import type { Bar } from "@/lib/market-analysis/pov";
import type { Timeframe } from "@/lib/market-analysis/contracts";
import { defaultChartLayout } from "../../trading-dashboard/_lib/chart/chart-default-layout";

type Point = { x: number; y: number };
type Rect = { x: number; y: number; r: number; b: number };
type Gesture = {
  pointer: number;
  original: ScenarioNode;
  time: number;
  price: number;
  handle: string;
};
const corners = (g: Rect): [number, number, string][] => [
  [g.x, g.y, "lt"],
  [g.r, g.y, "rt"],
  [g.x, g.b, "lb"],
  [g.r, g.b, "rb"],
];
const stamp = (b: Bar) => Date.parse(b.closeTime) / 1000;
export function ScenarioChart({
  bars,
  timeframe,
  resetLayoutEpoch,
  onLoadOlder,
}: {
  bars: readonly Bar[];
  timeframe: Timeframe;
  resetLayoutEpoch: number;
  onLoadOlder: () => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const api = useRef<{ chart: IChartApi; series: ISeriesApi<"Candlestick"> } | null>(null);
  const applied = useRef<readonly Bar[]>([]),
    appliedTf = useRef<Timeframe>(timeframe);
  const older = useRef(onLoadOlder),
    gesture = useRef<Gesture | null>(null);
  const [nodes, setNodes] = useState<ScenarioNode[]>([]),
    [selected, select] = useState<string | null>(null);
  const [ready, setReady] = useState(false),
    [warning, setWarning] = useState("");
  const [toolbar, setToolbar] = useState(false),
    [editing, setEditing] = useState(false),
    [visible, setVisible] = useState(true);
  const [config, setConfig] = useState(levelDefaults);
  const [lookbackInput, setLookbackInput] = useState(String(levelDefaults.lookback));
  const lookbackValue = Number(lookbackInput);
  const lookbackValid = /^\d+$/.test(lookbackInput) && Number.isSafeInteger(lookbackValue);
  const levels = useMemo(() => keyLevels(bars, config), [bars, config]);
  const state = useRef({ nodes, selected, editing, visible, levels, timeframe });
  useEffect(() => {
    state.current = { nodes, selected, editing, visible, levels, timeframe };
  }, [nodes, selected, editing, visible, levels, timeframe]);
  useEffect(() => {
    older.current = onLoadOlder;
  }, [onLoadOlder]);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(scenarioStorageKey);
      if (raw) setNodes(parseTree(raw));
    } catch {
      setWarning("Unable to restore scenarios. Existing storage has been preserved.");
      return;
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(scenarioStorageKey, JSON.stringify({ version: 1, nodes }));
    } catch {
      setWarning("Unable to save scenarios locally.");
    }
  }, [nodes, ready]);
  // Interpolate between actual candle timestamps; extrapolate outside loaded history using timeframe duration.
  const logical = (time: number) => {
    const a = applied.current,
      n = a.length,
      step = appliedTf.current === "M3" ? 180 : 900;
    if (!n) return null;
    if (time <= stamp(a[0])) return (time - stamp(a[0])) / step;
    if (time >= stamp(a[n - 1])) return n - 1 + (time - stamp(a[n - 1])) / step;
    let l = 0,
      r = n - 1;
    while (r - l > 1) {
      const m = (l + r) >> 1;
      if (stamp(a[m]) <= time) l = m;
      else r = m;
    }
    return l + (time - stamp(a[l])) / (stamp(a[r]) - stamp(a[l]));
  };
  const timeAt = (i: number) => {
    const a = applied.current,
      n = a.length,
      step = appliedTf.current === "M3" ? 180 : 900;
    if (!n) return null;
    if (i <= 0) return stamp(a[0]) + i * step;
    if (i >= n - 1) return stamp(a[n - 1]) + (i - n + 1) * step;
    const l = Math.floor(i);
    return stamp(a[l]) + (i - l) * (stamp(a[l + 1]) - stamp(a[l]));
  };
  const geometry = (n: ScenarioNode): Rect | null => {
    const h = api.current,
      l = logical(n.start),
      r = logical(n.end);
    if (!h || l === null || r === null) return null;
    const ts = h.chart.timeScale(),
      x = ts.logicalToCoordinate(l as Logical),
      right = ts.logicalToCoordinate(r as Logical),
      y = h.series.priceToCoordinate(n.high),
      b = h.series.priceToCoordinate(n.low);
    return x === null || right === null || y === null || b === null ? null : { x, y, r: right, b };
  };
  const world = (p: Point) => {
    const h = api.current;
    if (!h) return null;
    const l = h.chart.timeScale().coordinateToLogical(p.x),
      price = h.series.coordinateToPrice(p.y),
      time = l === null ? null : timeAt(l);
    return time === null || price === null ? null : { time, price };
  };
  const reset = () => {
    const h = api.current;
    if (!h || !applied.current.length) return;
    const layout = defaultChartLayout(applied.current.length);
    h.series.priceScale().applyOptions({ autoScale: true, scaleMargins: layout.scaleMargins });
    h.chart.timeScale().setVisibleLogicalRange(layout.logicalRange);
  };
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const css = getComputedStyle(el),
      color = (name: string) => css.getPropertyValue(name).trim();
    const chart = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: color("--card") },
        textColor: color("--foreground"),
      },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      timeScale: { timeVisible: true, secondsVisible: false },
    });
    const series = chart.addSeries(CandlestickSeries, {
      upColor: color("--success"),
      downColor: color("--destructive"),
      borderVisible: false,
      wickUpColor: color("--success"),
      wickDownColor: color("--destructive"),
      priceFormat: { type: "price", precision: 5, minMove: 0.00001 },
    });
    api.current = { chart, series };
    const rangeChanged = (r: LogicalRange | null) => {
      if (r && r.from < 20 && applied.current.length) older.current();
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(rangeChanged);
    const observer = new ResizeObserver(() => {
      if (el.clientWidth && el.clientHeight) chart.resize(el.clientWidth, el.clientHeight);
    });
    observer.observe(el);
    // The overlay follows price-scale gestures as well as time-scale changes, as in the reference prototype.
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const c = canvas.current,
        ctx = c?.getContext("2d");
      if (!c || !ctx) return;
      const w = chart.timeScale().width(),
        h = chart.panes()[0]?.getHeight() ?? 0,
        d = window.devicePixelRatio || 1;
      if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) {
        c.width = Math.round(w * d);
        c.height = Math.round(h * d);
        c.style.width = w + "px";
        c.style.height = h + "px";
      }
      ctx.setTransform(d, 0, 0, d, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const s = state.current,
        last = applied.current.at(-1)?.close;
      for (const [i, z] of s.levels.entries()) {
        const y = series.priceToCoordinate(z.high),
          b = series.priceToCoordinate(z.low),
          mid = series.priceToCoordinate(z.price);
        if (y === null || b === null || mid === null || last === undefined) continue;
        const rgb = last > z.high ? "45,212,191" : last < z.low ? "248,113,113" : "251,191,36";
        ctx.fillStyle = `rgba(${rgb},${0.06 + (0.15 * z.score) / 100})`;
        ctx.fillRect(0, y, w, b - y);
        ctx.strokeStyle = `rgba(${rgb},.65)`;
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(0, mid);
        ctx.lineTo(w, mid);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = "11px system-ui";
        ctx.fillStyle = `rgb(${rgb})`;
        ctx.fillText(
          `L${i + 1} · ${z.price.toFixed(5)} · ${Math.round(z.score)}`,
          8,
          Math.max(12, mid - 4),
        );
      }
      if (!s.visible) return;
      const rects = new Map(s.nodes.map((n) => [n.id, geometry(n)]));
      for (const n of s.nodes) {
        const a = n.parentId && rects.get(n.parentId),
          b = rects.get(n.id);
        if (!a || !b) continue;
        const ax = (a.x + a.r) / 2,
          ay = (a.y + a.b) / 2,
          bx = (b.x + b.r) / 2,
          by = (b.y + b.b) / 2,
          dx = bx - ax,
          dy = by - ay;
        if (Math.hypot(dx, dy) < 1) continue;
        const border = (g: Rect, cx: number, cy: number, vx: number, vy: number) => {
          const k =
            1 /
            Math.max(
              Math.abs(vx) / Math.max(1, (g.r - g.x) / 2),
              Math.abs(vy) / Math.max(1, (g.b - g.y) / 2),
            );
          return [cx + vx * k, cy + vy * k];
        };
        const [x, y] = border(a, ax, ay, dx, dy),
          [u, v] = border(b, bx, by, -dx, -dy);
        if ((u - x) * dx + (v - y) * dy <= 0) continue;
        const angle = Math.atan2(v - y, u - x);
        ctx.strokeStyle = n.color;
        ctx.fillStyle = n.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(u, v);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(u, v);
        ctx.lineTo(u - 10 * Math.cos(angle - 0.45), v - 10 * Math.sin(angle - 0.45));
        ctx.lineTo(u - 10 * Math.cos(angle + 0.45), v - 10 * Math.sin(angle + 0.45));
        ctx.closePath();
        ctx.fill();
      }
      for (const n of [...s.nodes].sort(
        (a, b) => Number(a.id === s.selected) - Number(b.id === s.selected),
      )) {
        const g = rects.get(n.id);
        if (!g) continue;
        ctx.fillStyle = n.color + "29";
        ctx.strokeStyle = n.color;
        ctx.lineWidth = n.id === s.selected ? 2.5 : 1.5;
        ctx.fillRect(g.x, g.y, g.r - g.x, g.b - g.y);
        ctx.strokeRect(g.x, g.y, g.r - g.x, g.b - g.y);
        ctx.save();
        ctx.beginPath();
        ctx.rect(g.x, g.y, g.r - g.x, g.b - g.y);
        ctx.clip();
        ctx.font = "bold 12px system-ui";
        ctx.fillStyle = n.color;
        ctx.fillText(n.label, g.x + 5, g.y + 14);
        ctx.restore();
        if (s.editing && n.id === s.selected) {
          ctx.fillStyle = "#e5e7eb";
          for (const [x, y] of corners(g)) ctx.fillRect(x - 4, y - 4, 8, 8);
        }
      }
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(rangeChanged);
      api.current = null;
      applied.current = [];
      chart.remove();
    };
    // Chart lifetime is independent of profile data and React state; drawing reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const h = api.current;
    if (!h) return;
    const previous = applied.current,
      changed = appliedTf.current !== timeframe,
      range = h.chart.timeScale().getVisibleLogicalRange(),
      anchor = previous[0]?.closeTime,
      shift = anchor ? bars.findIndex((b) => b.closeTime === anchor) : -1;
    applied.current = bars;
    appliedTf.current = timeframe;
    h.series.setData(bars.map((b) => ({ ...b, time: stamp(b) as UTCTimestamp })));
    if (changed || !previous.length) reset();
    else if (range && shift > 0)
      h.chart
        .timeScale()
        .setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift });
  }, [bars, timeframe]);
  useEffect(() => {
    reset();
  }, [resetLayoutEpoch]);
  const exportTree = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ version: 1, nodes }, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "eurusd-scenarios.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const current = nodes.find((n) => n.id === selected);
  const update = (id: string, patch: Partial<ScenarioNode>) =>
    setNodes((old) => old.map((n) => (n.id === id ? { ...n, ...patch } : n)));
  const add = (parentId: string | null) => {
    const c = canvas.current,
      h = api.current;
    if (!c || !h || nodes.length >= 500) return;
    const w = h.chart.timeScale().width(),
      height = h.chart.panes()[0]?.getHeight() ?? 0,
      rw = Math.min(160, w * 0.25),
      rh = Math.min(85, height * 0.22),
      a = world({ x: (w - rw) / 2, y: (height - rh) / 2 }),
      b = world({ x: (w + rw) / 2, y: (height + rh) / 2 });
    if (!a || !b || a.time >= b.time || a.price <= b.price) return;
    const id = crypto.randomUUID();
    setNodes((old) => [
      ...old,
      {
        id,
        parentId,
        label: (parentId ? "Branch " : "Scenario ") + (old.length + 1),
        color: ["#60a5fa", "#34d399", "#fb7185", "#fbbf24", "#c084fc"][old.length % 5],
        start: a.time,
        end: b.time,
        high: a.price,
        low: b.price,
      },
    ]);
    select(id);
    setEditing(true);
    setVisible(true);
  };
  const point = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!editing || gesture.current || e.button !== 0) return;
    const p = point(e),
      w = world(p);
    if (!w) return;
    for (const n of [...nodes]
      .sort((a, b) => Number(a.id === selected) - Number(b.id === selected))
      .reverse()) {
      const g = geometry(n);
      if (!g) continue;
      const handle =
        corners(g).find(([x, y]) => Math.abs(x - p.x) <= 12 && Math.abs(y - p.y) <= 12)?.[2] ??
        (p.x >= g.x && p.x <= g.r && p.y >= g.y && p.y <= g.b ? "move" : null);
      if (!handle) continue;
      select(n.id);
      gesture.current = { pointer: e.pointerId, original: n, time: w.time, price: w.price, handle };
      e.currentTarget.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    select(null);
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const g = gesture.current;
    if (!g || g.pointer !== e.pointerId) return;
    const w = world(point(e));
    if (!w) return;
    const o = g.original,
      k = g.handle,
      dt = w.time - g.time,
      dp = w.price - g.price;
    update(
      o.id,
      k === "move"
        ? { start: o.start + dt, end: o.end + dt, high: o.high + dp, low: o.low + dp }
        : {
            start: k.includes("l") ? Math.min(o.end - 60, o.start + dt) : o.start,
            end: k.includes("r") ? Math.max(o.start + 60, o.end + dt) : o.end,
            high: k.includes("t") ? Math.max(o.low + 0.00001, o.high + dp) : o.high,
            low: k.includes("b") ? Math.min(o.high - 0.00001, o.low + dp) : o.low,
          },
    );
  };
  const finish = (e: PointerEvent<HTMLCanvasElement>) => {
    if (gesture.current?.pointer === e.pointerId) gesture.current = null;
  };
  const cancelGesture = (e: PointerEvent<HTMLCanvasElement>) => {
    const active = gesture.current;
    if (active?.pointer !== e.pointerId) return;
    update(active.original.id, active.original);
    gesture.current = null;
  };
  const focus = () => {
    if (!current || !api.current) return;
    const a = logical(current.start),
      b = logical(current.end);
    if (a === null || b === null) return;
    const pad = Math.max(15, b - a);
    api.current.chart.timeScale().setVisibleLogicalRange({ from: a - pad, to: b + pad });
  };
  const tree = (parentId: string | null, depth = 0): ReactNode =>
    nodes
      .filter((n) => n.parentId === parentId)
      .map((n) => (
        <div key={n.id}>
          <button
            className={
              "block max-w-full truncate rounded px-2 py-1 text-left text-xs " +
              (selected === n.id ? "bg-muted" : "")
            }
            style={{ marginLeft: Math.min(depth, 8) * 12, color: n.color }}
            onClick={() => select(n.id)}
          >
            {depth ? "↳ " : ""}
            {n.label}
          </button>
          {tree(n.id, depth + 1)}
        </div>
      ));
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-2 py-1 text-xs">
        <Button
          size="sm"
          variant={toolbar ? "secondary" : "ghost"}
          aria-expanded={toolbar}
          onClick={() => {
            setToolbar(!toolbar);
            setEditing(false);
            gesture.current = null;
          }}
        >
          Scenario editor
        </Button>
        <label>
          <input
            type="checkbox"
            checked={visible}
            onChange={(e) => {
              setVisible(e.target.checked);
              if (!e.target.checked) setEditing(false);
            }}
          />{" "}
          Show scenarios
        </label>
        <span>{levels.length} key levels · One tree shared by M3 and M15</span>
      </div>
      {warning && (
        <div role="alert" className="px-2 text-xs text-destructive">
          {warning}
        </div>
      )}
      {toolbar && (
        <div className="max-h-[35vh] shrink-0 overflow-auto border-b p-2 text-xs">
          <div className="flex flex-wrap gap-1">
            <Button size="sm" disabled={!ready || !bars.length} onClick={() => add(null)}>
              + Root
            </Button>
            <Button
              size="sm"
              disabled={!ready || !current || !bars.length}
              onClick={() => add(selected)}
            >
              + Child branch
            </Button>
            <Button
              size="sm"
              variant={editing ? "secondary" : "outline"}
              onClick={() => {
                setEditing(!editing);
                setVisible(true);
              }}
            >
              {" "}
              {editing ? "Navigate" : "Edit rectangles"}
            </Button>
            <Button size="sm" disabled={!current} onClick={focus}>
              Focus
            </Button>
            <Button
              size="sm"
              disabled={!current}
              onClick={() => {
                if (selected && confirm("Delete this node and its descendants?")) {
                  setNodes((old) => deleteSubtree(old, selected));
                  select(null);
                }
              }}
            >
              Delete subtree
            </Button>
          </div>
          <div className="mt-2 flex flex-wrap gap-3">
            <div className="max-h-32 min-w-32 overflow-auto">
              {nodes.length ? tree(null) : "No scenarios yet"}
            </div>
            {current && (
              <div className="flex flex-wrap items-start gap-2">
                <input
                  aria-label="Node label"
                  className="rounded border bg-background p-1"
                  value={current.label}
                  onChange={(e) => update(current.id, { label: e.target.value })}
                />
                <input
                  aria-label="Node color"
                  type="color"
                  value={current.color}
                  onChange={(e) => update(current.id, { color: e.target.value })}
                />
                {(["start", "end", "low", "high"] as const).map((field) => (
                  <label key={field} className="flex flex-col gap-1">
                    {field === "start" || field === "end" ? `${field} (UTC seconds)` : field}
                    <input
                      key={`${current.id}:${field}:${current[field]}`}
                      type="number"
                      step="any"
                      className="w-32 rounded border bg-background p-1"
                      defaultValue={current[field]}
                      onBlur={(e) => {
                        const value = e.currentTarget.valueAsNumber;
                        const valid =
                          Number.isFinite(value) &&
                          (field === "start"
                            ? value < current.end
                            : field === "end"
                              ? value > current.start
                              : field === "low"
                                ? value < current.high
                                : value > current.low);
                        if (valid) {
                          update(current.id, { [field]: value });
                        } else {
                          e.currentTarget.value = String(current[field]);
                          setWarning("Invalid scenario bounds.");
                        }
                      }}
                    />
                  </label>
                ))}
              </div>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={!ready} onClick={exportTree}>
              Export tree
            </Button>
            <label>
              Import tree{" "}
              <input
                type="file"
                accept="application/json,.json"
                onChange={async (e) => {
                  const input = e.currentTarget,
                    file = input.files?.[0];
                  if (!file) return;
                  try {
                    const next = parseTree(await file.text());
                    if (nodes.length && !confirm("Replace existing scenario tree?")) return;
                    setNodes(next);
                    select(null);
                    setReady(true);
                    setWarning("");
                  } catch {
                    setWarning("Invalid scenario tree import.");
                  } finally {
                    input.value = "";
                  }
                }}
              />
            </label>
          </div>
          <details className="mt-2">
            <summary>Key-level settings</summary>
            <label className="mt-2 block">
              Lookback bars (0 = all loaded){" "}
              <input
                className="w-24 rounded border bg-background"
                type="number"
                min={0}
                step={1}
                value={lookbackInput}
                aria-invalid={!lookbackValid}
                onChange={(e) => {
                  const value = e.target.value;
                  setLookbackInput(value);
                  const count = Number(value);
                  if (/^\d+$/.test(value) && Number.isSafeInteger(count))
                    setConfig((old) => ({ ...old, lookback: count }));
                }}
              />
            </label>
            {!lookbackValid && (
              <p role="alert" className="text-destructive">
                Enter a non-negative whole number.
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              {(
                [
                  ["swing", "Swing window", 2, 40, 1],
                  ["bandwidth", "Half-width (pips)", 0.3, 4, 0.1],
                  ["weight", "Swing weight (%)", 0, 100, 5],
                  ["maxLevels", "Max levels", 1, 20, 1],
                  ["minVisits", "Min visits", 1, 20, 1],
                ] as const
              ).map(([k, label, min, max, step]) => (
                <label key={k}>
                  {label}{" "}
                  <input
                    className="w-16 rounded border bg-background"
                    type="number"
                    min={min}
                    max={max}
                    step={step}
                    value={config[k]}
                    onChange={(e) => {
                      const v = e.target.valueAsNumber;
                      if (Number.isFinite(v) && v >= min && v <= max)
                        setConfig((old) => ({ ...old, [k]: step === 1 ? Math.round(v) : v }));
                    }}
                  />
                </label>
              ))}
            </div>
          </details>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        <div
          ref={host}
          className="absolute inset-0"
          role="img"
          aria-label={timeframe + " scenario candle chart"}
        />
        <canvas
          ref={canvas}
          className="absolute left-0 top-0 z-10"
          style={{ pointerEvents: editing && visible ? "auto" : "none", touchAction: "none" }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={finish}
          onPointerCancel={cancelGesture}
          onLostPointerCapture={cancelGesture}
        />
        {!bars.length && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-muted-foreground">
            No candles available
          </div>
        )}
      </div>
    </>
  );
}
