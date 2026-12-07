import assert from "node:assert/strict";
import { test } from "node:test";

import { createMockGenerationProvider } from "../../src/lib/generation/providers/mock";
import type { ProviderExecutionInput } from "../../src/lib/generation/types";

const context = {
  jobId: "job-1",
  actorId: "user-1",
  signal: new AbortController().signal,
  timeoutMs: 1000,
};

const imageInput: ProviderExecutionInput = {
  workflow: "image",
  modelId: "mock-image-standard",
  prompt: "Soft light on a product",
  settings: { aspectRatio: "1:1", imageSize: "1K", numberOfOutputs: 2 },
};

test("mock image results are deterministic and normalized", async () => {
  const provider = createMockGenerationProvider();
  const first = await provider.execute(imageInput, context);
  const second = await provider.execute(imageInput, context);

  assert.deepEqual(first, second);
  assert.equal(first.assets.length, 2);
  assert.ok(first.assets.every((asset) => asset.kind === "image" && asset.reference?.startsWith("mock://image/")));
  assert.equal(first.metadata.mock, true);
});

test("mock image-to-video returns a normalized video preview reference", async () => {
  const provider = createMockGenerationProvider();
  const input: ProviderExecutionInput = {
    workflow: "image_to_video",
    modelId: "mock-video-standard",
    prompt: "Slow camera pan",
    source: { assetId: "source-1" },
    settings: { duration: "5s", aspectRatio: "16:9", resolution: "720p" },
  };
  const result = await provider.execute(input, context);
  assert.deepEqual(result, await provider.execute(input, context));

  assert.equal(result.assets.length, 1);
  assert.equal(result.assets[0].kind, "video");
  assert.equal(result.assets[0].mimeType, "video/mock");
  assert.equal(result.metadata.mock, true);
});

test("mock provider does not invoke fetch and supports controlled failure simulation", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error("Network must not be used by mock provider.");
  }) as typeof fetch;

  try {
    await createMockGenerationProvider().execute(imageInput, context);
    assert.equal(fetchCalls, 0);

    const failing = createMockGenerationProvider({
      beforeExecute() {
        throw new Error("controlled mock failure");
      },
    });
    await assert.rejects(() => failing.execute(imageInput, context), /controlled mock failure/);
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
