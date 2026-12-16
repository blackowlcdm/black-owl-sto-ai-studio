import assert from "node:assert/strict";
import { test } from "node:test";

import { createOwnedVideoSourceUrl, OwnedVideoSourceUnavailable } from "../../src/lib/generation/owned-video-source";
import { createMockVideoProvider } from "../../src/lib/generation/providers/mock-video";
import {
  InvalidVideoProviderOutput,
  persistProviderVideo,
  processClaimedVideoJob,
  runVideoWorkerOnce,
  validateProviderOutputUrl,
  validateVideoBytes,
  type VideoJob,
  type VideoJobStore,
} from "../../src/lib/generation/video-infrastructure";
import type { GenerationJobRow } from "../../src/lib/supabase/database.types";

function makeJob(overrides: Partial<VideoJob> = {}): VideoJob {
  return {
    id: "123e4567-e89b-42d3-a456-426614174000",
    ownerId: "123e4567-e89b-42d3-a456-426614174001",
    projectId: "123e4567-e89b-42d3-a456-426614174002",
    idempotencyKey: "request-12345678",
    state: "processing",
    attempt: 1,
    maxAttempts: 3,
    leaseToken: "123e4567-e89b-42d3-a456-426614174003",
    leaseExpiresAt: Date.now() + 60_000,
    providerRequestId: null,
    nextPollAt: null,
    sourceAsset: { jobId: "123e4567-e89b-42d3-a456-426614174004", outputIndex: 1 },
    output: null,
    failure: null,
    ...overrides,
  };
}

function makeStore(overrides: Partial<VideoJobStore> = {}) {
  const state = {
    job: makeJob(),
    completed: false,
    failed: false,
    cancelled: false,
    retries: 0,
    polls: [] as number[],
    sourceTtl: 0,
    persisted: false,
    cancellationRequested: false,
  };
  const store: VideoJobStore = {
    async claim() { return state.job; },
    async getSourceUrl(_job, ttl) { state.sourceTtl = ttl; return "https://storage.example/signed?token=fixture"; },
    async recordSubmission(job, _token, task) {
      state.job = { ...job, state: "submitted", providerRequestId: task.providerRequestId };
      return state.job;
    },
    async schedulePoll(job, _token, at, nextState) {
      state.polls.push(at);
      state.job = { ...job, state: nextState, nextPollAt: at };
    },
    async persistOutput(job, outputUrl) {
      assert.equal(outputUrl, "https://mock-video.invalid/output.mp4");
      state.persisted = true;
      return {
        path: `${job.ownerId}/${job.id}/video-${job.id}.mp4`,
        mimeType: "video/mp4",
        bytes: 20,
        providerOutputId: job.providerRequestId ?? "mock-request",
      };
    },
    async complete() { state.completed = true; },
    async completeWithoutOutput() { state.completed = true; },
    async fail() { state.failed = true; },
    async cancel() { state.cancelled = true; },
    async isCancellationRequested() { return state.cancellationRequested; },
    async releaseForRetry() { state.retries += 1; },
    ...overrides,
  };
  return { store, state };
}

function completedSourceJob(overrides: Partial<GenerationJobRow> = {}): GenerationJobRow {
  return {
    id: "123e4567-e89b-42d3-a456-426614174004",
    user_id: "123e4567-e89b-42d3-a456-426614174001",
    project_id: "123e4567-e89b-42d3-a456-426614174002",
    provider: "google_gemini",
    model: "gemini-3-pro-image",
    prompt: "A product image",
    negative_prompt: null,
    settings: {},
    status: "completed",
    error_message: null,
    provider_job_id: null,
    result_metadata: {
      images: [{
        path: "123e4567-e89b-42d3-a456-426614174001/123e4567-e89b-42d3-a456-426614174004/1-123e4567-e89b-42d3-a456-426614174005.png",
        mimeType: "image/png",
        bytes: 512,
      }],
      providerResponseIds: [],
    },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    completed_at: new Date().toISOString(),
    idempotency_key: null,
    attempt_count: 0,
    max_attempts: 3,
    available_at: new Date().toISOString(),
    lease_token: null,
    lease_expires_at: null,
    submitted_at: null,
    cancel_requested_at: null,
    estimated_cost_usd: null,
    request_location: null,
    provider_correlation_id: null,
    provider_expires_at: null,
    cancel_unavailable_at: null,
    ...overrides,
  };
}

