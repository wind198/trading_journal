import assert from "node:assert/strict";
import test from "node:test";
import { openCloudTimeTable, TimeTableConflict } from "./cloud-storage";
import { parseState, saveTable, type State } from "./time-table";

test("cloud persistence imports, reloads, retries and rejects stale writes", async () => {
  type Row = { user_id: string; state: State; revision: string };
  let row: Row | null = null;
  let loseResponse = false;
  const client = () => ({
    auth: { getUser: async () => ({ data: { user: { id: "user-a" } }, error: null }) },
    from(name: string) {
      assert.equal(name, "time_tables");
      let mode = "read";
      let payload: Row;
      const filters = new Map<string, string>();
      const execute = async () => {
        if (mode !== "insert") assert.equal(filters.get("user_id"), "user-a");
        if (mode === "read") return { data: row, error: null };
        if (mode === "insert" && row) return { data: null, error: { code: "23505" } };
        if (mode === "update" && filters.get("revision") !== row?.revision) return { data: null, error: null };
        if (mode === "insert") assert.equal(payload.user_id, "user-a");
        row = { ...payload, user_id: "user-a" };
        if (loseResponse) {
          loseResponse = false;
          return { data: null, error: { code: "lost" } };
        }
        return { data: { revision: row.revision }, error: null };
      };
      const builder = {
        select: () => builder,
        eq(key: string, value: string) { filters.set(key, value); return builder; },
        insert(value: Row) { mode = "insert"; payload = value; return builder; },
        update(value: Row) { mode = "update"; payload = value; return builder; },
        maybeSingle: execute,
        single: execute,
      };
      return builder;
    },
  }) as unknown as Parameters<typeof openCloudTimeTable>[0];
  const empty = parseState(null);
  const populated = saveTable(empty, { id: "work", name: "Work", items: [] });
  const first = await openCloudTimeTable(client());
  const stale = await openCloudTimeTable(client());
  assert.equal(first.exists, false);
  assert.deepEqual(first.state, empty);
  loseResponse = true;
  await assert.rejects(first.save(populated));
  await first.save(populated);
  await assert.rejects(stale.save(populated), TimeTableConflict);
  const second = await openCloudTimeTable(client());
  assert.equal(second.exists, true);
  assert.deepEqual(second.state, populated);
  await first.save(empty);
  await assert.rejects(second.save(populated), TimeTableConflict);
  const last = await openCloudTimeTable(client());
  assert.equal(last.exists, true);
  assert.deepEqual(last.state, empty);
});

test("requires authenticated user before accessing storage", async () => {
  const client = { auth: { getUser: async () => ({ data: { user: null }, error: null }) } } as unknown as Parameters<typeof openCloudTimeTable>[0];
  await assert.rejects(openCloudTimeTable(client), /Sign in/);
});
