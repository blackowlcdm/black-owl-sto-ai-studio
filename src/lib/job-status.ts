import type { BadgeVariant } from "@/components/ui/badge";
import type { GenerationJobStatus } from "@/lib/supabase/database.types";

export const JOB_STATUS_DISPLAY: Record<
  GenerationJobStatus,
  { label: string; variant: BadgeVariant; dot: string }
> = {
  queued: { label: "Queued", variant: "secondary", dot: "bg-secondary" },
  processing: { label: "Processing", variant: "warning", dot: "bg-accent" },
  submitted: { label: "Submitted", variant: "warning", dot: "bg-accent" },
  completed: { label: "Completed", variant: "success", dot: "bg-primary-action" },
  failed: { label: "Failed", variant: "destructive", dot: "bg-red-400" },
  cancelled: { label: "Cancelled", variant: "outline", dot: "bg-muted" },
};

export function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
