import { parseAssetKey } from "../assets";
import {
  buildHiggsfieldI2vBody,
  getHiggsfieldI2vModel,
  validateHiggsfieldI2vSettings,
  type HiggsfieldI2vModel,
} from "./providers/higgsfield-i2v-catalog";

// Higgsfield's estimate endpoint takes the same body as the generation request
// and returns {"usd": "<decimal>"}. Image-to-video models reject a body without
// the source image (HTTP 400), so the estimate signs the actor's own selected
// source image (and optional end frame) for a short time, exactly as a
// submission would.
const API_ORIGIN = "https://api.higgsfield.ai";
// The motion prompt does not change the price; a fixed prompt keeps user text
// out of estimate requests and satisfies models with a minimum prompt length.
const ESTIMATE_PROMPT_PLACEHOLDER = "Cost estimate for this video";

export type HiggsfieldEstimatorDependencies = {
  credentials(): string | null;
  /** Signs a short-lived URL for a source image the actor owns, or returns null. */
  signSource(actorId: string, assetId: string): Promise<string | null>;
  fetcher?: typeof fetch;
};

export type HiggsfieldEstimateInput = {
  model: HiggsfieldI2vModel;
  settings: unknown;
  sourceAssetId: string;
  endAssetId?: string | null;
};

export type HiggsfieldEstimateOutcome =
  | { ok: true; usd: string }
  | { ok: false; status: number; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function signOrNull(dependencies: HiggsfieldEstimatorDependencies, actorId: string, assetId: string) {
  try {
    return await dependencies.signSource(actorId, assetId);
  } catch {
    return null;
  }
}

/** Asks Higgsfield for the USD estimate of one job built from owned assets. */
export function createHiggsfieldEstimator(dependencies: HiggsfieldEstimatorDependencies) {
  const fetcher = dependencies.fetcher ?? fetch;

  return async function estimate(actorId: string, input: HiggsfieldEstimateInput): Promise<HiggsfieldEstimateOutcome> {
    const { model } = input;
    const credentials = dependencies.credentials();
    if (!credentials) return { ok: false, status: 503, error: "Higgsfield is not configured on the server." };
    const settings = validateHiggsfieldI2vSettings(model, input.settings);
    if (!settings.ok) return { ok: false, status: 400, error: "Review the video settings before estimating." };
    if (!parseAssetKey(input.sourceAssetId)) {
      return { ok: false, status: 400, error: "Select a source image before estimating." };
    }
    const sourceUrl = await signOrNull(dependencies, actorId, input.sourceAssetId);
    if (!sourceUrl) return { ok: false, status: 404, error: "The selected source image is unavailable." };

    let endFrameUrl: string | null = null;
    if (input.endAssetId) {
      if (!model.endFrameField) return { ok: false, status: 400, error: `${model.name} does not support an end frame.` };
      if (!parseAssetKey(input.endAssetId)) return { ok: false, status: 400, error: "Select an owned end frame image." };
      endFrameUrl = await signOrNull(dependencies, actorId, input.endAssetId);
      if (!endFrameUrl) return { ok: false, status: 404, error: "The selected end frame image is unavailable." };
    }
    const providerRequest = buildHiggsfieldI2vBody(model, {
      sourceUrl,
      endFrameUrl,
      prompt: ESTIMATE_PROMPT_PLACEHOLDER,
      settings: settings.settings,
    });
    if (!providerRequest.ok) return { ok: false, status: 400, error: "Review the video settings before estimating." };

    let response: Response;
    try {
      response = await fetcher(`${API_ORIGIN}/estimate/${model.path}`, {
        method: "POST",
        headers: { Authorization: `Key ${credentials}`, "Content-Type": "application/json" },
        body: JSON.stringify(providerRequest.body),
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      return { ok: false, status: 502, error: "Higgsfield could not be reached for an estimate." };
    }
    if (!response.ok) {
      console.error("Higgsfield estimate failed.", model.id, response.status);
      return { ok: false, status: 502, error: "Higgsfield did not return an estimate for these settings." };
    }
    const body = await response.json().catch(() => null) as unknown;
    const usd = isRecord(body) ? body.usd : undefined;
    if (typeof usd !== "string" || !/^\d{1,6}(\.\d{1,6})?$/.test(usd)) {
      return { ok: false, status: 502, error: "Higgsfield returned an estimate in an unexpected format." };
    }
    return { ok: true, usd };
  };
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}

export function createHiggsfieldEstimateHandler(
  dependencies: HiggsfieldEstimatorDependencies & { authenticate(request: Request): Promise<string | null> },
) {
  const estimate = createHiggsfieldEstimator(dependencies);

  return async function POST(request: Request) {
    if (!sameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);
    const actorId = await dependencies.authenticate(request);
    if (!actorId) return json({ error: "Authentication is required." }, 401);
    if (!dependencies.credentials()) return json({ error: "Higgsfield is not configured on the server." }, 503);
    const contentLength = Number(request.headers.get("content-length") ?? 0);
    if (Number.isFinite(contentLength) && contentLength > 16_384) return json({ error: "Estimate request is too large." }, 413);

    let payload: unknown;
    try { payload = await request.json(); } catch { return json({ error: "Request body must be valid JSON." }, 400); }
    const model = isRecord(payload) ? getHiggsfieldI2vModel(payload.modelId) : null;
    if (!isRecord(payload) || !model) return json({ error: "Select a supported Higgsfield image-to-video model." }, 400);
    const endAssetId = payload.endAssetId === undefined || payload.endAssetId === null || payload.endAssetId === ""
      ? null
      : typeof payload.endAssetId === "string" ? payload.endAssetId : "invalid";
    const outcome = await estimate(actorId, {
      model,
      settings: payload.settings,
      sourceAssetId: typeof payload.sourceAssetId === "string" ? payload.sourceAssetId : "",
      endAssetId,
    });
    return outcome.ok ? json({ modelId: model.id, usd: outcome.usd }) : json({ error: outcome.error }, outcome.status);
  };
}
