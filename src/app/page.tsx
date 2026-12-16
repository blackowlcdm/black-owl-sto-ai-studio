import Image from "next/image";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { OwlEmblem3D } from "@/components/brand/owl-emblem-3d";
import { Badge } from "@/components/ui/badge";
import { ErrorState } from "@/components/ui/error-state";
import { requireActiveProfile } from "@/lib/auth";
import { loadDashboardData, type DashboardData } from "@/lib/dashboard";
import { isDevelopmentPreview } from "@/lib/development-preview";
import {
  PREVIEW_GENERATION_HISTORY,
  PREVIEW_PROJECTS,
} from "@/lib/development-preview-data";
import { HIGGSFIELD_I2V_MODELS } from "@/lib/generation/providers/higgsfield-i2v-catalog";
import { loadRecentMedia, mediaFromJobs, type HomeMedia } from "@/lib/home-media";
import { formatDateTime, JOB_STATUS_DISPLAY } from "@/lib/job-status";
import { createClient } from "@/lib/supabase/server";
import type { GenerationJobStatus } from "@/lib/supabase/database.types";

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring";

const modelFamilies = [...new Set(HIGGSFIELD_I2V_MODELS.map((model) => model.family))].map((family) => ({
  family,
  count: HIGGSFIELD_I2V_MODELS.filter((model) => model.family === family).length,
}));
const endFrameModelCount = HIGGSFIELD_I2V_MODELS.filter((model) => model.endFrameField).length;

function buildPreviewData(): DashboardData {
  const jobs = PREVIEW_GENERATION_HISTORY;
  const projectNames = new Map(PREVIEW_PROJECTS.map((p) => [p.id, p.name]));
  const count = (statuses: GenerationJobStatus[]) =>
    jobs.filter((job) => statuses.includes(job.status)).length;

  return {
    stats: {
      total: jobs.length,
      completed: count(["completed"]),
      inProgress: count(["queued", "processing", "submitted"]),
      failed: count(["failed"]),
    },
    recentProjects: PREVIEW_PROJECTS.filter((p) => p.status === "active")
      .slice(0, 5)
      .map((p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
        updatedAt: p.updated_at,
      })),
    recentJobs: jobs.slice(0, 6).map((job) => ({
      id: job.id,
      prompt: job.prompt,
      status: job.status,
      projectName: job.project_id
        ? (projectNames.get(job.project_id) ?? null)
        : null,
      createdAt: job.created_at,
    })),
  };
}

export default async function Home() {
  const previewMode = await isDevelopmentPreview();
  let data: DashboardData | null = null;
  let media: HomeMedia[] = [];
  let isAdmin = false;

  if (previewMode) {
    data = buildPreviewData();
    media = mediaFromJobs(PREVIEW_GENERATION_HISTORY.filter((job) => job.status === "completed"));
  } else {
    const supabase = await createClient();
    const profile = await requireActiveProfile(supabase);
    isAdmin = profile.role === "admin";
    try {
      [data, media] = await Promise.all([
        loadDashboardData(supabase, profile),
        loadRecentMedia(supabase),
      ]);
    } catch {
      data = null;
    }
  }

  return (
    <main id="main" className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-16 px-4 py-8 sm:px-6 sm:py-12 lg:px-10">
      <Hero featured={media[0] ?? null} previewMode={previewMode} />

      {data ? (
        <BentoGrid data={data} media={media} isAdmin={isAdmin} />
      ) : (
        <ErrorState
          title="Dashboard data could not be loaded"
          description="Generation and project figures are unavailable right now. Reload the page; if this continues, confirm the database migrations are applied."
          retryAction={
            <Link
              href="/"
              className={`inline-flex h-9 items-center justify-center rounded-md border border-border px-4 text-ui font-medium text-foreground transition-colors hover:bg-surface-elevated ${focusRing}`}
            >
              Reload
            </Link>
          }
        />
      )}
    </main>
  );
}

