"use client";

import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  toHiggsfieldSettings,
  type HiggsfieldFormValues,
  type HiggsfieldI2vModelId,
} from "@/lib/generation/higgsfield-form";
import {
  getHiggsfieldI2vModel,
  HIGGSFIELD_I2V_MODELS,
  type HiggsfieldI2vModel,
} from "@/lib/generation/providers/higgsfield-i2v-catalog";

export {
  defaultHiggsfieldFormValues,
  toHiggsfieldSettings,
  type HiggsfieldFormValues,
  type HiggsfieldI2vModelId,
  type HiggsfieldSettings,
} from "@/lib/generation/higgsfield-form";

const controlClass =
  "h-9 w-full rounded-md border border-border bg-surface-elevated px-2 text-small text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring";

const families = [...new Set(HIGGSFIELD_I2V_MODELS.map((model) => model.family))];

export const defaultHiggsfieldModel = HIGGSFIELD_I2V_MODELS[0];

type Estimate =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready"; usd: string }
  | { state: "error"; message: string };

export function HiggsfieldVideoSettings({
  modelId,
  values,
  disabled,
  onModelChange,
  onValuesChange,
  hasSource,
  resolveSourceAssetId,
  resolveEndAssetId,
  endFrameKey,
  endFrameSlot,
}: {
  hasSource: boolean;
  /** Returns the owned source asset id, uploading a local file first if needed. */
  resolveSourceAssetId: () => Promise<string>;
  /** Returns the owned end frame asset id, or null when no end frame is chosen. */
  resolveEndAssetId: () => Promise<string | null>;
  /** Changes whenever the chosen end frame changes, to reset a stale estimate. */
  endFrameKey: string;
  /** End frame picker, shown only for models that support one. */
  endFrameSlot: ReactNode;
  modelId: HiggsfieldI2vModelId;
  values: HiggsfieldFormValues;
  disabled: boolean;
  onModelChange: (model: HiggsfieldI2vModel) => void;
  onValuesChange: (values: HiggsfieldFormValues) => void;
}) {
  const model = getHiggsfieldI2vModel(modelId) ?? defaultHiggsfieldModel;
  const [estimateState, setEstimateState] = useState<{ endFrameKey: string; value: Estimate }>(
    { endFrameKey, value: { state: "idle" } },
  );
  // An estimate made for a different end frame is stale and not shown.
  const estimate: Estimate = estimateState.endFrameKey === endFrameKey ? estimateState.value : { state: "idle" };
  function setEstimate(value: Estimate) {
    setEstimateState({ endFrameKey, value });
  }

  function updateValue(name: string, value: string) {
    setEstimate({ state: "idle" });
    onValuesChange({ ...values, [name]: value });
  }

  async function requestEstimate() {
    const settings = toHiggsfieldSettings(model, values);
    if (!settings.ok) {
      setEstimate({ state: "error", message: settings.message });
      return;
    }
    setEstimate({ state: "loading" });
    try {
      const sourceAssetId = await resolveSourceAssetId();
      const endAssetId = await resolveEndAssetId();
      const response = await fetch("/api/video-jobs/estimate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          modelId: model.id,
          sourceAssetId,
          ...(endAssetId ? { endAssetId } : {}),
          settings: settings.settings,
        }),
      });
      const payload = await response.json() as { usd?: string; error?: string };
      if (!response.ok || typeof payload.usd !== "string") {
        throw new Error(payload.error ?? "The estimate is unavailable.");
      }
      setEstimate({ state: "ready", usd: payload.usd });
    } catch (error) {
      setEstimate({ state: "error", message: error instanceof Error ? error.message : "The estimate is unavailable." });
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <label className="shrink-0 text-ui font-medium text-foreground" htmlFor="video-model">
          <span className="mr-2 font-mono text-caption text-primary-action">04</span>Model
        </label>
        <select
          className="h-9 w-56 rounded-md border border-border bg-surface px-3 text-small text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          disabled={disabled}
          id="video-model"
          onChange={(event) => {
            const next = getHiggsfieldI2vModel(event.target.value);
            if (!next) return;
            setEstimate({ state: "idle" });
            onModelChange(next);
          }}
          value={model.id}
        >
          {families.map((family) => (
            <optgroup key={family} label={family}>
              {HIGGSFIELD_I2V_MODELS.filter((option) => option.family === family).map((option) => (
                <option key={option.id} value={option.id}>{option.name}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      <details className="border-t border-border-subtle pt-2" open>
        <summary className="cursor-pointer text-small font-medium text-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring">
          {model.name} settings
        </summary>
        <div className="grid grid-cols-2 gap-3 pt-3">
          {Object.entries(model.fields).map(([name, spec]) => {
            const id = `video-setting-${name}`;
            const value = values[name] ?? "";
            if (spec.kind === "boolean") {
              return (
                <label className="flex min-h-9 items-center gap-2 self-end text-small text-secondary" htmlFor={id} key={name}>
                  <input
                    checked={value === "true"}
                    className="size-4 accent-[var(--color-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                    disabled={disabled}
                    id={id}
                    onChange={(event) => updateValue(name, String(event.target.checked))}
                    type="checkbox"
                  />
                  {spec.label}
                </label>
              );
            }
            return (
              <div className={spec.kind === "text" ? "col-span-2 space-y-1" : "space-y-1"} key={name}>
                <label className="text-caption font-medium text-muted" htmlFor={id}>{spec.label}</label>
                {spec.kind === "enum" ? (
                  <select className={controlClass} disabled={disabled} id={id} onChange={(event) => updateValue(name, event.target.value)} value={value}>
                    {spec.values.map((option) => (
                      <option key={String(option)} value={String(option)}>{String(option)}</option>
                    ))}
                  </select>
                ) : spec.kind === "text" ? (
                  <input className={controlClass} disabled={disabled} id={id} maxLength={spec.maxLength} onChange={(event) => updateValue(name, event.target.value)} type="text" value={value} />
                ) : (
                  <input
                    className={controlClass}
                    disabled={disabled}
                    id={id}
                    inputMode={spec.kind === "number" ? "decimal" : "numeric"}
                    max={spec.max}
                    min={spec.min}
                    onChange={(event) => updateValue(name, event.target.value)}
                    placeholder={spec.kind === "seed" ? "Random" : undefined}
                    step={spec.kind === "number" ? spec.step : 1}
                    type="number"
                    value={value}
                  />
                )}
              </div>
            );
          })}
        </div>
        {!("resolution" in model.fields) ? (
          <p className="pt-2 text-caption text-muted">
            {"mode" in model.fields
              ? "Resolution follows the quality mode above."
              : `${model.name} has no separate resolution setting; output quality is set by the model variant (for example Standard, Pro, or 4K). Choose another variant or model for a different resolution.`}
          </p>
        ) : null}
      </details>

      {endFrameSlot}

      <div className="flex flex-wrap items-center gap-3 border-t border-border-subtle pt-2">
        <Button disabled={disabled || !hasSource || estimate.state === "loading"} isLoading={estimate.state === "loading"} onClick={requestEstimate} size="sm" type="button" variant="secondary">
          Estimate cost
        </Button>
        <p className="text-caption text-muted" role="status">
          {estimate.state === "ready"
            ? `Higgsfield estimate: about US$${estimate.usd} per video. Failed or NSFW-blocked jobs are not charged.`
            : estimate.state === "error"
              ? estimate.message
              : estimate.state === "loading"
                ? "Asking Higgsfield for an estimate..."
                : hasSource
                  ? "Each successful video is charged to the Higgsfield account balance."
                  : "Select a source image to estimate the cost."}
        </p>
      </div>
    </div>
  );
}
