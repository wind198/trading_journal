"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { CandlestickSeries, createChart, ColorType, type UTCTimestamp, type IChartApi, type ISeriesApi, type LogicalRange } from "lightweight-charts";
import type { Timeframe } from "@/lib/market-analysis/contracts";
import { analyzeClusters, analyzeTrend, type Bar, type AnalysisView, type PovConfig } from "@/lib/market-analysis/pov";
import { PovOverlay } from "./pov-overlay";
import { liveProfileForceScores } from "@/lib/market-analysis/live-profile";
import { ForceScorePrimitive } from "../../trading-dashboard/_components/chart/_components/indicators/force-score/force-score-primitive";
import { defaultChartLayout } from "../../trading-dashboard/_lib/chart/chart-default-layout";
export type { AnalysisView } from "@/lib/market-analysis/pov";

export function AnalysisChart({ bars, timeframe, view, config, resetLayoutEpoch, onLoadOlder }: {
  bars: readonly Bar[];
  timeframe: Timeframe;
  view: AnalysisView;
  config: PovConfig;
  resetLayoutEpoch: number;
  onLoadOlder: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const povRef = useRef<PovOverlay | null>(null);
  const forceRef = useRef<ForceScorePrimitive | null>(null);
  const appliedBars = useRef<readonly Bar[]>([]);
  const appliedResetEpoch = useRef(0);
  const pendingLayout = useRef(true);
  const older = useRef(onLoadOlder);
  useEffect(() => { older.current = onLoadOlder; }, [onLoadOlder]);
  const clusters = useMemo(() => analyzeClusters(bars, config.cluster), [bars, config.cluster]);
  const trend = useMemo(() => analyzeTrend(bars, config.trend), [bars, config.trend]);
  const forceScores = useMemo(() => view === "trend" ? liveProfileForceScores(bars) : [], [bars, view]);
  const resetViewport = useCallback(() => {
    const chart = chartRef.current, candle = candleRef.current, node = host.current;
    if (!chart || !candle || !node?.clientWidth || !node.clientHeight || !appliedBars.current.length) return;
    const layout = defaultChartLayout(appliedBars.current.length);
    candle.priceScale().applyOptions({ autoScale: true, scaleMargins: layout.scaleMargins });
    chart.timeScale().setVisibleLogicalRange(layout.logicalRange);
    pendingLayout.current = false;
  }, []);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const css = getComputedStyle(node);
    const color = (name: string) => css.getPropertyValue(name).trim();
    const chart = createChart(node, {
      width: node.clientWidth, height: node.clientHeight,
      layout: { background: { type: ColorType.Solid, color: color("--card") }, textColor: color("--foreground") },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      timeScale: { timeVisible: true, secondsVisible: false },
    });
    chartRef.current = chart;
    pendingLayout.current = true;
    appliedBars.current = [];
    const candle = chart.addSeries(CandlestickSeries, {
      upColor: color("--success"), downColor: color("--destructive"), borderVisible: false,
      wickUpColor: color("--success"), wickDownColor: color("--destructive"),
      priceFormat: { type: "price", precision: 5, minMove: 0.00001 },
    });
    candleRef.current = candle;
    const pov = new PovOverlay();
    povRef.current = pov;
    candle.attachPrimitive(pov);
    const force = new ForceScorePrimitive();
    forceRef.current = force;
    candle.attachPrimitive(force);
    const visibleRangeChanged = (range: LogicalRange | null) => {
      if (!pendingLayout.current && range && range.from < 20 && appliedBars.current.length) older.current();
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(visibleRangeChanged);
    const observer = new ResizeObserver(() => {
      if (!node.clientWidth || !node.clientHeight) return;
      chart.resize(node.clientWidth, node.clientHeight);
      if (pendingLayout.current) resetViewport();
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(visibleRangeChanged);
      chartRef.current = null;
      candleRef.current = null;
      povRef.current = null;
      forceRef.current = null;
      chart.remove();
    };
  }, [resetViewport]);

  useEffect(() => {
    const candle = candleRef.current, chart = chartRef.current;
    if (!candle || !chart) return;
    const previous = appliedBars.current;
    const range = chart.timeScale().getVisibleLogicalRange();
    const anchor = previous[0]?.closeTime;
    const shift = anchor ? bars.findIndex((bar) => bar.closeTime === anchor) : -1;
    appliedBars.current = bars;
    candle.setData(bars.map((bar) => ({ ...bar, time: (Date.parse(bar.closeTime) / 1000) as UTCTimestamp })));
    if (pendingLayout.current) resetViewport();
    else if (range && shift > 0) chart.timeScale().setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift });
  }, [bars, resetViewport]);
  useEffect(() => {
    if (resetLayoutEpoch === appliedResetEpoch.current) return;
    appliedResetEpoch.current = resetLayoutEpoch;
    pendingLayout.current = true;
    resetViewport();
  }, [resetLayoutEpoch, resetViewport]);
  useEffect(() => { povRef.current?.setData(bars, clusters, trend, config.trend.opacity); }, [bars, clusters, trend, config.trend.opacity]);
  useEffect(() => { povRef.current?.setVisible(view); }, [view]);
  useEffect(() => { forceRef.current?.setScores(forceScores); }, [forceScores]);
  return (
    <div className="relative min-h-0 flex-1">
      <div ref={host} className="absolute inset-0" role="img" aria-label={timeframe + " candle chart, " + view + " profile, UTC bucket-close timestamps"} />
      {!bars.length && <div className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-muted-foreground">No candles available</div>}
    </div>
  );
}
