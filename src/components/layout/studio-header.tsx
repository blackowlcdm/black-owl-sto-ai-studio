import { site } from "@/lib/site";

export function StudioHeader() {
  return (
    <header className="border-b border-accent/35 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-3">
        <p className="text-xs tracking-[0.2em] text-muted uppercase">
          {site.organization}
        </p>
        <p className="text-sm text-foreground">{site.name}</p>
      </div>
    </header>
  );
}
