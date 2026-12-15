import Link from "next/link";

import {
  PageHeader,
  pageMainClass,
  secondaryLinkClass,
} from "@/components/layout/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { loadProfileNames } from "@/lib/admin-data";
import { requireActiveProfile } from "@/lib/auth";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { createClient } from "@/lib/supabase/server";
import {
  loadUsageRows,
  shortUserLabel,
  summarizeUsage,
  type UsageBreakdown,
  type UsageSummary,
} from "@/lib/workspace-insights-core";

export const metadata = { title: "Usage" };

const percent = new Intl.NumberFormat("en", {
  style: "percent",
  maximumFractionDigits: 1,
});
const dayLabel = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export default async function UsagePage() {
  if (await isDevelopmentPreview()) {
    return (
      <main id="main" className={pageMainClass}>
        <UsageHeader />
        <EmptyState
          className="min-h-56 rounded-md border border-border-subtle bg-surface"
          title="Usage is not available in Development Preview"
          description="Usage is calculated from real generation jobs. Sign in with a workspace account to see it."
        />
      </main>
    );
  }

  const supabase = await createClient();
  const profile = await requireActiveProfile(supabase);
  const isAdmin = profile.role === "admin";
  const now = new Date();
  let summary: UsageSummary | null = null;

  try {
    const [{ rows, truncated }, names] = await Promise.all([
      loadUsageRows(supabase, profile, now),
      isAdmin ? loadProfileNames(profile) : Promise.resolve(new Map<string, string>()),
    ]);
    summary = summarizeUsage(rows, now, {
      truncated,
      userLabel: (userId) =>
        userId === profile.userId
          ? `${names.get(userId) ?? "You"} (you)`
          : (names.get(userId) ?? shortUserLabel(userId)),
    });
  } catch {
    summary = null;
  }

  return (
    <main id="main" className={pageMainClass}>
      <UsageHeader isAdmin={isAdmin} />

      {summary === null ? (
        <ErrorState
          title="Usage could not be loaded"
          description="Generation data is unavailable right now. Try again in a moment."
          retryAction={
            <Link className={secondaryLinkClass} href="/usage">
              Try again
            </Link>
          }
        />
      ) : summary.total === 0 ? (
        <EmptyState
          className="min-h-56 rounded-md border border-border-subtle bg-surface"
          title={`No generations in the last ${summary.windowDays} days`}
          description="Usage figures appear once generation jobs are created."
          action={
            <Link className={secondaryLinkClass} href="/generator">
              Open Generator
            </Link>
          }
        />
      ) : (
        <UsageBody summary={summary} showUsers={isAdmin} />
      )}
    </main>
  );
}

function UsageHeader({ isAdmin = false }: { isAdmin?: boolean }) {
  return (
    <PageHeader
      eyebrow="Workspace"
      title="Usage"
      description={
        <>
          Generation volume for the last 30 days (UTC){isAdmin ? " across the workspace" : " for your account"}.
          Provider costs are not shown because model pricing has not been verified.
        </>
      }
    />
  );
}

function UsageBody({
  summary,
  showUsers,
}: {
  summary: UsageSummary;
  showUsers: boolean;
}) {
  const stats = [
    { label: "Jobs", value: String(summary.total), tone: "text-foreground" },
    { label: "Completed", value: String(summary.completed), tone: "text-primary-action" },
    { label: "Failed", value: String(summary.failed), tone: "text-red-300" },
    {
      label: "Success rate",
      value: summary.successRate === null ? "—" : percent.format(summary.successRate),
      tone: "text-accent",
    },
  ];
  const busiestDays = summary.daily.filter((day) => day.total > 0).reverse();

  return (
    <>
      {summary.truncated ? (
        <p role="note" className="rounded-md border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-ui text-amber-300">
          Figures are based on the most recent jobs only; the 30-day volume exceeded the reporting limit.
        </p>
      ) : null}

      <section aria-labelledby="usage-totals-title" className="space-y-4">
        <h2 id="usage-totals-title" className="text-h3 font-semibold text-foreground">
          Totals
        </h2>
        <dl className="grid grid-cols-2 gap-5 lg:grid-cols-4 lg:gap-6">
          {stats.map((stat) => (
            <div key={stat.label} className="border-l-2 border-border-subtle py-1 pl-4">
              <dt className="text-ui text-muted">{stat.label}</dt>
              <dd className={`mt-1 text-h2 font-semibold tabular-nums ${stat.tone}`}>
                {stat.value}
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-small text-muted">
          Success rate counts completed and failed jobs only. {summary.active} in progress and{" "}
          {summary.cancelled} cancelled are excluded.
        </p>
      </section>

      <div className="grid gap-8 border-t border-border-subtle pt-6 xl:grid-cols-2">
        <BreakdownTable title="By model" firstColumn="Model" rows={summary.byModel} />
        {showUsers ? (
          <BreakdownTable title="By team member" firstColumn="Member" rows={summary.byUser} />
        ) : null}
      </div>

      <section aria-labelledby="usage-daily-title" className="space-y-3 border-t border-border-subtle pt-6">
        <h2 id="usage-daily-title" className="text-h3 font-semibold text-foreground">
          Daily volume
        </h2>
        <p className="text-small text-muted">Days with at least one job, newest first.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-ui">
            <thead className="text-small text-muted">
              <tr className="border-b border-border-subtle">
                <th scope="col" className="py-2 pr-4 font-medium">Day</th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">Jobs</th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">Completed</th>
                <th scope="col" className="py-2 text-right font-medium">Failed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {busiestDays.map((day) => (
                <tr key={day.date}>
                  <th scope="row" className="py-2 pr-4 font-normal text-foreground">
                    {dayLabel.format(new Date(`${day.date}T00:00:00Z`))}
                  </th>
                  <td className="py-2 pr-4 text-right tabular-nums text-foreground">{day.total}</td>
                  <td className="py-2 pr-4 text-right tabular-nums text-secondary">{day.completed}</td>
                  <td className="py-2 text-right tabular-nums text-secondary">{day.failed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function BreakdownTable({
  title,
  firstColumn,
  rows,
}: {
  title: string;
  firstColumn: string;
  rows: UsageBreakdown[];
}) {
  const id = `usage-${title.toLowerCase().replace(/\s+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="min-w-0 space-y-3">
      <h2 id={id} className="text-h3 font-semibold text-foreground">
        {title}
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[360px] table-fixed text-left text-ui">
          <thead className="text-small text-muted">
            <tr className="border-b border-border-subtle">
              <th scope="col" className="w-1/2 py-2 pr-4 font-medium">{firstColumn}</th>
              <th scope="col" className="py-2 pr-4 text-right font-medium">Jobs</th>
              <th scope="col" className="py-2 pr-4 text-right font-medium">Completed</th>
              <th scope="col" className="py-2 text-right font-medium">Failed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" className="max-w-0 truncate py-2 pr-4 font-normal text-foreground" title={row.label}>
                  {row.label}
                </th>
                <td className="py-2 pr-4 text-right tabular-nums text-foreground">{row.total}</td>
                <td className="py-2 pr-4 text-right tabular-nums text-secondary">{row.completed}</td>
                <td className="py-2 text-right tabular-nums text-secondary">{row.failed}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
