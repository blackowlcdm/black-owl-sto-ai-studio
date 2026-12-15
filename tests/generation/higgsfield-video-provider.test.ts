import assert from "node:assert/strict";
import test from "node:test";

import { createHiggsfieldVideoProvider, HiggsfieldApiError } from "../../src/lib/generation/providers/higgsfield-video";
import type { VideoJob } from "../../src/lib/generation/video-infrastructure";

const hosts = ["storage.example.test"];
const outputs = ["cdn.output.test"];
const requestId = "123e4567-e89b-42d3-a456-426614174000";
const job: VideoJob = {
  id: "job-1", ownerId: "owner-1", projectId: null, idempotencyKey: "idem-1", prompt: "A gentle camera move",
  providerId: "higgsfield", modelId: "higgsfield-kling-25-pro-i2v",
  state: "queued", attempt: 0, maxAttempts: 3, leaseToken: "lease", leaseExpiresAt: null,
  providerRequestId: null, nextPollAt: null, sourceAsset: { jobId: "source-1", outputIndex: 1 }, output: null, failure: null,
};

test("Higgsfield Pro submits the documented endpoint and schema with server auth and idempotency", async () => {
  let captured: { url: string; init?: RequestInit } | undefined;
  const provider = createHiggsfieldVideoProvider({
    credentials: "unit-test-key:unit-test-secret", sourceHosts: hosts, outputHosts: outputs,
    fetcher: async (input, init) => {
      captured = { url: String(input), init };
      return Response.json({
        status: "queued",
        request_id: requestId,
        status_url: `https://api.higgsfield.ai/requests/${requestId}/status`,
        cancel_url: `https://api.higgsfield.ai/requests/${requestId}/cancel`,
      }, { status: 202 });
    },
  });
  const task = await provider.submit({ job, sourceUrl: "https://storage.example.test/signed/source.jpg", idempotencyKey: "idem-1", signal: new AbortController().signal });
  assert.equal(captured?.url, "https://api.higgsfield.ai/kling-video/v2.5-turbo/pro/image-to-video");
  const headers = new Headers(captured?.init?.headers);
  assert.equal(headers.get("Authorization"), "Key unit-test-key:unit-test-secret");
  assert.equal(headers.get("Idempotency-Key"), "idem-1");
  assert.deepEqual(JSON.parse(String(captured?.init?.body)), {
    prompt: "A gentle camera move", image_url: "https://storage.example.test/signed/source.jpg",
    duration: 5, cfg_scale: 0.5, negative_prompt: "",
  });
  assert.deepEqual(task, { providerRequestId: requestId, state: "queued", pollAfterMs: 2_000 });
});

test("Higgsfield retries ambiguous submissions with the identical URL, body, and idempotency key", async () => {
  const requests: Array<{ url: string; body: string; key: string | null }> = [];
  const delays: number[] = [];
  let attempt = 0;
  const provider = createHiggsfieldVideoProvider({
    credentials: "unit-test", sourceHosts: hosts, outputHosts: outputs,
    random: () => 0,
    async sleep(milliseconds) { delays.push(milliseconds); },
    fetcher: async (input, init) => {
      requests.push({
        url: String(input),
        body: String(init?.body),
        key: new Headers(init?.headers).get("Idempotency-Key"),
      });
      attempt += 1;
      if (attempt === 1) return new Response("temporary", { status: 503, headers: { "Retry-After": "0.1" } });
      return Response.json({ status: "queued", request_id: requestId,
        status_url: `https://api.higgsfield.ai/requests/${requestId}/status`,
        cancel_url: `https://api.higgsfield.ai/requests/${requestId}/cancel` }, { status: 202 });
    },
  });
  const task = await provider.submit({ job, sourceUrl: "https://storage.example.test/signed/source.jpg", idempotencyKey: "idem-1", signal: new AbortController().signal });
  assert.equal(task.providerRequestId, requestId);
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0], requests[1]);
  assert.equal(requests[0]?.key, "idem-1");
  assert.equal(delays.length, 1);
  assert.ok((delays[0] ?? 0) >= 100);
});

test("Higgsfield status maps completion, NSFW, and cancellation while rejecting untrusted output", async () => {
  const make = (payload: unknown) => createHiggsfieldVideoProvider({
    credentials: "unit-test", sourceHosts: hosts, outputHosts: outputs,
    fetcher: async () => Response.json(payload),
  });
  assert.deepEqual(await make({ status: "completed", request_id: requestId, video: { url: "https://cdn.output.test/out.mp4" } }).poll(requestId, new AbortController().signal), {
    providerRequestId: requestId, state: "completed", outputUrl: "https://cdn.output.test/out.mp4",
  });
  assert.equal((await make({ status: "in_progress", request_id: requestId }).poll(requestId, new AbortController().signal)).state, "processing");
  assert.equal((await make({ status: "failed", request_id: requestId }).poll(requestId, new AbortController().signal)).failureCode, "provider_failed");
  assert.equal((await make({ status: "nsfw", request_id: requestId }).poll(requestId, new AbortController().signal)).failureCode, "provider_nsfw");
  assert.equal((await make({ status: "canceled", request_id: requestId }).poll(requestId, new AbortController().signal)).state, "cancelled");
  await assert.rejects(make({
    status: "completed", request_id: requestId, images: [{ url: "https://cdn.output.test/out.mp4" }],
  }).poll(requestId, new AbortController().signal), /not eligible for persistence/);
  await assert.rejects(make({ status: "completed", request_id: requestId, video: { url: "https://attacker.example/out.mp4" } }).poll(requestId, new AbortController().signal), /not eligible for persistence/);
});

