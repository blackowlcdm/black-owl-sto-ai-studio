import { createMockVideoDemoHandlers } from "@/lib/generation/mock-video-api";
import { mockVideoDemoService } from "@/lib/generation/mock-video-service-instance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const handlers = createMockVideoDemoHandlers({
  service: mockVideoDemoService,
  enabled: () => process.env.NODE_ENV === "development",
});

export const POST = handlers.POST;
