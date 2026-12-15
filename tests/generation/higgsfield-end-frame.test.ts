import assert from "node:assert/strict";
import test from "node:test";

import { createHiggsfieldEstimateHandler } from "../../src/lib/generation/higgsfield-estimate-api";
import { createHiggsfieldVideoHandlers, type VideoJobSnapshot } from "../../src/lib/generation/higgsfield-video-api";
import {
  buildHiggsfieldI2vBody,
  getHiggsfieldI2vModel,
  HIGGSFIELD_I2V_MODELS,
} from "../../src/lib/generation/providers/higgsfield-i2v-catalog";
import { createHiggsfieldVideoProvider } from "../../src/lib/generation/providers/higgsfield-video";
import {
  processClaimedVideoJob,
  type StoredVideoSubmission,
  type VideoJob,
  type VideoJobStore,
} from "../../src/lib/generation/video-infrastructure";

const owner = "123e4567-e89b-42d3-a456-426614174001";
const sourceJobId = "123e4567-e89b-42d3-a456-426614174002";
const endJobId = "123e4567-e89b-42d3-a456-426614174004";
const jobId = "123e4567-e89b-42d3-a456-426614174003";
const sourceUrl = "https://storage.example.test/signed/source.png";
const endUrl = "https://storage.example.test/signed/end.png";

function model(id: string) {
  const found = getHiggsfieldI2vModel(id);
  assert.ok(found, `missing model ${id}`);
  return found;
}

test("end frame fields match the documented models and are absent elsewhere", () => {
  const expected: Record<string, string> = {
    "higgsfield-kling-30-pro-i2v": "last_image_url",
    "higgsfield-kling-30-standard-i2v": "last_image_url",
    "higgsfield-kling-30-4k-i2v": "last_image_url",
    "higgsfield-kling-o3-first-frame": "last_frame_url",
    "higgsfield-kling-omni-first-frame": "last_frame_url",
    "higgsfield-seedance-20-i2v": "end_image_url",
    "higgsfield-seedance-25-i2v": "end_image_url",
    "higgsfield-wan-27-i2v": "end_image_url",
    "higgsfield-wan-30-i2v": "end_image_url",
    "higgsfield-wan-30-prime-i2v": "end_image_url",
    "higgsfield-ltx-25-fast-i2v": "end_image_url",
    "higgsfield-ltx-25-pro-i2v": "end_image_url",
    "higgsfield-minimax-h3-i2v": "end_image_url",
    "higgsfield-pixverse-v6-i2v": "end_image_url",
  };
  for (const entry of HIGGSFIELD_I2V_MODELS) {
    assert.equal(entry.endFrameField, expected[entry.id], entry.id);
  }
});

test("request body adds the model's end frame field and refuses one for unsupported models", () => {
  const kling = buildHiggsfieldI2vBody(model("higgsfield-kling-30-pro-i2v"), {
    sourceUrl, endFrameUrl: endUrl, prompt: " Turn ", settings: {},
  });
  assert.ok(kling.ok);
  assert.equal(kling.body.image_url, sourceUrl);
  assert.equal(kling.body.last_image_url, endUrl);
  const o3 = buildHiggsfieldI2vBody(model("higgsfield-kling-o3-first-frame"), {
    sourceUrl, endFrameUrl: endUrl, prompt: "Turn", settings: {},
  });
  assert.ok(o3.ok);
  assert.equal(o3.body.first_frame_url, sourceUrl);
  assert.equal(o3.body.last_frame_url, endUrl);
  const none = buildHiggsfieldI2vBody(model("higgsfield-wan-30-i2v"), { sourceUrl, prompt: "Turn", settings: {} });
  assert.ok(none.ok);
  assert.equal("end_image_url" in none.body, false);
  assert.deepEqual(
    buildHiggsfieldI2vBody(model("higgsfield-kling-25-pro-i2v"), { sourceUrl, endFrameUrl: endUrl, prompt: "Turn", settings: {} }),
    { ok: false },
  );
});