test("Higgsfield submit rejects caller supplied untrusted source URLs without making a request", async () => {
  let calls = 0;
  const provider = createHiggsfieldVideoProvider({
    credentials: "unit-test", sourceHosts: hosts, outputHosts: outputs,
    fetcher: async () => { calls += 1; return Response.json({}); },
  });
  await assert.rejects(provider.submit({ job, sourceUrl: "http://127.0.0.1/private", idempotencyKey: "idem-1", signal: new AbortController().signal }), /not trusted/);
  assert.equal(calls, 0);
});

test("Higgsfield polling and cancellation use only the documented request endpoints", async () => {
  const calls: Array<{ url: string; method: string; authorization: string | null }> = [];
  const provider = createHiggsfieldVideoProvider({
    credentials: "unit-test", sourceHosts: hosts, outputHosts: outputs,
    fetcher: async (input, init) => {
      calls.push({ url: String(input), method: init?.method ?? "GET", authorization: new Headers(init?.headers).get("Authorization") });
      return Response.json({ status: "in_progress", request_id: requestId,
        status_url: `https://api.higgsfield.ai/requests/${requestId}/status`,
        cancel_url: `https://api.higgsfield.ai/requests/${requestId}/cancel` });
    },
  });
  await provider.poll(requestId, new AbortController().signal);
  await provider.cancel(requestId, new AbortController().signal);
  assert.deepEqual(calls, [
    { url: `https://api.higgsfield.ai/requests/${requestId}/status`, method: "GET", authorization: "Key unit-test" },
    { url: `https://api.higgsfield.ai/requests/${requestId}/cancel`, method: "POST", authorization: "Key unit-test" },
  ]);
});

test("Higgsfield rejects response-supplied lifecycle URLs outside the official request path", async () => {
  const provider = createHiggsfieldVideoProvider({
    credentials: "unit-test", sourceHosts: hosts, outputHosts: outputs,
    fetcher: async () => Response.json({
      status: "queued", request_id: requestId, status_url: "https://attacker.example/status",
      cancel_url: `https://api.higgsfield.ai/requests/${requestId}/cancel`,
    }, { status: 202 }),
  });
  await assert.rejects(provider.submit({ job, sourceUrl: "https://storage.example.test/source.jpg", idempotencyKey: "idem-1", signal: new AbortController().signal }), /untrusted lifecycle URL/);
});

test("Higgsfield HTTP failures are normalized without exposing response bodies", async () => {
  const provider = createHiggsfieldVideoProvider({
    credentials: "unit-test", sourceHosts: hosts, outputHosts: outputs,
    fetcher: async () => new Response("sensitive provider detail", { status: 429 }),
  });
  await assert.rejects(
    provider.submit({ job, sourceUrl: "https://storage.example.test/source.jpg", idempotencyKey: "idem-1", signal: new AbortController().signal }),
    (error: unknown) => error instanceof Error && error.message === "account_queue_full" && !error.message.includes("sensitive"),
  );
});

test("Higgsfield honors structured retry_after_seconds without parsing human error messages", async () => {
  const provider = createHiggsfieldVideoProvider({
    credentials: "unit-test", sourceHosts: ["storage.example.test"], outputHosts: ["cdn.output.test"],
    fetcher: async () => Response.json({ detail: { code: "account_queue_full", retry_after_seconds: 7 } }, { status: 429 }),
  });
  await assert.rejects(provider.poll(requestId, new AbortController().signal), (error: unknown) => {
    assert.ok(error instanceof HiggsfieldApiError);
    assert.equal(error.retryAfterMs, 7_000);
    assert.equal(error.retryable, true);
    return true;
  });
});

test("Higgsfield builds catalog endpoints and bodies from the job model and stored settings", () => {
  const provider = createHiggsfieldVideoProvider({ credentials: "unit-test", sourceHosts: hosts, outputHosts: outputs });
  const sourceUrl = "https://storage.example.test/signed/source.jpg";
  const prepared = provider.prepareSubmission?.({
    job: { ...job, modelId: "higgsfield-kling-o3-first-frame",
      settings: { sourceAsset: { jobId: "source-1", outputIndex: 1 }, mode: "std", duration: 8 } },
    sourceUrl, idempotencyKey: "idem-1",
  });
  assert.equal(prepared?.requestUrl, "https://api.higgsfield.ai/kling-video/o3/first-last-frame");
  assert.deepEqual(JSON.parse(String(prepared?.requestBody)), {
    first_frame_url: sourceUrl, prompt: "A gentle camera move",
    mode: "std", sound: "off", duration: 8, aspect_ratio: "16:9",
  });
});

test("Higgsfield refuses jobs whose model or stored settings are outside the catalog", () => {
  const provider = createHiggsfieldVideoProvider({ credentials: "unit-test", sourceHosts: hosts, outputHosts: outputs });
  const sourceUrl = "https://storage.example.test/signed/source.jpg";
  assert.throws(() => provider.prepareSubmission?.({
    job: { ...job, modelId: "higgsfield-unknown-model" }, sourceUrl, idempotencyKey: "idem-1",
  }), /not in the Higgsfield catalog/);
  assert.throws(() => provider.prepareSubmission?.({
    job: { ...job, settings: { duration: 7 } }, sourceUrl, idempotencyKey: "idem-1",
  }), /failed validation/);
  assert.throws(() => provider.prepareSubmission?.({
    job: { ...job, settings: { unexpected: true } }, sourceUrl, idempotencyKey: "idem-1",
  }), /failed validation/);
});
