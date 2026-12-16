import "server-only";

import { assetFilename } from "@/lib/assets";
import { getHiggsfieldI2vModel } from "@/lib/generation/providers/higgsfield-i2v-catalog";
import {
  formatEstimatedCost,
  ownerLabel,
  reviewRpcArgs,
  reviewVideoPath,
  type ReviewFilters,
  type ReviewVideoRow,
} from "@/lib/review-studio-core";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export type ReviewVideo = {
  id: string;
  ownerId: string;
  ownerName: string;
  isOwn: boolean;
  projectName: string | null;
  modelName: string;
  prompt: string;
  cost: string | null;
  location: string | null;
  completedAt: string;
  videoUrl: string | null;
  downloadUrl: string | null;
};

export type ReviewFilterOptions = {
  owners: { value: string; label: string }[];
  projects: { value: string; label: string }[];
  models: { value: string; label: string }[];
};

const SIGNED_URL_SECONDS = 60 * 60;

/**
 * Lists the team's completed Higgsfield videos. The database function checks
 * the caller's active profile; videos are signed with the service client
 * because Storage policies only let users read their own folders.
 */
export async function loadReviewVideos(supabase: ServerClient, actorId: string, filters: ReviewFilters) {
  const { data, error } = await supabase.rpc("list_review_videos", reviewRpcArgs(filters));
  if (error) {
    console.error("Review videos could not be loaded.", error.code);
    throw new Error("Review videos could not be loaded.");
  }
  const rows = (data ?? []) as ReviewVideoRow[];
  const bucket = createServiceClient().storage.from("generation-results");
  const videos = await Promise.all(rows.map(async (row): Promise<ReviewVideo> => {
    const path = reviewVideoPath(row);
    let videoUrl: string | null = null;
    let downloadUrl: string | null = null;
    if (path) {
      const [view, download] = await Promise.all([
        bucket.createSignedUrl(path, SIGNED_URL_SECONDS),
        bucket.createSignedUrl(path, SIGNED_URL_SECONDS, {
          download: assetFilename(row.prompt, row.id, 1, "video/mp4"),
        }),
      ]);
      if (view.error || download.error) console.error("Review video could not be signed.", row.id);
      videoUrl = view.data?.signedUrl ?? null;
      downloadUrl = download.data?.signedUrl ?? null;
    }
    return {
      id: row.id,
      ownerId: row.user_id,
      ownerName: ownerLabel(row),
      isOwn: row.user_id === actorId,
      projectName: row.project_name,
      modelName: getHiggsfieldI2vModel(row.model)?.name ?? row.model,
      prompt: row.prompt,
      cost: formatEstimatedCost(row.estimated_cost_usd),
      location: row.request_location,
      completedAt: row.completed_at ?? row.created_at,
      videoUrl,
      downloadUrl,
    };
  }));
  return { videos, total: rows[0]?.total_count ?? 0 };
}

export async function loadReviewFilterOptions(supabase: ServerClient): Promise<ReviewFilterOptions> {
  const { data, error } = await supabase.rpc("list_review_video_filters");
  if (error) {
    console.error("Review filters could not be loaded.", error.code);
    return { owners: [], projects: [], models: [] };
  }
  const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label);
  const rows = data ?? [];
  return {
    owners: rows.filter((row) => row.kind === "owner")
      .map((row) => ({ value: row.value, label: ownerLabel({ owner_name: row.label, user_id: row.value }) }))
      .sort(byLabel),
    projects: rows.filter((row) => row.kind === "project")
      .map((row) => ({ value: row.value, label: row.label ?? "Untitled project" }))
      .sort(byLabel),
    models: rows.filter((row) => row.kind === "model")
      .map((row) => ({ value: row.value, label: getHiggsfieldI2vModel(row.value)?.name ?? row.value }))
      .sort(byLabel),
  };
}

/** Prompt and model of a team video, for "Use prompt" in the Generator. */
export async function loadReviewPrompt(supabase: ServerClient, jobId: string) {
  const { data, error } = await supabase.rpc("list_review_videos", { p_job_id: jobId, p_limit: 1 });
  if (error || !data?.[0]) return null;
  return { prompt: data[0].prompt, modelId: data[0].model };
}
