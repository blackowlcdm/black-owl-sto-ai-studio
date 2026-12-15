import { pageMainClass } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";

export function PageLoading({ rows = 6 }: { rows?: number }) {
  return (
    <main className={pageMainClass} aria-busy="true" aria-label="Loading">
      <div className="space-y-3 border-b border-border-subtle pb-6">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="space-y-3">
        {Array.from({ length: rows }, (_, index) => (
          <Skeleton key={index} className="h-14 w-full" radius="md" />
        ))}
      </div>
    </main>
  );
}
