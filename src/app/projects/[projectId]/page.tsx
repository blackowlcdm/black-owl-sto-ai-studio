import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ProjectLifecycleForm } from "@/app/projects/project-lifecycle-form";
import { secondaryLinkClass } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { PREVIEW_PROJECTS, PREVIEW_PROFILE } from "@/lib/development-preview-data";
import { requireActiveProfile } from "@/lib/auth";
import { getGenerationModel } from "@/lib/generation/models";
import { getHiggsfieldI2vModel } from "@/lib/generation/providers/higgsfield-i2v-catalog";
import {
  canManageProject,
  parseResultsPage,
  projectOwnerLabel,
  PROJECT_RESULTS_PAGE_SIZE,
} from "@/lib/project-access";
import { loadProfileNames, loadProjectResults, type ProjectResult } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import type { ProjectRow } from "@/lib/supabase/database.types";

type ProjectPageProps = {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ notice?: string; page?: string }>;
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

function modelLabel(modelId: string) {
  return getGenerationModel(modelId)?.label ?? getHiggsfieldI2vModel(modelId)?.name ?? modelId;
}

const overlayLinkClass =
  "pointer-events-auto rounded-md border border-white/20 bg-black/50 px-3 py-1.5 text-small font-medium text-white hover:bg-black/70 focus-visible:outline-2 focus-visible:outline-focus-ring";

function ProjectResultCard({ result, viewerId }: { result: ProjectResult; viewerId: string }) {
  const owner = result.ownerId === viewerId ? "You" : result.ownerName?.trim() || `User ${result.ownerId.slice(0, 8)}`;
  const media = result.video
    ? [{ key: "video", kind: "video" as const, url: result.video.url, downloadUrl: result.video.downloadUrl }]
    : result.images.map((image, index) => ({
        key: `image-${index}`, kind: "image" as const, url: image.url, downloadUrl: image.downloadUrl,
      }));
  if (media.length === 0) return null;

  return (
    <li className="min-w-0">
      <article>
        <div className={media.length > 1 ? "grid grid-cols-2 gap-1" : undefined}>
          {media.map((item, index) => (
            <div
              className="group relative aspect-square overflow-hidden rounded-md border border-border-subtle bg-surface-elevated"
              key={item.key}
            >
              {item.url && item.kind === "video" ? (
                <video
                  aria-label={result.prompt}
                  className="size-full object-cover"
                  controls
                  playsInline
                  preload="metadata"
                  src={item.url}
                />
              ) : item.url ? (
                <Image
                  alt={media.length > 1 ? `${result.prompt} (image ${index + 1})` : result.prompt}
                  className="object-cover"
                  fill
                  sizes="(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 25vw"
                  src={item.url}
                  unoptimized
                />
              ) : (
                <div className="grid size-full place-items-center px-4 text-center text-small text-muted">
                  Preview unavailable
                </div>
              )}
              {item.downloadUrl ? (
                <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-end bg-gradient-to-b from-black/60 to-transparent p-2 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                  <a
                    aria-label={`Download ${item.kind}${media.length > 1 ? ` ${index + 1}` : ""}`}
                    className={overlayLinkClass}
                    href={item.downloadUrl}
                  >
                    Download
                  </a>
                </div>
              ) : null}
            </div>
          ))}
        </div>
        <div className="space-y-1.5 pt-3">
          <p className="line-clamp-2 text-ui text-foreground" title={result.prompt}>
            {result.prompt}
          </p>
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted">
            <span className="truncate">{owner}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{modelLabel(result.model)}</span>
            <span aria-hidden="true">·</span>
            <time dateTime={result.completed_at ?? result.created_at}>
              {formatDate(result.completed_at ?? result.created_at)}
            </time>
          </p>
        </div>
      </article>
    </li>
  );
}

export default async function ProjectDetailPage({
  params,
  searchParams,
}: ProjectPageProps) {
  const { projectId } = await params;
  const { notice, page: rawPage } = await searchParams;
  const page = parseResultsPage(rawPage);

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId)) {
    notFound();
  }

  const previewMode = await isDevelopmentPreview();
  let project: ProjectRow | null = null;
  let userId: string;
  let canManage = true;
  let ownerNames = new Map<string, string>();
  let results: { results: ProjectResult[]; total: number } | null = null;
  let hasError = false;

  if (previewMode) {
    userId = PREVIEW_PROFILE.id;
    project = PREVIEW_PROJECTS.find((item) => item.id === projectId) ?? null;
  } else {
    const supabase = await createClient();
    const profile = await requireActiveProfile(supabase);
    userId = profile.userId;
    const result = await supabase
      .from("projects")
      .select(
        "id, name, description, status, owner_id, created_at, updated_at, archived_at",
      )
      .eq("id", projectId)
      .maybeSingle();
    project = result.data;
    hasError = Boolean(result.error);

    if (project) {
      canManage = canManageProject(project, profile);
      const [names, loaded] = await Promise.all([
        loadProfileNames([project.owner_id]),
        loadProjectResults(supabase, project.id, page).catch(() => null),
      ]);
      ownerNames = names;
      results = loaded;
    }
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
  const owner = projectOwnerLabel(project.owner_id, userId, ownerNames);
  const pageCount = results ? Math.ceil(results.total / PROJECT_RESULTS_PAGE_SIZE) : 0;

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
              className="inline-flex h-9 items-center justify-center whitespace-nowrap rounded-md bg-primary-action px-4 text-ui font-medium text-primary-action-foreground transition-colors hover:bg-primary-action/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              href={`/generator?projectId=${project.id}`}
            >
              Generate image
            </Link>
          ) : null}
          {canManage ? (
            <>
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
            </>
          ) : null}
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

      <section aria-labelledby="project-results-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-h3 font-semibold text-foreground" id="project-results-heading">
            Results
          </h2>
          {results && results.total > 0 ? (
            <p className="text-small text-muted">
              {results.total} {results.total === 1 ? "result" : "results"} from the team
              {pageCount > 1 ? ` · page ${page} of ${pageCount}` : ""}
            </p>
          ) : null}
        </div>
        {previewMode ? (
          <p className="text-ui text-muted">Project results are not shown in development preview.</p>
        ) : results === null ? (
          <ErrorState
            title="Results could not be loaded"
            description="Generated results for this project are unavailable. Try again in a moment."
            retryAction={
              <Link className={secondaryLinkClass} href={`/projects/${project.id}${page > 1 ? `?page=${page}` : ""}`}>
                Try again
              </Link>
            }
          />
        ) : results.results.length === 0 ? (
          <EmptyState
            title={page > 1 ? "No more results" : "No results yet"}
            description="Images and videos generated into this project by anyone on the team appear here."
          />
        ) : (
          <>
            <ul className="grid gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {results.results.map((result) => (
                <ProjectResultCard key={result.id} result={result} viewerId={userId} />
              ))}
            </ul>
            {pageCount > 1 ? (
              <nav aria-label="Result pages" className="flex items-center justify-between gap-3">
                {page > 1 ? (
                  <Link className={secondaryLinkClass} href={`/projects/${project.id}?page=${page - 1}`}>
                    Newer results
                  </Link>
                ) : <span />}
                {page < pageCount ? (
                  <Link className={secondaryLinkClass} href={`/projects/${project.id}?page=${page + 1}`}>
                    Older results
                  </Link>
                ) : null}
              </nav>
            ) : null}
          </>
        )}
      </section>
    </main>
  );
}
