import assert from "node:assert/strict";
import { test } from "node:test";

import { createAssetView } from "../../src/lib/assets";
import { buildGenerationJobView } from "../../src/lib/generation/generation-result-view";
import { persistImageOutput } from "../../src/lib/generation/image-output-pipeline";
import type { GenerationJobRow } from "../../src/lib/supabase/database.types";
import type { ProviderExecutionResult } from "../../src/lib/generation/types";

const ownerId = "11111111-1111-4111-8111-111111111111";
const jobId = "22222222-2222-4222-8222-222222222222";
const projectId = "33333333-3333-4333-8333-333333333333";
const objectId = "44444444-4444-4444-8444-444444444444";

function imageResult(overrides: Partial<ProviderExecutionResult> = {}): ProviderExecutionResult {
  return {
    providerResponseId: "provider-response-1",
    assets: [{ kind: "image", mimeType: "image/png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), metadata: {} }],
    metadata: { providerResponseIds: ["provider-response-1"] },
    ...overrides,
  };
}

function createStorage(options: { failAt?: number } = {}) {
  const uploads: { path: string; bytes: Uint8Array; mimeType: string }[] = [];
  const removals: string[][] = [];
  return {
    uploads,
    removals,
    storage: {
      async upload(path: string, bytes: Uint8Array, mimeType: "image/png" | "image/jpeg") {
        uploads.push({ path, bytes, mimeType });
        if (uploads.length === options.failAt) throw new Error("storage rejected upload");
      },
      async remove(paths: readonly string[]) { removals.push([...paths]); },
    },
  };
}

const job: GenerationJobRow = {
  id: jobId,
  user_id: ownerId,
  project_id: projectId,
  provider: "google_gemini",
  model: "gemini-3.1-flash-image",
  prompt: "A calm landscape",
  negative_prompt: null,
  settings: { aspectRatio: "1:1", imageSize: "1K", numberOfOutputs: 1 },
  status: "completed",
  error_message: null,
  provider_job_id: "provider-response-1",
  provider_correlation_id: null,
  provider_expires_at: null,
  cancel_unavailable_at: null,
  result_metadata: {
    images: [{ path: `${ownerId}/${jobId}/1-${objectId}.png`, mimeType: "image/png", bytes: 8 }],
    providerResponseIds: ["provider-response-1"],
  },
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
  completed_at: "2026-12-01T00:00:10.000Z",
  idempotency_key: null,
  attempt_count: 0,
  max_attempts: 3,
  available_at: "2026-12-01T00:00:00.000Z",
  lease_token: null,
  lease_expires_at: null,
  submitted_at: null,
  cancel_requested_at: null,
  estimated_cost_usd: null,
  request_location: null,
};

test("image persistence stores validated PNG/JPEG outputs under owner/job scoped paths", async () => {
  const { storage, uploads } = createStorage();
  const persisted = await persistImageOutput({
    actorId: ownerId,
    jobId,
    result: imageResult(),
    storage,
    createObjectId: () => objectId,
  });

  const path = `${ownerId}/${jobId}/1-${objectId}.png`;
  assert.deepEqual(uploads.map((upload) => upload.path), [path]);
  assert.equal(uploads[0].mimeType, "image/png");
  assert.deepEqual(persisted.metadata.images, [{ path, mimeType: "image/png", bytes: 8 }]);
  assert.deepEqual(persisted.storagePaths, [path]);
  assert.equal(persisted.providerJobId, "provider-response-1");
});

test("invalid image metadata and oversized or empty files are rejected before upload", async () => {
  for (const invalid of [
    imageResult({ assets: [{ kind: "image", mimeType: "image/svg+xml", bytes: new Uint8Array([1]), metadata: {} }] }),
    imageResult({ assets: [{ kind: "image", mimeType: "image/png", bytes: new Uint8Array(), metadata: {} }] }),
    imageResult({ assets: [{ kind: "image", mimeType: "image/png", bytes: new Uint8Array([1, 2, 3]), metadata: {} }] }),
    imageResult({ assets: [{ kind: "image", mimeType: "image/png", bytes: new Uint8Array(25 * 1024 * 1024 + 1), metadata: {} }] }),
    imageResult({ metadata: { providerResponseIds: ["x".repeat(513)] } }),
  ]) {
    const { storage, uploads } = createStorage();
    await assert.rejects(() => persistImageOutput({
      actorId: ownerId,
      jobId,
      result: invalid,
      storage,
      createObjectId: () => objectId,
    }));
    assert.equal(uploads.length, 0);
  }
});

test("partial storage failure removes only paths allocated to this job", async () => {
  const { storage, uploads, removals } = createStorage({ failAt: 2 });
  let id = 0;
  await assert.rejects(() => persistImageOutput({
    actorId: ownerId,
    jobId,
    result: imageResult({
      assets: [
        { kind: "image", mimeType: "image/png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), metadata: {} },
        { kind: "image", mimeType: "image/jpeg", bytes: new Uint8Array([0xff, 0xd8, 0xff, 0x01]), metadata: {} },
      ],
    }),
    storage,
    createObjectId: () => (++id === 1 ? objectId : "55555555-5555-4555-8555-555555555555"),
  }));
  assert.equal(uploads.length, 2);
  assert.deepEqual(removals, [[...uploads.map(({ path }) => path)]]);
});

test("completed job views sign only validated paths belonging to the job owner and job", async () => {
  const signed: string[] = [];
  const view = await buildGenerationJobView({
    ...job,
    result_metadata: {
      images: [
        { path: `${ownerId}/${jobId}/1-${objectId}.png`, mimeType: "image/png", bytes: 3 },
        { path: `99999999-9999-4999-8999-999999999999/${jobId}/2-${objectId}.png`, mimeType: "image/png", bytes: 3 },
        { path: `${ownerId}/66666666-6666-4666-8666-666666666666/3-${objectId}.png`, mimeType: "image/png", bytes: 3 },
      ],
    },
  }, async (image) => {
    signed.push(image.path);
    return { url: "https://signed.invalid/preview", downloadUrl: "https://signed.invalid/download" };
  });

  assert.deepEqual(signed, [`${ownerId}/${jobId}/1-${objectId}.png`]);
  assert.equal(view.images.length, 1);
  assert.equal(view.images[0].url, "https://signed.invalid/preview");
  assert.equal(view.project_id, projectId);
  assert.equal(view.id, jobId);
});

test("asset view retains owner, project, generation-job and output-index linkage", () => {
  const image = {
    path: `${ownerId}/${jobId}/1-${objectId}.png`,
    mimeType: "image/png" as const,
    bytes: 3,
    url: "https://signed.invalid/preview",
    downloadUrl: "https://signed.invalid/download",
  };
  const asset = createAssetView(job, image, 1, "STO Campaign");
  assert.equal(asset.ownerId, ownerId);
  assert.equal(asset.projectId, projectId);
  assert.equal(asset.generationJobId, jobId);
  assert.equal(asset.outputIndex, 1);
  assert.equal(asset.storagePath, image.path);
});

test("non-completed jobs never produce signed asset links", async () => {
  let signed = false;
  const view = await buildGenerationJobView({ ...job, status: "failed", result_metadata: job.result_metadata }, async () => {
    signed = true;
    return { url: "https://signed.invalid/preview", downloadUrl: null };
  });
  assert.equal(signed, false);
  assert.deepEqual(view.images, []);
});
