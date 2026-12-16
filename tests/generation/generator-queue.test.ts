import assert from "node:assert/strict";
import test from "node:test";

import {
  createHiggsfieldVideoHandlers,
  MAX_ACTIVE_VIDEO_JOBS,
  type RegenerationSource,
  type VideoJobSnapshot,
} from "../../src/lib/generation/higgsfield-video-api";
import {
  formatElapsed,
  generatorVideoStatus,
  ownVideoPath,
  toGeneratorVideoJob,
} from "../../src/lib/generator-video-jobs-core";

const owner = "123e4567-e89b-42d3-a456-426614174001";
const originalId = "123e4567-e89b-42d3-a456-426614174010";
const newJobId = "123e4567-e89b-42d3-a456-426614174011";

const source: RegenerationSource = {
  modelId: "higgsfield-kling-30-pro-i2v",
  prompt: "Turn to camera",
  projectId: null,
  settings: {
    sourceAsset: { jobId: "123e4567-e89b-42d3-a456-426614174002", outputIndex: 1 },
    duration: 5, sound: "off", cfg_scale: 0.5,
  },
};

function handlers(countActive: (actorId: string) => Promise<number>) {
  const creates: unknown[] = [];
  const counted: string[] = [];
  const handler = createHiggsfieldVideoHandlers({
    async authenticate() { return owner; },
    ready() { return true; },
    async countActive(actorId) { counted.push(actorId); return countActive(actorId); },
    async create(input) {
      creates.push(input);
      const job: VideoJobSnapshot = {
        id: newJobId, user_id: input.actorId, provider: "higgsfield", model: input.modelId, prompt: input.prompt,
        status: "queued", error_message: null, created_at: "2026-12-16T00:00:00Z", completed_at: null, result_metadata: {},
      };
      return job;
    },
    async get() { return null; },
    async requestCancellation() { return false; },
    async run() {},
    async signOutput() { return null; },
    async getRegenerationSource() { return source; },
  });
  return { handler, creates, counted };
}

function regenerate(handler: ReturnType<typeof handlers>["handler"]) {
  return handler.regenerate(new Request(`https://studio.example.test/api/video-jobs/${originalId}/regenerate`, {
    method: "POST",
    headers: { origin: "https://studio.example.test", "content-type": "application/json" },
    body: JSON.stringify({ mode: "create", idempotencyKey: "queue-key-1234" }),
  }), originalId);
}

test("a new video is accepted while the person has fewer than the limit in progress", async () => {
  const state = handlers(async () => MAX_ACTIVE_VIDEO_JOBS - 1);
  const response = await regenerate(state.handler);
  assert.equal(response.status, 202);
  assert.equal(state.creates.length, 1);
  assert.deepEqual(state.counted, [owner]);
});

test("the limit refuses a new video before anything is created", async () => {
  assert.equal(MAX_ACTIVE_VIDEO_JOBS, 4);
  const state = handlers(async () => MAX_ACTIVE_VIDEO_JOBS);
  const response = await regenerate(state.handler);
  assert.equal(response.status, 429);
  assert.match((await response.json() as { error: string }).error, /4 videos in progress/);
  assert.equal(state.creates.length, 0);
});

test("a failed count refuses the job instead of skipping the limit", async () => {
  const state = handlers(async () => { throw new Error("db down"); });
  const response = await regenerate(state.handler);
  assert.equal(response.status, 503);
  assert.equal(state.creates.length, 0);
});

test("generator jobs map statuses, ambiguous errors, and model names", () => {
  assert.equal(generatorVideoStatus("submitted"), "queued");
  assert.equal(generatorVideoStatus("weird"), null);
  const row = {
    id: newJobId, model: "higgsfield-kling-30-pro-i2v", prompt: "Walk", status: "completed",
    error_message: null, created_at: "2026-12-16T00:00:00Z", completed_at: "2026-12-16T00:03:00Z",
    project_id: null, cancel_unavailable_at: null,
  };
  const job = toGeneratorVideoJob(row, "https://signed.example/video");
  assert.equal(job?.modelLabel, "Kling 3.0 Pro");
  assert.equal(job?.videoUrl, "https://signed.example/video");
  const running = toGeneratorVideoJob({ ...row, status: "processing" }, "https://ignored.example");
  assert.equal(running?.videoUrl, null);
  const ambiguous = toGeneratorVideoJob({ ...row, status: "failed", error_message: "provider_submission_outcome_unknown" }, null);
  assert.equal(ambiguous?.retryAllowed, false);
  assert.match(ambiguous?.error ?? "", /request ID was not saved/);
});

test("only the worker's exact video path is signed, and elapsed time reads naturally", () => {
  const path = `${owner}/${newJobId}/video-${newJobId}.mp4`;
  assert.equal(ownVideoPath(owner, newJobId, { video: { path } }), path);
  assert.equal(ownVideoPath(owner, newJobId, { video: { path: `${owner}/other.mp4` } }), null);
  assert.equal(ownVideoPath(owner, newJobId, null), null);
  const start = Date.parse("2026-12-16T00:00:00Z");
  assert.equal(formatElapsed("2026-12-16T00:00:00Z", start + 185_000), "3m 05s");
  assert.equal(formatElapsed("2026-12-16T00:00:00Z", start + 3_900_000), "1h 05m");
  assert.equal(formatElapsed("2026-12-16T00:00:00Z", start - 5_000), "0m 00s");
});
