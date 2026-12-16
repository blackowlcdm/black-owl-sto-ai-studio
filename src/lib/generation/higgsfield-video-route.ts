import "server-only";

import { getAuthState } from "@/lib/auth";
import { createVideoGenerationJob } from "@/lib/generation/create-video-job";
import {
  createHiggsfieldEstimateHandler,
  createHiggsfieldEstimator,
  type HiggsfieldEstimatorDependencies,
} from "@/lib/generation/higgsfield-estimate-api";
import { getHiggsfieldI2vModel } from "@/lib/generation/providers/higgsfield-i2v-catalog";
import { ACTIVE_VIDEO_JOB_WINDOW_MS, createHiggsfieldVideoHandlers, type VideoJobSnapshot } from "@/lib/generation/higgsfield-video-api";
import { parseVideoOutputHosts } from "@/lib/generation/video-output-hosts";
import { runHiggsfieldVideoJob } from "@/lib/generation/higgsfield-video-worker";
import { resolveHiggsfieldCredentialConfig, resolveHiggsfieldWebhookConfiguration } from "@/lib/generation/providers/higgsfield-config";
import { signOwnedVideoSource } from "@/lib/generation/supabase-video-job-store";
import { getSupabaseConfig } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import type { GenerationJobRow } from "@/lib/supabase/database.types";

function snapshot(row: GenerationJobRow): VideoJobSnapshot {
  return {
    id: row.id,
    user_id: row.user_id,
    provider: row.provider,
    model: row.model,
    prompt: row.prompt,
    status: row.status,
    error_message: row.error_message,
    created_at: row.created_at,
    completed_at: row.completed_at,
    result_metadata: row.result_metadata,
    cancel_unavailable_at: row.cancel_unavailable_at,
  };
}

async function authenticateActiveUser() {
  const client = await createClient();
  const auth = await getAuthState(client);
  return auth.status === "authenticated" ? auth.context.userId : null;
}

/** True when the server has everything a real Higgsfield video job needs. */
export function isHiggsfieldVideoReady() {
  try {
    return resolveHiggsfieldCredentialConfig(process.env).ok &&
      resolveHiggsfieldWebhookConfiguration(process.env).ok &&
      parseVideoOutputHosts(process.env.HIGGSFIELD_VIDEO_OUTPUT_HOSTS).length > 0;
  } catch {
    return false;
  }
}

const estimatorDependencies: HiggsfieldEstimatorDependencies = {
  credentials() {
    const config = resolveHiggsfieldCredentialConfig(process.env);
    return config.ok ? config.value.credentials : null;
  },
  async signSource(actorId, assetId) {
    const storageHost = new URL(getSupabaseConfig().url).hostname.toLowerCase();
    // Ownership is checked inside signOwnedVideoSource before anything is signed.
    return signOwnedVideoSource({
      service: createServiceClient(),
      actorId,
      assetId,
      ttlSeconds: 120,
      allowedStorageHosts: [storageHost],
    });
  },
};

export const estimateVideoCost = createHiggsfieldEstimateHandler({
  authenticate: authenticateActiveUser,
  ...estimatorDependencies,
});
const estimateOwnedVideo = createHiggsfieldEstimator(estimatorDependencies);

export const videoJobHandlers = createHiggsfieldVideoHandlers({
  authenticate: authenticateActiveUser,
  ready: isHiggsfieldVideoReady,
  async create(input) {
    const client = await createClient();
    const result = await createVideoGenerationJob({
      userClient: client,
      actorId: input.actorId,
      projectId: input.projectId,
      model: input.modelId,
      prompt: input.prompt,
      sourceAssetId: input.sourceAssetId,
      sourceJobId: input.sourceJobId,
      sourceOutputIndex: input.sourceOutputIndex,
      endAsset: input.endAsset,
      settings: input.settings,
      idempotencyKey: input.idempotencyKey,
    });
    return snapshot(result);
  },
  async get(actorId, jobId) {
    const client = await createClient();
    const { data, error } = await client.from("generation_jobs").select("*")
      .eq("id", jobId).eq("user_id", actorId).maybeSingle();
    if (error) throw new Error("Video job lookup failed.");
    return data ? snapshot(data) : null;
  },
  async requestCancellation(_actorId, jobId) {
    const client = await createClient();
    const { data, error } = await client.rpc("request_video_generation_cancellation", { p_job_id: jobId });
    if (error) throw new Error("Video job cancellation failed.");
    return data;
  },
  async run(jobId) { await runHiggsfieldVideoJob(jobId); },
  async countActive(actorId) {
    const client = await createClient();
    const since = new Date(Date.now() - ACTIVE_VIDEO_JOB_WINDOW_MS).toISOString();
    const { count, error } = await client.from("generation_jobs").select("id", { count: "exact", head: true })
      .eq("user_id", actorId).eq("provider", "higgsfield")
      .in("status", ["queued", "processing", "submitted"]).gte("created_at", since);
    if (error) throw new Error("Active video job count failed.");
    return count ?? 0;
  },
  async recordContext(job, input) {
    const model = getHiggsfieldI2vModel(input.modelId);
    const estimate = model
      ? await estimateOwnedVideo(input.actorId, {
        model,
        settings: input.settings,
        sourceAssetId: input.sourceAssetId,
        endAssetId: input.endAsset ? `${input.endAsset.jobId}-${input.endAsset.outputIndex}` : null,
      })
      : null;
    const usd = estimate?.ok ? Number(estimate.usd) : null;
    if (usd === null && !input.location) return;
    const { error } = await createServiceClient().rpc("record_video_job_context", {
      p_job_id: job.id,
      p_estimated_cost_usd: usd,
      p_request_location: input.location,
    });
    if (error) console.error("Video job context could not be recorded.", error.code);
  },
  async getRegenerationSource(actorId, jobId) {
    const client = await createClient();
    const { data, error } = await client.from("generation_jobs").select("*")
      .eq("id", jobId).eq("user_id", actorId).eq("provider", "higgsfield").eq("status", "completed").maybeSingle();
    if (error) throw new Error("Video job lookup failed.");
    return data
      ? { modelId: data.model, prompt: data.prompt, projectId: data.project_id, settings: data.settings ?? {} }
      : null;
  },
  estimate: estimateOwnedVideo,
  async signOutput(actorId, job) {
    const metadata = job.result_metadata;
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
    const video = (metadata as Record<string, unknown>).video;
    if (!video || typeof video !== "object" || Array.isArray(video)) return null;
    const path = (video as Record<string, unknown>).path;
    if (typeof path !== "string" || path !== `${actorId}/${job.id}/video-${job.id}.mp4`) return null;
    const client = await createClient();
    const { data, error } = await client.storage.from("generation-results").createSignedUrl(path, 60);
    if (error) return null;
    return data.signedUrl;
  },
});

export const POST = videoJobHandlers.POST;
