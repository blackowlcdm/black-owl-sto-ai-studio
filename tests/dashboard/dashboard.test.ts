import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DashboardLoadError,
  getConfigurationStatus,
  loadDashboardData,
} from "../../src/lib/dashboard-core";

type Filter = [string, string, unknown];
type RecordedQuery = { table: string; head: boolean; filters: Filter[] };
type Result = { data?: unknown; count?: number | null; error: { code: string } | null };

/** Chainable stand-in for the Supabase query builder; resolves via `respond`. */
function createFakeClient(respond: (query: RecordedQuery) => Result) {
  const queries: RecordedQuery[] = [];
  const client = {
    from(table: string) {
      const query: RecordedQuery = { table, head: false, filters: [] };
      queries.push(query);
      const builder = {
        select(_columns: string, options?: { head?: boolean }) {
          query.head = options?.head === true;
          return builder;
        },
        eq(column: string, value: unknown) {
          query.filters.push(["eq", column, value]);
          return builder;
        },
        in(column: string, values: unknown) {
          query.filters.push(["in", column, values]);
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        then<T>(resolve: (value: Result) => T) {
          return Promise.resolve(respond(query)).then(resolve);
        },
      };
      return builder;
    },
  };
  return { client: client as never, queries };
}

const statusFilter = (query: RecordedQuery) =>
  query.filters.find(([, column]) => column === "status")?.[2];

function happyPath(query: RecordedQuery): Result {
  if (query.table === "generation_jobs" && query.head) {
    const status = statusFilter(query);
    const counts: Record<string, number> = { completed: 7, failed: 2 };
    if (status === undefined) return { count: 12, error: null };
    if (Array.isArray(status)) {
      return { count: status.length === 1 ? counts[status[0]] : 3, error: null };
    }
  }
  if (query.table === "generation_jobs") {
    return {
      data: [
        { id: "j1", prompt: "Neon stage", status: "completed", created_at: "2026-12-14T10:00:00Z", project_id: "p1" },
        { id: "j2", prompt: "No project job", status: "failed", created_at: "2026-12-14T09:00:00Z", project_id: null },
      ],
      error: null,
    };
  }
  if (query.table === "projects" && query.filters.some(([op]) => op === "in")) {
    return { data: [{ id: "p1", name: "Venue Launch" }], error: null };
  }
  return {
    data: [{ id: "p1", name: "Venue Launch", status: "active", updated_at: "2026-12-14T11:00:00Z" }],
    error: null,
  };
}

test("dashboard figures come from real job counts and resolve project names", async () => {
  const { client } = createFakeClient(happyPath);
  const data = await loadDashboardData(client, { userId: "u-admin", role: "admin" });

  assert.deepEqual(data.stats, { total: 12, completed: 7, inProgress: 3, failed: 2 });
  assert.deepEqual(data.recentProjects, [
    { id: "p1", name: "Venue Launch", status: "active", updatedAt: "2026-12-14T11:00:00Z" },
  ]);
  assert.equal(data.recentJobs[0].projectName, "Venue Launch");
  assert.equal(data.recentJobs[1].projectName, null);
});

test("operators are scoped to their own jobs and projects; admins are not", async () => {
  const operator = createFakeClient(happyPath);
  await loadDashboardData(operator.client, { userId: "u-op", role: "operator" });
  for (const query of operator.queries) {
    if (query.table === "generation_jobs") {
      assert.ok(query.filters.some(([op, col, v]) => op === "eq" && col === "user_id" && v === "u-op"));
    }
    if (query.table === "projects" && !query.filters.some(([op]) => op === "in")) {
      assert.ok(query.filters.some(([op, col, v]) => op === "eq" && col === "owner_id" && v === "u-op"));
    }
  }

  const admin = createFakeClient(happyPath);
  await loadDashboardData(admin.client, { userId: "u-admin", role: "admin" });
  assert.ok(
    admin.queries.every((query) =>
      query.filters.every(([, column]) => column !== "user_id" && column !== "owner_id"),
    ),
  );
});

test("any failed dashboard query surfaces an error instead of zeroed figures", async () => {
  const { client } = createFakeClient((query) =>
    query.table === "generation_jobs" && statusFilter(query) === undefined && query.head
      ? { count: null, error: { code: "42501" } }
      : happyPath(query),
  );
  await assert.rejects(
    loadDashboardData(client, { userId: "u", role: "admin" }),
    DashboardLoadError,
  );
});

test("configuration status reports presence only and never echoes values", () => {
  const items = getConfigurationStatus({
    SUPABASE_SERVICE_ROLE_KEY: "secret-value",
    STO_VIDEO_WORKER_TOKEN: "   ",
  });
  assert.deepEqual(
    items.map((item) => [item.label, item.configured]),
    [
      ["Generation storage", true],
      ["Video worker endpoint", false],
      ["Higgsfield credentials", false],
    ],
  );
  assert.ok(!JSON.stringify(items).includes("secret-value"));
});
