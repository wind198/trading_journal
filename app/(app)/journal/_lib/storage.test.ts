import assert from "node:assert/strict";
import test from "node:test";
import { Conflict, journalStorage } from "./storage";
import { emptyChecklist, type Entry, type Plan } from "./journal";

function fixture() {
  const user = "user-a";
  const plan: Plan = { id: "entry-a", timestamp: "2026-12-15T01:00:00.000Z", instrument: "EURUSD", timeframe: "M3", direction: "BUY", setup_type: "SUB_IMPULSE", execution_checklist: emptyChecklist(), note: null };
  let row: Entry | null = null;
  let loseInsert = false;
  let loseUpdate = false;
  let failCleanup = false;
  const objects = new Set<string>();
  const bucket = {
    async upload(path: string) { assert.ok(path.startsWith(`${user}/${plan.id}/`)); assert.ok(!objects.has(path)); objects.add(path); return { error: null }; },
    async remove(paths: string[]) { if (failCleanup) return { error: Error("storage unavailable") }; paths.forEach(p => objects.delete(p)); return { error: null }; },
    async createSignedUrl(path: string, ttl: number) { assert.equal(ttl, 900); assert.ok(objects.has(path)); return { data: { signedUrl: "https://example.test/private" }, error: null }; },
  };
  const client = { storage: { from(name: string) { assert.equal(name, "trading-journal-snapshots"); return bucket; } }, from(name: string) {
    assert.equal(name, "trading_journal_entries");
    let mode = "read"; let payload: Partial<Entry> = {}; const filters = new Map<string, string>();
    async function execute() {
      if (mode === "insert") {
        assert.equal(payload.user_id, user);
        if (row) return { data: null, error: { code: "23505" } };
        row = { ...plan, user_id: user, result: "PENDING", realized_r: null, followed_plan: null, review_note: null, plan_snapshot_path: null, result_snapshot_path: null, revision: crypto.randomUUID(), updated_at: plan.timestamp, ...payload };
        if (loseInsert) { loseInsert = false; return { data: null, error: Error("lost response") }; }
        return { data: structuredClone(row), error: null };
      }
      assert.equal(filters.get("user_id"), user);
      if (!row || filters.get("id") !== row.id) return { data: null, error: null };
      if (mode === "read") return { data: structuredClone(row), error: null };
      if (filters.get("revision") !== row.revision) return { data: null, error: null };
      if (mode === "delete") { const id = row.id; row = null; return { data: { id }, error: null }; }
      row = { ...row, ...payload };
      if (loseUpdate) { loseUpdate = false; return { data: null, error: Error("lost response") }; }
      return { data: structuredClone(row), error: null };
    }
    const builder = { select: () => builder, eq(key: string, value: string) { filters.set(key, value); return builder; }, insert(value: Partial<Entry>) { mode = "insert"; payload = value; return builder; }, update(value: Partial<Entry>) { mode = "update"; payload = value; return builder; }, delete() { mode = "delete"; return builder; }, single: execute, maybeSingle: execute };
    return builder;
  } } as unknown as Parameters<typeof journalStorage>[0];
  return { plan, storage: journalStorage(client, user), objects, current: () => row, loseInsert: () => { loseInsert = true; }, loseUpdate: () => { loseUpdate = true; }, failCleanup: () => { failCleanup = true; } };
}
const image = new Blob(["image"], { type: "image/png" });

test("stable plan ID recovers from lost insert response and rejects stale reviews", async () => {
  const f = fixture(); f.loseInsert();
  const entry = await f.storage.create(f.plan);
  assert.equal((await f.storage.create(f.plan)).id, entry.id);
  f.loseUpdate();
  const review = { result: "WIN", realized_r: 2, followed_plan: true, review_note: null } as const;
  const updated = await f.storage.review(entry, review);
  assert.equal(updated.realized_r, 2);
  await assert.rejects(f.storage.review(entry, review), Conflict);
});
test("attachment replacement, stale conflict, removal and deletion keep current references valid", async () => {
  const f = fixture(); const entry = await f.storage.create(f.plan);
  const first = await f.storage.attach(entry, "plan", image);
  assert.ok(first.entry.plan_snapshot_path);
  assert.ok(f.objects.has(first.entry.plan_snapshot_path));
  await assert.rejects(f.storage.attach(entry, "result", image), Conflict);
  assert.equal(f.objects.size, 1);
  const second = await f.storage.attach(first.entry, "plan", image);
  assert.equal(f.objects.size, 1);
  assert.notEqual(second.entry.plan_snapshot_path, first.entry.plan_snapshot_path);
  assert.equal(await f.storage.signedUrl(second.entry.plan_snapshot_path!), "https://example.test/private");
  const removed = await f.storage.detach(second.entry, "plan");
  assert.equal(removed.entry.plan_snapshot_path, null);
  assert.equal(f.objects.size, 0);
  const withResult = await f.storage.attach(removed.entry, "result", image);
  assert.equal(await f.storage.remove(withResult.entry), "");
  assert.equal(f.current(), null);
  assert.equal(f.objects.size, 0);
});
test("failed cleanup does not undo committed attachment removal", async () => {
  const f = fixture(); const entry = await f.storage.create(f.plan);
  const attached = await f.storage.attach(entry, "result", image);
  f.failCleanup();
  const detached = await f.storage.detach(attached.entry, "result");
  assert.match(detached.warning, /cleanup failed/);
  assert.equal(detached.entry.result_snapshot_path, null);
  assert.equal(f.objects.size, 1);
});
