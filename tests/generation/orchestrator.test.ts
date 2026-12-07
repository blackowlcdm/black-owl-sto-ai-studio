import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createGenerationOrchestrator,
  GenerationServiceException,
} from "../../src/lib/generation/generation-orchestrator";
import { MODEL_REGISTRY } from "../../src/lib/generation/model-registry";
import { createMockGenerationProvider } from "../../src/lib/generation/providers/mock";
import { GenerationAdapterError } from "../../src/lib/generation/types";
import type {
  GenerationJobFailure,
  GenerationJobPersistence,
  GenerationRequest,
  PersistedGenerationOutput,
  ProviderExecutionResult,
} from "../../src/lib/generation/types";

type TestJob = { id: string; status: string };
type PersistenceOptions = {
  failCreate?: boolean;
  failPersist?: boolean;
  failComplete?: boolean;
  sourceAllowed?: boolean;
};

function createPersistence(options: PersistenceOptions = {}) {
  const calls: string[] = [];
  const persistence: GenerationJobPersistence<TestJob> = {
    async createQueued(actorId, request) {
      void request;
      calls.push(`queued:${actorId}`);
      if (options.failCreate) throw new Error("persistence create failure");
      return { id: "job-1", status: "queued" };
    },
    async markProcessing(jobId, actorId) {
      calls.push(`processing:${jobId}:${actorId}`);
      return { id: jobId, status: "processing" };
    },
    async persistOutput(jobId, actorId, result) {
      calls.push(`persist:${jobId}:${actorId}`);
      if (options.failPersist) throw new Error("persistence output failure");
      return {
        assets: result.assets,
        metadata: result.metadata,
        providerJobId: result.providerResponseId,
      };
    },
    async markCompleted(jobId, actorId, output: PersistedGenerationOutput) {
      void output;
      calls.push(`completed:${jobId}:${actorId}`);
      if (options.failComplete) throw new Error("persistence completion failure");
      return { id: jobId, status: "completed" };
    },
    async markFailed(jobId, actorId, failure: GenerationJobFailure) {
      calls.push(`failed:${jobId}:${actorId}:${failure.category}`);
      return { id: jobId, status: "failed" };
    },
    async cleanupOutput() {
      calls.push("cleanup");
    },
    async validateSource() {
      return options.sourceAllowed ?? false;
    },
  };
  return { calls, persistence };
}

const imageRequest: GenerationRequest = {
  workflow: "image",
  modelId: "mock-image-standard",
  prompt: "A calm landscape",
  negativePrompt: null,
  projectId: null,
  settings: { aspectRatio: "1:1", imageSize: "1K", numberOfOutputs: 2 },
};

test("orchestrator resolves and invokes the mock adapter through valid job lifecycle", async () => {
  const { calls, persistence } = createPersistence();
  const adapter = createMockGenerationProvider();
  let invoked = 0;
  const wrappedAdapter = {
    ...adapter,
    async execute(...args: Parameters<typeof adapter.execute>) {
      invoked += 1;
      return adapter.execute(...args);
    },
  };
  const orchestrator = createGenerationOrchestrator({ adapters: [wrappedAdapter], persistence });
  const job = await orchestrator.execute("owner-1", imageRequest);

  assert.equal(job.status, "completed");
  assert.equal(invoked, 1);
  assert.deepEqual(calls, [
    "queued:owner-1",
    "processing:job-1:owner-1",
    "persist:job-1:owner-1",
    "completed:job-1:owner-1",
  ]);
});

test("invalid requests are rejected before adapter invocation or job creation", async () => {
  const { calls, persistence } = createPersistence();
  const mock = createMockGenerationProvider();
  let invoked = false;
  const adapter = {
    ...mock,
    async execute(...args: Parameters<typeof mock.execute>) {
      invoked = true;
      return mock.execute(...args);
    },
  };
  const orchestrator = createGenerationOrchestrator({ adapters: [adapter], persistence });

  await assert.rejects(() => orchestrator.execute("owner-1", {
    ...imageRequest,
    settings: { ...imageRequest.settings, imageSize: "4K" },
  }), (error: unknown) => error instanceof GenerationServiceException && error.category === "invalid_request");
  assert.equal(invoked, false);
  assert.equal(calls.length, 0);
});

