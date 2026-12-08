import { randomUUID } from "node:crypto";

export const SOURCE_IMAGE_MAX_BYTES = 25 * 1024 * 1024;
export const SOURCE_IMAGE_DIAGNOSTIC_MAX_BYTES = 1024 * 1024;
export const SOURCE_IMAGE_STORAGE_BUCKET = "generation-results";
export const STAGING_SUPABASE_PROJECT_REF = "mvgxmqvgqrbrhirowgrh";

export type SourceImageMimeType = "image/png" | "image/jpeg";
type StagingDiagnosticEnvironment = {
  VERCEL_ENV?: string;
  VERCEL_GIT_COMMIT_REF?: string;
  NEXT_PUBLIC_SUPABASE_URL?: string;
};

export type SourceImageStorageFailureDetails = {
  errorCode: string;
  httpStatus: number | null;
  message: string;
  bucketName: typeof SOURCE_IMAGE_STORAGE_BUCKET;
  operation: "upload";
  correlationId?: string;
};

type SourceImageStorageFailureLogger = (
  event: string,
  details: SourceImageStorageFailureDetails,
) => void;

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function isStagingSourceImageDiagnosticEnabled(
  environment: StagingDiagnosticEnvironment,
) {
  if (environment.VERCEL_ENV !== "preview" || environment.VERCEL_GIT_COMMIT_REF !== "staging") {
    return false;
  }
  try {
    const url = new URL(environment.NEXT_PUBLIC_SUPABASE_URL ?? "");
    return url.protocol === "https:" &&
      url.hostname === `${STAGING_SUPABASE_PROJECT_REF}.supabase.co` &&
      !url.port &&
      !url.username &&
      !url.password;
  } catch {
    return false;
  }
}

