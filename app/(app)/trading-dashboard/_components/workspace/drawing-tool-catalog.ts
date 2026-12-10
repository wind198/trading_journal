import type { ComponentType, SVGProps } from "react";
import type { LucideIcon } from "lucide-react";
import {
  TrendingUp,
  Type,
  Ruler,
  ArrowUp,
  ArrowDown,
  ArrowUpRight,
  ArrowDownRight,
  ChevronUp,
  ChevronDown,
  TrendingDown,
} from "lucide-react";
import {
  CHART_ICON_DEFINITIONS,
  isChartIconKind,
  resolveChartIconVariant,
} from "../../_lib/chart/chart-icons";
import type { FavoriteToolId } from "../../_lib/workspace/favorite-tools";
import {
  ParallelChannelIcon,
  TrendlineIcon,
  RectangleIcon,
  FibonacciRangeIcon,
  FibonacciExtensionIcon,
  WarningCircleIcon,
  PolylineArrowIcon,
} from "./drawing-tool-icons";

export type DrawingToolDefinition = {
  tool: FavoriteToolId;
  label: string;
  icon: LucideIcon | ComponentType<SVGProps<SVGSVGElement>>;
};

export const TOOLS = [
  { tool: "parallel_channel", label: "Parallel price channel", icon: ParallelChannelIcon },
  { tool: "trendline", label: "Trend line", icon: TrendlineIcon },
  { tool: "rectangle", label: "Rectangle", icon: RectangleIcon },
  { tool: "fibonacci_range", label: "Fibonacci range", icon: FibonacciRangeIcon },
  { tool: "fibonacci_range_extension", label: "Fibonacci extension", icon: FibonacciExtensionIcon },
  { tool: "warning_circle", label: "Warning circle", icon: WarningCircleIcon },
  { tool: "polyline_arrow", label: "Polyline arrow", icon: PolylineArrowIcon },
  { tool: "text_anchor", label: "Text anchor", icon: Type },
] as const satisfies readonly DrawingToolDefinition[];

export const MARKER_TOOLS = CHART_ICON_DEFINITIONS.map((def) => ({
  tool: def.kind as Exclude<FavoriteToolId, "measure">,
  label: def.label,
  icon:
    def.family === "strong_push"
      ? def.direction === "up"
        ? ArrowUp
        : ArrowDown
      : def.family === "weakening_trend"
        ? def.direction === "up"
          ? TrendingUp
          : TrendingDown
        : def.family === "weak_reaction"
          ? def.direction === "up"
            ? ChevronUp
            : ChevronDown
          : def.direction === "up"
            ? ArrowUpRight
            : ArrowDownRight,
}));

export const FAVORITE_TOOL_CATALOG = [
  ...TOOLS,
  { tool: "measure" as const, label: "Measure", icon: Ruler },
  ...MARKER_TOOLS,
];

export function getDrawingToolDefinition(tool: string): DrawingToolDefinition | undefined {
  const definition = FAVORITE_TOOL_CATALOG.find((item) => item.tool === tool);
  if (definition || !isChartIconKind(tool)) return definition;
  // Legacy marker IDs resolve to their existing directional variant.
  const { family, direction } = resolveChartIconVariant(tool);
  return FAVORITE_TOOL_CATALOG.find((item) => item.tool === `icon_${family}_${direction}`);
}
