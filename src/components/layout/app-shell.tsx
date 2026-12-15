"use client";

import type { ReactNode } from "react";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { SkipLink } from "@/components/layout/skip-link";
import {
  StudioSidebar,
  type ViewerRole,
} from "@/components/layout/studio-sidebar";
import { StudioFooter } from "@/components/layout/studio-footer";
import { StudioHeader } from "@/components/layout/studio-header";
import { Button } from "@/components/ui/button";
import { exitDevelopmentPreviewAction } from "@/app/actions";

export function AppShell({
  children,
  previewMode,
  viewerRole,
}: {
  children: ReactNode;
  previewMode: boolean;
  viewerRole: ViewerRole;
}) {
  const pathname = usePathname();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);

  if (pathname === "/login" && !previewMode) {
    return <>{children}</>;
  }

  return (
    <>
      {previewMode ? (
        <aside
          aria-label="Development preview mode"
          className="sticky top-0 z-50 flex flex-col gap-2 border-b border-accent bg-[#302719] px-4 py-3 text-[#F2F3EF] sm:flex-row sm:items-center sm:justify-between sm:px-6"
          role="note"
        >
          <div className="text-small">
            <p>
              <strong className="font-semibold tracking-wide text-[#E8C98F]">
                DEVELOPMENT PREVIEW
              </strong>
              {" "}
              — Mock data. Authentication and AI generation are disabled.
            </p>
            <p className="text-[#D3C4A7]">
              Sample profile: Maya Chen (Operator)
            </p>
          </div>
          <form action={exitDevelopmentPreviewAction} className="shrink-0">
            <Button size="sm" type="submit" variant="outline">
              Exit Preview
            </Button>
          </form>
        </aside>
      ) : null}
      {pathname === "/login" ? (
        children
      ) : (
        <div
          className="flex min-h-dvh bg-background text-foreground"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setMobileNavigationOpen(false);
            }
          }}
        >
          <SkipLink />
          <StudioSidebar
            viewerRole={viewerRole}
            collapsed={sidebarCollapsed}
            mobileOpen={mobileNavigationOpen}
            onCollapseToggle={() =>
              setSidebarCollapsed((collapsed) => !collapsed)
            }
            onMobileClose={() => setMobileNavigationOpen(false)}
          />
          <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
            <StudioHeader
              mobileNavigationOpen={mobileNavigationOpen}
              onMobileNavigationToggle={() =>
                setMobileNavigationOpen((open) => !open)
              }
              previewMode={previewMode}
            />
            {children}
            <StudioFooter />
          </div>
        </div>
      )}
    </>
  );
}
