import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { CANDLE_TIMEFRAMES, type CandleTimeframe, type LightweightCandle } from "../ticks/candles";
import { mergeCandles } from "../ticks/merge";
import { coveredCandles } from "./candle-coverage";
import { MARKET_SYMBOL, marketHistoryInfiniteOptions, marketRecentQueryOptions } from "./query-options";

const LIMIT = 800;

function rangeOptions(timeframe: CandleTimeframe, before: number, limit: number) {
  return queryOptions({
    queryKey: ["market", "candles", "range", MARKET_SYMBOL, timeframe, before, limit] as const,
    queryFn: async ({ signal }): Promise<LightweightCandle[]> => {
      const response = await fetch(`/api/bars/history?timeframe=${timeframe}&before=${before}&limit=${limit}`, { signal });
      if (!response.ok) throw new Error(response.status === 401 ? "Session expired. Sign in again." : "Market scan failed. Retry.");
      const body = (await response.json()) as { data: LightweightCandle[] };
      return body.data;
    },
    staleTime: 25_000,
  });
}

/** A scan uses the same live queries as ChartPane, with an exclusive closed-bar cutoff. */
export async function acquireCandles(client: QueryClient, timeframe: CandleTimeframe, asOf: number, historical: boolean): Promise<LightweightCandle[]> {
  const step = CANDLE_TIMEFRAMES[timeframe];
  const before = Math.floor(asOf / 1000 / step) * step;
  const history = marketHistoryInfiniteOptions(timeframe);
  const recent = marketRecentQueryOptions(timeframe);
  let pages = client.getQueryData(history.queryKey)?.pages ?? [];
  let latest = client.getQueryData(recent.queryKey) ?? [];
  let updated = client.getQueryState(recent.queryKey)?.dataUpdatedAt ?? 0;
  if (!historical) {
    const [data, bars] = await Promise.all([
      client.fetchInfiniteQuery(history),
      client.fetchQuery({ ...recent, staleTime: updated < before * 1000 ? 0 : recent.staleTime }),
    ]);
    pages = data.pages;
    latest = bars;
    updated = client.getQueryState(recent.queryKey)?.dataUpdatedAt ?? 0;
  }
  let covered = coveredCandles(pages, latest, before, updated);
  if (!historical && !covered?.length && pages.length) {
    // Refresh the shared head rather than leave Workspace with a disconnected window.
    const refreshed = await client.fetchInfiniteQuery({ ...history, staleTime: 0, pages: 1 });
    covered = coveredCandles(refreshed.pages, latest, before, updated);
  }
  if (!covered?.length) return client.fetchQuery(rangeOptions(timeframe, before, LIMIT));
  if (covered.length >= LIMIT) return covered.slice(-LIMIT);
  const older = await client.fetchQuery(rangeOptions(timeframe, covered[0].time, LIMIT - covered.length));
  return mergeCandles(older, covered).slice(-LIMIT);
}
