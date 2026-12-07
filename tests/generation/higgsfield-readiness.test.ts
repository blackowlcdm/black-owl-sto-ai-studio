import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveHiggsfieldCredentialConfig } from "../../src/lib/generation/providers/higgsfield-config";
import { validateHiggsfieldCredentials } from "../../src/lib/generation/providers/higgsfield-validation-core";

test("Higgsfield credentials are server-only config and missing or malformed values fail safely", () => {
  assert.deepEqual(resolveHiggsfieldCredentialConfig({}), {
    ok: false,
    error: "missing_credentials",
  });
  assert.deepEqual(resolveHiggsfieldCredentialConfig({ HF_CREDENTIALS: " key-id:" }), {
    ok: false,
    error: "invalid_credentials_format",
  });
  assert.deepEqual(resolveHiggsfieldCredentialConfig({ HF_CREDENTIALS: " key-id:key-secret " }), {
    ok: true,
    value: { credentials: "key-id:key-secret" },
  });
});

test("credential readiness uses only the documented non-generation estimate operation", async () => {
  let requestUrl = "";
  let requestInit: RequestInit | undefined;
  const result = await validateHiggsfieldCredentials("test-id:test-secret", {
    fetcher: async (url, init) => {
      requestUrl = String(url);
      requestInit = init;
      return new Response(JSON.stringify({ usd: "0.00" }), { status: 200 });
    },
  });

  assert.deepEqual(result, { status: "valid" });
  assert.equal(requestUrl, "https://api.higgsfield.ai/estimate/higgsfield-ai/soul/v2/standard");
  assert.equal(requestInit?.method, "POST");
  assert.equal((requestInit?.headers as Record<string, string>).Authorization, "Key test-id:test-secret");
  assert.equal(String(requestInit?.body).includes("credential validation"), true);
  assert.equal(requestUrl.includes("/estimate/"), true);
  assert.equal(requestUrl.includes("/requests"), false);
});

test("credential validation safely reports authentication rejection without provider details", async () => {
  const result = await validateHiggsfieldCredentials("sensitive-id:sensitive-secret", {
    fetcher: async () => new Response("credential sensitive-id:sensitive-secret rejected", { status: 401 }),
  });
  assert.deepEqual(result, { status: "invalid_credentials" });
  assert.equal(JSON.stringify(result).includes("sensitive"), false);
});

test("an unexpected successful response is not treated as credential verification", async () => {
  const result = await validateHiggsfieldCredentials("key:secret", {
    fetcher: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
  });
  assert.deepEqual(result, { status: "unavailable", reason: "provider_error" });
});

test("credential validation normalizes provider errors and redacts thrown secret-bearing errors", async () => {
  const providerError = await validateHiggsfieldCredentials("key:secret", {
    fetcher: async () => new Response("internal payload", { status: 503 }),
  });
  assert.deepEqual(providerError, { status: "unavailable", reason: "provider_error" });

  const networkError = await validateHiggsfieldCredentials("key:secret", {
    fetcher: async () => { throw new Error("key:secret private stack detail"); },
  });
  assert.deepEqual(networkError, { status: "unavailable", reason: "network" });
  assert.equal(JSON.stringify(networkError).includes("secret"), false);
});

test("credential validation honors timeout and caller cancellation without exposing errors", async () => {
  const timeout = await validateHiggsfieldCredentials("key:secret", {
    timeoutMs: 1,
    fetcher: async (_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
    }),
  });
  assert.deepEqual(timeout, { status: "unavailable", reason: "timeout" });

  const controller = new AbortController();
  controller.abort(new Error("key:secret canceled"));
  const cancelled = await validateHiggsfieldCredentials("key:secret", {
    signal: controller.signal,
    fetcher: async () => { throw new Error("should not be called"); },
  });
  assert.deepEqual(cancelled, { status: "unavailable", reason: "cancelled" });
});
