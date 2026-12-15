import type { GenerationMetadataValue } from "./types";

export const VIDEO_OUTPUT_MAX_BYTES = 50 * 1024 * 1024;
export const VIDEO_SOURCE_URL_TTL_SECONDS = 5 * 60;
export const VIDEO_SOURCE_MAX_BYTES = 25 * 1024 * 1024;

export type VideoJobState = "queued" | "processing" | "submitted" | "completed" | "failed" | "cancelled";

export type VideoJob = {
  id: string;
  ownerId: string;
  projectId: string | null;
  idempotencyKey: string;
  providerId?: string;
  modelId?: string;
  prompt?: string;
  settings?: Record<string, unknown>;
  state: VideoJobState;
  attempt: number;
  maxAttempts: number;
  leaseToken: string | null;
  leaseExpiresAt: number | null;
  providerRequestId: string | null;
  providerCorrelationId?: string | null;
  providerExpiresAt?: number | null;
  submittedAt?: number | null;
  cancelUnavailableAt?: number | null;
  nextPollAt: number | null;
  sourceAsset: { jobId: string; outputIndex: number };
  // Optional end (last) frame for models that support first-to-last-frame video.
  endAsset?: { jobId: string; outputIndex: number } | null;
  output: PersistedVideoOutput | null;
  failure: { code: string; message: string } | null;
};

export type PersistedVideoOutput = {
  path: string;
  mimeType: "video/mp4";
  bytes: number;
  providerOutputId: string;
};

export type StoredVideoSubmission = {
  requestUrl: string;
  requestBody: string;
  sourceUrlExpiresAt: number;
};

export type VideoProviderTask = {
  providerRequestId: string;
  state: "queued" | "processing" | "completed" | "failed" | "cancelled";
  outputUrl?: string;
  providerCorrelationId?: string;
  providerExpiresAt?: string;
  mockOutput?: "no_fixture";
  failureCode?: string;
  retryable?: boolean;
  pollAfterMs?: number;
};

export interface VideoProvider {
  prepareSubmission?(input: { job: VideoJob; sourceUrl: string; endFrameUrl?: string | null; idempotencyKey: string }): {
    requestUrl: string;
    requestBody: string;
  };
  submit(input: {
    job: VideoJob;
    sourceUrl: string;
    endFrameUrl?: string | null;
    idempotencyKey: string;
    requestUrl?: string;
    requestBody?: string;
    signal: AbortSignal;
  }): Promise<VideoProviderTask>;
  poll(providerRequestId: string, signal: AbortSignal, job?: VideoJob): Promise<VideoProviderTask>;
  cancel(providerRequestId: string, signal: AbortSignal, job?: VideoJob): Promise<void>;
}

export interface VideoJobStore {
  claim(workerId: string, leaseMs: number, jobId?: string, lane?: "all" | "submit" | "poll"): Promise<VideoJob | null>;
  getSourceUrl(job: VideoJob, ttlSeconds: number): Promise<string>;
  getEndFrameUrl?(job: VideoJob, ttlSeconds: number): Promise<string>;
  recordSubmission(job: VideoJob, leaseToken: string, task: VideoProviderTask): Promise<VideoJob>;
  getSubmissionPayload?(job: VideoJob): Promise<StoredVideoSubmission | null>;
  storeSubmissionPayload?(job: VideoJob, leaseToken: string, request: Omit<StoredVideoSubmission, "sourceUrlExpiresAt"> & { sourceUrlExpiresAt: number }): Promise<StoredVideoSubmission>;
  recordProviderMetadata?(job: VideoJob, leaseToken: string, metadata: { correlationId?: string; expiresAt?: string }): Promise<void>;
  resolveCancellationUnavailable?(job: VideoJob, leaseToken: string): Promise<void>;
  settleProviderCancellation?(job: VideoJob, leaseToken: string): Promise<void>;
  schedulePoll(job: VideoJob, leaseToken: string, nextPollAt: number, state: "submitted" | "processing"): Promise<void>;
  persistOutput(job: VideoJob, outputUrl: string, signal: AbortSignal): Promise<PersistedVideoOutput>;
  complete(job: VideoJob, leaseToken: string, output: PersistedVideoOutput): Promise<void>;
  completeWithoutOutput?(job: VideoJob, leaseToken: string): Promise<void>;
  fail(job: VideoJob, leaseToken: string, code: string): Promise<void>;
  cancel(job: VideoJob, leaseToken: string): Promise<void>;
  isCancellationRequested(job: VideoJob): Promise<boolean>;
  releaseForRetry(job: VideoJob, leaseToken: string, delayMs: number): Promise<void>;
}

