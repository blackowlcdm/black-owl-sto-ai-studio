export function StudioFooter() {
  return (
    <footer className="border-t border-border-subtle px-4 py-3 sm:px-6 lg:px-8">
      <p className="text-xs text-muted">
        Internal use only
        <span className="mx-2 text-border" aria-hidden="true">
          ·
        </span>
        {process.env.NODE_ENV}
      </p>
    </footer>
  );
}
