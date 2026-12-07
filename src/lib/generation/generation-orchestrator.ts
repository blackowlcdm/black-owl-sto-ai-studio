import {
  getModel,
  getModelsForWorkflow,
  type ModelCapability,
  type ModelId,
  type ModelParameter,
  type WorkflowId,
} from "./model-registry";
import { GenerationAdapterError } from "./types";
import type {
  GenerationErrorCategory,
  GenerationJobHandle,
  GenerationJobPersistence,
  GenerationProviderAdapter,
  GenerationReadiness,
  GenerationRequest,
  NormalizedGenerationSettings,
  ProviderExecutionInput,
  ProviderExecutionResult,
} from "./types";

export type GenerationServiceErrorCode = GenerationErrorCategory;

export class GenerationServiceException extends Error {
  readonly category: GenerationErrorCategory;
  readonly retryable: boolean;
  readonly publicMessage: string;
  readonly providerStatus?: number;

  constructor(options: {
    category: GenerationErrorCategory;
    publicMessage: string;
    retryable?: boolean;
    providerStatus?: number;
    cause?: unknown;
  }) {
    super(options.publicMessage, { cause: options.cause });
    this.name = "GenerationServiceException";
    this.category = options.category;
    this.retryable = options.retryable ?? false;
    this.publicMessage = options.publicMessage;
    this.providerStatus = options.providerStatus;
  }
}

export type RequestValidation =
  | { success: true; request: GenerationRequest }
  | { success: false; error: GenerationServiceException };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(message: string, category: GenerationErrorCategory = "invalid_request"): never {
  throw new GenerationServiceException({ category, publicMessage: message });
}

function workflowHasModel(modelId: string, workflow: WorkflowId) {
  return getModelsForWorkflow(workflow).some((model) => model.id === modelId);
}

function validateSettings(
  modelId: ModelId,
  settings: unknown,
  names: readonly string[],
): NormalizedGenerationSettings {
  const model = getModel(modelId);
  if (!model || !isRecord(settings)) fail("Generation settings are invalid.");
  const definitions = model.parameters as Readonly<Record<string, ModelParameter>>;
  const allowed = new Set(names);
  for (const name of Object.keys(settings)) {
    if (!allowed.has(name) || !definitions[name]) {
      fail("The selected model does not support one or more requested settings.");
    }
  }
  const normalized: Record<string, string | number | boolean> = {};
  for (const name of names) {
    const definition = definitions[name];
    const value = settings[name];
    if (!definition || value === undefined) fail("A required generation setting is missing.");
    if (definition.type === "select") {
      if (typeof value !== "string" || !definition.options.includes(value)) {
        fail(`The selected model does not support the requested ${definition.label.toLowerCase()}.`);
      }
      normalized[name] = value;
    } else {
      if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        !Number.isInteger(value) ||
        value < definition.min ||
        value > definition.max
      ) {
        fail(`The requested ${definition.label.toLowerCase()} is outside the supported range.`);
      }
      normalized[name] = value;
    }
  }
  return normalized;
}

