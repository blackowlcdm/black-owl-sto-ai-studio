import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildHiggsfieldI2vBody,
  getHiggsfieldI2vModel,
  HIGGSFIELD_I2V_MODELS,
  validateHiggsfieldI2vSettings,
} from "../../src/lib/generation/providers/higgsfield-i2v-catalog";

function model(id: string) {
  const found = getHiggsfieldI2vModel(id);
  assert.ok(found, `missing model ${id}`);
  return found;
}

test("catalog ids and paths are unique, well formed, and defaults are valid", () => {
  const ids = new Set<string>();
  const paths = new Set<string>();
  for (const entry of HIGGSFIELD_I2V_MODELS) {
    assert.match(entry.id, /^higgsfield-[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.match(entry.path, /^[a-z0-9][a-z0-9._/-]*[a-z0-9]$/);
    assert.ok(!ids.has(entry.id), `duplicate id ${entry.id}`);
    assert.ok(!paths.has(entry.path), `duplicate path ${entry.path}`);
    ids.add(entry.id);
    paths.add(entry.path);
    const defaults = validateHiggsfieldI2vSettings(entry, {});
    assert.ok(defaults.ok, `defaults invalid for ${entry.id}`);
  }
  assert.equal(HIGGSFIELD_I2V_MODELS.length, 22);
});

test("defaults are filled and seed is omitted unless provided", () => {
  const result = validateHiggsfieldI2vSettings(model("higgsfield-wan-30-i2v"), {});
  assert.deepEqual(result, {
    ok: true,
    settings: {
      duration: 5,
      resolution: "1080p",
      aspect_ratio: "adaptive",
      generate_audio: true,
      enable_thinking: false,
    },
  });
});

test("unknown fields, wrong types, and out-of-range values are rejected", () => {
  const kling = model("higgsfield-kling-25-pro-i2v");
  assert.deepEqual(validateHiggsfieldI2vSettings(kling, { duration: 7 }), { ok: false, field: "duration" });
  assert.deepEqual(validateHiggsfieldI2vSettings(kling, { cfg_scale: 0.555 }), { ok: false, field: "cfg_scale" });
  assert.deepEqual(validateHiggsfieldI2vSettings(kling, { cfg_scale: "0.5" }), { ok: false, field: "cfg_scale" });
  assert.deepEqual(validateHiggsfieldI2vSettings(kling, { resolution: "720p" }), { ok: false, field: "resolution" });
  assert.deepEqual(validateHiggsfieldI2vSettings(kling, { negative_prompt: "x".repeat(2001) }), { ok: false, field: "negative_prompt" });
  assert.deepEqual(validateHiggsfieldI2vSettings(kling, []), { ok: false, field: null });
  const seedance = model("higgsfield-seedance-25-i2v");
  assert.deepEqual(validateHiggsfieldI2vSettings(seedance, { duration: 31 }), { ok: false, field: "duration" });
  assert.deepEqual(validateHiggsfieldI2vSettings(seedance, { duration: 4.5 }), { ok: false, field: "duration" });
  assert.deepEqual(validateHiggsfieldI2vSettings(seedance, { generate_audio: "yes" }), { ok: false, field: "generate_audio" });
  assert.deepEqual(
    validateHiggsfieldI2vSettings(model("higgsfield-pixverse-v6-i2v"), { seed: 2_147_483_648 }),
    { ok: false, field: "seed" },
  );
});

test("request body uses the model's source field and the trimmed prompt", () => {
  const sourceUrl = "https://example.supabase.co/storage/v1/object/sign/x.png";
  const kling = buildHiggsfieldI2vBody(model("higgsfield-kling-25-pro-i2v"), {
    sourceUrl, prompt: "  slow push in  ", settings: { duration: 10 },
  });
  assert.deepEqual(kling, {
    ok: true,
    body: { image_url: sourceUrl, prompt: "slow push in", duration: 10, cfg_scale: 0.5, negative_prompt: "" },
  });
  const o3 = buildHiggsfieldI2vBody(model("higgsfield-kling-o3-first-frame"), {
    sourceUrl, prompt: "orbit", settings: {},
  });
  assert.ok(o3.ok);
  assert.equal(o3.body.first_frame_url, sourceUrl);
  assert.equal("image_url" in o3.body, false);
});

test("request body is refused for empty or too-short prompts and invalid settings", () => {
  const ltx = model("higgsfield-ltx-25-pro-i2v");
  assert.deepEqual(buildHiggsfieldI2vBody(ltx, { sourceUrl: "https://a.test/x.png", prompt: "a", settings: {} }), { ok: false });
  assert.deepEqual(buildHiggsfieldI2vBody(ltx, { sourceUrl: "https://a.test/x.png", prompt: "   ", settings: {} }), { ok: false });
  assert.deepEqual(buildHiggsfieldI2vBody(ltx, { sourceUrl: "https://a.test/x.png", prompt: "dolly in", settings: { fps: 48 } }), { ok: false });
});
