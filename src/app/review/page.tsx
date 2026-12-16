import Link from "next/link";

import {
  focusRingClass,
  PageHeader,
  pageMainClass,
  secondaryLinkClass,
} from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { requireActiveProfile } from "@/lib/auth";
import { isDevelopmentPreview } from "@/lib/development-preview";
import {
  loadReviewFilterOptions,
  loadReviewVideos,
  type ReviewFilterOptions,
  type ReviewVideo,
} from "@/lib/review-studio";
import {
  parseReviewFilters,
  REVIEW_PAGE_SIZE,
  reviewQueryString,
  type ReviewFilters,
} from "@/lib/review-studio-core";
import { createClient } from "@/lib/supabase/server";
import { CopyPromptButton, LocalTime, RegenerateButton } from "./review-video-actions";

export const metadata = { title: "Review Studio" };

type ReviewPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const controlClass = `h-9 rounded-md border border-border bg-surface px-3 text-ui text-foreground ${focusRingClass}`;

export default async function ReviewPage({ searchParams }: ReviewPageProps) {
  const filters = parseReviewFilters(await searchParams);

  if (await isDevelopmentPreview()) {
    return (
      <main id="main" className={pageMainClass}>
        <ReviewHeader filters={filters} />
        <EmptyState
          className="min-h-56 rounded-md border border-border-subtle bg-surface"
          title="Review Studio is not available in Development Preview"
          description="Generated videos are stored in Supabase. Sign in with a workspace account to review the team's videos."
        />
      </main>
    );
  }

  const supabase = await createClient();
  const profile = await requireActiveProfile(supabase);
  let result: { videos: ReviewVideo[]; total: number } | null = null;
  let options: ReviewFilterOptions = { owners: [], projects: [], models: [] };
  try {
    [result, options] = await Promise.all([
      loadReviewVideos(supabase, profile.userId, filters),
      loadReviewFilterOptions(supabase),
    ]);
  } catch {
    result = null;
  }
  const hasFilters = Boolean(filters.ownerId || filters.projectId || filters.model || filters.from || filters.to);
  const pageCount = result ? Math.max(1, Math.ceil(result.total / REVIEW_PAGE_SIZE)) : 1;

  return (
    <main id="main" className={pageMainClass}>
      <ReviewHeader filters={filters} />
      <ReviewFilterForm filters={filters} options={options} hasFilters={hasFilters} />

      {result === null ? (
        <ErrorState
          title="Videos could not be loaded"
          description="The review service is unavailable. Confirm the Review Studio migration is applied, then try again."
          retryAction={
            <Link className={secondaryLinkClass} href={`/review${reviewQueryString(filters)}`}>
              Try again
            </Link>
          }
        />
      ) : result.videos.length === 0 ? (
        <EmptyState
          className="min-h-56 rounded-md border border-border-subtle bg-surface"
          title={hasFilters ? "No videos match these filters" : "No videos yet"}
          description={
            hasFilters
              ? "Clear a filter to see more of the team's videos."
              : "Completed Higgsfield videos from everyone on the team appear here."
          }
          action={
            <Link className={secondaryLinkClass} href={hasFilters ? "/review" : "/generator?workflow=video"}>
              {hasFilters ? "Clear filters" : "Generate a video"}
            </Link>
          }
        />
      ) : (
        <section aria-label="Team videos" className="space-y-4">
          <p className="text-small text-muted">
            {result.total} {result.total === 1 ? "video" : "videos"}
            {pageCount > 1 ? ` · page ${filters.page} of ${pageCount}` : ""}
          </p>
          <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {result.videos.map((video) => (
              <ReviewCard key={video.id} video={video} />
            ))}
          </ul>
          {pageCount > 1 ? (
            <nav aria-label="Review pages" className="flex items-center justify-between gap-3">
              {filters.page > 1 ? (
                <Link className={secondaryLinkClass} href={`/review${reviewQueryString(filters, filters.page - 1)}`}>
                  Newer videos
                </Link>
              ) : <span />}
              {filters.page < pageCount ? (
                <Link className={secondaryLinkClass} href={`/review${reviewQueryString(filters, filters.page + 1)}`}>
                  Older videos
                </Link>
              ) : null}
            </nav>
          ) : null}
        </section>
      )}
    </main>
  );
}