export function validateGenerationRequest(value: unknown): RequestValidation {
  try {
    if (!isRecord(value)) fail("Generation request must be an object.");
    const workflow = value.workflow;
    if (workflow !== "image" && workflow !== "image_to_video" && workflow !== "text_to_video") {
      fail("This generation workflow is not supported.", "unsupported_workflow");
    }
    if (typeof value.modelId !== "string" || !getModel(value.modelId)) {
      fail("The selected model is unavailable.", "model_unavailable");
    }
    const model = getModel(value.modelId);
    if (!model || !workflowHasModel(value.modelId, workflow)) {
      fail("The selected model does not support this workflow.", "unsupported_workflow");
    }
    const prompt = typeof value.prompt === "string" ? value.prompt.trim() : "";
    if (!prompt || Array.from(prompt).length > 4000) {
      fail("Prompt must contain between 1 and 4000 characters.");
    }
    const projectId = value.projectId === null || value.projectId === undefined
      ? null
      : value.projectId;
    if (projectId !== null && typeof projectId !== "string") {
      fail("Project association is invalid.");
    }

    if (workflow === "image") {
      const negativePrompt = value.negativePrompt;
      if (
        negativePrompt !== null && negativePrompt !== undefined &&
        (typeof negativePrompt !== "string" || Array.from(negativePrompt).length > 2000)
      ) fail("Negative prompt must be 2000 characters or fewer.");
      const settings = validateSettings(value.modelId as ModelId, value.settings, [
        "aspectRatio", "imageSize", "numberOfOutputs",
      ]);
      if (!(model.capabilities as readonly ModelCapability[]).includes("text_to_image")) {
        fail("The selected model cannot generate images.", "unsupported_workflow");
      }
      return {
        success: true,
        request: {
          workflow,
          modelId: value.modelId as ModelId,
          prompt,
          negativePrompt: typeof negativePrompt === "string" && negativePrompt.trim()
            ? negativePrompt.trim()
            : null,
          projectId,
          settings: {
            aspectRatio: settings.aspectRatio as string,
            imageSize: settings.imageSize as string,
            numberOfOutputs: settings.numberOfOutputs as number,
          },
        },
      };
    }

    if (workflow === "image_to_video") {
      if (!isRecord(value.source) || typeof value.source.assetId !== "string" || !value.source.assetId.trim()) {
        fail("An image source is required for this workflow.");
      }
      const modelParameters = model.parameters as Readonly<Record<string, ModelParameter>>;
      const settings = validateSettings(value.modelId as ModelId, value.settings, [
        "duration", "aspectRatio", "resolution", ...(modelParameters.motionOption ? ["motionOption"] : []),
      ]);
      if (!(model.capabilities as readonly ModelCapability[]).includes("image_to_video_preview")) {
        fail("The selected model cannot use the image-to-video workflow.", "unsupported_workflow");
      }
      return {
        success: true,
        request: {
          workflow,
          modelId: value.modelId as ModelId,
          prompt,
          projectId,
          source: {
            assetId: value.source.assetId,
            ...(typeof value.source.storagePath === "string"
              ? { storagePath: value.source.storagePath }
              : {}),
          },
          settings: {
            duration: settings.duration as string,
            aspectRatio: settings.aspectRatio as string,
            resolution: settings.resolution as string,
            ...(typeof settings.motionOption === "string"
              ? { motionOption: settings.motionOption }
              : {}),
          },
        },
      };
    }

    const settings = validateSettings(value.modelId as ModelId, value.settings, [
      "duration", "aspectRatio", "resolution",
    ]);
    if (!(model.capabilities as readonly ModelCapability[]).includes("text_to_video")) {
      fail("The selected model cannot generate video from text.", "unsupported_workflow");
    }
    return {
      success: true,
      request: {
        workflow,
        modelId: value.modelId as ModelId,
        prompt,
        projectId,
        settings: {
          duration: settings.duration as string,
          aspectRatio: settings.aspectRatio as string,
          resolution: settings.resolution as string,
        },
      },
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof GenerationServiceException
        ? error
        : new GenerationServiceException({
            category: "invalid_request",
            publicMessage: "Generation request is invalid.",
            cause: error,
          }),
    };
  }
}

export type ProviderResolution = {
  providerId: string;
  readiness: GenerationReadiness;
  executionReadiness: GenerationReadiness;
  requiresDatabaseVerification: boolean;
  adapter: GenerationProviderAdapter | null;
  modelId: ModelId;
};

export function resolveGenerationProvider(
  modelId: unknown,
  workflow: WorkflowId,
  adapters: readonly GenerationProviderAdapter[],
): ProviderResolution {
  const model = getModel(modelId);
  if (!model || !workflowHasModel(model.id, workflow)) {
    throw new GenerationServiceException({
      category: "unsupported_workflow",
      publicMessage: "The selected model does not support this workflow.",
    });
  }
  const adapter = adapters.find((candidate) => candidate.id === model.providerId) ?? null;
  if (!adapter || !adapter.supportedWorkflows.includes(workflow)) {
    return { providerId: model.providerId, readiness: "unavailable", executionReadiness: "unavailable", requiresDatabaseVerification: false, adapter: null, modelId: model.id as ModelId };
  }
  if (model.status === "unavailable") {
    return { providerId: model.providerId, readiness: "unavailable", executionReadiness: "unavailable", requiresDatabaseVerification: false, adapter: null, modelId: model.id as ModelId };
  }
  const requiredCapabilities = model.capabilities;
  if (requiredCapabilities.some((capability) => !adapter.capabilities.includes(capability))) {
    return { providerId: model.providerId, readiness: "unavailable", executionReadiness: "unavailable", requiresDatabaseVerification: false, adapter: null, modelId: model.id as ModelId };
  }
  const readiness = adapter.getReadiness();
  return {
    providerId: model.providerId,
    readiness,
    executionReadiness: readiness === "mock_available" ? "mock_available" : "requires_explicit_activation",
    requiresDatabaseVerification: readiness !== "mock_available",
    adapter,
    modelId: model.id as ModelId,
  };
}

