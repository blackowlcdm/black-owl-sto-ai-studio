import Link from "next/link";

import {
  focusRingClass,
  PageHeader,
  pageMainClass,
  secondaryLinkClass,
} from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { loadProfileNames } from "@/lib/admin-data";
import { requireActiveProfile } from "@/lib/auth";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { formatDateTime, JOB_STATUS_DISPLAY } from "@/lib/job-status";
import { createClient } from "@/lib/supabase/server";
import type { GenerationJobStatus } from "@/lib/supabase/database.types";
import {
  ACTIVE_JOB_STATUSES,
  ALL_JOB_STATUSES,
  isJobStatus,
  loadQueueJobs,
  QUEUE_PAGE_SIZE,
  shortUserLabel,
  type QueueJob,
  type QueueView,
} from "@/lib/workspace-insights-core";
import { CancelJobButton } from "./cancel-job-button";

export const metadata = { title: "Queue & History" };

type QueuePageProps = {
  searchParams: Promise<{ view?: string; status?: string }>;
};

function viewHref(view: QueueView, status?: GenerationJobStatus | null) {
  const params = new URLSearchParams({ view });
  if (status) params.set("status", status);
  return `/queue?${params.toString()}`;
}

export default async function QueuePage({ searchParams }: QueuePageProps) {
  const params = await searchParams;
  const view: QueueView = params.view === "history" ? "history" : "active";
  const status =
    isJobStatus(params.status) &&
    (view === "history" || ACTIVE_JOB_STATUSES.includes(params.status))
      ? params.status
      : null;

  if (await isDevelopmentPreview()) {
    return (
      <main id="main" className={pageMainClass}>
        <QueueHeader view={view} status={status} showRefresh={false} />
        <EmptyState
          className="min-h-56 rounded-md border border-border-subtle bg-surface"
          title="Queue is not available in Development Preview"
          description="Generation jobs are stored in Supabase. Sign in with a workspace account to see real queue and history data."
        />
      </main>
    );
  }

  const supabase = await createClient();
  const profile = await requireActiveProfile(supabase);
  let jobs: QueueJob[] | null = null;
  let ownerNames = new Map<string, string>();
  try {
    jobs = await loadQueueJobs(supabase, profile, { view, status });
    if (profile.role === "admin") ownerNames = await loadProfileNames(profile);
  } catch {
    jobs = null;
  }

  return (
    <main id="main" className={pageMainClass}>
      <QueueHeader view={view} status={status} />

      <nav aria-label="Queue views" className="flex flex-wrap items-center gap-2">
        <TabLink href={viewHref("active")} active={view === "active"}>
          Active
        </TabLink>
        <TabLink href={viewHref("history")} active={view === "history"}>
          History
        </TabLink>
        {view === "history" ? (
          <form action="/queue" method="get" className="ml-auto flex items-end gap-2">
            <input type="hidden" name="view" value="history" />
            <label className="sr-only" htmlFor="queue-status">
              Filter by status
            </label>
            <select
              id="queue-status"
              name="status"
              defaultValue={status ?? ""}
              className={`h-9 rounded-md border border-border bg-surface px-3 text-ui text-foreground ${focusRingClass}`}
            >
              <option value="">All statuses</option>
              {ALL_JOB_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {JOB_STATUS_DISPLAY[value].label}
                </option>
              ))}
            </select>
            <Button size="md" type="submit" variant="secondary">
              Filter
            </Button>
          </form>
        ) : null}
      </nav>

      {jobs === null ? (
        <ErrorState
          title="Generation jobs could not be loaded"
          description="The job service is unavailable. Try again in a moment."
          retryAction={
            <Link className={secondaryLinkClass} href={viewHref(view, status)}>
              Try again
            </Link>
          }
        />
      ) : jobs.length === 0 ? (
        <EmptyState
          className="min-h-56 rounded-md border border-border-subtle bg-surface"
          title={
            view === "active"
              ? "No jobs are waiting or running"
              : status
                ? `No ${JOB_STATUS_DISPLAY[status].label.toLowerCase()} jobs`
                : "No generation history yet"
          }
          description={
            view === "active"
              ? "Queued, processing, and submitted jobs appear here until they finish."
              : "Jobs appear here after they are created in the Generator."
          }
          action={
            <Link className={secondaryLinkClass} href="/generator">
              Open Generator
            </Link>
          }
        />
      ) : (
        <section aria-label={view === "active" ? "Active jobs" : "Job history"}>
          <ul className="divide-y divide-border-subtle rounded-md border border-border-subtle bg-surface">
            {jobs.map((job) => (
              <QueueRow
                key={job.id}
                job={job}
                showOwner={profile.role === "admin"}
                ownerName={
                  job.isOwn
                    ? "You"
                    : (ownerNames.get(job.ownerId) ?? shortUserLabel(job.ownerId))
                }
              />
            ))}
          </ul>
          {jobs.length >= QUEUE_PAGE_SIZE ? (
            <p className="mt-3 text-small text-muted">
              Showing the {QUEUE_PAGE_SIZE}{" "}
              {view === "active" ? "oldest waiting" : "most recent"} jobs. Use
              the status filter to narrow the list.
            </p>
          ) : null}
        </section>
      )}
    </main>
  );
}

function QueueHeader({
  view,
  status,
  showRefresh = true,
}: {
  view: QueueView;
  status: GenerationJobStatus | null;
  showRefresh?: boolean;
}) {
  return (
    <PageHeader
      eyebrow="Generation"
      title="Queue & History"
      description={
        view === "active"
          ? "Jobs that are queued, processing, or submitted to a provider, oldest first."
          : "Every generation job, newest first."
      }
      actions={
        showRefresh ? (
          <Link className={secondaryLinkClass} href={viewHref(view, status)}>
            Refresh
          </Link>
        ) : undefined
      }
    />
  );
}

function TabLink({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: string;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={[
        "inline-flex h-9 items-center rounded-md px-4 text-ui font-medium transition-colors",
        active
          ? "bg-surface-elevated text-foreground"
          : "text-secondary hover:bg-surface hover:text-foreground",
        focusRingClass,
      ].join(" ")}
    >
      {children}
    </Link>
  );
}

function QueueRow({
  job,
  showOwner,
  ownerName,
}: {
  job: QueueJob;
  showOwner: boolean;
  ownerName: string;
}) {
  const display = JOB_STATUS_DISPLAY[job.status];
  const isActive = ACTIVE_JOB_STATUSES.includes(job.status);
  const canCancel =
    job.isOwn && isActive && job.provider === "higgsfield" && !job.cancelRequested;

  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-ui font-medium text-foreground">
          {job.prompt}
        </p>
        <p className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-small text-muted">
          <span>{job.modelLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{job.projectName ?? "No project"}</span>
          {showOwner ? (
            <>
              <span aria-hidden="true">·</span>
              <span>{ownerName}</span>
            </>
          ) : null}
          <span aria-hidden="true">·</span>
          <span>Created {formatDateTime(job.createdAt)}</span>
          {job.attemptCount > 1 ? (
            <>
              <span aria-hidden="true">·</span>
              <span>Attempt {job.attemptCount}</span>
            </>
          ) : null}
        </p>
        {job.status === "failed" && job.errorMessage ? (
          <p className="mt-2 text-small text-red-300">{job.errorMessage}</p>
        ) : null}
        {job.cancelRequested && isActive ? (
          <p className="mt-2 text-small text-amber-300">Cancellation requested</p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-end">
        <Badge variant={display.variant}>{display.label}</Badge>
        {canCancel ? <CancelJobButton jobId={job.id} /> : null}
      </div>
    </li>
  );
}
