"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";

/** Requests cancellation through the existing owner-checked video job API. */
export function CancelJobButton({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRefreshing, startRefresh] = useTransition();

  async function cancel() {
    setError(null);
    setIsSubmitting(true);
    try {
      const response = await fetch(
        `/api/video-jobs/${encodeURIComponent(jobId)}/cancel`,
        { method: "POST" },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        setError(body?.error ?? "Cancellation could not be requested.");
        // 503 means the request was recorded but the worker did not confirm it;
        // 409 means the job already finished. Either way the row is stale.
        if (response.status === 503 || response.status === 409) {
          startRefresh(() => router.refresh());
        }
        return;
      }
      startRefresh(() => router.refresh());
    } catch {
      setError("Cancellation could not be requested. Check your connection.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant="destructive"
        isLoading={isSubmitting || isRefreshing}
        disabled={isSubmitting || isRefreshing}
        onClick={cancel}
      >
        Cancel
      </Button>
      {error ? (
        <p role="alert" className="max-w-56 text-right text-small text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}
