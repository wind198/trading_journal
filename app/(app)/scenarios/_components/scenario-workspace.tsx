"use client";

import { useCallback, useMemo, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import type { Timeframe } from "@/lib/market-analysis/contracts";
import type { LightweightCandle } from "@/lib/ticks/candles";
import { mergeCandles } from "@/lib/ticks/merge";
import { AppMenu } from "../../_components/app-shell/app-menu";
import {
  marketHistoryInfiniteOptions,
  marketRecentQueryOptions,
} from "../../trading-dashboard/_lib/market-queries";
import { ScenarioChart } from "./scenario-chart";

export function ScenarioWorkspace() {
  const [timeframe, setTimeframe] = useState<Timeframe>("M3");
  const [resetLayoutEpoch, setResetLayoutEpoch] = useState(0);
  const interval = timeframe === "M3" ? "3m" : "15m";
  const history = useInfiniteQuery(marketHistoryInfiniteOptions(interval));
  const recent = useQuery({ ...marketRecentQueryOptions(interval), placeholderData: undefined });
  const bars = useMemo(() => {
    const historyBars = (history.data?.pages ?? []).reduce(
      (acc, page) => mergeCandles(acc, page),
      [] as LightweightCandle[],
    );
    return mergeCandles(historyBars, recent.data ?? []).map((bar) => ({
      ...bar,
      closeTime: new Date(bar.time * 1000).toISOString(),
    }));
  }, [history.data, recent.data]);
  const { fetchNextPage, hasNextPage, isFetching } = history;
  const loadOlder = useCallback(() => {
    if (hasNextPage && !isFetching) void fetchNextPage({ cancelRefetch: false });
  }, [fetchNextPage, hasNextPage, isFetching]);
  const error = history.isError || recent.isError;

  const status = error
    ? "Candle refresh failed. Cached data shown if available."
    : history.isPending || recent.isPending
      ? "Loading candles…"
      : recent.dataUpdatedAt
        ? `Updated ${new Date(recent.dataUpdatedAt).toISOString().slice(11, 19)} UTC · active bar provisional`
        : "Waiting for candles";

  return (
    <div className="analysis-workspace flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
      <ScenarioChart
        bars={bars}
        timeframe={timeframe}
        resetLayoutEpoch={resetLayoutEpoch}
        onResetLayout={() => setResetLayoutEpoch((epoch) => epoch + 1)}
        onLoadOlder={loadOlder}
        status={status}
        statusError={error}
        navigation={
          <>
            <div className="analysis-mobile-menu hidden shrink-0">
              <AppMenu />
            </div>
            <div
              className="flex shrink-0 items-center gap-0.5"
              role="group"
              aria-label="Chart timeframe"
            >
              {(["M3", "M15"] as const).map((tf) => (
                <Button
                  key={tf}
                  size="sm"
                  variant={timeframe === tf ? "secondary" : "ghost"}
                  aria-pressed={timeframe === tf}
                  onClick={() => setTimeframe(tf)}
                >
                  {tf}
                </Button>
              ))}
            </div>
          </>
        }
      />
    </div>
  );
}
