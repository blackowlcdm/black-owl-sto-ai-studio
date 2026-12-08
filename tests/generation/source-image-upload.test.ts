import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createStagingSourceImageDiagnosticHandler,
  createSourceImageUploadHandler,
  hasValidSourceImageUploadOrigin,
  isStagingSourceImageDiagnosticEnabled,
  logSourceImageStorageFailure,
  SOURCE_IMAGE_DIAGNOSTIC_MAX_BYTES,
  sourceImageStoragePath,
  sourceImageDiagnosticStoragePath,
  STAGING_SUPABASE_PROJECT_REF,
  type SourceImageStorageFailureDetails,
  validateSourceImage,
} from "../../src/lib/generation/source-image-upload";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0x00]);
const sourceId = "123e4567-e89b-42d3-a456-426614174000";
const stagingEnvironment = {
  VERCEL_ENV: "preview",
  VERCEL_GIT_COMMIT_REF: "staging",
  NEXT_PUBLIC_SUPABASE_URL: `https://${STAGING_SUPABASE_PROJECT_REF}.supabase.co`,
};

function diagnosticRequest(file = new File([png], "diagnostic.png", { type: "image/png" })) {
  const form = new FormData();
  form.set("sourceImage", file);
  return new Request("https://studio.example/api/source-image-uploads/diagnostic", {
    method: "POST",
    headers: { origin: "https://studio.example" },
    body: form,
  });
}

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

test("storage upload failures retain the generic API response", async () => {
  const form = new FormData();
  form.set("sourceImage", new Blob([png], { type: "image/png" }), "source.png");
  const post = createSourceImageUploadHandler({
    async authenticate() { return "owner"; },
    async upload() { throw new Error("private storage detail"); },
    createId: () => sourceId,
  });
  const response = await post(new Request("https://studio.example/api/source-image-uploads", {
    method: "POST", headers: { origin: "https://studio.example" }, body: form,
  }));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "The source image could not be stored. Try again." });
});

test("storage diagnostics use fixed messages without logging sensitive values", () => {
  const logged: Array<{ event: string; details: SourceImageStorageFailureDetails }> = [];
  const error = Object.assign(new Error(
    `https://storage.example/object?token=url-secret Authorization: Bearer bearer-secret ${sourceId}/private-name.png access_token=token-secret service_role_key=role-secret data:image/png;base64,aW1hZ2UtYnl0ZXM=`,
  ), { name: "StorageApiError", code: "AccessDenied", status: 403 });

  logSourceImageStorageFailure(error, (event, details) => logged.push({ event, details }));

  assert.equal(logged.length, 1);
  assert.equal(logged[0].event, "Source image storage upload failed.");
  assert.deepEqual(logged[0].details, {
    errorCode: "AccessDenied",
    httpStatus: 403,
    message: "Storage denied the source image upload.",
    bucketName: "generation-results",
    operation: "upload",
  });
  const serializedLog = JSON.stringify(logged);
  for (const secret of ["url-secret", "bearer-secret", "private-name.png", "token-secret", "role-secret", "aW1hZ2UtYnl0ZXM="]) {
    assert.equal(serializedLog.includes(secret), false);
  }
});

test("unknown Storage error codes are normalized without logging raw code or message", () => {
  const logged: Array<{ event: string; details: SourceImageStorageFailureDetails }> = [];
  const error = Object.assign(new Error("private user-id and credential details"), {
    name: "StorageApiError",
    code: "user-secret-token",
    status: 403,
  });

  logSourceImageStorageFailure(error, (event, details) => logged.push({ event, details }));

  assert.deepEqual(logged[0].details, {
    errorCode: "unknown",
    httpStatus: 403,
    message: "Unknown source image Storage error.",
    bucketName: "generation-results",
    operation: "upload",
  });
  assert.equal(JSON.stringify(logged).includes("user-secret-token"), false);
  assert.equal(JSON.stringify(logged).includes("private user-id"), false);
});

test("Storage diagnostics never log signed URLs or credential-bearing error messages", () => {
  const logged: Array<{ event: string; details: SourceImageStorageFailureDetails }> = [];
  const error = Object.assign(new Error(
    "https://storage.example/sign/object?token=signed-secret Authorization: Bearer access-secret",
  ), { name: "StorageApiError", code: "AccessDenied", status: 403 });

  logSourceImageStorageFailure(error, (event, details) => logged.push({ event, details }));

  assert.equal(logged[0].details.message, "Storage denied the source image upload.");
  const serializedLog = JSON.stringify(logged);
  assert.equal(serializedLog.includes("signed-secret"), false);
  assert.equal(serializedLog.includes("access-secret"), false);
  assert.equal(serializedLog.includes("storage.example"), false);
});

test("non-Storage exceptions are logged only as generic diagnostics", () => {
  const logged: Array<{ event: string; details: SourceImageStorageFailureDetails }> = [];
  const error = Object.assign(new Error("https://private.example/user-secret?token=private"), {
    code: "AccessDenied",
    status: 403,
  });

  logSourceImageStorageFailure(error, (event, details) => logged.push({ event, details }));

  assert.deepEqual(logged[0].details, {
    errorCode: "unknown",
    httpStatus: null,
    message: "Unknown source image Storage error.",
    bucketName: "generation-results",
    operation: "upload",
  });
  const serializedLog = JSON.stringify(logged);
  for (const secret of ["AccessDenied", "private.example", "user-secret", "private"]) {
    assert.equal(serializedLog.includes(secret), false);
  }
});