export type WorkerResult = "idle" | "queued" | "processing" | "completed" | "failed" | "cancelled" | "retry";

export class InvalidVideoProviderOutput extends Error {
  constructor() {
    super("Video provider output is not eligible for persistence.");
    this.name = "InvalidVideoProviderOutput";
  }
}

async function retryOrFail(options: {
  job: VideoJob;
  store: VideoJobStore;
  leaseToken: string;
  delayMs: number;
}) {
  if (options.job.attempt + 1 >= options.job.maxAttempts) {
    await options.store.fail(options.job, options.leaseToken, "worker_retry_limit_reached");
    return "failed" as const;
  }
  await options.store.releaseForRetry(options.job, options.leaseToken, options.delayMs);
  return "retry" as const;
}

function providerErrorDetails(error: unknown) {
  if (!error || typeof error !== "object") return null;
  const value = error as Record<string, unknown>;
  if (typeof value.code !== "string" && typeof value.retryable !== "boolean") return null;
  return {
    code: typeof value.code === "string" && /^[a-z0-9_]{1,80}$/.test(value.code) ? value.code : "provider_request_failed",
    retryable: value.retryable === true,
    retryAfterMs: typeof value.retryAfterMs === "number" && Number.isFinite(value.retryAfterMs)
      ? Math.max(0, Math.min(3_600_000, value.retryAfterMs)) : null,
    correlationId: typeof value.correlationId === "string" ? value.correlationId : undefined,
  };
}

function jitteredDelay(baseMs: number, random: () => number, retryAfterMs: number | null = null) {
  const boundedRandom = Math.max(0, Math.min(1, random()));
  const jitter = Math.round(baseMs * (0.75 + boundedRandom * 0.5));
  return Math.min(3_600_000, Math.max(jitter, retryAfterMs ?? 0));
}

function sourceUrlsFromStoredRequest(requestBody: string) {
  try {
    const value: unknown = JSON.parse(requestBody);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    // Image-to-video endpoints name the source image either image_url or
    // first_frame_url, and an optional end frame last_frame_url,
    // last_image_url, or end_image_url.
    const record = value as Record<string, unknown>;
    const sourceUrl = record.image_url ?? record.first_frame_url;
    const endFrameUrl = record.last_frame_url ?? record.last_image_url ?? record.end_image_url ?? null;
    if (typeof sourceUrl !== "string" || (endFrameUrl !== null && typeof endFrameUrl !== "string")) return null;
    return { sourceUrl, endFrameUrl };
  } catch {
    return null;
  }
}

function sourcesFromStoredRequest(job: VideoJob, requestBody: string) {
  const urls = sourceUrlsFromStoredRequest(requestBody);
  // A stored request must carry an end frame exactly when the job has one.
  if (!urls || Boolean(job.endAsset) !== Boolean(urls.endFrameUrl)) return null;
  return urls;
}

export function validateProviderOutputUrl(value: string, allowedHosts: readonly string[]) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new InvalidVideoProviderOutput();
  }
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    url.username || url.password ||
    url.port ||
    url.hash ||
    !allowedHosts.some((allowed) => allowed.toLowerCase() === host)
  ) throw new InvalidVideoProviderOutput();
  return url;
}

export function validateVideoBytes(contentType: string | null, bytes: Uint8Array) {
  if (
    contentType?.split(";")[0].trim().toLowerCase() !== "video/mp4" ||
    bytes.byteLength < 12 || bytes.byteLength > VIDEO_OUTPUT_MAX_BYTES ||
    String.fromCharCode(...bytes.subarray(4, 8)) !== "ftyp"
  ) throw new InvalidVideoProviderOutput();
  return { mimeType: "video/mp4" as const, bytes: bytes.byteLength };
}

