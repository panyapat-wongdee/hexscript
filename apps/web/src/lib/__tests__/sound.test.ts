import { afterEach, describe, expect, it, vi } from "vitest";
import { playSfxCue, resumeSfxContext } from "@/lib/sound";

describe("sound synthesizer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("is a silent no-op when muted or AudioContext is unavailable", () => {
    vi.stubGlobal("window", {});
    expect(() => resumeSfxContext()).not.toThrow();
    expect(() => playSfxCue("shoot", false)).not.toThrow();
    expect(() => playSfxCue("victory", true)).not.toThrow();
  });

  it("triggers Web Audio oscillator cues when unmuted and AudioContext exists", () => {
    const start = vi.fn();
    const stop = vi.fn();
    const connect = vi.fn();
    const resume = vi.fn().mockResolvedValue(undefined);
    const createOscillator = vi.fn(() => ({
      type: "sine",
      frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect,
      start,
      stop,
    }));
    const createGain = vi.fn(() => ({
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect,
    }));

    const MockAudioContext = vi.fn(function () {
      return {
        state: "suspended",
        currentTime: 0,
        destination: {},
        resume,
        createOscillator,
        createGain,
      };
    });

    vi.stubGlobal("window", { AudioContext: MockAudioContext });

    playSfxCue("shoot", true);
    expect(createOscillator).not.toHaveBeenCalled();

    resumeSfxContext();
    playSfxCue("shoot", false);
    expect(createOscillator).toHaveBeenCalled();
    expect(createGain).toHaveBeenCalled();
    expect(start).toHaveBeenCalled();
    expect(stop).toHaveBeenCalled();
  });
});
