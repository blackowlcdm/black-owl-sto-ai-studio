import Link from "next/link";

import { ProjectForm } from "@/app/projects/project-form";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { requireActiveProfile } from "@/lib/auth";

export default async function NewProjectPage() {
  const previewMode = await isDevelopmentPreview();
  if (!previewMode) {
    await requireActiveProfile();
  }

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <header className="border-b border-border-subtle pb-6">
        <Link
          className="text-small text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          href="/projects"
        >
          Projects
        </Link>
        <h1 className="mt-3 text-h1 font-semibold text-foreground">
          Create project
        </h1>
        <p className="mt-2 text-body text-secondary">
          Add a name and optional description for this workspace project.
        </p>
      </header>
      <ProjectForm previewMode={previewMode} />
    </main>
  );
}
