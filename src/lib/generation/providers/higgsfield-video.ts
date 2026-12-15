import { buildHiggsfieldI2vBody, getHiggsfieldI2vModel } from "./higgsfield-i2v-catalog";
import { InvalidVideoProviderOutput, type VideoJob, type VideoProvider, type VideoProviderTask } from "../video-infrastructure";

const API_ORIGIN = "https://api.higgsfield.ai";

type JsonRecord = Record<string, unknown>;

export type HiggsfieldApiErrorCode =
  | "credentials_invalid"
  | "account_access_denied"
  | "request_not_found"
  | "request_invalid"
  | "model_temporarily_blocked"
  | "account_queue_full"
  | "provider_unavailable"
  | "provider_request_failed"
  | "provider_network_error"
  | "cancellation_unavailable";

export class HiggsfieldApiError extends Error {
  constructor(options: {
    code: HiggsfieldApiErrorCode;
    status: number | null;
    retryable: boolean;
    retryAfterMs?: number | null;
    correlationId?: string | null;
  }) {
    super(options.code);
    this.name = "HiggsfieldApiError";
    this.code = options.code;
    this.status = options.status;
    this.retryable = options.retryable;
    this.retryAfterMs = options.retryAfterMs ?? null;
    this.correlationId = options.correlationId ?? null;
  }

  readonly code: HiggsfieldApiErrorCode;
  readonly status: number | null;
  readonly retryable: boolean;
  readonly retryAfterMs: number | null;
  readonly correlationId: string | null;
}

export type HiggsfieldSubmissionRequest = { requestUrl: string; requestBody: string };

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function trustedHttpsUrl(value: unknown, allowedHosts: readonly string[]): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && !url.hash &&
      allowedHosts.some((host) => host.toLowerCase() === url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isRequestId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function validateLifecycleUrl(value: unknown, requestId: string, suffix: "status" | "cancel") {
  if (value === undefined) return;
  if (typeof value !== "string") throw new Error("Higgsfield returned an invalid lifecycle URL.");
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("Higgsfield returned an invalid lifecycle URL."); }
  if (url.origin !== API_ORIGIN || url.pathname !== `/requests/${requestId}/${suffix}` ||
    url.username || url.password || url.port || url.search || url.hash) {
    throw new Error("Higgsfield returned an untrusted lifecycle URL.");
  }
}

function correlationId(headers: Headers) {
  const value = headers.get("X-Correlation-ID");
  return value && /^[A-Za-z0-9._:-]{1,128}$/.test(value) ? value : undefined;
}

function providerExpiry(value: unknown) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return undefined;
  return new Date(value).toISOString();
}

function parseRetryAfter(value: string | null, now = Date.now()) {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(3_600_000, Math.ceil(seconds * 1000));
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.min(3_600_000, Math.max(0, date - now)) : null;
}

function retryAfterFromBody(value: unknown) {
  if (!isRecord(value)) return null;
  const detail = isRecord(value.detail) ? value.detail : value;
  const seconds = detail.retry_after_seconds;
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0
    ? Math.min(3_600_000, Math.ceil(seconds * 1000))
    : null;
}

async function apiError(response: Response, isCancellation = false) {
  const status = response.status;
  const code: HiggsfieldApiErrorCode = isCancellation && status === 400 ? "cancellation_unavailable"
    : status === 401 ? "credentials_invalid"
    : status === 403 ? "account_access_denied"
    : status === 404 ? "request_not_found"
    : status === 400 || status === 422 ? "request_invalid"
    : status === 423 ? "model_temporarily_blocked"
    : status === 429 ? "account_queue_full"
    : status === 503 ? "provider_unavailable"
    : "provider_request_failed";
  const body = await response.clone().json().catch(() => null) as unknown;
  return new HiggsfieldApiError({
    code,
    status,
    retryable: status === 408 || status === 423 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504,
    retryAfterMs: parseRetryAfter(response.headers.get("Retry-After")) ?? retryAfterFromBody(body),
    correlationId: correlationId(response.headers),
  });
}

