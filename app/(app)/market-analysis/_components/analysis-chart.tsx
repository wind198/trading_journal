"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  createChart,
  ColorType,
  type UTCTimestamp,
  type IChartApi,
  type ISeriesApi,
  type IPriceLine,
  type MouseEventParams,
} from "lightweight-charts";
import { TradeOptionOverlay, type OverlayCoordinates } from "./trade-option-overlay";
import type { PlottedSetup } from "@/lib/trade-evaluation/overlay-layout";
import type { WorkspaceAnalysis } from "@/lib/market-analysis/workspace";
import type { Timeframe } from "@/lib/market-analysis/contracts";

import type { TradeHypothesis, TradeLevel } from "@/lib/trade-evaluation/contracts";
import type { StrategyAssessment } from "@/lib/trade-evaluation/strategies";
import { visibleEntryMidpoint } from "@/lib/trade-evaluation/entry-selection";
import { normalizePrice } from "@/lib/trade-evaluation/hypothesis";

import {
  analyzeClusters,
  analyzeTrend,
  type AnalysisView,
  type PovConfig,
} from "@/lib/market-analysis/pov";
import { PovOverlay } from "./pov-overlay";
import { defaultChartLayout } from "../../trading-dashboard/_lib/chart/chart-default-layout";
export type { AnalysisView } from "@/lib/market-analysis/pov";
const priceFormat = { type: "price" as const, precision: 5, minMove: 0.00001 };

