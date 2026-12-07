import type { GenerationJobRow } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import {
  buildGenerationJobView,
  type GenerationDownloadFilename,
} from "./generation-result-view";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export type {
  GenerationImageView,
  GenerationJobView,
  StoredGenerationImage,
  GenerationDownloadFilename,
} from "./generation-result-view";

export async function toGenerationJobView(
  supabase: SupabaseServerClient,
  job: GenerationJobRow,
  downloadFilename?: GenerationDownloadFilename,
) {
  return buildGenerationJobView(job, async (image, index) => {
    const { data, error } = await supabase.storage
      .from("generation-results")
      .createSignedUrl(image.path, 60 * 60);
    if (error) {
      console.error("Could not sign generation image.", error.name);
      throw error;
    }

    const { data: downloadData, error: downloadError } = await supabase.storage
      .from("generation-results")
      .createSignedUrl(image.path, 60 * 60, {
        download: downloadFilename ? downloadFilename(image, index) : true,
      });
    if (downloadError) console.error("Could not sign image download.", downloadError.name);
    return { url: data.signedUrl, downloadUrl: downloadData?.signedUrl ?? null };
  });
}
