import { createMockVideoDemoService } from "./mock-video-demo";

// In-memory and development-only; jobs disappear when the dev server restarts.
const state = globalThis as typeof globalThis & {
  __blackOwlMockVideoDemoService?: ReturnType<typeof createMockVideoDemoService>;
};
export const mockVideoDemoService =
  (state.__blackOwlMockVideoDemoService ??= createMockVideoDemoService());
