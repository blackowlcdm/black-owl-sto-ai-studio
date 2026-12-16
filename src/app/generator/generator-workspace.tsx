"use client";

import Image from "next/image";
import Link from "next/link";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  ASPECT_RATIOS,
  IMAGE_SIZES,
  GENERATION_MODELS,
  getVideoGenerationModel,
  VIDEO_GENERATION_MODELS,
  type ImageSize,
  type VideoAspectRatio,
  type VideoDuration,
  type VideoGenerationModelId,
  type VideoResolution,
} from "@/lib/generation/models";
import {
  getModelParameterDefault,
  getModelsForWorkflow,
  resolveDefaultModel,
  type GenerationModelId,
  type ImageMockModelId,
  type ModelParameter,
} from "@/lib/generation/model-registry";
import { createAssetKey } from "@/lib/assets";
import {
  HIGGSFIELD_I2V_MODELS,
  validateHiggsfieldI2vPrompt,
} from "@/lib/generation/providers/higgsfield-i2v-catalog";
import type {
  GenerationImageView,
  GenerationJobView,
} from "@/lib/generation/results";
import type { ProjectRow } from "@/lib/supabase/database.types";
import {
  defaultHiggsfieldFormValues,
  defaultHiggsfieldModel,
  HiggsfieldVideoSettings,
  toHiggsfieldSettings,
  type HiggsfieldFormValues,
  type HiggsfieldI2vModelId,
  type HiggsfieldSettings,
} from "./higgsfield-video-settings";
import {
  HiggsfieldEndFramePicker,
  type EndFrameOption,
  type EndFrameSelection,
} from "./higgsfield-end-frame-picker";

type ProjectOption = Pick<ProjectRow, "id" | "name">;

type WorkflowMode = "image" | "video";
type GenerationPhase =
  | "idle"
  | "validating"
  | "submitting"
  | "queued"
  | "processing"
  | "generating"
  | "success"
  | "completed"
  | "cancelled"
  | "failed";
type WorkflowGenerationState = {
  phase: GenerationPhase;
  error: string | null;
};
type ImageModelId = ImageMockModelId | GenerationModelId;
function toImageModelOption(
  model: ReturnType<typeof getModelsForWorkflow>[number],
) {
  const parameters = model.parameters as Readonly<Record<string, ModelParameter>>;
  return {
    id: model.id as ImageModelId,
    label: model.name,
    sizes: parameters.imageSize?.type === "select"
      ? parameters.imageSize.options as readonly ImageSize[]
      : IMAGE_SIZES,
    aspectRatios: parameters.aspectRatio?.type === "select"
      ? parameters.aspectRatio.options
      : ASPECT_RATIOS,
    outputCount: parameters.numberOfOutputs?.type === "number"
      ? { min: parameters.numberOfOutputs.min, max: parameters.numberOfOutputs.max }
      : { min: 1, max: 1 },
  };
}
const imageMockModels = getModelsForWorkflow("image", { selectableOnly: true })
  .filter((model) => model.providerId === "local_mock")
  .map(toImageModelOption);
// Gemini models are not selectable in the mock UI; they appear only when the
// server reports that the provider is activated and configured.
const liveImageModels = getModelsForWorkflow("image")
  .filter((model) => model.providerId === "google_gemini")
  .map(toImageModelOption);

