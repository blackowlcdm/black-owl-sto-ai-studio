import assert from "node:assert/strict";
import test from "node:test";

import { createInternalVideoWorkerHandler } from "../../src/lib/generation/internal-video-worker-api";

const token = "test-only-token-with-more-than-thirty-two-characters";
function request(body: unknown, authorization = `Bearer ${token}`) {
  return new Request("https://studio.example/api/internal/video-worker", {
    method: "POST",
    headers: { authorization, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("internal worker endpoint requires a constant-time server token and validates the separate lane", async () => {
  let lane = "";
  const handler = createInternalVideoWorkerHandler({
    token: () => token,
    async run(value) { lane = value; return "idle"; },
  });
  assert.equal((await handler(request({ lane: "poll" }, "Bearer wrong"))).status, 401);
  assert.equal((await handler(request({ lane: "all" }))).status, 400);
  const response = await handler(request({ lane: "poll" }));
  assert.equal(response.status, 200);
  assert.equal(lane, "poll");
});

test("internal worker endpoint fails closed when its token is missing or too short", async () => {
  const handler = createInternalVideoWorkerHandler({ token: () => "short", async run() { return "idle"; } });
  assert.equal((await handler(request({ lane: "submit" }))).status, 401);
});

test("internal worker endpoint reports a scheduler-safe error when a worker tick fails", async () => {
  const handler = createInternalVideoWorkerHandler({ token: () => token, async run() { throw new Error("private details"); } });
  const response = await handler(request({ lane: "submit" }));
  assert.equal(response.status, 503);
  assert.equal(await response.text(), JSON.stringify({ error: "Video worker tick failed." }));
});
