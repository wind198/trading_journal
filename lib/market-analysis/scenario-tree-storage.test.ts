import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { openCloudScenarioTree, ScenarioConflict } from "./scenario-tree-storage";

test("cloud tree round trips, retries lost responses and rejects stale writes", async () => {
  const userId = "test-user";
  const nodes = [
    {
      id: "root",
      parentId: null,
      label: "Root",
      description: "Watch the retest.",
      color: "#60a5fa",
      start: 100,
      end: 200,
      low: 1,
      high: 2,
    },
  ];
  const connection = () =>
    createClient("https://scenario-fixture.invalid", "fixture-key", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: respond },
    });

  let row: { tree: { version: number; nodes: typeof nodes }; revision: string } | null = null;
  let loseResponse = false;
  async function respond(input: RequestInfo | URL, init?: RequestInit) {
    const url = new URL(input.toString());
    assert.equal(url.pathname, "/rest/v1/scenario_trees");
    const method = init?.method ?? "GET";
    const json = (value: unknown, status = 200) => Response.json(value, { status });
    if (method !== "POST") assert.equal(url.searchParams.get("user_id"), "eq." + userId);
    if (method === "GET") return json(row ? [row] : []);

    const body = JSON.parse(String(init?.body));
    if (method === "POST") {
      assert.equal(body.user_id, userId);
      if (row) return json({ code: "23505", message: "Duplicate key" }, 409);
    } else {
      assert.equal(method, "PATCH");
      if (url.searchParams.get("revision") !== "eq." + row?.revision) return json([]);
    }
    row = { tree: body.tree, revision: body.revision };
    if (loseResponse) {
      loseResponse = false;
      return json({ code: "response-lost", message: "Response lost" }, 500);
    }
    return method === "POST"
      ? json({ revision: row.revision })
      : json([{ revision: row.revision }]);
  }

  const first = await openCloudScenarioTree(connection(), userId);
  const stale = await openCloudScenarioTree(connection(), userId);
  assert.deepEqual(first.nodes, []);
  loseResponse = true;
  await assert.rejects(first.save(nodes));
  await first.save(nodes);
  await assert.rejects(stale.save(nodes), ScenarioConflict);
  const second = await openCloudScenarioTree(connection(), userId);
  assert.deepEqual(second.nodes, nodes);
  await first.save([]);
  await assert.rejects(second.save(nodes), ScenarioConflict);
  assert.deepEqual((await openCloudScenarioTree(connection(), userId)).nodes, []);
});