async function readBoundedBody(response: Response) {
  if (!response.body) throw new InvalidVideoProviderOutput();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > VIDEO_OUTPUT_MAX_BYTES) {
        await reader.cancel();
        throw new InvalidVideoProviderOutput();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function persistProviderVideo(options: {
  outputUrl: string;
  allowedHosts: readonly string[];
  fetcher: typeof fetch;
  upload(path: string, bytes: Uint8Array, mimeType: "video/mp4"): Promise<void>;
  path: string;
  providerOutputId: string;
  signal: AbortSignal;
}): Promise<PersistedVideoOutput> {
  const url = validateProviderOutputUrl(options.outputUrl, options.allowedHosts);
  const response = await options.fetcher(url, {
    method: "GET",
    redirect: "manual",
    credentials: "omit",
    signal: options.signal,
  });
  if (!response.ok || response.status >= 300) throw new InvalidVideoProviderOutput();
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > VIDEO_OUTPUT_MAX_BYTES) {
    throw new InvalidVideoProviderOutput();
  }
  const bytes = await readBoundedBody(response);
  const validated = validateVideoBytes(response.headers.get("content-type"), bytes);
  await options.upload(options.path, bytes, validated.mimeType);
  return {
    path: options.path,
    mimeType: validated.mimeType,
    bytes: validated.bytes,
    providerOutputId: options.providerOutputId,
  };
}

