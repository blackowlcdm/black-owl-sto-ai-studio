import assert from "node:assert/strict";
import test from "node:test";

import { createMockVideoDemoHandlers } from "../../src/lib/generation/mock-video-api";
import { createMockVideoDemoService } from "../../src/lib/generation/mock-video-demo";

const source = {
  kind: "history",
  assetId: "source-job-1",
  name: "Sample product still",
  mimeType: "image/png",
  bytes: 512,
};

function submissionRequest(options: {
  modelId?: string;
  prompt?: string;
  sourceImage?: typeof source;
  sourceFile?: Blob;
} = {}) {
  const modelId = options.modelId ?? "mock-video-studio";
  const form = new FormData();
  form.set("request", JSON.stringify({
    modelId,
    prompt: options.prompt ?? "Slow push-in on the product",
    settings: {
      duration: "5s",
      aspectRatio: "16:9",
      resolution: "720p",
      ...(modelId === "mock-video-studio" ? { motionOption: "Slow push-in" } : {}),
    },
    sourceImage: options.sourceImage ?? source,
  }));
  if (options.sourceFile) form.set("sourceImage", options.sourceFile, "source.png");
  return new Request("http://localhost/api/mock-video-jobs", {
    method: "POST",
    headers: { origin: "http://localhost" },
    body: form,
  });
}

function pollRequest(jobId: string, cookie: string) {
  return new Request(`http://localhost/api/mock-video-jobs/${jobId}/poll`, {
    method: "POST",
    headers: { origin: "http://localhost", cookie },
  });
}

function cancelRequest(jobId: string, cookie: string) {
  return new Request(`http://localhost/api/mock-video-jobs/${jobId}/cancel`, {
    method: "POST",
    headers: { origin: "http://localhost", cookie },
  });
}

async function submit(
  handlers: ReturnType<typeof createMockVideoDemoHandlers>,
  request = submissionRequest(),
) {
  const response = await handlers.POST(request);
  const body = await response.json() as { job?: { id: string; status: string }; error?: string };
  return { response, body, cookie: response.headers.get("set-cookie")?.split(";", 1)[0] ?? "" };
}

test("mock video API submits, polls and completes through the existing worker lifecycle", async () => {
  const service = createMockVideoDemoService();
  const handlers = createMockVideoDemoHandlers({ service, enabled: () => true, previewEnabled: () => true });
  const created = await submit(handlers);
  assert.equal(created.response.status, 202);
  assert.equal(created.body.job?.status, "queued");
  assert.ok(created.cookie);

  const statuses: string[] = [];
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await handlers.poll(pollRequest(created.body.job!.id, created.cookie), created.body.job!.id);
    assert.equal(response.status, 200);
    const body = await response.json() as { job: { status: string; output: { available: false; message: string } | null } };
    statuses.push(body.job.status);
    if (body.job.status === "completed") {
      assert.equal(body.job.output?.available, false);
      assert.match(body.job.output?.message ?? "", /No playable video fixture/);
      break;
    }
  }
  assert.deepEqual(statuses, ["queued", "processing", "completed"]);
  assert.equal(service.getSubmissionCount(), 1);

  const read = await handlers.GET(new Request("http://localhost/api/mock-video-jobs/id", {
    headers: { cookie: created.cookie },
  }), created.body.job!.id);
  assert.equal(read.status, 200);
});

test("mock video API reports provider failure and never calls a real provider", async () => {
  const service = createMockVideoDemoService({ scenario: "fail" });
  const handlers = createMockVideoDemoHandlers({ service, enabled: () => true, previewEnabled: () => true });
  const created = await submit(handlers);
  const first = await handlers.poll(pollRequest(created.body.job!.id, created.cookie), created.body.job!.id);
  assert.equal((await first.json() as { job: { status: string } }).job.status, "queued");
  const second = await handlers.poll(pollRequest(created.body.job!.id, created.cookie), created.body.job!.id);
  const body = await second.json() as { job: { status: string; error: string | null } };
  assert.equal(body.job.status, "failed");
  assert.match(body.job.error ?? "", /mock provider/i);
  assert.equal(service.getSubmissionCount(), 1);
});

