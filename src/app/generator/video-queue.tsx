"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  formatElapsed,
  isActiveVideoStatus,
  type GeneratorVideoJob,
  type GeneratorVideoStatus,
} from "@/lib/generator-video-jobs-core";
import { MAX_ACTIVE_VIDEO_JOBS } from "@/lib/generation/higgsfield-video-limits";

import {
  CopyPromptButton,
  LocalTime,
  RegenerateButton,
  type StartedVideoJob,
} from "../review/review-video-actions";

export type VideoQueueItem = Omit<GeneratorVideoJob, "status"> & {
  provider: "higgsfield" | "local_mock";
  /** "submitting" until the server has accepted the job. */
  status: GeneratorVideoStatus | "submitting";
  projectName: string | null;
  /** Source still for local mock results, which have no video file. */
  sourceImageUrl?: string;
  note?: string;
  /** The last status check failed; cleared by the next successful one. */
  checkIssue?: string;
  /** True when this tab submitted the job and can retry it with the same inputs. */
  canResubmit?: boolean;
};

type Filter = "all" | "active" | "done";

const statusLabel: Record<VideoQueueItem["status"], string> = {
  submitting: "Submitting",
  queued: "Queued",
  processing: "Generating",
  completed: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
};

export function isQueueItemActive(item: VideoQueueItem) {
  return item.status === "submitting" || isActiveVideoStatus(item.status);
}

function useNow(enabled: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [enabled]);
  return now;
}