const defaultModel = resolveDefaultModel("image")?.id as ImageMockModelId;
const defaultImageSize = getModelParameterDefault(defaultModel, "imageSize") as ImageSize;
const defaultImageAspectRatio = getModelParameterDefault(defaultModel, "aspectRatio") as (typeof ASPECT_RATIOS)[number];
const defaultOutputCount = getModelParameterDefault(defaultModel, "numberOfOutputs") as number;
const defaultVideoModel = resolveDefaultModel("image_to_video")?.id as VideoGenerationModelId;
const mockVideoModels = VIDEO_GENERATION_MODELS.filter((model) => model.id.startsWith("mock-video-"));
const defaultVideoDuration = getModelParameterDefault(defaultVideoModel, "duration") as VideoDuration;
const defaultVideoAspectRatio = getModelParameterDefault(defaultVideoModel, "aspectRatio") as VideoAspectRatio;
const defaultVideoResolution = getModelParameterDefault(defaultVideoModel, "resolution") as VideoResolution;
const defaultVideoMotionOption = getModelParameterDefault(defaultVideoModel, "motionOption") as string | undefined;
const localSourceKey = "__local_upload__";
const supportedImageTypes = new Set([
  "image/avif",
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const motionPromptCategories = [
  {
    label: "Camera movement",
    presets: [
      {
        label: "Slow push-in",
        prompt: "Slow cinematic push-in; keep the subject centered.",
      },
      {
        label: "Orbit",
        prompt: "Make a smooth, steady orbit around the subject.",
      },
      {
        label: "Gentle pan",
        prompt: "Pan gently across the scene with a steady camera.",
      },
    ],
  },
  {
    label: "Subject movement",
    presets: [
      {
        label: "Slow turn",
        prompt: "The subject turns slowly and naturally toward the camera.",
      },
      {
        label: "Subtle movement",
        prompt: "Add subtle, lifelike movement to the main subject.",
      },
    ],
  },
  {
    label: "Environmental movement",
    presets: [
      {
        label: "Breeze",
        prompt: "A gentle breeze moves hair, fabric, and nearby foliage.",
      },
      {
        label: "Atmosphere",
        prompt: "Add softly drifting atmospheric particles in the background.",
      },
    ],
  },
  {
    label: "Product / creative effects",
    presets: [
      {
        label: "Product reveal",
        prompt: "Reveal the product with a soft, controlled sweep of light.",
      },
      {
        label: "Light sweep",
        prompt: "A subtle highlight travels across the subject's surface.",
      },
    ],
  },
  {
    label: "Looping",
    presets: [
      {
        label: "Seamless loop",
        prompt: "Create a seamless loop with motion returning naturally to its start.",
      },
    ],
  },
];

type WorkspaceGenerationResult = GenerationJobView & {
  mock?: {
    workflow: "image";
    modelId: ImageModelId;
    modelLabel: string;
  };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isGenerationJobView(value: unknown): value is GenerationJobView {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.prompt === "string" &&
    typeof value.model === "string" &&
    typeof value.status === "string" &&
    typeof value.created_at === "string" &&
    isRecord(value.settings) &&
    Array.isArray(value.images)
  );
}

type VideoMockRequest = {
  prompt: string;
  sourceImageUrl: string;
  sourceImageName: string;
  projectId: string | null;
  projectName: string | null;
  modelId: VideoGenerationModelId | HiggsfieldI2vModelId;
  modelLabel: string;
  providerSettings?: HiggsfieldSettings;
  /** Set when a local image was already uploaded (for example by a cost estimate). */
  uploadedSourceAssetId?: string;
  /** Optional end (last) frame for Higgsfield models that support one. */
  endFrame?: { name: string; assetId: string | null; file: File | null };
  duration: VideoDuration;
  aspectRatio: VideoAspectRatio;
  resolution: VideoResolution;
  motionOption: string;
  sourceKind: "upload" | "history";
  sourceAssetId: string;
  sourceMimeType: string;
  sourceBytes: number;
  sourceFile: File | null;
  idempotencyKey: string;
};

type VideoMockResult = VideoMockRequest & {
  id: string;
  createdAt: string;
  provider?: "local_mock" | "higgsfield";
  videoUrl?: string | null;
  terminal?: boolean;
  retryAllowed?: boolean;
  output: {
    available: false;
    label: string;
    message: string;
  } | null;
};

type VideoSourceImage = {
  key: string;
  result: GenerationJobView;
  image: GenerationJobView["images"][number];
};

type LocalSourceImage = {
  assetId: string;
  file: File;
  fileName: string;
  previewUrl: string;
};

function escapeXml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function createMockSvgDataUrl(
  title: string,
  description: string,
  aspectRatio: string,
) {
  const [ratioWidth, ratioHeight] = aspectRatio.split(":").map(Number);
  const width = 1200;
  const height = Math.round((width * ratioHeight) / ratioWidth);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="background" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#30383a"/>
      <stop offset="1" stop-color="#15191b"/>
    </linearGradient>
    <linearGradient id="shape" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#c8f169" stop-opacity=".85"/>
      <stop offset="1" stop-color="#c5a36a" stop-opacity=".35"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="${height}" fill="url(#background)"/>
  <circle cx="850" cy="${Math.round(height * 0.42)}" r="${Math.round(Math.min(height, width) * 0.23)}" fill="url(#shape)" opacity=".55"/>
  <path d="M0 ${Math.round(height * 0.78)} Q 340 ${Math.round(height * 0.55)} 650 ${Math.round(height * 0.82)} T 1200 ${Math.round(height * 0.66)} V ${height} H0Z" fill="#111315" opacity=".72"/>
  <text x="72" y="${Math.round(height * 0.19)}" fill="#c8f169" font-family="Arial, sans-serif" font-size="24" letter-spacing="5">${escapeXml(title)}</text>
  <text x="72" y="${Math.round(height * 0.31)}" fill="#f2f3ef" font-family="Arial, sans-serif" font-size="42">${escapeXml(description)}</text>
  <text x="72" y="${height - 56}" fill="#b0b4b8" font-family="Arial, sans-serif" font-size="18">SIMULATION ONLY · NO AI PROVIDER CALLED</text>
</svg>`;

  return {
    url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    bytes: new TextEncoder().encode(svg).byteLength,
  };
}

/** Uploads a source image to private Storage and returns its asset id. */
async function uploadSourceImage(file: File) {
  const form = new FormData();
  form.set("sourceImage", file);
  const response = await fetch("/api/source-image-uploads", { method: "POST", body: form });
  const uploaded = await response.json() as { sourceAssetId?: string; error?: string };
  if (!response.ok || !uploaded.sourceAssetId) {
    throw new Error(uploaded.error ?? "Source image upload failed.");
  }
  return uploaded.sourceAssetId;
}

function createGenerationState(
  phase: GenerationPhase = "idle",
  error: string | null = null,
): WorkflowGenerationState {
  return { phase, error };
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function VideoWorkflow({
  projects,
  results,
  previewMode,
  isVisible,
  projectId,
  onProjectChange,
  selectedSourceKey,
  onSourceSelect,
  generationState,
  isGenerating,
  onGenerationStateChange,
  onGenerate,
  liveVideoGeneration,
  initialMotionPrompt = "",
  initialHiggsfieldModelId = null,
}: {
  liveVideoGeneration: boolean;
  /** Prefilled from "Use prompt" in Review Studio. */
  initialMotionPrompt?: string;
  initialHiggsfieldModelId?: string | null;
  projects: ProjectOption[];
  results: WorkspaceGenerationResult[];
  previewMode: boolean;
  isVisible: boolean;
  projectId: string;
  onProjectChange: (value: string) => void;
  selectedSourceKey: string;
  onSourceSelect: (key: string) => void;
  generationState: WorkflowGenerationState;
  isGenerating: boolean;
  onGenerationStateChange: (
    phase: GenerationPhase,
    error?: string | null,
  ) => void;
  onGenerate: (request: VideoMockRequest) => void;
}) {
  const [projectFilter, setProjectFilter] = useState("");
  const [localSource, setLocalSource] = useState<LocalSourceImage | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [motionPrompt, setMotionPrompt] = useState(initialMotionPrompt);
  const [modelId, setModelId] =
    useState<VideoGenerationModelId>(defaultVideoModel);
  const [duration, setDuration] = useState<VideoDuration>(defaultVideoDuration);
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>(defaultVideoAspectRatio);
  const [resolution, setResolution] = useState<VideoResolution>(defaultVideoResolution);
  const [motionOption, setMotionOption] = useState(defaultVideoMotionOption ?? "");
  const initialHiggsfieldModel =
    HIGGSFIELD_I2V_MODELS.find((model) => model.id === initialHiggsfieldModelId) ?? defaultHiggsfieldModel;
  const [higgsfieldModelId, setHiggsfieldModelId] =
    useState<HiggsfieldI2vModelId>(initialHiggsfieldModel.id);
  const [higgsfieldValues, setHiggsfieldValues] = useState<HiggsfieldFormValues>(
    () => defaultHiggsfieldFormValues(initialHiggsfieldModel),
  );
  const [endFrame, setEndFrame] = useState<EndFrameSelection | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const localPreviewUrls = useRef(new Set<string>());
  // Local picks uploaded once (estimate or generate), keyed by their local id.
  const uploadedLocalSources = useRef(new Map<string, string>());

  useEffect(() => {
    const previewUrls = localPreviewUrls.current;
    return () => {
      for (const previewUrl of previewUrls) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, []);

  const projectNames = useMemo(
    () => new Map(projects.map((project) => [project.id, project.name])),
    [projects],
  );
  const sourceImages = useMemo(
    () =>
      results.flatMap((result): VideoSourceImage[] => {
        if (result.status !== "completed") {
          return [];
        }

        return result.images.flatMap((image) =>
          image.url
            ? [{ key: `${result.id}:${image.path}`, result, image }]
            : [],
        );
      }),
    [results],
  );
  const filteredSourceImages = sourceImages.filter(({ result }) => {
    if (!projectFilter) {
      return true;
    }
    if (projectFilter === "__unassigned__") {
      return result.project_id === null;
    }
    return result.project_id === projectFilter;
  });
  const selectedHistorySource =
    selectedSourceKey === localSourceKey
      ? null
      : sourceImages.find(({ key }) => key === selectedSourceKey) ?? null;
  const selectedLocalSource =
    selectedSourceKey === localSourceKey ? localSource : null;
  const selectedVideoSource = selectedLocalSource
    ? {
        url: selectedLocalSource.previewUrl,
        name: selectedLocalSource.fileName,
        assetId: selectedLocalSource.assetId,
        mimeType: selectedLocalSource.file.type,
        bytes: selectedLocalSource.file.size,
        file: selectedLocalSource.file,
      }
    : selectedHistorySource?.image.url
      ? {
          url: selectedHistorySource.image.url,
          name: selectedHistorySource.result.prompt,
          assetId: `${selectedHistorySource.result.id}-${selectedHistorySource.result.images.indexOf(selectedHistorySource.image) + 1}`,
          mimeType: selectedHistorySource.image.mimeType,
          bytes: selectedHistorySource.image.bytes,
          file: null,
        }
      : null;
  const selectedModel =
    getVideoGenerationModel(modelId) ?? mockVideoModels[0];
  // With a configured server, the workflow runs real Higgsfield jobs only;
  // otherwise it offers the clearly labelled local mock models.
  const isHiggsfieldModel = liveVideoGeneration;
  const higgsfieldModel =
    HIGGSFIELD_I2V_MODELS.find((model) => model.id === higgsfieldModelId) ?? defaultHiggsfieldModel;
  const activeModelLabel = isHiggsfieldModel ? higgsfieldModel.name : "mock";
  const endFrameOptions: EndFrameOption[] = sourceImages.flatMap(({ key, result, image }) =>
    image.url
      ? [{ key, url: image.url, label: result.prompt, assetId: `${result.id}-${result.images.indexOf(image) + 1}` }]
      : [],
  );
  // The end frame applies only while the chosen model documents one.
  const activeEndFrame = isHiggsfieldModel && higgsfieldModel.endFrameField ? endFrame : null;

  async function handleGenerate() {
    if (isGenerating) {
      return;
    }

    onGenerationStateChange("validating", null);
    await new Promise<void>((resolve) => window.setTimeout(resolve, 100));
    if (!motionPrompt.trim()) {
      onGenerationStateChange(
        "failed",
        "Enter a motion prompt before submitting a video job.",
      );
      return;
    }
    if (!selectedVideoSource) {
      onGenerationStateChange(
        "failed",
        "Select a source image before submitting a video job.",
      );
      return;
    }
    let providerSettings: HiggsfieldSettings | undefined;
    if (isHiggsfieldModel) {
      if (!validateHiggsfieldI2vPrompt(higgsfieldModel, motionPrompt)) {
        onGenerationStateChange(
          "failed",
          `${higgsfieldModel.name} needs a motion prompt of ${higgsfieldModel.promptMinLength}-${higgsfieldModel.promptMaxLength} characters.`,
        );
        return;
      }
      const converted = toHiggsfieldSettings(higgsfieldModel, higgsfieldValues);
      if (!converted.ok) {
        onGenerationStateChange("failed", converted.message);
        return;
      }
      providerSettings = converted.settings;
    }
    onGenerate({
      prompt: motionPrompt.trim(),
      sourceImageUrl: selectedVideoSource.url,
      sourceImageName: selectedVideoSource.name,
      projectId: projectId || null,
      projectName:
        projects.find((project) => project.id === projectId)?.name ?? null,
      modelId: isHiggsfieldModel ? higgsfieldModel.id : selectedModel.id,
      modelLabel: isHiggsfieldModel ? higgsfieldModel.name : selectedModel.label,
      ...(providerSettings ? { providerSettings } : {}),
      ...(selectedLocalSource && uploadedLocalSources.current.has(selectedLocalSource.assetId)
        ? { uploadedSourceAssetId: uploadedLocalSources.current.get(selectedLocalSource.assetId) }
        : {}),
      ...(activeEndFrame
        ? {
            endFrame: activeEndFrame.kind === "history"
              ? { name: activeEndFrame.label, assetId: activeEndFrame.assetId, file: null }
              : {
                  name: activeEndFrame.label,
                  assetId: uploadedLocalSources.current.get(activeEndFrame.localId) ?? null,
                  file: activeEndFrame.file,
                },
          }
        : {}),
      duration,
      aspectRatio,
      resolution,
      motionOption,
      sourceKind: selectedLocalSource ? "upload" : "history",
      sourceAssetId: selectedVideoSource.assetId,
      sourceMimeType: selectedVideoSource.mimeType,
      sourceBytes: selectedVideoSource.bytes,
      sourceFile: selectedVideoSource.file,
      idempotencyKey: crypto.randomUUID(),
    });
  }

  async function resolveSourceAssetId() {
    if (!selectedVideoSource) throw new Error("Select a source image first.");
    if (!selectedLocalSource) return selectedVideoSource.assetId;
    const cached = uploadedLocalSources.current.get(selectedLocalSource.assetId);
    if (cached) return cached;
    const uploadedId = await uploadSourceImage(selectedLocalSource.file);
    uploadedLocalSources.current.set(selectedLocalSource.assetId, uploadedId);
    return uploadedId;
  }

  async function resolveEndAssetId() {
    if (!activeEndFrame) return null;
    if (activeEndFrame.kind === "history") return activeEndFrame.assetId;
    const cached = uploadedLocalSources.current.get(activeEndFrame.localId);
    if (cached) return cached;
    const uploadedId = await uploadSourceImage(activeEndFrame.file);
    uploadedLocalSources.current.set(activeEndFrame.localId, uploadedId);
    return uploadedId;
  }

  function handleLocalImageChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";

    if (!file) {
      return;
    }

    if (file.size < 1 || file.size > 10 * 1024 * 1024) {
      setUploadError("Source images must be 10 MiB or smaller for the local mock demo.");
      return;
    }

    if (!supportedImageTypes.has(file.type)) {
      setUploadError(
        "Unsupported image format. Choose a PNG, JPEG, WebP, GIF, or AVIF image.",
      );
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    localPreviewUrls.current.add(previewUrl);
    setLocalSource({
      assetId: `upload-${crypto.randomUUID()}`,
      file,
      fileName: file.name,
      previewUrl,
    });
    onSourceSelect(localSourceKey);
    setUploadError(null);
  }

  function appendMotionPromptStarter(starter: string) {
    setMotionPrompt((current) => {
      if (
        current
          .split(/\r?\n/)
          .some((line) => line.trim().toLowerCase() === starter.toLowerCase())
      ) {
        return current;
      }

      if (!current.trim()) {
        return starter;
      }

      const separator = current.endsWith("\n") ? "" : "\n";
      if (current.length + separator.length + starter.length > 4000) {
        return current;
      }
      return `${current}${separator}${starter}`;
    });
  }

  function isMotionPresetDisabled(preset: string) {
    const alreadyAdded = motionPrompt
      .split(/\r?\n/)
      .some((line) => line.trim().toLowerCase() === preset.toLowerCase());
    const separator = motionPrompt && !motionPrompt.endsWith("\n") ? 1 : 0;
    return (
      alreadyAdded ||
      motionPrompt.length + separator + preset.length > 4000
    );
  }

  function removeLocalSource() {
    if (selectedSourceKey === localSourceKey) {
      onSourceSelect("");
    }
    setLocalSource(null);
    setUploadError(null);
  }

  function handleModelChange(value: string) {
    const model = getVideoGenerationModel(value);
    if (!model) {
      return;
    }

    setModelId(model.id);
    setDuration((current) =>
      model.durations.some((option: VideoDuration) => option === current)
        ? current
        : model.durations[0],
    );
    setAspectRatio((current) =>
      model.aspectRatios.some((option: VideoAspectRatio) => option === current)
        ? current
        : model.aspectRatios[0],
    );
    setResolution((current) =>
      model.resolutions.some((option: VideoResolution) => option === current)
        ? current
        : model.resolutions[0],
    );
    setMotionOption((current) =>
      model.motionOptions.some((option: string) => option === current)
        ? current
        : model.motionOptions[0] ?? "",
    );
  }

  return (
    <section
      aria-label="Image-to-Video setup"
      className={isVisible ? "space-y-5 rounded-xl border border-border bg-surface/60 p-4 sm:p-5" : "hidden"}
      hidden={!isVisible}
    >
      <header className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-mono text-caption tracking-[0.16em] text-muted uppercase">
            Generation dock
          </h2>
          <Badge variant="outline">{isHiggsfieldModel ? "Higgsfield" : "UI preview"}</Badge>
        </div>
        <p className="flex flex-wrap gap-1.5" role="status">
          <span className="sr-only">Mode: </span>
          <span
            className={[
              "rounded-full border px-3 py-1 text-caption font-medium",
              activeEndFrame
                ? "border-border text-muted"
                : "border-foreground bg-foreground text-background",
            ].join(" ")}
          >
            Image → Video
          </span>
          {isHiggsfieldModel ? (
            <span
              className={[
                "rounded-full border px-3 py-1 text-caption font-medium",
                activeEndFrame
                  ? "border-primary-action bg-primary-action text-primary-action-foreground"
                  : higgsfieldModel.endFrameField
                    ? "border-border text-muted"
                    : "border-border-subtle text-muted/60 line-through",
              ].join(" ")}
              title={higgsfieldModel.endFrameField ? "Pick a last frame below to switch to this mode." : `${higgsfieldModel.name} does not take a last frame.`}
            >
              First → Last frame
            </span>
          ) : null}
        </p>
      </header>

      <section className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h3 className="text-ui font-medium text-foreground"><span className="mr-2 font-mono text-caption text-primary-action">01</span>First frame</h3>
            <p className="mt-1 text-caption text-muted">
              {isHiggsfieldModel
                ? "Pick an image from History or upload one. Uploads are stored privately when submitted."
                : "History or local preview. Local uploads are checked and discarded in this demo."}
            </p>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="min-w-0 space-y-1">
            <label
              className="text-caption font-medium text-muted"
              htmlFor="video-current-project"
            >
              Current project
            </label>
            <select
              className="h-9 w-full rounded-md border border-border bg-surface px-2 text-small text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              id="video-current-project"
              onChange={(event) => onProjectChange(event.target.value)}
              value={projectId}
            >
              <option value="">No project</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-0 space-y-1">
            <label
              className="text-caption font-medium text-muted"
              htmlFor="video-project-filter"
            >
              Filter by project
            </label>
            <select
              className="h-9 w-full rounded-md border border-border bg-surface px-2 text-small text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              id="video-project-filter"
              onChange={(event) => setProjectFilter(event.target.value)}
              value={projectFilter}
            >
              <option value="">All projects</option>
              <option value="__unassigned__">No project</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-hidden rounded-md border border-border-subtle bg-surface">
          {selectedLocalSource ? (
            <>
              <div className="relative aspect-video bg-surface-elevated">
                <Image
                  alt={`Selected source image: ${selectedLocalSource.fileName}`}
                  className="object-contain p-2"
                  fill
                  sizes="(max-width: 1280px) 100vw, 380px"
                  src={selectedLocalSource.previewUrl}
                  unoptimized
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle px-3 py-2">
                <div className="min-w-0">
                  <p className="text-caption font-medium text-accent">
                    Selected source · Local preview
                  </p>
                  <p className="truncate text-small text-foreground">
                    {selectedLocalSource.fileName}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    onClick={() => fileInputRef.current?.click()}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    Replace
                  </Button>
                  <Button
                    onClick={removeLocalSource}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    Remove
                  </Button>
                </div>
              </div>
            </>
          ) : selectedHistorySource?.image.url ? (
            <>
              <div className="relative aspect-video bg-surface-elevated">
                <Image
                  alt={`Selected source image: ${selectedHistorySource.result.prompt}`}
                  className="object-contain p-2"
                  fill
                  sizes="(max-width: 1280px) 100vw, 380px"
                  src={selectedHistorySource.image.url}
                  unoptimized
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle px-3 py-2">
                <div className="min-w-0">
                  <p className="text-caption font-medium text-accent">
                    Selected source · Generation history
                  </p>
                  <p className="truncate text-small text-foreground">
                    {selectedHistorySource.result.prompt}
                  </p>
                  {!filteredSourceImages.some(
                    ({ key }) => key === selectedHistorySource.key,
                  ) ? (
                    <p className="text-caption text-muted">
                      This image is outside the current project filter.
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    onClick={() => fileInputRef.current?.click()}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    Replace
                  </Button>
                  <Button
                    onClick={() => onSourceSelect("")}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    Remove
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex min-h-28 flex-col items-center justify-center gap-1 px-4 py-5 text-center">
              <p className="text-small font-medium text-foreground">
                No source image selected
              </p>
              <p className="text-caption text-muted">
                Choose from generation history or upload a local preview.
              </p>
            </div>
          )}
        </div>

        {filteredSourceImages.length === 0 ? (
          <p
            className="rounded-md border border-border-subtle bg-surface px-3 py-4 text-small text-muted"
            role="status"
          >
            {sourceImages.length === 0
              ? "No completed generation images are available yet. Generate an image in Image mode first."
              : "No generation images match this project filter."}
          </p>
        ) : null}

        <div
          aria-label="Source image choices"
          className="flex max-w-full gap-2 overflow-x-auto pb-2"
          role="group"
        >
          {filteredSourceImages.map(({ key, result, image }) => {
            const isSelected = selectedHistorySource?.key === key;
            return (
              <button
                aria-pressed={isSelected}
                aria-label={`Select history image: ${result.prompt}`}
                className={[
                  "group w-36 shrink-0 overflow-hidden rounded-md border bg-surface text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
                  isSelected
                    ? "border-primary-action ring-2 ring-primary-action/50"
                    : "border-border-subtle hover:border-border",
                ].join(" ")}
                key={key}
                onClick={() => onSourceSelect(key)}
                type="button"
              >
                <span className="relative block aspect-[16/10] bg-surface-elevated">
                  {image.url ? (
                    <Image
                      alt=""
                      className="object-cover transition-transform duration-200 group-hover:scale-105"
                      fill
                      sizes="(max-width: 640px) 50vw, 180px"
                      src={image.url}
                      unoptimized
                    />
                  ) : null}
                  {isSelected ? (
                    <span className="absolute left-2 top-2 rounded-sm bg-primary-action px-1.5 py-1 text-caption font-medium text-primary-action-foreground">
                      Selected
                    </span>
                  ) : null}
                </span>
                <span className="block px-2 py-2">
                  <span className="block truncate text-small text-foreground">
                    {result.prompt}
                  </span>
                  <span className="mt-1 block truncate text-caption text-muted">
                    {projectNames.get(result.project_id ?? "") ??
                      (result.project_id ? "Previous project" : "No project")}
                    {" · "}
                    {formatDate(result.created_at)}
                  </span>
                </span>
              </button>
            );
          })}

          {localSource ? (
            <button
              aria-pressed={Boolean(selectedLocalSource)}
              aria-label={`Select local image: ${localSource.fileName}`}
              className={[
              "group w-36 shrink-0 overflow-hidden rounded-md border bg-surface text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
                selectedLocalSource
                ? "border-primary-action ring-2 ring-primary-action/50"
                  : "border-border-subtle hover:border-border",
              ].join(" ")}
              onClick={() => onSourceSelect(localSourceKey)}
              type="button"
            >
              <span className="relative block aspect-[16/10] bg-surface-elevated">
                <Image
                  alt=""
                  className="object-cover transition-transform duration-200 group-hover:scale-105"
                  fill
                  sizes="(max-width: 640px) 50vw, 180px"
                  src={localSource.previewUrl}
                  unoptimized
                />
                {selectedLocalSource ? (
                  <span className="absolute left-2 top-2 rounded-sm bg-primary-action px-1.5 py-1 text-caption font-medium text-primary-action-foreground">
                    Selected
                  </span>
                ) : null}
              </span>
              <span className="block truncate px-2 py-2 text-small text-foreground">
                This device · {localSource.fileName}
              </span>
            </button>
          ) : null}

          <button
            aria-label={
              localSource
                ? "Replace local source image"
                : "Upload a source image from this device"
            }
            className="flex w-36 shrink-0 flex-col overflow-hidden rounded-md border border-dashed border-border text-center text-small text-secondary transition-colors hover:border-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            onClick={() => fileInputRef.current?.click()}
            type="button"
          >
            <span className="flex aspect-video w-full flex-col items-center justify-center gap-1 bg-surface">
              <span aria-hidden="true" className="text-xl leading-none">
                +
              </span>
              <span>
                {localSource ? "Replace local image" : "Upload from device"}
              </span>
            </span>
          </button>
        </div>

        <input
          ref={fileInputRef}
          accept="image/avif,image/gif,image/jpeg,image/png,image/webp"
          aria-label="Choose a local source image"
          className="sr-only"
          onChange={handleLocalImageChange}
          type="file"
        />
        {uploadError ? (
          <p className="text-small text-red-200" role="alert">
            {uploadError}
          </p>
        ) : null}
      </section>

      {isHiggsfieldModel && higgsfieldModel.endFrameField ? (
        <HiggsfieldEndFramePicker
          disabled={isGenerating}
          modelName={higgsfieldModel.name}
          onLocalPreview={(url) => localPreviewUrls.current.add(url)}
          onSelect={setEndFrame}
          options={endFrameOptions}
          selected={endFrame}
        />
      ) : isHiggsfieldModel ? (
        <p className="text-ui font-medium text-foreground">
          <span className="mr-2 font-mono text-caption text-primary-action">02</span>Last frame
          <span className="ml-2 text-small font-normal text-muted">
            {higgsfieldModel.name} has no last-frame input. Pick a model marked “first/last frame” or with end-frame support to use one.
          </span>
        </p>
      ) : null}

      <div className="space-y-1">
        <div className="flex items-end justify-between gap-3">
          <label
            className="text-ui font-medium text-foreground"
            htmlFor="video-motion-prompt"
          >
            <span className="mr-2 font-mono text-caption text-primary-action">03</span>Motion prompt
          </label>
          <span className="text-small tabular-nums text-muted">
            {motionPrompt.length}/4000
          </span>
        </div>
        <Textarea
          className="min-h-20"
          id="video-motion-prompt"
          maxLength={4000}
          onChange={(event) => {
            setMotionPrompt(event.target.value);
            if (generationState.phase === "failed") {
              onGenerationStateChange("idle");
            }
          }}
          placeholder="Describe how the selected image should move, including camera motion and any elements to keep stable..."
          value={motionPrompt}
        />
        <details className="rounded-md border border-border-subtle bg-surface/50">
          <summary className="cursor-pointer px-3 py-2 text-small font-medium text-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring">
            Browse motion ideas
            <span className="ml-2 font-normal text-muted">
              Camera, subject, environment, effects, and loops
            </span>
          </summary>
          <div className="space-y-3 border-t border-border-subtle px-3 py-3">
            {motionPromptCategories.map((category) => (
              <div
                aria-label={category.label}
                className="space-y-1.5"
                key={category.label}
                role="group"
              >
                <p className="text-caption font-medium text-muted">
                  {category.label}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {category.presets.map((preset) => (
                    <Button
                      disabled={isMotionPresetDisabled(preset.prompt)}
                      key={preset.label}
                      onClick={() => appendMotionPromptStarter(preset.prompt)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </details>
      </div>

      <div className="space-y-2 border-t border-border-subtle pt-2">
        {isHiggsfieldModel ? (
          <HiggsfieldVideoSettings
            disabled={isGenerating}
            hasSource={Boolean(selectedVideoSource)}
            resolveSourceAssetId={resolveSourceAssetId}
            resolveEndAssetId={resolveEndAssetId}
            endFrameKey={activeEndFrame ? (activeEndFrame.kind === "history" ? activeEndFrame.key : activeEndFrame.localId) : ""}
            endFrameSlot={null}
            modelId={higgsfieldModel.id}
            onModelChange={(model) => {
              setHiggsfieldModelId(model.id);
              setHiggsfieldValues(defaultHiggsfieldFormValues(model));
            }}
            onValuesChange={setHiggsfieldValues}
            values={higgsfieldValues}
          />
        ) : (
          <>
        <div className="flex items-center justify-between gap-3">
          <label
            className="shrink-0 text-small font-medium text-secondary"
            htmlFor="video-model"
          >
            Video model
          </label>
          <select
            className="h-9 w-44 rounded-md border border-border bg-surface px-3 text-small text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            id="video-model"
            onChange={(event) => handleModelChange(event.target.value)}
            value={modelId}
          >
            {mockVideoModels.map((model) => (
              <option key={model.id} value={model.id}>
                {model.label}
              </option>
            ))}
          </select>
        </div>

        <details className="border-t border-border-subtle pt-2">
          <summary className="cursor-pointer text-small font-medium text-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring">
            Advanced settings
          </summary>
          <div className="grid gap-3 pt-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <label
                className="text-caption font-medium text-muted"
                htmlFor="video-duration"
              >
                Duration
              </label>
              <select
                className="h-9 w-full rounded-md border border-border bg-surface-elevated px-2 text-small text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                id="video-duration"
                onChange={(event) =>
                  setDuration(event.target.value as VideoDuration)
                }
                value={duration}
              >
                {selectedModel.durations.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label
                className="text-caption font-medium text-muted"
                htmlFor="video-aspect-ratio"
              >
                Aspect ratio
              </label>
              <select
                className="h-9 w-full rounded-md border border-border bg-surface-elevated px-2 text-small text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                id="video-aspect-ratio"
                onChange={(event) =>
                  setAspectRatio(event.target.value as VideoAspectRatio)
                }
                value={aspectRatio}
              >
                {selectedModel.aspectRatios.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label
                className="text-caption font-medium text-muted"
                htmlFor="video-resolution"
              >
                Resolution
              </label>
              <select
                className="h-9 w-full rounded-md border border-border bg-surface-elevated px-2 text-small text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                id="video-resolution"
                onChange={(event) =>
                  setResolution(event.target.value as VideoResolution)
                }
                value={resolution}
              >
                {selectedModel.resolutions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
            {selectedModel.motionOptions.length > 0 ? (
              <div className="space-y-1">
                <label
                  className="text-caption font-medium text-muted"
                  htmlFor="video-motion-option"
                >
                  Camera movement
                </label>
                <select
                  className="h-9 w-full rounded-md border border-border bg-surface-elevated px-2 text-small text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                  id="video-motion-option"
                  onChange={(event) => setMotionOption(event.target.value)}
                  value={motionOption}
                >
                  {selectedModel.motionOptions.map((option: string) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>
        </details>

          </>
        )}
      </div>

      <div className="space-y-2 border-t border-border-subtle pt-3">
        <Button
          aria-describedby="video-generation-status"
          className="w-full"
          disabled={isGenerating}
          isLoading={isGenerating}
          onClick={handleGenerate}
          size="lg"
          type="button"
        >
          {generationState.phase === "validating"
            ? "Validating..."
            : generationState.phase === "submitting"
              ? `Submitting ${activeModelLabel} job...`
              : generationState.phase === "queued"
                ? "Job queued..."
                : generationState.phase === "processing"
                  ? `Processing ${activeModelLabel} job...`
                  : isHiggsfieldModel ? `Generate video with ${higgsfieldModel.name}` : "Submit mock video job"}
        </Button>
        <p
          className="text-caption text-muted"
          id="video-generation-status"
          role={generationState.phase === "failed" ? "alert" : "status"}
        >
          {previewMode
              ? "Development Preview is local mock only. Real provider requests are disabled here."
            : generationState.error ??
              (generationState.phase === "submitting"
                ? isHiggsfieldModel ? "Submitting to Higgsfield using the server-side job lifecycle." : "Submitting to the local, in-memory mock job service. No provider is called."
                : generationState.phase === "queued"
                  ? isHiggsfieldModel ? `${higgsfieldModel.name} job queued; checking its status.` : "Mock job queued; polling local job status."
                  : generationState.phase === "processing"
                    ? isHiggsfieldModel ? `${higgsfieldModel.name} is generating this video. This can take several minutes.` : "Mock provider lifecycle is processing this job."
                    : generationState.phase === "completed"
                      ? isHiggsfieldModel ? "Video ready and saved privately to the Asset Library." : "Mock lifecycle completed; no video file or persistent asset was created."
                      : generationState.phase === "cancelled"
                        ? isHiggsfieldModel ? "Cancellation was processed." : "Mock lifecycle cancelled; no video file was created."
                        : generationState.phase === "validating"
                          ? "Checking the motion prompt and selected source image."
                          : isHiggsfieldModel
                            ? "Generates a real video with Higgsfield. Successful videos are charged to the Higgsfield account."
                            : "Local development only. Jobs are in memory and do not create a persistent record or asset.")}
        </p>
        <p className="text-caption text-muted" role="note">
          {isHiggsfieldModel ? "Choose an owned History image or upload a PNG/JPEG (up to 25 MiB). Uploads stay in private Storage; provider credentials remain server-side." : "Demo only: uploaded bytes are checked and discarded; no image pixels reach a provider, and no video file is created."}
        </p>
      </div>
    </section>
  );
}

function GeneratorHistorySidebar({
  isVisible,
  projects,
  projectId,
  results,
  selectedResultId,
  onProjectChange,
  onSelectResult,
  onClearResults,
}: {
  isVisible: boolean;
  projects: ProjectOption[];
  projectId: string;
  results: WorkspaceGenerationResult[];
  selectedResultId: string | null;
  onProjectChange: (value: string) => void;
  onSelectResult: (result: WorkspaceGenerationResult) => void;
  onClearResults: () => void;
}) {
  return (
    <aside
      aria-label="Generator workspace navigation"
      className={
        isVisible ? "min-w-0 space-y-4 xl:sticky xl:top-4" : "hidden"
      }
    >
      <div className="space-y-2">
        <label
          className="text-caption font-medium tracking-wide text-muted uppercase"
          htmlFor="workspace-project"
        >
          Current project
        </label>
        <select
          className="h-9 w-full rounded-md border border-border bg-surface px-2 text-small text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          id="workspace-project"
          onChange={(event) => onProjectChange(event.target.value)}
          value={projectId}
        >
          <option value="">No project</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </div>

      <Link
        className="inline-flex items-center gap-2 text-small text-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        href="/assets"
      >
        Asset Library
        <span aria-hidden="true">↗</span>
      </Link>

      <section aria-label="Generation history" className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-caption font-medium tracking-wide text-muted uppercase">
            Recent generations
          </h2>
          {results.length > 0 ? (
            <Button
              onClick={onClearResults}
              size="sm"
              type="button"
              variant="ghost"
            >
              Clear
            </Button>
          ) : null}
        </div>

        {results.length === 0 ? (
          <p className="py-2 text-caption text-muted" role="status">
            Generated images will appear here.
          </p>
        ) : (
          <div className="flex gap-2 overflow-x-auto pb-1 xl:max-h-[calc(100dvh-250px)] xl:flex-col xl:overflow-x-hidden xl:overflow-y-auto xl:pr-1">
            {results.map((result) => {
              const isSelected = selectedResultId === result.id;
              const thumbnail = result.images[0];
              return (
                <button
                  aria-pressed={isSelected}
                  className={[
                    "flex w-52 shrink-0 items-center gap-2 rounded-md p-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring xl:w-full",
                    isSelected
                      ? "bg-surface-elevated ring-1 ring-primary-action/70"
                      : "hover:bg-surface",
                  ].join(" ")}
                  key={result.id}
                  onClick={() => onSelectResult(result)}
                  type="button"
                >
                  <span className="relative size-12 shrink-0 overflow-hidden rounded bg-surface-elevated">
                    {thumbnail?.url ? (
                      <Image
                        alt=""
                        className="object-cover"
                        fill
                        loading={isSelected ? "eager" : "lazy"}
                        sizes="48px"
                        src={thumbnail.url}
                        unoptimized
                      />
                    ) : (
                      <span className="grid size-full place-items-center text-caption text-muted">
                        {result.status === "failed" ? "!" : "..."}
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-caption text-foreground">
                      {result.prompt}
                    </span>
                    <span className="mt-1 flex items-center justify-between gap-2">
                      <span className="truncate text-[10px] text-muted">
                        {formatDate(result.created_at)}
                      </span>
                      <Badge
                        className="px-1.5 py-0 text-[10px]"
                        variant={
                          result.status === "completed"
                            ? "success"
                            : result.status === "failed"
                              ? "secondary"
                              : "outline"
                        }
                      >
                        {result.mock ? "mock" : result.status}
                      </Badge>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </aside>
  );
}

function ImageOutputCanvas({
  result,
  outputIndex,
  previewMode,
  generationState,
  projectName,
  onOutputChange,
  onGenerateAgain,
  onUseAsVideoSource,
  onRetry,
  isLive,
}: {
  result: WorkspaceGenerationResult | null;
  outputIndex: number;
  previewMode: boolean;
  isLive: boolean;
  generationState: WorkflowGenerationState;
  projectName: string | null;
  onOutputChange: (index: number) => void;
  onGenerateAgain: (result: WorkspaceGenerationResult) => void;
  onUseAsVideoSource: (result: GenerationJobView, image: GenerationImageView) => void;
  onRetry: () => void;
}) {
  const image = result?.images[outputIndex] ?? result?.images[0] ?? null;
  const modelLabel = result?.mock?.modelLabel ??
    (result
      ? GENERATION_MODELS.find((model) => model.id === result.model)?.label ??
        result.model
      : null);
  const isGenerating =
    generationState.phase === "validating" ||
    generationState.phase === "generating";
  const isFailed = generationState.phase === "failed";
  const emptyTitle = !result
    ? "Your image canvas is ready"
    : result.status === "failed"
      ? "Image generation failed"
      : result.status === "processing"
        ? "Generation in progress"
        : "Image preview unavailable";
  const emptyDescription = !result
    ? "Generate an image to see it here, or choose an earlier result from the history."
    : result.error_message ??
      (result.status === "completed"
        ? "This result has no available image preview."
        : "The image preview will appear here when the job is complete.");

  return (
    <section
      aria-label="Image output canvas"
      className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-4"
    >
      <header className="flex items-center justify-between gap-3">
        <div>
          <p className="text-caption font-medium tracking-wide text-muted uppercase">
            Image workflow
          </p>
          <h2 className="text-h3 font-semibold text-foreground">Canvas</h2>
        </div>
        {generationState.phase !== "idle" || result ? (
          <Badge
            variant={
              isFailed || result?.status === "failed"
                ? "secondary"
                : isGenerating || result?.status === "processing"
                  ? "outline"
                  : "success"
            }
          >
            {isFailed
              ? "failed"
              : isGenerating
                ? generationState.phase
                : result?.mock
                  ? "mock · success"
                  : result?.status ?? generationState.phase}
          </Badge>
        ) : null}
      </header>

      <div className="relative flex aspect-video min-h-[280px] w-full items-center justify-center overflow-hidden rounded-md bg-surface-elevated sm:min-h-[360px]">
        {isGenerating ? (
          <div
            aria-live="polite"
            className="flex flex-col items-center gap-3 text-center"
            role="status"
          >
            <span
              aria-hidden="true"
              className="size-8 animate-spin rounded-full border-2 border-accent border-r-transparent"
            />
            <p className="text-ui font-medium text-foreground">
              {isLive ? "Generating image..." : "Generating mock image..."}
            </p>
            <p className="text-caption text-muted">
              {isLive
                ? "This can take up to a minute. Keep this page open."
                : "This simulation stays in your browser."}
            </p>
          </div>
        ) : isFailed ? (
          <div
            aria-live="assertive"
            className="flex max-w-md flex-col items-center gap-3 px-5 text-center"
            role="alert"
          >
            <p className="text-ui font-medium text-foreground">
              Image generation failed
            </p>
            <p className="text-small text-muted">
              {generationState.error ?? "Check the prompt and try again."}
            </p>
            <Button
              disabled={previewMode}
              onClick={onRetry}
              size="sm"
              type="button"
              variant="outline"
            >
              Retry
            </Button>
          </div>
        ) : image?.url ? (
          <Image
            alt="Selected generated image"
            className="object-contain"
            fill
            loading="eager"
            sizes="(max-width: 1280px) 100vw, 65vw"
            src={image.url}
            unoptimized
          />
        ) : (
          <EmptyState
            className="min-h-full"
            title={emptyTitle}
            description={emptyDescription}
          />
        )}
      </div>

      {result && !isGenerating && !isFailed && result.images.length > 1 ? (
        <div
          aria-label="Generated image outputs"
          className="flex gap-2 overflow-x-auto py-1"
          role="group"
        >
          {result.images.map((output, index) => (
            <button
              aria-label={`Preview output ${index + 1}`}
              aria-pressed={outputIndex === index}
              className={[
                "relative size-16 shrink-0 overflow-hidden rounded border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
                outputIndex === index
                  ? "border-primary-action ring-1 ring-primary-action/70"
                  : "border-border-subtle",
              ].join(" ")}
              key={output.path}
              onClick={() => onOutputChange(index)}
              type="button"
            >
              {output.url ? (
                <Image
                  alt=""
                  className="object-cover"
                  fill
                  sizes="64px"
                  src={output.url}
                  unoptimized
                />
              ) : null}
            </button>
          ))}
        </div>
      ) : null}

      {result && !isGenerating && !isFailed ? (
        <div className="flex flex-col gap-3 border-t border-border-subtle pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-caption text-muted">
              {modelLabel} · {formatDate(result.created_at)}
              {typeof result.settings.aspectRatio === "string"
                ? ` · ${result.settings.aspectRatio}`
                : ""}
              {typeof result.settings.imageSize === "string"
                ? ` · ${result.settings.imageSize}`
                : ""}
              {result.images.length > 1
                ? ` · Output ${outputIndex + 1} of ${result.images.length}`
                : ""}
            </p>
            <div className="max-w-full min-w-0">
              <p className="truncate text-caption text-secondary">
                {result.prompt}
              </p>
              {projectName ? (
                <p className="truncate text-caption text-muted">
                  Project: {projectName}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {image?.downloadUrl ? (
              <a
                className="inline-flex h-9 items-center rounded-md border border-border px-3 text-small text-foreground hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                download
                href={image.downloadUrl}
              >
                Download
              </a>
            ) : null}
            {image && !result.mock ? (
              <Link
                className="inline-flex h-9 items-center rounded-md border border-border px-3 text-small text-foreground hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                href={`/assets/${createAssetKey(result.id, outputIndex + 1)}`}
              >
                Asset details
              </Link>
            ) : null}
            <Button
              onClick={() => onGenerateAgain(result)}
              size="sm"
              type="button"
              variant="outline"
            >
              Reuse settings
            </Button>
            <Button
              disabled={!image?.url}
              onClick={() => image && onUseAsVideoSource(result, image)}
              size="sm"
              type="button"
              variant="secondary"
            >
              Use as Image-to-Video source
            </Button>
          </div>
          {result.mock ? (
            <p className="text-caption text-muted">
              Mock output · local only · not saved to Asset Library
            </p>
          ) : null}
          {previewMode ? (
            <p className="text-caption text-muted">
              Generation is disabled in Preview Mode. These are sample results.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function VideoOutputCanvas({
  result,
  generationState,
  onRetry,
  onCancel,
  canCancel,
  canRetry,
  isLive,
}: {
  isLive: boolean;
  result: VideoMockResult | null;
  generationState: WorkflowGenerationState;
  onRetry: () => void;
  onCancel: () => void;
  canCancel: boolean;
  canRetry: boolean;
}) {
  const isGenerating =
    generationState.phase === "validating" ||
    generationState.phase === "submitting" ||
    generationState.phase === "queued" ||
    generationState.phase === "processing" ||
    generationState.phase === "generating";
  const isFailed = generationState.phase === "failed";

  return (
    <section
      aria-label="Video output canvas"
      className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-4"
    >
      <header>
        <p className="text-caption font-medium tracking-wide text-muted uppercase">
          Image-to-Video workflow
        </p>
        <h2 className="text-h3 font-semibold text-foreground">Video canvas</h2>
        <p className="mt-1 text-caption text-muted">
          Source image <span aria-hidden="true">→</span> Motion prompt{" "}
          <span aria-hidden="true">→</span> {result?.provider === "higgsfield" ? `${result.modelLabel} output` : isLive ? "Higgsfield video output" : "Mock job output"}
        </p>
      </header>
      <div className="relative flex aspect-video min-h-[280px] w-full items-center justify-center overflow-hidden rounded-md bg-surface-elevated sm:min-h-[360px]">
        {isGenerating ? (
          <div
            aria-live="polite"
            className="flex flex-col items-center gap-3 text-center"
            role="status"
          >
            <span
              aria-hidden="true"
              className="size-8 animate-spin rounded-full border-2 border-accent border-r-transparent"
            />
            <p className="text-ui font-medium text-foreground">
              {generationState.phase === "submitting"
                ? result?.provider === "higgsfield" ? `Submitting ${result.modelLabel} job...` : "Submitting mock job..."
                : generationState.phase === "queued"
                  ? result?.provider === "higgsfield" ? `${result.modelLabel} job queued...` : "Mock job queued..."
                  : result?.provider === "higgsfield" ? `${result.modelLabel} is generating...` : "Mock job processing..."}
            </p>
            <p className="text-caption text-muted">{result?.provider === "higgsfield" ? "Progress is retrieved through the authenticated server lifecycle." : "No external provider is called."}</p>
            {canCancel ? (
              <Button onClick={onCancel} size="sm" type="button" variant="outline">
                Request cancellation
              </Button>
            ) : null}
          </div>
        ) : isFailed ? (
          <div
            aria-live="assertive"
            className="flex max-w-md flex-col items-center gap-3 px-5 text-center"
            role="alert"
          >
            <p className="text-ui font-medium text-foreground">
              {result?.provider === "higgsfield" ? `${result.modelLabel} job failed` : "Video mock job failed"}
            </p>
            <p className="text-small text-muted">
              {generationState.error ?? "Check the prompt and source image."}
            </p>
            <Button onClick={onRetry} size="sm" type="button" variant="outline">
              {canRetry ? "Retry" : "Review controls"}
            </Button>
          </div>
        ) : generationState.phase === "cancelled" ? (
          <div className="px-5 text-center" role="status">
            <p className="text-ui font-medium text-foreground">{result?.provider === "higgsfield" ? `${result.modelLabel} job cancelled` : "Mock job cancelled"}</p>
            <p className="mt-1 text-caption text-muted">No video output was created.</p>
          </div>
        ) : result && generationState.phase === "completed" ? (
          result.provider === "higgsfield" && result.videoUrl ? (
            <video className="h-full w-full object-contain" controls playsInline preload="metadata" aria-label={`Generated ${result.modelLabel} video`}>
              <source src={result.videoUrl} type="video/mp4" />
            </video>
          ) : result.provider === "higgsfield" ? (
            <div className="px-5 text-center" role="alert">
              <p className="text-ui font-medium text-foreground">Video completed, playback unavailable</p>
              <p className="mt-1 text-caption text-muted">The private output link could not be created. Refresh the job status or check Storage access.</p>
            </div>
          ) : (
            <>
              <Image
                alt={`Source still image: ${result.sourceImageName}`}
                className="object-contain"
                fill
                sizes="(max-width: 1280px) 100vw, 65vw"
                src={result.sourceImageUrl}
                unoptimized
              />
              <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-between gap-2 bg-gradient-to-b from-black/70 to-transparent p-3">
                <Badge variant="outline">Mock job completed</Badge>
                <Badge variant="outline">{result.duration}</Badge>
              </div>
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-4 pb-4 pt-12">
                <p className="text-caption font-semibold text-accent">Input still · no video fixture attached</p>
                <p className="text-caption font-medium text-white">{result.sourceImageName}</p>
                <p className="mt-1 line-clamp-2 text-small text-white/80">{result.prompt}</p>
              </div>
            </>
          )
        ) : (
          <EmptyState
            className="min-h-full"
            title="Your video canvas is ready"
            description="Select a source image and model, then add a motion prompt to generate a video."
          />
        )}
      </div>
      {result && generationState.phase === "completed" ? (
        <div className="flex flex-col gap-3 border-t border-border-subtle pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-caption text-muted">
              {result.modelLabel} · {formatDate(result.createdAt)} · {result.duration}
            </p>
            <p className="max-w-full truncate text-caption text-secondary">
              Selected project (not saved):{" "}
              {result.projectName ?? "No project"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={onRetry} size="sm" type="button" variant="outline">
              {canRetry ? "Generate again" : "Review controls"}
            </Button>
          </div>
          <div className="rounded-md border border-border-subtle bg-surface px-3 py-3 text-small text-secondary" role="status">
            {result.provider === "higgsfield" ? (
              <><p className="font-medium text-foreground">{result.modelLabel} output · private application Storage</p><p className="mt-1 text-caption text-muted">Job {result.id} · signed playback URL expires shortly.</p></>
            ) : (
              <><p className="font-medium text-foreground">{result.output?.label ?? "Mock output metadata"}</p><p className="mt-1">{result.output?.message ?? "Lifecycle completed. No playable video fixture is configured."}</p><p className="mt-1 text-caption text-muted">Job {result.id} · local mock provider · in-memory only</p></>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}

export function GeneratorWorkspace({
  projects,
  initialResults,
  initialProjectId,
  databaseError,
  previewMode,
  initialPrompt,
  initialNegativePrompt,
  promptSourceId,
  promptLoadError,
  initialWorkflow = "image",
  liveImageGeneration = false,
  liveVideoGeneration = false,
  initialMotionPrompt = "",
  initialHiggsfieldModelId = null,
}: {
  initialMotionPrompt?: string;
  initialHiggsfieldModelId?: string | null;
  projects: ProjectOption[];
  initialResults: GenerationJobView[];
  initialProjectId: string | null;
  databaseError: string | null;
  previewMode: boolean;
  initialPrompt: string;
  initialNegativePrompt: string;
  promptSourceId: string | null;
  promptLoadError: string | null;
  initialWorkflow?: WorkflowMode;
  liveImageGeneration?: boolean;
  liveVideoGeneration?: boolean;
}) {
  const isLiveImage =
    liveImageGeneration && !previewMode && liveImageModels.length > 0;
  const imageModels = isLiveImage ? liveImageModels : imageMockModels;
  const formRef = useRef<HTMLFormElement>(null);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [negativePrompt, setNegativePrompt] = useState(initialNegativePrompt);
  const [modelId, setModelId] = useState<ImageModelId>(
    isLiveImage ? liveImageModels[0].id : defaultModel,
  );
  const [aspectRatio, setAspectRatio] = useState<(typeof ASPECT_RATIOS)[number]>(
    defaultImageAspectRatio,
  );
  const [imageSize, setImageSize] = useState<ImageSize>(defaultImageSize);
  const [numberOfOutputs, setNumberOfOutputs] = useState(defaultOutputCount);
  const [projectId, setProjectId] = useState(initialProjectId ?? "");
  const [results, setResults] =
    useState<WorkspaceGenerationResult[]>(initialResults);
  const [selectedResultId, setSelectedResultId] = useState<string | null>(
    initialResults[0]?.id ?? null,
  );
  const [selectedOutputIndex, setSelectedOutputIndex] = useState(0);
  const [videoSourceKey, setVideoSourceKey] = useState("");
  const [workflowMode, setWorkflowMode] = useState<WorkflowMode>(initialWorkflow);
  const [imageGenerationState, setImageGenerationState] = useState(() => {
    const initialStatus = initialResults[0]?.status;
    const phase: GenerationPhase =
      initialStatus === "completed"
        ? "success"
        : initialStatus
          ? "failed"
          : "idle";
    return createGenerationState(
      phase,
      phase === "failed"
        ? initialResults[0]?.error_message ??
            "This earlier job is no longer running. Reuse its settings to retry."
        : null,
    );
  });
  const [videoGenerationState, setVideoGenerationState] =
    useState<WorkflowGenerationState>(() => createGenerationState());
  const [videoResult, setVideoResult] = useState<VideoMockResult | null>(null);
  const [lastVideoRequest, setLastVideoRequest] =
    useState<VideoMockRequest | null>(null);
  const generationLock = useRef(false);
  const videoValidationLock = useRef(false);

  const selectedResult =
    results.find((result) => result.id === selectedResultId) ??
    results[0] ??
    null;
  const selectedModel =
    imageModels.find((model) => model.id === modelId) ??
    imageModels[0];
  const isGenerating =
    imageGenerationState.phase === "validating" ||
    imageGenerationState.phase === "generating" ||
    videoGenerationState.phase === "validating" ||
    videoGenerationState.phase === "submitting" ||
    videoGenerationState.phase === "queued" ||
    videoGenerationState.phase === "processing" ||
    videoGenerationState.phase === "generating";

  function updateGenerationState(
    workflow: WorkflowMode,
    phase: GenerationPhase,
    error: string | null = null,
  ) {
    const nextState = createGenerationState(phase, error);
    if (workflow === "image") {
      setImageGenerationState(nextState);
    } else {
      setVideoGenerationState(nextState);
    }
  }

  function handleModelChange(value: string) {
    const model = imageModels.find((option) => option.id === value);
    if (!model) {
      return;
    }

    setModelId(model.id);
    setImageSize((current) =>
      model.sizes.some((size) => size === current)
        ? current
        : model.sizes[0],
    );
  }

  function imageFormError(normalizedPrompt: string): string | null {
    if (!normalizedPrompt || normalizedPrompt.length > 4000) {
      return "Enter an image prompt between 1 and 4000 characters.";
    }
    if (
      negativePrompt.length > 2000 ||
      !selectedModel.sizes.some((size) => size === imageSize) ||
      !ASPECT_RATIOS.some((ratio) => ratio === aspectRatio) ||
      !Number.isInteger(numberOfOutputs) ||
      numberOfOutputs < 1 ||
      numberOfOutputs > 4
    ) {
      return "Review the image settings and try again.";
    }
    return null;
  }

  function runImageGeneration() {
    void (isLiveImage ? runLiveImageGeneration() : runMockImageGeneration());
  }

  async function runLiveImageGeneration() {
    if (generationLock.current || isGenerating || previewMode) {
      return;
    }
    generationLock.current = true;
    updateGenerationState("image", "validating");
    try {
      const normalizedPrompt = prompt.trim();
      const formError = imageFormError(normalizedPrompt);
      if (formError) {
        updateGenerationState("image", "failed", formError);
        return;
      }

      updateGenerationState("image", "generating");
      const response = await fetch("/api/generations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workflow: "image",
          model: modelId,
          prompt: normalizedPrompt,
          negativePrompt: negativePrompt.trim() || null,
          projectId: projectId || null,
          aspectRatio,
          imageSize,
          numberOfOutputs,
        }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          isRecord(payload) && typeof payload.error === "string"
            ? payload.error
            : "Image generation failed. Please try again later.";
        updateGenerationState("image", "failed", message);
        return;
      }
      const job = isRecord(payload) ? payload.job : null;
      if (!isGenerationJobView(job)) {
        updateGenerationState(
          "image",
          "failed",
          "The server returned an unexpected response. Check the Asset Library before retrying.",
        );
        return;
      }
      setResults((current) => [job, ...current]);
      setSelectedResultId(job.id);
      setSelectedOutputIndex(0);
      if (job.status === "completed") {
        updateGenerationState("image", "success");
      } else {
        updateGenerationState(
          "image",
          "failed",
          job.error_message ?? "Image generation did not complete.",
        );
      }
    } catch {
      updateGenerationState(
        "image",
        "failed",
        "The request could not reach the server. Check your connection and the Asset Library before retrying.",
      );
    } finally {
      generationLock.current = false;
    }
  }

  async function runMockImageGeneration() {
    if (generationLock.current || isGenerating || previewMode) {
      return;
    }
    generationLock.current = true;
    updateGenerationState("image", "validating");
    try {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 100));
      const normalizedPrompt = prompt.trim();
      const formError = imageFormError(normalizedPrompt);
      if (formError) {
        updateGenerationState("image", "failed", formError);
        return;
      }

      updateGenerationState("image", "generating");
      await new Promise<void>((resolve) => window.setTimeout(resolve, 700));

      const id = `mock-${crypto.randomUUID()}`;
      const createdAt = new Date().toISOString();
      const images = Array.from({ length: numberOfOutputs }, (_, index) => {
        const mockImage = createMockSvgDataUrl(
          `MOCK IMAGE PREVIEW ${index + 1} OF ${numberOfOutputs}`,
          normalizedPrompt.slice(0, 100),
          aspectRatio,
        );
        return {
          path: `${id}/output-${index + 1}.svg`,
          mimeType: "image/svg+xml" as const,
          bytes: mockImage.bytes,
          url: mockImage.url,
          downloadUrl: mockImage.url,
        };
      });
      const result: WorkspaceGenerationResult = {
        id,
        project_id: projectId || null,
        prompt: normalizedPrompt,
        negative_prompt: negativePrompt.trim() || null,
        model: modelId,
        settings: {
          aspectRatio,
          imageSize,
          numberOfOutputs,
          mock: true,
        },
        status: "completed",
        error_message: null,
        created_at: createdAt,
        completed_at: createdAt,
        images,
        mock: {
          workflow: "image",
          modelId,
          modelLabel: selectedModel.label,
        },
      };
      setResults((current) => [result, ...current]);
      setSelectedResultId(result.id);
      setSelectedOutputIndex(0);
      updateGenerationState("image", "success");
    } catch (generationError) {
      updateGenerationState(
        "image",
        "failed",
        generationError instanceof Error
          ? generationError.message
          : "The mock image preview could not be created.",
      );
    } finally {
      generationLock.current = false;
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (workflowMode === "image") {
      runImageGeneration();
    }
  }

  async function runMockVideoGeneration(
    request: VideoMockRequest,
    validationLockAcquired = false,
  ) {
    if (request.modelId.startsWith("higgsfield-")) {
      await runHiggsfieldVideoGeneration(request, validationLockAcquired);
      return;
    }
    if (
      (generationLock.current && !validationLockAcquired) ||
      previewMode
    ) {
      updateGenerationState(
        "video",
        "failed",
        "Another generation is already in progress. Try again when it finishes.",
      );
      return;
    }
    generationLock.current = true;
    videoValidationLock.current = false;
    setLastVideoRequest(request);
    updateGenerationState("video", "submitting");
    try {
      const form = new FormData();
      form.set("request", JSON.stringify({
        modelId: request.modelId,
        prompt: request.prompt,
        settings: {
          duration: request.duration,
          aspectRatio: request.aspectRatio,
          resolution: request.resolution,
          ...(request.motionOption ? { motionOption: request.motionOption } : {}),
        },
        sourceImage: {
          kind: request.sourceKind,
          assetId: request.sourceAssetId,
          name: request.sourceImageName,
          mimeType: request.sourceMimeType,
          bytes: request.sourceBytes,
        },
      }));
      if (request.sourceFile) form.set("sourceImage", request.sourceFile);

      const submitResponse = await fetch("/api/mock-video-jobs", {
        method: "POST",
        body: form,
      });
      const submitPayload = await submitResponse.json() as {
        job?: { id: string; status: GenerationPhase; createdAt: string };
        error?: string;
      };
      if (!submitResponse.ok || !submitPayload.job) {
        throw new Error(submitPayload.error ?? "Mock generation job could not be submitted.");
      }

      const jobId = submitPayload.job.id;
      setVideoResult({
        ...request,
        id: jobId,
        createdAt: submitPayload.job.createdAt,
        provider: "local_mock",
        output: null,
      });
      updateGenerationState("video", "queued");

      for (let attempt = 0; attempt < 20; attempt += 1) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 250));
        const response = await fetch(`/api/mock-video-jobs/${encodeURIComponent(jobId)}/poll`, {
          method: "POST",
        });
        const payload = await response.json() as {
          job?: {
            status: "queued" | "processing" | "completed" | "failed" | "cancelled";
            error: string | null;
            output: VideoMockResult["output"];
          };
          error?: string;
        };
        if (!response.ok || !payload.job) {
          throw new Error(payload.error ?? "Mock generation status could not be retrieved.");
        }
        if (payload.job.status === "completed") {
          setVideoResult((current) => current ? { ...current, output: payload.job?.output ?? null } : current);
          updateGenerationState("video", "completed");
          return;
        }
        if (payload.job.status === "failed") {
          updateGenerationState("video", "failed", payload.job.error ?? "Mock provider failed.");
          return;
        }
        if (payload.job.status === "cancelled") {
          updateGenerationState("video", "cancelled");
          return;
        }
        updateGenerationState("video", payload.job.status);
      }
      throw new Error("Mock job status polling timed out. The in-memory job may still be running.");
    } catch (generationError) {
      updateGenerationState(
        "video",
        "failed",
        generationError instanceof Error
          ? generationError.message
          : "The mock video job could not be completed.",
      );
    } finally {
      generationLock.current = false;
    }
  }

  async function runHiggsfieldVideoGeneration(request: VideoMockRequest, validationLockAcquired = false) {
    if ((generationLock.current && !validationLockAcquired) || previewMode) {
      updateGenerationState("video", "failed", "Higgsfield generation is unavailable in Development Preview or while another job is active.");
      return;
    }
    generationLock.current = true;
    videoValidationLock.current = false;
    setLastVideoRequest(request);
    updateGenerationState("video", "submitting");
    try {
      let sourceAssetId = request.sourceAssetId;
      if (request.sourceKind === "upload") {
        if (request.uploadedSourceAssetId) {
          sourceAssetId = request.uploadedSourceAssetId;
        } else {
          if (!request.sourceFile) throw new Error("Choose the source image again before submitting.");
          sourceAssetId = await uploadSourceImage(request.sourceFile);
        }
      }
      let endAssetId: string | null = null;
      if (request.endFrame) {
        if (request.endFrame.assetId) {
          endAssetId = request.endFrame.assetId;
        } else {
          if (!request.endFrame.file) throw new Error("Choose the end frame again before submitting.");
          endAssetId = await uploadSourceImage(request.endFrame.file);
        }
      }
      const response = await fetch("/api/video-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          modelId: request.modelId,
          prompt: request.prompt,
          sourceKind: request.sourceKind,
          sourceAssetId,
          ...(endAssetId ? { endAssetId } : {}),
          projectId: request.projectId,
          idempotencyKey: request.idempotencyKey,
          settings: request.providerSettings ?? {},
        }),
      });
      const submitted = await response.json() as {
        job?: { id: string; status: GenerationPhase; createdAt: string; retryAllowed?: boolean; error?: string | null };
        error?: string;
      };
      if (!response.ok || !submitted.job) throw new Error(submitted.error ?? `${request.modelLabel} job could not be submitted.`);
      const jobId = submitted.job.id;
      const submittedTerminal = ["completed", "failed", "cancelled"].includes(submitted.job.status);
      setVideoResult({ ...request, id: jobId, createdAt: submitted.job.createdAt, provider: "higgsfield", videoUrl: null, terminal: submittedTerminal, retryAllowed: submitted.job.retryAllowed, output: null });
      updateGenerationState("video", submitted.job.status === "failed" ? "failed" : "queued", submitted.job.error ?? null);
      await pollHiggsfieldVideoJob(jobId, true);
    } catch (error) {
      updateGenerationState("video", "failed", error instanceof Error ? error.message : `${request.modelLabel} job failed.`);
    } finally {
      generationLock.current = false;
    }
  }

  async function pollHiggsfieldVideoJob(jobId: string, lockAlreadyHeld = false) {
    if (generationLock.current && !lockAlreadyHeld) return;
    if (!lockAlreadyHeld) generationLock.current = true;
    try {
      // Video models can take several minutes; poll every 3 s for up to 15 minutes.
      for (let attempt = 0; attempt < 300; attempt += 1) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 3_000));
        const pollResponse = await fetch(`/api/video-jobs/${encodeURIComponent(jobId)}/poll`, { method: "POST" });
        const pollPayload = await pollResponse.json() as {
          job?: { status: "queued" | "processing" | "completed" | "failed" | "cancelled"; error: string | null; videoUrl: string | null; retryAllowed?: boolean };
          error?: string;
        };
        if (!pollResponse.ok || !pollPayload.job) throw new Error(pollPayload.error ?? "Video job status could not be retrieved.");
        if (pollPayload.job.status === "completed") {
          setVideoResult((current) => current ? { ...current, videoUrl: pollPayload.job?.videoUrl ?? null, terminal: true } : current);
          updateGenerationState("video", "completed");
          return;
        }
        if (pollPayload.job.status === "failed") {
          setVideoResult((current) => current ? { ...current, terminal: true, retryAllowed: pollPayload.job?.retryAllowed } : current);
          updateGenerationState("video", "failed", pollPayload.job.error ?? "Video generation failed.");
          return;
        }
        if (pollPayload.job.status === "cancelled") {
          setVideoResult((current) => current ? { ...current, terminal: true } : current);
          updateGenerationState("video", "cancelled");
          return;
        }
        updateGenerationState("video", pollPayload.job.status);
      }
      throw new Error("Stopped checking after 15 minutes. The job may still finish; check History or the Asset Library later.");
    } catch (error) {
      updateGenerationState("video", "failed", error instanceof Error ? error.message : "Video job status could not be retrieved.");
    } finally {
      if (!lockAlreadyHeld) generationLock.current = false;
    }
  }

  function retryVideoGeneration() {
    if (videoResult?.provider === "higgsfield" && videoResult.retryAllowed === false) return;
    if (lastVideoRequest) {
      if (videoResult?.provider === "higgsfield" && !videoResult.terminal) {
        void pollHiggsfieldVideoJob(videoResult.id);
      } else {
        void runMockVideoGeneration({
          ...lastVideoRequest,
          idempotencyKey: videoResult?.provider === "higgsfield" ? crypto.randomUUID() : lastVideoRequest.idempotencyKey,
        });
      }
      return;
    }

    const motionPromptInput = document.getElementById("video-motion-prompt");
    motionPromptInput?.scrollIntoView({ behavior: "smooth", block: "center" });
    motionPromptInput?.focus();
  }

  async function cancelVideoGeneration() {
    if (!videoResult) return;
    try {
      const route = videoResult.provider === "higgsfield" ? "/api/video-jobs" : "/api/mock-video-jobs";
      const response = await fetch(`${route}/${encodeURIComponent(videoResult.id)}/cancel`, {
        method: "POST",
      });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Mock job cancellation could not be requested.");
    } catch (cancelError) {
      updateGenerationState(
        "video",
        "failed",
        cancelError instanceof Error ? cancelError.message : "Mock job cancellation failed.",
      );
    }
  }

  function reuseGeneration(result: WorkspaceGenerationResult) {
    setPrompt(result.prompt);
    setNegativePrompt(result.negative_prompt ?? "");
    const savedSize = IMAGE_SIZES.find(
      (size) => size === result.settings.imageSize,
    );
    const compatibleModelId = isLiveImage
      ? result.model
      : result.mock
        ? result.mock.modelId
        : savedSize === "0.5K" || savedSize === "4K"
          ? "mock-image-studio"
          : defaultModel;
    const compatibleModel =
      imageModels.find((model) => model.id === compatibleModelId) ??
      imageModels[0];
    setModelId(compatibleModel.id);
    setImageSize(
      savedSize &&
        compatibleModel.sizes.some((size) => size === savedSize)
        ? savedSize
        : compatibleModel.sizes[0],
    );
    const savedRatio = result.settings.aspectRatio;
    if (
      typeof savedRatio === "string" &&
      ASPECT_RATIOS.some((ratio) => ratio === savedRatio)
    ) {
      setAspectRatio(savedRatio as (typeof ASPECT_RATIOS)[number]);
    }
    const savedProjectId = result.project_id ?? "";
    setProjectId(
      projects.some((project) => project.id === savedProjectId)
        ? savedProjectId
        : "",
    );
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function selectResult(result: WorkspaceGenerationResult) {
    if (result.status === "failed") {
      reuseGeneration(result);
    }
    setSelectedResultId(result.id);
    setSelectedOutputIndex(0);
    updateGenerationState(
      "image",
      result.status === "completed"
        ? "success"
        : "failed",
      result.status === "failed"
        ? result.error_message
        : result.status === "completed"
          ? null
          : "This earlier job is no longer running. Reuse its settings to retry.",
    );
  }

  function useImageAsVideoSource(
    result: GenerationJobView,
    image: GenerationImageView,
  ) {
    setVideoSourceKey(`${result.id}:${image.path}`);
    setWorkflowMode("video");
  }

  function clearResults() {
    setResults([]);
    setSelectedResultId(null);
    setSelectedOutputIndex(0);
    setVideoSourceKey("");
    updateGenerationState("image", "idle");
  }

  return (
    <main className="flex w-full min-w-0 flex-1 flex-col gap-4 px-4 py-4 sm:px-5 lg:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <p className="flex items-center gap-3 font-mono text-caption tracking-[0.18em] text-muted uppercase">
            <span aria-hidden="true" className="inline-block h-px w-8 bg-primary-action" />
            Creative workspace
          </p>
          <h1 className="mt-3 text-h1 text-foreground">
            AI Generator
          </h1>
        </div>
        <div
          aria-label="Generator workflow"
          className="inline-flex rounded-md border border-border bg-surface p-1"
          role="group"
        >
          {([
            ["image", "Image"],
            ["video", "Image → Video"],
          ] as const).map(([mode, label]) => (
            <button
              aria-pressed={workflowMode === mode}
              className={[
                "h-8 rounded-sm px-3 text-small font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
                workflowMode === mode
                  ? "bg-foreground text-background"
                  : "text-secondary hover:text-foreground",
              ].join(" ")}
              key={mode}
              onClick={() => setWorkflowMode(mode)}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {databaseError ? (
        <p
          className="rounded-md border border-red-400/30 bg-red-400/5 px-4 py-3 text-ui text-red-200"
          role="alert"
        >
          {databaseError}
        </p>
      ) : null}
      {previewMode ? (
        <p
          className="rounded-md border border-accent/30 bg-accent/5 px-4 py-3 text-ui text-secondary"
          role="status"
        >
          Image generation is disabled in this preview. Image-to-Video can run
          the local mock job lifecycle; no provider or persistent storage is used.
        </p>
      ) : null}
      <div
        className={
          workflowMode === "video"
            ? "grid min-h-0 flex-1 items-start gap-4 xl:grid-cols-[minmax(320px,380px)_minmax(0,1fr)]"
            : "grid min-h-0 flex-1 items-start gap-4 lg:grid-cols-[190px_minmax(0,1fr)] xl:grid-cols-[190px_minmax(320px,380px)_minmax(0,1fr)]"
        }
      >
        <GeneratorHistorySidebar
          isVisible={workflowMode === "image"}
          onClearResults={clearResults}
          onProjectChange={setProjectId}
          onSelectResult={selectResult}
          projectId={projectId}
          projects={projects}
          results={results}
          selectedResultId={selectedResult?.id ?? null}
        />

        <section
          aria-label="Creation panel"
          className={[
            "min-w-0 space-y-5 xl:overflow-y-auto xl:pr-2",
            workflowMode === "video"
              ? "xl:max-h-[calc(100dvh-18rem)]"
              : "xl:max-h-[calc(100dvh-7rem)]",
          ].join(" ")}
        >
        <form
          ref={formRef}
          className={workflowMode === "image" ? "space-y-4" : "hidden"}
          hidden={workflowMode !== "image"}
          noValidate
          onSubmit={handleSubmit}
        >
          <div>
            <p className="text-caption font-medium tracking-wide text-muted uppercase">
              Image workflow
            </p>
            <h2 className="text-h3 font-semibold text-foreground">
              Create an image
            </h2>
          </div>
          <section className="space-y-4">
            {promptLoadError ? (
              <p
                className="rounded-md border border-red-400/25 bg-red-400/5 px-3 py-2 text-small text-red-200"
                role="alert"
              >
                {promptLoadError}
              </p>
            ) : promptSourceId && initialPrompt ? (
              <p className="text-small text-muted" role="status">
                Prompt loaded from Prompt Library. Review it before generating.
              </p>
            ) : null}
            <div className="flex items-end justify-between gap-3">
              <label
                className="text-ui font-medium text-secondary"
                htmlFor="generation-prompt"
              >
                Main prompt
              </label>
              <span className="text-small tabular-nums text-muted">
                {prompt.length}/4000
              </span>
            </div>
            <Textarea
              autoFocus
              className="min-h-32"
              id="generation-prompt"
              maxLength={4000}
              onChange={(event) => {
                setPrompt(event.target.value);
                if (imageGenerationState.phase === "failed") {
                  updateGenerationState("image", "idle");
                }
              }}
              placeholder="Describe the subject, environment, lighting, composition, and visual style..."
              required
              value={prompt}
            />
            <details className="border-t border-border-subtle pt-3">
              <summary className="cursor-pointer text-small font-medium text-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring">
                Negative prompt{" "}
                <span className="font-normal text-muted">(optional)</span>
              </summary>
              <div className="pt-3">
                <Input
                  id="generation-negative-prompt"
                  maxLength={2000}
                  onChange={(event) => setNegativePrompt(event.target.value)}
                  placeholder="Elements or qualities to avoid"
                  value={negativePrompt}
                />
              </div>
            </details>
          </section>

          <section className="space-y-4 border-t border-border-subtle pt-5">
            <h2 className="text-h3 font-semibold text-foreground">
              Generation settings
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <label
                  className="text-small font-medium text-secondary"
                  htmlFor="generation-model"
                >
                  Model
                </label>
                <select
                  className="h-10 w-full rounded-md border border-border bg-surface px-3 text-body text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                  id="generation-model"
                  onChange={(event) => handleModelChange(event.target.value)}
                  value={modelId}
                >
                  {imageModels.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <label
                  className="text-small font-medium text-secondary"
                  htmlFor="generation-aspect-ratio"
                >
                  Aspect ratio
                </label>
                <select
                  className="h-10 w-full rounded-md border border-border bg-surface px-3 text-body text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                  id="generation-aspect-ratio"
                  onChange={(event) =>
                    setAspectRatio(
                      event.target.value as (typeof ASPECT_RATIOS)[number],
                    )
                  }
                  value={aspectRatio}
                >
                  {selectedModel.aspectRatios.map((ratio) => (
                    <option key={ratio} value={ratio}>
                      {ratio}
                    </option>
                  ))}
                </select>
              </div>
              <details className="sm:col-span-2">
                <summary className="cursor-pointer border-t border-border-subtle pt-3 text-small font-medium text-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring">
                  Advanced settings
                </summary>
                <div className="grid gap-4 pt-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <label
                      className="text-small font-medium text-secondary"
                      htmlFor="generation-size"
                    >
                      Resolution
                    </label>
                    <select
                      className="h-10 w-full rounded-md border border-border bg-surface px-3 text-body text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                      id="generation-size"
                      onChange={(event) =>
                        setImageSize(event.target.value as ImageSize)
                      }
                      value={imageSize}
                    >
                      {selectedModel.sizes.map((size) => (
                        <option key={size} value={size}>
                          {size}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <label
                      className="text-small font-medium text-secondary"
                      htmlFor="generation-count"
                    >
                      Number of outputs
                    </label>
                    <select
                      className="h-10 w-full rounded-md border border-border bg-surface px-3 text-body text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                      id="generation-count"
                      onChange={(event) =>
                        setNumberOfOutputs(Number(event.target.value))
                      }
                      value={numberOfOutputs}
                    >
                      {Array.from(
                        { length: selectedModel.outputCount.max - selectedModel.outputCount.min + 1 },
                        (_, index) => selectedModel.outputCount.min + index,
                      ).map((count) => (
                        <option key={count} value={count}>
                          {count}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </details>
            </div>
            <p className="text-caption leading-5 text-muted">
              {isLiveImage
                ? "Images are generated by Google Gemini, billed per image, and saved privately to the Asset Library."
                : "Mock generation runs locally. No provider request, usage charge, or backend job is created."}
            </p>
          </section>

          <div className="flex flex-wrap gap-3 border-t border-border-subtle pt-5">
            <Button
              aria-describedby="image-generation-status"
              disabled={previewMode || isGenerating}
              isLoading={
                imageGenerationState.phase === "validating" ||
                imageGenerationState.phase === "generating"
              }
              size="lg"
              type="submit"
            >
              {imageGenerationState.phase === "validating"
                ? "Validating..."
                : imageGenerationState.phase === "generating"
                  ? isLiveImage ? "Generating image..." : "Generating mock image..."
                  : previewMode
                    ? "Disabled in preview"
                    : isLiveImage ? "Generate image" : "Generate mock image"}
            </Button>
            <Button
              onClick={() => {
                setPrompt("");
                setNegativePrompt("");
                updateGenerationState("image", "idle");
              }}
              disabled={isGenerating}
              size="lg"
              type="button"
              variant="outline"
            >
              Clear prompt
            </Button>
          </div>
          <p
            className="text-caption text-muted"
            id="image-generation-status"
            role={imageGenerationState.phase === "failed" ? "alert" : "status"}
          >
            {previewMode
              ? "Generation is disabled in Development Preview."
              : imageGenerationState.error ??
                (isLiveImage
                  ? imageGenerationState.phase === "success"
                    ? "Image ready and saved to the Asset Library."
                    : imageGenerationState.phase === "generating"
                      ? `Generating with ${selectedModel.label}. Each image uses paid provider credits.`
                      : imageGenerationState.phase === "validating"
                        ? "Checking the prompt and selected settings."
                        : "Each generated image uses paid provider credits."
                  : imageGenerationState.phase === "success"
                    ? "Mock result ready. No provider was called."
                    : imageGenerationState.phase === "generating"
                      ? "Creating a local-only image preview."
                      : imageGenerationState.phase === "validating"
                        ? "Checking the prompt and selected settings."
                        : "Select a mock model and generate a local preview.")}
          </p>
        </form>

        <VideoWorkflow
          isVisible={workflowMode === "video"}
          liveVideoGeneration={liveVideoGeneration && !previewMode}
          initialMotionPrompt={initialMotionPrompt}
          initialHiggsfieldModelId={initialHiggsfieldModelId}
          onSourceSelect={(key) => {
            setVideoSourceKey(key);
            if (videoGenerationState.phase === "failed") {
              updateGenerationState("video", "idle");
            }
          }}
          onProjectChange={setProjectId}
          onGenerationStateChange={(phase, generationError) => {
            if (phase === "validating") {
              setLastVideoRequest(null);
            }
            if (phase === "validating" && !generationLock.current) {
              generationLock.current = true;
              videoValidationLock.current = true;
            } else if (
              (phase === "failed" || phase === "idle") &&
              videoValidationLock.current
            ) {
              generationLock.current = false;
              videoValidationLock.current = false;
            }
            updateGenerationState("video", phase, generationError ?? null);
          }}
          onGenerate={(request) => {
            void runMockVideoGeneration(
              request,
              videoValidationLock.current,
            );
          }}
          previewMode={previewMode}
          projectId={projectId}
          projects={projects}
          results={results}
          selectedSourceKey={videoSourceKey}
          generationState={videoGenerationState}
          isGenerating={isGenerating}
        />
        </section>

        {workflowMode === "image" ? (
          <ImageOutputCanvas
            onGenerateAgain={reuseGeneration}
            onOutputChange={setSelectedOutputIndex}
            onUseAsVideoSource={useImageAsVideoSource}
            onRetry={() => {
              runImageGeneration();
            }}
            isLive={isLiveImage}
            outputIndex={selectedOutputIndex}
            previewMode={previewMode}
            result={selectedResult}
            generationState={imageGenerationState}
            projectName={
              selectedResult?.project_id
                ? projects.find(
                    (project) => project.id === selectedResult.project_id,
                  )?.name ?? "Project unavailable"
                : null
            }
          />
        ) : (
          <VideoOutputCanvas
            canRetry={Boolean(lastVideoRequest) && videoResult?.retryAllowed !== false}
            canCancel={videoGenerationState.phase === "queued" || videoGenerationState.phase === "processing"}
            generationState={videoGenerationState}
            onCancel={() => void cancelVideoGeneration()}
            isLive={liveVideoGeneration && !previewMode}
            onRetry={retryVideoGeneration}
            result={videoResult}
          />
        )}
      </div>
    </main>
  );
}
