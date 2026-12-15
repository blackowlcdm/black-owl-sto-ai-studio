import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { createHiggsfieldVideoHandlers, type VideoJobSnapshot } from "../../src/lib/generation/higgsfield-video-api";
import { parseVideoOutputHosts } from "../../src/lib/generation/video-output-hosts";

const owner = "123e4567-e89b-42d3-a456-426614174001";
const sourceJobId = "123e4567-e89b-42d3-a456-426614174002";
const jobId = "123e4567-e89b-42d3-a456-426614174003";
const payload = {
  modelId: "higgsfield-kling-25-pro-i2v",
  prompt: "Slow camera push in",
  sourceAssetId: `${sourceJobId}-1`,
  projectId: null,
  idempotencyKey: "request-key-1234",
  settings: { duration: 5, cfg_scale: 0.5, negative_prompt: "" },
};

function harness() {
  const jobs = new Map<string, VideoJobSnapshot>();
  let creates = 0;
  let runCalls = 0;
  let lastCreate: { modelId: string; settings: Record<string, unknown> } | null = null;
  let transition: "processing" | "completed" | "failed" | "cancelled" = "processing";
  const handler = createHiggsfieldVideoHandlers({
    async authenticate() { return owner; },
    ready() { return true; },
    async create(input) {
      creates += 1;
      lastCreate = { modelId: input.modelId, settings: input.settings };
      const previous = [...jobs.values()].find((job) => job.user_id === input.actorId && job.prompt === input.prompt);
      if (previous) return previous;
      const job: VideoJobSnapshot = {
        id: jobId, user_id: input.actorId, provider: "higgsfield", model: input.modelId,
        prompt: input.prompt, status: "queued", error_message: null, created_at: "2026-12-07T00:00:00Z",
        completed_at: null, result_metadata: {},
      };
      jobs.set(job.id, job);
      return job;
    },
    async get(actorId, id) {
      const job = jobs.get(id);
      return job?.user_id === actorId ? job : null;
    },
    async requestCancellation(actorId, id) {
      const job = jobs.get(id);
      if (!job || job.user_id !== actorId) return false;
      job.status = "cancelled";
      return true;
    },
    async run(id) {
      runCalls += 1;
      const job = jobs.get(id);
      if (!job) return;
      if (job.status === "queued") job.status = "submitted";
      else if (transition === "completed") {
        job.status = "completed";
        job.completed_at = "2026-12-07T00:00:02Z";
        job.result_metadata = { video: { path: `${job.user_id}/${job.id}/video-${job.id}.mp4` } };
      } else if (transition === "failed") {
        job.status = "failed";
        job.error_message = "provider_failed";
      } else if (transition === "cancelled") job.status = "cancelled";
      else job.status = "processing";
    },
    async signOutput(actorId, job) {
      return job.user_id === actorId ? "https://storage.example.test/signed/video.mp4" : null;
    },
    createIdempotencyKey() { return "unused-key"; },
  });
  return { handler, jobs, get creates() { return creates; }, get runCalls() { return runCalls; }, get lastCreate() { return lastCreate; }, set transition(value: "processing" | "completed" | "failed" | "cancelled") { transition = value; } };
}

