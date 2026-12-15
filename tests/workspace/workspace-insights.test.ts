import assert from "node:assert/strict";
import { test } from "node:test";

import {
  describeAuditEvent,
  isJobStatus,
  loadQueueJobs,
  loadUsageRows,
  summarizeUsage,
  USAGE_WINDOW_DAYS,
  WorkspaceDataError,
  type UsageRow,
} from "../../src/lib/workspace-insights-core";

type Filter = [string, string, unknown];
type RecordedQuery = { table: string; filters: Filter[]; ascending?: boolean };
type Result = { data?: unknown; error: { code: string } | null };

function createFakeClient(respond: (query: RecordedQuery) => Result) {
  const queries: RecordedQuery[] = [];
  const client = {
    from(table: string) {
      const query: RecordedQuery = { table, filters: [] };
      queries.push(query);
      const builder = {
        select: () => builder,
        eq(column: string, value: unknown) {
          query.filters.push(["eq", column, value]);
          return builder;
        },
        in(column: string, value: unknown) {
          query.filters.push(["in", column, value]);
          return builder;
        },
        gte(column: string, value: unknown) {
          query.filters.push(["gte", column, value]);
          return builder;
        },
        order(_column: string, options: { ascending: boolean }) {
          query.ascending = options.ascending;
          return builder;
        },
        limit: () => builder,
        then<T>(resolve: (value: Result) => T) {
          return Promise.resolve(respond(query)).then(resolve);
        },
      };
      return builder;
    },
  };
  return { client: client as never, queries };
}

const jobRow = (overrides: Record<string, unknown> = {}) => ({
  id: "j1",
  prompt: "Countdown confetti",
  status: "queued",
  model: "higgsfield-kling-25-pro-i2v",
  provider: "higgsfield",
  project_id: "p1",
  user_id: "u-op",
  attempt_count: 1,
  error_message: null,
  cancel_requested_at: null,
  created_at: "2026-12-15T08:00:00Z",
  updated_at: "2026-12-15T08:00:00Z",
  completed_at: null,
  ...overrides,
});

function queueResponder(query: RecordedQuery): Result {
  if (query.table === "projects") return { data: [{ id: "p1", name: "New Year" }], error: null };
  return { data: [jobRow()], error: null };
}

test("active queue shows only in-progress statuses, oldest first, scoped to the operator", async () => {
  const { client, queries } = createFakeClient(queueResponder);
  const jobs = await loadQueueJobs(client, { userId: "u-op", role: "operator" }, { view: "active", status: null });

  const jobsQuery = queries.find((q) => q.table === "generation_jobs")!;
  assert.equal(jobsQuery.ascending, true);
  assert.deepEqual(jobsQuery.filters, [
    ["eq", "user_id", "u-op"],
    ["in", "status", ["queued", "processing", "submitted"]],
  ]);
  assert.equal(jobs[0].projectName, "New Year");
  assert.equal(jobs[0].isOwn, true);
  assert.equal(jobs[0].modelLabel.length > 0, true);
});

test("admin history is unscoped, newest first, and honours an explicit status filter", async () => {
  const { client, queries } = createFakeClient(queueResponder);
  const jobs = await loadQueueJobs(client, { userId: "u-admin", role: "admin" }, { view: "history", status: "failed" });

  const jobsQuery = queries.find((q) => q.table === "generation_jobs")!;
  assert.equal(jobsQuery.ascending, false);
  assert.deepEqual(jobsQuery.filters, [["eq", "status", "failed"]]);
  assert.equal(jobs[0].isOwn, false);
});

test("queue and usage queries surface failures instead of empty results", async () => {
  const failing = createFakeClient(() => ({ data: null, error: { code: "42501" } }));
  await assert.rejects(
    loadQueueJobs(failing.client, { userId: "u", role: "admin" }, { view: "active", status: null }),
    WorkspaceDataError,
  );
  await assert.rejects(
    loadUsageRows(failing.client, { userId: "u", role: "admin" }, new Date("2026-12-15T12:00:00Z")),
    WorkspaceDataError,
  );
});