function mapTask(value: unknown, requestIdFallback?: string, outputHosts: readonly string[] = [], responseCorrelationId?: string): VideoProviderTask {
  if (!isRecord(value)) throw new Error("Higgsfield returned an invalid job response.");
  const requestId = typeof value.request_id === "string" ? value.request_id : requestIdFallback;
  if (!isRequestId(requestId)) {
    throw new Error("Higgsfield response is missing a valid request ID.");
  }
  validateLifecycleUrl(value.status_url, requestId, "status");
  validateLifecycleUrl(value.cancel_url, requestId, "cancel");
  const expiresAt = providerExpiry(value.expires_at) ??
    (typeof value.expires_after === "number" && Number.isFinite(value.expires_after) && value.expires_after > 0
      ? new Date(Date.now() + value.expires_after * 1000).toISOString() : undefined);
  const metadata = {
    ...(responseCorrelationId ? { providerCorrelationId: responseCorrelationId } : {}),
    ...(expiresAt ? { providerExpiresAt: expiresAt } : {}),
  };
  const status = value.status;
  if (status === "queued") return { providerRequestId: requestId, state: "queued", pollAfterMs: 2_000, ...metadata };
  if (status === "in_progress" || status === "processing") {
    return { providerRequestId: requestId, state: "processing", pollAfterMs: 2_000, ...metadata };
  }
  if (status === "canceled" || status === "cancelled") return { providerRequestId: requestId, state: "cancelled", ...metadata };
  if (status === "failed" || status === "nsfw") {
    return { providerRequestId: requestId, state: "failed", failureCode: status === "nsfw" ? "provider_nsfw" : "provider_failed", ...metadata };
  }
  if (status === "completed") {
    const video = isRecord(value.video) ? value.video : null;
    const outputUrl = video?.url;
    if (!trustedHttpsUrl(outputUrl, outputHosts)) {
      // Log only the hostname so a changed Higgsfield CDN can be added to the allowlist.
      let hostname = "unparseable";
      try { if (typeof outputUrl === "string") hostname = new URL(outputUrl).hostname; } catch { /* keep placeholder */ }
      console.warn("Higgsfield output host is not in HIGGSFIELD_VIDEO_OUTPUT_HOSTS.", hostname);
      throw new InvalidVideoProviderOutput();
    }
    return { providerRequestId: requestId, state: "completed", outputUrl, ...metadata };
  }
  throw new Error("Higgsfield returned an unsupported job status.");
}