export async function processClaimedVideoJob(options: {
  job: VideoJob;
  workerId: string;
  provider: VideoProvider;
  store: VideoJobStore;
  signal: AbortSignal;
  now?: () => number;
  pollIntervalMs?: number;
  maxRetryDelayMs?: number;
  maxPollingDurationMs?: number;
  random?: () => number;
}): Promise<WorkerResult> {
  const { job, provider, store, signal } = options;
  const leaseToken = job.leaseToken;
  if (!leaseToken) throw new Error("Claimed video job is missing its lease token.");
  const now = options.now ?? Date.now;
  const defaultPoll = options.pollIntervalMs ?? 2_000;
  const maxRetry = options.maxRetryDelayMs ?? 60_000;
  const random = options.random ?? Math.random;

  try {
    if (await store.isCancellationRequested(job)) {
      if (!job.providerRequestId) {
        await store.cancel(job, leaseToken);
        return "cancelled";
      }
      try {
        await provider.cancel(job.providerRequestId, signal, job);
        await store.cancel(job, leaseToken);
        return "cancelled";
      } catch (error) {
        const cancelError = providerErrorDetails(error);
        const reconcileCancellation = cancelError && (cancelError.code === "cancellation_unavailable" || cancelError.retryable);
        if (!cancelError) throw error;
        if (!reconcileCancellation) {
          await store.fail(job, leaseToken, cancelError.code);
          return "failed";
        }
        if (!store.resolveCancellationUnavailable) {
          await store.fail(job, leaseToken, "cancellation_unavailable");
          return "failed";
        }
        await store.resolveCancellationUnavailable(job, leaseToken);
        let observed: VideoProviderTask;
        try {
          observed = await provider.poll(job.providerRequestId, signal, job);
        } catch (pollError) {
          const details = providerErrorDetails(pollError);
          if (details?.correlationId) await store.recordProviderMetadata?.(job, leaseToken, { correlationId: details.correlationId });
          if (details && !details.retryable) {
            await store.fail(job, leaseToken, details.code);
            return "failed";
          }
          return retryOrFail({
            job,
            store,
            leaseToken,
            delayMs: jitteredDelay(Math.min(maxRetry, defaultPoll), random, details?.retryAfterMs ?? null),
          });
        }
        await store.recordProviderMetadata?.(job, leaseToken, {
          ...(observed.providerCorrelationId ? { correlationId: observed.providerCorrelationId } : {}),
          ...(observed.providerExpiresAt ? { expiresAt: observed.providerExpiresAt } : {}),
        });
        if (observed.state === "failed") {
          await store.fail(job, leaseToken, observed.failureCode ?? "provider_failed");
          return "failed";
        }
        if (observed.state === "completed") {
          if (!observed.outputUrl) {
            await store.fail(job, leaseToken, "invalid_provider_output");
            return "failed";
          }
          const output = await store.persistOutput(job, observed.outputUrl, signal);
          await store.complete(job, leaseToken, output);
          return "completed";
        }
        if (observed.state === "cancelled") {
          if (job.providerId === "higgsfield" && store.settleProviderCancellation) {
            await store.settleProviderCancellation(job, leaseToken);
            return "cancelled";
          }
          await store.fail(job, leaseToken, "provider_cancelled_without_confirmed_request");
          return "failed";
        }
        const delay = jitteredDelay(Math.max(defaultPoll, observed.pollAfterMs ?? defaultPoll), random);
        await store.schedulePoll(job, leaseToken, now() + delay, observed.state === "processing" ? "processing" : "submitted");
        return observed.state === "queued" ? "queued" : "processing";
      }
    }

    if (job.state === "queued" || (job.state === "processing" && !job.providerRequestId)) {
      let sourceUrl: string;
      let endFrameUrl: string | null = null;
      let exactRequest: StoredVideoSubmission | null = null;
      const signEndFrame = async () => {
        if (!job.endAsset) return null;
        if (!store.getEndFrameUrl) throw new Error("This video job store cannot sign end frames.");
        return store.getEndFrameUrl(job, VIDEO_SOURCE_URL_TTL_SECONDS);
      };
      if (provider.prepareSubmission && store.getSubmissionPayload && store.storeSubmissionPayload) {
        exactRequest = await store.getSubmissionPayload(job);
        if (exactRequest && exactRequest.sourceUrlExpiresAt <= now()) {
          await store.fail(job, leaseToken, "provider_submission_outcome_unknown");
          return "failed";
        }
        if (!exactRequest) {
          sourceUrl = await store.getSourceUrl(job, VIDEO_SOURCE_URL_TTL_SECONDS);
          endFrameUrl = await signEndFrame();
          const prepared = provider.prepareSubmission({ job, sourceUrl, endFrameUrl, idempotencyKey: job.idempotencyKey });
          exactRequest = await store.storeSubmissionPayload(job, leaseToken, {
            ...prepared,
            sourceUrlExpiresAt: now() + VIDEO_SOURCE_URL_TTL_SECONDS * 1000,
          });
        }
        const stored = sourcesFromStoredRequest(job, exactRequest.requestBody);
        if (!stored) {
          await store.fail(job, leaseToken, "provider_submission_outcome_unknown");
          return "failed";
        }
        sourceUrl = stored.sourceUrl;
        endFrameUrl = stored.endFrameUrl;
      } else {
        sourceUrl = await store.getSourceUrl(job, VIDEO_SOURCE_URL_TTL_SECONDS);
        endFrameUrl = await signEndFrame();
      }
      let task: VideoProviderTask;
      try {
        task = await provider.submit({
          job,
          sourceUrl,
          endFrameUrl,
          idempotencyKey: job.idempotencyKey,
          ...(exactRequest ? { requestUrl: exactRequest.requestUrl, requestBody: exactRequest.requestBody } : {}),
          signal,
        });
      } catch (error) {
        const details = providerErrorDetails(error);
        if (details?.correlationId) {
          await store.recordProviderMetadata?.(job, leaseToken, { correlationId: details.correlationId });
        }
        if (details?.retryable) {
          if (job.attempt + 1 < job.maxAttempts) {
            const base = Math.min(maxRetry, defaultPoll * 2 ** Math.min(job.attempt, 5));
            return retryOrFail({ job, store, leaseToken, delayMs: jitteredDelay(base, random, details.retryAfterMs) });
          }
          await store.fail(job, leaseToken, "provider_submission_outcome_unknown");
          return "failed";
        }
        await store.fail(job, leaseToken, details?.code ?? "provider_submission_outcome_unknown");
        return "failed";
      }
      await store.recordProviderMetadata?.(job, leaseToken, {
        ...(task.providerCorrelationId ? { correlationId: task.providerCorrelationId } : {}),
        ...(task.providerExpiresAt ? { expiresAt: task.providerExpiresAt } : {}),
      });
      const submittedJob = await store.recordSubmission(job, leaseToken, task);
      if (task.state === "failed") {
        await store.fail(job, leaseToken, task.failureCode ?? "provider_failed");
        return "failed";
      }
      if (task.state === "cancelled") {
        await store.cancel(job, leaseToken);
        return "cancelled";
      }
      await store.schedulePoll(
        submittedJob,
        leaseToken,
        now() + jitteredDelay(Math.max(defaultPoll, task.pollAfterMs ?? defaultPoll), random),
        task.state === "processing" ? "processing" : "submitted",
      );
      return task.state === "queued" ? "queued" : "processing";
    }

    if (!job.providerRequestId) throw new Error("Submitted video job has no provider request ID.");
    const maxPollingDurationMs = options.maxPollingDurationMs ?? 30 * 60 * 1000;
    const deadline = job.submittedAt === null || job.submittedAt === undefined
      ? null
      : job.submittedAt + maxPollingDurationMs;
    if ((deadline !== null && now() >= deadline) ||
      (job.providerExpiresAt !== null && job.providerExpiresAt !== undefined && now() >= job.providerExpiresAt)) {
      await store.fail(job, leaseToken, "provider_poll_deadline_exceeded");
      return "failed";
    }
    let task: VideoProviderTask;
    try {
      task = await provider.poll(job.providerRequestId, signal, job);
    } catch (error) {
      if (error instanceof InvalidVideoProviderOutput) {
        await store.fail(job, leaseToken, "invalid_provider_output");
        return "failed";
      }
      const details = providerErrorDetails(error);
      if (details?.correlationId) await store.recordProviderMetadata?.(job, leaseToken, { correlationId: details.correlationId });
      if (details && !details.retryable) {
        await store.fail(job, leaseToken, details.code);
        return "failed";
      }
      const backoff = Math.min(maxRetry, defaultPoll * 2 ** Math.min(job.attempt, 5));
      return retryOrFail({ job, store, leaseToken, delayMs: jitteredDelay(backoff, random, details?.retryAfterMs ?? null) });
    }
    await store.recordProviderMetadata?.(job, leaseToken, {
      ...(task.providerCorrelationId ? { correlationId: task.providerCorrelationId } : {}),
      ...(task.providerExpiresAt ? { expiresAt: task.providerExpiresAt } : {}),
    });
    if (task.state === "failed") {
      if (task.retryable && job.attempt + 1 < job.maxAttempts) {
        return retryOrFail({ job, store, leaseToken, delayMs: jitteredDelay(Math.min(maxRetry, defaultPoll * 2 ** job.attempt), random) });
      }
      await store.fail(job, leaseToken, task.failureCode ?? "provider_failed");
      return "failed";
    }
    if (task.state === "cancelled") {
      if (job.providerId === "higgsfield" && store.settleProviderCancellation) await store.settleProviderCancellation(job, leaseToken);
      else await store.cancel(job, leaseToken);
      return "cancelled";
    }
    if (task.state === "completed") {
      if (!task.outputUrl && task.mockOutput === "no_fixture" && store.completeWithoutOutput) {
        await store.completeWithoutOutput(job, leaseToken);
        return "completed";
      }
      if (!task.outputUrl) throw new InvalidVideoProviderOutput();
      const output = await store.persistOutput(job, task.outputUrl, signal);
      await store.complete(job, leaseToken, output);
      return "completed";
    }
    const pollElapsedMs = job.submittedAt === null || job.submittedAt === undefined ? 0 : Math.max(0, now() - job.submittedAt);
    const pollBase = Math.min(10_000, defaultPoll * 2 ** Math.min(4, Math.floor(pollElapsedMs / 15_000)));
    await store.schedulePoll(
      job,
      leaseToken,
      now() + jitteredDelay(Math.max(pollBase, task.pollAfterMs ?? defaultPoll), random),
      task.state === "processing" ? "processing" : "submitted",
    );
    return "processing";
  } catch (error) {
    if (error instanceof InvalidVideoProviderOutput) {
      await store.fail(job, leaseToken, "invalid_provider_output");
      return "failed";
    }
    if (signal.aborted) {
      return retryOrFail({ job, store, leaseToken, delayMs: Math.min(maxRetry, defaultPoll) });
    }
    return retryOrFail({ job, store, leaseToken, delayMs: Math.min(maxRetry, defaultPoll * 2 ** Math.min(job.attempt, 5)) });
  }
}

