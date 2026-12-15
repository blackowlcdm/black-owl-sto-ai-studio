import type { AppRole } from "@/lib/auth";
import { getModel } from "@/lib/generation/model-registry";
import type { GenerationJobStatus } from "@/lib/supabase/database.types";
import type { createClient } from "@/lib/supabase/server";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;
type Viewer = { userId: string; role: AppRole };

export const ACTIVE_JOB_STATUSES: readonly GenerationJobStatus[] = [
  "queued",
  "processing",
  "submitted",
];
export const ALL_JOB_STATUSES: readonly GenerationJobStatus[] = [
  "queued",
  "processing",
  "submitted",
  "completed",
  "failed",
  "cancelled",
];

export class WorkspaceDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkspaceDataError";
  }
}

export function modelLabel(modelId: string) {
  return getModel(modelId)?.name ?? modelId;
}

export function isJobStatus(value: unknown): value is GenerationJobStatus {
  return (
    typeof value === "string" &&
    (ALL_JOB_STATUSES as readonly string[]).includes(value)
  );
}

/* ---------------------------------- Queue --------------------------------- */

export type QueueView = "active" | "history";

export type QueueJob = {
  id: string;
  prompt: string;
  status: GenerationJobStatus;
  model: string;
  modelLabel: string;
  provider: string;
  projectName: string | null;
  isOwn: boolean;
  ownerId: string;
  attemptCount: number;
  errorMessage: string | null;
  cancelRequested: boolean;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
};

export const QUEUE_PAGE_SIZE = 50;

/**
 * Reads generation jobs through the user's session (RLS). Operators are also
 * filtered to their own jobs, matching the other workspace pages.
 */
export async function loadQueueJobs(
  supabase: SupabaseServerClient,
  viewer: Viewer,
  options: { view: QueueView; status: GenerationJobStatus | null },
): Promise<QueueJob[]> {
  let query = supabase
    .from("generation_jobs")
    .select(
      "id, prompt, status, model, provider, project_id, user_id, attempt_count, error_message, cancel_requested_at, created_at, updated_at, completed_at",
    )
    .order("created_at", { ascending: options.view === "active" })
    .limit(QUEUE_PAGE_SIZE);
  if (viewer.role === "operator") query = query.eq("user_id", viewer.userId);
  if (options.status) {
    query = query.eq("status", options.status);
  } else if (options.view === "active") {
    query = query.in("status", [...ACTIVE_JOB_STATUSES]);
  }

  const { data, error } = await query;
  if (error) {
    console.error("Queue query failed.", error.code);
    throw new WorkspaceDataError("Generation jobs could not be loaded.");
  }

  const rows = data ?? [];
  const projectNames = await loadProjectNames(
    supabase,
    rows.map((row) => row.project_id),
  );

  return rows.map((row) => ({
    id: row.id,
    prompt: row.prompt,
    status: row.status,
    model: row.model,
    modelLabel: modelLabel(row.model),
    provider: row.provider,
    projectName: row.project_id ? (projectNames.get(row.project_id) ?? null) : null,
    isOwn: row.user_id === viewer.userId,
    ownerId: row.user_id,
    attemptCount: row.attempt_count,
    errorMessage: row.error_message,
    cancelRequested: row.cancel_requested_at !== null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  }));
}

async function loadProjectNames(
  supabase: SupabaseServerClient,
  ids: (string | null)[],
) {
  const unique = [...new Set(ids.filter((id): id is string => id !== null))];
  const names = new Map<string, string>();
  if (unique.length === 0) return names;
  const { data, error } = await supabase
    .from("projects")
    .select("id, name")
    .in("id", unique);
  if (error) {
    console.error("Project name lookup failed.", error.code);
    throw new WorkspaceDataError("Project names could not be loaded.");
  }
  for (const project of data ?? []) names.set(project.id, project.name);
  return names;
}

/* ---------------------------------- Usage --------------------------------- */

export const USAGE_WINDOW_DAYS = 30;
/** Generous ceiling: ~100 jobs/day for 30 days is ~3,000 rows. */
export const USAGE_ROW_LIMIT = 10_000;

export type UsageRow = {
  status: GenerationJobStatus;
  model: string;
  user_id: string;
  created_at: string;
};

export type UsageBreakdown = {
  key: string;
  label: string;
  total: number;
  completed: number;
  failed: number;
};

export type UsageSummary = {
  windowDays: number;
  total: number;
  completed: number;
  failed: number;
  cancelled: number;
  active: number;
  successRate: number | null;
  daily: { date: string; total: number; completed: number; failed: number }[];
  byModel: UsageBreakdown[];
  byUser: UsageBreakdown[];
  truncated: boolean;
};

