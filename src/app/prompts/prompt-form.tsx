"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  createPromptAction,
  updatePromptAction,
} from "@/app/prompts/actions";
import { PROMPT_CATEGORIES } from "@/lib/prompts";
import type {
  PromptTemplateRow,
  PromptType,
} from "@/lib/supabase/database.types";

function workflowValue(prompt: PromptTemplateRow | undefined, key: string) {
  const value = prompt?.workflow_settings[key];
  return typeof value === "string" ? value : "";
}

export function PromptForm({
  prompt,
  previewMode = false,
}: {
  prompt?: PromptTemplateRow;
  previewMode?: boolean;
}) {
  const action = prompt
    ? updatePromptAction.bind(null, prompt.id)
    : createPromptAction;
  const [state, formAction, isPending] = useActionState(action, { error: "" });
  const [promptType, setPromptType] = useState<PromptType>(
    prompt?.prompt_type ?? "image",
  );

  return (
    <form action={formAction} className="max-w-3xl space-y-6">
      {previewMode ? (
        <p
          className="rounded-md border border-accent/30 bg-accent/5 px-4 py-3 text-ui text-secondary"
          role="note"
        >
          This form is for preview only. Prompt changes cannot be saved here.
        </p>
      ) : null}

      <div className="space-y-2">
        <label
          className="block text-ui font-medium text-secondary"
          htmlFor="prompt-type"
        >
          Prompt type
        </label>
        <select
          className="h-10 w-full max-w-sm rounded-md border border-border bg-surface px-3 text-body text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          disabled={isPending}
          id="prompt-type"
          name="prompt_type"
          onChange={(event) =>
            setPromptType(event.target.value === "video" ? "video" : "image")
          }
          value={promptType}
        >
          <option value="image">Image prompt</option>
          <option value="video">Video / motion prompt</option>
        </select>
        <p className="text-small text-muted">
          Image prompts can be used in the current image generator. Video prompts
          save motion direction and production notes for future Image-to-Video workflows.
        </p>
      </div>

      <div className="space-y-2">
        <label
          className="block text-ui font-medium text-secondary"
          htmlFor="prompt-title"
        >
          Prompt title
        </label>
        <Input
          autoComplete="off"
          autoFocus
          className="h-11"
          defaultValue={prompt?.title ?? ""}
          disabled={isPending}
          id="prompt-title"
          maxLength={120}
          name="title"
          placeholder="e.g. Amber skincare editorial"
          required
        />
      </div>

      <div className="space-y-2">
        <label
          className="block text-ui font-medium text-secondary"
          htmlFor="prompt-content"
        >
          Main prompt
        </label>
        <Textarea
          className="min-h-48"
          defaultValue={prompt?.prompt ?? ""}
          disabled={isPending}
          id="prompt-content"
          maxLength={4000}
          name="prompt"
          placeholder="Describe the visual idea, source frame, or intended scene and action..."
          required
        />
        <p className="text-small text-muted">
          Required. Keep the prompt to 4000 characters or fewer.
        </p>
      </div>

      {promptType === "video" ? (
        <section className="space-y-5 rounded-md border border-border-subtle bg-surface p-5">
          <div>
            <h2 className="text-h3 font-semibold text-foreground">
              Video / motion direction
            </h2>
            <p className="mt-1 text-small text-muted">
              Saved as prompt metadata only. Video generation is not implemented.
            </p>
          </div>
          <div className="space-y-2">
            <label
              className="block text-ui font-medium text-secondary"
              htmlFor="prompt-motion-direction"
            >
              Motion direction
            </label>
            <Textarea
              className="min-h-24"
              defaultValue={workflowValue(prompt, "motionDirection")}
              disabled={isPending}
              id="prompt-motion-direction"
              maxLength={1200}
              name="motion_direction"
              placeholder="Describe what moves and how it should change over time."
            />
          </div>
          <div className="space-y-2">
            <label
              className="block text-ui font-medium text-secondary"
              htmlFor="prompt-camera-movement"
            >
              Camera movement
            </label>
            <Input
              defaultValue={workflowValue(prompt, "cameraMovement")}
              disabled={isPending}
              id="prompt-camera-movement"
              maxLength={300}
              name="camera_movement"
              placeholder="e.g. locked camera, slow dolly forward"
            />
          </div>
          <div className="space-y-2">
            <label
              className="block text-ui font-medium text-secondary"
              htmlFor="prompt-loop-instructions"
            >
              Loop instructions
            </label>
            <Textarea
              className="min-h-24"
              defaultValue={workflowValue(prompt, "loopInstructions")}
              disabled={isPending}
              id="prompt-loop-instructions"
              maxLength={1200}
              name="loop_instructions"
              placeholder="Describe how motion should return to a seamless loop, if needed."
            />
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-2">
              <label
                className="block text-ui font-medium text-secondary"
                htmlFor="prompt-duration"
              >
                Duration / timing{" "}
                <span className="font-normal text-muted">(optional)</span>
              </label>
              <Input
                defaultValue={workflowValue(prompt, "duration")}
                disabled={isPending}
                id="prompt-duration"
                maxLength={80}
                name="duration"
                placeholder="e.g. 8 seconds, slow and continuous"
              />
            </div>
            <div className="space-y-2">
              <label
                className="block text-ui font-medium text-secondary"
                htmlFor="prompt-aspect-ratio"
              >
                Aspect ratio{" "}
                <span className="font-normal text-muted">(optional)</span>
              </label>
              <Input
                defaultValue={workflowValue(prompt, "aspectRatio")}
                disabled={isPending}
                id="prompt-aspect-ratio"
                maxLength={32}
                name="aspect_ratio"
                placeholder="e.g. 16:9"
              />
            </div>
          </div>
        </section>
      ) : null}

      <div className="space-y-2">
        <label
          className="block text-ui font-medium text-secondary"
          htmlFor="prompt-negative"
        >
          Negative prompt{" "}
          <span className="font-normal text-muted">(optional)</span>
        </label>
        <Textarea
          className="min-h-24"
          defaultValue={prompt?.negative_prompt ?? ""}
          disabled={isPending}
          id="prompt-negative"
          maxLength={2000}
          name="negative_prompt"
          placeholder="Elements or qualities to avoid"
        />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <label
            className="block text-ui font-medium text-secondary"
            htmlFor="prompt-category"
          >
            Category
          </label>
          <select
            className="h-10 w-full rounded-md border border-border bg-surface px-3 text-body text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            defaultValue={prompt?.category ?? PROMPT_CATEGORIES[0]}
            disabled={isPending}
            id="prompt-category"
            name="category"
          >
            {PROMPT_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <label
            className="block text-ui font-medium text-secondary"
            htmlFor="prompt-tags"
          >
            Tags{" "}
            <span className="font-normal text-muted">(optional)</span>
          </label>
          <Input
            defaultValue={prompt?.tags.join(", ") ?? ""}
            disabled={isPending}
            id="prompt-tags"
            maxLength={400}
            name="tags"
            placeholder="editorial, autumn, skincare"
          />
          <p className="text-small text-muted">
            Separate tags with commas. Up to 12 tags.
          </p>
        </div>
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

      <div className="flex flex-wrap gap-3 border-t border-border-subtle pt-5">
        <Button
          disabled={isPending || previewMode}
          isLoading={isPending}
          type="submit"
        >
          {isPending
            ? prompt
              ? "Saving..."
              : "Creating..."
            : previewMode
              ? "Saving disabled"
              : prompt
                ? "Save changes"
                : "Create prompt"}
        </Button>
        <Link
          className="inline-flex h-9 items-center justify-center rounded-md border border-border px-4 text-ui font-medium text-secondary transition-colors hover:bg-surface-elevated hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          href={prompt ? `/prompts/${prompt.id}` : "/prompts"}
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
