"use client";

import Image from "next/image";
import { useRef, useState, type ChangeEvent } from "react";

import { Button } from "@/components/ui/button";

export type EndFrameOption = { key: string; url: string; label: string; assetId: string };

export type EndFrameSelection =
  | { kind: "history"; key: string; url: string; label: string; assetId: string }
  | { kind: "local"; localId: string; url: string; label: string; file: File };

// Uploaded end frames go through the same owned-upload route as source
// images, which accepts PNG and JPEG only.
const END_FRAME_TYPES = new Set(["image/png", "image/jpeg"]);
const END_FRAME_MAX_BYTES = 25 * 1024 * 1024;

const tileClass =
  "group w-28 shrink-0 overflow-hidden rounded-md border bg-surface text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring";

export function HiggsfieldEndFramePicker({
  modelName,
  options,
  selected,
  disabled,
  onSelect,
  onLocalPreview,
}: {
  modelName: string;
  options: readonly EndFrameOption[];
  selected: EndFrameSelection | null;
  disabled: boolean;
  onSelect: (selection: EndFrameSelection | null) => void;
  /** Receives object URLs created here so the owner can revoke them later. */
  onLocalPreview: (url: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (!END_FRAME_TYPES.has(file.type)) {
      setError("End frames must be PNG or JPEG images.");
      return;
    }
    if (file.size < 1 || file.size > END_FRAME_MAX_BYTES) {
      setError("End frames must be 25 MiB or smaller.");
      return;
    }
    const url = URL.createObjectURL(file);
    onLocalPreview(url);
    setError(null);
    onSelect({ kind: "local", localId: `end-${crypto.randomUUID()}`, url, label: file.name, file });
  }

  const localSelection = selected?.kind === "local" ? selected : null;

  return (
    <section aria-labelledby="video-end-frame-heading" className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-ui font-medium text-foreground" id="video-end-frame-heading">
          <span className="mr-2 font-mono text-caption text-primary-action">02</span>Last frame <span className="font-normal text-muted">(optional)</span>
        </h3>
        {selected ? (
          <Button disabled={disabled} onClick={() => onSelect(null)} size="sm" type="button" variant="ghost">
            Clear end frame
          </Button>
        ) : null}
      </div>
      <p className="text-caption text-muted">
        {selected
          ? `${modelName} will animate from the source image to "${selected.label}".`
          : `Pick a last frame and ${modelName} animates from the source image to it. Leave empty for a normal image-to-video.`}
      </p>
      <div aria-label="End frame choices" className="flex max-w-full gap-2 overflow-x-auto pb-2" role="group">
        {options.map((option) => {
          const isSelected = selected?.kind === "history" && selected.key === option.key;
          return (
            <button
              aria-label={`Use as end frame: ${option.label}`}
              aria-pressed={isSelected}
              className={[
                tileClass,
                isSelected ? "border-primary-action ring-2 ring-primary-action/50" : "border-border-subtle hover:border-border",
              ].join(" ")}
              disabled={disabled}
              key={option.key}
              onClick={() => onSelect({ kind: "history", ...option })}
              type="button"
            >
              <span className="relative block aspect-[16/10] bg-surface-elevated">
                <Image alt="" className="object-cover" fill sizes="112px" src={option.url} unoptimized />
                {isSelected ? (
                  <span className="absolute left-1.5 top-1.5 rounded-sm bg-primary-action px-1 py-0.5 text-caption font-medium text-primary-action-foreground">
                    End
                  </span>
                ) : null}
              </span>
              <span className="block truncate px-2 py-1.5 text-caption text-foreground">{option.label}</span>
            </button>
          );
        })}

        {localSelection ? (
          <button
            aria-label={`Use as end frame: ${localSelection.label}`}
            aria-pressed="true"
            className={`${tileClass} border-primary-action ring-2 ring-primary-action/50`}
            disabled={disabled}
            onClick={() => onSelect(localSelection)}
            type="button"
          >
            <span className="relative block aspect-[16/10] bg-surface-elevated">
              <Image alt="" className="object-cover" fill sizes="112px" src={localSelection.url} unoptimized />
              <span className="absolute left-1.5 top-1.5 rounded-sm bg-primary-action px-1 py-0.5 text-caption font-medium text-primary-action-foreground">
                End
              </span>
            </span>
            <span className="block truncate px-2 py-1.5 text-caption text-foreground">This device · {localSelection.label}</span>
          </button>
        ) : null}

        <button
          aria-label="Upload an end frame from this device"
          className="flex w-28 shrink-0 flex-col overflow-hidden rounded-md border border-dashed border-border text-center text-caption text-secondary transition-colors hover:border-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-50"
          disabled={disabled}
          onClick={() => fileInputRef.current?.click()}
          type="button"
        >
          <span className="flex aspect-[16/10] w-full flex-col items-center justify-center gap-1 bg-surface">
            <span aria-hidden="true" className="text-lg leading-none">+</span>
            <span>Upload end frame</span>
          </span>
        </button>
      </div>
      <input
        accept="image/jpeg,image/png"
        aria-label="Choose a local end frame image"
        className="sr-only"
        onChange={handleFile}
        ref={fileInputRef}
        type="file"
      />
      {error ? <p className="text-small text-red-200" role="alert">{error}</p> : null}
    </section>
  );
}