export function hasValidSourceImageUploadOrigin(request: Request) {
  const origin = request.headers.get("origin");
  try {
    return Boolean(origin) && new URL(origin!).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

const SOURCE_IMAGE_STORAGE_ERROR_MESSAGES = {
  AccessDenied: "Storage denied the source image upload.",
  EntityTooLarge: "The source image exceeds the Storage size limit.",
  InvalidKey: "Storage rejected the generated object key.",
  InvalidMimeType: "Storage rejected the source image MIME type.",
  NoSuchBucket: "The configured Storage bucket was not found.",
  ResourceAlreadyExists: "The source image object already exists.",
} as const;

const UNKNOWN_STORAGE_ERROR_MESSAGE = "Unknown source image Storage error.";

function isSourceImageStorageErrorCode(value: unknown): value is keyof typeof SOURCE_IMAGE_STORAGE_ERROR_MESSAGES {
  return typeof value === "string" && Object.hasOwn(SOURCE_IMAGE_STORAGE_ERROR_MESSAGES, value);
}

export function logSourceImageStorageFailure(
  error: unknown,
  logger: SourceImageStorageFailureLogger = (event, details) => console.error(event, details),
  correlationId?: string,
) {
  const isStorageApiError = error instanceof Error && error.name === "StorageApiError";
  const storageError = isStorageApiError
    ? error as Error & { code?: unknown; status?: unknown }
    : null;
  const errorCode = isSourceImageStorageErrorCode(storageError?.code)
    ? storageError.code
    : "unknown";
  const rawStatus = storageError?.status;
  const httpStatus = typeof rawStatus === "number" && Number.isInteger(rawStatus) && rawStatus >= 100 && rawStatus <= 599
    ? rawStatus
    : null;

  logger("Source image storage upload failed.", {
    errorCode,
    httpStatus,
    message: isSourceImageStorageErrorCode(storageError?.code)
      ? SOURCE_IMAGE_STORAGE_ERROR_MESSAGES[storageError.code]
      : UNKNOWN_STORAGE_ERROR_MESSAGE,
    bucketName: SOURCE_IMAGE_STORAGE_BUCKET,
    operation: "upload",
    ...(correlationId ? { correlationId } : {}),
  });
}

export function sourceImageStoragePath(ownerId: string, sourceId: string, mimeType: SourceImageMimeType) {
  return `${ownerId}/${sourceId}/1-${sourceId}.${mimeType === "image/png" ? "png" : "jpg"}`;
}

export function sourceImageDiagnosticStoragePath(ownerId: string, correlationId: string, mimeType: SourceImageMimeType) {
  if (!isUuid(ownerId) || !isUuid(correlationId)) {
    throw new Error("Source image diagnostic identity is invalid.");
  }
  return `${ownerId}/diagnostics/${correlationId}/source.${mimeType === "image/png" ? "png" : "jpg"}`;
}

export function validateSourceImage(bytes: Uint8Array, mimeType: string): SourceImageMimeType | null {
  if (bytes.byteLength < 1 || bytes.byteLength > SOURCE_IMAGE_MAX_BYTES) return null;
  if (mimeType === "image/png" && bytes.byteLength >= 8 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "image/png";
  if (mimeType === "image/jpeg" && bytes.byteLength >= 3 &&
      bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

export function createSourceImageUploadHandler(dependencies: {
  authenticate(request: Request): Promise<string | null>;
  upload(ownerId: string, sourceId: string, bytes: Uint8Array, mimeType: SourceImageMimeType): Promise<void>;
  createId?: () => string;
}) {
  return async function POST(request: Request) {
    if (!hasValidSourceImageUploadOrigin(request)) {
      return Response.json({ error: "Request origin could not be verified." }, { status: 403 });
    }
    const ownerId = await dependencies.authenticate(request);
    if (!ownerId) return Response.json({ error: "Authentication is required." }, { status: 401 });
    const length = Number(request.headers.get("content-length") ?? 0);
    if (Number.isFinite(length) && length > SOURCE_IMAGE_MAX_BYTES + 16_384) {
      return Response.json({ error: "Source images must be 25 MiB or smaller." }, { status: 413 });
    }

    let form: FormData;
    try { form = await request.formData(); } catch {
      return Response.json({ error: "Choose a PNG or JPEG image to upload." }, { status: 400 });
    }
    const file = form.get("sourceImage");
    if (!(file instanceof File)) return Response.json({ error: "Choose a PNG or JPEG image to upload." }, { status: 400 });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mimeType = validateSourceImage(bytes, file.type);
    if (!mimeType) return Response.json({ error: "Unsupported or invalid image. Use a PNG or JPEG up to 25 MiB." }, { status: 400 });

    const sourceId = (dependencies.createId ?? randomUUID)();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sourceId)) {
      return Response.json({ error: "Could not prepare the image upload." }, { status: 500 });
    }
    try {
      await dependencies.upload(ownerId, sourceId, bytes, mimeType);
    } catch {
      return Response.json({ error: "The source image could not be stored. Try again." }, { status: 503 });
    }
    return Response.json({ sourceAssetId: `${sourceId}-1`, name: file.name, mimeType, bytes: bytes.byteLength }, { status: 201 });
  };
}

export function createStagingSourceImageDiagnosticHandler(dependencies: {
  environment(): StagingDiagnosticEnvironment;
  authenticate(request: Request): Promise<string | null>;
  upload(ownerId: string, correlationId: string, bytes: Uint8Array, mimeType: SourceImageMimeType): Promise<void>;
  createId?: () => string;
  logFailure?: (error: unknown, correlationId: string) => void;
}) {
  return async function POST(request: Request) {
    const correlationId = (dependencies.createId ?? randomUUID)();
    if (!isUuid(correlationId)) {
      return Response.json({ ok: false, error: "Diagnostic request could not be prepared." }, { status: 500 });
    }

    if (!isStagingSourceImageDiagnosticEnabled(dependencies.environment())) {
      return Response.json({ ok: false, error: "Not found.", correlationId }, { status: 404 });
    }
    if (!hasValidSourceImageUploadOrigin(request)) {
      return Response.json({ ok: false, error: "Request origin could not be verified.", correlationId }, { status: 403 });
    }

    const ownerId = await dependencies.authenticate(request);
    if (!ownerId || !isUuid(ownerId)) {
      return Response.json({ ok: false, error: "Authentication is required.", correlationId }, { status: 401 });
    }

    const contentLength = Number(request.headers.get("content-length") ?? 0);
    if (Number.isFinite(contentLength) && contentLength > SOURCE_IMAGE_DIAGNOSTIC_MAX_BYTES + 16_384) {
      return Response.json({ ok: false, error: "Diagnostic images must be 1 MiB or smaller.", correlationId }, { status: 413 });
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return Response.json({ ok: false, error: "Choose a PNG or JPEG diagnostic image.", correlationId }, { status: 400 });
    }
    const file = form.get("sourceImage");
    if (!(file instanceof File)) {
      return Response.json({ ok: false, error: "Choose a PNG or JPEG diagnostic image.", correlationId }, { status: 400 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const mimeType = validateSourceImage(bytes, file.type);
    if (!mimeType || bytes.byteLength > SOURCE_IMAGE_DIAGNOSTIC_MAX_BYTES) {
      return Response.json({ ok: false, error: "Use a valid PNG or JPEG image up to 1 MiB.", correlationId }, { status: 400 });
    }

    try {
      await dependencies.upload(ownerId, correlationId, bytes, mimeType);
      return Response.json({ ok: true, correlationId }, { status: 201 });
    } catch (error) {
      (dependencies.logFailure ?? ((failure, id) => logSourceImageStorageFailure(failure, undefined, id)))(error, correlationId);
      return Response.json({
        ok: false,
        error: "Storage diagnostic upload failed.",
        correlationId,
      }, { status: 503 });
    }
  };
}
