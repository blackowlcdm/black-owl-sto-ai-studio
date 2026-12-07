"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import {
  archiveProjectAction,
  restoreProjectAction,
} from "@/app/projects/actions";

export function ProjectLifecycleForm({
  projectId,
  archived,
  previewMode = false,
}: {
  projectId: string;
  archived: boolean;
  previewMode?: boolean;
}) {
  const action = archived
    ? restoreProjectAction.bind(null, projectId)
    : archiveProjectAction.bind(null, projectId);
  const [state, formAction, isPending] = useActionState(action, { error: "" });

  return (
    <form action={formAction} className="space-y-2">
      <Button
        disabled={isPending || previewMode}
        isLoading={isPending}
        size="sm"
        type="submit"
        variant={archived ? "outline" : "destructive"}
      >
        {isPending
          ? archived
            ? "Restoring..."
            : "Archiving..."
          : previewMode
            ? "Disabled in preview"
            : archived
              ? "Restore project"
              : "Archive project"}
      </Button>
      {state.error ? (
        <p className="max-w-xs text-small text-red-300" role="alert">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
