import Link from "next/link";

import { PromptLibraryBrowser } from "@/app/prompts/prompt-library-browser";
import { ErrorState } from "@/components/ui/error-state";
import { isDevelopmentPreview } from "@/lib/development-preview";
import {
  PREVIEW_PROFILE,
  PREVIEW_PROMPT_CREATOR_LABELS,
  PREVIEW_PROMPTS,
} from "@/lib/development-preview-data";
import { requireActiveProfile } from "@/lib/auth";
import type { PromptLibraryItem } from "@/lib/prompts";
import { createClient } from "@/lib/supabase/server";

export default async function PromptLibraryPage() {
  const previewMode = await isDevelopmentPreview();
  let prompts: PromptLibraryItem[];
  let favoriteIds: string[];

  if (previewMode) {
    prompts = PREVIEW_PROMPTS.map((prompt) => ({
      ...prompt,
      creatorLabel:
        PREVIEW_PROMPT_CREATOR_LABELS[prompt.created_by] ?? "Workspace member",
      canEdit: prompt.created_by === PREVIEW_PROFILE.id,
    }));
    favoriteIds = [
      PREVIEW_PROMPTS[0].id,
      PREVIEW_PROMPTS[3].id,
      PREVIEW_PROMPTS[7].id,
      PREVIEW_PROMPTS[8].id,
    ];
  } else {
    const supabase = await createClient();
    const { userId, role } = await requireActiveProfile(supabase);
    const [promptsResult, favoritesResult] = await Promise.all([
      supabase
        .from("prompt_templates")
        .select("*")
        .order("created_at", { ascending: false }),
      supabase
        .from("prompt_template_favorites")
        .select("prompt_id")
        .eq("user_id", userId),
    ]);

    if (promptsResult.error || favoritesResult.error) {
      console.error(
        "Prompt library could not be loaded.",
        promptsResult.error?.code ?? favoritesResult.error?.code,
      );
      return (
        <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <PromptLibraryHeader />
          <ErrorState
            title="Prompt library unavailable"
            description="Saved prompts could not be loaded. Confirm the Prompt Library migration is applied and try again."
          />
        </main>
      );
    }

    prompts = (promptsResult.data ?? []).map((prompt) => ({
      ...prompt,
      creatorLabel:
        prompt.created_by === userId
          ? "You"
          : `Member ${prompt.created_by.slice(0, 8)}`,
      canEdit: role === "admin" || prompt.created_by === userId,
    }));
    favoriteIds = (favoritesResult.data ?? []).map(
      (favorite) => favorite.prompt_id,
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <PromptLibraryHeader />
      {previewMode ? (
        <p
          className="rounded-md border border-accent/30 bg-accent/5 px-4 py-3 text-ui text-secondary"
          role="status"
        >
          Sample prompts are shown for preview. Changes are not saved.
        </p>
      ) : null}
      <PromptLibraryBrowser
        favoriteIds={favoriteIds}
        previewMode={previewMode}
        prompts={prompts}
      />
    </main>
  );
}

function PromptLibraryHeader() {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border-subtle pb-6">
      <div>
        <p className="text-caption font-medium tracking-[0.16em] text-accent uppercase">
          Creative tools
        </p>
        <h1 className="mt-2 text-h1 font-semibold text-foreground">
          Prompt Library
        </h1>
        <p className="mt-2 max-w-2xl text-body text-secondary">
          Save, organize, and reuse creative prompts.
        </p>
      </div>
      <Link
        className="inline-flex h-9 items-center justify-center rounded-md bg-primary-action px-4 text-ui font-medium text-primary-action-foreground transition-colors hover:bg-primary-action/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        href="/prompts/new"
      >
        Create Prompt
      </Link>
    </header>
  );
}
