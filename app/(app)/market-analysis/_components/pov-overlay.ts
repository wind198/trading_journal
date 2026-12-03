import type {
  ISeriesPrimitive,
  SeriesAttachedParameter,
  Time,
  ISeriesPrimitivePaneView,
  IPrimitivePaneRenderer,
} from "lightweight-charts";
import type { AnalysisView, ClusterResult, TrendResult, Bar } from "@/lib/market-analysis/pov";
export class PovOverlay implements ISeriesPrimitive<Time> {
  private host?: SeriesAttachedParameter<Time>;
  private mode: AnalysisView = "trend";
  private bars: readonly Bar[] = [];
  private cluster?: ClusterResult;
  private trend?: TrendResult;
  private opacity = 0.32;
  attached(p: SeriesAttachedParameter<Time>) {
    this.host = p;
  }
  detached() {
    this.host = undefined;
  }
  setData(bars: readonly Bar[], cluster: ClusterResult, trend: TrendResult, opacity: number) {
    this.bars = bars;
    this.cluster = cluster;
    this.trend = trend;
    this.opacity = opacity;
    this.host?.requestUpdate();
  }
  setVisible(mode: AnalysisView) {
    this.mode = mode;
    this.host?.requestUpdate();
  }
  paneViews(): readonly ISeriesPrimitivePaneView[] {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target) =>
        target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
          const h = this.host;
          if (!h) return;
          const ts = h.chart.timeScale(),
            range = ts.getVisibleLogicalRange();
          if (!range) return;
          const spacing = ts.options().barSpacing,
            price = (v: number | undefined | null) =>
              v == null ? null : h.series.priceToCoordinate(v);
          const x = (i: number) =>
            ts.timeToCoordinate(
              (Date.parse(this.bars[i].closeTime) /
                1000) as import("lightweight-charts").UTCTimestamp,
            );
          ctx.save();
          if (this.mode === "cluster") {
            for (const z of this.cluster?.clusters ?? []) {
              const x1 = x(z.startIndex),
                x2 = x(z.endIndex),
                y1 = price(z.upper),
                y2 = price(z.lower);
              if (x1 === null || x2 === null || y1 === null || y2 === null) continue;
              const left = Math.max(0, x1 - spacing / 2),
                right = Math.min(mediaSize.width, x2 + spacing / 2);
              if (right <= left) continue;
              ctx.fillStyle = z.direction > 0 ? "rgba(34,197,94,.16)" : "rgba(239,68,68,.16)";
              ctx.strokeStyle = z.direction > 0 ? "#22c55e" : "#ef4444";
              ctx.fillRect(left, y1, right - left, Math.max(1, y2 - y1));
              ctx.strokeRect(left, y1, right - left, Math.max(1, y2 - y1));
              for (const i of [z.startIndex, ...z.cont]) {
                const xx = x(i),
                  yy = price(z.direction > 0 ? this.bars[i].low : this.bars[i].high);
                if (xx === null || yy === null) continue;
                ctx.fillStyle =
                  i === z.startIndex ? "#60a5fa" : z.direction > 0 ? "#22c55e" : "#ef4444";
                ctx.beginPath();
                ctx.arc(xx, yy + z.direction * 7, 3, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          } else {
            const rows = this.trend?.rows ?? [];
            for (
              let i = Math.max(0, Math.floor(range.from) - 1);
              i <= Math.min(rows.length - 1, Math.ceil(range.to) + 1);
              i++
            ) {
              const r = rows[i],
                xx = x(i);
              if (xx === null) continue;
              const left = xx - spacing / 2;
              const line = (y: number, color: string, prev: number | null) => {
                ctx.strokeStyle = color;
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(left, prev ?? y);
                ctx.lineTo(left, y);
                ctx.lineTo(left + spacing, y);
                ctx.stroke();
              };
              if (r.regime === "up" || r.regime === "down") {
                const anchor = price(r.anchor);
                if (anchor === null) continue;
                for (const [key, valid, color, alpha] of [
                  ["kijun", "kijunIntact", "#60a5fa", 0.65],
                  ["fast", "fastIntact", "#fbbf24", 0.85],
                ] as const) {
                  const y = price(r[key]);
                  if (y === null) continue;
                  if (r[valid]) {
                    ctx.fillStyle = "rgba(34,197,94," + this.opacity * alpha + ")";
                    ctx.fillRect(left, Math.min(y, anchor), spacing, Math.abs(y - anchor));
                  }
                  line(y, color, rows[i - 1]?.regime === r.regime ? price(rows[i - 1][key]) : null);
                }
              } else if (r.regime === "choppy") {
                const hi = price(r.high),
                  mid = price(r.mid),
                  lo = price(r.low);
                if (hi === null || mid === null || lo === null) continue;
                ctx.fillStyle = "rgba(239,68,68," + this.opacity + ")";
                ctx.fillRect(left, hi, spacing, mid - hi);
                ctx.fillStyle = "rgba(34,197,94," + this.opacity + ")";
                ctx.fillRect(left, mid, spacing, lo - mid);
                line(
                  mid,
                  "#93c5fd",
                  rows[i - 1]?.regime === "choppy" ? price(rows[i - 1].mid) : null,
                );
              }
            }
          }
          ctx.restore();
        }),
    };
    return [{ zOrder: () => "bottom", renderer: () => renderer }];
  }
}
