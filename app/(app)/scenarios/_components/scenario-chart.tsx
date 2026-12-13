"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
import {
  Crosshair,
  GitBranchPlus,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import {
  keyLevels,
  levelDefaults,
  parseTree,
  deleteSubtree,
  type ScenarioNode,
} from "@/lib/market-analysis/scenarios";
import type { Bar } from "@/lib/market-analysis/pov";
import type { Timeframe } from "@/lib/market-analysis/contracts";
import { defaultChartLayout } from "../../trading-dashboard/_lib/chart/chart-default-layout";

import { corners, type Point, type Rect } from "./scenario-rectangle-geometry";
import { bindScenarioRectangleInteraction } from "./scenario-rectangle-interaction";
import { scenarioDescriptionLines } from "./scenario-description";
import { useScenarioTree } from "./use-scenario-tree";

const stamp = (b: Bar) => Date.parse(b.closeTime) / 1000;
export function ScenarioChart({
  bars,
  timeframe,
  resetLayoutEpoch,
  onLoadOlder,
  navigation,
  status,
  statusError,
  onResetLayout,
}: {
  bars: readonly Bar[];
  timeframe: Timeframe;
  resetLayoutEpoch: number;
  onLoadOlder: () => void;
  navigation: ReactNode;
  status: string;
  statusError: boolean;
  onResetLayout: () => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const api = useRef<{ chart: IChartApi; series: ISeriesApi<"Candlestick"> } | null>(null);
  const applied = useRef<readonly Bar[]>([]),
    appliedTf = useRef<Timeframe>(timeframe);
  const older = useRef(onLoadOlder),
    interaction = useRef<ReturnType<typeof bindScenarioRectangleInteraction> | null>(null);
  const { nodes, setNodes, ready, issue, retry, hasBrowserTree, importBrowserTree } =
    useScenarioTree();
  const [selected, select] = useState<string | null>(null);
  const [warning, setWarning] = useState("");
  const [visible, setVisible] = useState(true);
  const [config, setConfig] = useState(levelDefaults);
  const [lookbackInput, setLookbackInput] = useState(String(levelDefaults.lookback));
  const lookbackValue = Number(lookbackInput);
  const lookbackValid = /^\d+$/.test(lookbackInput) && Number.isSafeInteger(lookbackValue);
  const levels = useMemo(() => keyLevels(bars, config), [bars, config]);
  const state = useRef({ nodes, selected, visible, levels });
  useLayoutEffect(() => {
    state.current = { nodes, selected, visible, levels };
  }, [nodes, selected, visible, levels]);
  useEffect(() => {
    older.current = onLoadOlder;
  }, [onLoadOlder]);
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
  // The chart API rounds x-to-logical and only projects integer logical indexes.
  // Interpolate between adjacent slots so rectangles can move by individual pixels.
  const timeProjection = () => {
    const scale = api.current?.chart.timeScale();
    const zero = scale?.logicalToCoordinate(0 as Logical);
    const one = scale?.logicalToCoordinate(1 as Logical);
    if (zero == null || one == null || zero === one) return null;
    return { zero, spacing: one - zero };
  };
  const geometry = (n: ScenarioNode): Rect | null => {
    const h = api.current,
      l = logical(n.start),
      r = logical(n.end),
      projection = timeProjection();
    if (!h || l === null || r === null || !projection) return null;
    const x = projection.zero + l * projection.spacing,
      right = projection.zero + r * projection.spacing,
      y = h.series.priceToCoordinate(n.high),
      b = h.series.priceToCoordinate(n.low);
    return y === null || b === null ? null : { x, y, r: right, b };
  };
  const selectNode = (id: string | null) => {
    state.current.selected = id;
    select(id);
  };
  const world = (p: Point) => {
    const h = api.current;
    if (!h) return null;
    const projection = timeProjection();
    if (!projection) return null;
    const time = timeAt((p.x - projection.zero) / projection.spacing),
      price = h.series.coordinateToPrice(p.y);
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
    const rectangles = bindScenarioRectangleInteraction({
      host: el,
      chart,
      geometry,
      world,
      snapshot: () => state.current,
      select: selectNode,
      commit: (original, bounds) =>
        setNodes((old) =>
          old.includes(original) ? old.map((n) => (n === original ? { ...n, ...bounds } : n)) : old,
        ),
    });
    interaction.current = rectangles;
    const rangeChanged = (r: LogicalRange | null) => {
      if (r && r.from < 20 && applied.current.length) older.current();
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(rangeChanged);
    let width = el.clientWidth;
    let height = el.clientHeight;
    const observer = new ResizeObserver(() => {
      const nextWidth = el.clientWidth;
      const nextHeight = el.clientHeight;
      if (!nextWidth || !nextHeight || (width === nextWidth && height === nextHeight)) return;
      rectangles.cancel();
      width = nextWidth;
      height = nextHeight;
      chart.resize(width, height);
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
      const preview = rectangles.preview();
      const rects = new Map(
        s.nodes.map((n) => [
          n.id,
          geometry(preview?.id === n.id ? { ...n, ...preview.bounds } : n),
        ]),
      );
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
        if (!g || g.r < 0 || g.b < 0 || g.x > w || g.y > h) continue;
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
        if (n.description) {
          const firstBaseline = 29;
          const lineHeight = 14;
          const lastBaseline = Math.min(g.b - 5, h) - g.y;
          const maxLines = 1 + Math.floor((lastBaseline - firstBaseline) / lineHeight);
          ctx.font = "12px system-ui";
          ctx.fillStyle = color("--foreground");
          const lines = scenarioDescriptionLines(
            n.description,
            g.r - g.x - 10,
            maxLines,
            (text) => ctx.measureText(text).width,
          );
          lines.forEach((line, index) => {
            ctx.fillText(line, g.x + 5, g.y + firstBaseline + index * lineHeight);
          });
        }
        ctx.restore();
        if (n.id === s.selected) {
          ctx.fillStyle = "#e5e7eb";
          for (const [x, y] of corners(g)) ctx.fillRect(x - 4, y - 4, 8, 8);
        }
      }
    };
    draw();
    return () => {
      rectangles.dispose();
      interaction.current = null;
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
    if (changed || !bars.length || (shift !== 0 && previous.length)) interaction.current?.cancel();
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
    interaction.current?.cancel();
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
      rh = Math.min(85, height * 0.22);
    const parent = nodes.find((node) => node.id === parentId);
    const bounds = parent && geometry(parent);
    // Start a child beside its parent when there is room for the connector.
    const left = bounds
      ? [bounds.r + 24, bounds.x - rw - 24].find((x) => x >= 8 && x + rw <= w - 8)
      : undefined;
    const x = left ?? (w - rw) / 2;
    const y = (height - rh) / 2;
    const a = world({ x, y });
    const b = world({ x: x + rw, y: y + rh });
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
    interaction.current?.cancel();
    selectNode(id);
    setVisible(true);
  };
  const focus = () => {
    interaction.current?.cancel();
    if (!current || !api.current) return;
    const a = logical(current.start),
      b = logical(current.end);
    if (a === null || b === null) return;
    const pad = Math.max(15, b - a);
    api.current.chart.timeScale().setVisibleLogicalRange({ from: a - pad, to: b + pad });
  };
  const canAdd = ready && bars.length > 0 && nodes.length < 500;
  const clearSelection = () => {
    interaction.current?.cancel();
    selectNode(null);
  };

  return (
    <>
      <header className="analysis-toolbar flex min-w-0 shrink-0 items-center gap-1 border-b bg-card px-2 py-1">
        {navigation}
        <div className="flex-1" />
        <Button size="lg" disabled={!canAdd} onClick={() => add(null)}>
          <Plus />
          Add root
        </Button>
        <Button
          size="icon-lg"
          variant="ghost"
          aria-label="Reset chart layout"
          title="Reset chart layout"
          onClick={onResetLayout}
        >
          <RotateCcw />
        </Button>
        <Popover>
          <PopoverTrigger asChild>
            <Button
              size="icon-lg"
              variant="ghost"
              aria-label="Scenario settings"
              title="Scenario settings"
            >
              <Settings2 />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="max-h-[var(--radix-popover-content-available-height)] overflow-y-auto"
          >
            <PopoverTitle>Scenario settings</PopoverTitle>
            <p className="text-xs text-muted-foreground">{status}</p>
            <label className="flex min-h-8 items-center gap-2">
              <input
                type="checkbox"
                checked={visible}
                onChange={(event) => {
                  const show = event.target.checked;
                  state.current.visible = show;
                  setVisible(show);
                  if (!show) clearSelection();
                }}
              />
              Show scenarios
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" disabled={!ready} onClick={exportTree}>
                Export tree
              </Button>
              <label className="grid w-full gap-1">
                Import tree{" "}
                <input
                  type="file"
                  disabled={!ready}
                  className="w-full text-xs"
                  accept="application/json,.json"
                  onChange={async (e) => {
                    const input = e.currentTarget,
                      file = input.files?.[0];
                    if (!file) return;
                    try {
                      const next = parseTree(await file.text());
                      if (nodes.length && !confirm("Replace existing scenario tree?")) return;
                      interaction.current?.cancel();
                      setNodes(next);
                      selectNode(null);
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
            {ready && hasBrowserTree && nodes.length === 0 && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  try {
                    importBrowserTree();
                    setWarning("");
                  } catch {
                    setWarning("Unable to import scenarios from this browser.");
                  }
                }}
              >
                Import scenarios from this browser
              </Button>
            )}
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
              <div className="grid grid-cols-2 gap-2">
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
          </PopoverContent>
        </Popover>
      </header>
      {statusError && (
        <div role="alert" className="shrink-0 px-2 py-1 text-xs text-destructive">
          {status}
        </div>
      )}
      {issue && (
        <div className="flex shrink-0 items-center gap-2 px-2 py-1 text-xs text-destructive">
          <span role="alert">
            {issue === "load"
              ? "Unable to load scenarios."
              : issue === "conflict"
                ? "Scenarios changed in another session. Export your edits before reloading."
                : "Unable to save scenario edits."}
          </span>
          {issue === "conflict" ? (
            <Button size="xs" variant="outline" onClick={exportTree}>
              Export tree
            </Button>
          ) : (
            <Button size="xs" variant="outline" onClick={retry}>
              Retry
            </Button>
          )}
        </div>
      )}
      {warning && (
        <div role="alert" className="shrink-0 px-2 py-1 text-xs text-destructive">
          {warning}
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
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0 z-10"
        />
        {visible && current && (
          <div className="pointer-events-none absolute inset-x-2 bottom-10 z-20 flex justify-center">
            <div
              role="group"
              aria-label="Selected scenario actions"
              className="pointer-events-auto flex max-w-full items-center gap-0.5 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
            >
              <span
                title={current.label}
                className="flex min-w-0 items-center gap-1.5 px-1.5 text-xs sm:px-2"
              >
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: current.color }}
                />
                <span className="max-w-36 truncate">{current.label || "Untitled"}</span>
              </span>
              <Button
                size="icon-lg"
                variant="ghost"
                aria-label="Add child branch"
                title="Add child branch"
                disabled={!canAdd}
                onClick={() => add(current.id)}
              >
                <GitBranchPlus />
              </Button>
              <Popover key={current.id}>
                <PopoverTrigger asChild>
                  <Button
                    size="icon-lg"
                    variant="ghost"
                    aria-label="Edit scenario details"
                    title="Edit scenario details"
                  >
                    <Pencil />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  side="top"
                  sideOffset={10}
                  className="max-h-[var(--radix-popover-content-available-height)] max-w-[calc(100vw-1rem)] overflow-y-auto"
                >
                  <PopoverTitle>Scenario details</PopoverTitle>
                  <label className="grid gap-1 text-xs">
                    Label
                    <input
                      className="h-9 min-w-0 rounded border bg-background px-2 text-base"
                      value={current.label}
                      onChange={(event) => update(current.id, { label: event.target.value })}
                    />
                  </label>
                  <label className="grid gap-1 text-xs">
                    Description (optional)
                    <textarea
                      className="min-h-20 min-w-0 resize-y rounded border bg-background px-2 py-1.5 text-base"
                      rows={3}
                      value={current.description ?? ""}
                      onChange={(event) =>
                        update(current.id, { description: event.target.value || undefined })
                      }
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 text-xs">
                    Color
                    <input
                      className="h-9 w-12 cursor-pointer rounded border bg-background p-1"
                      type="color"
                      value={current.color}
                      onChange={(event) => update(current.id, { color: event.target.value })}
                    />
                  </label>
                </PopoverContent>
              </Popover>
              <Button
                size="icon-lg"
                variant="ghost"
                aria-label="Focus scenario"
                title="Focus scenario"
                onClick={focus}
              >
                <Crosshair />
              </Button>
              <Button
                size="icon-lg"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                aria-label="Delete subtree"
                title="Delete subtree"
                onClick={() => {
                  if (!confirm("Delete this node and its descendants?")) return;
                  setNodes((old) => deleteSubtree(old, current.id));
                  clearSelection();
                }}
              >
                <Trash2 />
              </Button>
              <Button
                size="icon-lg"
                variant="ghost"
                aria-label="Clear scenario selection"
                title="Clear scenario selection"
                onClick={clearSelection}
              >
                <X />
              </Button>
            </div>
          </div>
        )}
        {!bars.length && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-muted-foreground">
            {statusError ? "No candles available" : status}
          </div>
        )}
      </div>
    </>
  );
}
