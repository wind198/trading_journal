// Ported from force_cluster_lab and trend_integrity_grace. Display only.
export interface Bar {
  open: number;
  high: number;
  low: number;
  close: number;
  closeTime: string;
}
export const clusterDefaults = {
  lookback: 96,
  percentile: 60,
  min_force_score: 80,
  bodyMultiplier: 2,
  scoreRetention: 0.7,
  bodyRetention: 0.5,
  progress: 0.25,
  initialWindow: 6,
  minWindow: 1,
  windowHalfLife: 8,
  maxAge: 24,
  pullback: 0.5,
  minPullback: 0.15,
  pullbackHalfLife: 12,
};
export const trendDefaults = {
  baseline: 52,
  window: 26,
  efficiency: 0.35,
  displacement: 2,
  minPhase: 5,
  rangeWindow: 26,
  kijunLength: 26,
  fastLength: 9,
  crossGraceBars: 5,
  opacity: 0.32,
};
export type ClusterConfig = typeof clusterDefaults;
export type TrendConfig = typeof trendDefaults;
export interface Cluster {
  startIndex: number;
  endIndex: number;
  last: number;
  direction: number;
  body: number;
  score: number;
  cont: number[];
  upper: number;
  lower: number;
  reason: string;
}
function quantile(a: number[], p: number) {
  a.sort((x, y) => x - y);
  const x = ((a.length - 1) * p) / 100,
    k = Math.floor(x);
  return a[k] + (x - k) * ((a[k + 1] ?? a[k]) - a[k]);
}
export function analyzeClusters(b: readonly Bar[], c: ClusterConfig) {
  const bodies = b.map((x) => Math.abs(x.close - x.open)),
    ranges = b.map((x) => x.high - x.low),
    scores = b.map(() => 0),
    valid = b.map(() => false),
    eligible = b.map(() => false),
    clusters: Cluster[] = [],
    rejected: Cluster[] = [];
  let a: Cluster | null = null;
  function finish(reason: string) {
    if (a) {
      a.reason = reason;
      (a.cont.length ? clusters : rejected).push(a);
      a = null;
    }
  }
  for (let i = 0; i < b.length; i++) {
    const x = b[i],
      body = bodies[i],
      range = ranges[i],
      d = Math.sign(x.close - x.open);
    if (i >= c.lookback && range > 0 && d) {
      const prior = bodies.slice(i - c.lookback, i),
        bf = quantile(prior.slice(), c.percentile),
        rf = quantile(ranges.slice(i - c.lookback, i), c.percentile),
        median = quantile(prior, 50);
      if (bf > 0 && rf > 0) {
        valid[i] = true;
        const dc = d > 0 ? (x.close - x.low) / range : 1 - (x.close - x.low) / range;
        scores[i] = Math.max(
          0,
          Math.min(
            100,
            100 *
              (0.3 * Math.min(1, body / bf / 2.5) +
                0.25 * Math.min(1, range / rf / 2.5) +
                0.3 * Math.min(1, body / range / 0.85) +
                0.15 * dc),
          ),
        );
        eligible[i] =
          scores[i] >= c.min_force_score && median > 0 && body >= median * c.bodyMultiplier;
      }
    }
    const value = scores[i];
    if (a) {
      const age = i - a.startIndex,
        wait = Math.max(
          1,
          Math.min(
            c.initialWindow,
            Math.max(c.minWindow, Math.ceil(c.initialWindow * 2 ** (-age / c.windowHalfLife))),
          ),
        ),
        deadline = Math.min(a.last + wait, a.startIndex + c.maxAge - 1),
        tol = Math.min(
          c.pullback,
          Math.max(c.minPullback, c.pullback * 2 ** (-age / c.pullbackHalfLife)),
        ),
        pull = (a.direction * (b[a.last].close - x.close)) / a.body,
        progress = (a.direction * (x.close - b[a.last].close)) / a.body;
      const qualifies =
        valid[i] &&
        d === a.direction &&
        value / a.score >= c.scoreRetention &&
        body / a.body >= c.bodyRetention &&
        progress >= c.progress;
      if (age >= c.maxAge || i > deadline) finish("expiry");
      else if (pull > tol) finish("pullback");
      else if (qualifies) {
        a.last = i;
        a.endIndex = i;
        a.cont.push(i);
        for (let j = a.startIndex; j <= i; j++) {
          a.upper = Math.max(a.upper, b[j].high);
          a.lower = Math.min(a.lower, b[j].low);
        }
      } else if (i === deadline) finish("expiry");
    }
    if (!a && eligible[i] && d)
      a = {
        startIndex: i,
        endIndex: i,
        last: i,
        direction: d,
        body,
        score: value,
        cont: [],
        upper: x.high,
        lower: x.low,
        reason: "",
      };
  }
  finish("sample end");
  return { clusters, rejected, scores, valid, eligible };
}
export type Regime = "up" | "down" | "choppy" | "warmup";
export interface TrendRow {
  regime: Regime;
  raw: Regime;
  er: number | null;
  disp: number | null;
  baseline: number | null;
  mid: number | null;
  high?: number;
  low?: number;
  anchor?: number;
  kijun?: number | null;
  fast?: number | null;
  kijunIntact?: boolean;
  fastIntact?: boolean;
}
export function analyzeTrend(data: readonly Bar[], values: TrendConfig) {
  const n = values.window,
    raw: TrendRow[] = [],
    diffs: number[] = [],
    trs: number[] = [];
  let path = 0,
    atr = 0;
  function range(i: number, n: number) {
    if (i < n - 1) return null;
    let high = -Infinity,
      low = Infinity;
    for (let j = i - n + 1; j <= i; j++) {
      high = Math.max(high, data[j].high);
      low = Math.min(low, data[j].low);
    }
    return { high, low, mid: (high + low) / 2 };
  }
  for (let i = 0; i < data.length; i++) {
    const x = data[i],
      close = x.close,
      d = i ? Math.abs(close - data[i - 1].close) : 0,
      tr = i
        ? Math.max(
            x.high - x.low,
            Math.abs(x.high - data[i - 1].close),
            Math.abs(x.low - data[i - 1].close),
          )
        : x.high - x.low;
    diffs.push(d);
    trs.push(tr);
    path += d;
    atr += tr;
    if (i >= n) {
      path -= diffs[i - n];
      atr -= trs[i - n];
    }
    const baseline = range(i, values.baseline)?.mid ?? null;
    let regime: Regime = "warmup",
      er: number | null = null,
      disp: number | null = null;
    if (i >= n && baseline !== null) {
      const delta = close - data[i - n].close;
      er = path > 1e-14 ? Math.abs(delta) / path : null;
      disp = atr > 1e-14 ? delta / (atr / n) : null;
      regime =
        er !== null &&
        disp !== null &&
        er >= values.efficiency &&
        Math.abs(disp) >= values.displacement &&
        ((delta > 0 && close > baseline) || (delta < 0 && close < baseline))
          ? delta > 0
            ? "up"
            : "down"
          : "choppy";
    }
    raw.push({ regime, raw: regime, er, disp, baseline, mid: null });
  }
  const runs: { label: Regime; n: number }[] = [];
  for (const r of raw) {
    const last = runs[runs.length - 1];
    if (last?.label === r.regime) last.n++;
    else runs.push({ label: r.regime, n: 1 });
  }
  const rawPhases = runs.length;
  while (true) {
    let i = -1;
    for (let j = 1; j < runs.length - 1; j++) {
      if ([runs[j - 1], runs[j], runs[j + 1]].some((r) => r.label === "warmup")) continue;
      if (runs[j].n < values.minPhase && (i < 0 || runs[j].n < runs[i].n)) i = j;
    }
    if (i < 0) break;
    const [a, b, c] = runs.slice(i - 1, i + 2);
    if (a.label === c.label) runs.splice(i - 1, 3, { label: a.label, n: a.n + b.n + c.n });
    else {
      (a.n >= c.n ? a : c).n += b.n;
      runs.splice(i, 1);
    }
  }
  let k = 0,
    anchor = 0,
    ki = false,
    fa = false,
    phaseStart = 0;
  const rows = runs.flatMap((r) =>
    Array.from({ length: r.n }, () => {
      const i = k++;
      return { ...raw[i], regime: r.label, ...(range(i, values.rangeWindow) ?? {}) };
    }),
  );
  const result = rows.map((r, i): TrendRow => {
    if (r.regime !== "up" && r.regime !== "down") return r;
    const kijun = range(i, values.kijunLength)?.mid ?? null,
      fast = range(i, values.fastLength)?.mid ?? null;
    if (!i || rows[i - 1].regime !== r.regime) {
      anchor = data[i].open;
      ki = true;
      fa = true;
      phaseStart = i;
    }
    const respects = (line: number | null) =>
      line === null || (r.regime === "up" ? data[i].close >= line : data[i].close <= line);
    if (i - phaseStart >= values.crossGraceBars) {
      ki = ki && respects(kijun);
      fa = fa && respects(fast);
    }
    return { ...r, anchor, kijun, fast, kijunIntact: ki, fastIntact: fa };
  });
  const counts = { up: 0, down: 0, choppy: 0, warmup: 0 };
  result.forEach((r) => counts[r.regime]++);
  return {
    rows: result,
    counts,
    rawPhases,
    phases: result.filter((r, i) => !i || r.regime !== result[i - 1].regime).length,
  };
}
export type ClusterResult = ReturnType<typeof analyzeClusters>;
export type TrendResult = ReturnType<typeof analyzeTrend>;
export type AnalysisView = "trend" | "cluster";
export interface PovConfig {
  trend: TrendConfig;
  cluster: ClusterConfig;
}
export const defaultPov = (): PovConfig => ({
  trend: { ...trendDefaults },
  cluster: { ...clusterDefaults },
});
