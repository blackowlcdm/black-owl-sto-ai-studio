// Declarative catalog of Higgsfield single-image image-to-video endpoints.
// Field specs are copied from the official model pages on docs.higgsfield.ai
// (read 2026-12-16; each entry links its page). Adding a model means adding an
// entry here; the generic validator and request builder below do the rest.
//
// Batch 1 deliberately omits fields that need extra product work: Kling
// elements, multi-shot prompts, and audio inputs. An optional end (last) frame
// is supported where the model page documents one (endFrameField). The prompt is
// always required by this app even where the provider marks it optional.

export type HiggsfieldFieldSpec =
  | { kind: "enum"; label: string; values: readonly (string | number)[]; default: string | number }
  | { kind: "integer"; label: string; min: number; max: number; default: number }
  | { kind: "number"; label: string; min: number; max: number; step: number; default: number }
  | { kind: "boolean"; label: string; default: boolean }
  | { kind: "text"; label: string; maxLength: number; default: string }
  | { kind: "seed"; label: string; min: number; max: number };

export const HIGGSFIELD_END_FRAME_FIELDS = ["last_frame_url", "last_image_url", "end_image_url"] as const;
export type HiggsfieldEndFrameField = (typeof HIGGSFIELD_END_FRAME_FIELDS)[number];

export type HiggsfieldI2vModel = {
  id: `higgsfield-${string}`;
  name: string;
  family: string;
  path: string;
  sourceField: "image_url" | "first_frame_url";
  // Request field for an optional end (last) frame image; absent when unsupported.
  endFrameField?: HiggsfieldEndFrameField;
  promptMinLength: number;
  promptMaxLength: number;
  fields: Readonly<Record<string, HiggsfieldFieldSpec>>;
  docsUrl: string;
};

const DOCS = "https://docs.higgsfield.ai/docs/models";

const cfgScale = { kind: "number", label: "CFG scale", min: 0, max: 1, step: 0.01, default: 0.5 } as const;
const negativePrompt = { kind: "text", label: "Negative prompt", maxLength: 2000, default: "" } as const;
const sound = { kind: "enum", label: "Sound", values: ["on", "off"], default: "on" } as const;
const squareAspects = ["16:9", "9:16", "1:1"] as const;
const wanAspects = ["adaptive", "16:9", "4:3", "1:1", "3:4", "9:16"] as const;

const kling25Fields = {
  duration: { kind: "enum", label: "Duration (s)", values: [5, 10], default: 5 },
  cfg_scale: cfgScale,
  negative_prompt: negativePrompt,
} as const;

const kling30Fields = {
  duration: { kind: "integer", label: "Duration (s)", min: 3, max: 15, default: 5 },
  sound,
  cfg_scale: cfgScale,
} as const;

const wan30Fields = {
  duration: { kind: "integer", label: "Duration (s)", min: 2, max: 30, default: 5 },
  resolution: { kind: "enum", label: "Resolution", values: ["480p", "720p", "1080p"], default: "1080p" },
  aspect_ratio: { kind: "enum", label: "Aspect ratio", values: wanAspects, default: "adaptive" },
  generate_audio: { kind: "boolean", label: "Generate audio", default: true },
  enable_thinking: { kind: "boolean", label: "Enable thinking", default: false },
  seed: { kind: "seed", label: "Seed", min: 1, max: 2_147_483_647 },
} as const;

const happyHorseFields = (defaultResolution: "720p" | "1080p") => ({
  duration: { kind: "integer", label: "Duration (s)", min: 2, max: 15, default: 5 },
  resolution: { kind: "enum", label: "Resolution", values: ["720p", "1080p"], default: defaultResolution },
  seed: { kind: "seed", label: "Seed", min: 1, max: 2_147_483_646 },
} as const);

const ltxFields = (fps: readonly number[], resolutions: readonly string[]) => ({
  duration: { kind: "enum", label: "Duration (s)", values: [6, 8, 10], default: 6 },
  fps: { kind: "enum", label: "Frames per second", values: fps, default: 25 },
  resolution: { kind: "enum", label: "Resolution", values: resolutions, default: "720p" },
  aspect_ratio: { kind: "enum", label: "Aspect ratio", values: ["16:9", "9:16"], default: "16:9" },
  generate_audio: { kind: "boolean", label: "Generate audio", default: true },
} as const);

