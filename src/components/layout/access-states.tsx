import Link from "next/link";

import { secondaryLinkClass } from "@/components/layout/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";

export function AdminAccessRequired() {
  return (
    <ErrorState
      title="Administrator access required"
      description="This page is available to workspace administrators only."
      retryAction={
        <Link className={secondaryLinkClass} href="/">
          Back to Dashboard
        </Link>
      }
    />
  );
}

export function PreviewUnavailable({ subject }: { subject: string }) {
  return (
    <EmptyState
      className="min-h-56 rounded-md border border-border-subtle bg-surface"
      title={`${subject} is not available in Development Preview`}
      description="This page reads real workspace data. Sign in with a workspace account to use it."
    />
  );
}