test("owned source URL requires completed owner asset and produces a bounded signed URL", async () => {
  let signedPath = "";
  const result = await createOwnedVideoSourceUrl({
    actorId: "123e4567-e89b-42d3-a456-426614174001",
    assetId: "123e4567-e89b-42d3-a456-426614174004-1",
    async getJob() { return completedSourceJob(); },
    async createSignedUrl(path, ttl) {
      signedPath = `${path}:${ttl}`;
      return "https://storage.example/signed?token=opaque";
    },
    allowedStorageHosts: ["storage.example"],
  });
  assert.match(signedPath, /:300$/);
  assert.equal(result.expiresIn, 300);
  assert.equal(result.outputIndex, 1);
  await assert.rejects(() => createOwnedVideoSourceUrl({
    actorId: "123e4567-e89b-42d3-a456-426614174099",
    assetId: "123e4567-e89b-42d3-a456-426614174004-1",
    async getJob() { return completedSourceJob(); },
    async createSignedUrl() { throw new Error("must not sign"); },
    allowedStorageHosts: ["storage.example"],
  }), OwnedVideoSourceUnavailable);
});

test("uploaded source URL requires an owner-scoped persisted image and uses a short-lived signature", async () => {
  let signedPath = "";
  const sourceId = "123e4567-e89b-42d3-a456-426614174008";
  const result = await createOwnedVideoSourceUrl({
    actorId: "123e4567-e89b-42d3-a456-426614174001",
    assetId: `${sourceId}-1`,
    async getJob() { return null; },
    async getUploadedSource(id) {
      assert.equal(id, sourceId);
      return { path: `123e4567-e89b-42d3-a456-426614174001/${sourceId}/1-${sourceId}.jpg`, mimeType: "image/jpeg", bytes: 2048 };
    },
    async createSignedUrl(path, ttl) {
      signedPath = `${path}:${ttl}`;
      return "https://storage.example/signed?token=opaque";
    },
    allowedStorageHosts: ["storage.example"],
  });
  assert.equal(signedPath, `123e4567-e89b-42d3-a456-426614174001/${sourceId}/1-${sourceId}.jpg:300`);
  assert.equal(result.sourceJobId, sourceId);
});

test("owned source rejects uncompleted jobs, malformed metadata, and non-allowlisted signing hosts", async () => {
  const base = {
    actorId: "123e4567-e89b-42d3-a456-426614174001",
    assetId: "123e4567-e89b-42d3-a456-426614174004-1",
    async createSignedUrl() { return "https://evil.example/file"; },
    allowedStorageHosts: ["storage.example"],
  };
  await assert.rejects(() => createOwnedVideoSourceUrl({
    ...base,
    async getJob() { return completedSourceJob({ status: "processing" }); },
  }), OwnedVideoSourceUnavailable);
  await assert.rejects(() => createOwnedVideoSourceUrl({
    ...base,
    async getJob() { return completedSourceJob({ result_metadata: { images: [{ path: "forged", mimeType: "image/png", bytes: 3e8 }] } }); },
  }), OwnedVideoSourceUnavailable);
  await assert.rejects(() => createOwnedVideoSourceUrl({
    ...base,
    async getJob() { return completedSourceJob(); },
  }), OwnedVideoSourceUnavailable);
});

test("provider output URL and MP4 content are strictly validated", () => {
  assert.equal(validateProviderOutputUrl("https://cdn.provider.example/output.mp4", ["cdn.provider.example"]).hostname, "cdn.provider.example");
  for (const url of ["http://cdn.provider.example/output.mp4", "https://evil.example/output.mp4", "https://user:pass@cdn.provider.example/output.mp4", "https://cdn.provider.example:444/output.mp4"]) {
    assert.throws(() => validateProviderOutputUrl(url, ["cdn.provider.example"]), InvalidVideoProviderOutput);
  }
  const bytes = new Uint8Array(20);
  bytes.set([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70]);
  assert.deepEqual(validateVideoBytes("video/mp4", bytes), { mimeType: "video/mp4", bytes: 20 });
  assert.throws(() => validateVideoBytes("image/png", bytes), InvalidVideoProviderOutput);
});

