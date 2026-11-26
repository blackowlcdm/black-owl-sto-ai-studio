export function SkipLink() {
  return (
    <a
      href="#main"
      className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:border focus:border-border focus:bg-surface-elevated focus:px-4 focus:py-3 focus:text-sm focus:text-foreground"
    >
      Skip to main content
    </a>
  );
}
