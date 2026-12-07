import { geminiGenerationAdapter, geminiImageProvider } from "./providers/gemini";
import { mockGenerationProvider } from "./providers/mock";
import type {
  GenerationProviderAdapter,
  ImageGenerationProvider,
} from "./types";
import type { VideoJob, VideoProvider } from "./video-infrastructure";

const providers: Record<"google_gemini", ImageGenerationProvider> = {
  google_gemini: geminiImageProvider,
};

export function getImageGenerationProvider(id: "google_gemini") {
  return providers[id];
}

export const generationProviderAdapters: readonly GenerationProviderAdapter[] = [
  mockGenerationProvider,
  geminiGenerationAdapter,
];

export function getGenerationProviderAdapter(providerId: string) {
  return generationProviderAdapters.find((adapter) => adapter.id === providerId) ?? null;
}

export function createVideoProviderRegistry(providers: Readonly<Record<string, VideoProvider>>): VideoProvider {
  function providerFor(job?: VideoJob) {
    const id = job?.providerId;
    const provider = id ? providers[id] : undefined;
    if (!provider) throw new Error("No video provider is registered for this job.");
    return provider;
  }
  return {
    submit(input) { return providerFor(input.job).submit(input); },
    poll(requestId, signal, job) { return providerFor(job).poll(requestId, signal, job); },
    cancel(requestId, signal, job) { return providerFor(job).cancel(requestId, signal, job); },
  };
}
