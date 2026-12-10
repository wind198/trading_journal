import type { QueryClient } from "@tanstack/react-query";
import { acquireCandles } from "../market-data/candle-repository";
import type { VolumeProfilePayload, VolumeProfileTimeBin } from "../ticks/volume-profile";
import { resolveScanCutoff } from "./scan-cutoff";
import type { AnalysisMessage, AnalysisRequest } from "./analysis.worker";
import type { WorkspaceAnalysis } from "./workspace";

export async function scanFromMarketCache(client: QueryClient, historicalAsOf: string | null, signal: AbortSignal): Promise<WorkspaceAnalysis> {
  const asOf = resolveScanCutoff(historicalAsOf ?? undefined, Date.now());
  const [M3, M15] = await Promise.all([
    acquireCandles(client, "3m", asOf, historicalAsOf !== null),
    acquireCandles(client, "15m", asOf, historicalAsOf !== null),
  ]);
  signal.throwIfAborted();
  let counts: VolumeProfileTimeBin[] | null = [];
  if (M3.length) {
    const params = new URLSearchParams({ symbol: "EURUSD", timeframe: "3m", interval_sec: "180", time_only: "1", from_msc: String(M3[0].time * 1000), to_msc: String((M3.at(-1)!.time + 180) * 1000) });
    try {
      const response = await fetch(`/api/volume-profile?${params}`, { signal, cache: "no-store" });
      if (!response.ok) throw new Error("Tick volume unavailable");
      counts = ((await response.json()) as { data: VolumeProfilePayload }).data.time;
    } catch {
      signal.throwIfAborted();
      counts = null;
    }
  }
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./analysis.worker.ts", import.meta.url), { type: "module" });
    const cleanup = () => { signal.removeEventListener("abort", abort); worker.terminate(); };
    const abort = () => { cleanup(); reject(signal.reason); };
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<AnalysisMessage>) => {
      cleanup();
      if ("result" in data) resolve(data.result); else reject(new Error(data.error));
    };
    worker.onerror = () => { cleanup(); reject(new Error("Market scan failed. Retry.")); };
    const request: AnalysisRequest = { id: crypto.randomUUID(), asOf, M3, M15, counts };
    try { worker.postMessage(request); } catch (error) { cleanup(); reject(error); }
  });
}
