import { randomUUID } from "node:crypto";
import nextEnv from "@next/env";
import { config, higgsfield } from "@higgsfield/client/v2";

const endpoint = "bytedance/seedance-2.5/text-to-video";
const terminalStatuses = new Set([
  "completed",
  "failed",
  "nsfw",
  "canceled",
  "cancelled",
]);

interface RequestStatus {
  status: string;
  videoUrl?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRequestStatus(value: unknown): RequestStatus {
  if (!isRecord(value) || typeof value.status !== "string") {
    throw new Error("Higgsfield returned an invalid status response.");
  }

  const video = isRecord(value.video) ? value.video : undefined;

  return {
    status: value.status,
    videoUrl: typeof video?.url === "string" ? video.url : undefined,
  };
}

async function pollRequest(
  statusUrl: string,
  credentials: string,
): Promise<RequestStatus> {
  const url = new URL(statusUrl);
  if (url.origin !== "https://api.higgsfield.ai") {
    throw new Error("Higgsfield returned an unexpected status URL.");
  }

  const deadline = Date.now() + 5 * 60_000;
  let interval = 2_000;

  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, interval));

    const response = await fetch(url, {
      headers: { Authorization: `Key ${credentials}` },
      signal: AbortSignal.timeout(30_000),
    });

    if (!response.ok) {
      throw new Error(`Status polling failed with HTTP ${response.status}.`);
    }

    const status = parseRequestStatus(await response.json());
    if (terminalStatuses.has(status.status)) {
      return status;
    }

    if (status.status !== "queued" && status.status !== "in_progress") {
      throw new Error(`Higgsfield returned an unsupported status: ${status.status}.`);
    }

    interval = Math.min(interval + 1_000, 10_000);
  }

  throw new Error("Timed out while waiting for Higgsfield generation.");
}

async function runExample(): Promise<void> {
  nextEnv.loadEnvConfig(process.cwd());

  const credentials = process.env.HF_CREDENTIALS?.trim();
  if (!credentials || credentials.split(":").length !== 2) {
    throw new Error("Set HF_CREDENTIALS in .env.local as key-id:key-secret.");
  }

  config({
    credentials,
    headers: { "Idempotency-Key": randomUUID() },
  });

  const accepted = await higgsfield.subscribe(endpoint, {
    input: {
      prompt: "A cinematic scene at sunset",
      duration: 5,
      resolution: "720p",
      aspect_ratio: "16:9",
    },
    withPolling: false,
  });

  let result = parseRequestStatus(accepted);
  if (!terminalStatuses.has(result.status)) {
    if (!accepted.status_url) {
      throw new Error("Higgsfield did not return a status URL.");
    }
    result = await pollRequest(accepted.status_url, credentials);
  }

  switch (result.status) {
    case "completed":
      if (!result.videoUrl) {
        throw new Error("Higgsfield completed without returning a video URL.");
      }
      console.log(result.videoUrl);
      return;
    case "failed":
      throw new Error("Higgsfield generation failed.");
    case "nsfw":
      throw new Error("Higgsfield rejected the request during moderation.");
    case "canceled":
    case "cancelled":
      throw new Error("Higgsfield generation was canceled.");
    default:
      throw new Error(`Higgsfield returned an unsupported status: ${result.status}.`);
  }
}

if (process.argv.includes("--run")) {
  runExample().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Unknown error.";
    console.error(`Higgsfield example did not complete: ${message}`);
    process.exitCode = 1;
  });
} else {
  console.info("No request sent. Add --run to submit a billable generation.");
}
