import assert from "node:assert/strict";
import test from "node:test";

import { createHiggsfieldVideoHandlers, requestLocation, type RegenerationSource, type VideoJobSnapshot } from "../../src/lib/generation/higgsfield-video-api";
import {
  formatEstimatedCost,
  ownerLabel,
  parseReviewFilters,
  reviewQueryString,
  reviewRpcArgs,
  reviewVideoPath,
} from "../../src/lib/review-studio-core";

const owner = "123e4567-e89b-42d3-a456-426614174001";
const sourceJobId = "123e4567-e89b-42d3-a456-426614174002";
const endJobId = "123e4567-e89b-42d3-a456-426614174004";
const originalId = "123e4567-e89b-42d3-a456-426614174010";
const newJobId = "123e4567-e89b-42d3-a456-426614174011";

test("review filters accept only well-formed values and map WIB dates to an inclusive range", () => {
  const filters = parseReviewFilters({
    owner: owner, project: "not-a-uuid", model: "higgsfield-wan-30-i2v",
    from: "2026-12-01", to: "2026-12-16", page: "2",
  });
  assert.deepEqual(filters, {
    ownerId: owner, projectId: null, model: "higgsfield-wan-30-i2v", from: "2026-12-01", to: "2026-12-16", page: 2,
  });
  const args = reviewRpcArgs(filters);
  assert.equal(args.p_from, "2026-11-30T17:00:00.000Z");
  assert.equal(args.p_to, "2026-12-16T17:00:00.000Z");
  assert.equal(args.p_offset, 24);
  assert.equal(reviewQueryString(filters, 3), `?owner=${owner}&model=higgsfield-wan-30-i2v&from=2026-12-01&to=2026-12-16&page=3`);
  assert.deepEqual(parseReviewFilters({ model: "'; drop", from: "12/01/2026", page: "-4" }), {
    ownerId: null, projectId: null, model: null, from: null, to: null, page: 1,
  });
});

test("review rows only expose the worker's exact video path and format cost and owner", () => {
  const row = { id: originalId, user_id: owner, video: { path: `${owner}/${originalId}/video-${originalId}.mp4` } };
  assert.equal(reviewVideoPath(row), `${owner}/${originalId}/video-${originalId}.mp4`);
  assert.equal(reviewVideoPath({ ...row, video: { path: `${owner}/other/video.mp4` } }), null);
  assert.equal(reviewVideoPath({ ...row, video: null }), null);
  assert.equal(formatEstimatedCost(0.42), "≈ US$0.420");
  assert.equal(formatEstimatedCost("1.5"), "≈ US$1.50");
  assert.equal(formatEstimatedCost(null), null);
  assert.equal(ownerLabel({ owner_name: " Ayu ", user_id: owner }), "Ayu");
  assert.equal(ownerLabel({ owner_name: null, user_id: owner }), "User 123e4567");
});

test("request location uses the platform geolocation headers and strips control characters", () => {
  const headers = new Headers({
    "x-vercel-ip-city": "South%20Jakarta",
    "x-vercel-ip-country-region": "JK",
    "x-vercel-ip-country": "ID",
  });
  assert.equal(requestLocation(headers), "South Jakarta, JK, ID");
  assert.equal(requestLocation(new Headers({ "x-vercel-ip-city": "Bad%0ACity", "x-vercel-ip-country": "ID" })), "BadCity, ID");
  assert.equal(requestLocation(new Headers()), null);
});

