/**
 * Central model catalog. Capability evidence describes repository support, not
 * a claim that a provider currently accepts the settings or offers the listed
 * model. Live provider behavior has not been verified in this environment.
 */
export const IMAGE_SIZES = ["0.5K", "1K", "2K", "4K"] as const;
export type ImageSize = (typeof IMAGE_SIZES)[number];

export const IMAGE_ASPECT_RATIOS = [
  "1:1",
  "3:2",
  "2:3",
  "4:3",
  "3:4",
  "16:9",
  "9:16",
] as const;

export const VIDEO_DURATIONS = ["5s", "8s", "10s", "12s"] as const;
export type VideoDuration = (typeof VIDEO_DURATIONS)[number];
export const VIDEO_ASPECT_RATIOS = ["16:9", "9:16", "1:1"] as const;
export type VideoAspectRatio = (typeof VIDEO_ASPECT_RATIOS)[number];
export const VIDEO_RESOLUTIONS = ["720p", "1080p"] as const;
export type VideoResolution = (typeof VIDEO_RESOLUTIONS)[number];

export type WorkflowId = "image" | "image_to_video" | "text_to_video";
export type Modality = "text" | "image" | "video" | "audio";
export type ModelCapability =
  | "text_to_image"
  | "text_to_video"
  | "image_to_video_preview"
  | "negative_prompt"
  | "multiple_outputs"
  | "aspect_ratio"
  | "image_size"
  | "duration"
  | "resolution"
  | "camera_movement";
export type ModelStatus = "mock_only" | "configured" | "unavailable";
export type EvidenceStatus = "repository_code" | "legacy_unverified" | "placeholder";

export type ModelParameter =
  | {
      type: "select";
      label: string;
      options: readonly string[];
      default: string;
      evidence: EvidenceStatus;
    }
  | {
      type: "number";
      label: string;
      min: number;
      max: number;
      default: number;
      evidence: EvidenceStatus;
    };

export type ModelDefinition = {
  id: string;
  providerId: string;
  name: string;
  workflows: readonly WorkflowId[];
  inputModalities: readonly Modality[];
  outputModalities: readonly Modality[];
  capabilities: readonly ModelCapability[];
  parameters: Readonly<Record<string, ModelParameter>>;
  status: ModelStatus;
  selectableInMockUi: boolean;
  providerRequirements: readonly string[];
  costAwareness?: {
    currency: "USD";
    estimates: Readonly<Record<string, number>>;
    evidence: "legacy_unverified";
    displayable: false;
  };
  extension?: Readonly<Record<string, unknown>>;
};

export const PROVIDER_REGISTRY = [
  {
    id: "google_gemini",
    name: "Google Gemini",
    status: "configured",
    evidence: "repository_code",
    requirements: ["GEMINI_API_KEY (server-side)"],
    note: "An image adapter exists. Credentials, provider model availability, settings, and pricing are not runtime-verified.",
  },
  {
    id: "local_mock",
    name: "Local preview simulation",
    status: "mock_only",
    evidence: "repository_code",
    requirements: [],
    note: "Browser-local preview behavior; no external provider request is made.",
  },
  {
    id: "higgsfield",
    name: "Higgsfield",
    status: "configured",
    evidence: "repository_code",
    requirements: ["HF_CREDENTIALS (server-side)"],
    note: "Kling 2.5 Turbo Pro adapter and server lifecycle are configured. Account access and the output host allowlist still require deployment verification.",
  },
] as const;

const legacyCostEstimates = {
  "0.5K": 0.045,
  "1K": 0.067,
  "2K": 0.101,
  "4K": 0.151,
} as const;