export function VideoQueueStage({
  items,
  selectedId,
  onSelect,
  onCancel,
  onRetry,
  onRegenerated,
  loadError,
}: {
  items: VideoQueueItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onCancel: (id: string) => void;
  onRetry: (id: string) => void;
  onRegenerated: (sourceId: string, job: StartedVideoJob) => void;
  loadError: boolean;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const activeCount = items.filter(isQueueItemActive).length;
  const now = useNow(activeCount > 0);
  const visible = items.filter((item) =>
    filter === "all" ? true : filter === "active" ? isQueueItemActive(item) : !isQueueItemActive(item),
  );
  const selected = items.find((item) => item.id === selectedId) ?? items[0] ?? null;
  // Rail numbers follow creation order: the oldest loaded job is 01.
  const numberOf = (item: VideoQueueItem) => String(items.length - items.indexOf(item)).padStart(2, "0");

  return (
    <section aria-label="Video outputs" className="flex min-w-0 flex-col gap-3 lg:col-span-2 xl:col-span-1">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div aria-label="Show videos" className="inline-flex rounded-full border border-border bg-surface p-1" role="group">
          {([
            ["all", `All ${items.length}`],
            ["active", `In progress ${activeCount}`],
            ["done", "Finished"],
          ] as const).map(([value, label]) => (
            <button
              aria-pressed={filter === value}
              className={[
                "h-8 rounded-full px-3 text-small font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
                filter === value ? "bg-foreground text-background" : "text-secondary hover:text-foreground",
              ].join(" ")}
              key={value}
              onClick={() => setFilter(value)}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
        <p className="font-mono text-caption tracking-[0.12em] text-muted uppercase">
          {activeCount}/{MAX_ACTIVE_VIDEO_JOBS} running · keeps going if you leave
        </p>
      </div>

      {loadError ? (
        <p className="rounded-md border border-red-400/30 bg-red-400/5 px-3 py-2 text-small text-red-200" role="alert">
          Your earlier videos could not be loaded. New jobs still appear here; reload to try again.
        </p>
      ) : null}

      <div className="grid min-w-0 gap-3 md:grid-cols-[minmax(0,1fr)_6.5rem]">
        <Viewer
          item={selected}
          now={now}
          number={selected ? numberOf(selected) : null}
          onCancel={onCancel}
          onRegenerated={onRegenerated}
          onRetry={onRetry}
        />

        <nav aria-label="Video queue" className="min-w-0">
          {visible.length === 0 ? (
            <p className="rounded-md border border-dashed border-border-subtle px-3 py-4 text-caption text-muted">
              {items.length === 0 ? "Generated videos line up here." : "Nothing in this view."}
            </p>
          ) : (
            <ol className="flex gap-2 overflow-x-auto pb-1 md:max-h-[calc(100dvh-14rem)] md:flex-col md:overflow-x-hidden md:overflow-y-auto md:pr-1">
              {visible.map((item) => (
                <li className="shrink-0" key={item.id}>
                  <RailItem
                    item={item}
                    number={numberOf(item)}
                    onSelect={() => onSelect(item.id)}
                    selected={item.id === selected?.id}
                  />
                </li>
              ))}
            </ol>
          )}
        </nav>
      </div>
    </section>
  );
}

function RailItem({
  item,
  number,
  selected,
  onSelect,
}: {
  item: VideoQueueItem;
  number: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const active = isQueueItemActive(item);
  return (
    <button
      aria-label={`Video ${number}: ${statusLabel[item.status]}. ${item.prompt}`}
      aria-pressed={selected}
      className={[
        "group flex w-24 flex-col gap-1 rounded-md p-1 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
        selected ? "bg-surface-elevated ring-1 ring-primary-action" : "hover:bg-surface",
      ].join(" ")}
      onClick={onSelect}
      type="button"
    >
      <span className="relative block aspect-video overflow-hidden rounded-sm bg-surface-elevated">
        {item.status === "completed" && item.videoUrl ? (
          <video aria-hidden="true" className="h-full w-full object-cover" muted playsInline preload="metadata" src={`${item.videoUrl}#t=0.1`} />
        ) : item.status === "completed" && item.sourceImageUrl ? (
          <Image alt="" className="object-cover" fill sizes="96px" src={item.sourceImageUrl} unoptimized />
        ) : (
          <span className="flex h-full items-center justify-center">
            {active ? (
              <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-primary-action border-r-transparent motion-reduce:animate-none" />
            ) : (
              <span aria-hidden="true" className={item.status === "failed" ? "text-red-300" : "text-muted"}>
                {item.status === "failed" ? "!" : "—"}
              </span>
            )}
          </span>
        )}
      </span>
      <span className="flex items-center justify-between gap-1 font-mono text-caption">
        <span className={selected ? "text-foreground" : "text-muted"}>{number}</span>
        <span className={active ? "text-primary-action" : item.status === "failed" ? "text-red-300" : "text-muted"}>
          {statusLabel[item.status]}
        </span>
      </span>
    </button>
  );
}

function Viewer({
  item,
  number,
  now,
  onCancel,
  onRetry,
  onRegenerated,
}: {
  item: VideoQueueItem | null;
  number: string | null;
  now: number;
  onCancel: (id: string) => void;
  onRetry: (id: string) => void;
  onRegenerated: (sourceId: string, job: StartedVideoJob) => void;
}) {
  if (!item) {
    return (
      <div className="flex aspect-video min-h-[260px] items-center justify-center rounded-lg bg-surface">
        <EmptyState
          className="min-h-full"
          title="Your videos appear here"
          description="Pick a first frame, write a motion prompt, and generate. You can queue several videos and leave the page while they run."
        />
      </div>
    );
  }

  const active = isQueueItemActive(item);
  return (
    <article aria-label={`Video ${number}`} className="flex min-w-0 flex-col gap-3">
      <div className="relative flex aspect-video min-h-[260px] w-full items-center justify-center overflow-hidden rounded-lg bg-surface">
        {item.status === "completed" && item.videoUrl ? (
          <video
            aria-label={`Generated ${item.modelLabel} video`}
            className="h-full w-full object-contain"
            controls
            key={item.videoUrl}
            playsInline
            preload="metadata"
            src={item.videoUrl}
          />
        ) : item.status === "completed" && item.provider === "local_mock" && item.sourceImageUrl ? (
          <>
            <Image alt="Source still of the mock job" className="object-contain" fill sizes="(max-width: 1280px) 100vw, 60vw" src={item.sourceImageUrl} unoptimized />
            <p className="absolute inset-x-0 bottom-0 bg-black/70 px-4 py-3 text-caption text-white">
              Mock job completed · input still shown, no video file was created.
            </p>
          </>
        ) : active ? (
          <div aria-live="polite" className="flex flex-col items-center gap-3 px-6 text-center" role="status">
            <span aria-hidden="true" className="size-8 animate-spin rounded-full border-2 border-primary-action border-r-transparent motion-reduce:animate-none" />
            <p className="text-ui font-medium text-foreground">
              {item.status === "submitting" ? `Submitting to ${item.modelLabel}...` : `${item.modelLabel} is ${item.status === "queued" ? "queued" : "generating"}`}
            </p>
            {item.status !== "submitting" ? (
              <p className="font-mono text-caption text-muted" suppressHydrationWarning>
                {formatElapsed(item.createdAt, now)} elapsed
              </p>
            ) : null}
            {item.checkIssue ? (
              <p className="max-w-sm text-caption text-red-200">
                Status check failed: {item.checkIssue} Retrying every 5 seconds.
              </p>
            ) : null}
            <p className="max-w-sm text-caption text-muted">
              You can start another video or leave this page. It keeps running and shows up here when you come back.
            </p>
            {item.provider === "higgsfield" && item.status !== "submitting" && !item.cancellationUnavailable ? (
              <Button onClick={() => onCancel(item.id)} size="sm" type="button" variant="outline">
                Request cancellation
              </Button>
            ) : null}
          </div>
        ) : item.status === "completed" ? (
          <div className="px-6 text-center" role="alert">
            <p className="text-ui font-medium text-foreground">Video completed, playback unavailable</p>
            <p className="mt-1 text-caption text-muted">The private link could not be created. Reload the page to try again.</p>
          </div>
        ) : (
          <div className="flex max-w-md flex-col items-center gap-3 px-6 text-center" role={item.status === "failed" ? "alert" : "status"}>
            <p className="text-ui font-medium text-foreground">
              {item.status === "failed" ? `${item.modelLabel} job failed` : `${item.modelLabel} job cancelled`}
            </p>
            <p className="text-small text-muted">
              {item.status === "failed" ? item.error ?? "The provider did not return a video." : "No video was created."}
            </p>
            {item.canResubmit && item.retryAllowed ? (
              <Button onClick={() => onRetry(item.id)} size="sm" type="button" variant="outline">
                Retry with the same inputs
              </Button>
            ) : null}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3 border-t border-border-subtle pt-3">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-caption tracking-[0.08em] text-muted uppercase">
          <span className="text-foreground">{number}</span>
          <span>{item.modelLabel}</span>
          <span><LocalTime value={item.createdAt} /></span>
          <span>{item.projectName ?? "No project"}</span>
          {item.provider === "local_mock" ? <span>Local mock</span> : null}
        </p>
        <p className="line-clamp-3 text-small text-secondary">{item.prompt}</p>
        {item.note ? <p className="text-caption text-muted">{item.note}</p> : null}
        {item.status === "completed" && item.provider === "higgsfield" ? (
          <div className="flex flex-wrap items-start gap-2">
            <DownloadVideoButton jobId={item.id} number={number ?? "video"} />
            <CopyPromptButton prompt={item.prompt} />
            <RegenerateButton jobId={item.id} onStarted={(job) => onRegenerated(item.id, job)} />
          </div>
        ) : item.prompt ? (
          <div className="flex flex-wrap gap-2">
            <CopyPromptButton prompt={item.prompt} />
          </div>
        ) : null}
      </div>
    </article>
  );
}

function DownloadVideoButton({ jobId, number }: { jobId: string; number: string }) {
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");

  async function download() {
    setState("loading");
    try {
      // A fresh short-lived link, then a same-tab file download.
      const response = await fetch(`/api/video-jobs/${encodeURIComponent(jobId)}`);
      const payload = await response.json() as { job?: { videoUrl: string | null } };
      if (!response.ok || !payload.job?.videoUrl) throw new Error("No link");
      const file = await fetch(payload.job.videoUrl);
      if (!file.ok) throw new Error("Download failed");
      const blobUrl = URL.createObjectURL(await file.blob());
      const anchor = document.createElement("a");
      anchor.href = blobUrl;
      anchor.download = `sto-video-${number}-${jobId.slice(0, 8)}.mp4`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
      setState("idle");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Button disabled={state === "loading"} isLoading={state === "loading"} onClick={download} size="md" type="button">
        Download
      </Button>
      {state === "failed" ? <p className="text-small text-red-300" role="alert">Download failed. Try again.</p> : null}
    </div>
  );
}
