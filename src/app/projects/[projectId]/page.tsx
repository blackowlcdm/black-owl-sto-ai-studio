import Link from "next/link";
import { notFound } from "next/navigation";

import { ProjectLifecycleForm } from "@/app/projects/project-lifecycle-form";
import { Badge } from "@/components/ui/badge";
import { ErrorState } from "@/components/ui/error-state";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { PREVIEW_PROJECTS, PREVIEW_PROFILE } from "@/lib/development-preview-data";
import { requireActiveProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { ProjectRow } from "@/lib/supabase/database.types";

type ProjectPageProps = {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ notice?: string }>;
};

const noticeMessages: Record<string, string> = {
  created: "Project created.",
  updated: "Project changes saved.",
  archived: "Project archived.",
  restored: "Project restored.",
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export default async function ProjectDetailPage({
  params,
  searchParams,
}: ProjectPageProps) {
  const { projectId } = await params;
  const { notice } = await searchParams;

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId)) {
    notFound();
  }

  const previewMode = await isDevelopmentPreview();
  let project: ProjectRow | null = null;
  let userId: string;
  let hasError = false;

  if (previewMode) {
    userId = PREVIEW_PROFILE.id;
    project = PREVIEW_PROJECTS.find((item) => item.id === projectId) ?? null;
  } else {
    const supabase = await createClient();
    const profile = await requireActiveProfile(supabase);
    userId = profile.userId;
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
              href={`/projects/${projectId}`}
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

  const archived = project.status === "archived";
  const owner =
    project.owner_id === userId
      ? "You"
      : `User ${project.owner_id.slice(0, 8)}`;

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <header className="flex flex-col justify-between gap-4 border-b border-border-subtle pb-6 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <Link
            className="text-small text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            href="/projects"
          >
            Projects
          </Link>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <h1 className="break-words text-h1 font-semibold text-foreground">
              {project.name}
            </h1>
            <Badge variant={archived ? "secondary" : "success"}>
              {archived ? "Archived" : "Active"}
            </Badge>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!archived ? (
            <Link
              className="inline-flex h-9 items-center justify-center rounded-md bg-primary-action px-4 text-ui font-medium text-primary-action-foreground transition-colors hover:bg-primary-action/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              href={`/generator?projectId=${project.id}`}
            >
              Generate image
            </Link>
          ) : null}
          <Link
            className="inline-flex h-9 items-center justify-center rounded-md border border-border px-4 text-ui font-medium text-foreground transition-colors hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            href={`/projects/${project.id}/edit`}
          >
            Edit project
          </Link>
          <ProjectLifecycleForm
            archived={archived}
            previewMode={previewMode}
            projectId={project.id}
          />
        </div>
      </header>

      {!previewMode && notice && noticeMessages[notice] ? (
        <p
          aria-live="polite"
          className="rounded-md border border-primary-action/25 bg-primary-action/5 px-4 py-3 text-ui text-primary-action"
          role="status"
        >
          {noticeMessages[notice]}
        </p>
      ) : null}

      <section
        aria-label="Project details"
        className="max-w-3xl rounded-md border border-border-subtle bg-surface p-5 sm:p-6"
      >
        <h2 className="text-h3 font-semibold text-foreground">Overview</h2>
        <p className="mt-3 min-h-12 whitespace-pre-wrap break-words text-body leading-6 text-secondary">
          {project.description || "No description"}
        </p>
        <dl className="mt-6 grid gap-5 border-t border-border-subtle pt-5 sm:grid-cols-2">
          <div>
            <dt className="text-small text-muted">Owner</dt>
            <dd
              className="mt-1 text-ui text-foreground"
              title={project.owner_id}
            >
              {owner}
            </dd>
          </div>
          <div>
            <dt className="text-small text-muted">Created</dt>
            <dd className="mt-1 text-ui text-foreground">
              {formatDate(project.created_at)}
            </dd>
          </div>
          <div>
            <dt className="text-small text-muted">Updated</dt>
            <dd className="mt-1 text-ui text-foreground">
              {formatDate(project.updated_at)}
            </dd>
          </div>
          {project.archived_at ? (
            <div>
              <dt className="text-small text-muted">Archived</dt>
              <dd className="mt-1 text-ui text-foreground">
                {formatDate(project.archived_at)}
              </dd>
            </div>
          ) : null}
        </dl>
      </section>
    </main>
  );
}
