import type { VideoProvider, VideoProviderTask } from "../video-infrastructure";

export type MockVideoScenario = "complete" | "fail" | "cancel" | "transient_poll_failure";

export function createMockVideoProvider(options: {
  scenario?: MockVideoScenario;
  pollsBeforeCompletion?: number;
  outputUrl?: string;
  beforeSubmit?: () => void | Promise<void>;
} = {}): VideoProvider & { getSubmissionCount(): number } {
  const scenario = options.scenario ?? "complete";
  const pollsBeforeCompletion = Math.max(0, options.pollsBeforeCompletion ?? 1);
  const tasks = new Map<string, { polls: number; cancelled: boolean; transientFailureUsed: boolean }>();
  const idempotency = new Map<string, string>();
  let submissionCount = 0;

  return {
    async submit({ job, idempotencyKey, signal }) {
      if (signal.aborted) throw signal.reason ?? new Error("Mock video submission was cancelled.");
      await options.beforeSubmit?.();
      const prior = idempotency.get(idempotencyKey);
      if (prior) {
        const state = tasks.get(prior);
        if (!state) throw new Error("Mock provider idempotency state is inconsistent.");
        return { providerRequestId: prior, state: "queued", pollAfterMs: 250 };
      }
      submissionCount += 1;
      const providerRequestId = `mock-video-${job.id}`;
      idempotency.set(idempotencyKey, providerRequestId);
      tasks.set(providerRequestId, { polls: 0, cancelled: false, transientFailureUsed: false });
      return { providerRequestId, state: "queued", pollAfterMs: 250 };
    },

    async poll(providerRequestId, signal): Promise<VideoProviderTask> {
      if (signal.aborted) throw signal.reason ?? new Error("Mock video polling was cancelled.");
      const state = tasks.get(providerRequestId);
      if (!state) return { providerRequestId, state: "failed", failureCode: "unknown_request" };
      if (state.cancelled || scenario === "cancel") return { providerRequestId, state: "cancelled" };
      if (scenario === "transient_poll_failure" && !state.transientFailureUsed) {
        state.transientFailureUsed = true;
        throw new Error("Mock transient polling failure.");
      }
      if (scenario === "fail") {
        return { providerRequestId, state: "failed", failureCode: "mock_provider_failure" };
      }
      state.polls += 1;
      if (state.polls <= pollsBeforeCompletion) {
        return { providerRequestId, state: "processing", pollAfterMs: 250 };
      }
      return {
        providerRequestId,
        state: "completed",
        ...(options.outputUrl
          ? { outputUrl: options.outputUrl }
          : { mockOutput: "no_fixture" as const }),
      };
    },

    async cancel(providerRequestId) {
      const state = tasks.get(providerRequestId);
      if (state) state.cancelled = true;
    },

    getSubmissionCount() {
      return submissionCount;
    },
  };
}
