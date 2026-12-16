import { videoJobHandlers } from "@/lib/generation/higgsfield-video-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await context.params;
  return videoJobHandlers.regenerate(request, jobId);
}
