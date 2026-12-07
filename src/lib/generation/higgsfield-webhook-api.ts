import { createHash } from "node:crypto";
import { Webhook } from "standardwebhooks";

type HiggsfieldWebhookEvent = {
  webhookId: string;
  requestId: string;
  status: "completed" | "failed" | "nsfw";
  expiresAt: string | null;
  payloadSha256: string;
};

type Dependencies = {
  secrets: readonly string[];
  recordEvent(event: HiggsfieldWebhookEvent): Promise<boolean>;
};

const MAX_WEBHOOK_BYTES = 256 * 1024;

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function parseExpiry(value: unknown) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return undefined;
  return new Date(value).toISOString();
}

async function readBoundedBody(request: Request): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_WEBHOOK_BYTES) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_WEBHOOK_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function signedHeaders(request: Request) {
  const webhookId = request.headers.get("webhook-id");
  const webhookTimestamp = request.headers.get("webhook-timestamp");
  const webhookSignature = request.headers.get("webhook-signature");
  if (!webhookId || !webhookTimestamp || !webhookSignature) return null;
  return { "webhook-id": webhookId, "webhook-timestamp": webhookTimestamp, "webhook-signature": webhookSignature };
}

function verify(rawBody: Uint8Array, headers: NonNullable<ReturnType<typeof signedHeaders>>, secrets: readonly string[]) {
  for (const secret of secrets) {
    try {
      new Webhook(secret).verify(rawBody, headers, { jsonParse: false });
      return true;
    } catch {
      // Secret rotation permits an old and a new signing key to overlap temporarily.
    }
  }
  return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createHiggsfieldWebhookHandler(dependencies: Dependencies) {
  return async function POST(request: Request) {
    const rawBody = await readBoundedBody(request);
    if (!rawBody) return json({ error: "Webhook body is too large." }, 413);
    if (dependencies.secrets.length === 0) return json({ error: "Webhook signing secret is not configured." }, 503);
    const headers = signedHeaders(request);
    if (!headers || !verify(rawBody, headers, dependencies.secrets)) {
      return json({ error: "Webhook signature is invalid or expired." }, 400);
    }

    let event: unknown;
    try { event = JSON.parse(new TextDecoder().decode(rawBody)); } catch { return json({ error: "Webhook body is invalid JSON." }, 400); }
    if (!isRecord(event) || !uuid(event.request_id) ||
      (event.status !== "completed" && event.status !== "failed" && event.status !== "nsfw")) {
      return json({ error: "Webhook event does not match the Higgsfield schema." }, 400);
    }
    const expiresAt = parseExpiry(event.expires_at);
    if (expiresAt === undefined) return json({ error: "Webhook expiry timestamp is invalid." }, 400);
    if (event.status === "completed") {
      if (!isRecord(event.payload) || !isRecord(event.payload.video) ||
        typeof event.payload.video.url !== "string" || event.payload.video.url.length > 8192) {
        return json({ error: "Completed video webhook is missing its video URL." }, 400);
      }
    } else if (event.payload !== null && event.payload !== undefined) {
      return json({ error: "Terminal failure webhook has an unexpected payload." }, 400);
    }

    const webhookId = headers["webhook-id"];
    if (!/^[\x21-\x7e]{1,256}$/.test(webhookId)) return json({ error: "Webhook event ID is invalid." }, 400);
    const accepted = await dependencies.recordEvent({
      webhookId,
      requestId: event.request_id,
      status: event.status,
      expiresAt,
      payloadSha256: createHash("sha256").update(rawBody).digest("hex"),
    }).catch(() => null);
    if (accepted === null) return json({ error: "Webhook could not be durably recorded." }, 503);
    if (!accepted) return json({ error: "Webhook event ID conflicts with a previously recorded event." }, 409);
    return new Response(null, { status: 202, headers: { "Cache-Control": "no-store" } });
  };
}
