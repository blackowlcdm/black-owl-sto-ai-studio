import assert from "node:assert/strict";
import { test } from "node:test";

import {
  GenerationServiceException,
  validateGenerationRequest,
} from "../../src/lib/generation/generation-orchestrator";

const imageRequest = {
  workflow: "image",
  modelId: "mock-image-standard",
  prompt: "A quiet studio portrait",
  negativePrompt: null,
  projectId: null,
  settings: { aspectRatio: "1:1", imageSize: "1K", numberOfOutputs: 2 },
};

test("valid image contract normalizes prompt and settings", () => {
  const result = validateGenerationRequest({ ...imageRequest, prompt: "  portrait  " });
  assert.equal(result.success, true);
  if (result.success && result.request.workflow === "image") {
    assert.equal(result.request.prompt, "portrait");
    assert.equal(result.request.settings.numberOfOutputs, 2);
  }
});

test("workflow contracts remain distinct and require their inputs", () => {
  const imageToVideo = validateGenerationRequest({
    workflow: "image_to_video",
    modelId: "mock-video-standard",
    prompt: "Slow pan",
    projectId: null,
    source: { assetId: "source-1" },
    settings: { duration: "5s", aspectRatio: "16:9", resolution: "720p" },
  });
  const textToVideo = validateGenerationRequest({
    workflow: "text_to_video",
    modelId: "seedance-2.5-text-to-video",
    prompt: "A scene",
    projectId: null,
    settings: { duration: "5s", aspectRatio: "16:9", resolution: "720p" },
  });
  const missingSource = validateGenerationRequest({
    workflow: "image_to_video",
    modelId: "mock-video-standard",
    prompt: "Slow pan",
    projectId: null,
    settings: { duration: "5s", aspectRatio: "16:9", resolution: "720p" },
  });

  assert.equal(imageToVideo.success, true);
  assert.equal(textToVideo.success, true);
  assert.equal(missingSource.success, false);
});

test("unsupported workflows, models, settings, and capabilities are rejected", () => {
  const invalidWorkflow = validateGenerationRequest({ ...imageRequest, workflow: "audio" });
  const incompatibleModel = validateGenerationRequest({
    ...imageRequest,
    workflow: "image_to_video",
  });
  const unsupportedSize = validateGenerationRequest({
    ...imageRequest,
    settings: { ...imageRequest.settings, imageSize: "4K" },
  });
  const providerSpecificField = validateGenerationRequest({
    ...imageRequest,
    settings: { ...imageRequest.settings, providerConfig: { raw: true } },
  });
  const missingSetting = validateGenerationRequest({
    ...imageRequest,
    settings: { aspectRatio: "1:1", imageSize: "1K" },
  });

  assert.equal(invalidWorkflow.success, false);
  assert.equal(incompatibleModel.success, false);
  assert.equal(unsupportedSize.success, false);
  assert.equal(providerSpecificField.success, false);
  assert.equal(missingSetting.success, false);
});

test("validation failures use stable safe service errors", () => {
  const result = validateGenerationRequest(null);
  assert.equal(result.success, false);
  if (!result.success) {
    assert.ok(result.error instanceof GenerationServiceException);
    assert.equal(result.error.category, "invalid_request");
    assert.equal(result.error.publicMessage, "Generation request must be an object.");
  }
});
