import assert from "node:assert/strict";
import { test } from "node:test";

import { MODEL_REGISTRY, getModel, validateModelRegistry } from "../../src/lib/generation/model-registry";
import {
  HIGGSFIELD_VIDEO_ENDPOINTS,
  HIGGSFIELD_VIDEO_MODELS,
  buildHiggsfieldVideoRequest,
} from "../../src/lib/generation/providers/higgsfield-video-schemas";

const options = { allowedMediaHosts: new Set(["assets.example.test"]) };
const assetUrl = (name: string) => `https://assets.example.test/${name}?token=short-lived`;

test("six Higgsfield endpoint definitions remain registered and only documented Kling Pro is selectable", () => {
  assert.equal(HIGGSFIELD_VIDEO_MODELS.length, 6);
  assert.equal(new Set(HIGGSFIELD_VIDEO_MODELS.map((model) => model.id)).size, 6);
  assert.deepEqual(validateModelRegistry(), []);
  for (const definition of HIGGSFIELD_VIDEO_MODELS) {
    const model = getModel(definition.id);
    assert.ok(model);
    assert.equal(model.providerId, "higgsfield");
    assert.equal(model.status, definition.id === "higgsfield-kling-25-pro-i2v" ? "configured" : "unavailable");
    assert.equal(model.selectableInMockUi, definition.id === "higgsfield-kling-25-pro-i2v");
    assert.equal(
      model.extension && "endpoint" in model.extension ? model.extension.endpoint : undefined,
      definition.endpoint,
    );
  }
  assert.equal(MODEL_REGISTRY.filter((model) => model.providerId === "higgsfield").length, 7);

  const standard = HIGGSFIELD_VIDEO_MODELS.find((model) => model.id === "higgsfield-kling-25-standard-i2v");
  assert.deepEqual(standard?.fields.map((field) => field.name), [
    "image", "prompt", "duration", "cfg_scale", "negative_prompt",
  ]);
  const seedance = HIGGSFIELD_VIDEO_MODELS.find((model) => model.id === "higgsfield-seedance-25-i2v");
  const seedanceFieldNames: readonly string[] = seedance?.fields.map((field) => field.name) ?? [];
  assert.equal(seedanceFieldNames.includes("negative_prompt") || seedanceFieldNames.includes("cfg_scale"), false);
  const motion = HIGGSFIELD_VIDEO_MODELS.find((model) => model.id === "higgsfield-kling-26-motion-control");
  assert.equal(motion?.fields.some((field) => field.name === "duration"), false);
});

test("Kling 2.5 Standard and Pro serialize their shared schema and defaults", () => {
  for (const modelId of ["higgsfield-kling-25-standard-i2v", "higgsfield-kling-25-pro-i2v"] as const) {
    const result = buildHiggsfieldVideoRequest(modelId, {
      image_url: assetUrl("source.jpg"),
      prompt: "Slow camera push",
    }, options);
    assert.equal(result.success, true);
    if (!result.success) return;
    assert.deepEqual(result.input, {
      image_url: assetUrl("source.jpg"),
      prompt: "Slow camera push",
      duration: 5,
      cfg_scale: 0.5,
      negative_prompt: "",
    });
  }
  assert.equal(HIGGSFIELD_VIDEO_ENDPOINTS.kling25StandardI2v, "kling-video/v2.5-turbo/standard/image-to-video");
  assert.equal(HIGGSFIELD_VIDEO_ENDPOINTS.kling25ProI2v, "kling-video/v2.5-turbo/pro/image-to-video");
});

test("Kling 2.5 rejects unsupported fields and out-of-range values", () => {
  assert.deepEqual(buildHiggsfieldVideoRequest("higgsfield-kling-25-standard-i2v", {
    image_url: assetUrl("source.jpg"), prompt: "move", aspect_ratio: "16:9",
  }, options), { success: false, error: "unsupported_field" });
  assert.deepEqual(buildHiggsfieldVideoRequest("higgsfield-kling-25-pro-i2v", {
    image_url: assetUrl("source.jpg"), prompt: "move", cfg_scale: 0.505,
  }, options), { success: false, error: "invalid_request" });
});

test("Seedance I2V applies only documented defaults and rejects unsupported negative prompts", () => {
  const result = buildHiggsfieldVideoRequest("higgsfield-seedance-25-i2v", {
    image_url: assetUrl("start.png"),
  }, options);
  assert.equal(result.success, true);
  if (result.success) {
    assert.deepEqual(result.input, {
      image_url: assetUrl("start.png"), duration: 5, resolution: "720p",
      bitrate_mode: "high", generate_audio: true,
    });
  }
  assert.deepEqual(buildHiggsfieldVideoRequest("higgsfield-seedance-25-i2v", {
    image_url: assetUrl("start.png"), negative_prompt: "blur",
  }, options), { success: false, error: "unsupported_field" });
});

