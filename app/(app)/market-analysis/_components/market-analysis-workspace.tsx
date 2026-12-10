"use client";

import { useCallback, useMemo, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { AlertTriangle, Maximize2, Minimize2, RotateCcw, Settings2, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@/components/ui/dropdown-menu";
import { marketHistoryInfiniteOptions, marketRecentQueryOptions } from "@/lib/market-data/query-options";
import { liveProfileBars } from "@/lib/market-analysis/live-profile";
import type { Timeframe } from "@/lib/market-analysis/contracts";
import { defaultPov, type AnalysisView, type PovConfig } from "@/lib/market-analysis/pov";
import { AppMenu } from "../../_components/app-shell/app-menu";
import { useAnalysisSession } from "../../_components/providers/analysis-session-provider";
import { AnalysisChart } from "./analysis-chart";

const views: { id: AnalysisView; label: string }[] = [
  { id: "trend", label: "Trend integrity" },
  { id: "cluster", label: "Force clusters" },
];
const timeframes = { M3: "3m", M15: "15m" } as const;

function LivePane({ timeframe, view, config, resetLayoutEpoch }: {
  timeframe: Timeframe;
  view: AnalysisView;
  config: PovConfig;
  resetLayoutEpoch: number;
}) {
  const tf = timeframes[timeframe];
  const history = useInfiniteQuery(marketHistoryInfiniteOptions(tf));
  const recent = useQuery(marketRecentQueryOptions(tf));
  const bars = useMemo(() => liveProfileBars(history.data?.pages ?? [], recent.data ?? [], tf),
    [history.data, recent.data, tf]);
  const { hasNextPage, isFetching, fetchNextPage } = history;
  const loadOlder = useCallback(() => {
    if (hasNextPage && !isFetching) void fetchNextPage({ cancelRefetch: false });
  }, [hasNextPage, isFetching, fetchNextPage]);
  const error = history.isError || recent.isError;
  const pending = history.isPending || recent.isPending;
  const updatedAt = recent.dataUpdatedAt;
  return (
    <>
      <div className="analysis-snapshot shrink-0 truncate border-b px-2 py-1 text-[11px] text-muted-foreground" title="Recent candle response time, not exchange time">
        {error ? "Candle refresh failed · cached data shown if available" : pending ? "Loading candles…" : updatedAt ? "Updated " + new Date(updatedAt).toISOString().slice(11, 19) + " UTC · active bar provisional" : "Waiting for candles"}
      </div>
      {error && <div role="alert" className="flex shrink-0 gap-1 px-2 py-1 text-xs text-destructive"><AlertTriangle className="size-4" />Unable to refresh market data</div>}
      <AnalysisChart bars={bars} timeframe={timeframe} view={view} config={config} resetLayoutEpoch={resetLayoutEpoch} onLoadOlder={loadOlder} />
    </>
  );
}

export function MarketAnalysisWorkspace() {
  const { session, setSession } = useAnalysisSession();
  const { view, pov, expanded } = session;
  const [settings, setSettings] = useState<Timeframe | null>(null);
  const [resetLayoutEpoch, setResetLayoutEpoch] = useState(0);
  const setView = (value: AnalysisView) => setSession((old) => ({ ...old, view: value }));
  const label = views.find((item) => item.id === view)?.label;
  return (
    <div className="analysis-workspace flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
      <header className="analysis-toolbar flex shrink-0 items-center justify-between gap-1 border-b bg-card px-2 py-1">
        <div className="analysis-mobile-menu hidden shrink-0"><AppMenu /></div>
        <h1 className="min-w-0 flex-1 truncate text-xs font-semibold sm:text-sm"><span className="analysis-desktop-label">EURUSD · </span>Analysis</h1>
        <div className="flex shrink-0 items-center gap-1">
          <div className="analysis-mobile-menu hidden">
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button size="icon-sm" variant="ghost" aria-label="Analysis profile" title={label}><SlidersHorizontal /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuRadioGroup value={view} onValueChange={(value) => setView(value as AnalysisView)}>
                  {views.map((item) => <DropdownMenuRadioItem key={item.id} value={item.id}>{item.label}</DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div className="analysis-desktop-tools flex items-center gap-1" role="group" aria-label="Analysis profiles">
            {views.map((item) => <Button key={item.id} size="sm" variant={view === item.id ? "secondary" : "ghost"} aria-pressed={view === item.id} onClick={() => setView(item.id)}>{item.label}</Button>)}
          </div>
          <Button size="sm" variant="outline" aria-label="Reset layout" title="Reset both chart viewports" onClick={() => setResetLayoutEpoch((epoch) => epoch + 1)}><RotateCcw /><span className="analysis-desktop-label">Reset layout</span></Button>
        </div>
      </header>
      <div className={"grid min-h-0 min-w-0 flex-1 gap-px bg-border " + (expanded ? "grid-cols-1 grid-rows-1" : "grid-cols-1 grid-rows-2 landscape:grid-cols-2 landscape:grid-rows-1 md:grid-cols-2 md:grid-rows-1")}>
        {(["M15", "M3"] as const).map((tf) => (
          <section key={tf} className={"min-h-0 min-w-0 flex-col bg-card " + (expanded && expanded !== tf ? "hidden" : "flex")}>
            <div className="analysis-pane-toolbar flex h-8 shrink-0 items-center gap-1 border-b px-2 text-xs">
              <span className="min-w-0 flex-1 truncate font-medium">{tf} · {label}</span>
              <Button variant={settings === tf ? "secondary" : "ghost"} size="sm" className="h-7" aria-label={tf + " PoV settings"} title="PoV settings" onClick={() => setSettings((old) => old === tf ? null : tf)}><Settings2 /><span className="analysis-desktop-label">PoV settings</span></Button>
              <Button variant="ghost" size="icon-sm" className="size-8" aria-label={expanded === tf ? "Restore both charts" : "Expand " + tf} onClick={() => setSession((old) => ({ ...old, expanded: old.expanded === tf ? null : tf }))}>{expanded === tf ? <Minimize2 /> : <Maximize2 />}</Button>
            </div>
            <LivePane timeframe={tf} view={view} config={pov[tf]} resetLayoutEpoch={resetLayoutEpoch} />
          </section>
        ))}
      </div>
      <Dialog open={settings !== null} onOpenChange={(open) => { if (!open) setSettings(null); }}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogTitle>{settings} · {label}</DialogTitle>
          <DialogDescription>Display-only parameters for this timeframe and profile.</DialogDescription>
          {settings && <PovSettings config={pov[settings]} view={view} onChange={(config) => setSession((old) => ({ ...old, pov: { ...old.pov, [settings]: config } }))} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

const bounds: Record<string, [number, number, number]> = {
  lookback: [2, 500, 1],
  percentile: [1, 99, 1],
  min_force_score: [0, 100, 1],
  bodyMultiplier: [0.1, 10, 0.1],
  scoreRetention: [0, 1.5, 0.05],
  bodyRetention: [0, 1.5, 0.05],
  progress: [0, 2, 0.05],
  initialWindow: [1, 50, 1],
  minWindow: [1, 10, 1],
  windowHalfLife: [1, 100, 1],
  maxAge: [2, 100, 1],
  pullback: [0, 2, 0.05],
  minPullback: [0, 2, 0.05],
  pullbackHalfLife: [1, 100, 1],
  baseline: [2, 500, 1],
  window: [2, 500, 1],
  efficiency: [0, 1, 0.01],
  displacement: [0, 10, 0.1],
  minPhase: [1, 100, 1],
  rangeWindow: [2, 500, 1],
  kijunLength: [1, 500, 1],
  fastLength: [1, 500, 1],
  crossGraceBars: [0, 100, 1],
  opacity: [0, 1, 0.01],
};
function PovSettings({
  config,
  view,
  onChange,
}: {
  config: PovConfig;
  view: AnalysisView;
  onChange: (config: PovConfig) => void;
}) {
  return (
    <div className="space-y-3">
      {Object.entries(config[view]).map(([key, value]) => {
        const [min, max, step] = bounds[key];
        return (
          <label key={key} className="grid grid-cols-[1fr_6rem] items-center gap-2 text-xs">
            <span>{key}</span>
            <Input
              type="number"
              min={min}
              max={max}
              step={step}
              value={value}
              onChange={(e) => {
                const n = e.target.valueAsNumber;
                if (Number.isFinite(n) && n >= min && n <= max)
                  onChange({
                    ...config,
                    [view]: { ...config[view], [key]: step === 1 ? Math.round(n) : n },
                  });
              }}
            />
            <input
              className="col-span-2 w-full"
              type="range"
              aria-label={key}
              min={min}
              max={max}
              step={step}
              value={value}
              onChange={(e) =>
                onChange({ ...config, [view]: { ...config[view], [key]: Number(e.target.value) } })
              }
            />
          </label>
        );
      })}
      <Button variant="outline" onClick={() => onChange({ ...config, [view]: defaultPov()[view] })}>
        Reset this PoV
      </Button>
    </div>
  );
}
