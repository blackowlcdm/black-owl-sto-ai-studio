import "server-only";

import { createHiggsfieldVideoProvider } from "./providers/higgsfield-video";
import { resolveHiggsfieldCredentialConfig, resolveHiggsfieldWebhookConfiguration } from "./providers/higgsfield-config";
import { createMockVideoProvider } from "./providers/mock-video";
import { createVideoProviderRegistry } from "./provider-registry";
import { createSupabaseVideoJobStore } from "./supabase-video-job-store";
import { runVideoWorkerOnce } from "./video-infrastructure";
import { getSupabaseConfig } from "../supabase/env";
import { parseVideoOutputHosts } from "./video-output-hosts";

export async function runHiggsfieldVideoJob(jobId?: string, lane: "all" | "submit" | "poll" = "all") {
  const credential = resolveHiggsfieldCredentialConfig(process.env);
  if (!credential.ok) throw new Error("Higgsfield server credentials are unavailable or invalid.");
  const webhook = resolveHiggsfieldWebhookConfiguration(process.env);
  if (!webhook.ok) throw new Error("Higgsfield webhook configuration is unavailable or invalid.");
  const { url } = getSupabaseConfig();
  const storageOrigin = new URL(url);
  if (storageOrigin.protocol !== "https:") throw new Error("Higgsfield requires a publicly reachable HTTPS source image.");
  const sourceHost = storageOrigin.hostname.toLowerCase();
  const store = createSupabaseVideoJobStore({
    allowedStorageHosts: [sourceHost],
    allowedProviderOutputHosts: parseVideoOutputHosts(process.env.HIGGSFIELD_VIDEO_OUTPUT_HOSTS),
  });
  const provider = createVideoProviderRegistry({
    local_mock: createMockVideoProvider(),
    higgsfield: createHiggsfieldVideoProvider({
      credentials: credential.value.credentials,
      sourceHosts: [sourceHost],
      outputHosts: parseVideoOutputHosts(process.env.HIGGSFIELD_VIDEO_OUTPUT_HOSTS),
      webhookUrl: webhook.value.webhookUrl ?? undefined,
    }),
  });
  return runVideoWorkerOnce({
    workerId: "authenticated-video-poll",
    leaseMs: 90_000,
    timeoutMs: 30_000,
    jobId,
    lane,
    provider,
    store,
    signal: new AbortController().signal,
  });
}
