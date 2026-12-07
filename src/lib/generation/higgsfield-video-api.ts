import { parseAssetKey } from "../assets";

type CreateInput = {
  actorId: string;
  projectId: string | null;
  prompt: string;
  sourceAssetId: string;
  sourceJobId: string;
  sourceOutputIndex: number;
  duration: 5 | 10;
  cfgScale: number;
  negativePrompt: string;
  idempotencyKey: string;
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

type Dependencies = {
  authenticate(request: Request): Promise<string | null>;
  ready(): boolean;
  create(input: CreateInput): Promise<VideoJobSnapshot>;
  get(actorId: string, jobId: string): Promise<VideoJobSnapshot | null>;
  requestCancellation(actorId: string, jobId: string): Promise<boolean>;
  run(jobId: string): Promise<void>;
  signOutput(actorId: string, job: VideoJobSnapshot): Promise<string | null>;
  createIdempotencyKey?(): string;
};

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
    if (!isRecord(payload) || payload.modelId !== "higgsfield-kling-25-pro-i2v") {
      return json({ error: "Select the supported Kling 2.5 Turbo Pro image-to-video model." }, 400);
    }
    if (Object.keys(payload).some((key) => !["modelId", "prompt", "sourceAssetId", "sourceKind", "projectId", "idempotencyKey", "settings"].includes(key))) {
      return json({ error: "Video request contains unsupported fields." }, 400);
    }
    const prompt = typeof payload.prompt === "string" ? payload.prompt.trim() : "";
    const assetId = typeof payload.sourceAssetId === "string" ? payload.sourceAssetId : "";
    const sourceKind = payload.sourceKind ?? "history";
    const asset = parseAssetKey(assetId);
    const uploadedAsset = sourceKind === "upload" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-1$/i.test(assetId)
      ? { jobId: assetId.slice(0, -2), outputIndex: 1 }
      : null;
    const settings = isRecord(payload.settings) ? payload.settings : {};
    if (Object.keys(settings).some((key) => !["duration", "cfg_scale", "negative_prompt"].includes(key))) {
      return json({ error: "Video settings contain unsupported fields." }, 400);
    }
    const duration = settings.duration;
    const cfgScale = settings.cfg_scale;
    const negativePrompt = settings.negative_prompt;
    const projectId = payload.projectId === null || payload.projectId === "" ? null : payload.projectId;
    const idempotencyKey = payload.idempotencyKey;
    if ((sourceKind !== "history" && sourceKind !== "upload") || !(sourceKind === "history" ? asset : uploadedAsset) || prompt.length < 1 || prompt.length > 4000 ||
      (duration !== 5 && duration !== 10) || typeof cfgScale !== "number" || !Number.isFinite(cfgScale) || cfgScale < 0 || cfgScale > 1 ||
      Math.round(cfgScale * 100) !== cfgScale * 100 || typeof negativePrompt !== "string" || negativePrompt.length > 2000 ||
      (projectId !== null && !isUuid(projectId)) || !isIdempotencyKey(idempotencyKey)) {
      return json({ error: "Review the prompt, owned source image, duration, CFG scale, and request key." }, 400);
    }

    try {
      const job = await dependencies.create({
        actorId,
        projectId,
        prompt,
        sourceAssetId: assetId,
        sourceJobId: (sourceKind === "history" ? asset : uploadedAsset)!.jobId,
        sourceOutputIndex: (sourceKind === "history" ? asset : uploadedAsset)!.outputIndex,
        duration,
        cfgScale,
        negativePrompt,
        idempotencyKey,
      });
      if (job.user_id !== actorId || job.provider !== "higgsfield" || job.model !== payload.modelId) {
        return json({ error: "The created video job could not be verified." }, 403);
      }
      try { await dependencies.run(job.id); } catch { /* The persisted job remains available for a later owner poll. */ }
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

  return { POST, GET, poll, cancel };
}
