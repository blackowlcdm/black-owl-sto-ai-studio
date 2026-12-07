export const DEVELOPMENT_PREVIEW_COOKIE = "sto_development_preview";
export const DEVELOPMENT_PREVIEW_COOKIE_VALUE = "enabled";

export function isDevelopmentPreviewEnabled(
  nodeEnv: string | undefined,
  cookieValue: string | undefined,
) {
  return (
    nodeEnv === "development" &&
    cookieValue === DEVELOPMENT_PREVIEW_COOKIE_VALUE
  );
}
