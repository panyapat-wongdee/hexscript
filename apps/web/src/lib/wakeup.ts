import { checkServerHealth, isWakeableColdStartError } from "@/lib/api";
import type { HealthResponse } from "@/types/hexscript";

export interface WakeupOptions {
  signal?: AbortSignal;
  slowThresholdMs?: number;
  pollIntervalMs?: number;
  maxWaitMs?: number;
  healthCheck?: (signal?: AbortSignal) => Promise<HealthResponse>;
  onWakeStart?: () => void;
  onWakeProgress?: (elapsedMs: number) => void;
  onWakeFinish?: () => void;
}

function createAbortError(message = "Server wake-up cancelled"): Error {
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}

function waitWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Executes a REST request with zero idle keep-alive traffic, waking a sleeping backend via /api/health
 * only when the initial call hits a cold-start failure or crosses the slow-response threshold.
 */
export async function executeWithServerWakeup<T>(
  action: () => Promise<T>,
  options: WakeupOptions = {}
): Promise<T> {
  const {
    signal,
    slowThresholdMs = 2_200,
    pollIntervalMs = 2_500,
    maxWaitMs = 90_000,
    healthCheck = checkServerHealth,
    onWakeStart,
    onWakeProgress,
    onWakeFinish,
  } = options;

  if (signal?.aborted) {
    throw createAbortError();
  }

  const startedAt = Date.now();
  let wakeStarted = false;
  let slowTimer: ReturnType<typeof setTimeout> | null = null;
  let progressInterval: ReturnType<typeof setInterval> | null = null;

  const ensureWakeStarted = () => {
    if (!wakeStarted) {
      wakeStarted = true;
      onWakeStart?.();
      onWakeProgress?.(Date.now() - startedAt);
      progressInterval = setInterval(() => {
        onWakeProgress?.(Date.now() - startedAt);
      }, 500);
    }
  };

  const cleanupTimers = () => {
    if (slowTimer !== null) {
      clearTimeout(slowTimer);
      slowTimer = null;
    }
    if (progressInterval !== null) {
      clearInterval(progressInterval);
      progressInterval = null;
    }
  };

  slowTimer = setTimeout(() => {
    ensureWakeStarted();
  }, slowThresholdMs);

  try {
    try {
      const immediate = await action();
      cleanupTimers();
      return immediate;
    } catch (initialError) {
      if (slowTimer !== null) {
        clearTimeout(slowTimer);
        slowTimer = null;
      }

      if (signal?.aborted) {
        throw createAbortError();
      }
      if (!isWakeableColdStartError(initialError)) {
        throw initialError;
      }

      ensureWakeStarted();

      let lastError: unknown = initialError;
      while (Date.now() - startedAt < maxWaitMs) {
        if (signal?.aborted) {
          throw createAbortError();
        }
        try {
          const health = await healthCheck(signal);
          if (health.status === "UP") {
            onWakeProgress?.(Date.now() - startedAt);
            return await action();
          }
        } catch (pollError) {
          if (signal?.aborted) {
            throw createAbortError();
          }
          lastError = pollError;
        }
        await waitWithSignal(pollIntervalMs, signal);
        onWakeProgress?.(Date.now() - startedAt);
      }

      throw lastError;
    }
  } finally {
    cleanupTimers();
    if (wakeStarted) {
      onWakeFinish?.();
    }
  }
}
