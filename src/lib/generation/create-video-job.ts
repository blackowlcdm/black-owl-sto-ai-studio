import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, GenerationJobRow, Json } from "../supabase/database.types";

export async function createVideoGenerationJob(options: {
  userClient: SupabaseClient<Database>;
  actorId: string;
  projectId: string | null;
  model: "mock-video-standard" | "mock-video-studio" | "higgsfield-kling-25-pro-i2v";
  prompt: string;
  sourceAssetId: string;
  sourceJobId: string;
  sourceOutputIndex: number;
  settings: {
    duration: "5s" | "8s" | "10s" | "12s" | 5 | 10;
    aspectRatio?: "16:9" | "9:16" | "1:1";
    resolution?: "720p" | "1080p";
    cfg_scale?: number;
    negative_prompt?: string;
    motionOption?: string;
  };
  idempotencyKey: string;
}): Promise<GenerationJobRow> {
  if (
    options.sourceAssetId !== `${options.sourceJobId}-${options.sourceOutputIndex}` ||
    !Number.isInteger(options.sourceOutputIndex) || options.sourceOutputIndex < 1 || options.sourceOutputIndex > 4
  ) throw new Error("The selected source asset is invalid.");
  const p_settings: Json = {
    sourceAsset: { jobId: options.sourceJobId, outputIndex: options.sourceOutputIndex },
    duration: options.settings.duration,
    ...(options.settings.aspectRatio ? { aspectRatio: options.settings.aspectRatio } : {}),
    ...(options.settings.resolution ? { resolution: options.settings.resolution } : {}),
    ...(options.settings.cfg_scale !== undefined ? { cfg_scale: options.settings.cfg_scale } : {}),
    ...(options.settings.negative_prompt !== undefined ? { negative_prompt: options.settings.negative_prompt } : {}),
    ...(options.settings.motionOption ? { motionOption: options.settings.motionOption } : {}),
  };
  const { data, error } = await options.userClient.rpc("create_video_generation_job", {
    p_project_id: options.projectId,
    p_model: options.model,
    p_prompt: options.prompt,
    p_settings,
    p_idempotency_key: options.idempotencyKey,
  });
  if (error || !data?.[0] || data[0].user_id !== options.actorId) {
    console.error("Video job creation failed.", error?.code);
    throw new Error("Could not create the video generation job.");
  }
  return data[0];
}
