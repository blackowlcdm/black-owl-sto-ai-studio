import type {
  GeneratedImage,
  ImageGenerationInput,
  ImageGenerationProvider,
} from "../types";
import type { GenerationProviderAdapter } from "../types";
import { GenerationAdapterError } from "../types";

const API_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

export class ProviderConfigurationError extends Error {
  constructor() {
    super("Gemini image generation is not configured. Set GEMINI_API_KEY.");
    this.name = "ProviderConfigurationError";
  }
}

export class ImageProviderError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "ImageProviderError";
    this.status = status;
  }
}

type GeminiInteractionResponse = {
  id?: unknown;
  response_id?: unknown;
  output_image?: {
    data?: unknown;
    mime_type?: unknown;
  };
};

function providerMessage(status: number) {
  if (status === 401 || status === 403) {
    return "The Gemini API rejected its credentials. Check GEMINI_API_KEY.";
  }
  if (status === 429) {
    return "Gemini is rate limiting requests. Please try again later.";
  }
  if (status === 400) {
    return "Gemini rejected the prompt or generation settings.";
  }
  return "Gemini image generation failed. Please try again later.";
}

export const geminiImageProvider: ImageGenerationProvider = {
  id: "google_gemini",

  isConfigured() {
    return Boolean(process.env.GEMINI_API_KEY?.trim());
  },

  async generate(input: ImageGenerationInput): Promise<GeneratedImage> {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new ProviderConfigurationError();
    }

    const text = input.negativePrompt
      ? `${input.prompt}\n\nAvoid the following: ${input.negativePrompt}`
      : input.prompt;

    let response: Response;
    try {
      response = await fetch(API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
          "Api-Revision": "2026-05-20",
        },
        body: JSON.stringify({
          model: input.model,
          input: [{ type: "text", text }],
          response_format: {
            type: "image",
            mime_type: "image/png",
            aspect_ratio: input.aspectRatio,
            image_size: input.imageSize,
          },
        }),
        signal: input.signal
          ? AbortSignal.any([input.signal, AbortSignal.timeout(60_000)])
          : AbortSignal.timeout(60_000),
        cache: "no-store",
      });
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new ImageProviderError(
          "Gemini image generation timed out. Please try again.",
        );
      }
      console.error("Gemini API request could not be completed.", error);
      throw new ImageProviderError(
        "Could not connect to Gemini image generation.",
      );
    }

    if (!response.ok) {
      throw new ImageProviderError(providerMessage(response.status), response.status);
    }

    let result: GeminiInteractionResponse;
    try {
      result = (await response.json()) as GeminiInteractionResponse;
    } catch {
      throw new ImageProviderError("Gemini returned an unreadable response.");
    }

    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw new ImageProviderError("Gemini returned an invalid response.");
    }

    const imageData = result.output_image?.data;
    if (
      typeof imageData !== "string" ||
      imageData.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(imageData)
    ) {
      throw new ImageProviderError(
        "Gemini completed without returning an image.",
      );
    }

    const bytes = Buffer.from(imageData, "base64");
    if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
      throw new ImageProviderError(
        "Gemini returned an image outside the supported size limit.",
      );
    }

    const mimeType =
      result.output_image?.mime_type === "image/jpeg"
        ? "image/jpeg"
        : result.output_image?.mime_type === "image/png" ||
            result.output_image?.mime_type === undefined
          ? "image/png"
          : null;

    if (!mimeType) {
      throw new ImageProviderError("Gemini returned an unsupported image type.");
    }

    const isPng =
      bytes.length >= 8 &&
      bytes.subarray(0, 8).equals(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      );
    const isJpeg =
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff;
    if ((mimeType === "image/png" && !isPng) || (mimeType === "image/jpeg" && !isJpeg)) {
      throw new ImageProviderError("Gemini returned invalid image data.");
    }

    const providerJobId =
      typeof result.response_id === "string"
        ? result.response_id
        : typeof result.id === "string"
          ? result.id
          : null;

    return { bytes, mimeType, providerJobId };
  },
};

export const geminiGenerationAdapter: GenerationProviderAdapter = {
  id: "google_gemini",
  supportedWorkflows: ["image"],
  capabilities: [
    "text_to_image",
    "negative_prompt",
    "aspect_ratio",
    "image_size",
    "multiple_outputs",
  ],
  getReadiness() {
    // Credential presence and external provider health are deliberately not inferred here.
    return "configured_unverified";
  },
  async execute(input, context) {
    if (context.signal.aborted) throw context.signal.reason ?? new Error("Generation was cancelled.");
    if (input.workflow !== "image") {
      throw new ImageProviderError("Gemini image adapter does not support this workflow.");
    }
    const generationInput: ImageGenerationInput = {
      prompt: input.prompt,
      negativePrompt: input.negativePrompt ?? null,
      model: input.modelId as ImageGenerationInput["model"],
      aspectRatio: String(input.settings.aspectRatio),
      imageSize: String(input.settings.imageSize) as ImageGenerationInput["imageSize"],
      signal: context.signal,
    };
    const outputCount = Number(input.settings.numberOfOutputs ?? 1);
    const images: GeneratedImage[] = [];
    try {
      for (let index = 0; index < outputCount; index += 1) {
        if (context.signal.aborted) throw context.signal.reason ?? new Error("Generation was cancelled.");
        images.push(await geminiImageProvider.generate(generationInput));
      }
    } catch (error) {
      if (error instanceof ProviderConfigurationError) {
        throw new GenerationAdapterError({
          category: "provider_configuration_missing",
          message: "The selected provider requires server-side credentials.",
          cause: error,
        });
      }
      if (error instanceof ImageProviderError) {
        const category = error.status === 401 || error.status === 403
          ? "authentication_failure"
          : error.status === 429
            ? "rate_limited"
            : error.message.toLowerCase().includes("timed out")
              ? "provider_timeout"
              : "provider_execution_failure";
        throw new GenerationAdapterError({
          category,
          message: error.status === 429
            ? "The selected provider is rate limiting requests. Please try again later."
            : error.message.toLowerCase().includes("timed out")
              ? "Generation timed out. Please try again."
              : "Generation provider failed. Please try again later.",
          retryable: error.status === 429 || category === "provider_timeout",
          providerStatus: error.status ?? undefined,
          cause: error,
        });
      }
      throw error;
    }
    return {
      providerResponseId: images.find((image) => image.providerJobId)?.providerJobId ?? null,
      assets: images.map((image, index) => ({
        kind: "image",
        mimeType: image.mimeType,
        bytes: image.bytes,
        filename: `${index + 1}.${image.mimeType === "image/jpeg" ? "jpg" : "png"}`,
        metadata: { index: index + 1 },
      })),
      metadata: {
        providerResponseIds: images.flatMap((image) => image.providerJobId ? [image.providerJobId] : []),
      },
    };
  },
};
