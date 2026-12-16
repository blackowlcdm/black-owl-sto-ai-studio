import { MAX_ACTIVE_VIDEO_JOBS } from "./higgsfield-video-limits";
import { parseAssetKey } from "../assets";
import type { HiggsfieldEstimateInput, HiggsfieldEstimateOutcome } from "./higgsfield-estimate-api";
import {
  getHiggsfieldI2vModel,
  validateHiggsfieldI2vPrompt,
  validateHiggsfieldI2vSettings,
  type HiggsfieldI2vModel,
} from "./providers/higgsfield-i2v-catalog";

type CreateInput = {
  actorId: string;
  projectId: string | null;
  prompt: string;
  sourceAssetId: string;
  sourceJobId: string;
  sourceOutputIndex: number;
  endAsset: { jobId: string; outputIndex: number } | null;
  modelId: HiggsfieldI2vModel["id"];
  settings: Record<string, string | number | boolean>;
  idempotencyKey: string;
  /** Approximate request location from the hosting platform, if any. */
  location: string | null;
};

/** What a re-generation copies from an earlier job the actor owns. */
export type RegenerationSource = {
  modelId: string;
  prompt: string;
  projectId: string | null;
  /** The stored job settings, including sourceAsset and optional endAsset. */
  settings: Record<string, unknown>;
};

export type VideoJobSnapshot = {
  id: string;
  user_id: string;
  provider: string;
  model: string;
  prompt: string;
  status: "queued" | "processing" | "submitted" | "completed" | "failed" | "cancelled";
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
  result_metadata: unknown;
  cancel_unavailable_at?: string | null;
};

export { ACTIVE_VIDEO_JOB_WINDOW_MS, MAX_ACTIVE_VIDEO_JOBS } from "./higgsfield-video-limits";

type Dependencies = {
  authenticate(request: Request): Promise<string | null>;
  /** Counts the actor's in-progress Higgsfield jobs created within the active window. */
  countActive?(actorId: string): Promise<number>;
  ready(): boolean;
  create(input: CreateInput): Promise<VideoJobSnapshot>;
  get(actorId: string, jobId: string): Promise<VideoJobSnapshot | null>;
  requestCancellation(actorId: string, jobId: string): Promise<boolean>;
  run(jobId: string): Promise<void>;
  signOutput(actorId: string, job: VideoJobSnapshot): Promise<string | null>;
  createIdempotencyKey?(): string;
  /** Stores the cost estimate and location on a new job; failures are tolerated. */
  recordContext?(job: VideoJobSnapshot, input: CreateInput): Promise<void>;
  getRegenerationSource?(actorId: string, jobId: string): Promise<RegenerationSource | null>;
  estimate?(actorId: string, input: HiggsfieldEstimateInput): Promise<HiggsfieldEstimateOutcome>;
};

function headerText(value: string | null) {
  if (!value) return null;
  let text = value;
  try { text = decodeURIComponent(value); } catch { /* keep the raw header */ }
  text = text.replace(/[\p{Cc}\p{Cf}]/gu, "").trim();
  return text ? text.slice(0, 60) : null;
}

/**
 * Approximate location from the hosting platform's IP geolocation headers
 * (Vercel sets these on every request). VPNs and proxies change the result.
 */
export function requestLocation(headers: Headers): string | null {
  const parts = [
    headerText(headers.get("x-vercel-ip-city")),
    headerText(headers.get("x-vercel-ip-country-region")),
    headerText(headers.get("x-vercel-ip-country")),
  ].filter((part): part is string => Boolean(part));
  const location = [...new Set(parts)].join(", ").slice(0, 120);
  return location || null;
}

function assetFromSettings(value: unknown) {
  if (!isRecord(value)) return null;
  const { jobId, outputIndex } = value;
  if (!isUuid(jobId) || typeof outputIndex !== "number" || !Number.isInteger(outputIndex) || outputIndex < 1 || outputIndex > 4) {
    return null;
  }
  return { jobId, outputIndex };
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function isIdempotencyKey(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9._:-]{8,128}$/.test(value);
}

function statusView(job: VideoJobSnapshot, videoUrl: string | null) {
  const ambiguousSubmission = job.error_message === "provider_submission_outcome_unknown";
  return {
    id: job.id,
    provider: job.provider,
    model: job.model,
    prompt: job.prompt,
    status: job.status === "submitted" ? "queued" : job.status,
    error: ambiguousSubmission
      ? "Higgsfield may have accepted this request, but its request ID was not saved. Do not submit it again until the provider status is reconciled."
      : job.error_message,
    retryAllowed: !ambiguousSubmission,
    createdAt: job.created_at,
    completedAt: job.completed_at,
    cancellationUnavailable: Boolean(job.cancel_unavailable_at),
    videoUrl,
  };
}

