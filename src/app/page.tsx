import type { ReactNode } from "react";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { requireActiveProfile } from "@/lib/auth";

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
      className="size-4"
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

const quickActions: { label: string; icon: QuickActionIconName }[] = [
  { label: "Generate Image", icon: "image" },
  { label: "Generate Video", icon: "video" },
  { label: "Browse Projects", icon: "projects" },
  { label: "Browse Assets", icon: "assets" },
];

const overviewStats = [
  { label: "Total Generations", value: "128", tone: "text-foreground" },
  { label: "Completed", value: "104", tone: "text-primary-action" },
  { label: "Processing", value: "16", tone: "text-accent" },
  { label: "Failed", value: "8", tone: "text-red-300" },
];

const recentProjects: {
  name: string;
  details: string;
  status: string;
  statusVariant: BadgeVariant;
}[] = [
  {
    name: "Autumn Campaign",
    details: "14 assets · Updated 2h ago",
    status: "In review",
    statusVariant: "warning",
  },
  {
    name: "Product Launch",
    details: "8 assets · Updated yesterday",
    status: "Completed",
    statusVariant: "success",
  },
  {
    name: "Brand Exploration",
    details: "5 assets · Updated 3 days ago",
    status: "Processing",
    statusVariant: "secondary",
  },
];

const recentActivity = [
  {
    title: "Image generation completed",
    project: "Autumn Campaign",
    time: "Today · 10:42",
    tone: "bg-primary-action",
  },
  {
    title: "Project created",
    project: "Product Launch",
    time: "Today · 09:18",
    tone: "bg-accent",
  },
  {
    title: "Review requested",
    project: "Brand Exploration",
    time: "Yesterday · 16:05",
    tone: "bg-secondary",
  },
];

const systemPlaceholders = [
  "AI generation provider",
  "Asset storage",
  "Queue processing",
];

export default async function Home() {
  if (!(await isDevelopmentPreview())) {
    await requireActiveProfile();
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
            Welcome to STO AI Studio
          </h1>
          <p className="mt-2 max-w-2xl text-body text-secondary">
            A sample overview of your creative workspace and its planned tools.
          </p>
        </div>
        <Badge variant="warning" className="w-fit">
          Illustrative demo data
        </Badge>
      </header>

      <div
        role="note"
        className="flex flex-col gap-2 rounded-md border border-border-subtle bg-surface px-4 py-3 sm:flex-row sm:items-center"
      >
        <span className="shrink-0 text-ui font-medium text-accent">
          Demo only
        </span>
        <p className="text-ui text-muted">
          Figures, projects, activity, and system indicators are illustrative;
          no dashboard data is connected to a backend.
        </p>
      </div>

      <section aria-labelledby="quick-actions-title" className="space-y-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2
            id="quick-actions-title"
            className="text-h3 font-semibold text-foreground"
          >
            Quick Actions
          </h2>
          <p className="text-small text-muted">Unavailable until implemented</p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {quickActions.map((action) => (
            <Button
              key={action.label}
              disabled
              leftIcon={<QuickActionIcon name={action.icon} />}
              variant="secondary"
              className="w-full justify-start"
            >
              <span>{action.label}</span>
              <Badge variant="outline" className="ml-auto">
                Soon
              </Badge>
            </Button>
          ))}
        </div>
      </section>

      <section aria-labelledby="overview-title" className="space-y-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2
            id="overview-title"
            className="text-h3 font-semibold text-foreground"
          >
            Overview
          </h2>
          <p className="text-small text-muted">Sample totals</p>
        </div>
        <dl className="grid grid-cols-2 gap-5 lg:grid-cols-4 lg:gap-6">
          {overviewStats.map((stat) => (
            <div
              key={stat.label}
              className="border-l-2 border-border-subtle py-1 pl-4"
            >
              <dt className="text-ui text-muted">{stat.label}</dt>
              <dd className={`mt-1 text-h2 font-semibold ${stat.tone}`}>
                {stat.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="grid gap-8 border-t border-border-subtle pt-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]">
        <section aria-labelledby="recent-projects-title" className="min-w-0">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2
              id="recent-projects-title"
              className="text-h3 font-semibold text-foreground"
            >
              Recent Projects
            </h2>
            <span className="text-small text-muted">Example entries</span>
          </div>
          <ul className="divide-y divide-border-subtle">
            {recentProjects.map((project) => (
              <li
                key={project.name}
                className="flex min-w-0 items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-ui font-medium text-foreground">
                    {project.name}
                  </p>
                  <p className="mt-1 text-small text-muted">
                    {project.details}
                  </p>
                </div>
                <Badge
                  variant={project.statusVariant}
                  className="shrink-0 capitalize"
                >
                  {project.status}
                </Badge>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="recent-activity-title" className="min-w-0">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2
              id="recent-activity-title"
              className="text-h3 font-semibold text-foreground"
            >
              Recent Activity
            </h2>
            <span className="text-small text-muted">Example events</span>
          </div>
          <ul className="divide-y divide-border-subtle">
            {recentActivity.map((activity) => (
              <li
                key={`${activity.title}-${activity.time}`}
                className="flex items-start gap-3 py-3"
              >
                <span
                  aria-hidden="true"
                  className={`mt-1.5 size-2 shrink-0 rounded-full ${activity.tone}`}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-ui font-medium text-foreground">
                    {activity.title}
                  </p>
                  <p className="mt-1 text-small text-muted">
                    {activity.project}
                  </p>
                </div>
                <span className="shrink-0 text-caption text-muted">
                  {activity.time}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section
        aria-labelledby="system-status-title"
        className="space-y-3 border-t border-border-subtle pt-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            id="system-status-title"
            className="text-h3 font-semibold text-foreground"
          >
            System Status
          </h2>
          <Badge variant="outline">Placeholder status</Badge>
        </div>
        <p className="text-ui text-muted">
          No live provider, storage, or queue health checks are connected.
        </p>
        <ul className="grid gap-x-6 sm:grid-cols-3">
          {systemPlaceholders.map((system) => (
            <li
              key={system}
              className="flex items-center justify-between gap-3 border-b border-border-subtle py-3"
            >
              <span className="text-ui text-secondary">{system}</span>
              <Badge variant="secondary">Placeholder</Badge>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
