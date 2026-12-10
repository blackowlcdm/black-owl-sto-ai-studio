import assert from "node:assert/strict";
import { test } from "node:test";

import { getStagingAuthDiagnostic } from "../../src/lib/supabase/staging-auth-diagnostics";

const stagingEnvironment = {
  VERCEL_ENV: "preview",
  VERCEL_GIT_COMMIT_REF: "staging",
};

test("staging auth diagnostic is disabled outside the staging preview branch", () => {
  assert.equal(getStagingAuthDiagnostic(new Error("failure"), {
    VERCEL_ENV: "production",
    VERCEL_GIT_COMMIT_REF: "staging",
  }), null);
  assert.equal(getStagingAuthDiagnostic(new Error("failure"), {
    VERCEL_ENV: "preview",
    VERCEL_GIT_COMMIT_REF: "feature",
  }), null);
});

test("staging auth diagnostic preserves error details while redacting sensitive values", () => {
  const error = new Error(
    "Missing config at https://user:password@example.com?token=secret Bearer abc123 password=hunter2 user@example.com 123e4567-e89b-12d3-a456-426614174000",
  );
  error.name = "SupabaseInitializationError";
  error.stack = `${error.name}: ${error.message}\n    at initialize`;

  const diagnostic = getStagingAuthDiagnostic(error, stagingEnvironment);

  assert.equal(diagnostic?.name, "SupabaseInitializationError");
  assert.match(diagnostic?.message ?? "", /Missing config at \[REDACTED_URL\]/);
  assert.match(diagnostic?.message ?? "", /Bearer \[REDACTED\]/);
  assert.match(diagnostic?.message ?? "", /password=\[REDACTED\]/);
  assert.match(diagnostic?.message ?? "", /\[REDACTED_EMAIL\]/);
  assert.match(diagnostic?.message ?? "", /\[REDACTED_ID\]/);
  assert.doesNotMatch(diagnostic?.message ?? "", /user:password|secret|abc123|hunter2|user@example\.com/);
  assert.match(diagnostic?.stack ?? "", /at initialize/);
});
