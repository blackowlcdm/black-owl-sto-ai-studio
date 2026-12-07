import type { ProviderExecutionResult } from "./types";

export const GENERATION_IMAGE_MAX_BYTES = 25 * 1024 * 1024;
export const GENERATION_IMAGE_MAX_COUNT = 4;

export type PersistedImage = {
  path: string;
  mimeType: "image/png" | "image/jpeg";
  bytes: number;
};

export type ImageOutputStorage = {
  upload(path: string, bytes: Uint8Array, mimeType: PersistedImage["mimeType"]): Promise<void>;
  remove(paths: readonly string[]): Promise<void>;
};

export type ImageOutputPersistence = {
  images: PersistedImage[];
  storagePaths: string[];
  providerJobId: string | null;
  metadata: { images: PersistedImage[]; providerResponseIds: string[] };
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function invalidOutput(): never {
  throw new Error("Generation output does not meet the private image storage contract.");
}

function matchesImageSignature(bytes: Uint8Array, mimeType: string) {
  if (mimeType === "image/png") {
    return bytes.length >= 8 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  }
  return mimeType === "image/jpeg" && bytes.length >= 3 &&
    bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function providerResponseIds(result: ProviderExecutionResult): string[] {
  const value = result.metadata.providerResponseIds;
  const values = Array.isArray(value)
    ? value
    : result.providerResponseId === null
      ? []
      : [result.providerResponseId];
  if (
    values.length > GENERATION_IMAGE_MAX_COUNT ||
    values.some((item) => typeof item !== "string" || !item.trim() || item.length > 512)
  ) {
    return invalidOutput();
  }
  return values;
}

export async function persistImageOutput(options: {
  actorId: string;
  jobId: string;
  result: ProviderExecutionResult;
  storage: ImageOutputStorage;
  createObjectId(): string;
}): Promise<ImageOutputPersistence> {
  const { actorId, jobId, result, storage, createObjectId } = options;
  if (!UUID_PATTERN.test(actorId) || !UUID_PATTERN.test(jobId)) return invalidOutput();
  if (
    !Array.isArray(result.assets) ||
    result.assets.length < 1 ||
    result.assets.length > GENERATION_IMAGE_MAX_COUNT
  ) return invalidOutput();

  const responseIds = providerResponseIds(result);
  if (
    result.providerResponseId !== null &&
    (typeof result.providerResponseId !== "string" ||
      !result.providerResponseId.trim() ||
      result.providerResponseId.length > 512)
  ) return invalidOutput();

  const prepared = result.assets.map((asset, index) => {
    if (
      asset.kind !== "image" ||
      (asset.mimeType !== "image/png" && asset.mimeType !== "image/jpeg") ||
      !(asset.bytes instanceof Uint8Array) ||
      asset.bytes.byteLength < 1 ||
      asset.bytes.byteLength > GENERATION_IMAGE_MAX_BYTES ||
      !matchesImageSignature(asset.bytes, asset.mimeType) ||
      !asset.metadata || typeof asset.metadata !== "object" || Array.isArray(asset.metadata)
    ) return invalidOutput();

    const objectId = createObjectId();
    if (!UUID_PATTERN.test(objectId)) return invalidOutput();
    const extension = asset.mimeType === "image/jpeg" ? "jpg" : "png";
    return {
      bytes: asset.bytes,
      image: {
        path: `${actorId}/${jobId}/${index + 1}-${objectId}.${extension}`,
        mimeType: asset.mimeType,
        bytes: asset.bytes.byteLength,
      },
    };
  });
  const paths: string[] = [];
  try {
    for (const output of prepared) {
      paths.push(output.image.path);
      await storage.upload(output.image.path, output.bytes, output.image.mimeType);
    }
  } catch (error) {
    if (paths.length) {
      try {
        await storage.remove(paths);
      } catch {
        console.error("Could not clean up partial generation output.");
      }
    }
    throw error;
  }

  const images = prepared.map(({ image }) => image);
  return {
    images,
    storagePaths: paths,
    providerJobId: result.providerResponseId,
    metadata: { images, providerResponseIds: responseIds },
  };
}
