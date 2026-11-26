import type { ReactNode } from "react";
import { SkipLink } from "@/components/layout/skip-link";
import { StudioFooter } from "@/components/layout/studio-footer";
import { StudioHeader } from "@/components/layout/studio-header";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <SkipLink />
      <StudioHeader />
      {children}
      <StudioFooter />
    </div>
  );
}
