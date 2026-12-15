import assert from "node:assert/strict";
import { test } from "node:test";

import {
  getActivatedProviders,
  parseActivatedProviders,
} from "../../src/lib/generation/provider-activation";

test("provider activation is off when the variable is missing or empty", () => {
  assert.deepEqual(parseActivatedProviders(undefined), []);
  assert.deepEqual(parseActivatedProviders(""), []);
  assert.deepEqual(parseActivatedProviders(" , ,"), []);
});

test("provider activation accepts only known providers and ignores the rest", () => {
  assert.deepEqual(parseActivatedProviders("google_gemini"), ["google_gemini"]);
  assert.deepEqual(
    parseActivatedProviders(" google_gemini , higgsfield,local_mock,GOOGLE_GEMINI,*"),
    ["google_gemini"],
  );
  assert.deepEqual(parseActivatedProviders("google_gemini,google_gemini"), ["google_gemini"]);
});

test("provider activation reads STO_ACTIVE_PROVIDERS from the server environment", () => {
  const previous = process.env.STO_ACTIVE_PROVIDERS;
  try {
    delete process.env.STO_ACTIVE_PROVIDERS;
    assert.deepEqual(getActivatedProviders(), []);
    process.env.STO_ACTIVE_PROVIDERS = "google_gemini";
    assert.deepEqual(getActivatedProviders(), ["google_gemini"]);
  } finally {
    if (previous === undefined) delete process.env.STO_ACTIVE_PROVIDERS;
    else process.env.STO_ACTIVE_PROVIDERS = previous;
  }
});
