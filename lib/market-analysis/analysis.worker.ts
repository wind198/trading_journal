import { snapshotFromProvider } from "./acquire";
import { buildWorkspaceAnalysis, type WorkspaceAnalysis } from "./workspace";
import type { LightweightCandle } from "../ticks/candles";
import type { VolumeProfileTimeBin } from "../ticks/volume-profile";

export type AnalysisRequest = { id: string; asOf: number; M3: LightweightCandle[]; M15: LightweightCandle[]; counts: VolumeProfileTimeBin[] | null };
export type AnalysisMessage = { result: WorkspaceAnalysis } | { error: string };
const worker = self as unknown as {
  onmessage: ((event: MessageEvent<AnalysisRequest>) => void) | null;
  postMessage: (message: AnalysisMessage) => void;
};
worker.onmessage = ({ data: { id, asOf, M3, M15, counts } }) => {
  try {
    const snapshot = snapshotFromProvider(id, asOf, { M3, M15 });
    const byTime = new Map(counts?.map((bar) => [bar.time, bar.tickCount]));
    const volumeBars = counts === null ? [] : snapshot.bars.M3.map((bar) => ({
      ...bar, volume: byTime.get(Date.parse(bar.closeTime) / 1000 - 180) ?? null,
    }));
    worker.postMessage({ result: { ...buildWorkspaceAnalysis(snapshot), volumeBars } });
  } catch {
    worker.postMessage({ error: "Market scan failed. Retry." });
  }
};