export async function runVideoWorkerOnce(options: {
  workerId: string;
  leaseMs: number;
  jobId?: string;
  timeoutMs?: number;
  provider: VideoProvider;
  store: VideoJobStore;
  signal: AbortSignal;
  now?: () => number;
  maxPollingDurationMs?: number;
  random?: () => number;
  lane?: "all" | "submit" | "poll";
}): Promise<WorkerResult> {
  const job = await options.store.claim(options.workerId, options.leaseMs, options.jobId, options.lane ?? "all");
  if (!job) return "idle";
  const timeout = new AbortController();
  const timeoutMs = Math.max(1, Math.min(options.timeoutMs ?? 120_000, options.leaseMs - 1));
  const timer = setTimeout(() => timeout.abort(new Error("Video worker execution timed out.")), timeoutMs);
  timer.unref?.();
  try {
    return await processClaimedVideoJob({
      ...options,
      job,
      signal: AbortSignal.any([options.signal, timeout.signal]),
    });
  } finally {
    clearTimeout(timer);
  }
}

export type VideoOutputMetadata = {
  video: PersistedVideoOutput;
  providerRequestId: string;
};

export function videoMetadataToJson(output: VideoOutputMetadata): GenerationMetadataValue {
  return {
    video: {
      path: output.video.path,
      mimeType: output.video.mimeType,
      bytes: output.video.bytes,
      providerOutputId: output.video.providerOutputId,
    },
    providerRequestId: output.providerRequestId,
  };
}
