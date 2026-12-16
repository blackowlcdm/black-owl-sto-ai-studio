import assert from "node:assert/strict";
import test from "node:test";

import {
  checkTemporaryPassword,
  generateTemporaryPassword,
  parseOperatorInput,
  provisionOperator,
  type ProvisionDependencies,
} from "../../src/lib/team-admin-core";

const valid = { displayName: "  Citra  ", email: " Citra@Example.COM ", password: "Abcdefghij-123" };

test("parseOperatorInput trims, lowercases the email, and validates", () => {
  assert.deepEqual(parseOperatorInput(valid), {
    displayName: "Citra",
    email: "citra@example.com",
    password: "Abcdefghij-123",
  });
  assert.ok("error" in parseOperatorInput({ ...valid, displayName: "   " }));
  assert.ok("error" in parseOperatorInput({ ...valid, displayName: "x".repeat(81) }));
  assert.ok("error" in parseOperatorInput({ ...valid, displayName: "Bad\nname" }));
  assert.ok("error" in parseOperatorInput({ ...valid, email: "not-an-email" }));
  assert.ok("error" in parseOperatorInput({ ...valid, password: "short" }));
  assert.ok("error" in parseOperatorInput({ ...valid, email: null }));
});

test("temporary passwords: length, byte limit, no spaces", () => {
  assert.equal(checkTemporaryPassword("Abcdefghij-123"), null);
  assert.match(checkTemporaryPassword("eleven-char") ?? "", /at least 12/);
  assert.match(checkTemporaryPassword("a".repeat(73)) ?? "", /72 bytes/);
  assert.match(checkTemporaryPassword("has a space in it") ?? "", /spaces/);
});

test("generateTemporaryPassword gives 20 valid characters and rejects biased values", () => {
  const password = generateTemporaryPassword();
  assert.equal(password.length, 20);
  assert.equal(checkTemporaryPassword(password), null);
  assert.notEqual(generateTemporaryPassword(), password);

  // Values at or above the unbiased limit must be skipped.
  let calls = 0;
  const fixed = generateTemporaryPassword((array) => {
    calls += 1;
    array.fill(calls === 1 ? 0xffff_ffff : 0);
    return array;
  });
  assert.equal(calls, 2);
  assert.equal(fixed, "A".repeat(20));
});

function fakes(overrides: Partial<ProvisionDependencies> = {}) {
  const calls: string[] = [];
  const deps: ProvisionDependencies = {
    async createAuthUser(input) {
      calls.push(`create:${input.email}`);
      return { ok: true, userId: "user-1" };
    },
    async provisionProfile(userId, displayName) {
      calls.push(`profile:${userId}:${displayName}`);
      return { ok: true };
    },
    async deleteAuthUser(userId) {
      calls.push(`delete:${userId}`);
      return true;
    },
    ...overrides,
  };
  return { deps, calls };
}

const input = { displayName: "Citra", email: "citra@example.com", password: "Abcdefghij-123" };

test("provisionOperator creates the account and then the profile", async () => {
  const { deps, calls } = fakes();
  assert.deepEqual(await provisionOperator(deps, input), { ok: true, userId: "user-1" });
  assert.deepEqual(calls, ["create:citra@example.com", "profile:user-1:Citra"]);
});

test("provisionOperator reports an existing email without touching profiles", async () => {
  const { deps, calls } = fakes({ createAuthUser: async () => ({ ok: false, reason: "exists" }) });
  const result = await provisionOperator(deps, input);
  assert.equal(result.ok, false);
  assert.match(!result.ok ? result.error : "", /already exists/);
  assert.deepEqual(calls, []);
});

test("provisionOperator removes the new account when the profile fails", async () => {
  const { deps, calls } = fakes({ provisionProfile: async () => ({ ok: false, code: "42501" }) });
  const result = await provisionOperator(deps, input);
  assert.equal(result.ok, false);
  assert.match(!result.ok ? result.error : "", /active administrators/);
  assert.deepEqual(calls, ["create:citra@example.com", "delete:user-1"]);
});

test("provisionOperator says so when the rollback also fails", async () => {
  const { deps } = fakes({
    provisionProfile: async () => ({ ok: false, code: "XX000" }),
    deleteAuthUser: async () => false,
  });
  const result = await provisionOperator(deps, input);
  assert.equal(result.ok, false);
  assert.match(!result.ok ? result.error : "", /could not be removed/);
});