export function createHiggsfieldVideoProvider(options: {
  credentials: string;
  fetcher?: typeof fetch;
  sourceHosts: readonly string[];
  outputHosts: readonly string[];
  webhookUrl?: string;
  sleep?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  random?: () => number;
}): VideoProvider {
  const fetcher = options.fetcher ?? fetch;
  const sleep = options.sleep ?? ((milliseconds, signal) => new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const timer = setTimeout(resolve, milliseconds);
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    signal.addEventListener("abort", abort, { once: true });
  }));
  const random = options.random ?? Math.random;
  const headers = (extra?: HeadersInit) => new Headers({
    Authorization: `Key ${options.credentials}`,
    ...Object.fromEntries(new Headers(extra).entries()),
  });

  async function request(url: string, init: RequestInit, isCancellation = false) {
    let response: Response;
    try {
      response = await fetcher(url, { ...init, redirect: "manual", cache: "no-store" });
    } catch (error) {
      if (init.signal?.aborted) throw init.signal.reason ?? error;
      throw new HiggsfieldApiError({ code: "provider_network_error", status: null, retryable: true });
    }
    if (response.status >= 300 && response.status < 400) {
      throw new HiggsfieldApiError({ code: "provider_request_failed", status: response.status, retryable: false, correlationId: correlationId(response.headers) });
    }
    if (!response.ok) throw await apiError(response, isCancellation);
    return response;
  }

  function submissionUrl(path: string) {
    const url = new URL(`${API_ORIGIN}/${path}`);
    if (options.webhookUrl) url.searchParams.set("hf_webhook", options.webhookUrl);
    return url.toString();
  }

  function buildSubmission(input: { job: VideoJob; sourceUrl: string; endFrameUrl?: string | null; idempotencyKey: string }): HiggsfieldSubmissionRequest {
    if (!trustedHttpsUrl(input.sourceUrl, options.sourceHosts)) {
      throw new Error("The owned source image URL is not trusted for provider delivery.");
    }
    if (Boolean(input.job.endAsset) !== Boolean(input.endFrameUrl)) {
      throw new Error("The end frame does not match the video job.");
    }
    if (input.endFrameUrl && !trustedHttpsUrl(input.endFrameUrl, options.sourceHosts)) {
      throw new Error("The owned end frame URL is not trusted for provider delivery.");
    }
    if (!/^[\x21-\x7e]{1,255}$/.test(input.idempotencyKey)) {
      throw new Error("Higgsfield idempotency key is invalid.");
    }
    // Stored settings are re-validated against the catalog before every
    // submission; the database only checks their shape.
    const model = getHiggsfieldI2vModel(input.job.modelId);
    if (!model) throw new Error("The video job model is not in the Higgsfield catalog.");
    const settings = Object.fromEntries(
      Object.entries(input.job.settings ?? {}).filter(([key]) => key !== "sourceAsset" && key !== "endAsset"),
    );
    const built = buildHiggsfieldI2vBody(model, {
      sourceUrl: input.sourceUrl,
      endFrameUrl: input.endFrameUrl ?? null,
      prompt: input.job.prompt ?? "",
      settings,
    });
    if (!built.ok) throw new Error(`The ${model.name} generation request failed validation.`);
    return { requestUrl: submissionUrl(model.path), requestBody: JSON.stringify(built.body) };
  }

  function parseStoredSubmission(input: {
    job: VideoJob;
    sourceUrl: string;
    endFrameUrl?: string | null;
    idempotencyKey: string;
    requestUrl?: string;
    requestBody?: string;
  }) {
    const freshlyBuilt = buildSubmission(input);
    const requestUrl = input.requestUrl ?? freshlyBuilt.requestUrl;
    const requestBody = input.requestBody ?? freshlyBuilt.requestBody;
    if (requestUrl !== freshlyBuilt.requestUrl || requestBody !== freshlyBuilt.requestBody) {
      throw new HiggsfieldApiError({ code: "request_invalid", status: 422, retryable: false });
    }
    return { requestUrl, requestBody };
  }

  return {
    prepareSubmission(input: { job: VideoJob; sourceUrl: string; endFrameUrl?: string | null; idempotencyKey: string }) {
      return buildSubmission(input);
    },

    async submit(input: {
      job: VideoJob;
      sourceUrl: string;
      endFrameUrl?: string | null;
      idempotencyKey: string;
      requestUrl?: string;
      requestBody?: string;
      signal: AbortSignal;
    }) {
      const exactRequest = parseStoredSubmission(input);
      let response: Response | undefined;
      let lastError: unknown;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          response = await request(exactRequest.requestUrl, {
            method: "POST",
            headers: headers({ "Content-Type": "application/json", "Idempotency-Key": input.idempotencyKey }),
            body: exactRequest.requestBody,
            signal: input.signal,
          });
          break;
        } catch (error) {
          lastError = error;
          if (!(error instanceof HiggsfieldApiError) || !error.retryable || attempt === 2 ||
            (error.retryAfterMs !== null && error.retryAfterMs > 15_000)) throw error;
          const backoff = Math.min(10_000, 1_000 * (2 ** attempt));
          const jittered = Math.max(100, Math.round(backoff * (0.75 + random() * 0.5)));
          const delay = error.retryAfterMs === null ? jittered : Math.max(jittered, error.retryAfterMs);
          await sleep(delay, input.signal);
        }
      }
      if (!response) throw lastError ?? new Error("Higgsfield submission did not return a response.");
      return mapTask(await response.json(), undefined, options.outputHosts, correlationId(response.headers));
    },

    async poll(providerRequestId: string, signal: AbortSignal) {
      if (!isRequestId(providerRequestId)) throw new Error("Provider request ID is invalid.");
      const response = await request(`${API_ORIGIN}/requests/${encodeURIComponent(providerRequestId)}/status`, {
        method: "GET", headers: headers(), signal,
      });
      return mapTask(await response.json(), providerRequestId, options.outputHosts, correlationId(response.headers));
    },

    async cancel(providerRequestId: string, signal: AbortSignal) {
      if (!isRequestId(providerRequestId)) throw new Error("Provider request ID is invalid.");
      await request(`${API_ORIGIN}/requests/${encodeURIComponent(providerRequestId)}/cancel`, {
        method: "POST", headers: headers(), signal,
      }, true);
    },
  };
}
