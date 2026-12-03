import { afterEach, describe, expect, it, vi } from "vitest";
import {
  playSfxCue,
  resetSfxThrottleForTest,
  resumeSfxContext,
} from "@/lib/sound";

describe("sound synthesizer", () => {
  afterEach(() => {
    resetSfxThrottleForTest();
    vi.useRealTimers();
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

  it("throttles identical SFX cues within 65ms and plays again after cooldown", () => {
    vi.useFakeTimers();
    const start = vi.fn();
    const stop = vi.fn();
    const createOscillator = vi.fn(() => ({
      type: "sine",
      frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
      start,
      stop,
    }));
    const createGain = vi.fn(() => ({
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    }));
    const MockAudioContext = vi.fn(function () {
      return {
        state: "running",
        currentTime: 0,
        destination: {},
        resume: vi.fn(),
        createOscillator,
        createGain,
      };
    });
    vi.stubGlobal("window", { AudioContext: MockAudioContext });

    playSfxCue("move", false);
    playSfxCue("move", false);
    expect(createOscillator).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(70);
    playSfxCue("move", false);
    expect(createOscillator).toHaveBeenCalledTimes(2);
  });

  it("clamps SFX volume [0, 1] and plays turnReady / urgentTick cues", async () => {
    const sound = await import("@/lib/sound");
    expect(typeof sound.setSfxVolume).toBe("function");
    expect(typeof sound.getSfxVolume).toBe("function");
    expect(typeof sound.playTurnReady).toBe("function");
    expect(typeof sound.playUrgentTick).toBe("function");

    sound.setSfxVolume(1.5);
    expect(sound.getSfxVolume()).toBe(1);
    sound.setSfxVolume(-0.2);
    expect(sound.getSfxVolume()).toBe(0);
    sound.setSfxVolume(0.5);
    expect(sound.getSfxVolume()).toBe(0.5);
    expect(() => sound.playTurnReady(false)).not.toThrow();
    expect(() => sound.playUrgentTick(false)).not.toThrow();
  });
});
