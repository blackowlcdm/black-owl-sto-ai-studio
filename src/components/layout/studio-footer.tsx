export function StudioFooter() {
  return (
    <footer className="flex items-center justify-between gap-4 border-t border-border-subtle px-4 py-4 font-mono text-caption tracking-[0.14em] text-muted uppercase sm:px-6 lg:px-10">
      <p>Black Owl ® Internal use only</p>
      <p>{process.env.NODE_ENV}</p>
    </footer>
  );
}
