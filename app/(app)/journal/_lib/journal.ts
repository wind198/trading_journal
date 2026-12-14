export const TIMEFRAMES = ["M1", "M3", "M5", "M15", "M30", "H1", "H4", "D1"] as const;
export const DIRECTIONS = ["BUY", "SELL"] as const;
export const SETUPS = { SUB_IMPULSE: "Sub-impulse", C_WAVE: "C wave (ABC)" } as const;
export const RESULTS = ["PENDING", "WIN", "LOSS", "BREAKEVEN", "SKIPPED"] as const;
export const CHECKS = {
  resistance: "Strong support/resistance tested",
  divergence: "Divergence visible",
  trigger: "Strong trigger visible",
  wave: "Clear wave structure",
  invalidation: "Clear invalidation level",
} as const;
export type Checklist = Record<keyof typeof CHECKS, boolean>;
export type Direction = (typeof DIRECTIONS)[number];
export type Setup = keyof typeof SETUPS;
export type Result = (typeof RESULTS)[number];
export type Plan = {
  id: string; timestamp: string; instrument: string; timeframe: (typeof TIMEFRAMES)[number];
  direction: Direction; setup_type: Setup; execution_checklist: Checklist; note: string | null;
};
export type Review = { result: Result; realized_r: number | null; followed_plan: boolean | null; review_note: string | null };
export type Entry = Plan & Review & { user_id: string; plan_snapshot_path: string | null; result_snapshot_path: string | null; revision: string; updated_at: string };
export type Slot = "plan" | "result";
export const emptyChecklist = (): Checklist => ({ resistance: false, divergence: false, trigger: false, wave: false, invalidation: false });
export const snapshotColumn = (slot: Slot) => slot === "plan" ? "plan_snapshot_path" : "result_snapshot_path";
export function localDay(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
export function localDateTime(date: Date) {
  return `${localDay(date)}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}:${String(date.getSeconds()).padStart(2, "0")}`;
}
export function dateBounds(from: string, to: string) {
  const start = from ? new Date(`${from}T00:00:00`) : null;
  const end = to ? new Date(`${to}T00:00:00`) : null;
  if ((start && !Number.isFinite(+start)) || (end && !Number.isFinite(+end)) || (start && end && start > end)) throw Error("Invalid date range");
  if (end) end.setDate(end.getDate() + 1);
  return { start: start?.toISOString(), end: end?.toISOString() };
}
export function parseR(value: string, result: Result) {
  if (!value.trim() || result === "PENDING" || result === "SKIPPED") return null;
  const number = Number(value);
  if (!Number.isFinite(number) || Math.abs(number) >= 1_000_000 || !/^[+-]?(?:\d+\.?\d{0,4}|\.\d{1,4})$/.test(value.trim())) throw Error("Enter a valid R value (up to 4 decimal places)");
  return number;
}
export function summarize(entries: Review[]) {
  const closed = entries.filter(e => ["WIN", "LOSS", "BREAKEVEN"].includes(e.result));
  const assessed = closed.filter(e => e.followed_plan !== null);
  const recorded = closed.filter(e => e.realized_r !== null);
  return {
    count: entries.length, closed: closed.length,
    winRate: closed.length ? closed.filter(e => e.result === "WIN").length / closed.length : null,
    netR: recorded.length ? recorded.reduce((sum, e) => sum + Number(e.realized_r), 0) : null,
    recordedR: recorded.length,
    adherence: assessed.length ? assessed.filter(e => e.followed_plan).length / assessed.length : null,
  };
}
