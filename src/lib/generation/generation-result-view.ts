import type { GenerationJobRow } from "../supabase/database.types";
import { GENERATION_IMAGE_MAX_BYTES } from "./image-output-pipeline";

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
> & { images: GenerationImageView[] };

export type GenerationDownloadFilename = (
  image: StoredGenerationImage,
  index: number,
) => string;

export type GenerationImageLinkFactory = (
  image: StoredGenerationImage,
  index: number,
) => Promise<{ url: string; downloadUrl: string | null }>;

function readStoredImages(value: unknown, job: GenerationJobRow): StoredGenerationImage[] {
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
  job: GenerationJobRow,
  createLinks: GenerationImageLinkFactory,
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
  };
}
