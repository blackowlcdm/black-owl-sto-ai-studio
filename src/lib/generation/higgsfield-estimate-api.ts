import { parseAssetKey } from "../assets";
import {
  buildHiggsfieldI2vBody,
  getHiggsfieldI2vModel,
  validateHiggsfieldI2vSettings,
} from "./providers/higgsfield-i2v-catalog";

// Higgsfield's estimate endpoint takes the same body as the generation request
// and returns {"usd": "<decimal>"}. Image-to-video models reject a body without
// the source image (HTTP 400), so the estimate signs the actor's own selected
// source image for a short time, exactly as a submission would.
const API_ORIGIN = "https://api.higgsfield.ai";
// The motion prompt does not change the price; a fixed prompt keeps user text
// out of estimate requests and satisfies models with a minimum prompt length.
const ESTIMATE_PROMPT_PLACEHOLDER = "Cost estimate for this video";

type Dependencies = {
  authenticate(request: Request): Promise<string | null>;
  credentials(): string | null;
  /** Signs a short-lived URL for a source image the actor owns, or returns null. */
  signSource(actorId: string, assetId: string): Promise<string | null>;
  fetcher?: typeof fetch;
};

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}

export function createHiggsfieldEstimateHandler(dependencies: Dependencies) {
  const fetcher = dependencies.fetcher ?? fetch;

  return async function POST(request: Request) {
    if (!sameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);
    const actorId = await dependencies.authenticate(request);
    if (!actorId) return json({ error: "Authentication is required." }, 401);
    const credentials = dependencies.credentials();
    if (!credentials) return json({ error: "Higgsfield is not configured on the server." }, 503);
    const contentLength = Number(request.headers.get("content-length") ?? 0);
    if (Number.isFinite(contentLength) && contentLength > 16_384) return json({ error: "Estimate request is too large." }, 413);

    let payload: unknown;
    try { payload = await request.json(); } catch { return json({ error: "Request body must be valid JSON." }, 400); }
    const model = isRecord(payload) ? getHiggsfieldI2vModel(payload.modelId) : null;
    if (!isRecord(payload) || !model) return json({ error: "Select a supported Higgsfield image-to-video model." }, 400);
    const settings = validateHiggsfieldI2vSettings(model, payload.settings);
    if (!settings.ok) return json({ error: "Review the video settings before estimating." }, 400);
    const sourceAssetId = typeof payload.sourceAssetId === "string" ? payload.sourceAssetId : "";
    if (!parseAssetKey(sourceAssetId)) return json({ error: "Select a source image before estimating." }, 400);

    let sourceUrl: string | null;
    try {
      sourceUrl = await dependencies.signSource(actorId, sourceAssetId);
    } catch {
      sourceUrl = null;
    }
    if (!sourceUrl) return json({ error: "The selected source image is unavailable." }, 404);

    let endFrameUrl: string | null = null;
    if (payload.endAssetId !== undefined && payload.endAssetId !== null && payload.endAssetId !== "") {
      if (!model.endFrameField) return json({ error: `${model.name} does not support an end frame.` }, 400);
      const endAssetId = typeof payload.endAssetId === "string" ? payload.endAssetId : "";
      if (!parseAssetKey(endAssetId)) return json({ error: "Select an owned end frame image." }, 400);
      try {
        endFrameUrl = await dependencies.signSource(actorId, endAssetId);
      } catch {
        endFrameUrl = null;
      }
      if (!endFrameUrl) return json({ error: "The selected end frame image is unavailable." }, 404);
    }
    const providerRequest = buildHiggsfieldI2vBody(model, {
      sourceUrl,
      endFrameUrl,
      prompt: ESTIMATE_PROMPT_PLACEHOLDER,
      settings: settings.settings,
    });
    if (!providerRequest.ok) return json({ error: "Review the video settings before estimating." }, 400);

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
      return json({ error: "Higgsfield could not be reached for an estimate." }, 502);
    }
    if (!response.ok) {
      console.error("Higgsfield estimate failed.", model.id, response.status);
      return json({ error: "Higgsfield did not return an estimate for these settings." }, 502);
    }
    const body = await response.json().catch(() => null) as unknown;
    const usd = isRecord(body) ? body.usd : undefined;
    if (typeof usd !== "string" || !/^\d{1,6}(\.\d{1,6})?$/.test(usd)) {
      return json({ error: "Higgsfield returned an estimate in an unexpected format." }, 502);
    }
    return json({ modelId: model.id, usd });
  };
}
