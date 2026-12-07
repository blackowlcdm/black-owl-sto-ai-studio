export const HIGGSFIELD_VIDEO_ENDPOINTS = {
  kling25StandardI2v: "kling-video/v2.5-turbo/standard/image-to-video",
  kling25ProI2v: "kling-video/v2.5-turbo/pro/image-to-video",
  seedance25I2v: "bytedance/seedance-2.5/image-to-video",
  seedance25Reference: "bytedance/seedance-2.5/reference-to-video",
  klingOmniImageReference: "kling-video/omni/image-reference",
  kling26MotionControl: "kling-video/motion-control/std",
} as const;

export type HiggsfieldVideoEndpoint =
  (typeof HIGGSFIELD_VIDEO_ENDPOINTS)[keyof typeof HIGGSFIELD_VIDEO_ENDPOINTS];

export type HiggsfieldVideoModelId =
  | "higgsfield-kling-25-standard-i2v"
  | "higgsfield-kling-25-pro-i2v"
  | "higgsfield-seedance-25-i2v"
  | "higgsfield-seedance-25-reference"
  | "higgsfield-kling-omni-image-reference"
  | "higgsfield-kling-26-motion-control";

export type HiggsfieldVideoField = {
  name: string;
  kind: "text" | "number" | "select" | "toggle" | "asset" | "asset-list";
  required: boolean;
  defaultValue?: string | number | boolean;
  options?: readonly (string | number)[];
  min?: number;
  max?: number;
  step?: number;
};

type ModelSchema = {
  id: HiggsfieldVideoModelId;
  endpoint: HiggsfieldVideoEndpoint;
  name: string;
  inputMode: "image_to_video" | "reference_to_video" | "motion_control";
  state: "disabled" | "configured";
  schemaEvidence: "owner_supplied_unverified" | "official_docs";
  disabledReason: string;
  fields: readonly HiggsfieldVideoField[];
};

const klingI2vFields = [
  { name: "image", kind: "asset", required: true },
  { name: "prompt", kind: "text", required: true },
  { name: "duration", kind: "select", required: true, defaultValue: 5, options: [5, 10] },
  { name: "cfg_scale", kind: "number", required: true, defaultValue: 0.5, min: 0, max: 1, step: 0.01 },
  { name: "negative_prompt", kind: "text", required: false, defaultValue: "" },
] as const satisfies readonly HiggsfieldVideoField[];

const seedanceI2vFields = [
  { name: "image", kind: "asset", required: true },
  { name: "prompt", kind: "text", required: false },
  { name: "duration", kind: "number", required: true, defaultValue: 5, min: 4, max: 30, step: 1 },
  { name: "resolution", kind: "select", required: true, defaultValue: "720p", options: ["480p", "720p", "1080p"] },
  { name: "bitrate_mode", kind: "select", required: true, defaultValue: "high", options: ["standard", "high"] },
  { name: "end_image", kind: "asset", required: false },
  { name: "generate_audio", kind: "toggle", required: true, defaultValue: true },
] as const satisfies readonly HiggsfieldVideoField[];

