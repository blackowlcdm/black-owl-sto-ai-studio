import assert from "node:assert/strict";
import { test } from "node:test";

import { createGenerationApiHandler } from "../../src/lib/generation/generation-api-handler";
import { GenerationServiceException } from "../../src/lib/generation/generation-orchestrator";
import { MissingSupabaseConfigError } from "../../src/lib/supabase/env";
import type {
  GenerationApiAuthState,
  GenerationApiDependencies,
} from "../../src/lib/generation/generation-api-handler";
import type { ImageGenerationRequest } from "../../src/lib/generation/types";

type TestClient = { id: "session-client" };

const validPayload = {
  model: "gemini-3.1-flash-image",
  prompt: "A calm landscape",
  negativePrompt: null,
  projectId: null,
  aspectRatio: "1:1",
  imageSize: "1K",
  numberOfOutputs: 1,
};

function createHandler(options: {
  preview?: boolean;
  authState?: GenerationApiAuthState;
  projectResult?: "allowed" | "denied";
  projectFailure?: boolean;
  executionResult?: { job: unknown };
  executionError?: unknown;
} = {}) {
  const calls = {
    createClient: 0,
    projectChecks: [] as { projectId: string }[],
    executions: [] as { actorId: string; request: ImageGenerationRequest; signal: AbortSignal }[],
  };
  const client: TestClient = { id: "session-client" };
  const dependencies: GenerationApiDependencies<TestClient> = {
    isDevelopmentPreview: () => options.preview ?? false,
    async createClient() {
      calls.createClient += 1;
      return client;
    },
    async getAuthState(receivedClient) {
      assert.equal(receivedClient, client);
      return options.authState ?? {
        status: "authenticated",
        context: { userId: "user-1", role: "operator" },
      };
    },
    async findAccessibleProject(_receivedClient, projectId) {
      calls.projectChecks.push({ projectId });
      if (options.projectFailure) throw new Error("private database detail");
      return options.projectResult ?? "allowed";
    },
    async execute(_receivedClient, actorId, request, signal) {
      calls.executions.push({ actorId, request, signal });
      if (options.executionError) throw options.executionError;
      return options.executionResult ?? { job: { id: "job-1", status: "completed" } };
    },
  };
  return { handler: createGenerationApiHandler(dependencies), calls };
}

