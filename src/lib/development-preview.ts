import { cookies } from "next/headers";

import {
  DEVELOPMENT_PREVIEW_COOKIE,
  isDevelopmentPreviewEnabled,
} from "@/lib/development-preview-shared";

export { DEVELOPMENT_PREVIEW_COOKIE, isDevelopmentPreviewEnabled };

export async function isDevelopmentPreview() {
  if (process.env.NODE_ENV !== "development") {
    return false;
  }

  const cookieStore = await cookies();
  return isDevelopmentPreviewEnabled(
    process.env.NODE_ENV,
    cookieStore.get(DEVELOPMENT_PREVIEW_COOKIE)?.value,
  );
}

