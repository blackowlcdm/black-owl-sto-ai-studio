import {
  getModel,
  getModelsForWorkflow,
  IMAGE_ASPECT_RATIOS,
  IMAGE_SIZES,
  MODEL_REGISTRY,
  VIDEO_ASPECT_RATIOS,
  VIDEO_DURATIONS,
  VIDEO_RESOLUTIONS,
  type GenerationModelId,
  type ImageSize,
  type ModelParameter,
  type VideoAspectRatio,
  type VideoDuration,
  type VideoGenerationModelId,
  type VideoResolution,
} from "./model-registry";

export {
  IMAGE_SIZES,
  VIDEO_ASPECT_RATIOS,
  VIDEO_DURATIONS,
  VIDEO_RESOLUTIONS,
};
export type {
  GenerationModelId,
  ImageSize,
  VideoAspectRatio,
  VideoDuration,
  VideoGenerationModelId,
  VideoResolution,
};
export const ASPECT_RATIOS = IMAGE_ASPECT_RATIOS;

const geminiModels = MODEL_REGISTRY.filter(
  (model) => model.providerId === "google_gemini",
);

export const GENERATION_MODELS = geminiModels.map((model) => ({
  id: model.id as GenerationModelId,
  label: model.name,
  sizes: ((model.parameters as Readonly<Record<string, ModelParameter>>).imageSize as Extract<ModelParameter, { type: "select" }> | undefined)?.options as readonly ImageSize[] | undefined ?? IMAGE_SIZES,
  aspectRatios: ((model.parameters as Readonly<Record<string, ModelParameter>>).aspectRatio as Extract<ModelParameter, { type: "select" }> | undefined)?.options
    ?? IMAGE_ASPECT_RATIOS,
  outputPrices: model.costAwareness?.estimates ?? {},
}));

function parameter(model: (typeof MODEL_REGISTRY)[number], name: string) {
  return (model.parameters as Readonly<Record<string, ModelParameter>>)[name];
}
function parameterOptions(model: (typeof MODEL_REGISTRY)[number], name: string) {
  const value = parameter(model, name);
  return value?.type === "select" ? value.options : [] as readonly string[];
}

export const VIDEO_GENERATION_MODELS = getModelsForWorkflow("image_to_video", {
  selectableOnly: true,
}).map((model) => ({
  id: model.id as VideoGenerationModelId,
  label: model.name,
  durations: parameterOptions(model, "duration") as readonly VideoDuration[],
  aspectRatios: parameterOptions(model, "aspectRatio") as readonly VideoAspectRatio[],
  resolutions: parameterOptions(model, "resolution") as readonly VideoResolution[],
  motionOptions: parameterOptions(model, "motionOption"),
}));

export function getGenerationModel(value: unknown) {
  const model = getModel(value);
  const imageSize = model ? parameter(model, "imageSize") : undefined;
  const aspectRatio = model ? parameter(model, "aspectRatio") : undefined;
  return model?.providerId === "google_gemini" ? {
    id: model.id as GenerationModelId,
    label: model.name,
    sizes: imageSize?.type === "select"
      ? imageSize.options as readonly ImageSize[]
      : IMAGE_SIZES,
    aspectRatios: aspectRatio?.type === "select"
      ? aspectRatio.options
      : IMAGE_ASPECT_RATIOS,
    outputPrices: model.costAwareness?.estimates ?? {},
  } : undefined;
}

export function getVideoGenerationModel(value: unknown) {
  return VIDEO_GENERATION_MODELS.find((model) => model.id === value);
}

export function estimateOutputCost(
  modelId: GenerationModelId,
  size: ImageSize,
  count: number,
) {
  const model = getGenerationModel(modelId);
  if (!model?.sizes.includes(size)) return null;
  const price = model.outputPrices[size as keyof typeof model.outputPrices];
  return typeof price === "number" ? price * count : null;
}
