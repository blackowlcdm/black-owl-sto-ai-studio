import Link from "next/link";

import {
  AdminAccessRequired,
  PreviewUnavailable,
} from "@/components/layout/access-states";
import {
  PageHeader,
  pageMainClass,
  secondaryLinkClass,
} from "@/components/layout/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { AUDIT_PAGE_SIZE, loadAuditEvents } from "@/lib/admin-data";
import { requireActiveProfile } from "@/lib/auth";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { formatDateTime } from "@/lib/job-status";
import {
  describeAuditEvent,
  shortUserLabel,
} from "@/lib/workspace-insights-core";

export const metadata = { title: "Activity Logs" };

export default async function ActivityPage() {
  const header = (
    <PageHeader
      eyebrow="Administration"
      title="Activity Logs"
      description="Append-only record of account changes: provisioning, role changes, activation, and disabling."
    />
  );

  if (await isDevelopmentPreview()) {
    return (
      <main id="main" className={pageMainClass}>
        {header}
        <PreviewUnavailable subject="Activity Logs" />
      </main>
    );
  }

  const profile = await requireActiveProfile();
  if (profile.role !== "admin") {
    return (
      <main id="main" className={pageMainClass}>
        {header}
        <AdminAccessRequired />
      </main>
    );
  }

  let result: Awaited<ReturnType<typeof loadAuditEvents>> | null = null;
  try {
    result = await loadAuditEvents(profile);
  } catch {
    result = null;
  }

  const nameFor = (userId: string | null) => {
    if (!userId) return "System";
    if (userId === profile.userId) return "You";
    return result?.names.get(userId) ?? shortUserLabel(userId);
  };

  return (
    <main id="main" className={pageMainClass}>
      {header}
      <p className="text-small text-muted">
        Generation activity is in{" "}
        <Link className="text-secondary underline underline-offset-4 hover:text-foreground" href="/queue?view=history">
          Queue &amp; History
        </Link>
        .
      </p>

      {result === null ? (
        <ErrorState
          title="Activity logs could not be loaded"
          description="Audit data is unavailable. Confirm the server key is configured, then try again."
          retryAction={
            <Link className={secondaryLinkClass} href="/activity">
              Try again
            </Link>
          }
        />
      ) : result.events.length === 0 ? (
        <EmptyState
          className="min-h-56 rounded-md border border-border-subtle bg-surface"
          title="No account activity recorded"
          description="Events appear when profiles are provisioned or changed."
        />
      ) : (
        <section aria-label="Account events">
          <ol className="divide-y divide-border-subtle rounded-md border border-border-subtle bg-surface">
            {result.events.map((event) => {
              const view = describeAuditEvent(event, nameFor);
              return (
                <li key={view.id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-ui font-medium text-foreground">
                      {view.label}
                      <span className="font-normal text-secondary"> · {view.target}</span>
                    </p>
                    <p className="mt-1 text-small text-muted">
                      By {view.actor}
                      {view.summary ? ` · ${view.summary}` : ""}
                    </p>
                  </div>
                  <time className="shrink-0 text-small text-muted" dateTime={view.createdAt}>
                    {formatDateTime(view.createdAt)}
                  </time>
                </li>
              );
            })}
          </ol>
          {result.events.length >= AUDIT_PAGE_SIZE ? (
            <p className="mt-3 text-small text-muted">
              Showing the {AUDIT_PAGE_SIZE} most recent events.
            </p>
          ) : null}
        </section>
      )}
    </main>
  );
}
