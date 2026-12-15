import Link from "next/link";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { ErrorState } from "@/components/ui/error-state";
import { requireActiveProfile } from "@/lib/auth";
import { loadDashboardData, type DashboardData } from "@/lib/dashboard";
import { isDevelopmentPreview } from "@/lib/development-preview";
import {
  PREVIEW_GENERATION_HISTORY,
  PREVIEW_PROJECTS,
} from "@/lib/development-preview-data";
import { formatDateTime, JOB_STATUS_DISPLAY } from "@/lib/job-status";
import { createClient } from "@/lib/supabase/server";
import type { GenerationJobStatus } from "@/lib/supabase/database.types";

type QuickActionIconName = "image" | "video" | "projects" | "assets";

const quickActionIcons: Record<QuickActionIconName, ReactNode> = {
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9" r="1.5" />
      <path d="m21 15-5-5L5 20" />
    </>
  ),
  video: (
    <>
      <rect x="3" y="5" width="13" height="14" rx="2" />
      <path d="m16 10 5-3v10l-5-3" />
    </>
  ),
  projects: (
    <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H10l2 2h7.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-10Z" />
  ),
  assets: (
    <>
      <path d="M4 4h16v16H4z" />
      <path d="m4 15 5-5 4 4 2-2 5 5M8.5 8.5h.01" />
    </>
  ),
};

function QuickActionIcon({ name }: { name: QuickActionIconName }) {
  return (
    <svg
      aria-hidden="true"
      className="size-4 shrink-0"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {quickActionIcons[name]}
    </svg>
  );
}

const quickActions: {
  label: string;
  description: string;
  href: string;
  icon: QuickActionIconName;
}[] = [
  {
    label: "Generate Image",
    description: "Image workflow",
    href: "/generator",
    icon: "image",
  },
  {
    label: "Image to Video",
    description: "Video workflow",
    href: "/generator?workflow=video",
    icon: "video",
  },
  {
    label: "Projects",
    description: "Create and manage",
    href: "/projects",
    icon: "projects",
  },
  {
    label: "Asset Library",
    description: "Completed outputs",
    href: "/assets",
    icon: "assets",
  },
];

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring";


function buildPreviewData(): DashboardData {
  const jobs = PREVIEW_GENERATION_HISTORY;
  const projectNames = new Map(PREVIEW_PROJECTS.map((p) => [p.id, p.name]));
  const count = (statuses: GenerationJobStatus[]) =>
    jobs.filter((job) => statuses.includes(job.status)).length;

  return {
    stats: {
      total: jobs.length,
      completed: count(["completed"]),
      inProgress: count(["queued", "processing", "submitted"]),
      failed: count(["failed"]),
    },
    recentProjects: PREVIEW_PROJECTS.filter((p) => p.status === "active")
      .slice(0, 5)
      .map((p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
        updatedAt: p.updated_at,
      })),
    recentJobs: jobs.slice(0, 6).map((job) => ({
      id: job.id,
      prompt: job.prompt,
      status: job.status,
      projectName: job.project_id
        ? (projectNames.get(job.project_id) ?? null)
        : null,
      createdAt: job.created_at,
    })),
  };
}

