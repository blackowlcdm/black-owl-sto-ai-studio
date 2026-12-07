import { videoJobHandlers } from "@/lib/generation/higgsfield-video-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = videoJobHandlers.POST;
