import "server-only";

import { createHiggsfieldWebhookHandler } from "@/lib/generation/higgsfield-webhook-api";
import { resolveHiggsfieldWebhookConfiguration } from "@/lib/generation/providers/higgsfield-config";
import { createServiceClient } from "@/lib/supabase/service";

export const runtime = "nodejs";

const webhook = createHiggsfieldWebhookHandler({
  get secrets() {
    const configuration = resolveHiggsfieldWebhookConfiguration(process.env);
    return configuration.ok ? configuration.value.secrets : [];
  },
  async recordEvent(event) {
    const { data, error } = await createServiceClient().rpc("record_higgsfield_webhook_event", {
      p_webhook_id: event.webhookId,
      p_request_id: event.requestId,
      p_status: event.status,
      p_expires_at: event.expiresAt,
      p_payload_sha256: event.payloadSha256,
    });
    if (error) throw new Error("Webhook event persistence failed.");
    return data === true;
  },
});

export const POST = webhook;