test("usage rows are limited to the 30-day UTC window and scoped for operators", async () => {
  const { client, queries } = createFakeClient(() => ({ data: [], error: null }));
  await loadUsageRows(client, { userId: "u-op", role: "operator" }, new Date("2026-12-15T12:00:00Z"));
  assert.deepEqual(queries[0].filters, [
    ["gte", "created_at", "2026-11-16T00:00:00.000Z"],
    ["eq", "user_id", "u-op"],
  ]);
});

test("usage summary aggregates by UTC day, model, and user and ignores rows outside the window", () => {
  const now = new Date("2026-12-15T12:00:00Z");
  const rows: UsageRow[] = [
    { status: "completed", model: "gemini-3.1-flash-image", user_id: "a", created_at: "2026-12-15T01:00:00Z" },
    { status: "completed", model: "gemini-3.1-flash-image", user_id: "b", created_at: "2026-12-15T23:59:00Z" },
    { status: "failed", model: "higgsfield-kling-25-pro-i2v", user_id: "a", created_at: "2026-12-14T10:00:00Z" },
    { status: "queued", model: "higgsfield-kling-25-pro-i2v", user_id: "a", created_at: "2026-12-14T11:00:00Z" },
    { status: "cancelled", model: "higgsfield-kling-25-pro-i2v", user_id: "b", created_at: "2026-12-01T11:00:00Z" },
    { status: "completed", model: "gemini-3.1-flash-image", user_id: "a", created_at: "2026-11-01T00:00:00Z" },
  ];
  const summary = summarizeUsage(rows, now, { userLabel: (id) => `User ${id}` });

  assert.equal(summary.daily.length, USAGE_WINDOW_DAYS);
  assert.equal(summary.total, 5);
  assert.equal(summary.completed, 2);
  assert.equal(summary.failed, 1);
  assert.equal(summary.active, 1);
  assert.equal(summary.cancelled, 1);
  assert.equal(summary.successRate, 2 / 3);
  assert.deepEqual(summary.daily.at(-1), { date: "2026-12-15", total: 2, completed: 2, failed: 0 });
  assert.deepEqual(summary.daily.at(-2), { date: "2026-12-14", total: 2, completed: 0, failed: 1 });
  assert.deepEqual(summary.byUser.map((u) => [u.label, u.total]), [["User a", 3], ["User b", 2]]);
  assert.equal(summary.byModel[0].total, 3);
});

test("success rate is unavailable when nothing has finished", () => {
  const summary = summarizeUsage(
    [{ status: "queued", model: "m", user_id: "a", created_at: "2026-12-15T00:00:00Z" }],
    new Date("2026-12-15T12:00:00Z"),
    { userLabel: (id) => id },
  );
  assert.equal(summary.successRate, null);
});

test("audit events render readable labels and role-change summaries", () => {
  const names = (id: string | null) => (id === "admin" ? "Ana" : id === null ? "System" : "Budi");
  const roleChange = describeAuditEvent(
    { id: 2, event_type: "role_change", actor_id: "admin", target_user_id: "op", details: { old_role: "operator", new_role: "admin" }, created_at: "2026-12-15T00:00:00Z" },
    names,
  );
  assert.equal(roleChange.label, "Role changed");
  assert.equal(roleChange.actor, "Ana");
  assert.equal(roleChange.summary, "operator → admin");

  const bootstrap = describeAuditEvent(
    { id: 1, event_type: "admin_bootstrap", actor_id: null, target_user_id: "admin", details: { role: "admin" }, created_at: "2026-12-15T00:00:00Z" },
    names,
  );
  assert.equal(bootstrap.actor, "System");
  assert.equal(bootstrap.summary, "Role: admin");
});

test("status guard accepts only known job statuses", () => {
  assert.equal(isJobStatus("submitted"), true);
  assert.equal(isJobStatus("deleted"), false);
  assert.equal(isJobStatus(undefined), false);
});
