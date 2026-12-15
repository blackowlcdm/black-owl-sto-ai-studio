import Image from "next/image";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import {
  assetFilename,
  createAssetView,
  createVideoAssetView,
  type AssetView,
} from "@/lib/assets";
import { requireActiveProfile } from "@/lib/auth";
import {
  PREVIEW_ASSETS,
  PREVIEW_PROJECTS,
  PREVIEW_PROFILE,
} from "@/lib/development-preview-data";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { GENERATION_MODELS, getGenerationModel } from "@/lib/generation/models";
import {
  getHiggsfieldI2vModel,
  HIGGSFIELD_I2V_MODELS,
} from "@/lib/generation/providers/higgsfield-i2v-catalog";
import { toGenerationJobView } from "@/lib/generation/results";
import { createClient } from "@/lib/supabase/server";
import type { ProjectRow } from "@/lib/supabase/database.types";

const PAGE_SIZE = 12;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type AssetSearchParams = {
  search?: string;
  scope?: string;
  projectId?: string;
  model?: string;
  date?: string;
  sort?: string;
  page?: string;
};

type AssetFilters = {
  search: string;
  scope: "all" | "mine";
  projectId: string;
  model: string;
  date: "any" | "7d" | "30d" | "90d";
  sort: "newest" | "oldest";
  page: number;
};

function parseFilters(params: AssetSearchParams): AssetFilters {
  const rawSearch = params.search?.trim() ?? "";
  const parsedPage = Number(params.page);
  const model = getGenerationModel(params.model) ?? getHiggsfieldI2vModel(params.model);

  return {
    search: Array.from(rawSearch).slice(0, 100).join(""),
    scope: params.scope === "mine" ? "mine" : "all",
    projectId:
      params.projectId === "unassigned" ||
      (typeof params.projectId === "string" &&
        UUID_PATTERN.test(params.projectId))
        ? params.projectId
        : "",
    model: model?.id ?? "",
    date:
      params.date === "7d" || params.date === "30d" || params.date === "90d"
        ? params.date
        : "any",
    sort: params.sort === "oldest" ? "oldest" : "newest",
    page:
      Number.isSafeInteger(parsedPage) && parsedPage > 0
        ? Math.min(parsedPage, 100_000)
        : 1,
  };
}

function dateCutoff(date: AssetFilters["date"]) {
  const days = date === "7d" ? 7 : date === "30d" ? 30 : date === "90d" ? 90 : 0;
  return days ? new Date(Date.now() - days * 24 * 60 * 60 * 1000) : null;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
  }).format(new Date(value));
}

function modelLabel(modelId: string) {
  return getGenerationModel(modelId)?.label ?? getHiggsfieldI2vModel(modelId)?.name ?? modelId;
}

function pageHref(filters: AssetFilters, page: number) {
  const params = new URLSearchParams();
  if (filters.search) params.set("search", filters.search);
  if (filters.scope !== "all") params.set("scope", filters.scope);
  if (filters.projectId) params.set("projectId", filters.projectId);
  if (filters.model) params.set("model", filters.model);
  if (filters.date !== "any") params.set("date", filters.date);
  if (filters.sort !== "newest") params.set("sort", filters.sort);
  params.set("page", String(page));
  return `/assets?${params.toString()}`;
}

function filterPreviewAssets(assets: AssetView[], filters: AssetFilters) {
  const cutoff = dateCutoff(filters.date);
  const query = filters.search.toLocaleLowerCase();

  return assets
    .filter((asset) => {
      const matchesSearch =
        !query ||
        asset.title.toLocaleLowerCase().includes(query) ||
        asset.prompt.toLocaleLowerCase().includes(query);
      const matchesProject =
        !filters.projectId ||
        (filters.projectId === "unassigned"
          ? asset.projectId === null
          : asset.projectId === filters.projectId);
      const matchesModel = !filters.model || asset.model === filters.model;
      const matchesDate =
        !cutoff || new Date(asset.createdAt).getTime() >= cutoff.getTime();
      const matchesOwner =
        filters.scope !== "mine" || asset.ownerId === PREVIEW_PROFILE.id;

      return (
        matchesSearch &&
        matchesProject &&
        matchesModel &&
        matchesDate &&
        matchesOwner
      );
    })
    .sort((left, right) => {
      const difference =
        new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
      return filters.sort === "oldest" ? difference : -difference;
    });
}

