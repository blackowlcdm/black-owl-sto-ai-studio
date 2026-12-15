import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, GenerationJobRow, Json } from "../supabase/database.types";
import type { HiggsfieldI2vModel } from "./providers/higgsfield-i2v-catalog";

export async function createVideoGenerationJob(options: {
  userClient: SupabaseClient<Database>;
  actorId: string;
  projectId: string | null;
  model: "mock-video-standard" | "mock-video-studio" | HiggsfieldI2vModel["id"];
  prompt: string;
  sourceAssetId: string;
  sourceJobId: string;
  sourceOutputIndex: number;
  // Already validated by the caller (the model catalog for Higgsfield jobs).
  settings: Readonly<Record<string, string | number | boolean>>;
  idempotencyKey: string;
}): Promise<GenerationJobRow> {
  if (
    options.sourceAssetId !== `${options.sourceJobId}-${options.sourceOutputIndex}` ||
    !Number.isInteger(options.sourceOutputIndex) || options.sourceOutputIndex < 1 || options.sourceOutputIndex > 4
  ) throw new Error("The selected source asset is invalid.");
  if (Object.hasOwn(options.settings, "sourceAsset")) throw new Error("Video settings cannot override the source asset.");
  const p_settings: Json = {
    sourceAsset: { jobId: options.sourceJobId, outputIndex: options.sourceOutputIndex },
    ...options.settings,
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
