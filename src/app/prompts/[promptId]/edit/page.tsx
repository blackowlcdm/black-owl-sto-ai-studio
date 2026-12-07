import Link from "next/link";
import { notFound } from "next/navigation";

import { PromptForm } from "@/app/prompts/prompt-form";
import { ErrorState } from "@/components/ui/error-state";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { PREVIEW_PROFILE, PREVIEW_PROMPTS } from "@/lib/development-preview-data";
import { requireActiveProfile } from "@/lib/auth";
import { isUuid } from "@/lib/prompts";
import { createClient } from "@/lib/supabase/server";

type EditPromptPageProps = {
  params: Promise<{ promptId: string }>;
};

export default async function EditPromptPage({
  params,
}: EditPromptPageProps) {
  const { promptId } = await params;
  const previewMode = await isDevelopmentPreview();

  if (previewMode) {
    const prompt = PREVIEW_PROMPTS.find((item) => item.id === promptId);
    if (!prompt || prompt.created_by !== PREVIEW_PROFILE.id) {
      notFound();
    }

    return (
      <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <PromptPageHeader title="Edit prompt" />
        <PromptForm previewMode prompt={prompt} />
      </main>
    );
  }

  if (!isUuid(promptId)) {
    notFound();
  }

  const supabase = await createClient();
  const { userId, role } = await requireActiveProfile(supabase);
  const { data: prompt, error } = await supabase
    .from("prompt_templates")
    .select("*")
    .eq("id", promptId)
    .maybeSingle();

  if (error) {
    console.error("Prompt edit data could not be loaded.", error.code);
    return (
      <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <ErrorState
          title="Prompt unavailable"
          description="Prompt details could not be loaded. Confirm the Prompt Library migration is applied and try again."
        />
      </main>
    );
  }
  if (!prompt || (role !== "admin" && prompt.created_by !== userId)) {
    notFound();
  }

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <PromptPageHeader title="Edit prompt" />
      <PromptForm prompt={prompt} />
    </main>
  );
}

function PromptPageHeader({ title }: { title: string }) {
  return (
    <header className="border-b border-border-subtle pb-6">
      <Link
        className="text-small font-medium text-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        href="/prompts"
      >
        ← Prompt Library
      </Link>
      <h1 className="mt-4 text-h1 font-semibold text-foreground">{title}</h1>
      <p className="mt-2 max-w-2xl text-body text-secondary">
        Update this reusable workspace prompt.
      </p>
    </header>
  );
}
