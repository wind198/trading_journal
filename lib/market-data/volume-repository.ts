import { queryOptions, type QueryClient } from "@tanstack/react-query";
import type { VolumeProfilePayload, VolumeProfileTimeBin } from "../ticks/volume-profile";
import { planTickCoverage, type TickRange, type TickWindow } from "./volume-coverage";

import { requireTickResponse, retryTickQuery } from "./tick-retention";

const STALE_MS = 25_000;
const prefix = (symbol: string, intervalSec: number) =>
  ["market", "tick-counts", symbol, intervalSec] as const;

function tickOptions(symbol: string, timeframe: string, intervalSec: number, range: TickRange) {
  return queryOptions({
    queryKey: [...prefix(symbol, intervalSec), range.from, range.to] as const,
    queryFn: async ({ signal }): Promise<TickWindow> => {
      const startedAt = Date.now();
      const params = new URLSearchParams({
        symbol, timeframe, interval_sec: String(intervalSec), time_only: "1",
        from_msc: String(range.from), to_msc: String(range.to),
      });
      const response = await fetch(`/api/volume-profile?${params}`, { signal, cache: "no-store" });
      await requireTickResponse(response);
      const { data } = (await response.json()) as { data: VolumeProfilePayload };
      return { ...range, startedAt, bins: data.time };
    },
    staleTime: STALE_MS,
    retry: retryTickQuery,
  });
}

export async function acquireTickCounts(
  client: QueryClient, symbol: string, timeframe: string, intervalSec: number, range: TickRange,
): Promise<VolumeProfileTimeBin[]> {
  const exact = tickOptions(symbol, timeframe, intervalSec, range);
  const now = Date.now();
  // An exact live window may be reused briefly, but never across a bucket close.
  const step = intervalSec * 1000;
  const isFresh = (window: TickWindow) =>
    now >= window.startedAt && now - window.startedAt < STALE_MS;
  const cached = client.getQueryData(exact.queryKey);
  const exactState = client.getQueryState(exact.queryKey);
  if (cached && !exactState?.isInvalidated && isFresh(cached) &&
      Math.min(range.to, Math.floor(now / step) * step) <= cached.startedAt) {
    return cached.bins;
  }
  const windows = client.getQueriesData<TickWindow>({ queryKey: prefix(symbol, intervalSec) })
    .filter(([key, window]) => window && !client.getQueryState(key)?.isInvalidated && isFresh(window))
    .map(([, window]) => window!)
    .sort((a, b) => b.startedAt - a.startedAt);
  const plan = planTickCoverage(range, intervalSec, windows);
  const fetched = await Promise.all(plan.missing.map((gap) => {
    const options = tickOptions(symbol, timeframe, intervalSec, gap);
    const previous = client.getQueryData(options.queryKey);
    const crossedClose = previous && Math.min(gap.to, Math.floor(now / step) * step) > previous.startedAt;
    return client.fetchQuery({ ...options, staleTime: crossedClose ? 0 : STALE_MS });
  }));
  // Coverage segments never split a reusable bucket, so counts cannot overlap.
  return [...plan.bins, ...fetched.flatMap((window) => window.bins)].sort((a, b) => a.time - b.time);
}
