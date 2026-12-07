import type {
  GenerationProviderAdapter,
  ProviderExecutionInput,
  ProviderExecutionResult,
} from "../types";

function fingerprint(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function createMockGenerationProvider(options: {
  beforeExecute?: (input: ProviderExecutionInput) => void | Promise<void>;
} = {}): GenerationProviderAdapter {
  return {
    id: "local_mock",
    supportedWorkflows: ["image", "image_to_video"],
    capabilities: [
      "text_to_image",
      "image_to_video_preview",
      "negative_prompt",
      "multiple_outputs",
      "aspect_ratio",
      "image_size",
      "duration",
      "resolution",
      "camera_movement",
    ],
    getReadiness() {
      return "mock_available";
    },
    async execute(input, context): Promise<ProviderExecutionResult> {
      if (context.signal.aborted) throw context.signal.reason ?? new Error("Mock generation was cancelled.");
      await options.beforeExecute?.(input);
      if (context.signal.aborted) throw context.signal.reason ?? new Error("Mock generation was cancelled.");
      const key = fingerprint(JSON.stringify({
        modelId: input.modelId,
        prompt: input.prompt,
        source: input.source?.assetId ?? null,
        settings: input.settings,
      }));
      const count = input.workflow === "image"
        ? Number(input.settings.numberOfOutputs ?? 1)
        : 1;
      const kind = input.workflow === "image" ? "image" : "video";
      const mimeType = kind === "image" ? "image/svg+xml" : "video/mock";
      const assets = Array.from({ length: count }, (_, index) => ({
        kind,
        mimeType,
        reference: `mock://${kind}/${key}/${index + 1}`,
        metadata: {
          mock: true,
          index: index + 1,
          modelId: input.modelId,
          workflow: input.workflow,
        },
      })) as ProviderExecutionResult["assets"];
      return {
        providerResponseId: null,
        assets,
        metadata: { mock: true, fingerprint: key, workflow: input.workflow },
      };
    },
  };
}

export const mockGenerationProvider = createMockGenerationProvider();
