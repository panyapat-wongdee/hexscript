export type SfxCue =
  | "move"
  | "invest"
  | "collect"
  | "shoot"
  | "relocate"
  | "error"
  | "victory"
  | "defeat";

const SFX_COOLDOWN_MS = 65;

let sharedAudioContext: AudioContext | null = null;
const lastPlayedByCue = new Map<SfxCue, number>();

export function resetSfxThrottleForTest(): void {
  lastPlayedByCue.clear();
  sharedAudioContext = null;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") {
    return null;
  }
  if (sharedAudioContext) {
    return sharedAudioContext;
  }
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioCtx = win.AudioContext ?? win.webkitAudioContext;
  if (typeof AudioCtx !== "function") {
    return null;
  }
  try {
    sharedAudioContext = new AudioCtx();
    return sharedAudioContext;
  } catch {
    return null;
  }
}

export function resumeSfxContext(): void {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }
  try {
    if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      void ctx.resume().catch(() => {
        // Ignore browser autoplay policy errors
      });
    }
  } catch {
    // Ignore audio context resume errors
  }
}

function scheduleTone(
  ctx: AudioContext,
  type: OscillatorType,
  startFreq: number,
  endFreq: number,
  durationSec: number,
  delaySec = 0,
  peakGain = 0.06
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const startAt = ctx.currentTime + delaySec;
  const endAt = startAt + durationSec;

  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, startAt);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), endAt);

  gain.gain.setValueAtTime(peakGain, startAt);
  gain.gain.exponentialRampToValueAtTime(0.001, endAt);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(endAt);
}

/**
 * Plays a crisp procedural Web Audio sound effect cue, silently no-oping when muted or unsupported.
 */
export function playSfxCue(cue: SfxCue, muted: boolean): void {
  if (muted) {
    return;
  }
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }
  const now =
    typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
  const prev = lastPlayedByCue.get(cue);
  if (prev !== undefined && now - prev < SFX_COOLDOWN_MS) {
    return;
  }
  lastPlayedByCue.set(cue, now);
  try {
    if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      void ctx.resume().catch(() => {
        // Ignore resume errors
      });
    }
    switch (cue) {
      case "move":
        scheduleTone(ctx, "sine", 240, 320, 0.07, 0, 0.04);
        break;
      case "invest":
        scheduleTone(ctx, "triangle", 440, 660, 0.12, 0, 0.055);
        break;
      case "collect":
        scheduleTone(ctx, "sine", 587, 880, 0.14, 0, 0.055);
        break;
      case "shoot":
        scheduleTone(ctx, "sawtooth", 340, 95, 0.16, 0, 0.07);
        break;
      case "relocate":
        scheduleTone(ctx, "sine", 330, 520, 0.15, 0, 0.055);
        scheduleTone(ctx, "sine", 520, 740, 0.14, 0.08, 0.05);
        break;
      case "error":
        scheduleTone(ctx, "square", 210, 140, 0.16, 0, 0.045);
        break;
      case "victory":
        scheduleTone(ctx, "triangle", 523, 523, 0.11, 0, 0.06);
        scheduleTone(ctx, "triangle", 659, 659, 0.11, 0.09, 0.06);
        scheduleTone(ctx, "triangle", 784, 1046, 0.22, 0.18, 0.07);
        break;
      case "defeat":
        scheduleTone(ctx, "sawtooth", 280, 190, 0.16, 0, 0.055);
        scheduleTone(ctx, "sawtooth", 190, 110, 0.24, 0.14, 0.055);
        break;
    }
  } catch {
    // Ignore audio synthesis errors in headless/restricted browsers
  }
}
