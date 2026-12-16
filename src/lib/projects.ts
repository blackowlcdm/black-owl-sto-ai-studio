import "server-only";

import { assetFilename } from "@/lib/assets";
import { buildGenerationJobView, type GenerationJobView } from "@/lib/generation/generation-result-view";
import { PROJECT_RESULTS_PAGE_SIZE } from "@/lib/project-access";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export type ProjectResult = GenerationJobView & {
  ownerId: string;
  ownerName: string | null;
};

const SIGNED_URL_SECONDS = 60 * 60;

/**
 * Display names for project owners. Profiles are readable only by the trusted
 * server, so names are read with the service client after the caller's active
 * profile was checked. A failure falls back to short ids rather than an error.
 */
export async function loadProfileNames(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  try {
    const { data, error } = await createServiceClient()
      .from("profiles")
      .select("id, display_name")
      .in("id", unique);
    if (error) throw error;
    return new Map((data ?? []).flatMap((row) => (row.display_name ? [[row.id, row.display_name]] : [])));
  } catch (error) {
    console.error("Project owner names could not be loaded.", (error as { code?: string })?.code ?? "unknown");
    return new Map();
  }
}

/**
 * Completed results filed under a project, from every member. The database
 * function checks the caller's active profile; files are signed with the
 * service client because Storage policies only let users read their own
 * folders, and only the exact paths the pipeline writes are signed.
 */
export async function loadProjectResults(supabase: ServerClient, projectId: string, page: number) {
  const { data, error } = await supabase.rpc("list_project_results", {
    p_project_id: projectId,
    p_limit: PROJECT_RESULTS_PAGE_SIZE,
    p_offset: (page - 1) * PROJECT_RESULTS_PAGE_SIZE,
  });
  if (error) {
    console.error("Project results could not be loaded.", error.code);
    throw new Error("Project results could not be loaded.");
  }
  const rows = data ?? [];
  const bucket = createServiceClient().storage.from("generation-results");

  const results = await Promise.all(rows.map(async (row): Promise<ProjectResult> => {
    const view = await buildGenerationJobView(row, async (image, index) => {
      const [display, download] = await Promise.all([
        bucket.createSignedUrl(image.path, SIGNED_URL_SECONDS),
        bucket.createSignedUrl(image.path, SIGNED_URL_SECONDS, {
          download: assetFilename(row.prompt, row.id, index + 1, image.mimeType),
        }),
      ]);
      if (display.error) throw display.error;
      return { url: display.data.signedUrl, downloadUrl: download.data?.signedUrl ?? null };
    }, async (video) => {
      const [display, download] = await Promise.all([
        bucket.createSignedUrl(video.path, SIGNED_URL_SECONDS),
        bucket.createSignedUrl(video.path, SIGNED_URL_SECONDS, {
          download: assetFilename(row.prompt, row.id, 1, "video/mp4"),
        }),
      ]);
      if (display.error) throw display.error;
      return { url: display.data.signedUrl, downloadUrl: download.data?.signedUrl ?? null };
    });
    return { ...view, ownerId: row.user_id, ownerName: row.owner_name };
  }));

  return { results, total: Number(rows[0]?.total_count ?? 0) };
}
