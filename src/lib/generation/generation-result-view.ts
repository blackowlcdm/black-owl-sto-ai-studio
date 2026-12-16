import type { GenerationJobRow } from "../supabase/database.types";
import { GENERATION_IMAGE_MAX_BYTES } from "./image-output-pipeline";
import { VIDEO_OUTPUT_MAX_BYTES } from "./video-infrastructure";

export type StoredGenerationImage = {
  path: string;
  mimeType: "image/png" | "image/jpeg";
  bytes: number;
};

export type GenerationImageView = Omit<StoredGenerationImage, "mimeType"> & {
  mimeType: StoredGenerationImage["mimeType"] | "image/svg+xml";
  url: string | null;
  downloadUrl: string | null;
};

export type GenerationJobView = Pick<
  GenerationJobRow,
  | "id"
  | "project_id"
  | "prompt"
  | "negative_prompt"
  | "model"
  | "settings"
  | "status"
  | "error_message"
  | "created_at"
  | "completed_at"
> & { images: GenerationImageView[]; video?: GenerationVideoView | null };

export type StoredGenerationVideo = {
  path: string;
  mimeType: "video/mp4";
  bytes: number;
};

export type GenerationVideoView = StoredGenerationVideo & {
  url: string | null;
  downloadUrl: string | null;
};

/** The job columns a result view reads. */
export type ViewableGenerationJob = Pick<
  GenerationJobRow,
  | "id"
  | "user_id"
  | "project_id"
  | "prompt"
  | "negative_prompt"
  | "model"
  | "settings"
  | "status"
  | "error_message"
  | "created_at"
  | "completed_at"
  | "result_metadata"
>;

export type GenerationVideoLinkFactory = (
  video: StoredGenerationVideo,
) => Promise<{ url: string; downloadUrl: string | null }>;

// Only the exact private path the video worker writes is accepted.
function readStoredVideo(value: unknown, job: ViewableGenerationJob): StoredGenerationVideo | null {
  if (!value || typeof value !== "object" || Array.isArray(value) || !("video" in value)) return null;
  const video = value.video;
  if (!video || typeof video !== "object" || Array.isArray(video)) return null;
  const record = video as Record<string, unknown>;
  if (
    record.path !== `${job.user_id}/${job.id}/video-${job.id}.mp4` ||
    record.mimeType !== "video/mp4" ||
    typeof record.bytes !== "number" ||
    !Number.isSafeInteger(record.bytes) ||
    record.bytes < 1 ||
    record.bytes > VIDEO_OUTPUT_MAX_BYTES
  ) return null;
  return { path: record.path, mimeType: "video/mp4", bytes: record.bytes };
}

export type GenerationDownloadFilename = (
  image: StoredGenerationImage,
  index: number,
) => string;

export type GenerationImageLinkFactory = (
  image: StoredGenerationImage,
  index: number,
) => Promise<{ url: string; downloadUrl: string | null }>;

function readStoredImages(value: unknown, job: ViewableGenerationJob): StoredGenerationImage[] {
  if (!value || typeof value !== "object" || Array.isArray(value) || !("images" in value)) return [];
  const images = value.images;
  if (!Array.isArray(images) || images.length > 4) return [];

  const expectedPrefix = `${job.user_id}/${job.id}/`;
  const paths = new Set<string>();
  return images.flatMap((image) => {
    if (!image || typeof image !== "object" || Array.isArray(image)) return [];
    const record = image as Record<string, unknown>;
    if (
      typeof record.path !== "string" ||
      !record.path.startsWith(expectedPrefix) ||
      (record.mimeType !== "image/png" && record.mimeType !== "image/jpeg") ||
      typeof record.bytes !== "number" ||
      !Number.isSafeInteger(record.bytes) ||
      record.bytes < 1 ||
      record.bytes > GENERATION_IMAGE_MAX_BYTES
    ) return [];

    const suffix = record.path.slice(expectedPrefix.length);
    const match = /^([1-4])-([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.(png|jpg)$/i.exec(suffix);
    const expectedExtension = record.mimeType === "image/jpeg" ? "jpg" : "png";
    if (!match || match[3] !== expectedExtension || paths.has(record.path)) return [];
    paths.add(record.path);
    return [{ path: record.path, mimeType: record.mimeType, bytes: record.bytes }];
  });
}

export async function buildGenerationJobView(
  job: ViewableGenerationJob,
  createLinks: GenerationImageLinkFactory,
  createVideoLinks?: GenerationVideoLinkFactory,
): Promise<GenerationJobView> {
  const images = job.status === "completed" ? readStoredImages(job.result_metadata, job) : [];
  const imageViews = await Promise.all(images.map(async (image, index) => {
    try {
      const links = await createLinks(image, index);
      return { ...image, ...links };
    } catch {
      return { ...image, url: null, downloadUrl: null };
    }
  }));

  return {
    id: job.id,
    project_id: job.project_id,
    prompt: job.prompt,
    negative_prompt: job.negative_prompt,
    model: job.model,
    settings: job.settings,
    status: job.status,
    error_message: job.error_message,
    created_at: job.created_at,
    completed_at: job.completed_at,
    images: imageViews,
    video: await videoView(job, createVideoLinks),
  };
}

async function videoView(
  job: ViewableGenerationJob,
  createVideoLinks: GenerationVideoLinkFactory | undefined,
): Promise<GenerationVideoView | null> {
  const video = job.status === "completed" ? readStoredVideo(job.result_metadata, job) : null;
  if (!video) return null;
  if (!createVideoLinks) return { ...video, url: null, downloadUrl: null };
  try {
    return { ...video, ...await createVideoLinks(video) };
  } catch {
    return { ...video, url: null, downloadUrl: null };
  }
}
