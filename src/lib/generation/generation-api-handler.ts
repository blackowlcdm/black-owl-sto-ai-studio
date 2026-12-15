import { getModel } from "./model-registry";
import {
  GenerationServiceException,
  validateGenerationRequest,
} from "./generation-orchestrator";
import type { ImageGenerationRequest } from "./types";
import { MissingSupabaseConfigError } from "../supabase/env";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type GenerationApiRole = "admin" | "operator";
export type GenerationApiAuthState =
  | { status: "unauthenticated" }
  | { status: "unauthorized" }
  | { status: "authenticated"; context: { userId: string; role: GenerationApiRole } };

export type ProjectLookupResult = "allowed" | "denied";

export type GenerationApiDependencies<TClient> = {
  isDevelopmentPreview(): boolean | Promise<boolean>;
  createClient(): Promise<TClient>;
  getAuthState(client: TClient): Promise<GenerationApiAuthState>;
  findAccessibleProject(
    client: TClient,
    projectId: string,
    ownerId: string | null,
  ): Promise<ProjectLookupResult>;
  execute(
    client: TClient,
    actorId: string,
    request: ImageGenerationRequest,
    signal: AbortSignal,
  ): Promise<{ job: unknown }>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function serviceErrorResponse(error: GenerationServiceException) {
  const status = error.providerStatus === 429
    ? 429
    : error.category === "invalid_request"
      ? 400
      : 503;
  return Response.json({ error: error.publicMessage, code: error.category }, { status });
}

function unexpectedErrorResponse(error: unknown) {
  if (error instanceof MissingSupabaseConfigError) {
    return Response.json(
      { error: "Server-side generation storage is not configured.", code: "persistence_failure" },
      { status: 503 },
    );
  }
  console.error("Generation API request failed unexpectedly.");
  return Response.json(
    { error: "Generation could not be completed. Please try again later." },
    { status: 500 },
  );
}

export function createGenerationApiHandler<TClient>(
  dependencies: GenerationApiDependencies<TClient>,
) {
  return async function POST(request: Request): Promise<Response> {
    try {
      if (await dependencies.isDevelopmentPreview()) {
        return Response.json(
          { error: "AI generation is disabled in development preview." },
          { status: 403 },
        );
      }

      const contentLength = Number(request.headers.get("content-length") ?? 0);
      if (Number.isFinite(contentLength) && contentLength > 32_768) {
        return Response.json({ error: "Generation request is too large." }, { status: 413 });
      }

      let payload: unknown;
      try {
        payload = await request.json();
      } catch {
        return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
      }
      if (!isRecord(payload)) {
        return Response.json({ error: "Generation request must be an object." }, { status: 400 });
      }
      if (payload.workflow !== undefined && payload.workflow !== "image") {
        return Response.json({ error: "Only image generation is supported by this endpoint." }, { status: 400 });
      }

      const validation = validateGenerationRequest({
        workflow: "image",
        modelId: payload.model,
        prompt: payload.prompt,
        negativePrompt: payload.negativePrompt,
        projectId: payload.projectId === "" ? null : payload.projectId,
        settings: {
          aspectRatio: payload.aspectRatio,
          imageSize: payload.imageSize,
          numberOfOutputs: payload.numberOfOutputs,
        },
      });
      if (!validation.success) {
        return Response.json({ error: validation.error.publicMessage }, { status: 400 });
      }
      if (validation.request.workflow !== "image") {
        return Response.json({ error: "Only image generation is supported by this endpoint." }, { status: 400 });
      }
      const model = getModel(validation.request.modelId);
      if (!model || model.providerId !== "google_gemini") {
        return Response.json({ error: "Select an available image generation model." }, { status: 400 });
      }
      if (
        validation.request.projectId !== null &&
        !UUID_PATTERN.test(validation.request.projectId)
      ) {
        return Response.json({ error: "Select a valid project." }, { status: 400 });
      }

      const client = await dependencies.createClient();
      const authState = await dependencies.getAuthState(client);
      if (authState.status === "unauthenticated") {
        return Response.json({ error: "Sign in to generate images." }, { status: 401 });
      }
      if (authState.status === "unauthorized") {
        return Response.json(
          { error: "An active Admin or Operator profile is required." },
          { status: 403 },
        );
      }

      if (validation.request.projectId) {
        let projectAccess: ProjectLookupResult;
        try {
          projectAccess = await dependencies.findAccessibleProject(
            client,
            validation.request.projectId,
            authState.context.role === "operator" ? authState.context.userId : null,
          );
        } catch {
          console.error("Generation project authorization check failed.");
          return Response.json({ error: "Projects could not be validated. Try again later." }, { status: 503 });
        }
        if (projectAccess === "denied") {
          return Response.json({ error: "Project not found or you do not have access to it." }, { status: 400 });
        }
      }

      try {
        const result = await dependencies.execute(
          client,
          authState.context.userId,
          validation.request,
          request.signal,
        );
        return Response.json(result);
      } catch (error) {
        if (error instanceof GenerationServiceException) {
          console.error(
            "Generation orchestration failed.",
            error.category,
            error.providerStatus ?? "no provider status",
          );
          return serviceErrorResponse(error);
        }
        return unexpectedErrorResponse(error);
      }
    } catch (error) {
      if (error instanceof GenerationServiceException) return serviceErrorResponse(error);
      return unexpectedErrorResponse(error);
    }
  };
}
