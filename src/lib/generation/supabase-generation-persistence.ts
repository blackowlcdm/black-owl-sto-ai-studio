import "server-only";

import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { persistImageOutput } from "./image-output-pipeline";
import { getModel } from "./model-registry";
import type {
  GenerationJobFailure,
  GenerationJobPersistence,
  PersistedGenerationOutput,
} from "./types";
import type { Database, GenerationJobRow, Json } from "../supabase/database.types";
import { createServiceClient } from "../supabase/service";

type UserClient = SupabaseClient<Database>;
type ServiceClient = ReturnType<typeof createServiceClient>;
type StoredOutput = PersistedGenerationOutput & { storagePaths: string[] };

export function createSupabaseGenerationPersistence(
  userClient: UserClient,
): GenerationJobPersistence<GenerationJobRow> {
  let serviceClient: ServiceClient | undefined;
  const getServiceClient = () => {
    serviceClient ??= createServiceClient();
    return serviceClient;
  };

  async function transition(
    jobId: string,
    actorId: string,
    status: "processing" | "completed" | "failed",
    options: {
      errorMessage?: string | null;
      providerJobId?: string | null;
      resultMetadata?: Json;
    } = {},
  ) {
    const { data, error } = await getServiceClient().rpc("transition_generation_job", {
      p_job_id: jobId,
      p_actor_id: actorId,
      p_next_status: status,
      p_error_message: options.errorMessage ?? null,
      p_provider_job_id: options.providerJobId ?? null,
      p_result_metadata: options.resultMetadata ?? {},
    });
    if (error || !data?.[0]) {
      console.error("Generation job transition failed.", error?.code);
      throw new Error("Generation job lifecycle persistence failed.");
    }
    return data[0];
  }

  return {
    async createQueued(actorId, request) {
      if (request.workflow !== "image") {
        throw new Error("The current generation_jobs schema only supports image output persistence.");
      }
      const model = getModel(request.modelId);
      if (!model) throw new Error("Generation model is not registered.");
      const { data, error } = await userClient
        .from("generation_jobs")
        .insert({
          user_id: actorId,
          project_id: request.projectId,
          provider: model.providerId,
          model: request.modelId,
          prompt: request.prompt,
          negative_prompt: request.negativePrompt,
          settings: request.settings,
        })
        .select("*")
        .single();
      if (error || !data) {
        console.error("Generation job creation failed.", error?.code);
        throw new Error("Could not create a generation job.");
      }
      return data;
    },

    async markProcessing(jobId, actorId) {
      return transition(jobId, actorId, "processing");
    },

    async persistOutput(jobId, actorId, result): Promise<StoredOutput> {
      const persisted = await persistImageOutput({
        actorId,
        jobId,
        result,
        createObjectId: randomUUID,
        storage: {
          async upload(path, bytes, mimeType) {
            const { error } = await getServiceClient()
              .storage
              .from("generation-results")
              .upload(path, bytes, { contentType: mimeType, upsert: false });
            if (error) throw error;
          },
          async remove(paths) {
            const { error } = await getServiceClient()
              .storage
              .from("generation-results")
              .remove([...paths]);
            if (error) throw error;
          },
        },
      });
      return {
        assets: result.assets,
        metadata: persisted.metadata,
        providerJobId: persisted.providerJobId,
        storagePaths: persisted.storagePaths,
      };
    },

    async markCompleted(jobId, actorId, output) {
      return transition(jobId, actorId, "completed", {
        providerJobId: output.providerJobId,
        resultMetadata: output.metadata as Json,
      });
    },

    async markFailed(jobId, actorId, failure: GenerationJobFailure) {
      try {
        return await transition(jobId, actorId, "failed", {
          errorMessage: failure.publicMessage.slice(0, 2000),
        });
      } catch {
        return null;
      }
    },

    async cleanupOutput(output) {
      const stored = output as StoredOutput;
      if (!stored.storagePaths.length) return;
      const { error } = await getServiceClient()
        .storage
        .from("generation-results")
        .remove(stored.storagePaths);
      if (error) throw error;
    },
  };
}
