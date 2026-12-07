import { randomUUID } from "node:crypto";

import {
  DEVELOPMENT_PREVIEW_COOKIE,
  isDevelopmentPreviewEnabled,
} from "../development-preview-shared";
import { getModel } from "./model-registry";
import { validateGenerationRequest } from "./generation-orchestrator";
import type { MockVideoDemoService, MockVideoSource } from "./mock-video-demo";

const OWNER_COOKIE = "sto-video-demo-owner";
const MAX_REQUEST_BYTES = 12 * 1024 * 1024;
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES = new Set([
  "image/avif", "image/gif", "image/jpeg", "image/png", "image/svg+xml", "image/webp",
]);

type SourceMetadata = {
  kind?: unknown;
  assetId?: unknown;
  name?: unknown;
  mimeType?: unknown;
  bytes?: unknown;
};

function json(body: unknown, status = 200, headers: HeadersInit = {}) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Cache-Control", "private, no-store");
  return Response.json(body, {
    status,
    headers: responseHeaders,
  });
}

function cookieValue(request: Request, name: string) {
  const cookieHeader = request.headers.get("cookie") ?? "";
  for (const segment of cookieHeader.split(";")) {
    const [key, ...value] = segment.trim().split("=");
    if (key === name) return value.join("=");
  }
  return null;
}

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasImageSignature(type: string, bytes: Uint8Array) {
  if (type === "image/png") {
    return bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte);
  }
  if (type === "image/jpeg") return bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (type === "image/gif") return new TextDecoder().decode(bytes.subarray(0, 6)).startsWith("GIF8");
  if (type === "image/webp") return new TextDecoder().decode(bytes.subarray(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.subarray(8, 12)) === "WEBP";
  if (type === "image/avif") return new TextDecoder().decode(bytes.subarray(4, 12)).includes("ftypavif");
  return false;
}

async function parseSource(form: FormData, sourceValue: unknown): Promise<MockVideoSource | null> {
  if (!isRecord(sourceValue)) return null;
  const source = sourceValue as SourceMetadata;
  if (
    (source.kind !== "upload" && source.kind !== "history") ||
    typeof source.assetId !== "string" || !/^[A-Za-z0-9._:-]{1,200}$/.test(source.assetId) ||
    typeof source.name !== "string" || !source.name.trim() || source.name.length > 240 ||
    typeof source.mimeType !== "string" || !IMAGE_TYPES.has(source.mimeType) ||
    typeof source.bytes !== "number" || !Number.isInteger(source.bytes) ||
    source.bytes < 1 || source.bytes > MAX_SOURCE_BYTES
  ) return null;

  if (source.kind === "upload") {
    const file = form.get("sourceImage");
    if (!(file instanceof Blob) || file.size !== source.bytes || file.type !== source.mimeType) return null;
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!hasImageSignature(source.mimeType, bytes)) return null;
  } else if (form.has("sourceImage")) {
    return null;
  }

  return {
    kind: source.kind,
    assetId: source.assetId,
    name: source.name.trim(),
    mimeType: source.mimeType,
    bytes: source.bytes,
  };
}

function cookieHeader(ownerId: string, request: Request) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${OWNER_COOKIE}=${ownerId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${secure}`;
}

export function createMockVideoDemoHandlers(options: {
  service: MockVideoDemoService;
  enabled: (request: Request) => boolean;
  previewEnabled?: (request: Request) => boolean;
  createOwnerId?: () => string;
}) {
  const createOwnerId = options.createOwnerId ?? randomUUID;
  const enabled = options.previewEnabled ?? ((request: Request) =>
    isDevelopmentPreviewEnabled(
      process.env.NODE_ENV,
      cookieValue(request, DEVELOPMENT_PREVIEW_COOKIE) ?? undefined,
    ));

  async function POST(request: Request) {
    if (!options.enabled(request) || !enabled(request)) return json({ error: "Mock video demo is available only in Development Preview." }, 404);
    if (!sameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);
    const contentLength = Number(request.headers.get("content-length") ?? 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
      return json({ error: "Source image exceeds the 10 MiB demo limit." }, 413);
    }

    let form: FormData;
    let payload: unknown;
    try {
      form = await request.formData();
      const raw = form.get("request");
      if (typeof raw !== "string") throw new Error("missing request");
      payload = JSON.parse(raw);
    } catch {
      return json({ error: "Generation request must be valid multipart form data." }, 400);
    }
    if (!isRecord(payload)) return json({ error: "Generation request must be an object." }, 400);

    const source = await parseSource(form, payload.sourceImage);
    if (!source) return json({ error: "Select a valid source image (PNG, JPEG, WebP, GIF, or AVIF; max 10 MiB)." }, 400);

    const validation = validateGenerationRequest({
      workflow: "image_to_video",
      modelId: payload.modelId,
      prompt: payload.prompt,
      projectId: null,
      source: { assetId: source.assetId },
      settings: payload.settings,
    });
    if (!validation.success || validation.request.workflow !== "image_to_video") {
      return json({ error: validation.success ? "Image-to-video request is invalid." : validation.error.publicMessage }, 400);
    }
    const model = getModel(validation.request.modelId);
    if (!model || model.providerId !== "local_mock" || model.status !== "mock_only") {
      return json({ error: "Only the local mock video model is available in this demo." }, 400);
    }

    const ownerId = cookieValue(request, OWNER_COOKIE) ?? createOwnerId();
    const job = options.service.submit({
      ownerId,
      modelId: model.id,
      prompt: validation.request.prompt,
      settings: validation.request.settings,
      sourceImage: source,
    });
    const headers = cookieHeader(ownerId, request);
    return json({ job }, 202, { "Set-Cookie": headers });
  }

  async function GET(request: Request, jobId: string) {
    if (!options.enabled(request) || !enabled(request)) return json({ error: "Mock video demo is available only in Development Preview." }, 404);
    const ownerId = cookieValue(request, OWNER_COOKIE);
    if (!ownerId) return json({ error: "Demo job was not found." }, 404);
    const job = options.service.get(ownerId, jobId);
    return job ? json({ job }) : json({ error: "Demo job was not found." }, 404);
  }

  async function poll(request: Request, jobId: string) {
    if (!options.enabled(request) || !enabled(request)) return json({ error: "Mock video demo is available only in Development Preview." }, 404);
    if (!sameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);
    const ownerId = cookieValue(request, OWNER_COOKIE);
    if (!ownerId) return json({ error: "Demo job was not found." }, 404);
    try {
      const job = await options.service.poll(ownerId, jobId);
      return job ? json({ job }) : json({ error: "Demo job was not found." }, 404);
    } catch {
      return json({ error: "The local mock worker could not advance this job." }, 500);
    }
  }

  async function cancel(request: Request, jobId: string) {
    if (!options.enabled(request) || !enabled(request)) return json({ error: "Mock video demo is available only in Development Preview." }, 404);
    if (!sameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);
    const ownerId = cookieValue(request, OWNER_COOKIE);
    if (!ownerId) return json({ error: "Demo job was not found." }, 404);
    const job = options.service.requestCancellation(ownerId, jobId);
    return job ? json({ job }, 202) : json({ error: "Demo job was not found or has already finished." }, 404);
  }

  return { POST, GET, poll, cancel };
}

