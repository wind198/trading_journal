import type { Timeframe } from "@/lib/market-analysis/contracts";
import { projectionIntervalSec } from "../../trading-dashboard/_lib/chart/extend-candles-to-chart-eod";

/** Map UTC timestamps to fractional candle slots and back using the same projection. */
export function createScenarioTimeMapping(
  candles: readonly { time: number }[],
  timeframe: Timeframe,
) {
  if (!candles.length) return null;

  const last = candles.length - 1;
  const firstTime = candles[0].time;
  const lastTime = candles[last].time;
  const step = projectionIntervalSec(candles, timeframe === "M3" ? "3m" : "15m");

  return {
    logicalAtTime(time: number): number {
      if (time <= firstTime) return (time - firstTime) / step;
      if (time >= lastTime) return last + (time - lastTime) / step;

      let left = 0;
      let right = last;
      while (right - left > 1) {
        const mid = (left + right) >> 1;
        if (candles[mid].time <= time) left = mid;
        else right = mid;
      }
      const start = candles[left].time;
      return left + (time - start) / (candles[right].time - start);
    },

    timeAtLogical(logical: number): number {
      if (logical <= 0) return firstTime + logical * step;
      if (logical >= last) return lastTime + (logical - last) * step;

      const left = Math.floor(logical);
      const start = candles[left].time;
      return start + (logical - left) * (candles[left + 1].time - start);
    },
  };
}
