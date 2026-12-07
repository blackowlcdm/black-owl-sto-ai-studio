import { getAuthState } from "@/lib/auth";
import { createSourceImageUploadHandler, sourceImageStoragePath } from "@/lib/generation/source-image-upload";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export const POST = createSourceImageUploadHandler({
  async authenticate() {
    const client = await createClient();
    const auth = await getAuthState(client);
    return auth.status === "authenticated" ? auth.context.userId : null;
  },
  async upload(ownerId, sourceId, bytes, mimeType) {
    const path = sourceImageStoragePath(ownerId, sourceId, mimeType);
    const { error } = await createServiceClient().storage.from("generation-results").upload(path, bytes, {
      contentType: mimeType,
      upsert: false,
    });
    if (error) throw new Error("Source image upload failed.");
  },
});