test("image-to-video mock lifecycle requires and validates source ownership", async () => {
  const request: GenerationRequest = {
    workflow: "image_to_video",
    modelId: "mock-video-standard",
    prompt: "Slow pan",
    projectId: null,
    source: { assetId: "source-1" },
    settings: { duration: "5s", aspectRatio: "16:9", resolution: "720p" },
  };
  const denied = createPersistence({ sourceAllowed: false });
  const orchestrator = createGenerationOrchestrator({
    adapters: [createMockGenerationProvider()],
    persistence: denied.persistence,
  });
  await assert.rejects(
    () => orchestrator.execute("owner-1", request),
    (error: unknown) => error instanceof GenerationServiceException && error.category === "authentication_failure",
  );
  assert.equal(denied.calls.length, 0);

  const allowed = createPersistence({ sourceAllowed: true });
  const allowedService = createGenerationOrchestrator({
    adapters: [createMockGenerationProvider()],
    persistence: allowed.persistence,
  });
  assert.equal((await allowedService.execute("owner-1", request)).status, "completed");
});

test("configured real provider is not called without explicit activation", async () => {
  const model = MODEL_REGISTRY.find((entry) => entry.id === "gemini-3.1-flash-image");
  assert.ok(model);
  const { calls, persistence } = createPersistence();
  let invoked = false;
  const adapter = {
    id: "google_gemini" as const,
    supportedWorkflows: ["image"] as const,
    capabilities: model.capabilities,
    getReadiness: () => "configured_unverified" as const,
    async execute(): Promise<ProviderExecutionResult> {
      invoked = true;
      throw new Error("must not execute");
    },
  };
  const orchestrator = createGenerationOrchestrator({ adapters: [adapter], persistence });
  const request = {
    ...imageRequest,
    modelId: "gemini-3.1-flash-image",
    settings: { aspectRatio: "1:1", imageSize: "1K", numberOfOutputs: 1 },
  };

  await assert.rejects(() => orchestrator.execute("owner-1", request), (error: unknown) =>
    error instanceof GenerationServiceException && error.category === "model_unavailable",
  );
  assert.equal(invoked, false);
  assert.equal(calls.length, 0);
});

test("explicit activation still requires verified persistence before execution", async () => {
  const model = MODEL_REGISTRY.find((entry) => entry.id === "gemini-3.1-flash-image");
  assert.ok(model);
  const { calls, persistence } = createPersistence();
  let invoked = false;
  const adapter = {
    id: "google_gemini" as const,
    supportedWorkflows: ["image"] as const,
    capabilities: model.capabilities,
    getReadiness: () => "configured_unverified" as const,
    async execute(): Promise<ProviderExecutionResult> {
      invoked = true;
      throw new Error("must not execute");
    },
  };
  const orchestrator = createGenerationOrchestrator({
    adapters: [adapter],
    persistence,
    explicitProviderActivation: ["google_gemini"],
  });

  await assert.rejects(() => orchestrator.execute("owner-1", {
    ...imageRequest,
    modelId: "gemini-3.1-flash-image",
    settings: { aspectRatio: "1:1", imageSize: "1K", numberOfOutputs: 1 },
  }), (error: unknown) => error instanceof GenerationServiceException && error.category === "persistence_failure");
  assert.equal(invoked, false);
  assert.equal(calls.length, 0);
});

test("credential requirement is reported without inspecting or exposing credential values", async () => {
  const model = MODEL_REGISTRY.find((entry) => entry.id === "gemini-3.1-flash-image");
  assert.ok(model);
  const { calls, persistence } = createPersistence();
  let invoked = false;
  const adapter = {
    id: "google_gemini" as const,
    supportedWorkflows: ["image"] as const,
    capabilities: model.capabilities,
    getReadiness: () => "requires_credentials" as const,
    async execute(): Promise<ProviderExecutionResult> {
      invoked = true;
      throw new Error("must not execute");
    },
  };
  const orchestrator = createGenerationOrchestrator({
    adapters: [adapter],
    persistence,
    explicitProviderActivation: ["google_gemini"],
    databaseVerifiedProviders: ["google_gemini"],
  });

  await assert.rejects(() => orchestrator.execute("owner-1", {
    ...imageRequest,
    modelId: "gemini-3.1-flash-image",
    settings: { aspectRatio: "1:1", imageSize: "1K", numberOfOutputs: 1 },
  }), (error: unknown) => error instanceof GenerationServiceException && error.category === "provider_configuration_missing");
  assert.equal(invoked, false);
  assert.equal(calls.length, 0);
});

test("unavailable Seedance model is rejected before job creation", async () => {
  const { calls, persistence } = createPersistence();
  const orchestrator = createGenerationOrchestrator({
    adapters: [createMockGenerationProvider()],
    persistence,
  });
  const request: GenerationRequest = {
    workflow: "text_to_video",
    modelId: "seedance-2.5-text-to-video",
    prompt: "A scene",
    projectId: null,
    settings: { duration: "5s", aspectRatio: "16:9", resolution: "720p" },
  };

  await assert.rejects(() => orchestrator.execute("owner-1", request), (error: unknown) =>
    error instanceof GenerationServiceException && error.category === "model_unavailable",
  );
  assert.equal(calls.length, 0);
});

