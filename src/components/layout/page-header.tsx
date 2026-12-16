import type { ReactNode } from "react";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="grid gap-6 border-b border-border pb-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
      <div className="min-w-0">
        <p className="flex items-center gap-3 font-mono text-caption tracking-[0.18em] text-muted uppercase">
          <span aria-hidden="true" className="inline-block h-px w-8 bg-primary-action" />
          {eyebrow}
        </p>
        <h1 className="mt-5 text-h1 text-foreground">{title}</h1>
        {description ? (
          <p className="mt-4 max-w-xl text-body font-light text-secondary">{description}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  );
}

export const pageMainClass =
  "mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10 lg:px-10";

export const focusRingClass =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring";

export const secondaryLinkClass = `inline-flex h-9 items-center justify-center rounded-md border border-border px-4 text-ui font-medium text-foreground transition-colors hover:border-foreground/40 hover:bg-surface-elevated ${focusRingClass}`;
