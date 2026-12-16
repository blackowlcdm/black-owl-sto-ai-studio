import assert from "node:assert/strict";
import { test } from "node:test";

import { createVideoAssetView } from "../../src/lib/assets";
import { buildGenerationJobView } from "../../src/lib/generation/generation-result-view";
import { createHiggsfieldEstimateHandler } from "../../src/lib/generation/higgsfield-estimate-api";
import { defaultHiggsfieldFormValues, toHiggsfieldSettings } from "../../src/lib/generation/higgsfield-form";
import { getHiggsfieldI2vModel } from "../../src/lib/generation/providers/higgsfield-i2v-catalog";
import type { GenerationJobRow } from "../../src/lib/supabase/database.types";

const ownerId = "11111111-1111-4111-8111-111111111111";
const jobId = "22222222-2222-4222-8222-222222222222";
const videoPath = `${ownerId}/${jobId}/video-${jobId}.mp4`;

const videoJob: GenerationJobRow = {
  id: jobId, user_id: ownerId, project_id: null, provider: "higgsfield", model: "higgsfield-wan-30-i2v",
  prompt: "Slow push in on the product", negative_prompt: null, settings: {}, status: "completed",
  error_message: null, provider_job_id: null, provider_correlation_id: null, provider_expires_at: null,
  cancel_unavailable_at: null,
  result_metadata: { video: { path: videoPath, mimeType: "video/mp4", bytes: 2048, providerOutputId: "x" } },
  created_at: "2026-12-16T00:00:00.000Z", updated_at: "2026-12-16T00:00:00.000Z",
  completed_at: "2026-12-16T00:02:00.000Z", idempotency_key: null, attempt_count: 0, max_attempts: 3,
  available_at: "2026-12-16T00:00:00.000Z", lease_token: null, lease_expires_at: null, submitted_at: null,
  cancel_requested_at: null,
  estimated_cost_usd: null,
  request_location: null,
};

function model(id: string) {
  const found = getHiggsfieldI2vModel(id);
  assert.ok(found);
  return found;
}

test("completed video jobs expose only the worker's private video path, signed", async () => {
  const signed: string[] = [];
  const view = await buildGenerationJobView(videoJob, async () => { throw new Error("no images expected"); },
    async (video) => { signed.push(video.path); return { url: "https://signed.test/v", downloadUrl: "https://signed.test/d" }; });
  assert.deepEqual(signed, [videoPath]);
  assert.deepEqual(view.video, { path: videoPath, mimeType: "video/mp4", bytes: 2048, url: "https://signed.test/v", downloadUrl: "https://signed.test/d" });
  const asset = createVideoAssetView(videoJob, view.video!, null);
  assert.equal(asset.id, `${jobId}-1`);
  assert.equal(asset.mimeType, "video/mp4");
  assert.match(asset.filename, /\.mp4$/);
  assert.equal(asset.videoUrl, "https://signed.test/v");
});

test("foreign, malformed, or unfinished video metadata is ignored", async () => {
  const sign = async () => ({ url: "https://signed.test/v", downloadUrl: null });
  const noImages = async () => { throw new Error("no images expected"); };
  for (const result_metadata of [
    { video: { path: `${ownerId}/other-job/video-${jobId}.mp4`, mimeType: "video/mp4", bytes: 10 } },
    { video: { path: videoPath, mimeType: "video/webm", bytes: 10 } },
    { video: { path: videoPath, mimeType: "video/mp4", bytes: 0 } },
    { video: "not an object" },
  ]) {
    assert.equal((await buildGenerationJobView({ ...videoJob, result_metadata }, noImages, sign)).video, null);
  }
  assert.equal((await buildGenerationJobView({ ...videoJob, status: "processing" }, noImages, sign)).video, null);
});

