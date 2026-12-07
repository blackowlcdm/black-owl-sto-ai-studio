import Link from "next/link";
import { notFound } from "next/navigation";

import { ProjectForm } from "@/app/projects/project-form";
import { ErrorState } from "@/components/ui/error-state";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { PREVIEW_PROJECTS } from "@/lib/development-preview-data";
import { requireActiveProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { ProjectRow } from "@/lib/supabase/database.types";

type EditProjectPageProps = {
  params: Promise<{ projectId: string }>;
};

export default async function EditProjectPage({
  params,
}: EditProjectPageProps) {
  const { projectId } = await params;

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId)) {
    notFound();
  }

  const previewMode = await isDevelopmentPreview();
  let project: ProjectRow | null = null;
  let hasError = false;

  if (previewMode) {
    project = PREVIEW_PROJECTS.find((item) => item.id === projectId) ?? null;
  } else {
    const supabase = await createClient();
    const profile = await requireActiveProfile(supabase);
    let query = supabase
      .from("projects")
      .select(
        "id, name, description, status, owner_id, created_at, updated_at, archived_at",
      )
      .eq("id", projectId);

    if (profile.role === "operator") {
      query = query.eq("owner_id", profile.userId);
    }

    const result = await query.maybeSingle();
    project = result.data;
    hasError = Boolean(result.error);
  }

  if (hasError) {
    return (
      <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <ErrorState
          title="Project could not be loaded"
          description="The project service is unavailable. Try again in a moment."
          retryAction={
            <Link
              className="text-small font-medium text-accent hover:text-foreground"
              href={`/projects/${projectId}/edit`}
            >
              Try again
            </Link>
          }
        />
      </main>
    );
  }

  if (!project) {
    notFound();
  }

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <header className="border-b border-border-subtle pb-6">
        <Link
          className="text-small text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          href={`/projects/${project.id}`}
        >
          Back to project
        </Link>
        <h1 className="mt-3 text-h1 font-semibold text-foreground">
          Edit project
        </h1>
        <p className="mt-2 text-body text-secondary">
          Update the project name or description.
        </p>
      </header>
      <ProjectForm project={project} previewMode={previewMode} />
    </main>
  );
}
