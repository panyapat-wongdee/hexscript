import { afterEach, describe, expect, it, vi } from "vitest";
import { HexScriptApiError } from "@/lib/api";
import { executeWithServerWakeup } from "@/lib/wakeup";

describe("executeWithServerWakeup", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("returns directly without showing wake-up UI when server responds quickly", async () => {
    const onWakeStart = vi.fn();
    const onWakeFinish = vi.fn();
    const healthCheck = vi.fn();

    const result = await executeWithServerWakeup(
      async () => "ready",
      {
        healthCheck,
        onWakeStart,
        onWakeFinish,
      }
    );

    expect(result).toBe("ready");
    expect(onWakeStart).not.toHaveBeenCalled();
    expect(onWakeFinish).not.toHaveBeenCalled();
    expect(healthCheck).not.toHaveBeenCalled();
  });

  it("polls healthCheck after a cold-start failure and retries action once server is UP", async () => {
    vi.useFakeTimers();
    const onWakeStart = vi.fn();
    const onWakeProgress = vi.fn();
    const onWakeFinish = vi.fn();

    const action = vi
      .fn<() => Promise<{ roomId: string }>>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ roomId: "WAKE01" });

    const healthCheck = vi
      .fn()
      .mockRejectedValueOnce(new HexScriptApiError("Bad Gateway", 502))
      .mockResolvedValueOnce({ status: "UP", service: "hexscript-server" });

    const promise = executeWithServerWakeup(action, {
      healthCheck,
      pollIntervalMs: 100,
      onWakeStart,
      onWakeProgress,
      onWakeFinish,
    });

    await vi.runAllTimersAsync();
    const result = await promise;

    expect(result).toEqual({ roomId: "WAKE01" });
    expect(action).toHaveBeenCalledTimes(2);
    expect(healthCheck).toHaveBeenCalledTimes(2);
    expect(onWakeStart).toHaveBeenCalledTimes(1);
    expect(onWakeProgress).toHaveBeenCalled();
    expect(onWakeFinish).toHaveBeenCalledTimes(1);
  });

  it("does not trigger wake-up retry on 4xx domain errors such as ROOM_CAPACITY_REACHED", async () => {
    const onWakeStart = vi.fn();
    const healthCheck = vi.fn();

    const action = vi
      .fn()
      .mockRejectedValue(
        new HexScriptApiError("Room capacity reached", 409, "ROOM_CAPACITY_REACHED")
      );

    await expect(
      executeWithServerWakeup(action, { healthCheck, onWakeStart })
    ).rejects.toMatchObject({ status: 409, code: "ROOM_CAPACITY_REACHED" });

    expect(action).toHaveBeenCalledTimes(1);
    expect(onWakeStart).not.toHaveBeenCalled();
    expect(healthCheck).not.toHaveBeenCalled();
  });

  it("aborts wake-up polling cleanly when user cancels", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const onWakeStart = vi.fn();
    const onWakeFinish = vi.fn();

    const action = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const healthCheck = vi.fn().mockImplementation(async () => {
      controller.abort();
      throw new HexScriptApiError("Bad Gateway", 502);
    });

    const promise = executeWithServerWakeup(action, {
      signal: controller.signal,
      healthCheck,
      pollIntervalMs: 100,
      onWakeStart,
      onWakeFinish,
    });

    const rejection = expect(promise).rejects.toMatchObject({ name: "AbortError" });
    await vi.runAllTimersAsync();
    await rejection;

    expect(onWakeStart).toHaveBeenCalledTimes(1);
    expect(onWakeFinish).toHaveBeenCalledTimes(1);
  });

  it("does not loop when post-wake retry rejects with a 4xx domain error", async () => {
    vi.useFakeTimers();
    const onWakeStart = vi.fn();
    const onWakeFinish = vi.fn();

    const action = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(
        new HexScriptApiError("Room capacity reached", 409, "ROOM_CAPACITY_REACHED")
      );
    const healthCheck = vi
      .fn()
      .mockResolvedValue({ status: "UP", service: "hexscript-server" });

    const promise = executeWithServerWakeup(action, {
      healthCheck,
      pollIntervalMs: 100,
      onWakeStart,
      onWakeFinish,
    });

    const rejection = expect(promise).rejects.toMatchObject({
      status: 409,
      code: "ROOM_CAPACITY_REACHED",
    });
    await vi.runAllTimersAsync();
    await rejection;

    expect(action).toHaveBeenCalledTimes(2);
    expect(healthCheck).toHaveBeenCalledTimes(1);
    expect(onWakeStart).toHaveBeenCalledTimes(1);
    expect(onWakeFinish).toHaveBeenCalledTimes(1);
  });

  it("rejects immediately on Cancel even while initial action promise is still hanging", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const onWakeStart = vi.fn();
    const onWakeFinish = vi.fn();
    let capturedSignal: AbortSignal | undefined;

    const action = vi.fn((signal?: AbortSignal) => {
      capturedSignal = signal;
      return new Promise<string>(() => {
        // Simulates a request held open during cold start
      });
    });

    const promise = executeWithServerWakeup(action, {
      signal: controller.signal,
      slowThresholdMs: 50,
      onWakeStart,
      onWakeFinish,
    });

    await vi.advanceTimersByTimeAsync(60);
    expect(onWakeStart).toHaveBeenCalledTimes(1);

    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(capturedSignal?.aborted).toBe(true);
    expect(onWakeFinish).toHaveBeenCalledTimes(1);
  });
});
