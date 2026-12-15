import {
  validateHiggsfieldI2vSettings,
  type HiggsfieldFieldSpec,
  type HiggsfieldI2vModel,
} from "./providers/higgsfield-i2v-catalog";

export type HiggsfieldI2vModelId = HiggsfieldI2vModel["id"];
export type HiggsfieldFormValues = Record<string, string>;
export type HiggsfieldSettings = Record<string, string | number | boolean>;

export function defaultHiggsfieldFormValues(model: HiggsfieldI2vModel): HiggsfieldFormValues {
  return Object.fromEntries(
    Object.entries(model.fields).map(([name, spec]) => [name, spec.kind === "seed" ? "" : String(spec.default)]),
  );
}

/** Converts form strings into typed settings and validates them against the catalog. */
export function toHiggsfieldSettings(
  model: HiggsfieldI2vModel,
  values: HiggsfieldFormValues,
): { ok: true; settings: HiggsfieldSettings } | { ok: false; message: string } {
  const raw: Record<string, unknown> = {};
  for (const [name, spec] of Object.entries(model.fields)) {
    const value = values[name] ?? "";
    if (spec.kind === "seed" && value.trim() === "") continue;
    if (spec.kind === "enum") {
      raw[name] = spec.values.find((option) => String(option) === value) ?? value;
    } else if (spec.kind === "boolean") {
      raw[name] = value === "true";
    } else if (spec.kind === "text") {
      raw[name] = value;
    } else {
      raw[name] = value.trim() === "" ? Number.NaN : Number(value);
    }
  }
  const result = validateHiggsfieldI2vSettings(model, raw);
  if (result.ok) return result;
  const spec = result.field ? model.fields[result.field] : undefined;
  return { ok: false, message: spec ? `${spec.label}: ${rangeHint(spec)}` : "Review the video settings." };
}

function rangeHint(spec: HiggsfieldFieldSpec) {
  switch (spec.kind) {
    case "integer":
    case "seed":
      return `enter a whole number from ${spec.min} to ${spec.max}.`;
    case "number":
      return `enter a number from ${spec.min} to ${spec.max} in steps of ${spec.step}.`;
    case "text":
      return `use at most ${spec.maxLength} characters.`;
    default:
      return "choose one of the listed options.";
  }
}