export const MODEL_REGISTRY = [
  {
    id: "gemini-3.1-flash-image",
    providerId: "google_gemini",
    name: "Gemini 3.1 Flash Image",
    workflows: ["image"],
    inputModalities: ["text"],
    outputModalities: ["image"],
    capabilities: ["text_to_image", "negative_prompt", "multiple_outputs", "aspect_ratio", "image_size"],
    parameters: {
      aspectRatio: { type: "select", label: "Aspect ratio", options: IMAGE_ASPECT_RATIOS, default: "1:1", evidence: "repository_code" },
      imageSize: { type: "select", label: "Resolution", options: IMAGE_SIZES, default: "1K", evidence: "legacy_unverified" },
      numberOfOutputs: { type: "number", label: "Number of outputs", min: 1, max: 4, default: 1, evidence: "repository_code" },
    },
    status: "configured",
    selectableInMockUi: false,
    providerRequirements: ["GEMINI_API_KEY (server-side)"],
    costAwareness: { currency: "USD", estimates: legacyCostEstimates, evidence: "legacy_unverified", displayable: false },
  },
  {
    id: "gemini-3-pro-image",
    providerId: "google_gemini",
    name: "Gemini 3 Pro Image",
    workflows: ["image"],
    inputModalities: ["text"],
    outputModalities: ["image"],
    capabilities: ["text_to_image", "negative_prompt", "multiple_outputs", "aspect_ratio", "image_size"],
    parameters: {
      aspectRatio: { type: "select", label: "Aspect ratio", options: IMAGE_ASPECT_RATIOS, default: "1:1", evidence: "repository_code" },
      imageSize: { type: "select", label: "Resolution", options: ["1K", "2K", "4K"], default: "1K", evidence: "legacy_unverified" },
      numberOfOutputs: { type: "number", label: "Number of outputs", min: 1, max: 4, default: 1, evidence: "repository_code" },
    },
    status: "configured",
    selectableInMockUi: false,
    providerRequirements: ["GEMINI_API_KEY (server-side)"],
    costAwareness: { currency: "USD", estimates: { "1K": 0.134, "2K": 0.134, "4K": 0.24 }, evidence: "legacy_unverified", displayable: false },
  },
  {
    id: "mock-image-standard",
    providerId: "local_mock",
    name: "Image Standard (mock)",
    workflows: ["image"],
    inputModalities: ["text"],
    outputModalities: ["image"],
    capabilities: ["text_to_image", "negative_prompt", "multiple_outputs", "aspect_ratio", "image_size"],
    parameters: {
      aspectRatio: { type: "select", label: "Aspect ratio", options: IMAGE_ASPECT_RATIOS, default: "1:1", evidence: "repository_code" },
      imageSize: { type: "select", label: "Resolution", options: ["1K", "2K"], default: "1K", evidence: "repository_code" },
      numberOfOutputs: { type: "number", label: "Number of outputs", min: 1, max: 4, default: 1, evidence: "repository_code" },
    },
    status: "mock_only",
    selectableInMockUi: true,
    providerRequirements: [],
  },
  {
    id: "mock-image-studio",
    providerId: "local_mock",
    name: "Image Studio (mock)",
    workflows: ["image"],
    inputModalities: ["text"],
    outputModalities: ["image"],
    capabilities: ["text_to_image", "negative_prompt", "multiple_outputs", "aspect_ratio", "image_size"],
    parameters: {
      aspectRatio: { type: "select", label: "Aspect ratio", options: IMAGE_ASPECT_RATIOS, default: "1:1", evidence: "repository_code" },
      imageSize: { type: "select", label: "Resolution", options: IMAGE_SIZES, default: "1K", evidence: "repository_code" },
      numberOfOutputs: { type: "number", label: "Number of outputs", min: 1, max: 4, default: 1, evidence: "repository_code" },
    },
    status: "mock_only",
    selectableInMockUi: true,
    providerRequirements: [],
  },
  {
    id: "mock-video-standard",
    providerId: "local_mock",
    name: "Motion Standard (mock)",
    workflows: ["image_to_video"],
    inputModalities: ["image", "text"],
    outputModalities: ["video"],
    capabilities: ["image_to_video_preview", "duration", "aspect_ratio", "resolution"],
    parameters: {
      duration: { type: "select", label: "Duration", options: ["5s", "8s"], default: "5s", evidence: "repository_code" },
      aspectRatio: { type: "select", label: "Aspect ratio", options: ["16:9", "9:16"], default: "16:9", evidence: "repository_code" },
      resolution: { type: "select", label: "Resolution", options: ["720p"], default: "720p", evidence: "repository_code" },
    },
    status: "mock_only",
    selectableInMockUi: true,
    providerRequirements: [],
  },
  {
    id: "seedance-2.5-text-to-video",
    providerId: "higgsfield",
    name: "Seedance 2.5 (text-to-video, integration pending)",
    workflows: ["text_to_video"],
    inputModalities: ["text"],
    outputModalities: ["video"],
    capabilities: ["text_to_video"],
    parameters: {
      duration: { type: "select", label: "Duration", options: ["5s"], default: "5s", evidence: "repository_code" },
      aspectRatio: { type: "select", label: "Aspect ratio", options: ["16:9"], default: "16:9", evidence: "repository_code" },
      resolution: { type: "select", label: "Resolution", options: ["720p"], default: "720p", evidence: "repository_code" },
    },
    status: "unavailable",
    selectableInMockUi: false,
    providerRequirements: ["HF_CREDENTIALS (server-side)"],
    extension: { catalogEvidence: "scripts/higgsfield-seedance.ts" },
  },
  {
    id: "mock-video-studio",
    providerId: "local_mock",
    name: "Motion Studio (mock)",
    workflows: ["image_to_video"],
    inputModalities: ["image", "text"],
    outputModalities: ["video"],
    capabilities: ["image_to_video_preview", "duration", "aspect_ratio", "resolution", "camera_movement"],
    parameters: {
      duration: { type: "select", label: "Duration", options: VIDEO_DURATIONS, default: "5s", evidence: "repository_code" },
      aspectRatio: { type: "select", label: "Aspect ratio", options: VIDEO_ASPECT_RATIOS, default: "16:9", evidence: "repository_code" },
      resolution: { type: "select", label: "Resolution", options: VIDEO_RESOLUTIONS, default: "720p", evidence: "repository_code" },
      motionOption: { type: "select", label: "Camera movement", options: ["Locked camera", "Slow push-in", "Orbit camera", "Pan"], default: "Locked camera", evidence: "repository_code" },
    },
    status: "mock_only",
    selectableInMockUi: true,
    providerRequirements: [],
  },
  ...HIGGSFIELD_VIDEO_MODELS.map((model): ModelDefinition & { id: HiggsfieldVideoModelId; providerId: "higgsfield" } => ({
    id: model.id,
    providerId: "higgsfield",
    name: model.name,
    workflows: ["image_to_video"] as const,
    inputModalities: model.inputMode === "motion_control"
      ? ["image", "video", "text"] as const
      : model.inputMode === "reference_to_video"
        ? ["image", "video", "audio", "text"] as const
        : ["image", "text"] as const,
    outputModalities: ["video"] as const,
    capabilities: [] as const,
    parameters: model.id === "higgsfield-kling-25-pro-i2v"
      ? {
          duration: { type: "select", label: "Duration", options: ["5s", "10s"], default: "5s", evidence: "repository_code" },
        }
      : {},
    status: (model.state === "configured" ? "configured" : "unavailable") as ModelStatus,
    selectableInMockUi: model.state === "configured",
    providerRequirements: ["HF_CREDENTIALS (server-side)"],
    extension: {
      providerSchemaId: model.id,
      endpoint: model.endpoint,
      schemaEvidence: model.schemaEvidence,
      disabledReason: model.disabledReason,
    },
  })),
] as const satisfies readonly ModelDefinition[];

