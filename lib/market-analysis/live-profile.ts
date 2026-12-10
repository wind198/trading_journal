import { CANDLE_TIMEFRAMES, type CandleTimeframe, type LightweightCandle } from "../ticks/candles";
import { mergeCandles } from "../ticks/merge";
import type { Bar } from "./pov";
import { calculateForceScores, type ForceScorePoint } from "../market-indicators/force-candles";

/** Same history/recent merge as Workspace; recent data wins, including the active bar.
 * PoV uses bucket-close timestamps for both candles and overlay coordinates. */
export function liveProfileBars(
  pages: readonly (readonly LightweightCandle[])[],
  recent: readonly LightweightCandle[],
  timeframe: CandleTimeframe,
): Bar[] {
  const history = pages.reduce<LightweightCandle[]>((all, page) => mergeCandles(all, page), []);
  return mergeCandles(history, recent).map((bar) => ({
    open: bar.open, high: bar.high, low: bar.low, close: bar.close,
    closeTime: new Date((bar.time + CANDLE_TIMEFRAMES[timeframe]) * 1000).toISOString(),
  }));
}

/** Match Workspace: exclude the newest candle, and use Analysis close-time coordinates. */
export function liveProfileForceScores(bars: readonly Bar[]): ForceScorePoint[] {
  return calculateForceScores(bars.slice(0, -1).map(({ closeTime, ...ohlc }) => ({
    ...ohlc, time: Date.parse(closeTime) / 1000,
  })));
}
