"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconButton } from "@/components/ui/button";

type IconName =
  | "dashboard"
  | "generator"
  | "projects"
  | "assets"
  | "prompts"
  | "queue"
  | "review"
  | "team"
  | "usage"
  | "activity"
  | "settings";

type NavigationItem = {
  label: string;
  icon: IconName;
  href?: string;
};

export type ViewerRole = "admin" | "operator" | null;

// Visibility is a convenience only: every page enforces access on the server.
const navigationSections: {
  label: string;
  adminOnly?: boolean;
  items: NavigationItem[];
}[] = [
  {
    label: "Workspace",
    items: [
      { label: "Dashboard", icon: "dashboard", href: "/" },
      { label: "AI Generator", icon: "generator", href: "/generator" },
      { label: "Projects", icon: "projects", href: "/projects" },
      { label: "Asset Library", icon: "assets", href: "/assets" },
      { label: "Prompt Library", icon: "prompts", href: "/prompts" },
      { label: "Queue & History", icon: "queue", href: "/queue" },
      { label: "Usage", icon: "usage", href: "/usage" },
      { label: "Review Studio", icon: "review", href: "/review" },
    ],
  },
  {
    label: "Administration",
    adminOnly: true,
    items: [
      { label: "Team & Users", icon: "team", href: "/team" },
      { label: "Activity Logs", icon: "activity", href: "/activity" },
    ],
  },
  {
    label: "Account",
    items: [
      { label: "Settings", icon: "settings", href: "/settings" },
    ],
  },
];

const iconShapes: Record<IconName, ReactNode> = {
  dashboard: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1" />
    </>
  ),
  generator: (
    <>
      <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" />
      <path d="m19 14 .9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9L19 14Z" />
    </>
  ),
  projects: (
    <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H10l2 2h7.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-10Z" />
  ),
  assets: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9" r="1.5" />
      <path d="m21 15-5-5L5 20" />
    </>
  ),
  prompts: (
    <>
      <path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H20v17H6.5A1.5 1.5 0 0 1 5 18.5v-14Z" />
      <path d="M5 17.5A1.5 1.5 0 0 1 6.5 16H20M9 7h7M9 10h7" />
    </>
  ),
  queue: (
    <>
      <path d="M9 6h11M9 12h11M9 18h11" />
      <path d="m3.5 6 .8.8L6 5M3.5 12l.8.8L6 11M3.5 18l.8.8L6 17" />
    </>
  ),
  review: (
    <>
      <path d="m12 3 7 3v5c0 4.4-2.9 7.8-7 10-4.1-2.2-7-5.6-7-10V6l7-3Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  team: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 20v-1.5A4.5 4.5 0 0 1 8 14h2a4.5 4.5 0 0 1 4.5 4.5V20M16 5.5a3 3 0 0 1 0 5.8M17 14h1a3 3 0 0 1 3 3v3" />
    </>
  ),
  usage: (
    <>
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </>
  ),
  activity: (
    <path d="M3 12h4l3-7 4 14 3-7h4" />
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path strokeLinejoin="round" d="M18.32 10.08L20.79 10.07L20.79 13.93L18.32 13.92L17.82 15.11L19.58 16.85L16.85 19.58L15.11 17.82L13.92 18.32L13.93 20.79L10.07 20.79L10.08 18.32L8.89 17.82L7.15 19.58L4.42 16.85L6.18 15.11L5.68 13.92L3.21 13.93L3.21 10.07L5.68 10.08L6.18 8.89L4.42 7.15L7.15 4.42L8.89 6.18L10.08 5.68L10.07 3.21L13.93 3.21L13.92 5.68L15.11 6.18L16.85 4.42L19.58 7.15L17.82 8.89Z" />
    </>
  ),
};

function NavigationIcon({ name }: { name: IconName }) {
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
      {iconShapes[name]}
    </svg>
  );
}

type StudioSidebarProps = {
  viewerRole: ViewerRole;
  collapsed: boolean;
  mobileOpen: boolean;
  onCollapseToggle: () => void;
  onMobileClose: () => void;
};

