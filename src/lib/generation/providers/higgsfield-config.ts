export type HiggsfieldCredentialConfig = {
  credentials: string;
};

export type HiggsfieldCredentialConfigResult =
  | { ok: true; value: HiggsfieldCredentialConfig }
  | { ok: false; error: "missing_credentials" | "invalid_credentials_format" };

export type HiggsfieldWebhookConfiguration = {
  webhookUrl: string | null;
  secrets: readonly string[];
};

export function resolveHiggsfieldWebhookConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
): { ok: true; value: HiggsfieldWebhookConfiguration } | { ok: false; error: "invalid_webhook_configuration" } {
  const webhookUrl = environment.HF_WEBHOOK_URL?.trim() || null;
  const current = environment.HF_WEBHOOK_SECRET?.trim() || null;
  const previous = environment.HF_WEBHOOK_PREVIOUS_SECRET?.trim() || null;
  if (webhookUrl) {
    try {
      const parsed = new URL(webhookUrl);
      if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password || parsed.port || parsed.hash) {
        return { ok: false, error: "invalid_webhook_configuration" };
      }
    } catch {
      return { ok: false, error: "invalid_webhook_configuration" };
    }
    if (!current || !current.startsWith("whsec_")) {
      return { ok: false, error: "invalid_webhook_configuration" };
    }
  }
  if (current && !current.startsWith("whsec_")) return { ok: false, error: "invalid_webhook_configuration" };
  if (previous && !previous.startsWith("whsec_")) return { ok: false, error: "invalid_webhook_configuration" };
  return { ok: true, value: { webhookUrl, secrets: [current, previous].filter((value): value is string => value !== null) } };
}

export function resolveHiggsfieldCredentialConfig(
  environment: Readonly<Record<string, string | undefined>>,
): HiggsfieldCredentialConfigResult {
  const credentials = environment.HF_CREDENTIALS?.trim();
  if (!credentials) {
    return { ok: false, error: "missing_credentials" };
  }

  const parts = credentials.split(":");
  if (parts.length !== 2 || !parts[0]?.trim() || !parts[1]?.trim()) {
    return { ok: false, error: "invalid_credentials_format" };
  }

  return { ok: true, value: { credentials } };
}