function request(payload: unknown) {
  return new Request("http://localhost/api/generations", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

async function json(response: Response) {
  return response.json() as Promise<Record<string, unknown>>;
}

test("unauthenticated and unauthorized users are rejected before project lookup or execution", async () => {
  const unauthenticated = createHandler({ authState: { status: "unauthenticated" } });
  const anonymousResponse = await unauthenticated.handler(request(validPayload));
  assert.equal(anonymousResponse.status, 401);
  assert.equal(unauthenticated.calls.executions.length, 0);

  // getAuthState reports inactive profiles and roles outside Admin/Operator as unauthorized.
  const inactiveProfile = createHandler({ authState: { status: "unauthorized" } });
  const inactiveResponse = await inactiveProfile.handler(request(validPayload));
  assert.equal(inactiveResponse.status, 403);
  assert.equal(inactiveProfile.calls.executions.length, 0);
  assert.equal(inactiveProfile.calls.projectChecks.length, 0);
});

test("preview mode rejects requests before parsing or creating a session client", async () => {
  const { handler, calls } = createHandler({ preview: true });
  const response = await handler(request(validPayload));
  assert.equal(response.status, 403);
  assert.equal(calls.createClient, 0);
});

test("malformed JSON and missing or invalid required fields return 400", async () => {
  const { handler, calls } = createHandler();
  const malformed = await handler(new Request("http://localhost/api/generations", {
    method: "POST",
    body: "{not-json",
  }));
  assert.equal(malformed.status, 400);

  const missingPrompt = await handler(request({ ...validPayload, prompt: "   " }));
  assert.equal(missingPrompt.status, 400);
  const invalidSetting = await handler(request({ ...validPayload, imageSize: "16K" }));
  assert.equal(invalidSetting.status, 400);
  assert.equal(calls.executions.length, 0);
});

test("unsupported workflows and models never reach orchestration", async () => {
  const { handler, calls } = createHandler();
  const unsupportedWorkflow = await handler(request({ ...validPayload, workflow: "image_to_video" }));
  const unavailableModel = await handler(request({ ...validPayload, model: "seedance-2.5-text-to-video" }));
  const mockModel = await handler(request({ ...validPayload, model: "mock-image-standard" }));

  assert.equal(unsupportedWorkflow.status, 400);
  assert.equal(unavailableModel.status, 400);
  assert.equal(mockModel.status, 400);
  assert.equal(calls.executions.length, 0);
});

test("project lookup is workspace-wide and an unavailable project is refused", async () => {
  const projectId = "10000000-0000-4000-8000-000000000001";
  const denied = createHandler({ projectResult: "denied" });
  const deniedResponse = await denied.handler(request({ ...validPayload, projectId }));
  assert.equal(deniedResponse.status, 400);
  assert.deepEqual(denied.calls.projectChecks, [{ projectId }]);
  assert.equal(denied.calls.executions.length, 0);

  const admin = createHandler({
    authState: { status: "authenticated", context: { userId: "admin-1", role: "admin" } },
    projectResult: "allowed",
  });
  const adminResponse = await admin.handler(request({ ...validPayload, projectId }));
  assert.equal(adminResponse.status, 200);
  assert.deepEqual(admin.calls.projectChecks, [{ projectId }]);

  const operator = createHandler({ projectResult: "allowed" });
  const operatorResponse = await operator.handler(request({ ...validPayload, projectId }));
  assert.equal(operatorResponse.status, 200);
  assert.deepEqual(operator.calls.projectChecks, [{ projectId }]);
  assert.equal(admin.calls.executions[0]?.actorId, "admin-1");
});

test("project lookup failures return a stable service response without internal details", async () => {
  const { handler, calls } = createHandler({ projectFailure: true });
  const response = await handler(request({
    ...validPayload,
    projectId: "10000000-0000-4000-8000-000000000001",
  }));
  const body = await json(response);

  assert.equal(response.status, 503);
  assert.deepEqual(body, { error: "Projects could not be validated. Try again later." });
  assert.equal(calls.executions.length, 0);
});

test("valid authorized image requests delegate once and return the stable job envelope", async () => {
  const { handler, calls } = createHandler({ executionResult: { job: { id: "job-1", status: "queued" } } });
  const apiRequest = request(validPayload);
  const originalSignal = apiRequest.signal;
  const response = await handler(apiRequest);
  const body = await json(response);

  assert.equal(response.status, 200);
  assert.deepEqual(body, { job: { id: "job-1", status: "queued" } });
  assert.equal(calls.executions.length, 1);
  assert.equal(calls.executions[0]?.actorId, "user-1");
  assert.equal(calls.executions[0]?.request.workflow, "image");
  assert.equal(calls.executions[0]?.request.modelId, "gemini-3.1-flash-image");
  assert.ok(calls.executions[0]?.signal instanceof AbortSignal);
  assert.equal(calls.executions[0]?.signal, originalSignal);
});

test("an empty project selection is normalized to an unassociated job", async () => {
  const { handler, calls } = createHandler();
  const response = await handler(request({ ...validPayload, projectId: "" }));

  assert.equal(response.status, 200);
  assert.equal(calls.projectChecks.length, 0);
  assert.equal(calls.executions[0]?.request.projectId, null);
});

test("provider readiness failures map to safe stable HTTP responses", async () => {
  const { handler } = createHandler({
    executionError: new GenerationServiceException({
      category: "model_unavailable",
      publicMessage: "This provider requires explicit activation before it can run.",
    }),
  });
  const response = await handler(request(validPayload));
  const body = await json(response);

  assert.equal(response.status, 503);
  assert.deepEqual(body, {
    error: "This provider requires explicit activation before it can run.",
    code: "model_unavailable",
  });
});

test("provider errors retain appropriate status and do not expose stack or credentials", async () => {
  const { handler } = createHandler({
    executionError: new GenerationServiceException({
      category: "rate_limited",
      publicMessage: "The selected provider is rate limiting requests. Please try again later.",
      providerStatus: 429,
      cause: new Error("secret=private-stack-detail"),
    }),
  });
  const response = await handler(request(validPayload));
  const body = await json(response);
  const serialized = JSON.stringify(body);

  assert.equal(response.status, 429);
  assert.equal(body.code, "rate_limited");
  assert.equal(serialized.includes("private-stack-detail"), false);
});

test("missing configuration and unexpected errors are normalized without leaking details", async () => {
  const missingConfig = createHandler({
    executionError: new MissingSupabaseConfigError(["SUPABASE_SERVICE_ROLE_KEY"]),
  });
  const missingResponse = await missingConfig.handler(request(validPayload));
  assert.equal(missingResponse.status, 503);
  assert.deepEqual(await json(missingResponse), {
    error: "Server-side generation storage is not configured.",
    code: "persistence_failure",
  });

  const unexpected = createHandler({
    executionError: new Error("secret=do-not-return stack=internal"),
  });
  const unexpectedResponse = await unexpected.handler(request(validPayload));
  const body = await json(unexpectedResponse);
  assert.equal(unexpectedResponse.status, 500);
  assert.deepEqual(body, { error: "Generation could not be completed. Please try again later." });
  assert.equal(JSON.stringify(body).includes("do-not-return"), false);
});

test("request size and invalid project identifiers are rejected", async () => {
  const { handler, calls } = createHandler();
  const tooLarge = await handler(new Request("http://localhost/api/generations", {
    method: "POST",
    headers: { "content-length": "32769" },
    body: JSON.stringify(validPayload),
  }));
  const invalidProject = await handler(request({ ...validPayload, projectId: "not-a-uuid" }));

  assert.equal(tooLarge.status, 413);
  assert.equal(invalidProject.status, 400);
  assert.equal(calls.createClient, 0);
});
