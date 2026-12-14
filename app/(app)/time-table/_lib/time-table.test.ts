import assert from "node:assert/strict";
import test from "node:test";
import {
  parseState,
  removeTable,
  saveTable,
  sortedItems,
  validItem,
  validName,
  type Item,
} from "./time-table";

const item: Item = {
  id: "market",
  day: "Every day",
  start: "06:00",
  end: "06:30",
  title: "Market preparation",
  notes: "",
};
const trading = { id: "trading", name: "Trading Day", items: [item] };
const working = { id: "working", name: "Working Day", items: [] };
const empty = parseState(null);

test("creates, renames and updates isolated timetables", () => {
  const first = saveTable(empty, trading);
  assert.deepEqual(first, { version: 1, activeId: trading.id, tables: [trading] });
  const second = saveTable(first, working);
  assert.deepEqual(second, { version: 1, activeId: working.id, tables: [trading, working] });

  const renamed = saveTable(second, { ...trading, name: "Trading" });
  assert.equal(renamed.activeId, working.id);
  assert.deepEqual(renamed.tables[0], { ...trading, name: "Trading" });
  const updatedItem = { ...item, title: "Market review" };
  const updated = saveTable(renamed, { ...renamed.tables[0], items: [updatedItem] });
  assert.deepEqual(updated.tables[0].items, [updatedItem]);
  assert.equal(updated.tables[1], working);
  assert.deepEqual(second.tables[0], trading);
});

test("deletes active, inactive and final timetables", () => {
  const state = saveTable(saveTable(empty, trading), working);
  assert.deepEqual(removeTable(state, working.id), saveTable(empty, trading));
  assert.deepEqual(removeTable(state, trading.id), saveTable(empty, working));
  assert.deepEqual(removeTable(removeTable(state, trading.id), working.id), empty);
});

test("validates recurrence, time intervals and text limits", () => {
  assert.ok(validItem(item));
  assert.ok(validItem({ ...item, start: "00:00", end: "23:59" }));
  for (const invalid of [
    { title: " " },
    { title: "x".repeat(161) },
    { notes: "x".repeat(2001) },
    { day: "Weekdays" },
    { start: item.end },
    { start: "23:00" },
    { start: "6:00" },
    { start: "05:60" },
    { end: "24:00" },
    { id: "" },
  ])
    assert.equal(validItem({ ...item, ...invalid }), false, JSON.stringify(invalid));
  assert.ok(validName("x".repeat(100)));
  assert.equal(validName("x".repeat(101)), false);
  assert.equal(validName("  "), false);
});

test("sorts by recurrence and start time without mutating stored order", () => {
  const later = { ...item, id: "later", start: "07:00", end: "08:00" };
  const monday = { ...item, id: "mon", day: "Monday" } as const;
  const sunday = { ...item, id: "sun", day: "Sunday" } as const;
  const items = [sunday, later, monday, item];
  assert.deepEqual(sortedItems(items), [item, later, monday, sunday]);
  assert.deepEqual(items, [sunday, later, monday, item]);
});

test("restores valid snapshots and rejects invalid storage", () => {
  const state = saveTable(saveTable(empty, trading), working);
  assert.deepEqual(parseState(null), { version: 1, activeId: null, tables: [] });
  assert.deepEqual(parseState(JSON.stringify(state)), state);
  assert.throws(() => parseState("{"));
  for (const invalid of [
    null,
    {},
    { ...state, version: 2 },
    { ...state, tables: {} },
    { ...state, tables: [trading, trading] },
    { ...state, tables: [working, { ...trading, items: [item, item] }] },
    { ...state, tables: [working, { ...trading, items: [null] }] },
    { ...state, tables: [working, { ...trading, name: " " }] },
    { ...state, activeId: "missing" },
    { ...state, activeId: null },
    { ...empty, activeId: trading.id },
  ])
    assert.throws(() => parseState(JSON.stringify(invalid)), JSON.stringify(invalid));
});
