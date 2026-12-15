import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, GenerationJobRow, Json } from "../supabase/database.types";
import { createServiceClient } from "../supabase/service";
import { createOwnedVideoSourceUrl } from "./owned-video-source";
import {
  persistProviderVideo,
  type PersistedVideoOutput,
  type VideoJob,
  type VideoJobStore,
  type StoredVideoSubmission,
} from "./video-infrastructure";

type ServiceClient = ReturnType<typeof createServiceClient>;
type VideoRpcStatus = "submitted" | "processing" | "completed" | "failed" | "cancelled" | "retry" | "poll";

function sourceFromSettings(settings: Record<string, unknown>, key: "sourceAsset" | "endAsset" = "sourceAsset") {
  const source = settings[key];
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    throw new Error("Video job source reference is invalid.");
  }
  const value = source as Record<string, unknown>;
  if (
    typeof value.jobId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.jobId) ||
    typeof value.outputIndex !== "number" || !Number.isInteger(value.outputIndex) || value.outputIndex < 1 || value.outputIndex > 4
  ) throw new Error("Video job source reference is invalid.");
  return { jobId: value.jobId, outputIndex: value.outputIndex };
}

function asVideoJob(row: GenerationJobRow): VideoJob {
  const sourceAsset = sourceFromSettings(row.settings);
  const endAsset = row.settings && Object.hasOwn(row.settings, "endAsset")
    ? sourceFromSettings(row.settings, "endAsset")
    : null;
  return {
    id: row.id,
    ownerId: row.user_id,
    projectId: row.project_id,
    idempotencyKey: row.idempotency_key ?? row.id,
    providerId: row.provider,
    modelId: row.model,
    prompt: row.prompt,
    settings: row.settings && typeof row.settings === "object" && !Array.isArray(row.settings)
      ? row.settings as Record<string, unknown>
      : {},
    state: row.status === "cancelled" ? "cancelled" : row.status,
    attempt: row.attempt_count,
    maxAttempts: row.max_attempts,
    leaseToken: row.lease_token,
    leaseExpiresAt: row.lease_expires_at ? Date.parse(row.lease_expires_at) : null,
    providerRequestId: row.provider_job_id,
    providerCorrelationId: row.provider_correlation_id,
    providerExpiresAt: row.provider_expires_at ? Date.parse(row.provider_expires_at) : null,
    submittedAt: row.submitted_at ? Date.parse(row.submitted_at) : null,
    cancelUnavailableAt: row.cancel_unavailable_at ? Date.parse(row.cancel_unavailable_at) : null,
    nextPollAt: Date.parse(row.available_at),
    sourceAsset,
    endAsset,
    output: null,
    failure: row.error_message ? { code: "job_failed", message: row.error_message } : null,
  };
}

/**
 * Signs a short-lived URL for a source image the actor owns: one of their
 * completed generation outputs or their own uploaded source image.
 */
export async function signOwnedVideoSource(options: {
  service: ServiceClient;
  actorId: string;
  assetId: string;
  ttlSeconds: number;
  allowedStorageHosts: readonly string[];
}) {
  const result = await createOwnedVideoSourceUrl({
    actorId: options.actorId,
    assetId: options.assetId,
    allowedStorageHosts: options.allowedStorageHosts,
    async getJob(jobId) {
      const { data, error } = await options.service
        .from("generation_jobs")
        .select("*")
        .eq("id", jobId)
        .maybeSingle();
      if (error) throw new Error("Could not validate the video source asset.");
      return data;
    },
    async getUploadedSource(sourceId) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sourceId)) return null;
      const directory = `${options.actorId}/${sourceId}`;
      const { data, error } = await options.service.storage.from("generation-results").list(directory, { limit: 2 });
      if (error || !data || data.length !== 1) return null;
      const candidate = data[0];
      const mimeType = candidate.metadata?.mimetype;
      const bytesValue = candidate.metadata?.size;
      const bytes = typeof bytesValue === "number" ? bytesValue : Number(bytesValue);
      if ((mimeType !== "image/png" && mimeType !== "image/jpeg") ||
          candidate.name !== `1-${sourceId}.${mimeType === "image/png" ? "png" : "jpg"}` ||
          !Number.isSafeInteger(bytes) || bytes < 1 || bytes > 25 * 1024 * 1024) return null;
      return { path: `${directory}/${candidate.name}`, mimeType, bytes };
    },
    async createSignedUrl(path, expiresIn) {
      const { data, error } = await options.service
        .storage.from("generation-results")
        .createSignedUrl(path, Math.min(options.ttlSeconds, expiresIn));
      if (error || !data?.signedUrl) throw new Error("Could not create a temporary source URL.");
      return data.signedUrl;
    },
  });
  return result.url;
}