function ReviewHeader({ filters }: { filters: ReviewFilters }) {
  return (
    <PageHeader
      eyebrow="Generation"
      title="Review Studio"
      description="Every completed video from the team, newest first. Download outputs, copy prompts, and re-generate your own videos."
      actions={
        <Link className={secondaryLinkClass} href={`/review${reviewQueryString(filters)}`}>
          Refresh
        </Link>
      }
    />
  );
}

function ReviewFilterForm({
  filters,
  options,
  hasFilters,
}: {
  filters: ReviewFilters;
  options: ReviewFilterOptions;
  hasFilters: boolean;
}) {
  return (
    <form action="/review" method="get" className="flex flex-wrap items-end gap-3" aria-label="Filter videos">
      <FilterSelect id="review-owner" name="owner" label="PIC" value={filters.ownerId} allLabel="Everyone" options={options.owners} />
      <FilterSelect id="review-project" name="project" label="Project" value={filters.projectId} allLabel="All projects" options={options.projects} />
      <FilterSelect id="review-model" name="model" label="Model" value={filters.model} allLabel="All models" options={options.models} />
      <div className="flex flex-col gap-1">
        <label className="text-caption font-medium text-muted" htmlFor="review-from">From (WIB)</label>
        <input className={controlClass} defaultValue={filters.from ?? ""} id="review-from" name="from" type="date" />
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-caption font-medium text-muted" htmlFor="review-to">To (WIB)</label>
        <input className={controlClass} defaultValue={filters.to ?? ""} id="review-to" name="to" type="date" />
      </div>
      <Button size="md" type="submit" variant="secondary">Filter</Button>
      {hasFilters ? (
        <Link className={secondaryLinkClass} href="/review">Clear</Link>
      ) : null}
    </form>
  );
}

function FilterSelect({
  id,
  name,
  label,
  value,
  allLabel,
  options,
}: {
  id: string;
  name: string;
  label: string;
  value: string | null;
  allLabel: string;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-caption font-medium text-muted" htmlFor={id}>{label}</label>
      <select className={`${controlClass} max-w-56`} defaultValue={value ?? ""} id={id} name={name}>
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </div>
  );
}

function ReviewCard({ video }: { video: ReviewVideo }) {
  return (
    <li className="flex flex-col overflow-hidden rounded-md border border-border-subtle bg-surface">
      <div className="aspect-video bg-surface-elevated">
        {video.videoUrl ? (
          <video
            aria-label={`Video by ${video.ownerName}: ${video.prompt.slice(0, 80)}`}
            className="h-full w-full object-contain"
            controls
            playsInline
            preload="metadata"
            src={video.videoUrl}
          />
        ) : (
          <p className="flex h-full items-center justify-center px-4 text-center text-small text-muted">
            The video file is unavailable.
          </p>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{video.modelName}</Badge>
          {video.isOwn ? <Badge variant="outline">Yours</Badge> : null}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-small">
          <dt className="text-muted">PIC</dt>
          <dd className="truncate text-foreground">{video.ownerName}</dd>
          <dt className="text-muted">Time</dt>
          <dd className="text-foreground"><LocalTime value={video.completedAt} /></dd>
          <dt className="text-muted">Location</dt>
          <dd className="truncate text-foreground" title={video.location ? "Approximate, from the network address" : undefined}>
            {video.location ? `${video.location} (approx.)` : "—"}
          </dd>
          <dt className="text-muted">Project</dt>
          <dd className="truncate text-foreground">{video.projectName ?? "No project"}</dd>
          <dt className="text-muted">Cost</dt>
          <dd className="text-foreground">
            {video.cost ? (
              <span title="Higgsfield estimate taken when the video was created">{video.cost}</span>
            ) : "—"}
          </dd>
        </dl>
        <div className="space-y-1">
          <p className="text-caption font-medium text-muted">Prompt</p>
          <p className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-border-subtle bg-surface-elevated p-2 text-small text-secondary">
            {video.prompt}
          </p>
        </div>
        <div className="mt-auto flex flex-wrap items-start gap-2 border-t border-border-subtle pt-3">
          {video.downloadUrl ? (
            <a className={secondaryLinkClass} download href={video.downloadUrl}>
              Download
            </a>
          ) : null}
          <CopyPromptButton prompt={video.prompt} />
          {video.isOwn ? (
            <RegenerateButton jobId={video.id} />
          ) : (
            <Link className={secondaryLinkClass} href={`/generator?workflow=video&fromVideo=${video.id}`}>
              Use prompt
            </Link>
          )}
        </div>
      </div>
    </li>
  );
}