const baseJob: VideoJob = {
  id: jobId, ownerId: owner, projectId: null, idempotencyKey: "stable-generation-key",
  providerId: "higgsfield", modelId: "higgsfield-wan-30-i2v", prompt: "Morph into the end frame",
  settings: { sourceAsset: { jobId: sourceJobId, outputIndex: 1 }, endAsset: { jobId: endJobId, outputIndex: 1 } },
  state: "processing", attempt: 0, maxAttempts: 3, leaseToken: "123e4567-e89b-42d3-a456-426614174005",
  leaseExpiresAt: Date.now() + 60_000, providerRequestId: null, submittedAt: null, nextPollAt: null,
  sourceAsset: { jobId: sourceJobId, outputIndex: 1 }, endAsset: { jobId: endJobId, outputIndex: 1 },
  output: null, failure: null,
};

function provider(captured: string[]) {
  return createHiggsfieldVideoProvider({
    credentials: "unit-test", sourceHosts: ["storage.example.test"], outputHosts: ["cdn.output.test"],
    fetcher: async (_input, init) => {
      captured.push(String(init?.body));
      return Response.json({ status: "queued", request_id: jobId,
        status_url: `https://api.higgsfield.ai/requests/${jobId}/status`,
        cancel_url: `https://api.higgsfield.ai/requests/${jobId}/cancel` }, { status: 202 });
    },
  });
}

test("provider sends the end frame only when the job has one and from a trusted host", async () => {
  const bodies: string[] = [];
  const hf = provider(bodies);
  const signal = new AbortController().signal;
  await hf.submit({ job: baseJob, sourceUrl, endFrameUrl: endUrl, idempotencyKey: "idem-1", signal });
  const sent = JSON.parse(bodies[0]);
  assert.equal(sent.image_url, sourceUrl);
  assert.equal(sent.end_image_url, endUrl);
  assert.equal("endAsset" in sent, false);
  assert.equal("sourceAsset" in sent, false);
  await assert.rejects(hf.submit({ job: baseJob, sourceUrl, idempotencyKey: "idem-1", signal }), /does not match/);
  await assert.rejects(
    hf.submit({ job: { ...baseJob, endAsset: null }, sourceUrl, endFrameUrl: endUrl, idempotencyKey: "idem-1", signal }),
    /does not match/,
  );
  await assert.rejects(
    hf.submit({ job: baseJob, sourceUrl, endFrameUrl: "https://evil.example/end.png", idempotencyKey: "idem-1", signal }),
    /not trusted/,
  );
});

test("worker signs the end frame, stores it in the exact request, and replays it", async () => {
  const state: { stored: StoredVideoSubmission | null; endCalls: number; failed: string | null } = { stored: null, endCalls: 0, failed: null };
  const store: VideoJobStore = {
    async claim() { return baseJob; },
    async getSourceUrl() { return sourceUrl; },
    async getEndFrameUrl() { state.endCalls += 1; return endUrl; },
    async getSubmissionPayload() { return state.stored; },
    async storeSubmissionPayload(_job, _lease, value) { state.stored = { ...value, sourceUrlExpiresAt: Date.now() + 300_000 }; return state.stored; },
    async recordSubmission(current, _lease, task) { return { ...current, state: "submitted", providerRequestId: task.providerRequestId }; },
    async schedulePoll() {},
    async persistOutput() { throw new Error("not expected"); },
    async complete() {},
    async fail(_job, _lease, code) { state.failed = code; },
    async cancel() {},
    async isCancellationRequested() { return false; },
    async releaseForRetry() {},
  };
  const bodies: string[] = [];
  const result = await processClaimedVideoJob({
    job: baseJob, workerId: "worker", provider: provider(bodies), store, signal: new AbortController().signal,
  });
  assert.equal(result, "queued");
  assert.equal(state.failed, null);
  assert.equal(state.endCalls, 1);
  assert.equal(JSON.parse(state.stored?.requestBody ?? "{}").end_image_url, endUrl);
  assert.equal(bodies[0], state.stored?.requestBody);

  // A stored request without the end frame no longer matches the job.
  const mismatched = { ...state.stored!, requestBody: JSON.stringify({ image_url: sourceUrl, prompt: "x" }) };
  state.stored = mismatched;
  const replay = await processClaimedVideoJob({
    job: baseJob, workerId: "worker", provider: provider([]), store, signal: new AbortController().signal,
  });
  assert.equal(replay, "failed");
  assert.equal(state.failed, "provider_submission_outcome_unknown");
});

