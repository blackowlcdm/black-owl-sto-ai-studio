import type { ModelCapability, ModelId, WorkflowId } from "./model-registry";

export type GenerationReadiness =
  | "mock_available"
  | "configured_unverified"
  | "unavailable"
  | "requires_credentials"
  | "requires_database_verification"
  | "requires_explicit_activation";

export type GenerationProviderId = "google_gemini" | "local_mock" | "higgsfield";
export type ImageGenerationProviderId = "google_gemini";

export type ImageGenerationInput = {
  prompt: string;
  negativePrompt: string | null;
  model: import("./model-registry").GenerationModelId;
  aspectRatio: string;
  imageSize: import("./model-registry").ImageSize;
  signal?: AbortSignal;
};

export type GeneratedImage = {
  bytes: Buffer;
  mimeType: "image/png" | "image/jpeg";
  providerJobId: string | null;
};

export interface ImageGenerationProvider {
  readonly id: ImageGenerationProviderId;
  isConfigured(): boolean;
  generate(input: ImageGenerationInput): Promise<GeneratedImage>;
}

export type GenerationErrorCategory =
  | "invalid_request"
  | "unsupported_workflow"
  | "model_unavailable"
  | "provider_configuration_missing"
  | "authentication_failure"
  | "rate_limited"
  | "provider_timeout"
  | "provider_execution_failure"
  | "output_validation_failure"
  | "persistence_failure"
  | "cancelled";

export class GenerationAdapterError extends Error {
  readonly category: GenerationErrorCategory;
  readonly retryable: boolean;
  readonly providerStatus?: number;

  constructor(options: {
    category: GenerationErrorCategory;
    message: string;
    retryable?: boolean;
    providerStatus?: number;
    cause?: unknown;
  }) {
    super(options.message, { cause: options.cause });
    this.name = "GenerationAdapterError";
    this.category = options.category;
    this.retryable = options.retryable ?? false;
    this.providerStatus = options.providerStatus;
  }
}

export type GenerationServiceError = Error & {
  category: GenerationErrorCategory;
  retryable: boolean;
  publicMessage: string;
  providerStatus?: number;
};

export type GenerationAsset = {
  kind: "image" | "video";
  mimeType: string;
  bytes?: Uint8Array;
  reference?: string;
  filename?: string;
  metadata: Readonly<Record<string, GenerationMetadataValue>>;
};

export type GenerationMetadataValue =
  | string
  | number
  | boolean
  | null
  | readonly GenerationMetadataValue[]
  | { readonly [key: string]: GenerationMetadataValue };

export type ProviderExecutionResult = {
  providerResponseId: string | null;
  assets: readonly GenerationAsset[];
  metadata: Readonly<Record<string, GenerationMetadataValue>>;
};

export type NormalizedGenerationSettings = Readonly<Record<string, string | number | boolean>>;

type GenerationRequestBase = {
  modelId: ModelId;
  prompt: string;
  projectId: string | null;
};

export type ImageGenerationRequest = GenerationRequestBase & {
  workflow: "image";
  negativePrompt: string | null;
  settings: {
    aspectRatio: string;
    imageSize: string;
    numberOfOutputs: number;
  };
};

export type ImageToVideoGenerationRequest = GenerationRequestBase & {
  workflow: "image_to_video";
  source: { assetId: string; storagePath?: string };
  settings: {
    duration: string;
    aspectRatio: string;
    resolution: string;
    motionOption?: string;
  };
};

export type TextToVideoGenerationRequest = GenerationRequestBase & {
  workflow: "text_to_video";
  settings: {
    duration: string;
    aspectRatio: string;
    resolution: string;
  };
};

export type GenerationRequest =
  | ImageGenerationRequest
  | ImageToVideoGenerationRequest
  | TextToVideoGenerationRequest;

export type ProviderExecutionContext = {
  jobId: string;
  actorId: string;
  signal: AbortSignal;
  timeoutMs: number;
};

export type ProviderExecutionInput = {
  workflow: WorkflowId;
  modelId: ModelId;
  prompt: string;
  negativePrompt?: string | null;
  source?: ImageToVideoGenerationRequest["source"];
  settings: NormalizedGenerationSettings;
};

export interface GenerationProviderAdapter {
  readonly id: GenerationProviderId;
  readonly supportedWorkflows: readonly WorkflowId[];
  readonly capabilities: readonly ModelCapability[];
  getReadiness(): GenerationReadiness;
  execute(
    request: ProviderExecutionInput,
    context: ProviderExecutionContext,
  ): Promise<ProviderExecutionResult>;
}

export type GenerationJobLifecycle = "queued" | "processing" | "completed" | "failed";

export type GenerationJobHandle = {
  id: string;
  status: string;
};

export type GenerationJobFailure = {
  category: GenerationErrorCategory;
  publicMessage: string;
  retryable: boolean;
};

export type PersistedGenerationOutput = {
  assets: readonly GenerationAsset[];
  metadata: Readonly<Record<string, unknown>>;
  providerJobId: string | null;
};

export interface GenerationJobPersistence<TJob extends GenerationJobHandle = GenerationJobHandle> {
  createQueued(actorId: string, request: GenerationRequest): Promise<TJob>;
  validateSource?(actorId: string, source: ImageToVideoGenerationRequest["source"]): Promise<boolean>;
  markProcessing(jobId: string, actorId: string): Promise<TJob>;
  persistOutput(
    jobId: string,
    actorId: string,
    result: ProviderExecutionResult,
  ): Promise<PersistedGenerationOutput>;
  markCompleted(
    jobId: string,
    actorId: string,
    output: PersistedGenerationOutput,
  ): Promise<TJob>;
  markFailed(
    jobId: string,
    actorId: string,
    failure: GenerationJobFailure,
  ): Promise<TJob | null>;
  cleanupOutput?(output: PersistedGenerationOutput): Promise<void>;
}