function executionInput(request: GenerationRequest): ProviderExecutionInput {
  return {
    workflow: request.workflow,
    modelId: request.modelId,
    prompt: request.prompt,
    ...(request.workflow === "image" ? { negativePrompt: request.negativePrompt } : {}),
    ...(request.workflow === "image_to_video" ? { source: request.source } : {}),
    settings: request.settings,
  };
}

function normalizeProviderError(error: unknown): GenerationServiceException {
  if (error instanceof GenerationServiceException) return error;
  if (error && typeof error === "object" && "category" in error) {
    const category = error.category;
    if (typeof category === "string") {
      return new GenerationServiceException({
        category: category as GenerationErrorCategory,
        publicMessage: error instanceof GenerationAdapterError
          ? error.message
          : "Generation provider failed. Please try again later.",
        retryable: "retryable" in error && typeof error.retryable === "boolean"
          ? error.retryable
          : category === "rate_limited" || category === "provider_timeout",
        providerStatus: "providerStatus" in error && typeof error.providerStatus === "number"
          ? error.providerStatus
          : undefined,
        cause: error,
      });
    }
  }
  return new GenerationServiceException({
    category: "provider_execution_failure",
    publicMessage: "Generation provider failed. Please try again later.",
    retryable: true,
    cause: error,
  });
}

function validateProviderResult(
  workflow: WorkflowId,
  result: ProviderExecutionResult,
  expectedAssetCount: number,
): ProviderExecutionResult {
  if (
    !result ||
    !Array.isArray(result.assets) ||
    result.assets.length === 0 ||
    result.assets.length !== expectedAssetCount
  ) {
    throw new GenerationServiceException({
      category: "output_validation_failure",
      publicMessage: "The provider returned no usable output.",
    });
  }
  const expectedKind = workflow === "image" ? "image" : "video";
  for (const asset of result.assets) {
    const validImage = asset.kind === "image" && /^image\/[a-z0-9.+-]+$/i.test(asset.mimeType);
    const validVideo = asset.kind === "video" && /^video\/[a-z0-9.+-]+$/i.test(asset.mimeType);
    if (
      asset.kind !== expectedKind ||
      (!validImage && !validVideo) ||
      (!(asset.bytes instanceof Uint8Array) && typeof asset.reference !== "string") ||
      !isRecord(asset.metadata)
    ) {
      throw new GenerationServiceException({
        category: "output_validation_failure",
        publicMessage: "The provider returned output in an unsupported format.",
      });
    }
  }
  return result;
}

function abortPromise(signal: AbortSignal): Promise<never> {
  if (signal.aborted) {
    return Promise.reject(signal.reason ?? new DOMException("Generation cancelled", "AbortError"));
  }
  return new Promise((_, reject) => {
    signal.addEventListener(
      "abort",
      () => reject(signal.reason ?? new DOMException("Generation cancelled", "AbortError")),
      { once: true },
    );
  });
}

