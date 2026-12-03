import type {
  AnalysisResult,
  EvidenceReference,
  MarketSnapshot,
  NumericalFeature,
  Timeframe,
} from "./contracts";
import { inspectLargerScales, SCALE_POLICY } from "./scales";
import { TIMEFRAME_SECONDS } from "./snapshot";
import { inspectChoppyRanges } from "./choppy";
import { forceSeries } from "./adapters";
import { observeForceDynamics, FORCE_DYNAMICS_POLICY } from "./force-dynamics";
import { analyzeFoundation } from "./foundation";
import config from "../../ai/trading_knowledge/config/indicators.json" with { type: "json" };
import { runNumericalTools } from "./tools";
import {
  classifyRegime,
  compareRegimes,
  EXPERIMENTAL_REGIME_POLICY,
  selectedTools,
} from "./regimes";

/** Experimental observation only. No order, risk clearance or price prediction. */
export function scanMarket(
  snapshot: MarketSnapshot,
  larger = { M3: inspectLargerScales(snapshot, "M3"), M15: inspectLargerScales(snapshot, "M15") },
) {
  const p = EXPERIMENTAL_REGIME_POLICY;
  const foundation = analyzeFoundation(snapshot);
  const numerical = runNumericalTools(snapshot, p.windows);
  const classify = (tf: Timeframe) => {
    const bars = snapshot.bars[tf],
      step = TIMEFRAME_SECONDS[tf] * 1000;
    const recent = bars.slice(-p.windows.range - 1);
    const stale =
      !bars.length || Date.parse(snapshot.asOf) - Date.parse(bars.at(-1)!.closeTime) >= step;
    const recentGap = recent.some(
      (b, i) => i > 0 && Date.parse(b.closeTime) - Date.parse(recent[i - 1].closeTime) !== step,
    );
    const c = classifyRegime(bars, foundation.timeframes[tf], p, stale || recentGap);
    return {
      ...c,
      dataQuality: stale
        ? "stale"
        : recentGap
          ? "recent_gap"
          : bars.length < p.windows.range + 1
            ? "warming_up"
            : "usable",
      choppy:
        c.regime === "choppy"
          ? inspectChoppyRanges(bars, foundation.timeframes[tf].atr.at(-1) ?? null, c.range)
          : null,
    };
  };
  const classifications = { M3: classify("M3"), M15: classify("M15") };
  const regimes = { M3: classifications.M3.regime, M15: classifications.M15.regime };
  const results: AnalysisResult[] = [];
  for (const tf of ["M3", "M15"] as const) {
    const c = classifications[tf],
      bars = snapshot.bars[tf];
    const selected = selectedTools(c.regime);
    results.push(
      ...numerical.results.filter((r) => r.timeframe === tf && selected.includes(r.toolId)),
    );
    const emit = (
      toolId: string,
      values: Record<string, [number | null, string, number]>,
      limitations: string[] = [],
    ) => {
      const evidence: EvidenceReference[] = bars.length
        ? [
            {
              id: snapshot.id + ":" + tf + ":" + toolId,
              snapshotId: snapshot.id,
              timeframe: tf,
              from: bars[0].closeTime,
              through: bars[bars.length - 1].closeTime,
              calculationId: toolId,
              calculationVersion: "1",
              configVersion: foundation.configVersion,
            },
          ]
        : [];
      const features: Record<string, NumericalFeature> = {};
      for (const [key, [value, unit, lookbackBars]] of Object.entries(values)) {
        features[key] = { value, unit, lookbackBars, evidenceIds: evidence.map((e) => e.id) };
      }
      results.push({
        toolId,
        version: "1",
        timeframe: tf,
        asOf: snapshot.asOf,
        status: Object.values(features).some((f) => f.value === null) ? "insufficient_data" : "ok",
        features,
        evidence,
        limitations: [...foundation.limitations, ...limitations],
      });
    };
    emit(
      "classify_market_regime",
      {
        adx: [c.metrics.adx, "score", config.adxDmi.period],
        efficiency: [c.metrics.efficiency, "ratio", config.efficiencyRatio.period],
        slopeAtr: [c.metrics.slopeAtr, "ATR/bar", config.regression.periods[0]],
        rSquared: [c.metrics.rSquared, "ratio", config.regression.periods[0]],
        diSpread: [c.metrics.diSpread, "score", config.adxDmi.period],
        bandwidthGrowth: [c.metrics.bandwidthGrowth, "ratio", p.windows.transition],
        atrGrowth: [c.metrics.atrGrowth, "ratio", p.windows.transition],
      },
      [
        c.reason,
        "Data quality: " + c.dataQuality,
        "Market state: " + c.state,
        "Boundary confidence: " + c.boundaryConfidence,
        "Experimental policy " + p.version,
      ],
    );
    results[results.length - 1] = {
      ...results[results.length - 1],
      status: c.regime === "unknown" || c.dataQuality !== "usable" ? "insufficient_data" : "ok",
    };
    for (const profile of [larger[tf].extended, larger[tf].structural]) {
      const q = profile.classification,
        r = q.range,
        f = profile.indicators;
      const toolId = "analyze_scale_" + profile.id;
      emit(
        toolId,
        {
          regime: [
            profile.quality === "usable"
              ? q.regime === "uptrend"
                ? 1
                : q.regime === "downtrend"
                  ? -1
                  : 0
              : null,
            "direction",
            profile.rangeWindow,
          ],
          adx: [q.metrics.adx, "score", profile.config.adxDmi.period],
          efficiency: [q.metrics.efficiency, "ratio", profile.config.efficiencyRatio.period],
          kijun: [f.ichimoku.kijun.at(-1) ?? null, "price", profile.config.ichimoku.kijun],
          atr: [f.atr.at(-1) ?? null, "price", profile.config.atr.period],
          upper: [r?.upper ?? null, "price", profile.rangeWindow],
          lower: [r?.lower ?? null, "price", profile.rangeWindow],
          validated: [r ? Number(r.validated) : null, "boolean", profile.rangeWindow],
        },
        [
          "Scale " + profile.multiplier + "x; " + profile.quality + "; " + q.reason,
          "Experimental independent profile; not a replacement for baseline.",
        ],
      );
      const last = results.at(-1)!;
      results[results.length - 1] = {
        ...last,
        status: profile.quality === "usable" ? last.status : "insufficient_data",
        evidence: last.evidence.map((e) => ({
          ...e,
          configVersion: SCALE_POLICY.version + " / " + foundation.configVersion,
        })),
      };
    }
    if (c.regime === "choppy") {
      const d = observeForceDynamics(
        bars,
        forceSeries(bars, tf),
        foundation.timeframes[tf].atr.at(-1) ?? null,
      );
      const values: Record<string, [number | null, string, number]> = {};
      for (const w of d.windows) {
        for (const key of [
          "bull",
          "bear",
          "pressure",
          "intensity",
          "bullPersistence",
          "bearPersistence",
          "coverage",
        ] as const)
          values[key + "_" + w.n] = [
            w[key],
            key === "bull" || key === "bear" || key === "intensity" ? "mean score" : "ratio",
            w.n,
          ];
      }
      Object.assign(values, {
        pressureChange: [d.pressureChange, "ratio", d.short.n * 2],
        bullChange: [d.bullChange, "mean score", d.short.n * 2],
        bearChange: [d.bearChange, "mean score", d.short.n * 2],
        intensityPercentile: [
          d.intensityPercentile,
          "ratio",
          FORCE_DYNAMICS_POLICY.intensityHistory,
        ],
        displacementAtr: [d.displacementAtr, "ATR", d.short.n],
        bullEfficiency: [d.bullEfficiency, "ATR per normalized force unit", d.short.n],
        bearEfficiency: [d.bearEfficiency, "ATR per normalized force unit", d.short.n],
      });
      emit("analyze_choppy_force_dynamics", values, [
        "Policy " + d.policyVersion + "; " + d.state,
        "Candle force proxy, not aggressive order flow; absorption is provisional.",
      ]);
    }
    if (selected.includes("analyze_range_structure")) {
      const r = c.range;
      emit(
        "analyze_range_structure",
        {
          upper: [r?.upper ?? null, "price", p.windows.range],
          lower: [r?.lower ?? null, "price", p.windows.range],
          upperTests: [r?.upperTests ?? null, "count", p.windows.range],
          lowerTests: [r?.lowerTests ?? null, "count", p.windows.range],
          widthAtr: [r?.widthAtr ?? null, "ATR", p.windows.range],
          validated: [r ? Number(r.validated) : null, "boolean", p.windows.range],
        },
        ["Boundary confidence: " + c.boundaryConfidence + "; not proof of future containment."],
      );
    }
    if (selected.includes("analyze_transition"))
      emit("analyze_transition", {
        bandwidthGrowth: [c.metrics.bandwidthGrowth, "ratio", p.windows.transition],
        atrGrowth: [c.metrics.atrGrowth, "ratio", p.windows.transition],
        outsideValidatedRange: [c.metrics.outside, "direction", p.windows.range],
        outsideObservedRange: [c.breakout, "direction", p.windows.range],
      });
  }
  const alignment = compareRegimes(regimes.M3, regimes.M15);
  const alignmentEvidence: EvidenceReference[] = (["M3", "M15"] as const).flatMap((tf) => {
    const bars = snapshot.bars[tf];
    return bars.length
      ? [
          {
            id: snapshot.id + ":" + tf + ":analyze_timeframe_alignment",
            snapshotId: snapshot.id,
            timeframe: tf,
            from: bars[0].closeTime,
            through: bars[bars.length - 1].closeTime,
            calculationId: "analyze_timeframe_alignment",
            calculationVersion: "1",
            configVersion: foundation.configVersion,
          },
        ]
      : [];
  });
  results.push({
    toolId: "analyze_timeframe_alignment",
    version: "1",
    timeframe: "multi",
    asOf: snapshot.asOf,
    status: alignment === "unknown" || alignment === "transition" ? "insufficient_data" : "ok",
    features: {
      agreement: {
        value:
          alignment === "aligned"
            ? 1
            : alignment === "opposed"
              ? -1
              : alignment === "mixed"
                ? 0
                : null,
        unit: "direction agreement",
        lookbackBars: 0,
        evidenceIds: alignmentEvidence.map((e) => e.id),
      },
    },
    evidence: alignmentEvidence,
    limitations: [
      "Timeframe disagreement does not establish reversal; transition has no directional agreement score.",
    ],
  });
  const summarize = (tf: Timeframe) =>
    Object.fromEntries(
      Object.entries(larger[tf]).map(([id, { indicators, ...summary }]) => [id, summary]),
    ) as Record<
      "extended" | "structural",
      Omit<ReturnType<typeof inspectLargerScales>["extended"], "indicators">
    >;
  return {
    scales: { M3: summarize("M3"), M15: summarize("M15") },
    scalePolicyVersion: SCALE_POLICY.version,
    snapshotId: snapshot.id,
    asOf: snapshot.asOf,
    configVersion: foundation.configVersion,
    policy: p,
    status: "experimental" as const,
    regimes,
    classifications,
    alignment,
    results,
    limitations: [
      ...foundation.limitations,
      "Experimental thresholds; not calibrated or a trading clearance.",
    ],
  };
}
