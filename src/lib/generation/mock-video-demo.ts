import { randomUUID } from "node:crypto";

import { createMockVideoProvider, type MockVideoScenario } from "./providers/mock-video";
import { runVideoWorkerOnce, type VideoJob, type VideoJobStore } from "./video-infrastructure";

export type MockVideoSource = {
  kind: "upload" | "history";
  assetId: string;
  name: string;
  mimeType: string;
  bytes: number;
};

export type MockVideoDemoJob = VideoJob & {
  modelId: string;
  prompt: string;
  settings: Record<string, string | number | boolean>;
  sourceImage: MockVideoSource;
  cancelRequested?: boolean;
  mockOutput?: {
    kind: "video";
    available: false;
    label: "Mock output metadata";
    message: string;
  };
};

export type MockVideoJobView = {
  id: string;
  status: "queued" | "processing" | "completed" | "failed" | "cancelled";
  provider: "local_mock";
  modelId: string;
  prompt: string;
  settings: Record<string, string | number | boolean>;
  sourceImage: MockVideoSource;
  createdAt: string;
  error: string | null;
  output: MockVideoDemoJob["mockOutput"] | null;
};

const noFixtureMessage =
  "The mock lifecycle completed successfully. No playable video fixture or file is configured.";

export function createMockVideoDemoService(options: {
  scenario?: Extract<MockVideoScenario, "complete" | "fail">;
} = {}) {
  const jobs = new Map<string, MockVideoDemoJob>();
  const createdAt = new Map<string, string>();
  let demoNow = Date.now();
  let workerTargetJobId: string | null = null;
  let workerQueue: Promise<void> = Promise.resolve();
  const provider = createMockVideoProvider({
    scenario: options.scenario ?? "complete",
    pollsBeforeCompletion: 1,
  });

  const store: VideoJobStore = {
    async claim(_workerId, leaseMs) {
      const now = demoNow;
      for (const job of jobs.values()) {
        if (
          job.id === workerTargetJobId &&
          (job.state === "queued" || job.state === "submitted" || job.state === "processing") &&
          (job.nextPollAt === null || job.nextPollAt <= now) &&
          (job.leaseExpiresAt === null || job.leaseExpiresAt <= now)
        ) {
          job.leaseToken = randomUUID();
          job.leaseExpiresAt = now + leaseMs;
          return job;
        }
      }
      return null;
    },
    async getSourceUrl(job) {
      return `mock-source-${job.id}`;
    },
    async recordSubmission(job, _leaseToken, task) {
      job.providerRequestId = task.providerRequestId;
      job.state = "submitted";
      return job;
    },
    async schedulePoll(job, _leaseToken, nextPollAt, state) {
      job.state = state;
      job.nextPollAt = nextPollAt;
      job.leaseToken = null;
      job.leaseExpiresAt = null;
    },
    async persistOutput() {
      throw new Error("This mock demo has no video fixture to persist.");
    },
    async complete(job, _leaseToken, output) {
      job.output = output;
      job.state = "completed";
      job.leaseToken = null;
      job.leaseExpiresAt = null;
    },
    async completeWithoutOutput(job) {
      job.output = null;
      (job as MockVideoDemoJob).mockOutput = {
        kind: "video",
        available: false,
        label: "Mock output metadata",
        message: noFixtureMessage,
      };
      job.state = "completed";
      job.leaseToken = null;
      job.leaseExpiresAt = null;
    },
    async fail(job, _leaseToken, code) {
      job.failure = { code, message: code === "mock_provider_failure" ? "The mock provider simulated a failure." : "The mock job failed." };
      job.state = "failed";
      job.leaseToken = null;
      job.leaseExpiresAt = null;
    },
    async cancel(job) {
      job.state = "cancelled";
      job.leaseToken = null;
      job.leaseExpiresAt = null;
    },
    async isCancellationRequested(job) {
      return Boolean((job as MockVideoDemoJob).cancelRequested);
    },
    async releaseForRetry(job, _leaseToken, delayMs) {
      job.attempt += 1;
      job.state = "queued";
      job.nextPollAt = demoNow + delayMs;
      job.leaseToken = null;
      job.leaseExpiresAt = null;
    },
  };

  function toView(job: MockVideoDemoJob): MockVideoJobView {
    return {
      id: job.id,
      status: job.state === "submitted" ? "queued" : job.state,
      provider: "local_mock",
      modelId: job.modelId,
      prompt: job.prompt,
      settings: job.settings,
      sourceImage: job.sourceImage,
      createdAt: createdAt.get(job.id) ?? new Date().toISOString(),
      error: job.failure?.message ?? null,
      output: job.mockOutput ?? null,
    };
  }

  return {
    submit(input: {
      ownerId: string;
      modelId: string;
      prompt: string;
      settings: Record<string, string | number | boolean>;
      sourceImage: MockVideoSource;
    }) {
      const id = randomUUID();
      const job: MockVideoDemoJob = {
        id,
        ownerId: input.ownerId,
        projectId: null,
        idempotencyKey: `demo-${randomUUID()}`,
        state: "queued",
        attempt: 0,
        maxAttempts: 3,
        leaseToken: null,
        leaseExpiresAt: null,
        providerRequestId: null,
        nextPollAt: null,
        sourceAsset: { jobId: input.sourceImage.assetId, outputIndex: 1 },
        output: null,
        failure: null,
        sourceImage: input.sourceImage,
        settings: input.settings,
        modelId: input.modelId,
        prompt: input.prompt,
      };
      jobs.set(id, job);
      createdAt.set(id, new Date().toISOString());
      return toView(job);
    },
    get(ownerId: string, jobId: string) {
      const job = jobs.get(jobId);
      return job?.ownerId === ownerId ? toView(job) : null;
    },
    requestCancellation(ownerId: string, jobId: string) {
      const job = jobs.get(jobId);
      if (!job || job.ownerId !== ownerId || ["completed", "failed", "cancelled"].includes(job.state)) {
        return null;
      }
      job.cancelRequested = true;
      return toView(job);
    },
    async poll(ownerId: string, jobId: string) {
      const job = jobs.get(jobId);
      if (!job || job.ownerId !== ownerId) return null;
      if (job.state !== "completed" && job.state !== "failed" && job.state !== "cancelled") {
        demoNow = Math.max(demoNow + 1_000, job.nextPollAt ?? demoNow);
        const tick = workerQueue.then(async () => {
          workerTargetJobId = jobId;
          try {
            await runVideoWorkerOnce({
              workerId: "local-mock-demo",
              leaseMs: 30_000,
              provider,
              store,
              signal: new AbortController().signal,
              now: () => demoNow,
            });
          } finally {
            workerTargetJobId = null;
          }
        });
        workerQueue = tick.catch(() => undefined);
        await tick;
      }
      return toView(job);
    },
    getSubmissionCount() {
      return provider.getSubmissionCount();
    },
  };
}

export type MockVideoDemoService = ReturnType<typeof createMockVideoDemoService>;
