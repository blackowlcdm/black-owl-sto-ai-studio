import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CopyPromptButton } from "@/app/assets/copy-prompt-button";
import { Badge } from "@/components/ui/badge";
import { ErrorState } from "@/components/ui/error-state";
import {
  assetFilename,
  createAssetView,
  createVideoAssetView,
  parseAssetKey,
  type AssetView,
} from "@/lib/assets";
import { requireActiveProfile } from "@/lib/auth";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { PREVIEW_ASSETS } from "@/lib/development-preview-data";
import { getGenerationModel } from "@/lib/generation/models";
import { getHiggsfieldI2vModel } from "@/lib/generation/providers/higgsfield-i2v-catalog";
import { toGenerationJobView } from "@/lib/generation/results";
import { createClient } from "@/lib/supabase/server";

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "long",
    timeStyle: "short",
  }).format(new Date(value));
}

function formatFileSize(value: number | null) {
  if (value === null) {
    return "Not recorded";
  }
  if (value < 1024) {
    return `${value} bytes`;
  }
  if (value < 1024 * 1024) {
    return `${(value / 1024).toFixed(1)} KB`;
  }
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function AssetDetails({ asset }: { asset: AssetView }) {
  const modelName =
    getGenerationModel(asset.model)?.label ??
    getHiggsfieldI2vModel(asset.model)?.name ??
    asset.model;
  const isVideo = asset.mimeType === "video/mp4";

  return (
    <main
      className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8"
      id="main"
    >
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border-subtle pb-6">
        <div className="min-w-0">
          <Link
            className="text-small text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            href="/assets"
          >
            Asset Library
          </Link>
          <h1 className="mt-3 break-words text-h1 font-semibold text-foreground">
            {asset.title}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <CopyPromptButton prompt={asset.prompt} />
          {asset.downloadUrl ? (
            <a
              className="inline-flex h-8 items-center justify-center rounded-md bg-primary-action px-3 text-small font-medium text-primary-action-foreground hover:bg-primary-action/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              download={asset.filename}
              href={asset.downloadUrl}
            >
              Download
            </a>
          ) : null}
        </div>
      </header>

      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.7fr)]">
        <section
          aria-label="Asset preview"
          className="relative aspect-[4/3] overflow-hidden rounded-md bg-surface-elevated"
        >
          {isVideo && asset.videoUrl ? (
            <video
              aria-label={asset.title}
              className="size-full object-contain"
              controls
              playsInline
              preload="metadata"
              src={asset.videoUrl}
            />
          ) : isVideo ? (
            <div className="grid size-full place-items-center text-ui text-muted">
              Video preview is temporarily unavailable.
            </div>
          ) : asset.imageUrl ? (
            <Image
              alt={asset.title}
              className="object-contain"
              fill
              loading="eager"
              sizes="(max-width: 1280px) 100vw, 65vw"
              src={asset.imageUrl}
              unoptimized
            />
          ) : (
            <div className="grid size-full place-items-center text-ui text-muted">
              Image preview is temporarily unavailable.
            </div>
          )}
        </section>

        <aside className="space-y-6">
          <div className="flex items-center gap-2">
            <Badge variant="outline">{isVideo ? "Video" : "Image"}</Badge>
            <p className="text-small text-muted">{modelName}</p>
          </div>

          <section className="space-y-2">
            <h2 className="text-small font-medium text-secondary">Prompt</h2>
            <p className="whitespace-pre-wrap break-words rounded-md bg-surface px-4 py-3 text-ui leading-6 text-foreground">
              {asset.prompt}
            </p>
          </section>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-5 border-t border-border-subtle pt-5">
            <div className="col-span-2">
              <dt className="text-caption text-muted">Project</dt>
              <dd className="mt-1 text-ui text-foreground">
                {asset.projectName && asset.projectId ? (
                  <Link
                    className="hover:text-primary-action"
                    href={`/projects/${asset.projectId}`}
                  >
                    {asset.projectName}
                  </Link>
                ) : (
                  "Unassigned"
                )}
              </dd>
            </div>
            <div>
              <dt className="text-caption text-muted">Created</dt>
              <dd className="mt-1 text-ui text-foreground">
                {formatDate(asset.createdAt)}
              </dd>
            </div>
            <div>
              <dt className="text-caption text-muted">Dimensions</dt>
              <dd className="mt-1 text-ui text-foreground">
                {asset.width && asset.height
                  ? `${asset.width} × ${asset.height}`
                  : "Not recorded"}
              </dd>
            </div>
            <div>
              <dt className="text-caption text-muted">File size</dt>
              <dd className="mt-1 text-ui text-foreground">
                {formatFileSize(asset.fileSize)}
              </dd>
            </div>
            <div>
              <dt className="text-caption text-muted">Format</dt>
              <dd className="mt-1 text-ui text-foreground">
                {asset.mimeType.replace(/^(image|video)\//, "").toUpperCase()}
              </dd>
            </div>
          </dl>

          <Link
            className="inline-flex h-9 items-center rounded-md border border-border px-4 text-small font-medium text-foreground hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            href={`/generator?projectId=${asset.projectId ?? ""}${isVideo ? "&workflow=video" : ""}`}
          >
            {isVideo ? "Generate another video" : "Generate another image"}
          </Link>
        </aside>
      </div>
    </main>
  );
}

export default async function AssetPreviewPage({
  params,
}: {
  params: Promise<{ assetKey: string }>;
}) {
  const { assetKey } = await params;
  const parsedKey = parseAssetKey(assetKey);
  if (!parsedKey) {
    notFound();
  }

  if (await isDevelopmentPreview()) {
    const previewAsset =
      PREVIEW_ASSETS.find((asset) => asset.id === assetKey) ?? null;
    if (!previewAsset) {
      notFound();
    }
    return <AssetDetails asset={previewAsset} />;
  }

  const supabase = await createClient();
  await requireActiveProfile(supabase);
  const { data: job, error } = await supabase
    .from("generation_jobs")
    .select("*")
    .eq("id", parsedKey.jobId)
    .eq("status", "completed")
    .maybeSingle();

  if (error) {
    return (
      <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <ErrorState
          title="Asset could not be loaded"
          description="The asset service is unavailable. Try again in a moment."
          retryAction={
            <Link
              className="text-small font-medium text-accent hover:text-foreground"
              href={`/assets/${encodeURIComponent(assetKey)}`}
            >
              Try again
            </Link>
          }
        />
      </main>
    );
  }

  if (!job) {
    notFound();
  }

  const view = await toGenerationJobView(
    supabase,
    job,
    (image, index) =>
      assetFilename(job.prompt, job.id, index + 1, image.mimeType),
    assetFilename(job.prompt, job.id, 1, "video/mp4"),
  );
  const video = parsedKey.outputIndex === 1 ? view.video ?? null : null;
  const image = view.images[parsedKey.outputIndex - 1];
  if (!video && !image) {
    notFound();
  }

  let projectName: string | null = null;
  if (job.project_id) {
    const { data: project, error: projectError } = await supabase
      .from("projects")
      .select("id, name")
      .eq("id", job.project_id)
      .maybeSingle();

    if (projectError) {
      return (
        <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <ErrorState
            title="Asset project could not be loaded"
            description="Project details are temporarily unavailable."
            retryAction={
              <Link
                className="text-small font-medium text-accent hover:text-foreground"
                href={`/assets/${encodeURIComponent(assetKey)}`}
              >
                Try again
              </Link>
            }
          />
        </main>
      );
    }

    projectName = project?.name ?? null;
  }

  return (
    <AssetDetails
      asset={video
        ? createVideoAssetView(job, video, projectName)
        : createAssetView(job, image, parsedKey.outputIndex, projectName)}
    />
  );
}