const referenceFields = [
  { name: "prompt", kind: "text", required: false },
  { name: "duration", kind: "number", required: true, defaultValue: 5, min: 4, max: 30, step: 1 },
  { name: "images", kind: "asset-list", required: false, max: 30 },
  { name: "videos", kind: "asset-list", required: false, max: 10 },
  { name: "audio", kind: "asset-list", required: false, max: 10 },
  { name: "resolution", kind: "select", required: true, defaultValue: "720p", options: ["480p", "720p", "1080p"] },
  { name: "aspect_ratio", kind: "select", required: true, defaultValue: "16:9", options: ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"] },
  { name: "bitrate_mode", kind: "select", required: true, defaultValue: "high", options: ["standard", "high"] },
  { name: "generate_audio", kind: "toggle", required: true, defaultValue: true },
] as const satisfies readonly HiggsfieldVideoField[];

export const HIGGSFIELD_VIDEO_MODELS = [
  {
    id: "higgsfield-kling-25-standard-i2v",
    endpoint: HIGGSFIELD_VIDEO_ENDPOINTS.kling25StandardI2v,
    name: "Kling 2.5 Turbo Standard · Image-to-Video",
    inputMode: "image_to_video",
    state: "disabled",
    schemaEvidence: "owner_supplied_unverified",
    disabledReason: "Video source delivery, durable provider jobs, and video output persistence are not integrated.",
    fields: klingI2vFields,
  },
  {
    id: "higgsfield-kling-25-pro-i2v",
    endpoint: HIGGSFIELD_VIDEO_ENDPOINTS.kling25ProI2v,
    name: "Kling 2.5 Turbo Pro · Image-to-Video",
    inputMode: "image_to_video",
    state: "configured",
    schemaEvidence: "official_docs",
    disabledReason: "",
    fields: klingI2vFields,
  },
  {
    id: "higgsfield-seedance-25-i2v",
    endpoint: HIGGSFIELD_VIDEO_ENDPOINTS.seedance25I2v,
    name: "Seedance 2.5 · Image-to-Video",
    inputMode: "image_to_video",
    state: "disabled",
    schemaEvidence: "owner_supplied_unverified",
    disabledReason: "Video source delivery, durable provider jobs, and video output persistence are not integrated.",
    fields: seedanceI2vFields,
  },
  {
    id: "higgsfield-seedance-25-reference",
    endpoint: HIGGSFIELD_VIDEO_ENDPOINTS.seedance25Reference,
    name: "Seedance 2.5 · Reference-to-Video",
    inputMode: "reference_to_video",
    state: "disabled",
    schemaEvidence: "owner_supplied_unverified",
    disabledReason: "Ordered video/audio references and durable video output persistence are not integrated.",
    fields: referenceFields,
  },
  {
    id: "higgsfield-kling-omni-image-reference",
    endpoint: HIGGSFIELD_VIDEO_ENDPOINTS.klingOmniImageReference,
    name: "Kling Omni · Image Reference",
    inputMode: "reference_to_video",
    state: "disabled",
    schemaEvidence: "owner_supplied_unverified",
    disabledReason: "Account-owned Kling elements and durable video output persistence are not integrated.",
    fields: [
      { name: "prompt", kind: "text", required: true, max: 2500 },
      { name: "mode", kind: "select", required: true, defaultValue: "pro", options: ["std", "pro"] },
      { name: "duration", kind: "number", required: true, defaultValue: 5, min: 3, max: 10, step: 1 },
      { name: "elements", kind: "asset-list", required: false },
      { name: "images", kind: "asset-list", required: false },
      { name: "aspect_ratio", kind: "select", required: true, defaultValue: "16:9", options: ["16:9", "9:16", "1:1"] },
    ] satisfies readonly HiggsfieldVideoField[],
  },
  {
    id: "higgsfield-kling-26-motion-control",
    endpoint: HIGGSFIELD_VIDEO_ENDPOINTS.kling26MotionControl,
    name: "Kling 2.6 · Motion Control Standard",
    inputMode: "motion_control",
    state: "disabled",
    schemaEvidence: "owner_supplied_unverified",
    disabledReason: "Owned video input, preprocessing, and durable video output persistence are not integrated.",
    fields: [
      { name: "character_image", kind: "asset", required: true },
      { name: "motion_video", kind: "asset", required: true },
      { name: "prompt", kind: "text", required: false, defaultValue: "" },
      { name: "keep_original_sound", kind: "select", required: true, defaultValue: "yes", options: ["yes", "no"] },
      { name: "character_orientation", kind: "select", required: true, defaultValue: "video", options: ["image", "video"] },
    ] satisfies readonly HiggsfieldVideoField[],
  },
] as const satisfies readonly ModelSchema[];

export type HiggsfieldVideoModel = (typeof HIGGSFIELD_VIDEO_MODELS)[number];

export type HiggsfieldVideoSchemaError =
  | "invalid_request"
  | "unsupported_field"
  | "invalid_media_url"
  | "invalid_reference_count"
  | "invalid_media_duration"
  | "unowned_element"
  | "motion_video_requires_compression"
  | "invalid_motion_media";

export type HiggsfieldVideoSchemaResult =
  | { success: true; endpoint: HiggsfieldVideoEndpoint; input: Record<string, unknown> }
  | { success: false; error: HiggsfieldVideoSchemaError };

type BuildOptions = {
  allowedMediaHosts: ReadonlySet<string>;
  ownedElementIds?: ReadonlySet<string>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAllowedMediaUrl(value: unknown, allowedHosts: ReadonlySet<string>): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    return url.protocol === "https:" &&
      !url.username && !url.password &&
      !hostname.endsWith(".local") &&
      hostname !== "localhost" &&
      !hostname.includes(":") &&
      !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) &&
      allowedHosts.has(hostname);
  } catch {
    return false;
  }
}

function unknownKeys(value: Record<string, unknown>, allowed: readonly string[]) {
  return Object.keys(value).some((key) => !allowed.includes(key));
}

function schemaFailure(error: HiggsfieldVideoSchemaError): HiggsfieldVideoSchemaResult {
  return { success: false, error };
}

function schemaSuccess(
  endpoint: HiggsfieldVideoEndpoint,
  input: Record<string, unknown>,
): HiggsfieldVideoSchemaResult {
  return { success: true, endpoint, input };
}

