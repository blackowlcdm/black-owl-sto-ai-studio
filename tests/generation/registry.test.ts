import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MODEL_REGISTRY,
  PROVIDER_REGISTRY,
  getModel,
  getModelsForWorkflow,
  getModelsWithCapability,
  resolveDefaultModel,
  validateModelRegistry,
  type WorkflowId,
} from "../../src/lib/generation/model-registry";
import {
  generationProviderAdapters,
  getGenerationProviderAdapter,
} from "../../src/lib/generation/provider-registry";
import { resolveGenerationProvider } from "../../src/lib/generation/generation-orchestrator";
import { createVideoProviderRegistry } from "../../src/lib/generation/provider-registry";

test("provider and model identifiers are unique and registry validation is clean", () => {
  const providerIds = PROVIDER_REGISTRY.map((provider) => provider.id);
  const modelIds = MODEL_REGISTRY.map((model) => model.id);

  assert.equal(new Set(providerIds).size, providerIds.length);
  assert.equal(new Set(modelIds).size, modelIds.length);
  assert.deepEqual(validateModelRegistry(), []);
  assert.ok(MODEL_REGISTRY.every((model) => providerIds.includes(model.providerId)));
});

test("workflow filters and defaults only expose selectable compatible models", () => {
  const imageModels = getModelsForWorkflow("image", { selectableOnly: true });
  const videoModels = getModelsForWorkflow("image_to_video", { selectableOnly: true });

  assert.ok(imageModels.every((model) => (model.workflows as readonly WorkflowId[]).includes("image")));
  assert.ok(videoModels.every((model) => (model.workflows as readonly WorkflowId[]).includes("image_to_video")));
  assert.equal(resolveDefaultModel("image")?.id, "mock-image-standard");
  assert.equal(resolveDefaultModel("image_to_video")?.id, "mock-video-standard");
  assert.equal(resolveDefaultModel("text_to_video"), null);
  assert.deepEqual(
    getModelsForWorkflow("text_to_video", { statuses: ["unavailable"] }).map((model) => model.id),
    ["seedance-2.5-text-to-video"],
  );
});

test("capability filters are limited to compatible workflows", () => {
  const textVideoModels = getModelsWithCapability("text_to_video", "text_to_video");
  assert.deepEqual(textVideoModels.map((model) => model.id), ["seedance-2.5-text-to-video"]);
  assert.equal(getModelsWithCapability("text_to_video", "image_to_video").length, 0);
});

test("provider resolution keeps configured providers inactive and unavailable models blocked", () => {
  const gemini = resolveGenerationProvider("gemini-3.1-flash-image", "image", generationProviderAdapters);
  const seedance = resolveGenerationProvider("seedance-2.5-text-to-video", "text_to_video", generationProviderAdapters);

  assert.equal(gemini.readiness, "configured_unverified");
  assert.equal(gemini.executionReadiness, "requires_explicit_activation");
  assert.equal(gemini.requiresDatabaseVerification, true);
  assert.equal(seedance.readiness, "unavailable");
  assert.equal(seedance.adapter, null);
  assert.equal(getModel("does-not-exist"), undefined);
  assert.equal(getGenerationProviderAdapter("local_mock")?.id, "local_mock");
  assert.equal(getGenerationProviderAdapter("google_gemini")?.id, "google_gemini");
  assert.equal(getGenerationProviderAdapter("higgsfield"), null);
});

test("video provider registry dispatches lifecycle calls by persisted provider identity", async () => {
  const calls: string[] = [];
  const makeProvider = (name: string) => ({
    async submit() { calls.push(`${name}:submit`); return { providerRequestId: `${name}-request`, state: "queued" as const }; },
    async poll() { calls.push(`${name}:poll`); return { providerRequestId: `${name}-request`, state: "processing" as const }; },
    async cancel() { calls.push(`${name}:cancel`); },
  });
  const registry = createVideoProviderRegistry({ local_mock: makeProvider("mock"), higgsfield: makeProvider("higgsfield") });
  const job = {
    id: "job", ownerId: "owner", projectId: null, idempotencyKey: "idem-key-123", providerId: "higgsfield",
    state: "queued" as const, attempt: 0, maxAttempts: 3, leaseToken: "lease", leaseExpiresAt: null,
    providerRequestId: null, nextPollAt: null, sourceAsset: { jobId: "source", outputIndex: 1 }, output: null, failure: null,
  };
  await registry.submit({ job, sourceUrl: "https://storage.example/source.jpg", idempotencyKey: job.idempotencyKey, signal: new AbortController().signal });
  await registry.poll("higgsfield-request", new AbortController().signal, job);
  await registry.cancel("higgsfield-request", new AbortController().signal, job);
  assert.deepEqual(calls, ["higgsfield:submit", "higgsfield:poll", "higgsfield:cancel"]);
});