function AssetCard({
  asset,
  eager,
}: {
  asset: AssetView;
  eager: boolean;
}) {
  return (
    <article className="group min-w-0">
      <div className="relative aspect-[4/3] overflow-hidden rounded-md bg-surface-elevated">
        <Link
          aria-label={`Preview ${asset.title}`}
          className="absolute inset-0 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-focus-ring"
          href={`/assets/${encodeURIComponent(asset.id)}`}
        >
          {asset.videoUrl ? (
            <video
              aria-label={asset.title}
              className="size-full object-cover"
              muted
              playsInline
              preload="metadata"
              src={asset.videoUrl}
            />
          ) : asset.imageUrl ? (
            <Image
              alt={asset.title}
              className="object-cover transition-transform duration-300 group-hover:scale-[1.02]"
              fill
              loading={eager ? "eager" : "lazy"}
              sizes="(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 25vw"
              src={asset.imageUrl}
              unoptimized
            />
          ) : (
            <div className="grid size-full place-items-center px-6 text-center text-small text-muted">
              Preview unavailable
            </div>
          )}
        </Link>
        <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-end gap-2 bg-gradient-to-b from-black/60 to-transparent p-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <Link
            aria-label={`Open ${asset.title}`}
            className="pointer-events-auto rounded-md border border-white/20 bg-black/50 px-3 py-1.5 text-small font-medium text-white hover:bg-black/70 focus-visible:outline-2 focus-visible:outline-focus-ring"
            href={`/assets/${encodeURIComponent(asset.id)}`}
          >
            Preview
          </Link>
          {asset.downloadUrl ? (
            <a
              aria-label={`Download ${asset.title}`}
              className="pointer-events-auto rounded-md border border-white/20 bg-black/50 px-3 py-1.5 text-small font-medium text-white hover:bg-black/70 focus-visible:outline-2 focus-visible:outline-focus-ring"
              download={asset.filename}
              href={asset.downloadUrl}
            >
              Download
            </a>
          ) : null}
        </div>
      </div>
      <div className="space-y-2 pt-3">
        <div className="flex items-start justify-between gap-3">
          <h2 className="line-clamp-2 min-w-0 text-ui font-medium text-foreground">
            <Link
              className="hover:text-primary-action focus-visible:outline-2 focus-visible:outline-focus-ring"
              href={`/assets/${encodeURIComponent(asset.id)}`}
            >
              {asset.title}
            </Link>
          </h2>
          <Badge className="shrink-0" variant="outline">
            {asset.mimeType === "video/mp4" ? "Video" : asset.mimeType === "image/jpeg" ? "JPEG" : "Image"}
          </Badge>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted">
          {asset.projectName ? (
            <Link
              className="max-w-full truncate hover:text-secondary"
              href={`/projects/${asset.projectId}`}
            >
              {asset.projectName}
            </Link>
          ) : (
            <span>Unassigned</span>
          )}
          <span aria-hidden="true">·</span>
          <span className="truncate">{modelLabel(asset.model)}</span>
          <span aria-hidden="true">·</span>
          <time dateTime={asset.createdAt}>{formatDate(asset.createdAt)}</time>
        </div>
      </div>
    </article>
  );
}

