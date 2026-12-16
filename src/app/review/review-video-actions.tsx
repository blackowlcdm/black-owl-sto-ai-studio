"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";

/** Formats a timestamp in the viewer's own time zone. */
export function LocalTime({ value }: { value: string }) {
  const text = new Intl.DateTimeFormat(undefined, {
    // dateStyle/timeStyle cannot be combined with timeZoneName.
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(value));
  // The server renders in its own zone; the browser re-renders in the viewer's.
  return <time dateTime={value} suppressHydrationWarning>{text}</time>;
}

export function CopyPromptButton({ prompt }: { prompt: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setState("copied");
    } catch {
      setState("failed");
    }
    window.setTimeout(() => setState("idle"), 2000);
  }

  return (
    <Button onClick={copy} size="md" type="button" variant="outline">
      <span aria-live="polite">
        {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy prompt"}
      </span>
    </Button>
  );
}

type RegenerateState =
  | { phase: "idle" }
  | { phase: "estimating" }
  | { phase: "confirm"; modelName: string; usd: string | null; note: string | null }
  | { phase: "submitting"; modelName: string; usd: string | null }
  | { phase: "started" }
  | { phase: "error"; message: string };

/**
 * Re-generates one of the viewer's own videos with the same prompt, source
 * image, end frame, settings, and project, after showing the estimate.
 */
export type StartedVideoJob = { id: string; status: string; createdAt: string; error: string | null; retryAllowed?: boolean };

export function RegenerateButton({
  jobId,
  onStarted,
}: {
  jobId: string;
  /** When set, the new job is handed over and the button resets instead of linking to Queue. */
  onStarted?: (job: StartedVideoJob) => void;
}) {
  const [state, setState] = useState<RegenerateState>({ phase: "idle" });
  const endpoint = `/api/video-jobs/${encodeURIComponent(jobId)}/regenerate`;

  async function post(body: Record<string, unknown>) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => null) as
      { usd?: string; modelName?: string; error?: string; job?: StartedVideoJob } | null;
    return { response, payload };
  }

  async function prepare() {
    setState({ phase: "estimating" });
    try {
      const { response, payload } = await post({ mode: "estimate" });
      if (response.ok && payload?.usd && payload.modelName) {
        setState({ phase: "confirm", modelName: payload.modelName, usd: payload.usd, note: null });
        return;
      }
      // 409/404: the video cannot be re-generated at all.
      if (response.status === 404 || response.status === 409 || response.status === 401) {
        setState({ phase: "error", message: payload?.error ?? "This video cannot be re-generated." });
        return;
      }
      setState({ phase: "confirm", modelName: "the same model", usd: null, note: payload?.error ?? "The cost estimate is unavailable." });
    } catch {
      setState({ phase: "error", message: "The re-generation could not be prepared. Check your connection." });
    }
  }

  async function confirm(modelName: string, usd: string | null) {
    setState({ phase: "submitting", modelName, usd });
    try {
      const { response, payload } = await post({ mode: "create", idempotencyKey: crypto.randomUUID() });
      if (!response.ok) {
        setState({ phase: "error", message: payload?.error ?? "The re-generation could not be started." });
        return;
      }
      if (onStarted && payload?.job) {
        onStarted(payload.job);
        setState({ phase: "idle" });
        return;
      }
      setState({ phase: "started" });
    } catch {
      setState({ phase: "error", message: "The re-generation could not be started. Check your connection." });
    }
  }

  if (state.phase === "confirm" || state.phase === "submitting") {
    const submitting = state.phase === "submitting";
    return (
      <div className="w-full space-y-2 rounded-md border border-border bg-surface-elevated p-3" role="group" aria-label="Confirm re-generation">
        <p className="text-small text-foreground">
          {`Generate a new video with ${state.modelName}`}
          {state.usd ? ` for about US$${state.usd}?` : "?"}
          {" "}It is charged to the Higgsfield account when it succeeds.
        </p>
        {state.phase === "confirm" && state.note ? <p className="text-caption text-muted">{state.note}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={submitting}
            isLoading={submitting}
            onClick={() => confirm(state.modelName, state.usd)}
            size="sm"
            type="button"
          >
            Confirm re-generate
          </Button>
          <Button disabled={submitting} onClick={() => setState({ phase: "idle" })} size="sm" type="button" variant="ghost">
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  if (state.phase === "started") {
    return (
      <p className="w-full text-small text-secondary" role="status">
        Re-generation started.{" "}
        <Link className="text-foreground underline underline-offset-2" href="/queue">Track it in Queue &amp; History</Link>.
        It appears here when it completes.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <Button
        disabled={state.phase === "estimating"}
        isLoading={state.phase === "estimating"}
        onClick={prepare}
        size="md"
        type="button"
        variant="secondary"
      >
        Re-generate
      </Button>
      {state.phase === "error" ? <p className="max-w-64 text-small text-red-300" role="alert">{state.message}</p> : null}
    </div>
  );
}