export function StudioSidebar({
  viewerRole,
  collapsed,
  mobileOpen,
  onCollapseToggle,
  onMobileClose,
}: StudioSidebarProps) {
  const pathname = usePathname();

  return (
    <>
      {mobileOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-40 bg-background/70 lg:hidden"
          onClick={onMobileClose}
        />
      ) : null}
      <aside
        id="studio-sidebar"
        aria-label="Studio sidebar"
        className={[
          "fixed inset-y-0 left-0 z-50 flex h-dvh flex-col border-r border-border-subtle bg-background transition-[width,transform] duration-200 motion-reduce:transition-none lg:sticky lg:top-0 lg:z-auto lg:visible lg:translate-x-0",
          mobileOpen ? "visible w-[240px] translate-x-0" : "invisible w-[240px] -translate-x-full",
          collapsed ? "lg:w-[72px]" : "lg:w-[240px]",
        ].join(" ")}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-border-subtle px-3">
          <span
            aria-hidden="true"
            className={[
              "pl-3 font-mono text-caption tracking-[0.18em] text-muted uppercase",
              collapsed ? "lg:hidden" : "",
            ].join(" ")}
          >
            Index
          </span>
          <IconButton
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            className="hidden lg:inline-flex"
            icon={
              <svg
                aria-hidden="true"
                className="size-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {collapsed ? (
                  <path d="m9 18 6-6-6-6" />
                ) : (
                  <path d="m15 18-6-6 6-6" />
                )}
              </svg>
            }
            onClick={onCollapseToggle}
            size="sm"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            variant="ghost"
          />
        </div>
        <nav
          aria-label="Primary navigation"
          className="flex-1 space-y-6 overflow-y-auto px-3 py-5"
        >
          {navigationSections
            .filter((section) => !section.adminOnly || viewerRole === "admin")
            .map((section) => (
            <section key={section.label} aria-label={section.label}>
              <h2
                className={[
                  "mb-2 px-3 font-mono text-[10px] tracking-[0.2em] text-muted uppercase",
                  collapsed ? "lg:sr-only" : "",
                ].join(" ")}
              >
                {section.label}
              </h2>
              <ul className="space-y-1">
                {section.items.map((item) => {
                  const isActive =
                    item.href === "/"
                      ? pathname === "/"
                      : item.href
                        ? pathname === item.href ||
                          pathname.startsWith(`${item.href}/`)
                        : false;
                  const itemClasses = [
                    "group relative flex min-h-9 w-full items-center gap-3 rounded-sm px-3 text-left text-ui transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
                    isActive
                      ? "bg-surface-elevated text-foreground"
                      : item.href
                        ? "text-secondary hover:bg-surface hover:text-foreground"
                        : "cursor-not-allowed text-muted",
                    collapsed ? "lg:justify-center lg:px-0" : "",
                  ]
                    .filter(Boolean)
                    .join(" ");

                  return (
                    <li key={item.label}>
                      {item.href ? (
                        <Link
                          href={item.href}
                          aria-current={isActive ? "page" : undefined}
                          aria-label={collapsed ? item.label : undefined}
                          title={collapsed ? item.label : undefined}
                          className={itemClasses}
                          onClick={onMobileClose}
                        >
                          {isActive ? (
                            <span
                              aria-hidden="true"
                              className="absolute inset-y-2 left-0 w-0.5 bg-primary-action"
                            />
                          ) : null}
                          <NavigationIcon name={item.icon} />
                          <span className={collapsed ? "lg:sr-only" : ""}>
                            {item.label}
                          </span>
                        </Link>
                      ) : (
                        <button
                          type="button"
                          disabled
                          aria-label={
                            collapsed
                              ? `${item.label}, coming soon`
                              : undefined
                          }
                          title={`${item.label} — coming soon`}
                          className={itemClasses}
                        >
                          <NavigationIcon name={item.icon} />
                          <span className={collapsed ? "lg:sr-only" : ""}>
                            {item.label}
                          </span>
                          <span
                            aria-hidden="true"
                            className={[
                              "ml-auto text-[10px] text-muted",
                              collapsed ? "lg:hidden" : "",
                            ].join(" ")}
                          >
                            Soon
                          </span>
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </nav>
      </aside>
    </>
  );
}