export function createHiggsfieldVideoHandlers(dependencies: Dependencies) {
  async function POST(request: Request) {
    if (!sameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);
    const actorId = await dependencies.authenticate(request);
    if (!actorId) return json({ error: "Authentication is required." }, 401);
    if (!dependencies.ready()) return json({ error: "Higgsfield video output host allowlist is not configured." }, 503);
    const contentLength = Number(request.headers.get("content-length") ?? 0);
    if (Number.isFinite(contentLength) && contentLength > 16_384) return json({ error: "Video request is too large." }, 413);

    let payload: unknown;
    try { payload = await request.json(); } catch { return json({ error: "Request body must be valid JSON." }, 400); }
    const model = isRecord(payload) ? getHiggsfieldI2vModel(payload.modelId) : null;
    if (!isRecord(payload) || !model) {
      return json({ error: "Select a supported Higgsfield image-to-video model." }, 400);
    }
    if (Object.keys(payload).some((key) => !["modelId", "prompt", "sourceAssetId", "sourceKind", "endAssetId", "projectId", "idempotencyKey", "settings"].includes(key))) {
      return json({ error: "Video request contains unsupported fields." }, 400);
    }
    const prompt = typeof payload.prompt === "string" ? payload.prompt.trim() : "";
    const assetId = typeof payload.sourceAssetId === "string" ? payload.sourceAssetId : "";
    const sourceKind = payload.sourceKind ?? "history";
    const asset = parseAssetKey(assetId);
    const uploadedAsset = sourceKind === "upload" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-1$/i.test(assetId)
      ? { jobId: assetId.slice(0, -2), outputIndex: 1 }
      : null;
    let endAsset: { jobId: string; outputIndex: number } | null = null;
    if (payload.endAssetId !== undefined && payload.endAssetId !== null && payload.endAssetId !== "") {
      if (!model.endFrameField) return json({ error: `${model.name} does not support an end frame.` }, 400);
      endAsset = typeof payload.endAssetId === "string" ? parseAssetKey(payload.endAssetId) : null;
      if (!endAsset) return json({ error: "Select an owned end frame image." }, 400);
    }
    const settings = validateHiggsfieldI2vSettings(model, payload.settings);
    if (!settings.ok) {
      return json({ error: settings.field
        ? `The ${model.name} setting "${settings.field}" is not supported or out of range.`
        : "Video settings must be an object." }, 400);
    }
    const projectId = payload.projectId === null || payload.projectId === "" ? null : payload.projectId;
    const idempotencyKey = payload.idempotencyKey;
    if ((sourceKind !== "history" && sourceKind !== "upload") || !(sourceKind === "history" ? asset : uploadedAsset) ||
      !validateHiggsfieldI2vPrompt(model, prompt) ||
      (projectId !== null && !isUuid(projectId)) || !isIdempotencyKey(idempotencyKey)) {
      return json({ error: `Review the prompt (${model.promptMinLength}-${model.promptMaxLength} characters), owned source image, and request key.` }, 400);
    }

    return createAndRun({
      actorId,
      projectId,
      prompt,
      sourceAssetId: assetId,
      sourceJobId: (sourceKind === "history" ? asset : uploadedAsset)!.jobId,
      sourceOutputIndex: (sourceKind === "history" ? asset : uploadedAsset)!.outputIndex,
      endAsset,
      modelId: model.id,
      settings: settings.settings,
      idempotencyKey,
      location: requestLocation(request.headers),
    });
  }

  async function createAndRun(input: CreateInput) {
    if (dependencies.countActive) {
      let active: number;
      try {
        active = await dependencies.countActive(input.actorId);
      } catch {
        return json({ error: "Videos in progress could not be counted. Nothing was submitted; try again." }, 503);
      }
      if (active >= MAX_ACTIVE_VIDEO_JOBS) {
        return json({ error: `You already have ${MAX_ACTIVE_VIDEO_JOBS} videos in progress. Wait for one to finish, then generate again.` }, 429);
      }
    }
    try {
      const job = await dependencies.create(input);
      if (job.user_id !== input.actorId || job.provider !== "higgsfield" || job.model !== input.modelId) {
        return json({ error: "The created video job could not be verified." }, 403);
      }
      // The estimate and location are informational; they never block the job.
      const context = dependencies.recordContext
        ? dependencies.recordContext(job, input).catch(() => undefined)
        : Promise.resolve();
      const run = dependencies.run(job.id).catch(() => undefined);
      await Promise.all([context, run]);
      return json({ job: statusView(job, null) }, 202);
    } catch {
      return json({ error: "The video job could not be created. Verify the source asset and database lifecycle migration." }, 503);
    }
  }

  async function GET(request: Request, jobId: string) {
    const actorId = await dependencies.authenticate(request);
    if (!actorId) return json({ error: "Authentication is required." }, 401);
    if (!isUuid(jobId)) return json({ error: "Video job was not found." }, 404);
    const job = await dependencies.get(actorId, jobId);
    if (!job || job.user_id !== actorId || job.provider !== "higgsfield") return json({ error: "Video job was not found." }, 404);
    const videoUrl = job.status === "completed" ? await dependencies.signOutput(actorId, job) : null;
    return json({ job: statusView(job, videoUrl) });
  }

  async function poll(request: Request, jobId: string) {
    if (!sameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);
    const actorId = await dependencies.authenticate(request);
    if (!actorId) return json({ error: "Authentication is required." }, 401);
    if (!isUuid(jobId)) return json({ error: "Video job was not found." }, 404);
    const job = await dependencies.get(actorId, jobId);
    if (!job || job.user_id !== actorId || job.provider !== "higgsfield") return json({ error: "Video job was not found." }, 404);
    if (["queued", "processing", "submitted"].includes(job.status)) {
      try { await dependencies.run(jobId); } catch { return json({ error: "The video worker could not advance this job." }, 503); }
    }
    const updated = await dependencies.get(actorId, jobId);
    if (!updated || updated.user_id !== actorId) return json({ error: "Video job was not found." }, 404);
    const videoUrl = updated.status === "completed" ? await dependencies.signOutput(actorId, updated) : null;
    return json({ job: statusView(updated, videoUrl) });
  }

  async function cancel(request: Request, jobId: string) {
    if (!sameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);
    const actorId = await dependencies.authenticate(request);
    if (!actorId) return json({ error: "Authentication is required." }, 401);
    if (!isUuid(jobId)) return json({ error: "Video job was not found." }, 404);
    const job = await dependencies.get(actorId, jobId);
    if (!job || job.user_id !== actorId || job.provider !== "higgsfield") return json({ error: "Video job was not found." }, 404);
    if (!["queued", "processing", "submitted"].includes(job.status)) return json({ error: "Video job is already terminal." }, 409);
    if (!await dependencies.requestCancellation(actorId, jobId)) return json({ error: "Video job was not found." }, 404);
    try { await dependencies.run(jobId); } catch { return json({ error: "Cancellation was recorded but the worker could not confirm it." }, 503); }
    const updated = await dependencies.get(actorId, jobId);
    return updated ? json({ job: statusView(updated, null) }, 202) : json({ error: "Video job was not found." }, 404);
  }

  /**
   * Re-generates one of the actor's own videos with the same prompt, source
   * image, end frame, settings, and project. mode "estimate" only prices it.
   */
  async function regenerate(request: Request, jobId: string) {
    if (!sameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);
    const actorId = await dependencies.authenticate(request);
    if (!actorId) return json({ error: "Authentication is required." }, 401);
    if (!dependencies.ready()) return json({ error: "Higgsfield video output host allowlist is not configured." }, 503);
    if (!isUuid(jobId) || !dependencies.getRegenerationSource) return json({ error: "Video job was not found." }, 404);
    let payload: unknown;
    try { payload = await request.json(); } catch { return json({ error: "Request body must be valid JSON." }, 400); }
    if (!isRecord(payload) || (payload.mode !== "estimate" && payload.mode !== "create")) {
      return json({ error: "Choose whether to estimate or create the re-generation." }, 400);
    }

    const original = await dependencies.getRegenerationSource(actorId, jobId);
    if (!original) return json({ error: "Only your own completed videos can be re-generated." }, 404);
    const model = getHiggsfieldI2vModel(original.modelId);
    if (!model) return json({ error: "This video's model is no longer available." }, 409);
    const { sourceAsset: rawSource, endAsset: rawEnd, ...rawSettings } = original.settings;
    const source = assetFromSettings(rawSource);
    const end = rawEnd === undefined ? null : assetFromSettings(rawEnd);
    const settings = validateHiggsfieldI2vSettings(model, rawSettings);
    if (!source || (rawEnd !== undefined && !end) || (end && !model.endFrameField) || !settings.ok ||
      !validateHiggsfieldI2vPrompt(model, original.prompt)) {
      return json({ error: `These settings are no longer valid for ${model.name}. Start a new video from the Generator.` }, 409);
    }
    const sourceAssetId = `${source.jobId}-${source.outputIndex}`;

    if (payload.mode === "estimate") {
      if (!dependencies.estimate) return json({ error: "Cost estimates are unavailable." }, 503);
      const outcome = await dependencies.estimate(actorId, {
        model,
        settings: settings.settings,
        sourceAssetId,
        endAssetId: end ? `${end.jobId}-${end.outputIndex}` : null,
      });
      return outcome.ok
        ? json({ modelId: model.id, modelName: model.name, usd: outcome.usd })
        : json({ error: outcome.error }, outcome.status);
    }

    if (!isIdempotencyKey(payload.idempotencyKey)) return json({ error: "A request key is required." }, 400);
    return createAndRun({
      actorId,
      projectId: original.projectId,
      prompt: original.prompt,
      sourceAssetId,
      sourceJobId: source.jobId,
      sourceOutputIndex: source.outputIndex,
      endAsset: end,
      modelId: model.id,
      settings: settings.settings,
      idempotencyKey: payload.idempotencyKey,
      location: requestLocation(request.headers),
    });
  }

  return { POST, GET, poll, cancel, regenerate };
}