export const HIGGSFIELD_I2V_MODELS: readonly HiggsfieldI2vModel[] = [
  {
    id: "higgsfield-kling-25-pro-i2v", name: "Kling 2.5 Turbo Pro", family: "Kling",
    path: "kling-video/v2.5-turbo/pro/image-to-video", sourceField: "image_url",
    promptMinLength: 1, promptMaxLength: 4000, fields: kling25Fields,
    docsUrl: `${DOCS}/kling-2-5-turbo/pro-image-to-video.md`,
  },
  {
    id: "higgsfield-kling-25-standard-i2v", name: "Kling 2.5 Turbo Standard", family: "Kling",
    path: "kling-video/v2.5-turbo/standard/image-to-video", sourceField: "image_url",
    promptMinLength: 1, promptMaxLength: 4000, fields: kling25Fields,
    docsUrl: `${DOCS}/kling-2-5-turbo/standard-image-to-video.md`,
  },
  {
    id: "higgsfield-kling-26-pro-i2v", name: "Kling 2.6 Pro", family: "Kling",
    path: "kling-video/v2.6/pro/image-to-video", sourceField: "image_url",
    promptMinLength: 1, promptMaxLength: 4000,
    fields: {
      duration: { kind: "enum", label: "Duration (s)", values: [5, 10], default: 5 },
      sound,
      cfg_scale: cfgScale,
      aspect_ratio: { kind: "enum", label: "Aspect ratio", values: squareAspects, default: "16:9" },
    },
    docsUrl: `${DOCS}/kling-2-6/pro-image-to-video.md`,
  },
  {
    id: "higgsfield-kling-30-pro-i2v", name: "Kling 3.0 Pro", family: "Kling",
    path: "kling-video/v3.0/pro/image-to-video", sourceField: "image_url",
    endFrameField: "last_image_url",
    promptMinLength: 1, promptMaxLength: 4000, fields: kling30Fields,
    docsUrl: `${DOCS}/kling-3/pro-image-to-video.md`,
  },
  {
    id: "higgsfield-kling-30-standard-i2v", name: "Kling 3.0 Standard", family: "Kling",
    path: "kling-video/v3.0/std/image-to-video", sourceField: "image_url",
    endFrameField: "last_image_url",
    promptMinLength: 1, promptMaxLength: 4000, fields: kling30Fields,
    docsUrl: `${DOCS}/kling-3/standard-image-to-video.md`,
  },
  {
    id: "higgsfield-kling-30-4k-i2v", name: "Kling 3.0 4K", family: "Kling",
    path: "kling-video/v3.0/4k/image-to-video", sourceField: "image_url",
    endFrameField: "last_image_url",
    promptMinLength: 1, promptMaxLength: 4000, fields: kling30Fields,
    docsUrl: `${DOCS}/kling-3/4k-image-to-video.md`,
  },
  {
    id: "higgsfield-kling-30-turbo-i2v", name: "Kling 3.0 Turbo", family: "Kling",
    path: "kling-video/v3.0-turbo/image-to-video", sourceField: "image_url",
    promptMinLength: 1, promptMaxLength: 4000,
    fields: {
      duration: { kind: "integer", label: "Duration (s)", min: 3, max: 15, default: 5 },
      resolution: { kind: "enum", label: "Resolution", values: ["720p", "1080p"], default: "720p" },
    },
    docsUrl: `${DOCS}/kling-3/turbo-image-to-video.md`,
  },
  {
    id: "higgsfield-kling-o3-first-frame", name: "Kling O3 (first/last frame)", family: "Kling",
    path: "kling-video/o3/first-last-frame", sourceField: "first_frame_url",
    endFrameField: "last_frame_url",
    promptMinLength: 1, promptMaxLength: 4000,
    fields: {
      mode: { kind: "enum", label: "Quality mode", values: ["std", "pro", "4k"], default: "pro" },
      sound: { kind: "enum", label: "Sound", values: ["on", "off"], default: "off" },
      duration: { kind: "integer", label: "Duration (s)", min: 3, max: 15, default: 5 },
      aspect_ratio: { kind: "enum", label: "Aspect ratio", values: squareAspects, default: "16:9" },
    },
    docsUrl: `${DOCS}/kling-o3/first-last-frame.md`,
  },
  {
    id: "higgsfield-kling-omni-first-frame", name: "Kling Omni (first/last frame)", family: "Kling",
    path: "kling-video/omni/first-last-frame", sourceField: "first_frame_url",
    endFrameField: "last_frame_url",
    promptMinLength: 1, promptMaxLength: 4000,
    fields: {
      mode: { kind: "enum", label: "Quality mode", values: ["std", "pro"], default: "pro" },
      duration: { kind: "enum", label: "Duration (s)", values: [5, 10], default: 5 },
      aspect_ratio: { kind: "enum", label: "Aspect ratio", values: squareAspects, default: "16:9" },
    },
    docsUrl: `${DOCS}/kling-omni/first-last-frame.md`,
  },
  {
    id: "higgsfield-seedance-20-i2v", name: "Seedance 2.0", family: "Seedance",
    path: "bytedance/seedance-2.0/image-to-video", sourceField: "image_url",
    endFrameField: "end_image_url",
    promptMinLength: 1, promptMaxLength: 4000,
    fields: {
      duration: { kind: "integer", label: "Duration (s)", min: 4, max: 15, default: 5 },
      resolution: { kind: "enum", label: "Resolution", values: ["480p", "720p", "1080p", "4k"], default: "720p" },
      generate_audio: { kind: "boolean", label: "Generate audio", default: true },
    },
    docsUrl: `${DOCS}/seedance-2/image-to-video.md`,
  },
  {
    id: "higgsfield-seedance-25-i2v", name: "Seedance 2.5", family: "Seedance",
    path: "bytedance/seedance-2.5/image-to-video", sourceField: "image_url",
    endFrameField: "end_image_url",
    promptMinLength: 1, promptMaxLength: 4000,
    fields: {
      duration: { kind: "integer", label: "Duration (s)", min: 4, max: 30, default: 5 },
      resolution: { kind: "enum", label: "Resolution", values: ["480p", "720p", "1080p"], default: "720p" },
      bitrate_mode: { kind: "enum", label: "Bitrate", values: ["standard", "high"], default: "high" },
      generate_audio: { kind: "boolean", label: "Generate audio", default: true },
    },
    docsUrl: `${DOCS}/seedance-2-5/image-to-video.md`,
  },
  {
    id: "higgsfield-wan-26-i2v", name: "Wan 2.6", family: "Wan",
    path: "wan/v2.6/image-to-video", sourceField: "image_url",
    promptMinLength: 1, promptMaxLength: 4000,
    fields: {
      duration: { kind: "enum", label: "Duration (s)", values: [5, 10, 15], default: 5 },
      resolution: { kind: "enum", label: "Resolution", values: ["480p", "720p", "1080p"], default: "720p" },
      prompt_extend: { kind: "boolean", label: "Extend prompt", default: false },
      negative_prompt: negativePrompt,
      seed: { kind: "seed", label: "Seed", min: -1, max: 10_000_000 },
    },
    docsUrl: `${DOCS}/wan-2-6/image-to-video.md`,
  },
  {
    id: "higgsfield-wan-27-i2v", name: "Wan 2.7", family: "Wan",
    path: "wan/v2.7/image-to-video", sourceField: "image_url",
    endFrameField: "end_image_url",
    promptMinLength: 1, promptMaxLength: 4000,
    fields: {
      duration: { kind: "integer", label: "Duration (s)", min: 2, max: 15, default: 5 },
      resolution: { kind: "enum", label: "Resolution", values: ["720p", "1080p"], default: "720p" },
      prompt_extend: { kind: "boolean", label: "Extend prompt", default: false },
      negative_prompt: negativePrompt,
      seed: { kind: "seed", label: "Seed", min: 1, max: 2_147_483_646 },
    },
    docsUrl: `${DOCS}/wan-2-7/image-to-video.md`,
  },
  {
    id: "higgsfield-wan-30-i2v", name: "Wan 3.0", family: "Wan",
    path: "alibaba/wan-3.0/image-to-video", sourceField: "image_url",
    endFrameField: "end_image_url",
    promptMinLength: 1, promptMaxLength: 4000, fields: wan30Fields,
    docsUrl: `${DOCS}/wan-3/image-to-video.md`,
  },
  {
    id: "higgsfield-wan-30-prime-i2v", name: "Wan 3.0 Prime", family: "Wan",
    path: "alibaba/wan-3.0-prime/image-to-video", sourceField: "image_url",
    endFrameField: "end_image_url",
    promptMinLength: 1, promptMaxLength: 4000, fields: wan30Fields,
    docsUrl: `${DOCS}/wan-3-prime/image-to-video.md`,
  },
  {
    id: "higgsfield-happy-horse-10-i2v", name: "Happy Horse 1.0", family: "Happy Horse",
    path: "alibaba/happy-horse/image-to-video", sourceField: "image_url",
    promptMinLength: 1, promptMaxLength: 4000, fields: happyHorseFields("720p"),
    docsUrl: `${DOCS}/happy-horse-1/image-to-video.md`,
  },
  {
    id: "higgsfield-happy-horse-11-i2v", name: "HappyHorse 1.1", family: "Happy Horse",
    path: "alibaba/happy-horse/v1.1/image-to-video", sourceField: "image_url",
    promptMinLength: 1, promptMaxLength: 4000, fields: happyHorseFields("1080p"),
    docsUrl: `${DOCS}/happy-horse-1-1/image-to-video.md`,
  },
  {
    id: "higgsfield-ltx-25-fast-i2v", name: "LTX-2.5 Fast", family: "LTX",
    path: "lightricks/ltx-2.5/image-to-video/fast", sourceField: "image_url",
    endFrameField: "end_image_url",
    promptMinLength: 2, promptMaxLength: 4000,
    fields: ltxFields([24, 25, 48, 50], ["720p", "1080p", "2k", "4k"]),
    docsUrl: `${DOCS}/ltx-2-5/image-to-video-fast.md`,
  },
  {
    id: "higgsfield-ltx-25-pro-i2v", name: "LTX-2.5 Pro", family: "LTX",
    path: "lightricks/ltx-2.5/image-to-video/pro", sourceField: "image_url",
    endFrameField: "end_image_url",
    promptMinLength: 2, promptMaxLength: 4000,
    fields: ltxFields([24, 25, 50], ["720p", "1080p"]),
    docsUrl: `${DOCS}/ltx-2-5/image-to-video-pro.md`,
  },
  {
    id: "higgsfield-minimax-h3-i2v", name: "MiniMax H3", family: "MiniMax",
    path: "minimax/h3/image-to-video", sourceField: "image_url",
    endFrameField: "end_image_url",
    promptMinLength: 1, promptMaxLength: 4000,
    fields: {
      duration: { kind: "integer", label: "Duration (s)", min: 5, max: 15, default: 5 },
      aspect_ratio: { kind: "enum", label: "Aspect ratio", values: ["auto", "adaptive", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"], default: "auto" },
    },
    docsUrl: `${DOCS}/minimax-h3/image-to-video.md`,
  },
  {
    id: "higgsfield-hailuo-23-standard-i2v", name: "Hailuo 2.3 Standard", family: "MiniMax",
    path: "minimax/hailuo-2.3/standard/image-to-video", sourceField: "image_url",
    promptMinLength: 1, promptMaxLength: 4000,
    fields: {
      duration: { kind: "enum", label: "Duration (s)", values: [6, 10], default: 6 },
      prompt_optimizer: { kind: "boolean", label: "Optimize prompt", default: true },
    },
    docsUrl: `${DOCS}/hailuo-2-3/standard-image-to-video.md`,
  },
  {
    id: "higgsfield-pixverse-v6-i2v", name: "PixVerse V6", family: "PixVerse",
    path: "pixverse/v6/image-to-video", sourceField: "image_url",
    endFrameField: "end_image_url",
    promptMinLength: 1, promptMaxLength: 4000,
    fields: {
      duration: { kind: "integer", label: "Duration (s)", min: 1, max: 15, default: 5 },
      resolution: { kind: "enum", label: "Resolution", values: ["360p", "540p", "720p", "1080p"], default: "720p" },
      generate_audio: { kind: "boolean", label: "Generate audio", default: true },
      seed: { kind: "seed", label: "Seed", min: 0, max: 2_147_483_647 },
    },
    docsUrl: `${DOCS}/pixverse-v6/image-to-video.md`,
  },
];

export function getHiggsfieldI2vModel(id: unknown): HiggsfieldI2vModel | null {
  return HIGGSFIELD_I2V_MODELS.find((model) => model.id === id) ?? null;
}

export type HiggsfieldSettingsResult =
  | { ok: true; settings: Record<string, string | number | boolean> }
  | { ok: false; field: string | null };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Validates user-supplied settings against the catalog and fills defaults.
// Unknown keys, wrong types, and out-of-range values are rejected.
export function validateHiggsfieldI2vSettings(
  model: HiggsfieldI2vModel,
  raw: unknown,
): HiggsfieldSettingsResult {
  const input = raw === undefined ? {} : raw;
  if (!isRecord(input)) return { ok: false, field: null };
  for (const key of Object.keys(input)) {
    if (!Object.hasOwn(model.fields, key)) return { ok: false, field: key };
  }
  const settings: Record<string, string | number | boolean> = {};
  for (const [name, spec] of Object.entries(model.fields)) {
    const value = input[name];
    if (value === undefined) {
      if (spec.kind !== "seed") settings[name] = spec.default;
      continue;
    }
    switch (spec.kind) {
      case "enum":
        if (!spec.values.some((allowed) => allowed === value)) return { ok: false, field: name };
        break;
      case "integer":
      case "seed":
        if (typeof value !== "number" || !Number.isInteger(value) || value < spec.min || value > spec.max) {
          return { ok: false, field: name };
        }
        break;
      case "number": {
        if (typeof value !== "number" || !Number.isFinite(value) || value < spec.min || value > spec.max) {
          return { ok: false, field: name };
        }
        const steps = (value - spec.min) / spec.step;
        if (Math.abs(steps - Math.round(steps)) > 1e-9) return { ok: false, field: name };
        break;
      }
      case "boolean":
        if (typeof value !== "boolean") return { ok: false, field: name };
        break;
      case "text":
        if (typeof value !== "string" || value.length > spec.maxLength) return { ok: false, field: name };
        break;
    }
    settings[name] = value as string | number | boolean;
  }
  return { ok: true, settings };
}

export function validateHiggsfieldI2vPrompt(model: HiggsfieldI2vModel, prompt: unknown): prompt is string {
  if (typeof prompt !== "string") return false;
  const length = prompt.trim().length;
  return length >= model.promptMinLength && length <= model.promptMaxLength;
}

// Builds the exact provider request body. Callers must pass source and end
// frame URLs that already passed the trusted-host check. An end frame is
// rejected for models that do not document one.
export function buildHiggsfieldI2vBody(
  model: HiggsfieldI2vModel,
  input: { sourceUrl: string; endFrameUrl?: string | null; prompt: string; settings: unknown },
): { ok: true; body: Record<string, unknown> } | { ok: false } {
  if (!validateHiggsfieldI2vPrompt(model, input.prompt)) return { ok: false };
  const settings = validateHiggsfieldI2vSettings(model, input.settings);
  if (!settings.ok) return { ok: false };
  if (input.endFrameUrl && !model.endFrameField) return { ok: false };
  return {
    ok: true,
    body: {
      [model.sourceField]: input.sourceUrl,
      ...(input.endFrameUrl && model.endFrameField ? { [model.endFrameField]: input.endFrameUrl } : {}),
      prompt: input.prompt.trim(),
      ...settings.settings,
    },
  };
}