export default async function Home() {
  const previewMode = await isDevelopmentPreview();
  let data: DashboardData | null = null;
  let isAdmin = false;

  if (previewMode) {
    data = buildPreviewData();
  } else {
    const supabase = await createClient();
    const profile = await requireActiveProfile(supabase);
    isAdmin = profile.role === "admin";
    try {
      data = await loadDashboardData(supabase, profile);
    } catch {
      data = null;
    }
  }

  return (
    <main
      id="main"
      className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-8 px-4 py-6 sm:px-6 sm:py-8 lg:px-8"
    >
      <header className="flex flex-col justify-between gap-4 border-b border-border-subtle pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-caption font-medium tracking-[0.16em] text-accent uppercase">
            Workspace overview
          </p>
          <h1 className="mt-2 text-h1 font-semibold tracking-tight text-foreground">
            Dashboard
          </h1>
          <p className="mt-2 max-w-2xl text-body text-secondary">
            {isAdmin
              ? "Generation activity and projects across the workspace."
              : "Your generation activity and projects."}
          </p>
        </div>
        {previewMode ? (
          <Badge variant="warning" className="w-fit">
            Development preview data
          </Badge>
        ) : null}
      </header>

      <nav aria-labelledby="quick-actions-title" className="space-y-4">
        <h2
          id="quick-actions-title"
          className="text-h3 font-semibold text-foreground"
        >
          Quick actions
        </h2>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {quickActions.map((action) => (
            <li key={action.href}>
              <Link
                href={action.href}
                className={`flex h-full items-center gap-3 rounded-md border border-border-subtle bg-surface px-4 py-3 text-foreground transition-colors hover:border-border hover:bg-surface-elevated ${focusRing}`}
              >
                <span className="inline-flex size-8 items-center justify-center rounded-md bg-surface-elevated text-accent">
                  <QuickActionIcon name={action.icon} />
                </span>
                <span className="min-w-0">
                  <span className="block text-ui font-medium">
                    {action.label}
                  </span>
                  <span className="block text-small text-muted">
                    {action.description}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {data ? (
        <DashboardBody data={data} />
      ) : (
        <ErrorState
          title="Dashboard data could not be loaded"
          description="Generation and project figures are unavailable right now. Reload the page; if this continues, confirm the database migrations are applied."
          retryAction={
            <Link
              href="/"
              className={`inline-flex h-9 items-center justify-center rounded-md border border-border px-4 text-ui font-medium text-foreground transition-colors hover:bg-surface-elevated ${focusRing}`}
            >
              Reload
            </Link>
          }
        />
      )}

    </main>
  );
}

function DashboardBody({ data }: { data: DashboardData }) {
  const stats = [
    { label: "Total generations", value: data.stats.total, tone: "text-foreground" },
    { label: "Completed", value: data.stats.completed, tone: "text-primary-action" },
    { label: "In progress", value: data.stats.inProgress, tone: "text-accent" },
    { label: "Failed", value: data.stats.failed, tone: "text-red-300" },
  ];

  return (
    <>
      <section aria-labelledby="overview-title" className="space-y-4">
        <h2 id="overview-title" className="text-h3 font-semibold text-foreground">
          Overview
        </h2>
        <dl className="grid grid-cols-2 gap-5 lg:grid-cols-4 lg:gap-6">
          {stats.map((stat) => (
            <div
              key={stat.label}
              className="border-l-2 border-border-subtle py-1 pl-4"
            >
              <dt className="text-ui text-muted">{stat.label}</dt>
              <dd className={`mt-1 text-h2 font-semibold tabular-nums ${stat.tone}`}>
                {stat.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="grid gap-8 border-t border-border-subtle pt-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section aria-labelledby="recent-projects-title" className="min-w-0">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2
              id="recent-projects-title"
              className="text-h3 font-semibold text-foreground"
            >
              Recent projects
            </h2>
            <Link
              href="/projects"
              className={`rounded-sm text-small text-muted hover:text-foreground ${focusRing}`}
            >
              View all
            </Link>
          </div>
          {data.recentProjects.length === 0 ? (
            <EmptyListMessage>
              No active projects yet.{" "}
              <Link
                href="/projects/new"
                className={`rounded-sm text-foreground underline underline-offset-4 ${focusRing}`}
              >
                Create a project
              </Link>
            </EmptyListMessage>
          ) : (
            <ul className="divide-y divide-border-subtle">
              {data.recentProjects.map((project) => (
                <li key={project.id}>
                  <Link
                    href={`/projects/${project.id}`}
                    className={`flex min-w-0 items-center justify-between gap-3 rounded-sm py-3 hover:bg-surface/60 ${focusRing}`}
                  >
                    <span className="truncate text-ui font-medium text-foreground">
                      {project.name}
                    </span>
                    <span className="shrink-0 text-small text-muted">
                      Updated {formatDateTime(project.updatedAt)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="recent-generations-title" className="min-w-0">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2
              id="recent-generations-title"
              className="text-h3 font-semibold text-foreground"
            >
              Recent generations
            </h2>
            <Link
              href="/assets"
              className={`rounded-sm text-small text-muted hover:text-foreground ${focusRing}`}
            >
              Asset Library
            </Link>
          </div>
          {data.recentJobs.length === 0 ? (
            <EmptyListMessage>
              No generations yet.{" "}
              <Link
                href="/generator"
                className={`rounded-sm text-foreground underline underline-offset-4 ${focusRing}`}
              >
                Open the Generator
              </Link>
            </EmptyListMessage>
          ) : (
            <ul className="divide-y divide-border-subtle">
              {data.recentJobs.map((job) => {
                const status = JOB_STATUS_DISPLAY[job.status];
                return (
                  <li key={job.id} className="flex items-start gap-3 py-3">
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 size-2 shrink-0 rounded-full ${status.dot}`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-ui font-medium text-foreground">
                        {job.prompt}
                      </p>
                      <p className="mt-1 text-small text-muted">
                        {job.projectName ?? "No project"} ·{" "}
                        {formatDateTime(job.createdAt)}
                      </p>
                    </div>
                    <Badge variant={status.variant} className="shrink-0">
                      {status.label}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

function EmptyListMessage({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-md border border-dashed border-border-subtle px-4 py-6 text-ui text-muted">
      {children}
    </p>
  );
}
