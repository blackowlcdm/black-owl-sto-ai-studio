import "server-only";

import type { GenerationJobView } from "@/lib/generation/generation-result-view";
import { toGenerationJobView } from "@/lib/generation/results";
import { getHiggsfieldI2vModel } from "@/lib/generation/providers/higgsfield-i2v-catalog";
import type { createClient } from "@/lib/supabase/server";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export type HomeMedia = {
  id: string;
  kind: "image" | "video";
  url: string;
  prompt: string;
  modelName: string;
  completedAt: string;
};

/** Turns finished jobs into displayable media, newest first. */
export function mediaFromJobs(jobs: readonly GenerationJobView[]): HomeMedia[] {
  return jobs.flatMap((job): HomeMedia[] => {
    const completedAt = job.completed_at ?? job.created_at;
    const modelName = getHiggsfieldI2vModel(job.model)?.name ?? job.model;
    if (job.video?.url) {
      return [{ id: job.id, kind: "video", url: job.video.url, prompt: job.prompt, modelName, completedAt }];
    }
    const image = job.images.find((candidate) => candidate.url);
    return image?.url
      ? [{ id: job.id, kind: "image", url: image.url, prompt: job.prompt, modelName, completedAt }]
      : [];
  });
}

/**
 * The viewer's latest finished outputs (row-level security applies), signed
 * for display. Failures return an empty list; the home page stays usable.
 */
export async function loadRecentMedia(supabase: ServerClient, limit = 5): Promise<HomeMedia[]> {
  const { data, error } = await supabase
    .from("generation_jobs")
    .select("*")
    .eq("status", "completed")
    .order("completed_at", { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  try {
    const views = await Promise.all(data.map((job) => toGenerationJobView(supabase, job)));
    return mediaFromJobs(views);
  } catch {
    return [];
  }
}
