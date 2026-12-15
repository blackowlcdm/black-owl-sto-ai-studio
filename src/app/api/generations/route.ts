import { getAuthState } from "@/lib/auth";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { createGenerationApiHandler } from "@/lib/generation/generation-api-handler";
import { createGenerationOrchestrator } from "@/lib/generation/generation-orchestrator";
import { getActivatedProviders } from "@/lib/generation/provider-activation";
import { generationProviderAdapters } from "@/lib/generation/provider-registry";
import { createSupabaseGenerationPersistence } from "@/lib/generation/supabase-generation-persistence";
import { toGenerationJobView } from "@/lib/generation/results";
import { createClient } from "@/lib/supabase/server";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export const maxDuration = 300;

export const POST = createGenerationApiHandler<SupabaseServerClient>({
  isDevelopmentPreview,
  createClient,
  getAuthState,
  async findAccessibleProject(supabase, projectId, ownerId) {
    let query = supabase
      .from("projects")
      .select("id")
      .eq("id", projectId)
      .eq("status", "active");
    if (ownerId) query = query.eq("owner_id", ownerId);
    const { data, error } = await query.maybeSingle();
    if (error) throw error;
    return data ? "allowed" : "denied";
  },
  async execute(supabase, actorId, generationRequest, signal) {
    // Real providers stay off unless STO_ACTIVE_PROVIDERS lists them for this deployment.
    const activatedProviders = getActivatedProviders();
    const orchestrator = createGenerationOrchestrator({
      adapters: generationProviderAdapters,
      persistence: createSupabaseGenerationPersistence(supabase),
      explicitProviderActivation: activatedProviders,
      databaseVerifiedProviders: activatedProviders,
      timeoutMs: 240_000,
    });
    const job = await orchestrator.execute(actorId, generationRequest, signal);
    return { job: await toGenerationJobView(supabase, job) };
  },
});
