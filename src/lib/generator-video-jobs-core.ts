// Shared shape of a video job in the Generator queue. No server imports, so the
// browser workspace and the server loader agree on one type.

import { getHiggsfieldI2vModel } from "@/lib/generation/providers/higgsfield-i2v-catalog";

export type GeneratorVideoStatus = "queued" | "processing" | "completed" | "failed" | "cancelled";

export type GeneratorVideoJob = {
  id: string;
  modelId: string;
  modelLabel: string;
  prompt: string;
  status: GeneratorVideoStatus;
  error: string | null;
  retryAllowed: boolean;
  createdAt: string;
  completedAt: string | null;
  projectId: string | null;
  videoUrl: string | null;
  cancellationUnavailable: boolean;
};

/** Recent jobs shown when the Generator opens. */
export const GENERATOR_VIDEO_JOB_LIMIT = 24;

const AMBIGUOUS_SUBMISSION = "provider_submission_outcome_unknown";

export function generatorVideoStatus(status: string): GeneratorVideoStatus | null {
  if (status === "submitted") return "queued";
  return status === "queued" || status === "processing" || status === "completed" ||
    status === "failed" || status === "cancelled"
    ? status
    : null;
}

export function isActiveVideoStatus(status: string) {
  return status === "queued" || status === "processing";
}

export function videoJobError(errorMessage: string | null) {
  return errorMessage === AMBIGUOUS_SUBMISSION
    ? "Higgsfield may have accepted this request, but its request ID was not saved. Do not submit it again until the provider status is reconciled."
    : errorMessage;
}

export function toGeneratorVideoJob(row: {
  id: string;
  model: string;
  prompt: string;
  status: string;
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
  project_id: string | null;
  cancel_unavailable_at?: string | null;
}, videoUrl: string | null): GeneratorVideoJob | null {
  const status = generatorVideoStatus(row.status);
  if (!status) return null;
  return {
    id: row.id,
    modelId: row.model,
    modelLabel: getHiggsfieldI2vModel(row.model)?.name ?? row.model,
    prompt: row.prompt,
    status,
    error: videoJobError(row.error_message),
    retryAllowed: row.error_message !== AMBIGUOUS_SUBMISSION,
    createdAt: row.created_at,
    completedAt: row.completed_at,
    projectId: row.project_id,
    videoUrl: status === "completed" ? videoUrl : null,
    cancellationUnavailable: Boolean(row.cancel_unavailable_at),
  };
}

/** The private Storage path a completed job's video must have. */
export function ownVideoPath(userId: string, jobId: string, resultMetadata: unknown) {
  if (!resultMetadata || typeof resultMetadata !== "object" || Array.isArray(resultMetadata)) return null;
  const video = (resultMetadata as Record<string, unknown>).video;
  if (!video || typeof video !== "object" || Array.isArray(video)) return null;
  const path = (video as Record<string, unknown>).path;
  return path === `${userId}/${jobId}/video-${jobId}.mp4` ? path : null;
}

/** "3m 05s" style elapsed time for in-progress jobs. */
export function formatElapsed(fromIso: string, now: number) {
  const seconds = Math.max(0, Math.floor((now - Date.parse(fromIso)) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, "0");
  return hours > 0 ? `${hours}h ${String(minutes).padStart(2, "0")}m` : `${minutes}m ${rest}s`;
}
