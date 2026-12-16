"use client";

import { useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";

import { site } from "@/lib/site";
import { Button, IconButton } from "@/components/ui/button";
import { signOutAction } from "@/app/actions";

type StudioHeaderProps = {
  mobileNavigationOpen: boolean;
  onMobileNavigationToggle: () => void;
  previewMode: boolean;
};

function NavigationMenuIcon({ isOpen }: { isOpen: boolean }) {
  return (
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
      {isOpen ? (
        <path d="m6 6 12 12M18 6 6 18" />
      ) : (
        <path d="M4 6h16M4 12h16M4 18h16" />
      )}
    </svg>
  );
}

function subscribeToMinute(callback: () => void) {
  const timer = window.setInterval(callback, 15_000);
  return () => window.clearInterval(timer);
}

/** Studio clock in Western Indonesia Time; empty during server render. */
function StudioClock() {
  const time = useSyncExternalStore(
    subscribeToMinute,
    () => new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta",
    }).format(new Date()),
    () => "",
  );
  if (!time) return null;
  return (
    <p className="hidden font-mono text-caption tracking-[0.14em] text-muted uppercase sm:block">
      Jakarta <span className="text-foreground tabular-nums">{time}</span> WIB
    </p>
  );
}

export function StudioHeader({
  mobileNavigationOpen,
  onMobileNavigationToggle,
  previewMode,
}: StudioHeaderProps) {
  return (
    <header className="sticky top-0 z-30 flex min-h-14 items-center gap-4 border-b border-border-subtle bg-background/90 px-4 py-2 backdrop-blur-sm sm:px-6 lg:px-10">
      <IconButton
        aria-label={
          mobileNavigationOpen ? "Close navigation" : "Open navigation"
        }
        aria-expanded={mobileNavigationOpen}
        aria-controls="studio-sidebar"
        className="lg:hidden"
        icon={<NavigationMenuIcon isOpen={mobileNavigationOpen} />}
        onClick={onMobileNavigationToggle}
        size="md"
        variant="ghost"
      />
      <Link
        className="flex min-w-0 items-center gap-3 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus-ring"
        href="/"
      >
        <Image
          alt={site.organization}
          className="h-11 w-auto shrink-0"
          height={160}
          priority
          src="/brand/black-owl-wordmark.png"
          width={430}
        />
        <span aria-hidden="true" className="hidden text-primary-action sm:inline">●</span>
        <span className="hidden truncate font-mono sm:inline text-caption tracking-[0.14em] text-muted uppercase">{site.name}</span>
      </Link>
      <div className="ml-auto flex items-center gap-4">
        <StudioClock />
      </div>
      {!previewMode ? (
        <form action={signOutAction}>
          <Button size="sm" type="submit" variant="ghost">
            Sign out
          </Button>
        </form>
      ) : null}
    </header>
  );
}