function harness(source: RegenerationSource | null) {
  const calls: { creates: unknown[]; contexts: unknown[]; estimates: unknown[]; runs: string[] } = {
    creates: [], contexts: [], estimates: [], runs: [],
  };
  const handlers = createHiggsfieldVideoHandlers({
    async authenticate() { return owner; },
    ready() { return true; },
    async create(input) {
      calls.creates.push(input);
      const job: VideoJobSnapshot = {
        id: newJobId, user_id: input.actorId, provider: "higgsfield", model: input.modelId, prompt: input.prompt,
        status: "queued", error_message: null, created_at: "2026-12-16T00:00:00Z", completed_at: null, result_metadata: {},
      };
      return job;
    },
    async get() { return null; },
    async requestCancellation() { return false; },
    async run(id) { calls.runs.push(id); },
    async signOutput() { return null; },
    async recordContext(job, input) { calls.contexts.push({ job: job.id, location: input.location }); },
    async getRegenerationSource(actorId, jobId) { return actorId === owner && jobId === originalId ? source : null; },
    async estimate(_actorId, input) {
      calls.estimates.push({ model: input.model.id, sourceAssetId: input.sourceAssetId, endAssetId: input.endAssetId });
      return { ok: true, usd: "0.30" };
    },
  });
  return { handlers, calls };
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request(`https://studio.example.test/api/video-jobs/${originalId}/regenerate`, {
    method: "POST",
    headers: { origin: "https://studio.example.test", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

const ownVideo: RegenerationSource = {
  modelId: "higgsfield-kling-30-pro-i2v",
  prompt: "Turn to camera",
  projectId: null,
  settings: {
    sourceAsset: { jobId: sourceJobId, outputIndex: 1 },
    endAsset: { jobId: endJobId, outputIndex: 2 },
    duration: 8, sound: "off", cfg_scale: 0.5,
  },
};

test("re-generate estimates, then creates a new job with the same prompt, assets, and settings", async () => {
  const { handlers, calls } = harness(ownVideo);
  const estimate = await handlers.regenerate(post({ mode: "estimate" }), originalId);
  assert.equal(estimate.status, 200);
  assert.deepEqual(await estimate.json(), { modelId: "higgsfield-kling-30-pro-i2v", modelName: "Kling 3.0 Pro", usd: "0.30" });
  assert.deepEqual(calls.estimates, [{ model: "higgsfield-kling-30-pro-i2v", sourceAssetId: `${sourceJobId}-1`, endAssetId: `${endJobId}-2` }]);
  assert.equal(calls.creates.length, 0);

  const created = await handlers.regenerate(post({ mode: "create", idempotencyKey: "regen-key-1234" }, {
    "x-vercel-ip-city": "Bandung", "x-vercel-ip-country": "ID",
  }), originalId);
  assert.equal(created.status, 202);
  assert.deepEqual(calls.creates[0], {
    actorId: owner, projectId: null, prompt: "Turn to camera",
    sourceAssetId: `${sourceJobId}-1`, sourceJobId, sourceOutputIndex: 1,
    endAsset: { jobId: endJobId, outputIndex: 2 },
    modelId: "higgsfield-kling-30-pro-i2v",
    settings: { duration: 8, sound: "off", cfg_scale: 0.5 },
    idempotencyKey: "regen-key-1234",
    location: "Bandung, ID",
  });
  assert.deepEqual(calls.contexts, [{ job: newJobId, location: "Bandung, ID" }]);
  assert.deepEqual(calls.runs, [newJobId]);
});

test("re-generate refuses other people's videos, stale settings, and missing modes or keys", async () => {
  const notMine = harness(null);
  assert.equal((await notMine.handlers.regenerate(post({ mode: "estimate" }), originalId)).status, 404);

  const stale = harness({ ...ownVideo, settings: { ...ownVideo.settings, duration: 99 } });
  const staleResponse = await stale.handlers.regenerate(post({ mode: "create", idempotencyKey: "regen-key-1234" }), originalId);
  assert.equal(staleResponse.status, 409);
  assert.equal(stale.calls.creates.length, 0);

  const endOnUnsupported = harness({ ...ownVideo, modelId: "higgsfield-kling-25-pro-i2v", settings: {
    sourceAsset: { jobId: sourceJobId, outputIndex: 1 }, endAsset: { jobId: endJobId, outputIndex: 1 },
  } });
  assert.equal((await endOnUnsupported.handlers.regenerate(post({ mode: "estimate" }), originalId)).status, 409);

  const { handlers, calls } = harness(ownVideo);
  assert.equal((await handlers.regenerate(post({}), originalId)).status, 400);
  assert.equal((await handlers.regenerate(post({ mode: "create" }), originalId)).status, 400);
  const foreignOrigin = new Request(`https://studio.example.test/api/video-jobs/${originalId}/regenerate`, {
    method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" },
    body: JSON.stringify({ mode: "create", idempotencyKey: "regen-key-1234" }),
  });
  assert.equal((await handlers.regenerate(foreignOrigin, originalId)).status, 403);
  assert.equal(calls.creates.length, 0);
});

test("a failing context recorder never blocks job creation", async () => {
  const { handlers, calls } = harness(ownVideo);
  const failing = createHiggsfieldVideoHandlers({
    async authenticate() { return owner; },
    ready() { return true; },
    async create(input) {
      calls.creates.push(input);
      return {
        id: newJobId, user_id: owner, provider: "higgsfield", model: input.modelId, prompt: input.prompt,
        status: "queued", error_message: null, created_at: "2026-12-16T00:00:00Z", completed_at: null, result_metadata: {},
      };
    },
    async get() { return null; },
    async requestCancellation() { return false; },
    async run() {},
    async signOutput() { return null; },
    async recordContext() { throw new Error("estimate down"); },
    async getRegenerationSource() { return ownVideo; },
  });
  void handlers;
  const response = await failing.regenerate(post({ mode: "create", idempotencyKey: "regen-key-1234" }), originalId);
  assert.equal(response.status, 202);
});
