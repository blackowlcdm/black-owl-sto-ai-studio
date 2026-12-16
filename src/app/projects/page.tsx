import Link from "next/link";

import { ProjectLifecycleForm } from "@/app/projects/project-lifecycle-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { PREVIEW_PROFILE, PREVIEW_PROJECTS } from "@/lib/development-preview-data";
import { requireActiveProfile } from "@/lib/auth";
import { canManageProject, projectOwnerLabel, type ProjectViewer } from "@/lib/project-access";
import { loadProfileNames } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import type {
  ProjectRow,
  ProjectStatus,
} from "@/lib/supabase/database.types";

type ProjectsPageProps = {
  searchParams: Promise<{
    search?: string;
    status?: string;
  }>;
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
  }).format(new Date(value));
}

function ProjectCard({
  project,
  viewer,
  ownerNames,
  previewMode,
}: {
  project: ProjectRow;
  viewer: ProjectViewer;
  ownerNames: ReadonlyMap<string, string>;
  previewMode: boolean;
}) {
  const archived = project.status === "archived";

  return (
    <article className="flex min-h-48 flex-col rounded-md border border-border-subtle bg-surface p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            className="break-words text-h3 font-semibold text-foreground hover:text-primary-action focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            href={`/projects/${project.id}`}
          >
            {project.name}
          </Link>
          <p className="mt-2 line-clamp-3 min-h-12 whitespace-pre-wrap text-ui text-secondary">
            {project.description || "No description"}
          </p>
        </div>
        <Badge variant={archived ? "secondary" : "success"}>
          {archived ? "Archived" : "Active"}
        </Badge>
      </div>

      <dl className="mt-auto grid grid-cols-2 gap-3 border-t border-border-subtle pt-4">
        <div>
          <dt className="text-caption text-muted">Owner</dt>
          <dd className="mt-1 truncate text-small text-secondary" title={project.owner_id}>
            {projectOwnerLabel(project.owner_id, viewer.userId, ownerNames)}
          </dd>
        </div>
        <div>
          <dt className="text-caption text-muted">Created</dt>
          <dd className="mt-1 text-small text-secondary">
            {formatDate(project.created_at)}
          </dd>
        </div>
      </dl>

      <div className="mt-4 flex items-center justify-between gap-3">
        <Link
          className="text-small font-medium text-accent hover:text-primary-action focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          href={`/projects/${project.id}`}
        >
          Open project
        </Link>
        {canManageProject(project, viewer) ? (
          <ProjectLifecycleForm
            archived={archived}
            previewMode={previewMode}
            projectId={project.id}
          />
        ) : null}
      </div>
    </article>
  );
}

export default async function ProjectsPage({
  searchParams,
}: ProjectsPageProps) {
  const params = await searchParams;
  const rawSearch = params.search?.trim() ?? "";
  const search = Array.from(rawSearch).slice(0, 100).join("");
  const status: ProjectStatus | "all" =
    params.status === "archived" || params.status === "all"
      ? params.status
      : "active";

  const previewMode = await isDevelopmentPreview();
  let viewer: ProjectViewer;
  let ownerNames = new Map<string, string>();
  let projects: ProjectRow[];
  let hasError = false;

  if (previewMode) {
    viewer = { userId: PREVIEW_PROFILE.id, role: PREVIEW_PROFILE.role };
    projects = PREVIEW_PROJECTS.filter((project) => {
      const matchesStatus = status === "all" || project.status === status;
      const matchesSearch = project.name
        .toLocaleLowerCase()
        .includes(search.toLocaleLowerCase());
      return matchesStatus && matchesSearch;
    });
  } else {
    const supabase = await createClient();
    const profile = await requireActiveProfile(supabase);
    viewer = { userId: profile.userId, role: profile.role };
    let query = supabase
      .from("projects")
      .select(
        "id, name, description, status, owner_id, created_at, updated_at, archived_at",
      )
      .order("created_at", { ascending: false });

    if (status !== "all") {
      query = query.eq("status", status);
    }

    if (search) {
      query = query.ilike("name", `%${search}%`);
    }

    const result = await query;
    projects = result.data ?? [];
    hasError = Boolean(result.error);
    ownerNames = await loadProfileNames(projects.map((project) => project.owner_id));
  }

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <header className="flex flex-col justify-between gap-4 border-b border-border-subtle pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-caption font-medium tracking-[0.16em] text-accent uppercase">
            Workspace
          </p>
          <h1 className="mt-2 text-h1 font-semibold text-foreground">
            Projects
          </h1>
          <p className="mt-2 text-body text-secondary">
            Organize creative work in one place.
          </p>
        </div>
        <Link
          className="inline-flex h-9 items-center justify-center rounded-md bg-primary-action px-4 text-ui font-medium text-primary-action-foreground transition-colors hover:bg-primary-action/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          href="/projects/new"
        >
          Create project
        </Link>
      </header>

      <form
        action="/projects"
        className="grid gap-3 rounded-md border border-border-subtle bg-surface p-4 sm:grid-cols-[minmax(0,1fr)_180px_auto]"
        method="get"
      >
        <div className="space-y-1.5">
          <label htmlFor="project-search" className="text-small text-muted">
            Search by project name
          </label>
          <Input
            id="project-search"
            maxLength={100}
            name="search"
            placeholder="Search projects"
            type="search"
            defaultValue={search}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="project-status" className="text-small text-muted">
            Status
          </label>
          <select
            className="h-10 w-full rounded-md border border-border bg-surface px-3 text-body text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            defaultValue={status}
            id="project-status"
            name="status"
          >
            <option value="active">Active</option>
            <option value="archived">Archived</option>
            <option value="all">All projects</option>
          </select>
        </div>
        <div className="flex items-end gap-2">
          <Button size="md" type="submit" variant="secondary">
            Search
          </Button>
          {(search || status !== "active") && (
            <Link
              className="inline-flex h-9 items-center rounded-md px-3 text-small text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              href="/projects"
            >
              Clear
            </Link>
          )}
        </div>
      </form>

      {hasError ? (
        <ErrorState
          title="Projects could not be loaded"
          description="The project service is unavailable. Try again in a moment."
          retryAction={
            <Link
              className="text-small font-medium text-accent hover:text-foreground"
              href={`/projects?status=${status}${search ? `&search=${encodeURIComponent(search)}` : ""}`}
            >
              Try again
            </Link>
          }
        />
      ) : projects.length === 0 ? (
        <EmptyState
          className="min-h-56 rounded-md border border-border-subtle bg-surface"
          title={search || status === "archived" ? "No matching projects" : "No projects yet"}
          description={
            search || status === "archived"
              ? "Try another search or status filter."
              : "Create a project to start organizing your work."
          }
          action={
            <Link
              className="inline-flex h-9 items-center justify-center rounded-md bg-primary-action px-4 text-ui font-medium text-primary-action-foreground hover:bg-primary-action/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              href="/projects/new"
            >
              Create project
            </Link>
          }
        />
      ) : (
        <section
          aria-label="Project results"
          className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"
        >
          {projects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              viewer={viewer}
              ownerNames={ownerNames}
              previewMode={previewMode}
            />
          ))}
        </section>
      )}
    </main>
  );
}
