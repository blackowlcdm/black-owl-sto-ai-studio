"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import {
  deletePromptAction,
  setPromptFavoriteAction,
} from "@/app/prompts/actions";

export function PromptFavoriteButton({
  promptId,
  initialFavorite,
  previewMode,
  onChange,
}: {
  promptId: string;
  initialFavorite: boolean;
  previewMode: boolean;
  onChange?: (favorite: boolean) => void;
}) {
  const [favorite, setFavorite] = useState(initialFavorite);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function toggleFavorite() {
    if (pending) {
      return;
    }

    const nextFavorite = !favorite;
    setMessage("");
    if (previewMode) {
      setFavorite(nextFavorite);
      onChange?.(nextFavorite);
      setMessage("Preview only; this change is not saved.");
      return;
    }

    setPending(true);
    try {
      const result = await setPromptFavoriteAction(promptId, nextFavorite);
      if ("error" in result) {
        setMessage(result.error);
        return;
      }

      setFavorite(nextFavorite);
      onChange?.(nextFavorite);
    } catch {
      setMessage("Unable to update the favorite. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        aria-pressed={favorite}
        disabled={pending}
        isLoading={pending}
        onClick={toggleFavorite}
        size="sm"
        type="button"
        variant="outline"
      >
        {favorite ? "Unfavorite" : "Favorite"}
      </Button>
      {message ? (
        <span
          aria-live="polite"
          className="text-small text-muted"
          role="status"
        >
          {message}
        </span>
      ) : null}
    </div>
  );
}

export function PromptDeleteButton({
  promptId,
  previewMode,
  onDeleted,
}: {
  promptId: string;
  previewMode: boolean;
  onDeleted?: () => void;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function deletePrompt() {
    if (previewMode || pending) {
      return;
    }
    if (!window.confirm("Delete this prompt? This cannot be undone.")) {
      return;
    }

    setPending(true);
    setMessage("");
    try {
      const result = await deletePromptAction(promptId);
      if ("error" in result) {
        setMessage(result.error);
        return;
      }

      if (onDeleted) {
        onDeleted();
      } else {
        router.push("/prompts");
      }
      router.refresh();
    } catch {
      setMessage("Unable to delete the prompt. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        disabled={previewMode || pending}
        isLoading={pending}
        onClick={deletePrompt}
        size="sm"
        type="button"
        variant="destructive"
      >
        {previewMode ? "Delete disabled in preview" : "Delete"}
      </Button>
      {message ? (
        <span
          aria-live="polite"
          className="text-small text-red-300"
          role="alert"
        >
          {message}
        </span>
      ) : null}
    </div>
  );
}