test("output downloader refuses redirects/oversize and persists only validated bytes", async () => {
  let uploaded = false;
  let fetched = false;
  const bytes = new Uint8Array(20);
  bytes.set([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70]);
  const output = await persistProviderVideo({
    outputUrl: "https://cdn.provider.example/result",
    allowedHosts: ["cdn.provider.example"],
    async fetcher() {
      fetched = true;
      return new Response(bytes, { headers: { "content-type": "video/mp4", "content-length": "20" } });
    },
    async upload() { uploaded = true; },
    path: "owner/job/video-id.mp4",
    providerOutputId: "request-1",
    signal: new AbortController().signal,
  });
  assert.equal(uploaded, true);
  assert.equal(output.bytes, 20);
  fetched = false;
  await assert.rejects(() => persistProviderVideo({
    outputUrl: "https://untrusted.example/result",
    allowedHosts: ["cdn.provider.example"],
    async fetcher() {
      fetched = true;
      return new Response(bytes);
    },
    async upload() { assert.fail("untrusted output must not upload"); },
    path: "owner/job/video-id.mp4",
    providerOutputId: "request-1",
    signal: new AbortController().signal,
  }), InvalidVideoProviderOutput);
  assert.equal(fetched, false);
  await assert.rejects(() => persistProviderVideo({
    outputUrl: "https://cdn.provider.example/result",
    allowedHosts: ["cdn.provider.example"],
    async fetcher() { return new Response(null, { status: 302, headers: { location: "https://evil.example" } }); },
    async upload() { assert.fail("redirect output must not upload"); },
    path: "owner/job/video-id.mp4",
    providerOutputId: "request-1",
    signal: new AbortController().signal,
  }), InvalidVideoProviderOutput);
});

test("mock video submission is idempotent and no-fixture completion creates no fake output URL", async () => {
  const provider = createMockVideoProvider({ pollsBeforeCompletion: 1 });
  const seedJob = makeJob();
  await provider.submit({ job: seedJob, sourceUrl: "https://storage.example/source", idempotencyKey: seedJob.idempotencyKey, signal: new AbortController().signal });
  await provider.submit({ job: seedJob, sourceUrl: "https://storage.example/source", idempotencyKey: seedJob.idempotencyKey, signal: new AbortController().signal });
  assert.equal(provider.getSubmissionCount(), 1);
  const { store, state } = makeStore();
  const first = await processClaimedVideoJob({ job: state.job, workerId: "worker-a", provider, store, signal: new AbortController().signal, now: () => 1000 });
  assert.equal(first, "queued");
  assert.equal(provider.getSubmissionCount(), 1);
  const second = await processClaimedVideoJob({ job: state.job, workerId: "worker-a", provider, store, signal: new AbortController().signal, now: () => 2000 });
  assert.equal(second, "processing");
  assert.equal(state.job.state, "processing");
  const third = await processClaimedVideoJob({ job: state.job, workerId: "worker-a", provider, store, signal: new AbortController().signal, now: () => 3000 });
  assert.equal(third, "completed");
  assert.equal(state.persisted, false);
  assert.equal(state.completed, true);
  assert.equal(state.sourceTtl, 300);
  const completedTask = await provider.poll("mock-video-123e4567-e89b-42d3-a456-426614174000", new AbortController().signal);
  assert.equal(completedTask.outputUrl, undefined);
  assert.equal(completedTask.mockOutput, "no_fixture");
});

test("worker tick claims only through the durable store port and reports idle", async () => {
  let claimCount = 0;
  const provider = createMockVideoProvider();
  const empty = makeStore({
    async claim(_workerId, leaseMs) {
      claimCount += 1;
      assert.equal(leaseMs, 30_000);
      return null;
    },
  });
  assert.equal(await runVideoWorkerOnce({
    workerId: "worker-1",
    leaseMs: 30_000,
    provider,
    store: empty.store,
    signal: new AbortController().signal,
  }), "idle");
  assert.equal(claimCount, 1);
  assert.equal(provider.getSubmissionCount(), 0);
});

