import { randomUUID } from "node:crypto";

export const SOURCE_IMAGE_MAX_BYTES = 25 * 1024 * 1024;

export type SourceImageMimeType = "image/png" | "image/jpeg";

export function sourceImageStoragePath(ownerId: string, sourceId: string, mimeType: SourceImageMimeType) {
  return `${ownerId}/${sourceId}/1-${sourceId}.${mimeType === "image/png" ? "png" : "jpg"}`;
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
    const origin = request.headers.get("origin");
    let validOrigin = false;
    try { validOrigin = Boolean(origin) && new URL(origin!).origin === new URL(request.url).origin; } catch { /* reject malformed origins */ }
    if (!validOrigin) {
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