test("staging diagnostic is enabled only for the staging Preview deployment and project", () => {
  assert.equal(isStagingSourceImageDiagnosticEnabled(stagingEnvironment), true);
  assert.equal(isStagingSourceImageDiagnosticEnabled({ ...stagingEnvironment, VERCEL_ENV: "production" }), false);
  assert.equal(isStagingSourceImageDiagnosticEnabled({ ...stagingEnvironment, VERCEL_GIT_COMMIT_REF: "main" }), false);
  assert.equal(isStagingSourceImageDiagnosticEnabled({
    ...stagingEnvironment,
    NEXT_PUBLIC_SUPABASE_URL: "https://other-project.supabase.co",
  }), false);
  assert.equal(isStagingSourceImageDiagnosticEnabled({ VERCEL_ENV: "preview" }), false);
});

test("staging diagnostic succeeds with a bounded PNG upload to a fixed user-scoped path", async () => {
  const operations: string[] = [];
  const calls: Array<{ ownerId: string; correlationId: string; bytes: Uint8Array; mimeType: string }> = [];
  const handler = createStagingSourceImageDiagnosticHandler({
    environment: () => stagingEnvironment,
    async authenticate() {
      operations.push("authenticate");
      return "123e4567-e89b-42d3-a456-426614174001";
    },
    async upload(ownerId, correlationId, bytes, mimeType) {
      operations.push("storage-upload");
      calls.push({ ownerId, correlationId, bytes, mimeType });
    },
    createId: () => sourceId,
  });

  const response = await handler(diagnosticRequest());

  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { ok: true, correlationId: sourceId });
  assert.deepEqual(calls, [{
    ownerId: "123e4567-e89b-42d3-a456-426614174001",
    correlationId: sourceId,
    bytes: png,
    mimeType: "image/png",
  }]);
  assert.deepEqual(operations, ["authenticate", "storage-upload"]);
  assert.equal(
    sourceImageDiagnosticStoragePath(calls[0].ownerId, calls[0].correlationId, "image/png"),
    `${calls[0].ownerId}/diagnostics/${sourceId}/source.png`,
  );
  assert.throws(() => sourceImageDiagnosticStoragePath("../other-user", sourceId, "image/png"));
});

test("staging diagnostic returns a correlated generic failure and logs safe details", async () => {
  const logged: Array<{ error: unknown; correlationId: string }> = [];
  const handler = createStagingSourceImageDiagnosticHandler({
    environment: () => stagingEnvironment,
    async authenticate() { return "123e4567-e89b-42d3-a456-426614174001"; },
    async upload() { throw new Error("signed-url-and-token-must-not-leak"); },
    createId: () => sourceId,
    logFailure(error, correlationId) { logged.push({ error, correlationId }); },
  });

  const response = await handler(diagnosticRequest());

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    ok: false,
    error: "Storage diagnostic upload failed.",
    correlationId: sourceId,
  });
  assert.equal(logged.length, 1);
  assert.equal(logged[0].correlationId, sourceId);
});

test("staging diagnostic requires same-origin authentication before upload", async () => {
  let uploadCalls = 0;
  const handler = createStagingSourceImageDiagnosticHandler({
    environment: () => stagingEnvironment,
    async authenticate() { return null; },
    async upload() { uploadCalls += 1; },
    createId: () => sourceId,
  });

  const response = await handler(diagnosticRequest());

  assert.equal(response.status, 401);
  assert.equal(uploadCalls, 0);
  assert.equal(hasValidSourceImageUploadOrigin(diagnosticRequest()), true);
  assert.equal(hasValidSourceImageUploadOrigin(new Request("https://studio.example/api/source-image-uploads/diagnostic", {
    method: "POST",
    headers: { origin: "https://attacker.example" },
  })), false);
});

test("production diagnostic requests are blocked before auth or upload", async () => {
  let authCalls = 0;
  let uploadCalls = 0;
  const handler = createStagingSourceImageDiagnosticHandler({
    environment: () => ({ ...stagingEnvironment, VERCEL_ENV: "production" }),
    async authenticate() { authCalls += 1; return "123e4567-e89b-42d3-a456-426614174001"; },
    async upload() { uploadCalls += 1; },
    createId: () => sourceId,
  });

  const response = await handler(diagnosticRequest());

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { ok: false, error: "Not found.", correlationId: sourceId });
  assert.equal(authCalls, 0);
  assert.equal(uploadCalls, 0);
});

test("diagnostic rejects oversized images and invokes only its storage upload dependency", async () => {
  const calls: string[] = [];
  const handler = createStagingSourceImageDiagnosticHandler({
    environment: () => stagingEnvironment,
    async authenticate() { calls.push("authenticate"); return "123e4567-e89b-42d3-a456-426614174001"; },
    async upload() { calls.push("upload"); },
    createId: () => sourceId,
  });
  const oversized = new File([new Uint8Array(SOURCE_IMAGE_DIAGNOSTIC_MAX_BYTES + 1)], "large.png", { type: "image/png" });

  const response = await handler(diagnosticRequest(oversized));

  assert.equal(response.status, 400);
  assert.deepEqual(calls, ["authenticate"]);
});
