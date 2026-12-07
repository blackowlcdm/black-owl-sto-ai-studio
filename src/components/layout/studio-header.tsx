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

export function StudioHeader({
  mobileNavigationOpen,
  onMobileNavigationToggle,
  previewMode,
}: StudioHeaderProps) {
  return (
    <header className="flex min-h-16 items-center gap-3 border-b border-accent/35 px-4 py-3 sm:px-6 lg:px-8">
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
      <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-3">
        <p className="text-xs tracking-[0.2em] text-muted uppercase">
          {site.organization}
        </p>
        <p className="text-sm text-foreground">{site.name}</p>
      </div>
      {!previewMode ? (
        <form action={signOutAction} className="ml-auto">
          <Button size="sm" type="submit" variant="ghost">
            Sign out
          </Button>
        </form>
      ) : null}
    </header>
  );
}
