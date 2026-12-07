import assert from "node:assert/strict";
import test from "node:test";

import { Webhook } from "standardwebhooks";
import { createHiggsfieldWebhookHandler } from "../../src/lib/generation/higgsfield-webhook-api";

const secret = `whsec_${Buffer.from("test-only-secret-for-webhook-signatures").toString("base64")}`;
const eventId = "evt_1234567890";
const requestId = "123e4567-e89b-42d3-a456-426614174000";

function signedRequest(payload: unknown, options: { secret?: string; timestamp?: Date; raw?: string } = {}) {
  const body = options.raw ?? JSON.stringify(payload);
  const timestamp = options.timestamp ?? new Date();
  const id = eventId;
  const signature = new Webhook(options.secret ?? secret).sign(id, timestamp, body);
  return new Request("https://studio.example/api/webhooks/higgsfield", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "webhook-id": id,
      "webhook-timestamp": String(Math.floor(timestamp.getTime() / 1000)),
      "webhook-signature": signature,
      "content-length": String(Buffer.byteLength(body)),
    },
    body,
  });
}

const completedPayload = {
  request_id: requestId,
  status: "completed",
  error: null,
  expires_at: "2026-12-15T00:00:00.000Z",
  payload: { video: { url: "https://cdn.example.com/video.mp4", content_type: "video/mp4" } },
};

test("Higgsfield webhook verifies raw signatures, persists a minimal receipt, and accepts duplicates", async () => {
  const accepted: unknown[] = [];
  const handler = createHiggsfieldWebhookHandler({
    secrets: [secret],
    async recordEvent(event) { accepted.push(event); return true; },
  });
  const request = signedRequest(completedPayload);
  const first = await handler(request);
  const second = await handler(signedRequest(completedPayload));
  assert.equal(first.status, 202);
  assert.equal(second.status, 202);
  assert.equal(accepted.length, 2);
  assert.equal((accepted[0] as { requestId: string }).requestId, requestId);
  assert.equal("payload" in (accepted[0] as object), false);
  assert.equal("videoUrl" in (accepted[0] as object), false);
});

test("Higgsfield webhook supports overlapping rotation secrets and rejects invalid or stale signatures", async () => {
  let calls = 0;
  const previous = `whsec_${Buffer.from("previous-test-only-secret").toString("base64")}`;
  const handler = createHiggsfieldWebhookHandler({
    secrets: [secret, previous],
    async recordEvent() { calls += 1; return true; },
  });
  assert.equal((await handler(signedRequest(completedPayload, { secret: previous }))).status, 202);

  const invalid = signedRequest(completedPayload);
  const badHeaders = new Headers(invalid.headers);
  badHeaders.set("webhook-signature", "v1,invalid");
  assert.equal((await handler(new Request(invalid, { headers: badHeaders }))).status, 400);

  const stale = signedRequest(completedPayload, { timestamp: new Date(Date.now() - 10 * 60_000) });
  assert.equal((await handler(stale)).status, 400);
  assert.equal(calls, 1);
});

test("Higgsfield webhook rejects malformed payloads and acknowledges only after durable persistence", async () => {
  let calls = 0;
  const handler = createHiggsfieldWebhookHandler({
    secrets: [secret],
    async recordEvent() { calls += 1; throw new Error("database unavailable"); },
  });
  assert.equal((await handler(signedRequest({ ...completedPayload, payload: { images: [] } }))).status, 400);
  assert.equal((await handler(signedRequest({ ...completedPayload, request_id: "not-a-uuid" }))).status, 400);
  assert.equal((await handler(signedRequest({ ...completedPayload, status: "canceled" }))).status, 400);
  assert.equal((await handler(signedRequest(completedPayload))).status, 503);
  assert.equal(calls, 1);
});

test("Higgsfield webhook accepts structured provider error details without persisting them", async () => {
  let received: unknown;
  const handler = createHiggsfieldWebhookHandler({
    secrets: [secret],
    async recordEvent(event) { received = event; return true; },
  });
  const response = await handler(signedRequest({
    request_id: requestId, status: "failed", error: { code: "provider_failed", detail: "private provider text" },
    expires_at: null, payload: null,
  }));
  assert.equal(response.status, 202);
  assert.equal("error" in (received as object), false);
});

test("Higgsfield webhook rejects oversized request bodies and unconfigured signature verification", async () => {
  const handler = createHiggsfieldWebhookHandler({ secrets: [], async recordEvent() { return true; } });
  const tooLarge = new Request("https://studio.example/api/webhooks/higgsfield", {
    method: "POST", headers: { "content-length": String(300_000) }, body: "{}",
  });
  assert.equal((await handler(tooLarge)).status, 413);
  assert.equal((await handler(signedRequest(completedPayload))).status, 503);
});
