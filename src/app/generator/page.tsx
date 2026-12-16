import { requireActiveProfile } from "@/lib/auth";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { getActivatedProviders } from "@/lib/generation/provider-activation";
import { geminiImageProvider } from "@/lib/generation/providers/gemini";
import { isHiggsfieldVideoReady } from "@/lib/generation/higgsfield-video-route";
import {
  PREVIEW_GENERATION_HISTORY,
  PREVIEW_PROMPTS,
  PREVIEW_PROJECTS,
} from "@/lib/development-preview-data";
import { toGenerationJobView } from "@/lib/generation/results";
import { loadOwnVideoJobs } from "@/lib/generator-video-jobs";
import { isUuid } from "@/lib/prompts";
import { loadReviewPrompt } from "@/lib/review-studio";
import { createClient } from "@/lib/supabase/server";
import type { PromptTemplateRow } from "@/lib/supabase/database.types";
import { GeneratorWorkspace } from "./generator-workspace";

type GeneratorPageProps = {
  searchParams: Promise<{
    projectId?: string;
    promptId?: string;
    workflow?: string;
    fromVideo?: string;
  }>;
};

export default async function GeneratorPage({
  searchParams,
}: GeneratorPageProps) {
  const {
    projectId: requestedProjectId,
    promptId: requestedPromptId,
    workflow: requestedWorkflow,
    fromVideo: requestedVideoId,
  } = await searchParams;
  const initialWorkflow = requestedWorkflow === "video" ? "video" : "image";
  const previewMode = await isDevelopmentPreview();

  if (previewMode) {
    const projects = PREVIEW_PROJECTS.filter(
      (project) => project.status === "active",
    ).map(({ id, name }) => ({ id, name }));
    const selectedProjectId = projects.some(
      (project) => project.id === requestedProjectId,
    )
      ? requestedProjectId ?? null
      : null;
    const requestedPrompt = PREVIEW_PROMPTS.find(
      (prompt) => prompt.id === requestedPromptId,
    );
    const selectedPrompt =
      requestedPrompt?.prompt_type === "image" ? requestedPrompt : undefined;
    const promptLoadError =
      requestedPromptId && requestedPrompt?.prompt_type === "video"
        ? "Saved video prompts are not loaded into the Image workflow. Switch to Image-to-Video to enter the motion prompt."
        : requestedPromptId && !requestedPrompt
          ? "That sample prompt could not be found."
          : null;

    return (
      <GeneratorWorkspace
        key={`${requestedPromptId ?? "default"}-${initialWorkflow}`}
        databaseError={null}
        initialProjectId={selectedProjectId}
        initialWorkflow={initialWorkflow}
        initialResults={PREVIEW_GENERATION_HISTORY}
        initialPrompt={selectedPrompt?.prompt ?? ""}
        initialNegativePrompt={selectedPrompt?.negative_prompt ?? ""}
        promptLoadError={promptLoadError}
        promptSourceId={requestedPromptId ?? null}
        previewMode
        projects={projects}
      />
    );
  }

  const supabase = await createClient();
  const profile = await requireActiveProfile(supabase);

  let projectsQuery = supabase
    .from("projects")
    .select("id, name")
    .eq("status", "active")
    .order("name", { ascending: true });

  if (profile.role === "operator") {
    projectsQuery = projectsQuery.eq("owner_id", profile.userId);
  }

  const [projectsResult, jobsResult, videoJobs] = await Promise.all([
    projectsQuery,
    supabase
      .from("generation_jobs")
      .select("*")
      // Image history only; finished videos are listed in the Asset Library.
      .neq("provider", "higgsfield")
      .order("created_at", { ascending: false })
      .limit(8),
    loadOwnVideoJobs(supabase, profile.userId),
  ]);

  const projects = projectsResult.data ?? [];
  const jobs = jobsResult.data ?? [];
  const results = await Promise.all(
    jobs.map((job) => toGenerationJobView(supabase, job)),
  );
  const selectedProjectId = projects.some(
    (project) => project.id === requestedProjectId,
  )
    ? requestedProjectId ?? null
    : null;
  let selectedPrompt: PromptTemplateRow | null = null;
  let promptLoadError: string | null = null;

  // "Use prompt" from Review Studio: prefill the motion prompt and model.
  const videoPrompt = requestedVideoId && isUuid(requestedVideoId)
    ? await loadReviewPrompt(supabase, requestedVideoId)
    : null;

  if (requestedPromptId) {
    if (!isUuid(requestedPromptId)) {
      promptLoadError = "That saved prompt could not be found.";
    } else {
      const { data: prompt, error } = await supabase
        .from("prompt_templates")
        .select("*")
        .eq("id", requestedPromptId)
        .maybeSingle();

      if (error) {
        console.error("Saved prompt could not be loaded in Generator.", error.code);
        promptLoadError = "Saved prompt could not be loaded. Try again from Prompt Library.";
      } else if (prompt && prompt.prompt_type === "video") {
        promptLoadError =
          "Saved video prompts are not loaded into the Image workflow. Switch to Image-to-Video to enter the motion prompt.";
      } else if (prompt) {
        selectedPrompt = prompt;
      } else {
        promptLoadError = "That saved prompt could not be found.";
      }
    }
  }

  return (
    <GeneratorWorkspace
      key={`${requestedPromptId ?? "default"}-${initialWorkflow}-${videoPrompt ? requestedVideoId : ""}`}
      databaseError={
        projectsResult.error || jobsResult.error
          ? "Generation data could not be loaded. Confirm the Project and AI Generation migrations are applied."
          : null
      }
      initialProjectId={selectedProjectId}
      initialWorkflow={initialWorkflow}
      initialResults={results}
      initialPrompt={selectedPrompt?.prompt ?? ""}
      initialNegativePrompt={selectedPrompt?.negative_prompt ?? ""}
      promptLoadError={promptLoadError}
      promptSourceId={requestedPromptId ?? null}
      projects={projects}
      previewMode={false}
      liveImageGeneration={
        getActivatedProviders().includes("google_gemini") &&
        geminiImageProvider.isConfigured()
      }
      liveVideoGeneration={isHiggsfieldVideoReady()}
      initialVideoJobs={videoJobs.jobs}
      videoJobsError={videoJobs.error}
      initialMotionPrompt={videoPrompt?.prompt ?? ""}
      initialHiggsfieldModelId={videoPrompt?.modelId ?? null}
    />
  );
}