test("provider errors normalize safely and transition the job to failed", async () => {
  const { calls, persistence } = createPersistence();
  const adapter = createMockGenerationProvider({
    beforeExecute() {
      throw new GenerationAdapterError({
        category: "rate_limited",
        message: "Provider is temporarily rate limiting requests.",
        retryable: true,
        providerStatus: 429,
      });
    },
  });
  const orchestrator = createGenerationOrchestrator({ adapters: [adapter], persistence });

  await assert.rejects(() => orchestrator.execute("owner-1", imageRequest), (error: unknown) =>
    error instanceof GenerationServiceException &&
    error.category === "rate_limited" &&
    error.publicMessage === "Provider is temporarily rate limiting requests.",
  );
  assert.ok(calls.some((call) => call.endsWith(":rate_limited")));
});

test("persistence failures transition processing jobs to failed and clean partial output", async () => {
  const { calls, persistence } = createPersistence({ failComplete: true });
  const orchestrator = createGenerationOrchestrator({
    adapters: [createMockGenerationProvider()],
    persistence,
  });

  await assert.rejects(() => orchestrator.execute("owner-1", imageRequest), (error: unknown) =>
    error instanceof GenerationServiceException && error.category === "persistence_failure",
  );
  assert.ok(calls.includes("cleanup"));
  assert.ok(calls.some((call) => call.endsWith(":persistence_failure")));
});

test("output persistence failure is recorded as failed without claiming completion", async () => {
  const { calls, persistence } = createPersistence({ failPersist: true });
  const orchestrator = createGenerationOrchestrator({
    adapters: [createMockGenerationProvider()],
    persistence,
  });

  await assert.rejects(() => orchestrator.execute("owner-1", imageRequest), (error: unknown) =>
    error instanceof GenerationServiceException && error.category === "persistence_failure",
  );
  assert.equal(calls.includes("completed:job-1:owner-1"), false);
  assert.ok(calls.some((call) => call.endsWith(":persistence_failure")));
});

test("invalid provider output is rejected before persistence", async () => {
  const { calls, persistence } = createPersistence();
  const model = MODEL_REGISTRY.find((entry) => entry.id === "mock-image-standard");
  assert.ok(model);
  const adapter = {
    id: "local_mock" as const,
    supportedWorkflows: ["image"] as const,
    capabilities: model.capabilities,
    getReadiness: () => "mock_available" as const,
    async execute(): Promise<ProviderExecutionResult> {
      return {
        providerResponseId: null,
        assets: [{ kind: "image", mimeType: "application/json", reference: "mock://bad", metadata: {} }],
        metadata: {},
      };
    },
  };
  const orchestrator = createGenerationOrchestrator({ adapters: [adapter], persistence });

  await assert.rejects(() => orchestrator.execute("owner-1", {
    ...imageRequest,
    settings: { ...imageRequest.settings, numberOfOutputs: 1 },
  }), (error: unknown) => error instanceof GenerationServiceException && error.category === "output_validation_failure");
  assert.equal(calls.some((call) => call.startsWith("persist:")), false);
});

test("timeout and caller cancellation fail safely without provider output persistence", async () => {
  const model = MODEL_REGISTRY.find((entry) => entry.id === "mock-image-standard");
  assert.ok(model);
  const slowAdapter = {
    id: "local_mock" as const,
    supportedWorkflows: ["image"] as const,
    capabilities: model.capabilities,
    getReadiness: () => "mock_available" as const,
    async execute(): Promise<ProviderExecutionResult> {
      return new Promise(() => undefined);
    },
  };
  const timeoutStore = createPersistence();
  const timeoutService = createGenerationOrchestrator({
    adapters: [slowAdapter],
    persistence: timeoutStore.persistence,
    timeoutMs: 5,
  });
  await assert.rejects(() => timeoutService.execute("owner-1", {
    ...imageRequest,
    settings: { ...imageRequest.settings, numberOfOutputs: 1 },
  }), (error: unknown) => error instanceof GenerationServiceException && error.category === "provider_timeout");
  assert.equal(timeoutStore.calls.some((call) => call.startsWith("persist:")), false);

  const cancelStore = createPersistence();
  const cancelService = createGenerationOrchestrator({
    adapters: [slowAdapter],
    persistence: cancelStore.persistence,
    timeoutMs: 1000,
  });
  const controller = new AbortController();
  const execution = cancelService.execute("owner-1", {
    ...imageRequest,
    settings: { ...imageRequest.settings, numberOfOutputs: 1 },
  }, controller.signal);
  controller.abort(new DOMException("Caller cancelled", "AbortError"));
  await assert.rejects(() => execution, (error: unknown) => error instanceof GenerationServiceException && error.category === "cancelled");
  assert.equal(cancelStore.calls.some((call) => call.startsWith("persist:")), false);
});
