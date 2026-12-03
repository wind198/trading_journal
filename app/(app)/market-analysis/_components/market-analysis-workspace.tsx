"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from "react";
import {
  Play,
  X,
  AlertTriangle,
  ChartNoAxesCombined,
  Crosshair,
  Maximize2,
  Minimize2,
  History,
  CalendarClock,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
  ClipboardList,
  ListChecks,
  Trash2,
  ArrowUp,
  ArrowDown,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppMenu } from "../../_components/app-shell/app-menu";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import type { WorkspaceAnalysis } from "@/lib/market-analysis/workspace";
import type { TradeHypothesis } from "@/lib/trade-evaluation/contracts";
import type { AnalysisResult, Timeframe } from "@/lib/market-analysis/contracts";
import { createHypothesis, normalizePrice } from "@/lib/trade-evaluation/hypothesis";
import {
  confirmEntry,
  changeEntryDirection,
  type EntryDraft,
} from "@/lib/trade-evaluation/entry-selection";
import { localDateTimeInput, m15CloseFromLocalInput } from "@/lib/market-analysis/scan-cutoff";
import type { SearchProgress } from "@/lib/trade-evaluation/options";
import type { SearchMessage, SearchRequest } from "@/lib/trade-evaluation/search.worker";
import { plottedSetups } from "@/lib/trade-evaluation/overlay-layout";
import { TradeOptionsPanel } from "./trade-options-panel";
import { TradeReviewPanel } from "./trade-review-panel";
import { defaultPov, type PovConfig } from "@/lib/market-analysis/pov";
import {
  useAnalysisSession,
  type AnalysisSession,
} from "../../_components/providers/analysis-session-provider";
import { AnalysisChart, type AnalysisView } from "./analysis-chart";

const views: { id: AnalysisView; label: string }[] = [
  { id: "trend", label: "Trend integrity" },
  { id: "cluster", label: "Force clusters" },
];
const format = (value: number | null) =>
  value === null ? "Unavailable" : Number(value.toPrecision(7)).toString();
function EvidenceInspector({ result }: { result: AnalysisResult }) {
  return (
    <details className="border-b last:border-b-0">
      <summary className="cursor-pointer px-3 py-2 focus-visible:outline-2 focus-visible:outline-ring">
        <span className="block break-words text-xs font-medium">
          {result.toolId.replaceAll("_", " ")} · {result.timeframe}
        </span>
        <span className="text-xs text-muted-foreground">{result.status.replaceAll("_", " ")}</span>
      </summary>
      <div className="space-y-2 px-3 pb-3 text-xs">
        <dl className="space-y-1">
          {Object.entries(result.features).map(([key, feature]) => (
            <div key={key} className="flex justify-between gap-2">
              <dt className="min-w-0 break-words text-muted-foreground">{key}</dt>
              <dd className="text-right font-mono">
                {format(feature.value)} {feature.unit}
                <span className="block text-muted-foreground">{feature.lookbackBars} bars</span>
              </dd>
            </div>
          ))}
        </dl>
        {result.evidence.map((e) => (
          <div key={e.id} className="break-all rounded-sm bg-muted p-2">
            <div>{e.id}</div>
            <div>
              {e.from} — {e.through}
            </div>
            <div>
              Calculation {e.calculationVersion} · config {e.configVersion}
            </div>
          </div>
        ))}
        {result.limitations.map((l, i) => (
          <p key={i} className="text-muted-foreground">
            {l}
          </p>
        ))}
      </div>
    </details>
  );
}

