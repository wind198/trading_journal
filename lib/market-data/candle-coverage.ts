import type { LightweightCandle } from "../ticks/candles";
import { mergeCandles } from "../ticks/merge";

/** A page chain covers its internal gaps (including weekends). Never infer coverage
 * across a disconnected recent window or from an unfinalized history head. */
export function coveredCandles(
  pages: readonly (readonly LightweightCandle[])[],
  recent: readonly LightweightCandle[],
  before: number,
  recentUpdatedAt: number,
): LightweightCandle[] | null {
  const history = pages.reduce<LightweightCandle[]>((all, page) => mergeCandles(all, page), []);
  const head = history.at(-1)?.time;
  if (head === undefined) return null;
  // The history head may have been active when fetched; earlier bars were closed.
  if (recentUpdatedAt >= before * 1000 && recent.some((bar) => bar.time === head)) {
    return mergeCandles(history, recent).filter((bar) => bar.time < before);
  }
  return before <= head ? history.filter((bar) => bar.time < before) : null;
}
