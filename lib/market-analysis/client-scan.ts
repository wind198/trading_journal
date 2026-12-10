import type { QueryClient } from "@tanstack/react-query";
import { acquireCandles } from "../market-data/candle-repository";
import type { VolumeProfileTimeBin } from "../ticks/volume-profile";
import { acquireTickCounts } from "../market-data/volume-repository";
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
    try {
      counts = await acquireTickCounts(client, "EURUSD", "3m", 180, {
        from: M3[0].time * 1000,
        to: (M3.at(-1)!.time + 180) * 1000,
      });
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
