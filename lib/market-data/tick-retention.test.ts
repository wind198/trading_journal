import assert from "node:assert/strict";
import test from "node:test";
import { isTickHistoryExpired, requireTickResponse, retryTickQuery } from "./tick-retention";
test("expired tick history is explicit and not retried", async () => {
  await assert.rejects(requireTickResponse(Response.json({ code: "TICK_HISTORY_EXPIRED" }, { status: 422 })), (error) => isTickHistoryExpired(error) && !retryTickQuery(0, error));
});
test("ordinary failures remain retryable once", async () => {
  await assert.rejects(requireTickResponse(new Response(null, { status: 503 })), (error) => retryTickQuery(0, error) && !retryTickQuery(1, error));
  await requireTickResponse(new Response(null, { status: 200 }));
});
