import assert from "node:assert/strict";
import test from "node:test";

import { createHiggsfieldVideoProvider, HiggsfieldApiError } from "../../src/lib/generation/providers/higgsfield-video";
import type { VideoJob, VideoJobStore, StoredVideoSubmission } from "../../src/lib/generation/video-infrastructure";
import { processClaimedVideoJob } from "../../src/lib/generation/video-infrastructure";

const id = "123e4567-e89b-42d3-a456-426614174000";
const job: VideoJob = {
  id, ownerId: "123e4567-e89b-42d3-a456-426614174001", projectId: null,
  idempotencyKey: "stable-generation-key", providerId: "higgsfield", modelId: "higgsfield-kling-25-pro-i2v",
  prompt: "A gentle camera movement", settings: { duration: 5, cfg_scale: 0.5, negative_prompt: "" },
  state: "processing", attempt: 0, maxAttempts: 3, leaseToken: "123e4567-e89b-42d3-a456-426614174002",
  leaseExpiresAt: Date.now() + 60_000, providerRequestId: null, submittedAt: null, nextPollAt: null,
  sourceAsset: { jobId: "123e4567-e89b-42d3-a456-426614174003", outputIndex: 1 }, output: null, failure: null,
};

function makeStore() {
  const state: { stored: StoredVideoSubmission | null; sourceCalls: number; retryDelay: number; failedCode: string | null; metadata: unknown[] } = {
    stored: null, sourceCalls: 0, retryDelay: 0, failedCode: null, metadata: [],
  };
  const store: VideoJobStore = {
    async claim() { return job; },
    async getSourceUrl() { state.sourceCalls += 1; return "https://storage.example.test/signed?token=fixture"; },
    async getSubmissionPayload() { return state.stored; },
    async storeSubmissionPayload(_job, _lease, value) { state.stored = { ...value, sourceUrlExpiresAt: Date.now() + 300_000 }; return state.stored; },
    async recordSubmission(current, _lease, task) { return { ...current, state: "submitted", providerRequestId: task.providerRequestId, submittedAt: Date.now() }; },
    async recordProviderMetadata(_job, _lease, metadata) { state.metadata.push(metadata); },
    async schedulePoll() {},
    async persistOutput() { throw new Error("not expected"); },
    async complete() {},
    async fail(_job, _lease, code) { state.failedCode = code; },
    async cancel() {},
    async isCancellationRequested() { return false; },
    async releaseForRetry(_job, _lease, delayMs) { state.retryDelay = delayMs; },
  };
  return { state, store };
}

test("worker persists the exact provider endpoint/body before POST and safely replays it across a lease retry", async () => {
  const { state, store } = makeStore();
  const requests: Array<{ url: string; body: string; key: string | null }> = [];
  let fetchCount = 0;
  const provider = createHiggsfieldVideoProvider({
    credentials: "unit-test", sourceHosts: ["storage.example.test"], outputHosts: ["cdn.output.test"],
    random: () => 0,
    async sleep() {},
    fetcher: async (input, init) => {
      requests.push({ url: String(input), body: String(init?.body), key: new Headers(init?.headers).get("Idempotency-Key") });
      fetchCount += 1;
      if (fetchCount <= 3) return new Response("temporary", { status: 503 });
      return Response.json({ status: "queued", request_id: id,
        status_url: `https://api.higgsfield.ai/requests/${id}/status`,
        cancel_url: `https://api.higgsfield.ai/requests/${id}/cancel` }, { status: 202 });
    },
  });
  const first = await processClaimedVideoJob({ job, workerId: "worker", provider, store, signal: new AbortController().signal, random: () => 0 });
  assert.equal(first, "retry");
  assert.equal(state.sourceCalls, 1);
  assert.ok(state.stored);
  assert.ok(state.retryDelay > 0);

  const recoveredJob = { ...job, attempt: 1 };
  const second = await processClaimedVideoJob({ job: recoveredJob, workerId: "worker", provider, store, signal: new AbortController().signal, random: () => 0 });
  assert.equal(second, "queued");
  assert.equal(state.sourceCalls, 1);
  assert.equal(requests.length, 4);
  assert.ok(requests.every((request) => request.url === requests[0]?.url && request.body === requests[0]?.body && request.key === "stable-generation-key"));
});

test("worker stops on credential rejection without retrying and persists the safe error code", async () => {
  const { state, store } = makeStore();
  const provider = createHiggsfieldVideoProvider({
    credentials: "unit-test", sourceHosts: ["storage.example.test"], outputHosts: ["cdn.output.test"],
    fetcher: async () => Response.json({ detail: "sensitive provider response" }, { status: 401 }),
  });
  const result = await processClaimedVideoJob({ job, workerId: "worker", provider, store, signal: new AbortController().signal });
  assert.equal(result, "failed");
  assert.equal(state.failedCode, "credentials_invalid");
  assert.equal(state.retryDelay, 0);
});

test("worker treats an expired stored source URL as ambiguous and never builds a new request body", async () => {
  const { state, store } = makeStore();
  state.stored = {
    requestUrl: "https://api.higgsfield.ai/kling-video/v2.5-turbo/pro/image-to-video",
    requestBody: JSON.stringify({ prompt: job.prompt, image_url: "https://storage.example.test/expired", duration: 5, cfg_scale: 0.5, negative_prompt: "" }),
    sourceUrlExpiresAt: Date.now() - 1,
  };
  let calls = 0;
  const provider = createHiggsfieldVideoProvider({
    credentials: "unit-test", sourceHosts: ["storage.example.test"], outputHosts: ["cdn.output.test"],
    fetcher: async () => { calls += 1; return Response.json({}); },
  });
  assert.equal(await processClaimedVideoJob({ job, workerId: "worker", provider, store, signal: new AbortController().signal }), "failed");
  assert.equal(state.failedCode, "provider_submission_outcome_unknown");
  assert.equal(calls, 0);
  assert.equal(state.sourceCalls, 0);
});

test("provider API error codes remain typed and do not expose response bodies", async () => {
  const provider = createHiggsfieldVideoProvider({
    credentials: "unit-test", sourceHosts: ["storage.example.test"], outputHosts: ["cdn.output.test"],
    fetcher: async () => new Response("private detail", { status: 404 }),
  });
  await assert.rejects(provider.poll(id, new AbortController().signal), (error: unknown) => {
    assert.ok(error instanceof HiggsfieldApiError);
    assert.equal(error.code, "request_not_found");
    assert.equal(error.retryable, false);
    assert.equal(error.message.includes("private detail"), false);
    return true;
  });
});
