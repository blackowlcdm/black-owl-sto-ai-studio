import { parseAssetKey } from "../assets";
import type { GenerationJobRow } from "../supabase/database.types";
import { VIDEO_SOURCE_MAX_BYTES, VIDEO_SOURCE_URL_TTL_SECONDS } from "./video-infrastructure";

type ImageMetadata = { path: string; mimeType: "image/png" | "image/jpeg"; bytes: number };

function getImages(job: GenerationJobRow): readonly ImageMetadata[] {
  if (job.status !== "completed" || !job.result_metadata || typeof job.result_metadata !== "object") return [];
  const images = (job.result_metadata as { images?: unknown }).images;
  if (!Array.isArray(images)) return [];
  return images.filter((image): image is ImageMetadata => {
    if (!image || typeof image !== "object") return false;
    const candidate = image as Record<string, unknown>;
    return typeof candidate.path === "string" &&
      (candidate.mimeType === "image/png" || candidate.mimeType === "image/jpeg") &&
      typeof candidate.bytes === "number" && Number.isSafeInteger(candidate.bytes) &&
      candidate.bytes > 0 && candidate.bytes <= VIDEO_SOURCE_MAX_BYTES;
  });
}

export class OwnedVideoSourceUnavailable extends Error {
  constructor() {
    super("The selected source image is unavailable.");
    this.name = "OwnedVideoSourceUnavailable";
  }
}

export async function createOwnedVideoSourceUrl(options: {
  actorId: string;
  assetId: string;
  getJob(jobId: string): Promise<GenerationJobRow | null>;
  getUploadedSource?(sourceId: string): Promise<ImageMetadata | null>;
  createSignedUrl(path: string, expiresIn: number): Promise<string>;
  allowedStorageHosts: readonly string[];
}): Promise<{ url: string; expiresIn: number; sourceJobId: string; outputIndex: number }> {
  const asset = parseAssetKey(options.assetId);
  if (!asset) throw new OwnedVideoSourceUnavailable();
  const job = await options.getJob(asset.jobId);
  let image: ImageMetadata | undefined;
  if (job && job.user_id === options.actorId) {
    image = getImages(job)[asset.outputIndex - 1];
    if (!image || !image.path.startsWith(`${job.user_id}/${job.id}/`)) throw new OwnedVideoSourceUnavailable();
  } else if (!job && asset.outputIndex === 1 && options.getUploadedSource) {
    image = (await options.getUploadedSource(asset.jobId)) ?? undefined;
    if (!image || !image.path.startsWith(`${options.actorId}/${asset.jobId}/`)) throw new OwnedVideoSourceUnavailable();
  } else {
    throw new OwnedVideoSourceUnavailable();
  }
  const expiresIn = Math.min(VIDEO_SOURCE_URL_TTL_SECONDS, 300);
  const signedUrl = await options.createSignedUrl(image.path, expiresIn);
  let url: URL;
  try {
    url = new URL(signedUrl);
  } catch {
    throw new OwnedVideoSourceUnavailable();
  }
  if (
    url.protocol !== "https:" || url.username || url.password || url.hash || url.port ||
    !options.allowedStorageHosts.some((host) => host.toLowerCase() === url.hostname.toLowerCase())
  ) throw new OwnedVideoSourceUnavailable();
  return { url: url.toString(), expiresIn, sourceJobId: asset.jobId, outputIndex: asset.outputIndex };
}
