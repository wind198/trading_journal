import type { VolumeProfileTimeBin } from "../ticks/volume-profile";

export type TickRange = { from: number; to: number };
export type TickWindow = TickRange & { startedAt: number; bins: VolumeProfileTimeBin[] };

/** Only complete buckets can be reused across differently bounded requests. */
export function planTickCoverage(range: TickRange, intervalSec: number, windows: TickWindow[]) {
  const step = intervalSec * 1000;
  const covered: TickRange[] = [];
  const bins: VolumeProfileTimeBin[] = [];
  let missing = [range];
  for (const window of windows) {
    const from = Math.ceil(window.from / step) * step;
    const to = Math.floor(Math.min(window.to, window.startedAt) / step) * step;
    const next: TickRange[] = [];
    for (const gap of missing) {
      const a = Math.max(from, Math.ceil(gap.from / step) * step);
      const b = Math.min(to, Math.floor(gap.to / step) * step);
      if (a >= b) {
        next.push(gap);
        continue;
      }
      covered.push({ from: a, to: b });
      bins.push(...window.bins.filter((bin) => bin.time * 1000 >= a && bin.time * 1000 < b));
      if (gap.from < a) next.push({ from: gap.from, to: a });
      if (b < gap.to) next.push({ from: b, to: gap.to });
    }
    missing = next;
  }
  return { covered, missing, bins };
}
