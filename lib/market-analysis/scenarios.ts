import type { Bar } from "./pov";

export const levelDefaults = {
  lookback: 0,
  swing: 8,
  bandwidth: 0.6,
  weight: 70,
  maxLevels: 16,
  minVisits: 3,
};
export type LevelConfig = typeof levelDefaults;
export interface KeyLevel {
  price: number;
  low: number;
  high: number;
  score: number;
  visits: number;
  highs: number;
  lows: number;
  density: number;
}
export function keyLevels(bars: readonly Bar[], p: LevelConfig = levelDefaults): KeyLevel[] {
  if (!Number.isSafeInteger(p.lookback) || p.lookback < 0)
    throw Error("Lookback must be a non-negative whole number");
  if (p.lookback > 0) bars = bars.slice(-p.lookback);
  if (!bars.length) return [];
  const w = p.swing,
    bw = p.bandwidth * 0.0001;
  const piv: { price: number; high: boolean }[] = [];
  let min = Infinity,
    max = -Infinity;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    min = Math.min(min, b.low);
    max = Math.max(max, b.high);
    if (i < w || i + w >= bars.length) continue;
    let hi = true,
      lo = true;
    for (let j = i - w; j <= i + w; j++) {
      if (j === i) continue;
      if (bars[j].high > b.high || (j < i && bars[j].high === b.high)) hi = false;
      if (bars[j].low < b.low || (j < i && bars[j].low === b.low)) lo = false;
    }
    if (hi) piv.push({ price: b.high, high: true });
    if (lo) piv.push({ price: b.low, high: false });
  }
  const step = Math.max(0.000005, bw / 8, (max - min) / 20000),
    origin = min - step;
  const grid = new Float64Array(Math.ceil((max - origin) / step) + 2);
  const weight = piv.length ? p.weight / 100 : 0;
  // Accumulate only within the truncated Gaussian support, rather than scanning every sample per bin.
  const add = (price: number, factor: number) => {
    for (
      let i = Math.max(0, Math.ceil((price - 5 * bw - origin) / step));
      i <= Math.min(grid.length - 1, Math.floor((price + 5 * bw - origin) / step));
      i++
    ) {
      const z = (origin + i * step - price) / bw;
      grid[i] += factor * Math.exp(-0.5 * z * z);
    }
  };
  for (const b of bars) add(b.close, (1 - weight) / bars.length);
  for (const v of piv) add(v.price, weight / piv.length);
  const peaks = Array.from(grid.keys())
    .filter((i) => i > 0 && i < grid.length - 1 && grid[i] >= grid[i - 1] && grid[i] > grid[i + 1])
    .sort((a, b) => grid[b] - grid[a]);
  const out: KeyLevel[] = [];
  for (const i of peaks) {
    const price = origin + i * step,
      low = price - bw,
      high = price + bw;
    if (out.some((z) => low < z.high && high > z.low)) continue;
    let visits = 0,
      inside = false,
      closes = 0;
    for (const b of bars) {
      const hit = b.low <= high && b.high >= low;
      if (hit && !inside) visits++;
      inside = hit;
      if (b.close >= low && b.close <= high) closes++;
    }
    if (visits < p.minVisits) continue;
    const ps = piv.filter((v) => v.price >= low && v.price <= high);
    out.push({
      price,
      low,
      high,
      score: (100 * grid[i]) / grid[peaks[0]],
      visits,
      highs: ps.filter((v) => v.high).length,
      lows: ps.filter((v) => !v.high).length,
      density: closes / bars.length,
    });
    if (out.length >= p.maxLevels) break;
  }
  return out;
}
export interface ScenarioNode {
  id: string;
  parentId: string | null;
  label: string;
  description?: string;
  color: string;
  start: number;
  end: number;
  low: number;
  high: number;
}
export const scenarioStorageKey = "trading-journal:EURUSD:scenarios:v1";
export function parseTree(raw: string): ScenarioNode[] {
  const data = JSON.parse(raw);
  if (data.version !== 1 || !Array.isArray(data.nodes) || data.nodes.length > 500)
    throw Error("Invalid scenario tree");
  const nodes = data.nodes as ScenarioNode[],
    ids = new Map<string, ScenarioNode>();
  for (const n of nodes) {
    if (
      !n ||
      typeof n.id !== "string" ||
      !n.id ||
      ids.has(n.id) ||
      typeof n.label !== "string" ||
      (n.description !== undefined && typeof n.description !== "string") ||
      typeof n.color !== "string" ||
      !/^#[0-9a-f]{6}$/i.test(n.color) ||
      ![n.start, n.end, n.low, n.high].every(Number.isFinite) ||
      n.start >= n.end ||
      n.low >= n.high
    )
      throw Error("Invalid scenario node");
    ids.set(n.id, n);
  }
  for (const n of nodes) {
    const seen = new Set<string>();
    let p = n;
    while (true) {
      if (seen.has(p.id)) throw Error("Scenario cycle");
      seen.add(p.id);
      if (p.parentId === null) break;
      const parent = ids.get(p.parentId);
      if (!parent) throw Error("Missing parent");
      p = parent;
    }
  }
  return nodes;
}
export function deleteSubtree(nodes: ScenarioNode[], id: string) {
  const dead = new Set([id]);
  let size = 0;
  while (size !== dead.size) {
    size = dead.size;
    for (const n of nodes) if (n.parentId !== null && dead.has(n.parentId)) dead.add(n.id);
  }
  return nodes.filter((n) => !dead.has(n.id));
}