function Hero({ featured, previewMode }: { featured: HomeMedia | null; previewMode: boolean }) {
  return (
    <section aria-labelledby="home-title" className="grid gap-10 lg:grid-cols-12">
      <div className="lg:col-span-12">
        <p className="flex flex-wrap items-center gap-3 font-mono text-caption tracking-[0.18em] text-muted uppercase">
          <span aria-hidden="true" className="inline-block h-px w-8 bg-primary-action" />
          STO AI Studio
          <span aria-hidden="true">/</span>
          Image &amp; video
          {previewMode ? <Badge variant="warning">Preview data</Badge> : null}
        </p>
        <h1 id="home-title" className="mt-8 text-hero text-foreground">
          Make it
          <br />
          <span className="inline-block pl-[1.2em]">move</span>
          <span className="text-primary-action">.</span>
        </h1>
      </div>
      <div className="flex flex-col gap-8 lg:col-span-4">
          <OwlEmblem3D className="w-full max-w-[15rem] self-center sm:max-w-[18rem] lg:-mt-4 lg:max-w-[24rem] lg:self-start" />
          <p className="max-w-sm lg:mt-auto text-body-large font-light text-secondary">
            One workspace for the Black Owl visual team: generate stills, animate them with{" "}
            {HIGGSFIELD_I2V_MODELS.length} video models, and review everything the team makes.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link
              className={`group inline-flex h-11 items-center gap-3 rounded-md bg-primary-action px-5 text-ui font-semibold text-primary-action-foreground transition-colors hover:bg-primary-action/90 ${focusRing}`}
              href="/generator?workflow=video"
            >
              Start generating
              <Arrow />
            </Link>
            <Link
              className={`inline-flex h-11 items-center rounded-md border border-border px-5 text-ui font-medium text-foreground transition-colors hover:border-foreground/40 ${focusRing}`}
              href="/review"
            >
              Review Studio
            </Link>
          </div>
      </div>

      <figure className="lg:col-span-8">
        <div className="relative aspect-[16/9] overflow-hidden rounded-lg border border-border-subtle bg-surface">
          {featured ? (
            <MediaFill media={featured} priority />
          ) : (
            <div className="flex h-full flex-col justify-between p-6">
              <span className="text-[clamp(4rem,10vw,9rem)] leading-none font-bold tracking-tighter text-surface-elevated" aria-hidden="true">00</span>
              <p className="max-w-56 text-small font-light text-muted">
                Your latest finished image or video will be framed here.
              </p>
            </div>
          )}
        </div>
        <figcaption className="mt-3 flex items-start justify-between gap-4 font-mono text-caption tracking-[0.12em] text-muted uppercase">
          <span>{featured ? "Latest output" : "No output yet"}</span>
          {featured ? (
            <span className="text-right">{featured.modelName} · {formatDateTime(featured.completedAt)}</span>
          ) : null}
        </figcaption>
      </figure>
    </section>
  );
}

function BentoGrid({ data, media, isAdmin }: { data: DashboardData; media: HomeMedia[]; isAdmin: boolean }) {
  return (
    <section aria-labelledby="bento-title" className="space-y-6">
      <div className="flex items-end justify-between gap-4 border-b border-border pb-4">
        <h2 id="bento-title" className="text-h2 text-foreground">
          {isAdmin ? "The studio, right now" : "Your studio, right now"}
        </h2>
        <p className="hidden font-mono text-caption tracking-[0.14em] text-muted uppercase sm:block">
          {isAdmin ? "Whole workspace" : "Your work"}
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-6 lg:grid-cols-12">
        <GeneratorTile />
        <ActivityTile data={data} />
        <ModelsTile />
        <GenerationsTile data={data} media={media} />
        <AssetsTile completed={data.stats.completed} media={media} />
        <ProjectsTile data={data} />
      </div>
    </section>
  );
}

function Tile({
  className,
  label,
  index,
  children,
}: {
  className: string;
  label: string;
  index: string;
  children: ReactNode;
}) {
  return (
    <article
      aria-label={label}
      className={`group/tile relative flex flex-col overflow-hidden rounded-lg border border-border-subtle bg-surface p-5 transition-colors hover:border-border sm:p-6 ${className}`}
    >
      <p className="flex items-center justify-between font-mono text-caption tracking-[0.16em] text-muted uppercase">
        <span>{label}</span>
        <span aria-hidden="true">{index}</span>
      </p>
      {children}
    </article>
  );
}