export function AnalysisChart({
  data,
  timeframe,
  view,
  hypothesis,
  armedLevel,
  onPick,
  assessment,
  showReferences,
  draftPrice,
  registerMidpoint,
  historyPicking = false,
  onHistoryPick,
  config,
  setups,
  onReview,
  resetLayoutEpoch = 0,
}: {
  data: WorkspaceAnalysis;
  timeframe: Timeframe;
  view: AnalysisView;
  hypothesis: TradeHypothesis;
  armedLevel: TradeLevel | null;
  assessment?: StrategyAssessment;
  showReferences: boolean;
  draftPrice?: number;
  config: PovConfig;
  resetLayoutEpoch?: number;
  setups?: readonly PlottedSetup[];
  onReview?: (id: string) => void;
  historyPicking?: boolean;
  onHistoryPick?: (closeTime: string) => void;
  registerMidpoint: (timeframe: Timeframe, reader: (() => number | null) | null) => void;
  onPick: (level: TradeLevel, price: number, timeframe: Timeframe) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const appliedResetEpoch = useRef(0);
  const pendingLayout = useRef(true);
  const povRef = useRef<PovOverlay | null>(null);
  const bars = data.snapshot.bars[timeframe];
  const clusters = useMemo(() => analyzeClusters(bars, config.cluster), [bars, config.cluster]);
  const trend = useMemo(() => analyzeTrend(bars, config.trend), [bars, config.trend]);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const resetViewport = useCallback(() => {
    const chart = chartRef.current,
      candle = candleRef.current,
      node = host.current;
    if (!chart || !candle || !node || !node.clientWidth || !node.clientHeight || !bars.length)
      return false;
    const layout = defaultChartLayout(bars.length);
    candle.priceScale().applyOptions({ autoScale: true, scaleMargins: layout.scaleMargins });
    chart.timeScale().setVisibleLogicalRange(layout.logicalRange);
    pendingLayout.current = false;
    return true;
  }, [bars.length]);
  const lines = useRef<IPriceLine[]>([]);
  const coordinateReader = useRef<(() => OverlayCoordinates | null) | null>(null);
  const coordinates = useCallback(() => coordinateReader.current?.() ?? null, []);
  const geometryRef = useRef<readonly PlottedSetup[]>(setups ?? []);
  useEffect(() => {
    geometryRef.current = setups ?? [];
  }, [setups]);
  const [handleY, setHandleY] = useState<number | null>(null);
  const draftRef = useRef(draftPrice);
  const drag = useRef<{ id: number; offset: number } | null>(null);
  const paneHeight = useRef(0);
  useEffect(() => {
    draftRef.current = draftPrice;
    if (draftPrice === undefined) drag.current = null;
  }, [draftPrice]);
  const interaction = useRef({ armedLevel, onPick, historyPicking, onHistoryPick });
  useEffect(() => {
    interaction.current = { armedLevel, onPick, historyPicking, onHistoryPick };
  }, [armedLevel, onPick, historyPicking, onHistoryPick]);
  useEffect(() => {
    const node = host.current;
    const bars = data.snapshot.bars[timeframe];
    if (!node || !bars.length) return;
    const css = getComputedStyle(node);
    const color = (name: string) => css.getPropertyValue(name).trim();
    const chart = createChart(node, {
      width: node.clientWidth,
      height: node.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: color("--card") },
        textColor: color("--foreground"),
      },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      timeScale: { timeVisible: true, secondsVisible: false },
    });
    chartRef.current = chart;
    pendingLayout.current = true;
    const times = bars.map((b) => (Date.parse(b.closeTime) / 1000) as UTCTimestamp);
    const candle = chart.addSeries(CandlestickSeries, {
      upColor: color("--success"),
      downColor: color("--destructive"),
      borderVisible: false,
      wickUpColor: color("--success"),
      wickDownColor: color("--destructive"),
      priceFormat,
    });
    candleRef.current = candle;
    coordinateReader.current = () => ({
      width: chart.timeScale().width(),
      height: chart.panes()[0]?.getHeight() ?? 0,
      priceToY: (p) => candle.priceToCoordinate(p),
    });
    candle.applyOptions({
      autoscaleInfoProvider: (original) => {
        const info = original();
        if (!info?.priceRange || !geometryRef.current.length) return info;
        const prices = geometryRef.current.flatMap((s) => [
          s.option.stopLossPrice,
          s.option.takeProfitPrice,
        ]);
        return {
          ...info,
          priceRange: {
            minValue: Math.min(info.priceRange.minValue, ...prices),
            maxValue: Math.max(info.priceRange.maxValue, ...prices),
          },
        };
      },
    });
    const click = (event: MouseEventParams) => {
      const active = interaction.current;
      if (active.historyPicking) {
        if (timeframe === "M15" && event.paneIndex === 0 && typeof event.time === "number") {
          const bar = bars.find((b) => Date.parse(b.closeTime) / 1000 === event.time);
          if (bar) active.onHistoryPick?.(bar.closeTime);
        }
        return;
      }
      if (!active.armedLevel || !event.point || event.paneIndex !== 0 || event.time === undefined)
        return;
      const raw = candle.coordinateToPrice(event.point.y);
      if (raw === null) return;
      const price = normalizePrice(raw, data.snapshot.pointSize);
      if (price !== null) active.onPick(active.armedLevel, price, timeframe);
    };
    chart.subscribeClick(click);
    candle.setData(
      bars.map((b, i) => ({
        time: times[i],
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      })),
    );
    const pov = new PovOverlay();
    povRef.current = pov;
    candle.attachPrimitive(pov);
    resetViewport();
    registerMidpoint(timeframe, () =>
      visibleEntryMidpoint(
        bars,
        chart.timeScale().getVisibleLogicalRange(),
        data.snapshot.pointSize,
      ),
    );
    // Price-scale coordinates can change during pan, zoom, resize or autoscale.
    // Track only while a draft exists; React ignores unchanged coordinates.
    let frame = 0;
    const syncHandle = () => {
      const price = draftRef.current;
      paneHeight.current = chart.panes()[0]?.getHeight() ?? 0;
      const y = price === undefined ? null : candle.priceToCoordinate(price);
      setHandleY(y !== null && y >= 0 && y <= paneHeight.current ? y : null);
      frame = requestAnimationFrame(syncHandle);
    };
    frame = requestAnimationFrame(syncHandle);
    const observer = new ResizeObserver(() => {
      if (!node.clientWidth || !node.clientHeight) return;
      chart.resize(node.clientWidth, node.clientHeight);
      if (pendingLayout.current) resetViewport();
    });
    observer.observe(node);
    return () => {
      cancelAnimationFrame(frame);
      registerMidpoint(timeframe, null);
      drag.current = null;
      observer.disconnect();
      chart.unsubscribeClick(click);
      coordinateReader.current = null;
      candleRef.current = null;
      lines.current = [];
      povRef.current = null;
      chartRef.current = null;
      chart.remove();
    };
  }, [data, timeframe, registerMidpoint, resetViewport]);
  useEffect(() => {
    if (resetLayoutEpoch <= appliedResetEpoch.current) return;
    appliedResetEpoch.current = resetLayoutEpoch;
    pendingLayout.current = true;
    resetViewport();
  }, [resetLayoutEpoch, resetViewport]);
  useEffect(() => {
    povRef.current?.setData(bars, clusters, trend, config.trend.opacity);
  }, [data, timeframe, bars, clusters, trend, config.trend.opacity]);
  useEffect(() => {
    povRef.current?.setVisible(view);
  }, [data, timeframe, view]);
  useEffect(() => {
    const candle = candleRef.current;
    const node = host.current;
    if (!candle || !node) return;
    for (const line of lines.current) candle.removePriceLine(line);
    lines.current = [];
    const css = getComputedStyle(node);
    const levels = [
      [
        draftPrice ?? hypothesis.entryPrice,
        draftPrice === undefined ? "Entry" : "Draft entry",
        "--primary",
      ],
      [draftPrice === undefined ? hypothesis.stopLossPrice : null, "SL", "--destructive"],
      [draftPrice === undefined ? hypothesis.takeProfitPrice : null, "TP", "--success"],
    ] as const;
    for (const [price, title, token] of levels) {
      if (price === null) continue;
      lines.current.push(
        candle.createPriceLine({
          price,
          title,
          color: css.getPropertyValue(token).trim(),
          lineWidth: 2,
          axisLabelVisible: true,
          lineVisible: true,
        }),
      );
    }
    if (showReferences && assessment) {
      const seen = new Set(
        levels.filter(([price]) => price !== null).map(([price]) => price!.toFixed(5)),
      );
      const addReference = (price: number, title: string) => {
        const key = price.toFixed(5);
        if (seen.has(key)) return;
        seen.add(key);
        lines.current.push(
          candle.createPriceLine({
            price,
            title,
            color: css.getPropertyValue("--muted-foreground").trim(),
            lineWidth: 1,
            axisLabelVisible: true,
            lineVisible: true,
          }),
        );
      };
      for (const r of assessment.references)
        addReference(r.price, (r.kind === "stop" ? "SL ref" : "TP ref") + " · " + r.source);
      for (const z of (assessment.structure?.obstacles ?? []).slice(0, 3)) {
        addReference(z.lower, "Obstacle lower");
        addReference(z.upper, "Obstacle upper");
      }
    }
  }, [
    hypothesis.entryPrice,
    hypothesis.stopLossPrice,
    hypothesis.takeProfitPrice,
    data,
    timeframe,
    assessment,
    showReferences,
    draftPrice,
  ]);
  useEffect(() => {
    const candle = candleRef.current;
    if (candle) candle.priceScale().applyOptions({ autoScale: true });
  }, [setups, data, timeframe]);
  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={host}
        className={
          armedLevel || historyPicking ? "absolute inset-0 cursor-crosshair" : "absolute inset-0"
        }
        role="img"
        aria-label={
          timeframe + " completed candle chart, " + view + " indicators, UTC close timestamps"
        }
      />
      {!armedLevel &&
      !historyPicking &&
      setups?.length &&
      hypothesis.entryPrice !== null &&
      onReview ? (
        <TradeOptionOverlay
          setups={setups}
          entry={hypothesis.entryPrice}
          coordinates={coordinates}
          onReview={onReview}
        />
      ) : null}
      {armedLevel === "entryPrice" && draftPrice !== undefined && handleY !== null && (
        <button
          type="button"
          aria-label={timeframe + " drag entry price"}
          title="Drag entry price"
          className="absolute left-1 right-16 z-10 h-8 -translate-y-1/2 touch-none cursor-ns-resize bg-transparent focus-visible:outline-2 focus-visible:outline-ring"
          style={{ top: handleY }}
          onPointerDown={(e) => {
            if (drag.current || e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            const node = host.current;
            if (!node) return;
            drag.current = {
              id: e.pointerId,
              offset: e.clientY - node.getBoundingClientRect().top - handleY,
            };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const d = drag.current,
              node = host.current,
              candle = candleRef.current;
            if (!d || d.id !== e.pointerId || !node || !candle) return;
            e.preventDefault();
            e.stopPropagation();
            const y = Math.max(
              0,
              Math.min(
                paneHeight.current - 1,
                e.clientY - node.getBoundingClientRect().top - d.offset,
              ),
            );
            const raw = candle.coordinateToPrice(y);
            const price = raw === null ? null : normalizePrice(raw, data.snapshot.pointSize);
            if (price !== null) onPick("entryPrice", price, timeframe);
          }}
          onPointerUp={(e) => {
            if (drag.current?.id === e.pointerId) {
              drag.current = null;
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              onPick(
                "entryPrice",
                draftPrice + (e.key === "ArrowUp" ? 1 : -1) * data.snapshot.pointSize,
                timeframe,
              );
            }
          }}
        >
          <span className="absolute left-2 top-1/2 -translate-y-1/2 rounded border border-primary bg-card px-2 py-1 text-xs font-medium text-primary">
            ↕ Entry
          </span>
        </button>
      )}
      {!data.snapshot.bars[timeframe].length && (
        <div className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
          No completed bars
        </div>
      )}
    </div>
  );
}