export function createSupabaseVideoJobStore(options: {
  allowedProviderOutputHosts: readonly string[];
  allowedStorageHosts: readonly string[];
  fetcher?: typeof fetch;
  serviceClient?: ServiceClient;
}): VideoJobStore {
  let client = options.serviceClient;
  const service = () => (client ??= createServiceClient());
  const fetcher = options.fetcher ?? fetch;

  async function advance(job: VideoJob, status: VideoRpcStatus, values: {
    providerRequestId?: string | null;
    resultMetadata?: Json;
    errorMessage?: string | null;
    retryDelaySeconds?: number | null;
  } = {}) {
    if (!job.leaseToken) throw new Error("Video job lease is missing.");
    const { data, error } = await service().rpc("advance_video_generation_job", {
      p_job_id: job.id,
      p_lease_token: job.leaseToken,
      p_next_status: status,
      p_provider_request_id: values.providerRequestId ?? null,
      p_result_metadata: values.resultMetadata ?? {},
      p_error_message: values.errorMessage ?? null,
      p_retry_delay_seconds: values.retryDelaySeconds ?? null,
    });
    if (error || !data?.[0]) {
      console.error("Video job transition failed.", error?.code);
      throw new Error("Video job lifecycle persistence failed.");
    }
    return data[0];
  }

  return {
    async claim(_workerId, leaseMs, jobId, lane = "all") {
      const { data, error } = await service().rpc("claim_video_generation_job", {
        p_lease_seconds: Math.ceil(leaseMs / 1000),
        p_job_id: jobId ?? null,
        p_lane: lane,
      });
      if (error) {
        console.error("Video job claim failed.", error.code);
        throw new Error("Video job claim failed.");
      }
      return data?.[0] ? asVideoJob(data[0]) : null;
    },

    async getSourceUrl(job, ttlSeconds) {
      return signOwnedVideoSource({
        service: service(),
        actorId: job.ownerId,
        assetId: `${job.sourceAsset.jobId}-${job.sourceAsset.outputIndex}`,
        ttlSeconds,
        allowedStorageHosts: options.allowedStorageHosts,
      });
    },

    async getEndFrameUrl(job, ttlSeconds) {
      if (!job.endAsset) throw new Error("Video job has no end frame.");
      return signOwnedVideoSource({
        service: service(),
        actorId: job.ownerId,
        assetId: `${job.endAsset.jobId}-${job.endAsset.outputIndex}`,
        ttlSeconds,
        allowedStorageHosts: options.allowedStorageHosts,
      });
    },

    async recordSubmission(job, _leaseToken, task) {
      return asVideoJob(await advance(job, "submitted", { providerRequestId: task.providerRequestId }));
    },

    async getSubmissionPayload(job): Promise<StoredVideoSubmission | null> {
      const { data, error } = await service().from("higgsfield_submission_payloads")
        .select("request_url,request_body,source_url_expires_at")
        .eq("job_id", job.id).maybeSingle();
      if (error) throw new Error("Could not read the stored provider submission.");
      return data ? {
        requestUrl: data.request_url,
        requestBody: data.request_body,
        sourceUrlExpiresAt: Date.parse(data.source_url_expires_at),
      } : null;
    },

    async storeSubmissionPayload(job, leaseToken, request) {
      const { data, error } = await service().rpc("store_higgsfield_submission_payload", {
        p_job_id: job.id,
        p_lease_token: leaseToken,
        p_idempotency_key: job.idempotencyKey,
        p_request_url: request.requestUrl,
        p_request_body: request.requestBody,
        p_source_url_expires_at: new Date(request.sourceUrlExpiresAt).toISOString(),
      });
      if (error || !data?.[0]) throw new Error("Could not preserve the idempotent provider request.");
      return {
        requestUrl: data[0].request_url,
        requestBody: data[0].request_body,
        sourceUrlExpiresAt: Date.parse(data[0].source_url_expires_at),
      };
    },

    async recordProviderMetadata(job, leaseToken, metadata) {
      const { data, error } = await service().rpc("record_higgsfield_provider_metadata", {
        p_job_id: job.id,
        p_lease_token: leaseToken,
        p_correlation_id: metadata.correlationId ?? null,
        p_expires_at: metadata.expiresAt ?? null,
      });
      if (error || data !== true) throw new Error("Could not persist Higgsfield response metadata.");
    },

    async resolveCancellationUnavailable(job, leaseToken) {
      const { data, error } = await service().rpc("resolve_video_generation_cancellation_race", {
        p_job_id: job.id,
        p_lease_token: leaseToken,
      });
      if (error || data !== true) throw new Error("Could not reconcile provider cancellation state.");
    },

    async settleProviderCancellation(job, leaseToken) {
      const { data, error } = await service().rpc("settle_higgsfield_cancellation", {
        p_job_id: job.id,
        p_lease_token: leaseToken,
      });
      if (error || data !== true) throw new Error("Could not persist provider cancellation state.");
    },

    async schedulePoll(job, _leaseToken, nextPollAt, state) {
      const seconds = Math.max(1, Math.min(3600, Math.ceil((nextPollAt - Date.now()) / 1000)));
      await advance(job, state === "processing" ? "processing" : "poll", {
        providerRequestId: job.providerRequestId,
        retryDelaySeconds: seconds,
      });
    },

    async persistOutput(job, outputUrl, signal): Promise<PersistedVideoOutput> {
      if (!job.providerRequestId) throw new Error("Video provider request ID is missing.");
      const path = `${job.ownerId}/${job.id}/video-${job.id}.mp4`;
      return persistProviderVideo({
        outputUrl,
        allowedHosts: options.allowedProviderOutputHosts,
        fetcher,
        path,
        providerOutputId: job.providerRequestId,
        signal,
        async upload(storagePath, bytes, mimeType) {
          const { error } = await service().storage
            .from("generation-results")
            .upload(storagePath, bytes, { contentType: mimeType, upsert: true });
          if (error) throw new Error("Could not persist the generated video.");
        },
      });
    },

    async complete(job, _leaseToken, output) {
      if (!job.providerRequestId) throw new Error("Video provider request ID is missing.");
      const resultMetadata: Json = {
        video: {
          path: output.path,
          mimeType: output.mimeType,
          bytes: output.bytes,
          providerOutputId: output.providerOutputId,
        },
        providerRequestId: job.providerRequestId,
      };
      await advance(job, "completed", { providerRequestId: job.providerRequestId, resultMetadata });
    },

    async fail(job, _leaseToken, code) {
      await advance(job, "failed", { errorMessage: code.slice(0, 2000) });
    },

    async cancel(job) {
      await advance(job, "cancelled");
    },

    async isCancellationRequested(job) {
      const { data, error } = await service()
        .from("generation_jobs")
        .select("cancel_requested_at")
        .eq("id", job.id)
        .maybeSingle();
      if (error) throw new Error("Could not check video job cancellation.");
      return data?.cancel_requested_at !== null && data?.cancel_requested_at !== undefined;
    },

    async releaseForRetry(job, _leaseToken, delayMs) {
      const seconds = Math.max(1, Math.min(3600, Math.ceil(delayMs / 1000)));
      await advance(job, "retry", { providerRequestId: job.providerRequestId, retryDelaySeconds: seconds });
    },
  };
}

export type VideoJobOwnerClient = SupabaseClient<Database>;