export function createGenerationOrchestrator<TJob extends GenerationJobHandle>(options: {
  adapters: readonly GenerationProviderAdapter[];
  persistence: GenerationJobPersistence<TJob>;
  explicitProviderActivation?: readonly string[];
  databaseVerifiedProviders?: readonly string[];
  timeoutMs?: number;
}) {
  const activatedProviders = new Set(options.explicitProviderActivation ?? []);
  const timeoutMs = options.timeoutMs ?? 120_000;

  return {
    async execute(actorId: string, rawRequest: unknown, callerSignal?: AbortSignal): Promise<TJob> {
      const validation = validateGenerationRequest(rawRequest);
      if (!validation.success) throw validation.error;
      const request = validation.request;
      const resolution = resolveGenerationProvider(request.modelId, request.workflow, options.adapters);
      if (!resolution.adapter || resolution.readiness === "unavailable") {
        throw new GenerationServiceException({
          category: "model_unavailable",
          publicMessage: "The selected model is unavailable for this workflow.",
        });
      }
      if (resolution.executionReadiness === "requires_explicit_activation" && !activatedProviders.has(resolution.providerId)) {
        throw new GenerationServiceException({
          category: "model_unavailable",
          publicMessage: "This provider requires explicit activation before it can run.",
        });
      }
      if (
        resolution.requiresDatabaseVerification &&
        !options.databaseVerifiedProviders?.includes(resolution.providerId)
      ) {
        throw new GenerationServiceException({
          category: "persistence_failure",
          publicMessage: "Generation persistence requires local database verification before provider execution.",
        });
      }
      if (resolution.readiness === "requires_credentials") {
        throw new GenerationServiceException({
          category: "provider_configuration_missing",
          publicMessage: "The selected provider requires server-side credentials.",
        });
      }
      if (resolution.readiness === "requires_database_verification") {
        throw new GenerationServiceException({
          category: "persistence_failure",
          publicMessage: "Generation persistence is unavailable pending database verification.",
        });
      }
      if (
        request.workflow === "image_to_video" &&
        (!options.persistence.validateSource ||
          !(await options.persistence.validateSource(actorId, request.source)))
      ) {
        throw new GenerationServiceException({
          category: "authentication_failure",
          publicMessage: "The selected source image is unavailable to this user.",
        });
      }

      let job: TJob;
      try {
        job = await options.persistence.createQueued(actorId, request);
      } catch (error) {
        throw new GenerationServiceException({
          category: "persistence_failure",
          publicMessage: "Could not create a generation job.",
          retryable: true,
          cause: error,
        });
      }

      let currentJob = job;
      let persistedOutput: Awaited<ReturnType<GenerationJobPersistence<TJob>["persistOutput"]>> | undefined;
      let failureStage: "provider" | "persistence" = "persistence";
      try {
        currentJob = await options.persistence.markProcessing(job.id, actorId);
        failureStage = "provider";
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(new DOMException("Generation timed out", "TimeoutError")), timeoutMs);
        const signal = callerSignal
          ? AbortSignal.any([callerSignal, controller.signal])
          : controller.signal;
        let providerResult: ProviderExecutionResult;
        try {
          providerResult = await Promise.race([
            resolution.adapter.execute(
              executionInput(request),
              { jobId: job.id, actorId, signal, timeoutMs },
            ),
            abortPromise(signal),
          ]);
        } catch (error) {
          if (signal.aborted) {
            throw new GenerationServiceException({
              category: signal.reason instanceof DOMException && signal.reason.name === "TimeoutError" ? "provider_timeout" : "cancelled",
              publicMessage: signal.reason instanceof DOMException && signal.reason.name === "TimeoutError"
                ? "Generation timed out. Please try again."
                : "Generation was cancelled.",
              retryable: true,
              cause: error,
            });
          }
          throw normalizeProviderError(error);
        } finally {
          clearTimeout(timeout);
          if (!controller.signal.aborted) {
            controller.abort(new DOMException("Generation execution finished", "AbortError"));
          }
        }
        const expectedAssetCount = request.workflow === "image"
          ? request.settings.numberOfOutputs
          : 1;
        providerResult = validateProviderResult(request.workflow, providerResult, expectedAssetCount);
        failureStage = "persistence";
        persistedOutput = await options.persistence.persistOutput(job.id, actorId, providerResult);
        currentJob = await options.persistence.markCompleted(job.id, actorId, persistedOutput);
        return currentJob;
      } catch (error) {
        const failure = error instanceof GenerationServiceException
          ? error
          : new GenerationServiceException({
              category: failureStage === "persistence" ? "persistence_failure" : "provider_execution_failure",
              publicMessage: failureStage === "persistence"
                ? "Generation completed but its result could not be saved."
                : "Generation could not be completed.",
              retryable: true,
              cause: error,
            });
        if (persistedOutput) {
          try {
            await options.persistence.cleanupOutput?.(persistedOutput);
          } catch {
            // Cleanup is best-effort; the failure remains visible through the job state.
            console.error("Generation output cleanup failed.");
          }
        }
        const failedJob = await options.persistence.markFailed(job.id, actorId, {
          category: failure.category,
          publicMessage: failure.publicMessage,
          retryable: failure.retryable,
        });
        if (!failedJob) throw new GenerationServiceException({
          category: "persistence_failure",
          publicMessage: "Generation failed and its job state could not be saved.",
          retryable: true,
          cause: error,
        });
        throw failure;
      }
    },
  };
}
