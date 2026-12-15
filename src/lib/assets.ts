import type { GenerationImageView, GenerationVideoView } from "@/lib/generation/results";
import type { GenerationJobRow } from "@/lib/supabase/database.types";

export type AssetMimeType = "image/png" | "image/jpeg" | "image/svg+xml" | "video/mp4";

export type AssetView = {
  id: string;
  generationJobId: string;
  outputIndex: number;
  ownerId: string;
  projectId: string | null;
  projectName: string | null;
  title: string;
  prompt: string;
  model: string;
  createdAt: string;
  filename: string;
  storagePath: string;
  mimeType: AssetMimeType;
  fileSize: number | null;
  width: number | null;
  height: number | null;
  imageUrl: string | null;
  videoUrl?: string | null;
  downloadUrl: string | null;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createAssetKey(jobId: string, outputIndex: number) {
  return `${jobId}-${outputIndex}`;
}

export function parseAssetKey(value: string) {
  const match = /^([0-9a-f-]{36})-(\d{1,3})$/i.exec(value);
  if (!match || !UUID_PATTERN.test(match[1])) {
    return null;
  }

  const outputIndex = Number(match[2]);
  return Number.isSafeInteger(outputIndex) && outputIndex > 0
    ? { jobId: match[1], outputIndex }
    : null;
}

export function assetTitleFromPrompt(prompt: string) {
  const title = prompt.trim().replace(/\s+/g, " ");
  return title.length > 84 ? `${title.slice(0, 81).trimEnd()}...` : title;
}

export function assetFilename(
  prompt: string,
  jobId: string,
  outputIndex: number,
  mimeType: AssetMimeType,
) {
  const slug =
    prompt
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48)
      .replace(/-+$/g, "") || (mimeType === "video/mp4" ? "generated-video" : "generated-image");
  const extension =
    mimeType === "video/mp4"
      ? "mp4"
      : mimeType === "image/jpeg"
        ? "jpg"
        : mimeType === "image/svg+xml"
          ? "svg"
          : "png";

  return `${slug}-${jobId.slice(0, 8)}-${outputIndex}.${extension}`;
}

export function createAssetView(
  job: Pick<
    GenerationJobRow,
    | "id"
    | "user_id"
    | "project_id"
    | "prompt"
    | "model"
    | "created_at"
  >,
  image: GenerationImageView,
  outputIndex: number,
  projectName: string | null,
): AssetView {
  return {
    id: createAssetKey(job.id, outputIndex),
    generationJobId: job.id,
    outputIndex,
    ownerId: job.user_id,
    projectId: job.project_id,
    projectName,
    title: assetTitleFromPrompt(job.prompt),
    prompt: job.prompt,
    model: job.model,
    createdAt: job.created_at,
    filename: assetFilename(
      job.prompt,
      job.id,
      outputIndex,
      image.mimeType,
    ),
    storagePath: image.path,
    mimeType: image.mimeType,
    fileSize: image.bytes > 0 ? image.bytes : null,
    width: null,
    height: null,
    imageUrl: image.url,
    downloadUrl: image.downloadUrl,
  };
}

/** A generated video is exposed as output 1 of its job. */
export function createVideoAssetView(
  job: Parameters<typeof createAssetView>[0],
  video: GenerationVideoView,
  projectName: string | null,
): AssetView {
  return {
    id: createAssetKey(job.id, 1),
    generationJobId: job.id,
    outputIndex: 1,
    ownerId: job.user_id,
    projectId: job.project_id,
    projectName,
    title: assetTitleFromPrompt(job.prompt),
    prompt: job.prompt,
    model: job.model,
    createdAt: job.created_at,
    filename: assetFilename(job.prompt, job.id, 1, "video/mp4"),
    storagePath: video.path,
    mimeType: "video/mp4",
    fileSize: video.bytes,
    width: null,
    height: null,
    imageUrl: null,
    videoUrl: video.url,
    downloadUrl: video.downloadUrl,
  };
}
