// Real providers run only when the server environment lists them explicitly in
// STO_ACTIVE_PROVIDERS (comma-separated). Listing a provider is the operator's
// confirmation that its credentials are set and the database migrations are
// applied on that deployment. Unknown or empty values activate nothing.

export const ACTIVATABLE_PROVIDERS = ["google_gemini"] as const;
export type ActivatableProvider = (typeof ACTIVATABLE_PROVIDERS)[number];

function isActivatableProvider(value: string): value is ActivatableProvider {
  return (ACTIVATABLE_PROVIDERS as readonly string[]).includes(value);
}

export function parseActivatedProviders(
  raw: string | undefined,
): ActivatableProvider[] {
  if (!raw) return [];
  const activated = new Set<ActivatableProvider>();
  for (const entry of raw.split(",")) {
    const value = entry.trim();
    if (isActivatableProvider(value)) activated.add(value);
  }
  return [...activated];
}

export function getActivatedProviders(): ActivatableProvider[] {
  return parseActivatedProviders(process.env.STO_ACTIVE_PROVIDERS);
}
