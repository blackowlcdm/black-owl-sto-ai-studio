import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createSourceImageUploadHandler,
  sourceImageStoragePath,
  validateSourceImage,
} from "../../src/lib/generation/source-image-upload";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0x00]);
const sourceId = "123e4567-e89b-42d3-a456-426614174000";

test("source image validation accepts matching PNG and JPEG signatures only", () => {
  assert.equal(validateSourceImage(png, "image/png"), "image/png");
  assert.equal(validateSourceImage(jpeg, "image/jpeg"), "image/jpeg");
  assert.equal(validateSourceImage(png, "image/jpeg"), null);
  assert.equal(validateSourceImage(new Uint8Array([1, 2, 3]), "image/png"), null);
  assert.equal(validateSourceImage(new Uint8Array(25 * 1024 * 1024 + 1), "image/png"), null);
});

test("upload handler requires an authenticated same-origin request and stores under the actor path", async () => {
  let stored: { ownerId: string; id: string; bytes: Uint8Array; mimeType: string } | null = null;
  const post = createSourceImageUploadHandler({
    async authenticate() { return "owner-123"; },
    createId: () => sourceId,
    async upload(ownerId, id, bytes, mimeType) { stored = { ownerId, id, bytes, mimeType }; },
  });
  const form = new FormData();
  form.set("sourceImage", new Blob([png], { type: "image/png" }), "source.png");
  const response = await post(new Request("https://studio.example/api/source-image-uploads", {
    method: "POST", headers: { origin: "https://studio.example" }, body: form,
  }));
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    sourceAssetId: `${sourceId}-1`, name: "source.png", mimeType: "image/png", bytes: png.byteLength,
  });
  assert.deepEqual(stored, { ownerId: "owner-123", id: sourceId, bytes: png, mimeType: "image/png" });
  assert.equal(sourceImageStoragePath("owner-123", sourceId, "image/png"), `owner-123/${sourceId}/1-${sourceId}.png`);
});

test("upload handler rejects unauthenticated and mismatched-origin callers", async () => {
  const form = new FormData();
  form.set("sourceImage", new Blob([png], { type: "image/png" }), "source.png");
  const unauthenticated = createSourceImageUploadHandler({ async authenticate() { return null; }, async upload() { assert.fail("must not store"); } });
  assert.equal((await unauthenticated(new Request("https://studio.example/api/source-image-uploads", {
    method: "POST", headers: { origin: "https://studio.example" }, body: form,
  }))).status, 401);

  const authenticated = createSourceImageUploadHandler({ async authenticate() { return "owner"; }, async upload() { assert.fail("must not store"); } });
  const crossOrigin = await authenticated(new Request("https://studio.example/api/source-image-uploads", {
    method: "POST", headers: { origin: "https://attacker.example" }, body: form,
  }));
  assert.equal(crossOrigin.status, 403);
});

test("upload handler reports unsupported content without storing it", async () => {
  const form = new FormData();
  form.set("sourceImage", new Blob([png], { type: "image/jpeg" }), "wrong.jpg");
  const post = createSourceImageUploadHandler({ async authenticate() { return "owner"; }, async upload() { assert.fail("must not store"); } });
  const response = await post(new Request("https://studio.example/api/source-image-uploads", {
    method: "POST", headers: { origin: "https://studio.example" }, body: form,
  }));
  assert.equal(response.status, 400);
});
