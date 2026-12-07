import Link from "next/link";

import { PromptForm } from "@/app/prompts/prompt-form";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { requireActiveProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export default async function NewPromptPage() {
  const previewMode = await isDevelopmentPreview();
  if (!previewMode) {
    const supabase = await createClient();
    await requireActiveProfile(supabase);
  }

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <header className="border-b border-border-subtle pb-6">
        <Link
          className="text-small font-medium text-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          href="/prompts"
        >
          ← Prompt Library
        </Link>
        <h1 className="mt-4 text-h1 font-semibold text-foreground">
          Create prompt
        </h1>
        <p className="mt-2 max-w-2xl text-body text-secondary">
          Save a reusable prompt for your workspace.
        </p>
      </header>
      <PromptForm previewMode={previewMode} />
    </main>
  );
}
