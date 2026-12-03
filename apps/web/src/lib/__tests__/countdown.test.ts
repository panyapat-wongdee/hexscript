import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useTickNow } from "@/lib/countdown";

describe("useTickNow", () => {
  it("syncs nowMs immediately when active transitions from false to true", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    const { result, rerender } = renderHook(({ active }) => useTickNow(active, 0), {
      initialProps: { active: false },
    });
    expect(result.current).toBe(10_000);

    vi.setSystemTime(25_000);
    rerender({ active: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toBe(25_000);

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current).toBe(26_000);
    vi.useRealTimers();
  });
});
