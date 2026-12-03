import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { defaultChartLayout } from "../../app/(app)/trading-dashboard/_lib/chart/chart-default-layout";
import {
  analyzeClusters,
  analyzeTrend,
  clusterDefaults,
  trendDefaults,
  defaultPov,
  type Bar,
} from "./pov";
function bars(moves: number[]): Bar[] {
  let close = 100;
  return moves.map((move, i) => {
    const open = close;
    close += move;
    return {
      open,
      close,
      high: Math.max(open, close) + 0.1,
      low: Math.min(open, close) - 0.1,
      closeTime: new Date(i * 180000).toISOString(),
    };
  });
}
const c = {
  ...clusterDefaults,
  lookback: 5,
  min_force_score: 70,
  bodyMultiplier: 2,
  initialWindow: 5,
};
test("small candles cannot renew a trigger; strong continuation confirms it", () => {
  const r = analyzeClusters(bars([1, -1, 1, -1, 1, 10, 1, 1, 8]), c);
  assert.equal(r.clusters.length, 1);
  assert.deepEqual(r.clusters[0].cont, [8]);
  assert.equal(r.clusters[0].startIndex, 5);
  assert.equal(r.clusters[0].endIndex, 8);
});
test("expiry allows independent new triggers and excludes trailing wait", () => {
  const r = analyzeClusters(bars([1, -1, 1, -1, 1, 10, 8, 1, 1, 1, 1, 1, 20, 18]), {
    ...c,
    maxAge: 4,
  });
  assert.equal(r.clusters.length, 2);
  assert.equal(r.clusters[0].endIndex, 6);
  assert.equal(r.clusters[1].startIndex, 12);
});
test("trend output covers each candle and grace preserves early phase integrity", () => {
  const b = bars(Array(80).fill(1));
  const r = analyzeTrend(b, trendDefaults);
  assert.equal(r.rows.length, b.length);
  assert.equal(r.counts.warmup, 51);
  assert.equal(r.counts.up, 29);
  assert.equal(r.rows[51].kijunIntact, true);
});
test("PoV configurations do not share mutable defaults", () => {
  const a = defaultPov(),
    b = defaultPov();
  a.cluster.lookback = 10;
  assert.equal(b.cluster.lookback, 96);
});
test("chart initialization and trade line effects do not depend on selected PoV", () => {
  const source = readFileSync("app/(app)/market-analysis/_components/analysis-chart.tsx", "utf8");
  assert.match(
    source,
    /chart\.remove\(\) \}\s*\n\s*\}, \[data,timeframe,liveVolume,registerMidpoint,resetViewport\]\)/,
  );
  assert.match(source, /povRef\.current\?\.setVisible\(view\)/);
  assert.match(source, /chart\.subscribeClick\(click\)/);
  assert.match(source, /setPointerCapture\(e\.pointerId\)/);
});

test("analysis viewport reuses dashboard layout for initial and explicit reset", () => {
  assert.deepEqual(defaultChartLayout(1000), {
    logicalRange: { from: 800, to: 999 },
    scaleMargins: { top: 0.1, bottom: 0.1 },
  });
  assert.deepEqual(defaultChartLayout(50).logicalRange, { from: 0, to: 49 });
  const source = readFileSync("app/(app)/market-analysis/_components/analysis-chart.tsx", "utf8");
  assert.match(source, /defaultChartLayout\(bars.length\)/);
  assert.match(source, /setVisibleLogicalRange\(layout.logicalRange\)/);
  assert.doesNotMatch(source, /fitContent\(/);
  assert.match(source, /\[resetLayoutEpoch,resetViewport\]/);
  const workspace = readFileSync(
    "app/(app)/market-analysis/_components/market-analysis-workspace.tsx",
    "utf8",
  );
  assert.match(workspace, /resetLayoutEpoch=\{resetLayoutEpoch\}/);
});
