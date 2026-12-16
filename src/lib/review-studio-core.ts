// Pure helpers for Review Studio: filter parsing and row mapping.

export const REVIEW_PAGE_SIZE = 24;
// Date filters use Western Indonesia Time, the studio's working time zone.
export const REVIEW_FILTER_UTC_OFFSET = "+07:00";

export type ReviewFilters = {
  ownerId: string | null;
  projectId: string | null;
  model: string | null;
  from: string | null;
  to: string | null;
  page: number;
};

export type ReviewVideoRow = {
  id: string;
  user_id: string;
  owner_name: string | null;
  project_id: string | null;
  project_name: string | null;
  model: string;
  prompt: string;
  video: unknown;
  estimated_cost_usd: number | string | null;
  request_location: string | null;
  created_at: string;
  completed_at: string | null;
  total_count: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function validDay(value: string | undefined) {
  if (!value || !DAY.test(value)) return null;
  const date = new Date(`${value}T00:00:00${REVIEW_FILTER_UTC_OFFSET}`);
  return Number.isNaN(date.getTime()) ? null : value;
}

export function parseReviewFilters(params: Record<string, string | string[] | undefined>): ReviewFilters {
  const owner = first(params.owner);
  const project = first(params.project);
  const model = first(params.model);
  const page = Number(first(params.page) ?? "1");
  return {
    ownerId: owner && UUID.test(owner) ? owner : null,
    projectId: project && UUID.test(project) ? project : null,
    model: model && /^higgsfield-[a-z0-9]+(-[a-z0-9]+)*$/.test(model) && model.length <= 64 ? model : null,
    from: validDay(first(params.from)),
    to: validDay(first(params.to)),
    page: Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1,
  };
}

/** RPC arguments for a filter set; the "to" day is inclusive. */
export function reviewRpcArgs(filters: ReviewFilters) {
  const toExclusive = filters.to
    ? new Date(new Date(`${filters.to}T00:00:00${REVIEW_FILTER_UTC_OFFSET}`).getTime() + 86_400_000).toISOString()
    : null;
  return {
    p_owner_id: filters.ownerId,
    p_project_id: filters.projectId,
    p_model: filters.model,
    p_from: filters.from ? new Date(`${filters.from}T00:00:00${REVIEW_FILTER_UTC_OFFSET}`).toISOString() : null,
    p_to: toExclusive,
    p_limit: REVIEW_PAGE_SIZE,
    p_offset: (filters.page - 1) * REVIEW_PAGE_SIZE,
  };
}

export function reviewQueryString(filters: ReviewFilters, page = filters.page) {
  const params = new URLSearchParams();
  if (filters.ownerId) params.set("owner", filters.ownerId);
  if (filters.projectId) params.set("project", filters.projectId);
  if (filters.model) params.set("model", filters.model);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Only the worker's exact private path for this job is accepted. */
export function reviewVideoPath(row: Pick<ReviewVideoRow, "id" | "user_id" | "video">) {
  const video = row.video;
  if (!video || typeof video !== "object" || Array.isArray(video)) return null;
  const path = (video as Record<string, unknown>).path;
  return path === `${row.user_id}/${row.id}/video-${row.id}.mp4` ? path : null;
}

export function formatEstimatedCost(value: number | string | null) {
  if (value === null) return null;
  const amount = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return `≈ US$${amount.toFixed(amount < 1 ? 3 : 2)}`;
}

export function ownerLabel(row: Pick<ReviewVideoRow, "owner_name" | "user_id">) {
  return row.owner_name?.trim() || `User ${row.user_id.slice(0, 8)}`;
}