test("ambiguous provider submission timeout fails without resubmitting a potentially accepted paid job", async () => {
  const { store, state } = makeStore();
  const provider = createMockVideoProvider({
    beforeSubmit() {
      return new Promise<void>((_resolve, reject) => {
        setTimeout(() => reject(new Error("request aborted")), 30);
      });
    },
  });
  const abortableProvider = {
    ...provider,
    async submit(args: Parameters<typeof provider.submit>[0]) {
      await new Promise<void>((_resolve, reject) => {
        args.signal.addEventListener("abort", () => reject(args.signal.reason), { once: true });
      });
      throw new Error("unreachable");
    },
  };
  state.job = makeJob({ state: "queued" });
  assert.equal(await runVideoWorkerOnce({
    workerId: "worker-timeout",
    leaseMs: 1_000,
    timeoutMs: 10,
    provider: abortableProvider,
    store,
    signal: new AbortController().signal,
  }), "failed");
  assert.equal(state.retries, 0);
  assert.equal(state.failed, true);
  assert.equal(state.completed, false);
});

test("output persistence or completion failure never reports completed", async () => {
  const provider = createMockVideoProvider({
    pollsBeforeCompletion: 0,
    outputUrl: "https://mock-video.invalid/output.mp4",
  });
  const initial = makeJob({ state: "processing" });
  const submission = await provider.submit({ job: initial, sourceUrl: "https://storage.example/source", idempotencyKey: initial.idempotencyKey, signal: new AbortController().signal });
  initial.providerRequestId = submission.providerRequestId;
  const persistFailure = makeStore({
    async persistOutput() { throw new Error("storage unavailable"); },
  });
  assert.equal(await processClaimedVideoJob({ job: initial, workerId: "worker-a", provider, store: persistFailure.store, signal: new AbortController().signal }), "retry");
  assert.equal(persistFailure.state.completed, false);

  const completionFailure = makeStore({
    async complete() { throw new Error("RPC failed"); },
  });
  assert.equal(await processClaimedVideoJob({ job: initial, workerId: "worker-a", provider, store: completionFailure.store, signal: new AbortController().signal }), "retry");
  assert.equal(completionFailure.state.completed, false);
});

test("mock provider covers transient polls, terminal failure, and cancellation", async () => {
  const provider = createMockVideoProvider({ scenario: "transient_poll_failure" });
  const transient = makeStore();
  const transientJob = makeJob();
  const transientSubmission = await provider.submit({ job: transientJob, sourceUrl: "https://storage.example/source", idempotencyKey: transientJob.idempotencyKey, signal: new AbortController().signal });
  transient.state.job = makeJob({ state: "submitted", providerRequestId: transientSubmission.providerRequestId });
  assert.equal(await processClaimedVideoJob({ job: transient.state.job, workerId: "worker", provider, store: transient.store, signal: new AbortController().signal }), "retry");
  assert.equal(transient.state.retries, 1);

  const failedProvider = createMockVideoProvider({ scenario: "fail" });
  const failed = makeStore();
  const failedJob = makeJob();
  const failedSubmission = await failedProvider.submit({ job: failedJob, sourceUrl: "https://storage.example/source", idempotencyKey: failedJob.idempotencyKey, signal: new AbortController().signal });
  failed.state.job = makeJob({ state: "submitted", providerRequestId: failedSubmission.providerRequestId });
  assert.equal(await processClaimedVideoJob({ job: failed.state.job, workerId: "worker", provider: failedProvider, store: failed.store, signal: new AbortController().signal }), "failed");
  assert.equal(failed.state.failed, true);

  const cancelled = makeStore();
  cancelled.state.job = makeJob({ state: "submitted", providerRequestId: "mock-video-cancel" });
  cancelled.state.cancellationRequested = true;
  assert.equal(await processClaimedVideoJob({ job: cancelled.state.job, workerId: "worker", provider, store: cancelled.store, signal: new AbortController().signal }), "cancelled");
  assert.equal(cancelled.state.cancelled, true);
});

test("worker enforces the retry ceiling before transitioning to failed", async () => {
  const job = makeJob({ state: "submitted", providerRequestId: "mock-req", attempt: 2, maxAttempts: 3 });
  const provider: ReturnType<typeof createMockVideoProvider> = {
    ...createMockVideoProvider(),
    async poll() { throw new Error("persistent polling outage"); },
  };
  const { store, state } = makeStore();
  assert.equal(await processClaimedVideoJob({ job, workerId: "worker", provider, store, signal: new AbortController().signal }), "failed");
  assert.equal(state.failed, true);
  assert.equal(state.retries, 0);
});