function isIntegerIn(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export function buildHiggsfieldVideoRequest(
  modelId: HiggsfieldVideoModelId,
  raw: unknown,
  options: BuildOptions,
): HiggsfieldVideoSchemaResult {
  if (!isRecord(raw)) return schemaFailure("invalid_request");
  const model = HIGGSFIELD_VIDEO_MODELS.find((item) => item.id === modelId);
  if (!model) return schemaFailure("invalid_request");

  if (model.inputMode === "image_to_video" && model.id.startsWith("higgsfield-kling-25")) {
    if (unknownKeys(raw, ["image_url", "prompt", "duration", "cfg_scale", "negative_prompt"])) return schemaFailure("unsupported_field");
    if (!isAllowedMediaUrl(raw.image_url, options.allowedMediaHosts)) return schemaFailure("invalid_media_url");
    if (typeof raw.prompt !== "string") return schemaFailure("invalid_request");
    const duration = raw.duration === undefined ? 5 : raw.duration;
    const cfgScale = raw.cfg_scale === undefined ? 0.5 : raw.cfg_scale;
    const negativePrompt = raw.negative_prompt === undefined ? "" : raw.negative_prompt;
    if ((duration !== 5 && duration !== 10) || typeof cfgScale !== "number" || cfgScale < 0 || cfgScale > 1 || Math.round(cfgScale * 100) !== cfgScale * 100 || typeof negativePrompt !== "string") return schemaFailure("invalid_request");
    return schemaSuccess(model.endpoint, { image_url: raw.image_url, prompt: raw.prompt, duration, cfg_scale: cfgScale, negative_prompt: negativePrompt });
  }

  if (model.id === "higgsfield-seedance-25-i2v") {
    if (unknownKeys(raw, ["image_url", "prompt", "duration", "resolution", "bitrate_mode", "end_image_url", "generate_audio"])) return schemaFailure("unsupported_field");
    if (!isAllowedMediaUrl(raw.image_url, options.allowedMediaHosts)) return schemaFailure("invalid_media_url");
    const prompt = raw.prompt;
    if (prompt !== undefined && (typeof prompt !== "string" || prompt.trim().length === 0)) return schemaFailure("invalid_request");
    const duration = raw.duration === undefined ? 5 : raw.duration;
    const resolution = raw.resolution === undefined ? "720p" : raw.resolution;
    const bitrateMode = raw.bitrate_mode === undefined ? "high" : raw.bitrate_mode;
    const generateAudio = raw.generate_audio === undefined ? true : raw.generate_audio;
    if (!isIntegerIn(duration, 4, 30) || !["480p", "720p", "1080p"].includes(String(resolution)) || !["standard", "high"].includes(String(bitrateMode)) || typeof generateAudio !== "boolean") return schemaFailure("invalid_request");
    if (raw.end_image_url !== undefined && !isAllowedMediaUrl(raw.end_image_url, options.allowedMediaHosts)) return schemaFailure("invalid_media_url");
    return schemaSuccess(model.endpoint, {
      image_url: raw.image_url,
      ...(typeof prompt === "string" ? { prompt: prompt.trim() } : {}),
      duration,
      resolution,
      bitrate_mode: bitrateMode,
      ...(typeof raw.end_image_url === "string" ? { end_image_url: raw.end_image_url } : {}),
      generate_audio: generateAudio,
    });
  }

  if (model.id === "higgsfield-seedance-25-reference") {
    if (unknownKeys(raw, ["prompt", "duration", "images", "videos", "audio", "video_durations", "audio_durations", "resolution", "aspect_ratio", "bitrate_mode", "generate_audio"])) return schemaFailure("unsupported_field");
    const prompt = raw.prompt;
    if (prompt !== undefined && (typeof prompt !== "string" || prompt.trim().length === 0)) return schemaFailure("invalid_request");
    const duration = raw.duration === undefined ? 5 : raw.duration;
    const resolution = raw.resolution === undefined ? "720p" : raw.resolution;
    const aspectRatio = raw.aspect_ratio === undefined ? "16:9" : raw.aspect_ratio;
    const bitrateMode = raw.bitrate_mode === undefined ? "high" : raw.bitrate_mode;
    const generateAudio = raw.generate_audio === undefined ? true : raw.generate_audio;
    if (!isIntegerIn(duration, 4, 30) || !["480p", "720p", "1080p"].includes(String(resolution)) || !["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"].includes(String(aspectRatio)) || !["standard", "high"].includes(String(bitrateMode)) || typeof generateAudio !== "boolean") return schemaFailure("invalid_request");
    const arrays = [raw.images, raw.videos, raw.audio];
    if (arrays.some((array) => array !== undefined && !Array.isArray(array))) return schemaFailure("invalid_request");
    if (
      (raw.video_durations !== undefined && !Array.isArray(raw.video_durations)) ||
      (raw.audio_durations !== undefined && !Array.isArray(raw.audio_durations))
    ) return schemaFailure("invalid_request");
    const images = (raw.images ?? []) as unknown[];
    const videos = (raw.videos ?? []) as unknown[];
    const audio = (raw.audio ?? []) as unknown[];
    if (images.length > 30 || videos.length > 10 || audio.length > 10 || images.length + videos.length + audio.length > 50 || images.length + videos.length + audio.length === 0) return schemaFailure("invalid_reference_count");
    const videoDurations = (raw.video_durations ?? []) as unknown[];
    const audioDurations = (raw.audio_durations ?? []) as unknown[];
    if (videoDurations.length !== videos.length || audioDurations.length !== audio.length || [...videoDurations, ...audioDurations].some((seconds) => typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0 || seconds > 30)) return schemaFailure("invalid_media_duration");
    if ([...images, ...videos, ...audio].some((url) => !isAllowedMediaUrl(url, options.allowedMediaHosts))) return schemaFailure("invalid_media_url");
    return schemaSuccess(model.endpoint, {
      ...(typeof prompt === "string" ? { prompt: prompt.trim() } : {}),
      duration,
      ...(images.length ? { image_urls: images } : {}),
      ...(videos.length ? { video_urls: videos } : {}),
      ...(audio.length ? { audio_urls: audio } : {}),
      resolution,
      aspect_ratio: aspectRatio,
      bitrate_mode: bitrateMode,
      generate_audio: generateAudio,
    });
  }

  if (model.id === "higgsfield-kling-omni-image-reference") {
    if (unknownKeys(raw, ["prompt", "mode", "duration", "elements", "images", "aspect_ratio"])) return schemaFailure("unsupported_field");
    if (typeof raw.prompt !== "string" || raw.prompt.trim().length === 0 || raw.prompt.length > 2500) return schemaFailure("invalid_request");
    const mode = raw.mode === undefined ? "pro" : raw.mode;
    const duration = raw.duration === undefined ? 5 : raw.duration;
    const aspectRatio = raw.aspect_ratio === undefined ? "16:9" : raw.aspect_ratio;
    const elements = raw.elements === undefined ? [] : raw.elements;
    const images = raw.images === undefined ? [] : raw.images;
    if ((mode !== "std" && mode !== "pro") || !isIntegerIn(duration, 3, 10) || !["16:9", "9:16", "1:1"].includes(String(aspectRatio)) || !Array.isArray(elements) || !Array.isArray(images)) return schemaFailure("invalid_request");
    if (elements.some((id) => typeof id !== "string" || !/^\d+$/.test(id) || !options.ownedElementIds?.has(id))) return schemaFailure("unowned_element");
    if (images.some((url) => !isAllowedMediaUrl(url, options.allowedMediaHosts))) return schemaFailure("invalid_media_url");
    return schemaSuccess(model.endpoint, {
      prompt: raw.prompt.trim(), mode, duration,
      ...(elements.length ? { elements } : {}),
      ...(images.length ? { image_urls: images } : {}),
      aspect_ratio: aspectRatio,
    });
  }

  if (model.id === "higgsfield-kling-26-motion-control") {
    if (unknownKeys(raw, ["image_url", "video_url", "prompt", "keep_original_sound", "character_orientation", "image_bytes", "image_width", "image_height", "video_bytes", "video_duration_seconds"])) return schemaFailure("unsupported_field");
    if (!isAllowedMediaUrl(raw.image_url, options.allowedMediaHosts) || !isAllowedMediaUrl(raw.video_url, options.allowedMediaHosts)) return schemaFailure("invalid_media_url");
    const prompt = raw.prompt === undefined ? "" : raw.prompt;
    const sound = raw.keep_original_sound === undefined ? "yes" : raw.keep_original_sound;
    const orientation = raw.character_orientation === undefined ? "video" : raw.character_orientation;
    if (typeof prompt !== "string" || (sound !== "yes" && sound !== "no") || (orientation !== "image" && orientation !== "video")) return schemaFailure("invalid_request");
    if (typeof raw.image_bytes !== "number" || raw.image_bytes <= 0 || raw.image_bytes > 10 * 1024 * 1024 || !isIntegerIn(raw.image_width, 300, 65_536) || !isIntegerIn(raw.image_height, 300, 65_536) || typeof raw.video_bytes !== "number" || raw.video_bytes <= 0 || typeof raw.video_duration_seconds !== "number" || raw.video_duration_seconds < 3 || raw.video_duration_seconds > 30) return schemaFailure("invalid_motion_media");
    if (raw.video_bytes > 100 * 1024 * 1024) return schemaFailure("motion_video_requires_compression");
    return schemaSuccess(model.endpoint, {
      image_url: raw.image_url,
      video_url: raw.video_url,
      prompt,
      keep_original_sound: sound,
      character_orientation: orientation,
    });
  }

  return schemaFailure("invalid_request");
}