test("uploaded source bytes are signature-checked and request validation fails visibly", async () => {
  const service = createMockVideoDemoService();
  const handlers = createMockVideoDemoHandlers({ service, enabled: () => true, previewEnabled: () => true });
  const badSource = await submit(handlers, submissionRequest({
    sourceImage: { ...source, kind: "upload", assetId: "upload-1" },
  }));
  assert.equal(badSource.response.status, 400);
  assert.match(badSource.body.error ?? "", /valid source image/i);
  assert.equal(service.getSubmissionCount(), 0);

  const badBytes = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0]);
  const invalidSignature = await submit(handlers, submissionRequest({
    sourceImage: { ...source, kind: "upload", assetId: "upload-bad-signature", bytes: badBytes.length },
    sourceFile: new Blob([badBytes], { type: "image/png" }),
  }));
  assert.equal(invalidSignature.response.status, 400);
  assert.equal(service.getSubmissionCount(), 0);

  const pngHeader = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const validUpload = await submit(handlers, submissionRequest({
    sourceImage: { ...source, kind: "upload", assetId: "upload-valid", bytes: pngHeader.length },
    sourceFile: new Blob([pngHeader], { type: "image/png" }),
  }));
  assert.equal(validUpload.response.status, 202);
  assert.equal(validUpload.body.job?.status, "queued");
  assert.equal(service.getSubmissionCount(), 0);

  const invalidPrompt = await submit(handlers, submissionRequest({ prompt: "  " }));
  assert.equal(invalidPrompt.response.status, 400);
  assert.match(invalidPrompt.body.error ?? "", /prompt/i);
  assert.equal(service.getSubmissionCount(), 0);
});

test("demo API is disabled outside development and jobs are owner-scoped", async () => {
  const service = createMockVideoDemoService();
  const disabled = createMockVideoDemoHandlers({ service, enabled: () => false });
  assert.equal((await disabled.POST(submissionRequest())).status, 404);

  const handlers = createMockVideoDemoHandlers({ service, enabled: () => true, previewEnabled: () => true });
  const created = await submit(handlers);
  const foreign = await handlers.GET(new Request("http://localhost/api/mock-video-jobs/secret"), created.body.job!.id);
  assert.equal(foreign.status, 404);
});

test("Higgsfield models are rejected before the mock worker is invoked", async () => {
  const service = createMockVideoDemoService();
  const handlers = createMockVideoDemoHandlers({ service, enabled: () => true, previewEnabled: () => true });
  const response = await submit(handlers, submissionRequest({ modelId: "higgsfield-kling-25-standard-i2v" }));
  assert.equal(response.response.status, 400);
  assert.equal(service.getSubmissionCount(), 0);
});

test("both selectable mock video models pass their own setting contracts", async () => {
  const service = createMockVideoDemoService();
  const handlers = createMockVideoDemoHandlers({ service, enabled: () => true, previewEnabled: () => true });
  const standard = await submit(handlers, submissionRequest({ modelId: "mock-video-standard" }));
  assert.equal(standard.response.status, 202);
  const studio = await submit(handlers, submissionRequest({ modelId: "mock-video-studio" }));
  assert.equal(studio.response.status, 202);
});

test("queued demo jobs can be cancelled through the worker lifecycle", async () => {
  const service = createMockVideoDemoService();
  const handlers = createMockVideoDemoHandlers({ service, enabled: () => true, previewEnabled: () => true });
  const created = await submit(handlers);
  const cancelled = await handlers.cancel(cancelRequest(created.body.job!.id, created.cookie), created.body.job!.id);
  assert.equal(cancelled.status, 202);
  const poll = await handlers.poll(pollRequest(created.body.job!.id, created.cookie), created.body.job!.id);
  assert.equal((await poll.json() as { job: { status: string } }).job.status, "cancelled");
  assert.equal(service.getSubmissionCount(), 0);
});
