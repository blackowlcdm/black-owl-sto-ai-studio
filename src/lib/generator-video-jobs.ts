import "server-only";

import type { createClient } from "@/lib/supabase/server";
import {
  GENERATOR_VIDEO_JOB_LIMIT,
  ownVideoPath,
  toGeneratorVideoJob,
  type GeneratorVideoJob,
} from "@/lib/generator-video-jobs-core";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

/** Signed playback links last long enough to watch from an open Generator tab. */
const PLAYBACK_URL_TTL_SECONDS = 60 * 60;

/**
 * The viewer's own recent Higgsfield video jobs, newest first, with signed
 * playback links for completed ones. Read through the viewer's session (RLS).
 */
export async function loadOwnVideoJobs(
  supabase: SupabaseServerClient,
  userId: string,
): Promise<{ jobs: GeneratorVideoJob[]; error: boolean }> {
  const { data, error } = await supabase
    .from("generation_jobs")
    .select("id, user_id, model, prompt, status, error_message, created_at, completed_at, project_id, cancel_unavailable_at, result_metadata")
    .eq("user_id", userId)
    .eq("provider", "higgsfield")
    .order("created_at", { ascending: false })
    .limit(GENERATOR_VIDEO_JOB_LIMIT);

  if (error) {
    console.error("Generator video jobs could not be loaded.", error.code);
    return { jobs: [], error: true };
  }

  const rows = data ?? [];
  const paths = rows.flatMap((row) => {
    const path = row.status === "completed" ? ownVideoPath(userId, row.id, row.result_metadata) : null;
    return path ? [path] : [];
  });

  const urls = new Map<string, string>();
  if (paths.length) {
    const { data: signed, error: signError } = await supabase.storage
      .from("generation-results")
      .createSignedUrls(paths, PLAYBACK_URL_TTL_SECONDS);
    if (signError) {
      console.error("Generator video links could not be signed.", signError.name);
    }
    for (const entry of signed ?? []) {
      if (entry.path && entry.signedUrl && !entry.error) urls.set(entry.path, entry.signedUrl);
    }
  }

  const jobs = rows.flatMap((row) => {
    const path = ownVideoPath(userId, row.id, row.result_metadata);
    const job = toGeneratorVideoJob(row, path ? urls.get(path) ?? null : null);
    return job ? [job] : [];
  });
  return { jobs, error: false };
}
