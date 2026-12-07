export type HiggsfieldCredentialValidation =
  | { status: "valid" }
  | { status: "invalid_credentials" }
  | { status: "unavailable"; reason: "timeout" | "cancelled" | "network" | "provider_error" };

export type HiggsfieldFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

const ESTIMATE_URL = "https://api.higgsfield.ai/estimate/higgsfield-ai/soul/v2/standard";

function isEstimateResponse(value: unknown): value is { usd: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const usd = (value as Record<string, unknown>).usd;
  return typeof usd === "string" && Number.isFinite(Number(usd));
}

export async function validateHiggsfieldCredentials(
  credentials: string,
  options: { fetcher?: HiggsfieldFetch; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<HiggsfieldCredentialValidation> {
  const fetcher = options.fetcher ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8_000;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;

  try {
    const response = await fetcher(ESTIMATE_URL, {
      method: "POST",
      headers: {
        Authorization: `Key ${credentials}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ prompt: "credential validation" }),
      cache: "no-store",
      signal,
    });

    if (response.status === 401) return { status: "invalid_credentials" };
    if (response.ok) {
      const payload: unknown = await response.json();
      if (isEstimateResponse(payload)) {
        return { status: "valid" };
      }
      return { status: "unavailable", reason: "provider_error" };
    }
    return { status: "unavailable", reason: "provider_error" };
  } catch {
    if (signal.aborted) {
      return {
        status: "unavailable",
        reason: options.signal?.aborted ? "cancelled" : "timeout",
      };
    }
    return { status: "unavailable", reason: "network" };
  }
}