function GeneratorTile() {
  return (
    <Tile className="md:col-span-6 lg:col-span-7 lg:row-span-2" index="01" label="AI Generator">
      <div className="mt-10 flex flex-1 flex-col justify-between gap-10">
        <h3 className="max-w-md text-display leading-none tracking-tight text-foreground">
          Still frame in.
          <br />
          <span className="text-secondary">Motion out.</span>
        </h3>
        <div className="grid gap-px overflow-hidden rounded-md border border-border-subtle bg-border-subtle sm:grid-cols-3">
          <GeneratorLink href="/generator" title="Image" detail="Text to image" />
          <GeneratorLink href="/generator?workflow=video" title="Image → Video" detail={`${HIGGSFIELD_I2V_MODELS.length} models`} />
          <GeneratorLink href="/generator?workflow=video" title="First → Last" detail={`${endFrameModelCount} models with end frames`} />
        </div>
      </div>
    </Tile>
  );
}

function GeneratorLink({ href, title, detail }: { href: string; title: string; detail: string }) {
  return (
    <Link
      className={`group flex flex-col gap-6 bg-surface p-4 transition-colors hover:bg-surface-elevated ${focusRing}`}
      href={href}
    >
      <span className="flex items-center justify-between text-ui font-semibold text-foreground">
        {title}
        <Arrow />
      </span>
      <span className="font-mono text-caption tracking-[0.1em] text-muted uppercase">{detail}</span>
    </Link>
  );
}

function ActivityTile({ data }: { data: DashboardData }) {
  const { total, completed, inProgress, failed } = data.stats;
  const rows = [
    { label: "Completed", value: completed, bar: "bg-foreground" },
    { label: "In progress", value: inProgress, bar: "bg-primary-action" },
    { label: "Failed", value: failed, bar: "bg-muted" },
  ];
  return (
    <Tile className="md:col-span-3 lg:col-span-5" index="02" label="Creative activity">
      <p className="mt-6 text-[clamp(4rem,8vw,6.5rem)] leading-[0.85] font-bold tracking-tighter text-foreground tabular-nums">
        {total}
      </p>
      <p className="mt-2 text-small font-light text-secondary">generations in total</p>
      <dl className="mt-6 space-y-2">
        {rows.map((row) => (
          <div key={row.label} className="grid grid-cols-[6.5rem_1fr_2rem] items-center gap-3 text-small">
            <dt className="text-muted">{row.label}</dt>
            <dd className="h-1 overflow-hidden rounded-full bg-surface-elevated" aria-hidden="true">
              <span
                className={`block h-full ${row.bar}`}
                style={{ width: `${total ? Math.max(2, (row.value / total) * 100) : 0}%` }}
              />
            </dd>
            <dd className="text-right font-mono text-foreground tabular-nums">{row.value}</dd>
          </div>
        ))}
      </dl>
    </Tile>
  );
}

