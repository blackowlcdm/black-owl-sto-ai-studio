import { getAuthState } from "@/lib/auth";
import {
  createStagingSourceImageDiagnosticHandler,
  logSourceImageStorageFailure,
  sourceImageDiagnosticStoragePath,
  SOURCE_IMAGE_STORAGE_BUCKET,
} from "@/lib/generation/source-image-upload";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export const POST = createStagingSourceImageDiagnosticHandler({
  environment: () => ({
    VERCEL_ENV: process.env.VERCEL_ENV,
    VERCEL_GIT_COMMIT_REF: process.env.VERCEL_GIT_COMMIT_REF,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  }),
  async authenticate() {
    const client = await createClient();
    const auth = await getAuthState(client);
    return auth.status === "authenticated" ? auth.context.userId : null;
  },
  async upload(ownerId, correlationId, bytes, mimeType) {
    const path = sourceImageDiagnosticStoragePath(ownerId, correlationId, mimeType);
    const client = await createClient();
    const { error } = await client.storage.from(SOURCE_IMAGE_STORAGE_BUCKET).upload(path, bytes, {
      contentType: mimeType,
      upsert: false,
    });
    if (error) throw error;
  },
  logFailure(error, correlationId) {
    logSourceImageStorageFailure(error, undefined, correlationId);
  },
});
