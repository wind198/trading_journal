export const DAYS = [
  "Every day",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export const STORAGE_KEY = "trading-journal:time-tables:v1";
export const NAME_LIMIT = 100;
export const TITLE_LIMIT = 160;
export const NOTES_LIMIT = 2000;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export type Day = (typeof DAYS)[number];
export type Item = {
  id: string;
  day: Day;
  start: string;
  end: string;
  title: string;
  notes: string;
};
export type TimeTable = { id: string; name: string; items: Item[] };
export type State = { version: 1; activeId: string | null; tables: TimeTable[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validText(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= limit;
}

export function validName(value: unknown): value is string {
  return validText(value, NAME_LIMIT);
}

export function itemError(item: Record<string, unknown>): string | undefined {
  if (!validText(item.title, TITLE_LIMIT)) return "Enter an activity name of 1–160 characters.";
  if (!DAYS.some((day) => day === item.day)) return "Select a recurrence day.";
  if (
    typeof item.start !== "string" ||
    typeof item.end !== "string" ||
    !TIME_PATTERN.test(item.start) ||
    !TIME_PATTERN.test(item.end)
  ) {
    return "Enter a valid start and end time.";
  }
  if (item.start >= item.end) return "End time must be later than start time.";
  if (typeof item.notes !== "string" || item.notes.length > NOTES_LIMIT) {
    return "Notes must be 2,000 characters or fewer.";
  }
}

export function validItem(item: unknown): item is Item {
  return isRecord(item) && hasId(item.id) && !itemError(item);
}

function uniqueIds(items: { id: string }[]): boolean {
  return new Set(items.map(({ id }) => id)).size === items.length;
}

function validTable(table: unknown): table is TimeTable {
  return (
    isRecord(table) &&
    hasId(table.id) &&
    validName(table.name) &&
    Array.isArray(table.items) &&
    table.items.every(validItem) &&
    uniqueIds(table.items)
  );
}

export function parseState(raw: string | null): State {
  if (raw === null) return { version: 1, activeId: null, tables: [] };

  const value: unknown = JSON.parse(raw);
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    !Array.isArray(value.tables) ||
    !value.tables.every(validTable) ||
    !uniqueIds(value.tables)
  ) {
    throw new Error("Invalid timetable data");
  }

  const { tables, activeId } = value;
  if (
    (typeof activeId === "string" && tables.some((table) => table.id === activeId)) ||
    (activeId === null && tables.length === 0)
  ) {
    return { version: 1, activeId, tables };
  }
  throw new Error("Invalid selected timetable");
}

export function saveTable(state: State, table: TimeTable): State {
  const exists = state.tables.some(({ id }) => id === table.id);
  return {
    ...state,
    activeId: exists ? state.activeId : table.id,
    tables: exists
      ? state.tables.map((entry) => (entry.id === table.id ? table : entry))
      : [...state.tables, table],
  };
}

export function removeTable(state: State, id: string): State {
  const tables = state.tables.filter((table) => table.id !== id);
  return {
    ...state,
    tables,
    activeId: state.activeId === id ? (tables[0]?.id ?? null) : state.activeId,
  };
}

export function sortedItems(items: Item[]): Item[] {
  return [...items].sort(
    (a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || a.start.localeCompare(b.start),
  );
}