function apiHarness() {
  let lastCreate: { endAsset: unknown } | null = null;
  const handler = createHiggsfieldVideoHandlers({
    async authenticate() { return owner; },
    ready() { return true; },
    async create(input) {
      lastCreate = { endAsset: input.endAsset };
      const job: VideoJobSnapshot = {
        id: jobId, user_id: input.actorId, provider: "higgsfield", model: input.modelId, prompt: input.prompt,
        status: "queued", error_message: null, created_at: "2026-12-16T00:00:00Z", completed_at: null, result_metadata: {},
      };
      return job;
    },
    async get() { return null; },
    async requestCancellation() { return false; },
    async run() {},
    async signOutput() { return null; },
  });
  return { handler, get lastCreate() { return lastCreate; } };
}

function post(path: string, body: unknown) {
  return new Request(`https://studio.example.test${path}`, {
    method: "POST",
    headers: { origin: "https://studio.example.test", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const createPayload = {
  modelId: "higgsfield-wan-30-i2v",
  prompt: "Morph into the end frame",
  sourceAssetId: `${sourceJobId}-1`,
  projectId: null,
  idempotencyKey: "request-key-1234",
  settings: {},
};

test("video API passes an end frame through only for supporting models", async () => {
  const state = apiHarness();
  const accepted = await state.handler.POST(post("/api/video-jobs", { ...createPayload, endAssetId: `${endJobId}-1` }));
  assert.equal(accepted.status, 202);
  assert.deepEqual(state.lastCreate, { endAsset: { jobId: endJobId, outputIndex: 1 } });

  const plain = apiHarness();
  assert.equal((await plain.handler.POST(post("/api/video-jobs", createPayload))).status, 202);
  assert.deepEqual(plain.lastCreate, { endAsset: null });

  const unsupported = apiHarness();
  const refused = await unsupported.handler.POST(post("/api/video-jobs", {
    ...createPayload, modelId: "higgsfield-kling-25-pro-i2v", endAssetId: `${endJobId}-1`,
  }));
  assert.equal(refused.status, 400);
  assert.match((await refused.json()).error, /does not support an end frame/);
  assert.equal(unsupported.lastCreate, null);

  const malformed = apiHarness();
  const bad = await malformed.handler.POST(post("/api/video-jobs", { ...createPayload, endAssetId: "../etc" }));
  assert.equal(bad.status, 400);
  assert.equal(malformed.lastCreate, null);
});

test("estimate signs and sends the owned end frame, and rejects unowned ones", async () => {
  const bodies: string[] = [];
  const handler = createHiggsfieldEstimateHandler({
    async authenticate() { return owner; },
    credentials() { return "key-id:key-secret"; },
    async signSource(actorId, assetId) {
      if (actorId !== owner) return null;
      if (assetId === `${sourceJobId}-1`) return sourceUrl;
      if (assetId === `${endJobId}-1`) return endUrl;
      return null;
    },
    async fetcher(_input, init) {
      bodies.push(String(init?.body));
      return Response.json({ usd: "0.30" });
    },
  });
  const ok = await handler(post("/api/video-jobs/estimate", {
    modelId: "higgsfield-kling-30-pro-i2v", sourceAssetId: `${sourceJobId}-1`, endAssetId: `${endJobId}-1`, settings: {},
  }));
  assert.equal(ok.status, 200);
  assert.equal(JSON.parse(bodies[0]).last_image_url, endUrl);

  const unowned = await handler(post("/api/video-jobs/estimate", {
    modelId: "higgsfield-kling-30-pro-i2v", sourceAssetId: `${sourceJobId}-1`,
    endAssetId: "123e4567-e89b-42d3-a456-426614174099-1", settings: {},
  }));
  assert.equal(unowned.status, 404);
  const unsupported = await handler(post("/api/video-jobs/estimate", {
    modelId: "higgsfield-kling-25-pro-i2v", sourceAssetId: `${sourceJobId}-1`, endAssetId: `${endJobId}-1`, settings: {},
  }));
  assert.equal(unsupported.status, 400);
  assert.equal(bodies.length, 1);
});
