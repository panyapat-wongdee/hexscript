import { useEffect, useState } from "react";

/**
 * Formats remaining milliseconds into a compact countdown string (e.g. "45s", "1m 20s").
 */
export function formatRemainingMs(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  if (totalSeconds >= 60) {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  return `${totalSeconds}s`;
}

/**
 * Ticks every 1000ms only while `active` is true, avoiding idle re-renders when no countdown is visible.
 */
export function useTickNow(active: boolean, clockOffsetMs = 0): number {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!active) {
      return;
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setNowMs(Date.now());
      }
    });
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [active]);

  return nowMs + clockOffsetMs;
}