test("form values convert to typed catalog settings and report the failing field", () => {
  const wan = model("higgsfield-wan-30-i2v");
  const values = defaultHiggsfieldFormValues(wan);
  assert.equal(values.seed, "");
  assert.deepEqual(toHiggsfieldSettings(wan, { ...values, duration: "8", generate_audio: "false" }), {
    ok: true,
    settings: { duration: 8, resolution: "1080p", aspect_ratio: "adaptive", generate_audio: false, enable_thinking: false },
  });
  const withSeed = toHiggsfieldSettings(wan, { ...values, seed: "42" });
  assert.ok(withSeed.ok && withSeed.settings.seed === 42);
  const badDuration = toHiggsfieldSettings(wan, { ...values, duration: "" });
  assert.ok(!badDuration.ok && /Duration/.test(badDuration.message));
  const kling = model("higgsfield-kling-25-pro-i2v");
  const enumNumber = toHiggsfieldSettings(kling, { ...defaultHiggsfieldFormValues(kling), duration: "10" });
  assert.ok(enumNumber.ok && enumNumber.settings.duration === 10);
});

function estimateRequest(body: unknown, origin = "https://studio.example.test") {
  return new Request("https://studio.example.test/api/video-jobs/estimate", {
    method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
  });
}

test("estimate handler sends catalog settings to the model's estimate path and returns USD", async () => {
  const calls: Array<{ url: string; body: string; auth: string | null }> = [];
  const handler = createHiggsfieldEstimateHandler({
    async authenticate() { return ownerId; },
    credentials() { return "key-id:key-secret"; },
    async signSource(actorId, assetId) {
      return actorId === ownerId && assetId === `${jobId}-1` ? "https://storage.example.test/signed/source.png" : null;
    },
    async fetcher(input, init) {
      calls.push({ url: String(input), body: String(init?.body), auth: new Headers(init?.headers).get("Authorization") });
      return Response.json({ usd: "0.42" });
    },
  });
  const response = await handler(estimateRequest({
    modelId: "higgsfield-seedance-25-i2v", sourceAssetId: `${jobId}-1`, settings: { duration: 8 },
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { modelId: "higgsfield-seedance-25-i2v", usd: "0.42" });
  assert.equal(calls[0].url, "https://api.higgsfield.ai/estimate/bytedance/seedance-2.5/image-to-video");
  assert.equal(calls[0].auth, "Key key-id:key-secret");
  const sent = JSON.parse(calls[0].body);
  assert.equal(sent.duration, 8);
  assert.equal(sent.image_url, "https://storage.example.test/signed/source.png");
  assert.equal(typeof sent.prompt, "string");
  const firstFrame = await handler(estimateRequest({
    modelId: "higgsfield-kling-o3-first-frame", sourceAssetId: `${jobId}-1`, settings: {},
  }));
  assert.equal(firstFrame.status, 200);
  assert.equal(JSON.parse(calls[1].body).first_frame_url, "https://storage.example.test/signed/source.png");
});

test("estimate handler fails closed without leaking provider details", async () => {
  let calls = 0;
  const make = (options: { user?: string | null; credentials?: string | null; reply?: Response; owned?: boolean }) =>
    createHiggsfieldEstimateHandler({
      async authenticate() { return options.user === undefined ? ownerId : options.user; },
      credentials() { return options.credentials === undefined ? "k:s" : options.credentials; },
      async signSource() { return options.owned === false ? null : "https://storage.example.test/signed/source.png"; },
      async fetcher() { calls += 1; return options.reply ?? Response.json({ usd: "1" }); },
    });
  const body = { modelId: "higgsfield-wan-30-i2v", sourceAssetId: `${jobId}-1`, settings: {} };
  assert.equal((await make({})(estimateRequest(body, "https://evil.test"))).status, 403);
  assert.equal((await make({ user: null })(estimateRequest(body))).status, 401);
  assert.equal((await make({ credentials: null })(estimateRequest(body))).status, 503);
  assert.equal((await make({})(estimateRequest({ modelId: "unknown", settings: {} }))).status, 400);
  assert.equal((await make({})(estimateRequest({ ...body, settings: { duration: 99 } }))).status, 400);
  assert.equal((await make({})(estimateRequest({ ...body, sourceAssetId: "" }))).status, 400);
  assert.equal((await make({ owned: false })(estimateRequest(body))).status, 404);
  assert.equal(calls, 0);
  const providerError = await make({ reply: Response.json({ detail: "secret account detail" }, { status: 422 }) })(estimateRequest(body));
  assert.equal(providerError.status, 502);
  assert.doesNotMatch(await providerError.text(), /secret account detail/);
  assert.equal((await make({ reply: Response.json({ usd: 1 }) })(estimateRequest(body))).status, 502);
});
