import "server-only";

import { createInternalVideoWorkerHandler } from "@/lib/generation/internal-video-worker-api";
import { runHiggsfieldVideoJob } from "@/lib/generation/higgsfield-video-worker";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = createInternalVideoWorkerHandler({
  token() { return process.env.STO_VIDEO_WORKER_TOKEN; },
  async run(lane) {
    const result = await runHiggsfieldVideoJob(undefined, lane);
    return result;
  },
});