test("Seedance reference-to-video keeps reference order and enforces array, total, and duration limits", () => {
  const images = [assetUrl("first.png"), assetUrl("second.png")];
  const result = buildHiggsfieldVideoRequest("higgsfield-seedance-25-reference", {
    images,
    videos: [assetUrl("ref.mp4")],
    video_durations: [30],
    audio: [assetUrl("ref.wav")],
    audio_durations: [10],
  }, options);
  assert.equal(result.success, true);
  if (result.success) {
    assert.deepEqual(result.input, {
      duration: 5,
      image_urls: images,
      video_urls: [assetUrl("ref.mp4")],
      audio_urls: [assetUrl("ref.wav")],
      resolution: "720p",
      aspect_ratio: "16:9",
      bitrate_mode: "high",
      generate_audio: true,
    });
  }
  assert.deepEqual(buildHiggsfieldVideoRequest("higgsfield-seedance-25-reference", {
    images: [], videos: [], audio: [],
  }, options), { success: false, error: "invalid_reference_count" });
  assert.deepEqual(buildHiggsfieldVideoRequest("higgsfield-seedance-25-reference", {
    videos: [assetUrl("long.mp4")], video_durations: [30.1],
  }, options), { success: false, error: "invalid_media_duration" });
  assert.deepEqual(buildHiggsfieldVideoRequest("higgsfield-seedance-25-reference", {
    videos: [assetUrl("ref.mp4")], video_durations: 12,
  }, options), { success: false, error: "invalid_request" });
  assert.deepEqual(buildHiggsfieldVideoRequest("higgsfield-seedance-25-reference", {
    images: Array.from({ length: 31 }, (_, index) => assetUrl(`${index}.png`)),
  }, options), { success: false, error: "invalid_reference_count" });
});

test("Kling Omni enforces prompt maximum and requires known account-owned elements", () => {
  const base = { prompt: "A short motion", images: [assetUrl("ref.png")] };
  const allowed = { ...options, ownedElementIds: new Set(["12345"]) };
  const result = buildHiggsfieldVideoRequest("higgsfield-kling-omni-image-reference", {
    ...base, elements: ["12345"],
  }, allowed);
  assert.equal(result.success, true);
  if (result.success) assert.deepEqual(result.input, {
    prompt: "A short motion", mode: "pro", duration: 5,
    elements: ["12345"], image_urls: [assetUrl("ref.png")], aspect_ratio: "16:9",
  });
  assert.deepEqual(buildHiggsfieldVideoRequest("higgsfield-kling-omni-image-reference", {
    prompt: "x".repeat(2501),
  }, options), { success: false, error: "invalid_request" });
  assert.deepEqual(buildHiggsfieldVideoRequest("higgsfield-kling-omni-image-reference", {
    ...base, elements: ["12345"],
  }, options), { success: false, error: "unowned_element" });
});

test("Kling Motion Control enforces source media limits and omits duration from provider payload", () => {
  const result = buildHiggsfieldVideoRequest("higgsfield-kling-26-motion-control", {
    image_url: assetUrl("character.png"), image_bytes: 1024, image_width: 1024, image_height: 1024,
    video_url: assetUrl("motion.mp4"), video_bytes: 20 * 1024 * 1024, video_duration_seconds: 12,
  }, options);
  assert.equal(result.success, true);
  if (result.success) {
    assert.deepEqual(result.input, {
      image_url: assetUrl("character.png"), video_url: assetUrl("motion.mp4"),
      prompt: "", keep_original_sound: "yes", character_orientation: "video",
    });
    assert.equal("duration" in result.input, false);
  }
  assert.deepEqual(buildHiggsfieldVideoRequest("higgsfield-kling-26-motion-control", {
    image_url: assetUrl("character.png"), image_bytes: 10 * 1024 * 1024 + 1,
    image_width: 1024, image_height: 1024, video_url: assetUrl("motion.mp4"),
    video_bytes: 20 * 1024 * 1024, video_duration_seconds: 12,
  }, options), { success: false, error: "invalid_motion_media" });
  assert.deepEqual(buildHiggsfieldVideoRequest("higgsfield-kling-26-motion-control", {
    image_url: assetUrl("character.png"), image_bytes: 1024, image_width: 1024, image_height: 1024,
    video_url: assetUrl("motion.mp4"), video_bytes: 101 * 1024 * 1024, video_duration_seconds: 12,
  }, options), { success: false, error: "motion_video_requires_compression" });
});

test("all model payloads reject untrusted media hosts and arbitrary URL schemes", () => {
  assert.deepEqual(buildHiggsfieldVideoRequest("higgsfield-seedance-25-i2v", {
    image_url: "https://attacker.example/image.png",
  }, options), { success: false, error: "invalid_media_url" });
  assert.deepEqual(buildHiggsfieldVideoRequest("higgsfield-kling-25-standard-i2v", {
    image_url: "http://assets.example.test/image.png", prompt: "move",
  }, options), { success: false, error: "invalid_media_url" });
  assert.deepEqual(buildHiggsfieldVideoRequest("higgsfield-kling-25-standard-i2v", {
    image_url: "https://localhost/image.png", prompt: "move",
  }, { allowedMediaHosts: new Set(["localhost"]) }), { success: false, error: "invalid_media_url" });
});
