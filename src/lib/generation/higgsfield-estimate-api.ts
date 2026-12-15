import {
  getHiggsfieldI2vModel,
  validateHiggsfieldI2vSettings,
} from "./providers/higgsfield-i2v-catalog";

// Higgsfield's estimate endpoint takes the model's own parameters and returns
// {"usd": "<decimal>"}. The source image is not sent: no image URL is signed
// for an estimate, so a model that requires one reports the estimate as
// unavailable instead of guessing a price.
const API_ORIGIN = "https://api.higgsfield.ai";
const ESTIMATE_PROMPT_PLACEHOLDER = "Cost estimate";

type Dependencies = {
  authenticate(request: Request): Promise<string | null>;
  credentials(): string | null;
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
    if (!await dependencies.authenticate(request)) return json({ error: "Authentication is required." }, 401);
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

    let response: Response;
    try {
      response = await fetcher(`${API_ORIGIN}/estimate/${model.path}`, {
        method: "POST",
        headers: { Authorization: `Key ${credentials}`, "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: ESTIMATE_PROMPT_PLACEHOLDER, ...settings.settings }),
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