export async function loadUsageRows(
  supabase: SupabaseServerClient,
  viewer: Viewer,
  now: Date,
): Promise<{ rows: UsageRow[]; truncated: boolean }> {
  const since = new Date(now);
  since.setUTCDate(since.getUTCDate() - (USAGE_WINDOW_DAYS - 1));
  since.setUTCHours(0, 0, 0, 0);

  let query = supabase
    .from("generation_jobs")
    .select("status, model, user_id, created_at")
    .gte("created_at", since.toISOString())
    .order("created_at", { ascending: false })
    .limit(USAGE_ROW_LIMIT);
  if (viewer.role === "operator") query = query.eq("user_id", viewer.userId);

  const { data, error } = await query;
  if (error) {
    console.error("Usage query failed.", error.code);
    throw new WorkspaceDataError("Usage data could not be loaded.");
  }
  const rows = data ?? [];
  return { rows, truncated: rows.length >= USAGE_ROW_LIMIT };
}

/** Pure aggregation over UTC days so results do not depend on server timezone. */
export function summarizeUsage(
  rows: readonly UsageRow[],
  now: Date,
  options: { userLabel: (userId: string) => string; truncated?: boolean },
): UsageSummary {
  const days: UsageSummary["daily"] = [];
  const dayIndex = new Map<string, number>();
  for (let offset = USAGE_WINDOW_DAYS - 1; offset >= 0; offset -= 1) {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset));
    const key = day.toISOString().slice(0, 10);
    dayIndex.set(key, days.length);
    days.push({ date: key, total: 0, completed: 0, failed: 0 });
  }

  const byModel = new Map<string, UsageBreakdown>();
  const byUser = new Map<string, UsageBreakdown>();
  const bump = (map: Map<string, UsageBreakdown>, key: string, label: string, row: UsageRow) => {
    const entry = map.get(key) ?? { key, label, total: 0, completed: 0, failed: 0 };
    entry.total += 1;
    if (row.status === "completed") entry.completed += 1;
    if (row.status === "failed") entry.failed += 1;
    map.set(key, entry);
  };

  let completed = 0;
  let failed = 0;
  let cancelled = 0;
  let active = 0;
  let counted = 0;
  for (const row of rows) {
    const index = dayIndex.get(row.created_at.slice(0, 10));
    if (index === undefined) continue;
    counted += 1;
    const day = days[index];
    day.total += 1;
    if (row.status === "completed") {
      day.completed += 1;
      completed += 1;
    } else if (row.status === "failed") {
      day.failed += 1;
      failed += 1;
    } else if (row.status === "cancelled") {
      cancelled += 1;
    } else {
      active += 1;
    }
    bump(byModel, row.model, modelLabel(row.model), row);
    bump(byUser, row.user_id, options.userLabel(row.user_id), row);
  }

  const finished = completed + failed;
  const sortByTotal = (a: UsageBreakdown, b: UsageBreakdown) =>
    b.total - a.total || a.label.localeCompare(b.label);

  return {
    windowDays: USAGE_WINDOW_DAYS,
    total: counted,
    completed,
    failed,
    cancelled,
    active,
    successRate: finished === 0 ? null : completed / finished,
    daily: days,
    byModel: [...byModel.values()].sort(sortByTotal),
    byUser: [...byUser.values()].sort(sortByTotal),
    truncated: options.truncated ?? false,
  };
}

/* ------------------------------ Activity logs ----------------------------- */

export type AuditEventRow = {
  id: number;
  event_type: string;
  actor_id: string | null;
  target_user_id: string;
  details: Record<string, unknown>;
  created_at: string;
};

const AUDIT_EVENT_LABELS: Record<string, string> = {
  invitation: "Invitation",
  profile_provisioning: "Profile provisioned",
  activation: "Account activated",
  role_change: "Role changed",
  disable: "Account disabled",
  admin_bootstrap: "Initial admin created",
};

export function describeAuditEvent(
  event: AuditEventRow,
  nameFor: (userId: string | null) => string,
) {
  const label = AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type;
  const details = event.details ?? {};
  let summary: string | null = null;
  if (event.event_type === "role_change") {
    const from = typeof details.old_role === "string" ? details.old_role : null;
    const to = typeof details.new_role === "string" ? details.new_role : null;
    if (from && to) summary = `${from} → ${to}`;
  } else if (typeof details.role === "string") {
    summary = `Role: ${details.role}`;
  }
  return {
    id: event.id,
    label,
    actor: event.actor_id ? nameFor(event.actor_id) : "System",
    target: nameFor(event.target_user_id),
    summary,
    createdAt: event.created_at,
  };
}

export function shortUserLabel(userId: string) {
  return `User ${userId.slice(0, 8)}`;
}