function ModelsTile() {
  return (
    <Tile className="md:col-span-3 lg:col-span-5" index="03" label="Model collection">
      <ul className="mt-6 flex flex-wrap gap-2">
        {modelFamilies.map(({ family, count }) => (
          <li key={family}>
            <Link
              className={`inline-flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-small text-foreground transition-colors hover:border-primary-action hover:text-primary-action ${focusRing}`}
              href="/generator?workflow=video"
            >
              {family}
              <span className="font-mono text-caption text-muted">{String(count).padStart(2, "0")}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-auto pt-6 text-small font-light text-secondary">
        {HIGGSFIELD_I2V_MODELS.length} image-to-video models through Higgsfield.
      </p>
    </Tile>
  );
}

function GenerationsTile({ data, media }: { data: DashboardData; media: HomeMedia[] }) {
  const strip = media.slice(0, 4);
  return (
    <Tile className="md:col-span-6 lg:col-span-8" index="04" label="Recent generations">
      {strip.length ? (
        <ul className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {strip.map((item, position) => (
            <li
              key={item.id}
              className={`relative overflow-hidden rounded-md bg-surface-elevated ${position === 0 ? "aspect-[3/4]" : "aspect-square sm:mt-8"}`}
            >
              <MediaFill media={item} />
            </li>
          ))}
        </ul>
      ) : null}
      {data.recentJobs.length === 0 ? (
        <EmptyNote>
          Nothing generated yet.{" "}
          <Link className={`rounded-sm text-foreground underline underline-offset-4 ${focusRing}`} href="/generator">
            Open the Generator
          </Link>
        </EmptyNote>
      ) : (
        <ul className="mt-6 divide-y divide-border-subtle border-t border-border-subtle">
          {data.recentJobs.slice(0, 4).map((job) => {
            const status = JOB_STATUS_DISPLAY[job.status];
            return (
              <li key={job.id} className="grid grid-cols-[1fr_auto] items-center gap-4 py-2.5">
                <p className="truncate text-small text-foreground">{job.prompt}</p>
                <span className="flex items-center gap-2 font-mono text-caption tracking-[0.08em] text-muted uppercase">
                  <span aria-hidden="true" className={`size-1.5 rounded-full ${status.dot}`} />
                  {status.label}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Tile>
  );
}

function AssetsTile({ completed, media }: { completed: number; media: HomeMedia[] }) {
  const stack = media.slice(0, 3);
  return (
    <Tile className="md:col-span-6 lg:col-span-4" index="05" label="Asset library">
      <Link className={`mt-6 flex flex-1 flex-col justify-between gap-8 rounded-md ${focusRing}`} href="/assets">
        <div className="relative h-36">
          {stack.length ? (
            stack.map((item, position) => (
              <span
                key={item.id}
                className="absolute top-0 h-32 w-28 overflow-hidden rounded-md border border-background bg-surface-elevated shadow-lg transition-transform duration-300 group-hover/tile:translate-x-[var(--spread)] motion-reduce:transition-none"
                style={{ left: `${position * 2.25}rem`, rotate: `${(position - 1) * 4}deg`, "--spread": `${position * 0.75}rem` } as CSSProperties}
              >
                <MediaFill media={item} />
              </span>
            ))
          ) : (
            <span className="flex h-32 w-28 items-center justify-center rounded-md border border-dashed border-border text-caption text-muted">
              Empty
            </span>
          )}
        </div>
        <span className="flex items-end justify-between gap-4">
          <span>
            <span className="block text-display leading-none font-bold tracking-tight text-foreground tabular-nums">{completed}</span>
            <span className="mt-1 block text-small font-light text-secondary">finished outputs</span>
          </span>
          <span className="group inline-flex items-center gap-2 text-ui font-medium text-foreground">
            Browse <Arrow />
          </span>
        </span>
      </Link>
    </Tile>
  );
}

function ProjectsTile({ data }: { data: DashboardData }) {
  return (
    <Tile className="md:col-span-6 lg:col-span-12" index="06" label="Recent projects">
      {data.recentProjects.length === 0 ? (
        <EmptyNote>
          No active projects yet.{" "}
          <Link className={`rounded-sm text-foreground underline underline-offset-4 ${focusRing}`} href="/projects/new">
            Create a project
          </Link>
        </EmptyNote>
      ) : (
        <ol className="mt-6 grid gap-px overflow-hidden rounded-md border border-border-subtle bg-border-subtle sm:grid-cols-2 lg:grid-cols-5">
          {data.recentProjects.map((project, position) => (
            <li key={project.id}>
              <Link
                className={`flex h-full flex-col justify-between gap-8 bg-surface p-4 transition-colors hover:bg-surface-elevated ${focusRing}`}
                href={`/projects/${project.id}`}
              >
                <span className="font-mono text-caption text-muted">{String(position + 1).padStart(2, "0")}</span>
                <span className="min-w-0">
                  <span className="block truncate text-body font-semibold text-foreground">{project.name}</span>
                  <span className="mt-1 block text-caption font-light text-muted">
                    Updated {formatDateTime(project.updatedAt)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
      <Link
        className={`group mt-4 inline-flex w-fit items-center gap-2 rounded-sm text-small text-secondary hover:text-foreground ${focusRing}`}
        href="/projects"
      >
        All projects <Arrow />
      </Link>
    </Tile>
  );
}

function MediaFill({ media, priority = false }: { media: HomeMedia; priority?: boolean }) {
  return media.kind === "video" ? (
    <video
      aria-label={media.prompt}
      autoPlay
      className="absolute inset-0 h-full w-full object-cover"
      loop
      muted
      playsInline
      preload="metadata"
      src={media.url}
    />
  ) : (
    <Image
      alt={media.prompt}
      className="object-cover transition-transform duration-500 group-hover/tile:scale-[1.03] motion-reduce:transition-none"
      fill
      priority={priority}
      sizes="(max-width: 1024px) 100vw, 40vw"
      src={media.url}
      unoptimized
    />
  );
}

function Arrow() {
  return (
    <svg
      aria-hidden="true"
      className="size-4 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.6"
      viewBox="0 0 24 24"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function EmptyNote({ children }: { children: ReactNode }) {
  return (
    <p className="mt-6 rounded-md border border-dashed border-border-subtle px-4 py-6 text-ui text-muted">
      {children}
    </p>
  );
}