export type ModelId = (typeof MODEL_REGISTRY)[number]["id"];
export type ImageMockModelId = Extract<ModelId, `mock-image-${string}`>;
export type VideoGenerationModelId = Extract<ModelId, `mock-video-${string}` | "higgsfield-kling-25-pro-i2v">;
export type GenerationModelId = Extract<ModelId, `gemini-${string}`>;

export function getModel(value: unknown) {
  return typeof value === "string"
    ? MODEL_REGISTRY.find((model) => model.id === value)
    : undefined;
}

export function getModelParameterDefault(modelId: unknown, parameterName: string) {
  const model = getModel(modelId);
  const parameter = model
    ? (model.parameters as Readonly<Record<string, ModelParameter>>)[parameterName]
    : undefined;
  return parameter?.default;
}

export function getModelsForWorkflow(
  workflow: WorkflowId,
  options: { selectableOnly?: boolean; statuses?: readonly ModelStatus[] } = {},
) {
  return MODEL_REGISTRY.filter(
    (model) =>
      (model.workflows as readonly WorkflowId[]).includes(workflow) &&
      (!options.selectableOnly || model.selectableInMockUi) &&
      (!options.statuses || options.statuses.includes(model.status)),
  );
}

export function getModelsWithCapability(
  capability: ModelCapability,
  workflow?: WorkflowId,
) {
  return MODEL_REGISTRY.filter(
    (model) =>
      (model.capabilities as readonly ModelCapability[]).includes(capability) &&
      (!workflow || (model.workflows as readonly WorkflowId[]).includes(workflow)),
  );
}

export function resolveDefaultModel(workflow: WorkflowId) {
  return getModelsForWorkflow(workflow, { selectableOnly: true })[0] ?? null;
}

export function validateModelRegistry(): string[] {
  const issues: string[] = [];
  const ids = new Set<string>();
  const providerIds = new Set<string>();
  for (const provider of PROVIDER_REGISTRY) {
    if (providerIds.has(provider.id)) issues.push(`Duplicate provider id: ${provider.id}`);
    providerIds.add(provider.id);
  }
  const selectableWorkflows: readonly WorkflowId[] = ["image", "image_to_video"];
  for (const model of MODEL_REGISTRY) {
    if (ids.has(model.id)) issues.push(`Duplicate model id: ${model.id}`);
    ids.add(model.id);
    if (!providerIds.has(model.providerId)) issues.push(`Unknown provider ${model.providerId} for ${model.id}`);
    for (const workflow of selectableWorkflows) {
      if (!resolveDefaultModel(workflow)) issues.push(`No selectable default for ${workflow}`);
    }
    for (const [name, parameter] of Object.entries(model.parameters)) {
      if (parameter.type === "select" && !parameter.options.includes(parameter.default)) {
        issues.push(`Invalid default for ${model.id}.${name}`);
      }
      if (parameter.type === "number" && (parameter.default < parameter.min || parameter.default > parameter.max)) {
        issues.push(`Out-of-range default for ${model.id}.${name}`);
      }
    }
  }
  return issues;
}

import {
  HIGGSFIELD_VIDEO_MODELS,
  type HiggsfieldVideoModelId,
} from "./providers/higgsfield-video-schemas";