function request(path: string, method: string, body?: unknown) {
  return new Request(`https://studio.example.test${path}`, {
    method,
    headers: { origin: "https://studio.example.test", ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

test("authenticated video handler submits, polls, and signs only completed private output", async () => {
  const state = harness();
  const submitted = await state.handler.POST(request("/api/video-jobs", "POST", payload));
  assert.equal(submitted.status, 202);
  assert.equal((await submitted.json()).job.status, "queued");
  assert.equal(state.runCalls, 1);
  const firstPoll = await state.handler.poll(request(`/api/video-jobs/${jobId}/poll`, "POST"), jobId);
  assert.equal((await firstPoll.json()).job.status, "processing");
  state.transition = "completed";
  const completed = await state.handler.poll(request(`/api/video-jobs/${jobId}/poll`, "POST"), jobId);
  const completedBody = await completed.json();
  assert.equal(completedBody.job.status, "completed");
  assert.equal(completedBody.job.videoUrl, "https://storage.example.test/signed/video.mp4");
});

test("video handler rejects unsupported model and isolates status and cancellation by owner", async () => {
  const state = harness();
  const invalid = await state.handler.POST(request("/api/video-jobs", "POST", { ...payload, modelId: "other-provider-model" }));
  assert.equal(invalid.status, 400);
  await state.handler.POST(request("/api/video-jobs", "POST", payload));
  const foreign = createHiggsfieldVideoHandlers({
    authenticate: async () => "123e4567-e89b-42d3-a456-426614174099",
    ready: () => true,
    create: async () => { throw new Error("unexpected create"); },
    get: async (actorId, id) => {
      const job = state.jobs.get(id);
      return job?.user_id === actorId ? job : null;
    },
    requestCancellation: async () => false,
    run: async () => { throw new Error("must not run foreign job"); },
    signOutput: async () => null,
  });
  assert.equal((await foreign.GET(request(`/api/video-jobs/${jobId}`, "GET"), jobId)).status, 404);
  assert.equal((await foreign.cancel(request(`/api/video-jobs/${jobId}/cancel`, "POST"), jobId)).status, 404);
});

test("video handler preserves idempotent result and supports failure and cancellation terminal states", async () => {
  const state = harness();
  const first = await state.handler.POST(request("/api/video-jobs", "POST", payload));
  await state.handler.POST(request("/api/video-jobs", "POST", payload));
  assert.equal(state.creates, 2);
  assert.equal((await first.json()).job.id, jobId);
  state.transition = "failed";
  const failed = await state.handler.poll(request(`/api/video-jobs/${jobId}/poll`, "POST"), jobId);
  assert.equal((await failed.json()).job.status, "failed");
  const cancellation = await state.handler.cancel(request(`/api/video-jobs/${jobId}/cancel`, "POST"), jobId);
  assert.equal(cancellation.status, 409);
});

test("owner can request cancellation for an active job and the targeted worker confirms it", async () => {
  const state = harness();
  await state.handler.POST(request("/api/video-jobs", "POST", payload));
  const job = state.jobs.get(jobId)!;
  job.status = "processing";
  state.transition = "cancelled";
  const cancelled = await state.handler.cancel(request(`/api/video-jobs/${jobId}/cancel`, "POST"), jobId);
  assert.equal(cancelled.status, 202);
  assert.equal((await cancelled.json()).job.status, "cancelled");
});

test("forward migration admits only the Higgsfield Kling Pro pair and retains lease, owner, and private-output guards", async () => {
  const sql = await readFile("supabase/migrations/20261207100000_higgsfield_kling_pro_video_lifecycle.sql", "utf8");
  assert.match(sql, /generation_jobs_higgsfield_pair_check[\s\S]*\(provider = 'higgsfield'\) = \(model = 'higgsfield-kling-25-pro-i2v'\)/);
  assert.match(sql, /provider NOT IN \('local_mock', 'higgsfield'\)/);
  assert.match(sql, /AND job\.user_id = v_user_id/);
  assert.match(sql, /p_job_id IS NULL OR job\.id = p_job_id/);
  assert.match(sql, /job\.lease_token = p_lease_token/);
  assert.match(sql, /FOR UPDATE OF job SKIP LOCKED/);
  assert.match(sql, /p_model NOT IN \('mock-video-standard', 'mock-video-studio', 'higgsfield-kling-25-pro-i2v'\)/);
  assert.match(sql, /pg_catalog\.pg_advisory_xact_lock/);
  assert.match(sql, /object\.bucket_id = 'generation-results'/);
  assert.match(sql, /p_job_id IS NULL OR job\.id = p_job_id/);
  assert.doesNotMatch(sql, /provider IN \([^)]*'[^']*'\s*,\s*'[^']*'\s*,\s*'[^']*'\s*,\s*'[^']*'\s*,\s*'[^']*'\s*,\s*'[^']*'/);
});

test("provider output host configuration accepts exact DNS names only", () => {
  assert.deepEqual(parseVideoOutputHosts("CDN.example.test,media.example.org,cdn.example.test"), ["cdn.example.test", "media.example.org"]);
  assert.deepEqual(parseVideoOutputHosts(undefined), []);
  for (const input of ["*.example.test", "127.0.0.1", "cdn.example.test:443", "https://cdn.example.test/path", "localhost"]) {
    assert.throws(() => parseVideoOutputHosts(input));
  }
});

test("video submission fails closed before persistence or provider execution without output host configuration", async () => {
  let createCalls = 0;
  const handler = createHiggsfieldVideoHandlers({
    authenticate: async () => owner,
    ready: () => false,
    create: async () => { createCalls += 1; throw new Error("should not create"); },
    get: async () => null,
    requestCancellation: async () => false,
    run: async () => { throw new Error("should not run"); },
    signOutput: async () => null,
  });
  const response = await handler.POST(request("/api/video-jobs", "POST", payload));
  assert.equal(response.status, 503);
  assert.equal(createCalls, 0);
});

test("ambiguous provider acceptance is surfaced without permitting an automatic new generation", async () => {
  const state = harness();
  await state.handler.POST(request("/api/video-jobs", "POST", payload));
  const job = state.jobs.get(jobId)!;
  job.status = "failed";
  job.error_message = "provider_submission_outcome_unknown";
  const response = await state.handler.GET(request(`/api/video-jobs/${jobId}`, "GET"), jobId);
  const body = await response.json();
  assert.equal(body.job.retryAllowed, false);
  assert.match(body.job.error, /Do not submit it again/);
});

test("video handler accepts any catalog model and stores catalog-validated settings with defaults", async () => {
  const state = harness();
  const response = await state.handler.POST(request("/api/video-jobs", "POST", {
    ...payload, modelId: "higgsfield-seedance-25-i2v", settings: { duration: 8 },
  }));
  assert.equal(response.status, 202);
  assert.equal((await response.json()).job.model, "higgsfield-seedance-25-i2v");
  assert.equal(state.lastCreate?.modelId, "higgsfield-seedance-25-i2v");
  assert.equal(state.lastCreate?.settings.duration, 8);
  assert.ok(Object.keys(state.lastCreate?.settings ?? {}).length > 1, "defaults are filled in");
});

test("video handler rejects settings the selected catalog model does not support", async () => {
  const state = harness();
  for (const settings of [{ duration: 7 }, { cfg_scale: 2 }, { unexpected: true }, []]) {
    const response = await state.handler.POST(request("/api/video-jobs", "POST", { ...payload, settings }));
    assert.equal(response.status, 400);
  }
  const tooShort = await state.handler.POST(request("/api/video-jobs", "POST", {
    ...payload, modelId: "higgsfield-ltx-25-pro-i2v", prompt: "a", settings: {},
  }));
  assert.equal(tooShort.status, 400);
  assert.equal(state.creates, 0);
});