export default async function AssetLibraryPage({
  searchParams,
}: {
  searchParams: Promise<AssetSearchParams>;
}) {
  const filters = parseFilters(await searchParams);
  const cutoff = dateCutoff(filters.date);
  const previewMode = await isDevelopmentPreview();
  let projectOptions: Pick<ProjectRow, "id" | "name">[] = [];
  let assets: AssetView[] = [];
  let resultCount = 0;
  let loadError = false;

  if (previewMode) {
    projectOptions = PREVIEW_PROJECTS.map(({ id, name }) => ({ id, name }));
    const filteredAssets = filterPreviewAssets(PREVIEW_ASSETS, filters);
    resultCount = filteredAssets.length;
    const start = (filters.page - 1) * PAGE_SIZE;
    assets = filteredAssets.slice(start, start + PAGE_SIZE);
  } else {
    const supabase = await createClient();
    const profile = await requireActiveProfile(supabase);
    let projectsQuery = supabase
      .from("projects")
      .select("id, name")
      .order("name", { ascending: true });

    if (profile.role === "operator") {
      projectsQuery = projectsQuery.eq("owner_id", profile.userId);
    }

    let jobsQuery = supabase
      .from("generation_jobs")
      .select("*", { count: "exact" })
      .eq("status", "completed")
      .order("created_at", { ascending: filters.sort === "oldest" });

    if (filters.scope === "mine") {
      jobsQuery = jobsQuery.eq("user_id", profile.userId);
    }

    if (filters.projectId === "unassigned") {
      jobsQuery = jobsQuery.is("project_id", null);
    } else if (filters.projectId) {
      jobsQuery = jobsQuery.eq("project_id", filters.projectId);
    }

    if (filters.model) {
      jobsQuery = jobsQuery.eq("model", filters.model);
    }

    if (cutoff) {
      jobsQuery = jobsQuery.gte("created_at", cutoff.toISOString());
    }

    if (filters.search) {
      const pattern = filters.search.replace(/[\\%_]/g, "\\$&");
      jobsQuery = jobsQuery.ilike("prompt", `%${pattern}%`);
    }

    const offset = (filters.page - 1) * PAGE_SIZE;
    const [projectsResult, jobsResult] = await Promise.all([
      projectsQuery,
      jobsQuery.range(offset, offset + PAGE_SIZE - 1),
    ]);

    if (projectsResult.error || jobsResult.error) {
      loadError = true;
    } else {
      projectOptions = projectsResult.data ?? [];
      const jobs = jobsResult.data ?? [];
      resultCount = jobsResult.count ?? 0;
      const projectNames = new Map(
        projectOptions.map((project) => [project.id, project.name]),
      );
      const jobViews = await Promise.all(
        jobs.map((job) =>
          toGenerationJobView(
            supabase,
            job,
            (image, index) => assetFilename(job.prompt, job.id, index + 1, image.mimeType),
            assetFilename(job.prompt, job.id, 1, "video/mp4"),
          ),
        ),
      );

      assets = jobs.flatMap((job, jobIndex) => {
        const projectName = job.project_id ? (projectNames.get(job.project_id) ?? null) : null;
        const view = jobViews[jobIndex];
        return [
          ...(view.video ? [createVideoAssetView(job, view.video, projectName)] : []),
          ...view.images.map((image, imageIndex) =>
            createAssetView(job, image, imageIndex + 1, projectName),
          ),
        ];
      });
    }
  }

  const pageCount = Math.ceil(resultCount / PAGE_SIZE);

  return (
    <main
      className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8"
      id="main"
    >
      <header className="flex flex-col justify-between gap-4 border-b border-border-subtle pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-caption font-medium tracking-[0.16em] text-accent uppercase">
            Workspace
          </p>
          <h1 className="mt-2 text-h1 font-semibold text-foreground">
            Asset Library
          </h1>
          <p className="mt-2 text-body text-secondary">
            Manage and explore your creative assets.
          </p>
        </div>
        <Link
          className="inline-flex h-9 items-center justify-center rounded-md border border-border px-4 text-ui font-medium text-foreground transition-colors hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          href="/generator"
        >
          Open Generator
        </Link>
      </header>

      <form
        action="/assets"
        className="grid gap-3 rounded-md border border-border-subtle bg-surface p-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-[minmax(200px,1.4fr)_repeat(5,minmax(0,1fr))_auto]"
        method="get"
      >
        <div className="space-y-1.5">
          <label className="text-small text-muted" htmlFor="asset-search">
            Search assets
          </label>
          <Input
            defaultValue={filters.search}
            id="asset-search"
            maxLength={100}
            name="search"
            placeholder="Search title or prompt"
            type="search"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-small text-muted" htmlFor="asset-scope">
            Owner
          </label>
          <select
            className="h-10 w-full rounded-md border border-border bg-surface px-3 text-ui text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            defaultValue={filters.scope}
            id="asset-scope"
            name="scope"
          >
            <option value="all">All assets</option>
            <option value="mine">My assets</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <label className="text-small text-muted" htmlFor="asset-project">
            Project
          </label>
          <select
            className="h-10 w-full rounded-md border border-border bg-surface px-3 text-ui text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            defaultValue={filters.projectId}
            id="asset-project"
            name="projectId"
          >
            <option value="">All projects</option>
            <option value="unassigned">Unassigned</option>
            {projectOptions.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label className="text-small text-muted" htmlFor="asset-model">
            Model
          </label>
          <select
            className="h-10 w-full rounded-md border border-border bg-surface px-3 text-ui text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            defaultValue={filters.model}
            id="asset-model"
            name="model"
          >
            <option value="">All models</option>
            <optgroup label="Images">
              {GENERATION_MODELS.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Videos (Higgsfield)">
              {HIGGSFIELD_I2V_MODELS.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
        <div className="space-y-1.5">
          <label className="text-small text-muted" htmlFor="asset-date">
            Date
          </label>
          <select
            className="h-10 w-full rounded-md border border-border bg-surface px-3 text-ui text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            defaultValue={filters.date}
            id="asset-date"
            name="date"
          >
            <option value="any">Any time</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
            <option value="90d">Last 90 days</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <label className="text-small text-muted" htmlFor="asset-sort">
            Sort
          </label>
          <select
            className="h-10 w-full rounded-md border border-border bg-surface px-3 text-ui text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            defaultValue={filters.sort}
            id="asset-sort"
            name="sort"
          >
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
          </select>
        </div>
        <div className="flex items-end gap-2">
          <Button size="md" type="submit" variant="secondary">
            Apply
          </Button>
          <Link
            className="inline-flex h-9 items-center rounded-md px-3 text-small text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            href="/assets"
          >
            Clear
          </Link>
        </div>
      </form>

      {previewMode ? (
        <p
          className="text-small text-muted"
          role="note"
        >
          Showing sample assets for preview only.
        </p>
      ) : null}

      {loadError ? (
        <ErrorState
          title="Assets could not be loaded"
          description="The asset library could not read authorized generation results. Try again in a moment."
          retryAction={
            <Link
              className="text-small font-medium text-accent hover:text-foreground"
              href={pageHref(filters, filters.page)}
            >
              Try again
            </Link>
          }
        />
      ) : assets.length === 0 ? (
        <EmptyState
          className="min-h-64 rounded-md border border-border-subtle bg-surface"
          title="No assets found"
          description={
            filters.search ||
            filters.projectId ||
            filters.model ||
            filters.date !== "any"
              ? "Try changing the search or filters."
              : "Generated images will appear here after a successful generation."
          }
          action={
            <Link
              className="inline-flex h-9 items-center justify-center rounded-md bg-primary-action px-4 text-ui font-medium text-primary-action-foreground hover:bg-primary-action/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              href="/generator"
            >
              Open Generator
            </Link>
          }
        />
      ) : (
        <>
          <section
            aria-label="Asset results"
            className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
          >
            {assets.map((asset, index) => (
              <AssetCard asset={asset} eager={index < 2} key={asset.id} />
            ))}
          </section>
          {pageCount > 1 ? (
            <nav
              aria-label="Asset pages"
              className="flex items-center justify-between border-t border-border-subtle pt-4"
            >
              <p className="text-small text-muted">
                Page {filters.page} of {pageCount}
              </p>
              <div className="flex gap-2">
                {filters.page > 1 ? (
                  <Link
                    className="inline-flex h-9 items-center rounded-md border border-border px-3 text-small text-foreground hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                    href={pageHref(filters, filters.page - 1)}
                  >
                    Previous
                  </Link>
                ) : null}
                {filters.page < pageCount ? (
                  <Link
                    className="inline-flex h-9 items-center rounded-md border border-border px-3 text-small text-foreground hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                    href={pageHref(filters, filters.page + 1)}
                  >
                    Next
                  </Link>
                ) : null}
              </div>
            </nav>
          ) : null}
        </>
      )}
    </main>
  );
}
