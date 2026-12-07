"use client";

import Link from "next/link";
import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { ProjectRow } from "@/lib/supabase/database.types";
import {
  createProjectAction,
  updateProjectAction,
} from "@/app/projects/actions";

export function ProjectForm({
  project,
  previewMode = false,
}: {
  project?: ProjectRow;
  previewMode?: boolean;
}) {
  const action = project
    ? updateProjectAction.bind(null, project.id)
    : createProjectAction;
  const [state, formAction, isPending] = useActionState(action, { error: "" });

  return (
    <form action={formAction} className="max-w-2xl space-y-6">
      {previewMode ? (
        <p
          className="rounded-md border border-accent/30 bg-accent/5 px-4 py-3 text-ui text-secondary"
          role="note"
        >
          Project persistence is disabled in development preview.
        </p>
      ) : null}
      <div className="space-y-2">
        <label
          htmlFor="project-name"
          className="block text-ui font-medium text-secondary"
        >
          Project name
        </label>
        <Input
          autoComplete="off"
          autoFocus
          className="h-11"
          disabled={isPending || previewMode}
          id="project-name"
          maxLength={120}
          name="name"
          required
          defaultValue={project?.name ?? ""}
        />
      </div>

      <div className="space-y-2">
        <label
          htmlFor="project-description"
          className="block text-ui font-medium text-secondary"
        >
          Description <span className="font-normal text-muted">(optional)</span>
        </label>
        <Textarea
          disabled={isPending || previewMode}
          id="project-description"
          maxLength={2000}
          name="description"
          placeholder="What is this project about?"
          rows={5}
          defaultValue={project?.description ?? ""}
        />
        <p className="text-small text-muted">
          Up to 2000 characters.
        </p>
      </div>

      {state.error ? (
        <p
          aria-live="polite"
          className="rounded-md border border-red-400/30 bg-red-400/5 px-3 py-2 text-ui text-red-300"
          role="alert"
        >
          {state.error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Button
          disabled={isPending || previewMode}
          isLoading={isPending}
          type="submit"
        >
          {isPending
            ? project
              ? "Saving..."
              : "Creating..."
            : previewMode
              ? "Persistence disabled"
              : project
                ? "Save changes"
                : "Create project"}
        </Button>
        <Link
          className="inline-flex h-9 items-center justify-center rounded-md border border-border px-4 text-ui font-medium text-secondary transition-colors hover:bg-surface-elevated hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          href={project ? `/projects/${project.id}` : "/projects"}
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
