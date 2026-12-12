"use client";

import { useCallback, useMemo, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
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

  return (
    <div className="analysis-workspace flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
      <header className="flex shrink-0 items-center gap-1 border-b bg-card px-2 py-1">
        <div className="analysis-mobile-menu hidden shrink-0">
          <AppMenu />
        </div>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">Scenarios</span>
        <Button
          size="icon-sm"
          variant="outline"
          aria-label="Reset chart layout"
          onClick={() => setResetLayoutEpoch((epoch) => epoch + 1)}
        >
          <RotateCcw />
        </Button>
      </header>
      <div className="flex shrink-0 items-center gap-1 border-b px-2 py-1">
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
      <div
        className="shrink-0 truncate border-b px-2 py-1 text-[11px] text-muted-foreground"
        aria-live="polite"
      >
        {error
          ? "Candle refresh failed; cached data shown if available"
          : history.isPending || recent.isPending
            ? "Loading candles…"
            : recent.dataUpdatedAt
              ? `Updated ${new Date(recent.dataUpdatedAt).toISOString().slice(11, 19)} UTC · active bar provisional`
              : "Waiting for candles"}
      </div>
      {error && (
        <div role="alert" className="px-2 py-1 text-xs text-destructive">
          Unable to refresh market data
        </div>
      )}
      <ScenarioChart
        bars={bars}
        timeframe={timeframe}
        resetLayoutEpoch={resetLayoutEpoch}
        onLoadOlder={loadOlder}
      />
    </div>
  );
}
