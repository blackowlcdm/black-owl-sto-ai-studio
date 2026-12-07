import Link from "next/link";
import { notFound } from "next/navigation";

import { PromptDeleteButton, PromptFavoriteButton } from "@/app/prompts/prompt-action-buttons";
import { CopyPromptButton } from "@/app/assets/copy-prompt-button";
import { Badge } from "@/components/ui/badge";
import { ErrorState } from "@/components/ui/error-state";
import { isDevelopmentPreview } from "@/lib/development-preview";
import {
  PREVIEW_PROFILE,
  PREVIEW_PROMPT_CREATOR_LABELS,
  PREVIEW_PROMPTS,
} from "@/lib/development-preview-data";
import { requireActiveProfile } from "@/lib/auth";
import { isUuid, type PromptLibraryItem } from "@/lib/prompts";
import { createClient } from "@/lib/supabase/server";

type PromptDetailPageProps = {
  params: Promise<{ promptId: string }>;
  searchParams: Promise<{ notice?: string }>;
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function formatSettingLabel(key: string) {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/^./, (character) => character.toLocaleUpperCase());
}

function formatSettingValue(value: unknown) {
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }
  return JSON.stringify(value);
}

export default async function PromptDetailPage({
  params,
  searchParams,
}: PromptDetailPageProps) {
  const [{ promptId }, query] = await Promise.all([params, searchParams]);
  const previewMode = await isDevelopmentPreview();
  let prompt: PromptLibraryItem;
  let isFavorite = false;

  if (previewMode) {
    const sample = PREVIEW_PROMPTS.find((item) => item.id === promptId);
    if (!sample) {
      notFound();
    }
    prompt = {
      ...sample,
      creatorLabel:
        PREVIEW_PROMPT_CREATOR_LABELS[sample.created_by] ?? "Workspace member",
      canEdit: sample.created_by === PREVIEW_PROFILE.id,
    };
    isFavorite = [
      PREVIEW_PROMPTS[0].id,
      PREVIEW_PROMPTS[3].id,
      PREVIEW_PROMPTS[7].id,
      PREVIEW_PROMPTS[8].id,
    ].includes(sample.id);
  } else {
    if (!isUuid(promptId)) {
      notFound();
    }

    const supabase = await createClient();
    const { userId, role } = await requireActiveProfile(supabase);
    const { data: row, error } = await supabase
      .from("prompt_templates")
      .select("*")
      .eq("id", promptId)
      .maybeSingle();

    if (error) {
      console.error("Prompt details could not be loaded.", error.code);
      return (
        <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <ErrorState
            title="Prompt unavailable"
            description="Prompt details could not be loaded. Confirm the Prompt Library migration is applied and try again."
          />
        </main>
      );
    }
    if (!row) {
      notFound();
    }

    const { data: favorite, error: favoriteError } = await supabase
      .from("prompt_template_favorites")
      .select("prompt_id")
      .eq("user_id", userId)
      .eq("prompt_id", promptId)
      .maybeSingle();
    if (favoriteError) {
      console.error("Prompt favorite state could not be loaded.", favoriteError.code);
      return (
        <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <ErrorState
            title="Prompt unavailable"
            description="The prompt was found, but its favorite state could not be loaded."
          />
        </main>
      );
    }

    prompt = {
      ...row,
      creatorLabel:
        row.created_by === userId
          ? "You"
          : `Member ${row.created_by.slice(0, 8)}`,
      canEdit: role === "admin" || row.created_by === userId,
    };
    isFavorite = Boolean(favorite);
  }

  const notice =
    query.notice === "created"
      ? "Prompt created."
      : query.notice === "updated"
        ? "Prompt changes saved."
        : "";

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <header className="border-b border-border-subtle pb-6">
        <Link
          className="text-small font-medium text-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          href="/prompts"
        >
          ← Prompt Library
        </Link>
        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap gap-2">
              <Badge variant="secondary">{prompt.category}</Badge>
              <Badge variant="outline">
                {prompt.prompt_type === "video" ? "Video / motion prompt" : "Image prompt"}
              </Badge>
            </div>
            <h1 className="break-words text-h1 font-semibold text-foreground">
              {prompt.title}
            </h1>
            <p className="mt-2 text-ui text-secondary">
              Created by {prompt.creatorLabel} · Updated {formatDate(prompt.updated_at)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {prompt.prompt_type === "image" ? (
              <Link
                className="inline-flex h-9 items-center rounded-md bg-primary-action px-4 text-ui font-medium text-primary-action-foreground hover:bg-primary-action/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                href={`/generator?promptId=${prompt.id}`}
              >
                Use in Generator
              </Link>
            ) : null}
            {prompt.canEdit ? (
              <Link
                className="inline-flex h-9 items-center rounded-md border border-border px-4 text-ui font-medium text-secondary hover:bg-surface-elevated hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                href={`/prompts/${prompt.id}/edit`}
              >
                Edit
              </Link>
            ) : null}
          </div>
        </div>
      </header>

      {previewMode ? (
        <p
          className="rounded-md border border-accent/30 bg-accent/5 px-4 py-3 text-ui text-secondary"
          role="status"
        >
          Sample prompt. Changes are not saved. Video prompts are stored for future workflows only.
        </p>
      ) : null}
      {notice ? (
        <p
          className="rounded-md border border-emerald-400/25 bg-emerald-400/5 px-4 py-3 text-ui text-emerald-200"
          role="status"
        >
          {notice}
        </p>
      ) : null}

      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-7">
          <section aria-labelledby="main-prompt-heading" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2
                className="text-h3 font-semibold text-foreground"
                id="main-prompt-heading"
              >
                Main prompt
              </h2>
              <CopyPromptButton label="Copy main prompt" prompt={prompt.prompt} />
            </div>
            <p className="whitespace-pre-wrap break-words rounded-md border border-border-subtle bg-surface p-5 text-body leading-7 text-secondary">
              {prompt.prompt}
            </p>
          </section>

          {prompt.prompt_type === "video" ? (
            <section aria-labelledby="video-settings-heading" className="space-y-3">
              <h2
                className="text-h3 font-semibold text-foreground"
                id="video-settings-heading"
              >
                Video / motion direction
              </h2>
              {Object.keys(prompt.workflow_settings).length ? (
                <dl className="divide-y divide-border-subtle rounded-md border border-border-subtle bg-surface px-5">
                  {Object.entries(prompt.workflow_settings).map(([key, value]) => (
                    <div className="grid gap-1 py-3 sm:grid-cols-[180px_minmax(0,1fr)]" key={key}>
                      <dt className="text-small font-medium text-muted">
                        {formatSettingLabel(key)}
                      </dt>
                      <dd className="whitespace-pre-wrap break-words text-ui leading-6 text-secondary">
                        {formatSettingValue(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="rounded-md border border-border-subtle bg-surface p-4 text-small text-muted">
                  No additional motion settings.
                </p>
              )}
              <p className="text-small text-muted" role="note">
                Image-to-Video generation is not implemented yet.
              </p>
            </section>
          ) : null}

          <section aria-labelledby="negative-prompt-heading" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2
                className="text-h3 font-semibold text-foreground"
                id="negative-prompt-heading"
              >
                Negative prompt
              </h2>
              {prompt.negative_prompt ? (
                <CopyPromptButton
                  label="Copy negative prompt"
                  prompt={prompt.negative_prompt}
                />
              ) : null}
            </div>
            <p className="min-h-16 whitespace-pre-wrap break-words rounded-md border border-border-subtle bg-surface p-5 text-ui leading-6 text-secondary">
              {prompt.negative_prompt || "No negative prompt"}
            </p>
          </section>
        </div>

        <aside className="space-y-6">
          <section className="space-y-3 border-t border-border-subtle pt-5 xl:border-t-0 xl:pt-0">
            <h2 className="text-ui font-semibold text-foreground">Organization</h2>
            <div className="flex flex-wrap gap-2">
              {prompt.tags.length ? (
                prompt.tags.map((tag) => (
                  <Badge key={tag} variant="outline">
                    {tag}
                  </Badge>
                ))
              ) : (
                <span className="text-small text-muted">No tags</span>
              )}
            </div>
            <dl className="space-y-3 border-t border-border-subtle pt-4">
              <div>
                <dt className="text-caption text-muted">Created</dt>
                <dd className="mt-1 text-small text-secondary">
                  {formatDate(prompt.created_at)}
                </dd>
              </div>
              <div>
                <dt className="text-caption text-muted">Updated</dt>
                <dd className="mt-1 text-small text-secondary">
                  {formatDate(prompt.updated_at)}
                </dd>
              </div>
            </dl>
          </section>
          <section className="space-y-3 border-t border-border-subtle pt-5">
            <h2 className="text-ui font-semibold text-foreground">Actions</h2>
            <PromptFavoriteButton
              initialFavorite={isFavorite}
              previewMode={previewMode}
              promptId={prompt.id}
            />
            {prompt.canEdit ? (
              <PromptDeleteButton
                previewMode={previewMode}
                promptId={prompt.id}
              />
            ) : null}
          </section>
        </aside>
      </div>
    </main>
  );
}