export function MarketAnalysisWorkspace() {
  const { session, setSession } = useAnalysisSession();
  const {
    data,
    hypothesis,
    submitted,
    previewReview,
    historicalAsOf,
    pov,
    view,
    showReferences,
    showPassed,
    showFailed,
    expanded,
  } = session;
  const setField = useCallback(
    <K extends keyof AnalysisSession>(key: K, value: SetStateAction<AnalysisSession[K]>) => {
      setSession((old) => ({
        ...old,
        [key]:
          typeof value === "function"
            ? (value as (previous: AnalysisSession[K]) => AnalysisSession[K])(old[key])
            : value,
      }));
    },
    [setSession],
  );
  const setView = (v: AnalysisView) => setField("view", v);
  const setShowReferences = (v: SetStateAction<boolean>) => setField("showReferences", v);
  const setShowPassed = (v: SetStateAction<boolean>) => setField("showPassed", v);
  const setShowFailed = (v: SetStateAction<boolean>) => setField("showFailed", v);
  const setExpanded = (v: Timeframe | null) => setField("expanded", v);
  const [settings, setSettings] = useState<Timeframe | null>(null);
  const [reviewSetup, setReviewSetup] = useState<string | null>(null);
  const [pending, setPending] = useState(!data);
  const [resetLayoutEpoch, setResetLayoutEpoch] = useState(0);
  const [directionDraft, setDirectionDraft] = useState<TradeHypothesis["direction"] | null>(null);
  const [historyPicking, setHistoryPicking] = useState(false);
  const [historyInput, setHistoryInput] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  const [draft, setDraft] = useState<EntryDraft | null>(null);
  const [sheet, setSheet] = useState<"review" | "evidence" | null>(null);
  const [manual, setManual] = useState<string | null>(null);
  const [manualError, setManualError] = useState(false);
  const midpointReaders = useRef<Partial<Record<Timeframe, () => number | null>>>({});
  const registerMidpoint = useCallback((tf: Timeframe, reader: (() => number | null) | null) => {
    if (reader) midpointReaders.current[tf] = reader;
    else delete midpointReaders.current[tf];
  }, []);
  const active = useRef<AbortController | null>(null);
  const searchWorker = useRef<Worker | null>(null);
  const [searching, setSearching] = useState(false);
  const [progress, setProgress] = useState<SearchProgress | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const cancelSearch = useCallback(() => {
    searchWorker.current?.terminate();
    searchWorker.current = null;
    setSearching(false);
    setProgress(null);
  }, []);
  useEffect(
    () => () => {
      searchWorker.current?.terminate();
      searchWorker.current = null;
    },
    [],
  );
  const reviewButton = useRef<HTMLButtonElement>(null);
  const evidenceButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<"review" | "evidence">("review");
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setHistoryPicking(false);
        setHistoryOpen(false);
        setArmed(false);
        setDraft(null);
        setManual(null);
        setManualError(false);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const cancelPick = useCallback(() => {
    setArmed(false);
    setDraft(null);
    setManual(null);
    setManualError(false);
  }, []);
  const run = useCallback(
    async (asOf: string | null = null) => {
      if (active.current) return;
      cancelSearch();
      setSearchError(null);
      const controller = new AbortController();
      active.current = controller;
      setPending(true);
      setError(null);
      cancelPick();
      setHistoryPicking(false);
      setHistoryOpen(false);
      setSheet(null);
      try {
        const response = await fetch("/api/market-analysis/scan", {
          method: "POST",
          signal: controller.signal,
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(asOf ? { asOf } : {}),
        });
        if (!response.ok)
          throw new Error(
            response.status === 401
              ? "Session expired. Sign in again."
              : "Market scan failed. Retry.",
          );
        const next = (await response.json()) as WorkspaceAnalysis;
        if (!controller.signal.aborted) {
          setSession((old) => ({
            ...old,
            data: next,
            historicalAsOf: asOf,
            submitted: null,
            previewReview: null,
            hypothesis: createHypothesis(
              crypto.randomUUID(),
              next.snapshot.id,
              old.hypothesis?.direction ?? "long",
            ),
          }));
          setDirectionDraft(null);
        }
      } catch (e) {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : "Market scan failed.");
      } finally {
        if (active.current === controller) {
          active.current = null;
          setPending(false);
        }
      }
    },
    [cancelPick, cancelSearch, setSession],
  );
  // Reset the controller on cleanup so React Strict Mode's second setup can scan.
  const hasInitialSnapshot = useRef(!!data);
  useEffect(() => {
    if (!hasInitialSnapshot.current) void run();
    return () => {
      const controller = active.current;
      active.current = null;
      controller?.abort();
    };
  }, [run]);
  function chooseHistory(closeTime: string) {
    if (pending) return;
    if (closeTime === historicalAsOf) {
      setHistoryPicking(false);
      setHistoryOpen(false);
      return;
    }
    void run(closeTime);
  }
  function openHistory() {
    cancelPick();
    setHistoryPicking(false);
    setHistoryInput(
      localDateTimeInput(
        Date.parse(historicalAsOf ?? data?.snapshot.asOf ?? new Date().toISOString()),
      ),
    );
    setHistoryOpen((v) => !v);
  }
  function cancel() {
    active.current?.abort();
    active.current = null;
    setPending(false);
  }
  const options =
    submitted &&
    hypothesis &&
    submitted.snapshotId === hypothesis.snapshotId &&
    submitted.hypothesisId === hypothesis.id &&
    submitted.revision === hypothesis.revision
      ? submitted
      : null;
  const review = previewReview ?? options?.entryReview ?? null;
  const overlays = useMemo(() => {
    const all = data && options ? plottedSetups(data, options) : [];
    const visible = all.filter((s) => (s.failed ? showFailed : showPassed));
    return {
      M3: visible.filter((s) => s.timeframe === "M3"),
      M15: visible.filter((s) => s.timeframe === "M15"),
    };
  }, [data, options, showPassed, showFailed]);
  const reviewFromChart = (id: string) => {
    setReviewSetup(id);
    openSheet("review");
  };
  function beginPick() {
    if (!data || !hypothesis || pending) return;
    setHistoryPicking(false);
    setHistoryOpen(false);
    const tf = expanded ?? "M3";
    const price = midpointReaders.current[tf]?.() ?? null;
    if (price === null) {
      setManualError(true);
      return;
    }
    stage(price, tf);
    setArmed(true);
  }
  function stage(price: number, timeframe: Timeframe) {
    if (!data || !hypothesis || pending) return;
    const snapped = normalizePrice(price, data.snapshot.pointSize);
    if (snapped === null) return;
    setDraft({
      price: snapped,
      timeframe,
      snapshotId: hypothesis.snapshotId,
      hypothesisId: hypothesis.id,
      revision: hypothesis.revision,
    });
    setManual(null);
    setManualError(false);
  }
  function submit() {
    if (!data || !hypothesis || pending || historyPicking || searchWorker.current) return;
    let next = hypothesis;
    if (manual !== null) {
      const price = normalizePrice(Number(manual), data.snapshot.pointSize);
      if (price === null) {
        setManualError(true);
        return;
      }
      next = confirmEntry(
        hypothesis,
        {
          price,
          timeframe: draft?.timeframe ?? hypothesis.entryTimeframe,
          snapshotId: hypothesis.snapshotId,
          hypothesisId: hypothesis.id,
          revision: hypothesis.revision,
        },
        data.snapshot.pointSize,
      );
    } else if (draft) next = confirmEntry(hypothesis, draft, data.snapshot.pointSize);
    if (directionDraft) next = changeEntryDirection(next, directionDraft);
    if (next.entryPrice === null) return;
    if (
      options &&
      next.entryPrice === hypothesis.entryPrice &&
      next.direction === hypothesis.direction
    ) {
      cancelPick();
      setDirectionDraft(null);
      openSheet("review");
      return;
    }
    // Evaluation is invoked exclusively by this explicit submission.
    setReviewSetup(null);
    setSession((old) => ({ ...old, hypothesis: next, submitted: null, previewReview: null }));
    setDirectionDraft(null);
    setProgress(null);
    setSearchError(null);
    cancelPick();
    returnFocus.current = "review";
    setSheet("review");
    setSearching(true);
    try {
      const worker = new Worker(
        new URL("../../../../lib/trade-evaluation/search.worker.ts", import.meta.url),
        { type: "module" },
      );
      searchWorker.current = worker;
      const finish = () => {
        worker.terminate();
        if (searchWorker.current === worker) {
          searchWorker.current = null;
          setSearching(false);
        }
      };
      worker.onmessage = (event: MessageEvent<SearchMessage>) => {
        if (searchWorker.current !== worker) return;
        const m = event.data;
        if (m.type === "progress") setProgress(m.progress);
        else if (m.type === "result") {
          setSession((old) =>
            old.hypothesis?.id === m.result.hypothesisId &&
            old.hypothesis.revision === m.result.revision &&
            old.data?.snapshot.id === m.result.snapshotId
              ? { ...old, submitted: m.result }
              : old,
          );
          finish();
        } else {
          setSearchError(m.message);
          finish();
        }
      };
      worker.onerror = () => {
        if (searchWorker.current === worker) {
          setSearchError("Structural search worker failed. Retry.");
          finish();
        }
      };
      worker.postMessage({ data, hypothesis: next } satisfies SearchRequest);
    } catch {
      cancelSearch();
      setSearchError("Unable to start structural search. Retry.");
    }
  }
  function openSheet(which: "review" | "evidence") {
    cancelPick();
    returnFocus.current = which;
    setSheet(which);
  }
  const ready = !!data && !!hypothesis;
  return (
    <div className="analysis-workspace flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
      <header className="analysis-toolbar flex shrink-0 items-center justify-between gap-1 border-b bg-card px-2 py-1">
        <div className="analysis-mobile-menu hidden shrink-0">
          <AppMenu />
        </div>
        <h1 className="min-w-0 flex-1 truncate text-xs font-semibold sm:text-sm">
          <span className="analysis-desktop-label">EURUSD · </span>Analysis
        </h1>
        <div className="flex shrink-0 items-center gap-1">
          <div className="analysis-mobile-menu hidden items-center gap-1">
            <Button
              size="icon-sm"
              variant={historyOpen ? "secondary" : "ghost"}
              disabled={pending}
              aria-label="Choose historical scan time"
              title="History"
              onClick={openHistory}
            >
              <CalendarClock />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Analysis display and history options"
                  title="Analysis options"
                >
                  <SlidersHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-[70dvh] overflow-y-auto">
                <DropdownMenuLabel>History</DropdownMenuLabel>
                {data && (
                  <DropdownMenuCheckboxItem
                    checked={historyPicking}
                    disabled={pending || !data.snapshot.bars.M15.length}
                    onCheckedChange={(checked) => {
                      cancelPick();
                      setHistoryOpen(false);
                      setHistoryPicking(checked);
                      if (checked && expanded === "M3") setExpanded(null);
                    }}
                  >
                    Pick M15 candle
                  </DropdownMenuCheckboxItem>
                )}
                {historicalAsOf && (
                  <DropdownMenuItem disabled={pending} onSelect={() => void run()}>
                    Latest snapshot
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Display</DropdownMenuLabel>
                <DropdownMenuCheckboxItem
                  checked={showReferences}
                  onCheckedChange={setShowReferences}
                >
                  Reference levels
                </DropdownMenuCheckboxItem>
                {options && (
                  <>
                    <DropdownMenuCheckboxItem checked={showPassed} onCheckedChange={setShowPassed}>
                      Passed ({options.options.length})
                    </DropdownMenuCheckboxItem>
                    <DropdownMenuCheckboxItem checked={showFailed} onCheckedChange={setShowFailed}>
                      Failed ({options.failedOptions.length})
                    </DropdownMenuCheckboxItem>
                  </>
                )}
                <DropdownMenuRadioGroup
                  value={view}
                  onValueChange={(v) => setView(v as AnalysisView)}
                >
                  {views.map((v) => (
                    <DropdownMenuRadioItem key={v.id} value={v.id}>
                      {v.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <Button
            className="h-9"
            size="sm"
            variant="outline"
            disabled={!data || pending}
            aria-label="Reset layout"
            title="Reset both chart viewports"
            onClick={() => setResetLayoutEpoch((epoch) => epoch + 1)}
          >
            <RotateCcw />
            <span className="analysis-desktop-label hidden sm:inline">Reset layout</span>
          </Button>
          {pending ? (
            <Button
              className="h-9"
              size="sm"
              variant="outline"
              aria-label="Cancel scan"
              title="Cancel scan"
              onClick={cancel}
            >
              <X />
              <span className="analysis-desktop-label">Cancel</span>
            </Button>
          ) : (
            <Button
              className="h-9"
              size="sm"
              onClick={() => void run(historicalAsOf)}
              disabled={!!options}
              aria-label={data ? "Refresh scan" : "Scan market data"}
              title={
                options ? "Change history point to replace the frozen snapshot" : "Scan market data"
              }
            >
              <Play />
              <span className="analysis-desktop-label">{data ? "Refresh" : "Scan"}</span>
            </Button>
          )}
        </div>
      </header>
      <div
        className="analysis-desktop-tools flex shrink-0 items-center gap-1 overflow-x-auto border-b bg-card px-2 py-1"
        role="group"
        aria-label="Chart indicators"
      >
        <Button
          className="h-9"
          size="sm"
          variant={historyOpen ? "secondary" : "outline"}
          disabled={pending}
          aria-label="Choose historical scan time"
          onClick={openHistory}
        >
          <CalendarClock />
          History
        </Button>
        {data && (
          <Button
            className="h-9"
            size="sm"
            variant={historyPicking ? "secondary" : "ghost"}
            aria-pressed={historyPicking}
            disabled={pending || !data.snapshot.bars.M15.length}
            onClick={() => {
              cancelPick();
              setHistoryOpen(false);
              setHistoryPicking((v) => !v);
              if (expanded === "M3") setExpanded(null);
            }}
          >
            <History />
            Pick M15
          </Button>
        )}
        {historicalAsOf && (
          <Button
            className="h-9"
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => void run()}
          >
            Latest
          </Button>
        )}
        {options && (
          <>
            <Button
              className="h-9"
              size="sm"
              variant={showPassed ? "secondary" : "ghost"}
              aria-pressed={showPassed}
              onClick={() => setShowPassed((v) => !v)}
            >
              Passed {options.options.length}
            </Button>
            <Button
              className="h-9"
              size="sm"
              variant={showFailed ? "secondary" : "ghost"}
              aria-pressed={showFailed}
              onClick={() => setShowFailed((v) => !v)}
            >
              Failed {options.failedOptions.length}
            </Button>
          </>
        )}
        <Button
          className="h-9"
          size="sm"
          variant={showReferences ? "secondary" : "ghost"}
          aria-pressed={showReferences}
          onClick={() => setShowReferences((v) => !v)}
        >
          Refs
        </Button>
        {views.map((v) => (
          <Button
            className="h-9"
            key={v.id}
            size="sm"
            variant={view === v.id ? "secondary" : "ghost"}
            aria-pressed={view === v.id}
            onClick={() => setView(v.id)}
          >
            {v.label}
          </Button>
        ))}
      </div>
      {historyOpen && (
        <form
          className="flex shrink-0 flex-wrap items-center gap-1 border-b bg-card px-2 py-2"
          onSubmit={(e) => {
            e.preventDefault();
            const cutoff = m15CloseFromLocalInput(historyInput);
            if (cutoff) chooseHistory(cutoff);
          }}
        >
          <label htmlFor="history-cutoff" className="w-full text-xs text-muted-foreground">
            M15 close (local time; rounded down to 15 min)
          </label>
          <Input
            id="history-cutoff"
            type="datetime-local"
            step={900}
            required
            max={localDateTimeInput(Math.floor(Date.now() / 900000) * 900000)}
            className="h-9 min-w-0 flex-1"
            value={historyInput}
            onChange={(e) => setHistoryInput(e.target.value)}
          />
          <Button size="sm" className="h-9" type="submit">
            Scan
          </Button>
          <Button
            size="sm"
            className="h-9"
            variant="ghost"
            type="button"
            onClick={() => setHistoryOpen(false)}
          >
            Cancel
          </Button>
        </form>
      )}
      {historyPicking && (
        <div className="flex shrink-0 items-center justify-between gap-1 border-b px-2 text-xs">
          <span>Tap an M15 candle to scan at its close.</span>
          <Button size="sm" variant="ghost" onClick={() => setHistoryPicking(false)}>
            Cancel
          </Button>
        </div>
      )}
      <div
        aria-live="polite"
        className="analysis-snapshot shrink-0 truncate border-b px-2 py-1 text-[11px] text-muted-foreground"
        title={data?.snapshot.asOf}
      >
        {pending
          ? "Scanning…" + (data ? " previous snapshot shown" : "")
          : data
            ? (historicalAsOf ? "Historical · " : "Frozen snapshot · ") +
              data.snapshot.asOf.replace("T", " ").slice(0, 19) +
              " UTC"
            : "No snapshot. Retry scan."}
      </div>
      {error && (
        <div role="alert" className="flex shrink-0 gap-1 border-b p-2 text-xs text-destructive">
          <AlertTriangle className="size-4 shrink-0" />
          {error}
          {data ? " Previous snapshot retained." : ""}
        </div>
      )}
      {!ready ? (
        <div className="grid min-h-0 flex-1 place-items-center p-4 text-center text-muted-foreground">
          <div>
            <ChartNoAxesCombined className="mx-auto mb-2 size-8" />
            <p className="text-sm">
              {pending
                ? "Scanning completed candles…"
                : "Scan completed candles to choose an entry."}
            </p>
          </div>
        </div>
      ) : null}
      {data && hypothesis && (
        <>
          <div
            className={
              "grid min-h-0 min-w-0 flex-1 gap-px bg-border " +
              (expanded
                ? "grid-cols-1 grid-rows-1"
                : "grid-cols-1 grid-rows-2 landscape:grid-cols-2 landscape:grid-rows-1 md:grid-cols-2 md:grid-rows-1")
            }
          >
            {(["M15", "M3"] as const).map((tf) => (
              <section
                key={tf}
                className={
                  "min-h-0 min-w-0 flex-col bg-card " +
                  (expanded && expanded !== tf ? "hidden" : "flex")
                }
              >
                <div className="analysis-pane-toolbar flex h-8 shrink-0 items-center gap-1 border-b px-2 text-xs">
                  <span
                    className="min-w-0 flex-1 truncate font-medium"
                    title="Completed candle snapshot"
                  >
                    {tf} ·{" "}
                    {data.snapshot.bars[tf].length
                      ? view === "trend"
                        ? "Trend integrity"
                        : "Force clusters"
                      : "No data"}
                  </span>
                  <Button
                    variant={settings === tf ? "secondary" : "ghost"}
                    size="sm"
                    className="h-7"
                    aria-label={tf + " PoV settings"}
                    title="PoV settings"
                    onClick={() => setSettings((old) => (old === tf ? null : tf))}
                  >
                    <Settings2 />
                    <span className="analysis-desktop-label">PoV settings</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="size-8"
                    aria-label={expanded === tf ? "Restore both charts" : "Expand " + tf}
                    onClick={() => setExpanded(expanded === tf ? null : tf)}
                  >
                    {expanded === tf ? <Minimize2 /> : <Maximize2 />}
                  </Button>
                </div>
                <AnalysisChart
                  resetLayoutEpoch={resetLayoutEpoch}
                  data={data}
                  timeframe={tf}
                  setups={overlays[tf]}
                  onReview={reviewFromChart}
                  view={view}
                  config={pov[tf]}
                  assessment={review?.assessments.find((a) => a.timeframe === tf)}
                  registerMidpoint={registerMidpoint}
                  historyPicking={historyPicking && tf === "M15" && !pending}
                  onHistoryPick={chooseHistory}
                  showReferences={showReferences && !draft && manual === null}
                  hypothesis={hypothesis}
                  armedLevel={armed && !pending ? "entryPrice" : null}
                  draftPrice={draft?.price}
                  onPick={(level, price, timeframe) => {
                    if (level === "entryPrice") stage(price, timeframe);
                  }}
                />
              </section>
            ))}
          </div>
          <Dialog
            open={settings !== null}
            onOpenChange={(open) => {
              if (!open) setSettings(null);
            }}
          >
            <DialogContent className="max-h-[85dvh] overflow-y-auto">
              <DialogTitle>
                {settings} · {view === "trend" ? "Trend integrity" : "Force clusters"}
              </DialogTitle>
              <DialogDescription>
                Display-only parameters. Changes affect this timeframe and PoV only.
              </DialogDescription>
              {settings && (
                <PovSettings
                  config={pov[settings]}
                  view={view}
                  onChange={(config) => setField("pov", (old) => ({ ...old, [settings]: config }))}
                />
              )}
            </DialogContent>
          </Dialog>
          <footer className="analysis-footer shrink-0 border-t bg-card px-2 pt-1 pb-1">
            <div className="analysis-entry-row flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <Input
                  aria-label="Entry price"
                  inputMode="decimal"
                  className="h-9 font-mono text-base sm:text-sm"
                  placeholder="Entry price"
                  aria-invalid={manualError}
                  value={manual ?? (draft?.price ?? hypothesis.entryPrice)?.toFixed(5) ?? ""}
                  onChange={(e) => {
                    setManual(e.target.value);
                    setDraft(null);
                    setManualError(false);
                    setArmed(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      submit();
                    }
                  }}
                />
              </div>
              <Button
                className="h-9 px-2"
                variant={armed ? "secondary" : "outline"}
                aria-pressed={armed}
                aria-label="Pick entry on chart"
                disabled={pending}
                onClick={() => {
                  if (armed) cancelPick();
                  else beginPick();
                }}
              >
                <Crosshair />
              </Button>
              {(["long", "short"] as const).map((d) => (
                <Button
                  key={d}
                  className="h-9 px-2"
                  size="sm"
                  variant={(directionDraft ?? hypothesis.direction) === d ? "default" : "outline"}
                  aria-label={d === "long" ? "Long" : "Short"}
                  title={d === "long" ? "Long" : "Short"}
                  aria-pressed={(directionDraft ?? hypothesis.direction) === d}
                  disabled={pending}
                  onClick={() => setDirectionDraft(d === hypothesis.direction ? null : d)}
                >
                  {d === "long" ? (
                    <ArrowUp className="analysis-mobile-menu hidden" />
                  ) : (
                    <ArrowDown className="analysis-mobile-menu hidden" />
                  )}
                  <span className="analysis-desktop-label">{d === "long" ? "Long" : "Short"}</span>
                </Button>
              ))}
            </div>
            {(armed || draft || manual !== null || manualError || directionDraft !== null) && (
              <div className="mt-1 flex items-center gap-1">
                <p className="min-w-0 flex-1 text-xs text-muted-foreground">
                  {manualError
                    ? "Invalid price or no visible candles."
                    : armed
                      ? "Drag the entry line or tap a new price."
                      : "Edit entry, then submit."}
                </p>
                <Button
                  className="h-8"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    cancelPick();
                    setDirectionDraft(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            )}
            <div className="analysis-action-row mt-1 flex gap-1">
              <Button
                ref={reviewButton}
                className="h-9 min-w-0 flex-1"
                disabled={
                  pending ||
                  searching ||
                  historyPicking ||
                  (!draft && manual === null && hypothesis.entryPrice === null)
                }
                onClick={submit}
              >
                <Check className="analysis-mobile-menu hidden" />
                <span>{searching ? "Searching…" : "Submit"}</span>
              </Button>
              {options && (
                <Button
                  className="h-9"
                  variant="outline"
                  aria-label="Review"
                  title="Review"
                  onClick={() => openSheet("review")}
                >
                  <ClipboardList className="analysis-mobile-menu hidden" />
                  <span className="analysis-desktop-label">Review</span>
                </Button>
              )}
              <Button
                ref={evidenceButton}
                className="h-9"
                variant="outline"
                disabled={pending}
                aria-label="Evidence"
                title="Evidence"
                onClick={() => openSheet("evidence")}
              >
                <ListChecks className="analysis-mobile-menu hidden" />
                <span className="analysis-desktop-label">Evidence</span>
              </Button>
              <Button
                className="h-9"
                variant="ghost"
                size="sm"
                aria-label="Clear input"
                title="Clear input"
                onClick={() => {
                  cancelPick();
                  setDirectionDraft(null);
                  setManual("");
                }}
              >
                <Trash2 className="analysis-mobile-menu hidden" />
                <span className="analysis-desktop-label">Clear input</span>
              </Button>
            </div>
            {hypothesis.stopLossPrice !== null && hypothesis.takeProfitPrice !== null && !draft && (
              <p className="truncate py-1 font-mono text-[11px] text-muted-foreground">
                Preview · SL {hypothesis.stopLossPrice.toFixed(5)} · TP{" "}
                {hypothesis.takeProfitPrice.toFixed(5)}
              </p>
            )}
          </footer>
          <Dialog
            open={sheet !== null}
            onOpenChange={(open) => {
              if (!open) {
                cancelSearch();
                setSheet(null);
              }
            }}
          >
            <DialogContent
              showCloseButton={false}
              className="top-auto bottom-0 left-0 flex max-h-[85dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-b-none rounded-t-xl p-0 sm:max-w-none lg:top-1/2 lg:bottom-auto lg:left-1/2 lg:max-w-2xl lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-xl"
              onCloseAutoFocus={(e) => {
                e.preventDefault();
                (returnFocus.current === "review" ? reviewButton : evidenceButton).current?.focus();
              }}
            >
              <div className="flex shrink-0 items-center justify-between gap-2 border-b p-3">
                <div>
                  <DialogTitle>
                    {sheet === "review" ? "Trade review" : "Numerical evidence"}
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-xs">
                    {hypothesis.direction.toUpperCase()} ·{" "}
                    {hypothesis.entryPrice?.toFixed(5) ?? "No entry"} ·{" "}
                    {historicalAsOf ? "historical" : "latest"} snapshot ·{" "}
                    {data.snapshot.asOf.slice(0, 16).replace("T", " ")} UTC
                  </DialogDescription>
                </div>
                <Button
                  variant="ghost"
                  className="size-9"
                  size="icon"
                  aria-label="Close review sheet"
                  onClick={() => {
                    cancelSearch();
                    setSheet(null);
                  }}
                >
                  <X />
                </Button>
              </div>
              <div className="min-h-0 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
                {sheet === "review" ? (
                  <>
                    {searching && (
                      <div className="space-y-2 p-3 text-sm" role="status">
                        <p className="font-medium">Searching structural alternatives</p>
                        <p className="text-xs text-muted-foreground">
                          {progress
                            ? progress.stage.replaceAll("_", " ") +
                              " · " +
                              progress.found +
                              " / " +
                              progress.target +
                              " found"
                            : "Starting search…"}
                        </p>
                        <progress
                          className="h-2 w-full accent-primary"
                          max={progress?.target ?? 5}
                          value={progress?.found ?? 0}
                        />
                        <p className="text-xs">
                          {progress?.passed ?? 0} passed · {progress?.failed ?? 0} failed ·{" "}
                          {progress?.evaluated ?? 0} evaluated · {progress?.elapsedMs ?? 0} ms
                        </p>
                        <Button variant="outline" size="sm" onClick={cancelSearch}>
                          Cancel search
                        </Button>
                      </div>
                    )}
                    {searchError && (
                      <p role="alert" className="p-3 text-sm text-destructive">
                        {searchError}
                      </p>
                    )}
                    {options && (
                      <TradeOptionsPanel
                        key={
                          options.snapshotId +
                          ":" +
                          options.hypothesisId +
                          ":" +
                          options.revision +
                          ":" +
                          reviewSetup
                        }
                        initialId={reviewSetup}
                        result={options}
                        data={data}
                        entry={hypothesis.entryPrice}
                        onSelect={(o) => {
                          if (!options.options.some((p) => p === o)) return;
                          if (
                            hypothesis.id !== options.hypothesisId ||
                            hypothesis.revision !== options.revision ||
                            hypothesis.snapshotId !== options.snapshotId
                          )
                            return;
                          // Preview uses the already evaluated option; do not run evaluation again.
                          setSession((old) => ({
                            ...old,
                            hypothesis: {
                              ...hypothesis,
                              stopLossPrice: o.stopLossPrice,
                              takeProfitPrice: o.takeProfitPrice,
                            },
                            previewReview: o.review,
                          }));
                          setSheet(null);
                        }}
                      />
                    )}
                    {review && (
                      <details>
                        <summary className="cursor-pointer p-3 text-sm font-medium">
                          Detailed assessment
                        </summary>
                        <TradeReviewPanel review={review} />
                      </details>
                    )}
                  </>
                ) : (
                  <>
                    <div className="p-3 text-xs text-muted-foreground">
                      Policy {data.report.policy.version} · indicators {data.report.configVersion}
                    </div>
                    {data.report.results.map((r) => (
                      <EvidenceInspector key={r.timeframe + ":" + r.toolId} result={r} />
                    ))}
                    <div className="p-3 text-xs text-muted-foreground">
                      {data.report.limitations.map((l, i) => (
                        <p key={i}>{l}</p>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </DialogContent>
          </Dialog>
        </>
      )}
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
