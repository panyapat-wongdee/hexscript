export type SfxCue =
  | "move"
  | "invest"
  | "collect"
  | "shoot"
  | "relocate"
  | "blocked"
  | "planSubmit"
  | "emote"
  | "error"
  | "victory"
  | "defeat"
  | "turnReady"
  | "urgentTick";

const SFX_COOLDOWN_MS = 65;
const SFX_VOLUME_KEY = "hexscript.sfxVolume";
let sfxVolumeCache: number | null = null;

export function getSfxVolume(): number {
  if (sfxVolumeCache !== null) {
    return sfxVolumeCache;
  }
  try {
    if (typeof window !== "undefined" && typeof window.localStorage?.getItem === "function") {
      const raw = window.localStorage.getItem(SFX_VOLUME_KEY);
      if (raw !== null) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) {
          sfxVolumeCache = Math.min(1, Math.max(0, parsed));
          return sfxVolumeCache;
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return 1;
}

export function setSfxVolume(volume: number): void {
  const clamped = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1;
  sfxVolumeCache = clamped;
  try {
    if (typeof window !== "undefined" && typeof window.localStorage?.setItem === "function") {
      window.localStorage.setItem(SFX_VOLUME_KEY, String(clamped));
    }
  } catch {
    // ignore storage errors
  }
}

let sharedAudioContext: AudioContext | null = null;
const lastPlayedByCue = new Map<SfxCue, number>();

export function resetSfxThrottleForTest(): void {
  lastPlayedByCue.clear();
  sharedAudioContext = null;
  sfxVolumeCache = null;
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
  const volume = getSfxVolume();
  if (volume <= 0) {
    return;
  }
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const startAt = ctx.currentTime + delaySec;
  const endAt = startAt + durationSec;

  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, startAt);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), endAt);

  const scaledGain = Math.max(0.001, peakGain * volume);
  gain.gain.setValueAtTime(scaledGain, startAt);
  gain.gain.exponentialRampToValueAtTime(0.001, endAt);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(endAt);
}

function scheduleNoiseBurst(
  ctx: AudioContext,
  durationSec: number,
  cutoffHz: number,
  peakGain = 0.045,
  delaySec = 0
): void {
  const volume = getSfxVolume();
  if (
    volume <= 0 ||
    typeof ctx.createBuffer !== "function" ||
    typeof ctx.createBufferSource !== "function" ||
    typeof ctx.createBiquadFilter !== "function"
  ) {
    return;
  }
  const sampleRate = ctx.sampleRate || 44100;
  const frameCount = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, frameCount, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frameCount; i += 1) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / frameCount);
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(cutoffHz, ctx.currentTime + delaySec);

  const gain = ctx.createGain();
  const startAt = ctx.currentTime + delaySec;
  const endAt = startAt + durationSec;
  gain.gain.setValueAtTime(Math.max(0.001, peakGain * volume), startAt);
  gain.gain.exponentialRampToValueAtTime(0.001, endAt);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start(startAt);
  source.stop(endAt);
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
      void ctx.resume()
        .then(() => {
          if (ctx.state === "running") {
            dispatchSfxCue(ctx, cue);
          }
        })
        .catch(() => {
          // Ignore resume errors
        });
      return;
    }
    dispatchSfxCue(ctx, cue);
  } catch {
    // Ignore audio synthesis errors in headless/restricted browsers
  }
}

function dispatchSfxCue(ctx: AudioContext, cue: SfxCue) {
  switch (cue) {
    case "move":
      // Single tactile hex-step thump
      scheduleTone(ctx, "sine", 220, 310, 0.065, 0, 0.042);
      break;
    case "invest":
      // Warm ascending fifth chime (C5 -> G5)
      scheduleTone(ctx, "triangle", 523, 523, 0.08, 0, 0.045);
      scheduleTone(ctx, "sine", 784, 784, 0.12, 0.055, 0.05);
      break;
    case "collect":
      // Bright crystalline coin pickup (E5 -> B5 -> E6)
      scheduleTone(ctx, "sine", 659, 659, 0.06, 0, 0.045);
      scheduleTone(ctx, "sine", 988, 988, 0.07, 0.045, 0.05);
      scheduleTone(ctx, "triangle", 1319, 1319, 0.11, 0.09, 0.045);
      break;
    case "shoot":
      // Punchy plasma/artillery pulse + filtered burst
      scheduleTone(ctx, "sawtooth", 360, 75, 0.15, 0, 0.065);
      scheduleTone(ctx, "triangle", 180, 55, 0.16, 0, 0.055);
      scheduleNoiseBurst(ctx, 0.11, 1400, 0.045, 0);
      break;
    case "relocate":
      // Sci-fi teleport shimmer
      scheduleTone(ctx, "sine", 330, 523, 0.13, 0, 0.045);
      scheduleTone(ctx, "triangle", 523, 784, 0.14, 0.06, 0.045);
      scheduleTone(ctx, "sine", 784, 1046, 0.14, 0.12, 0.04);
      break;
    case "blocked":
      // Muted double-thud for blocked move or skipped shot
      scheduleTone(ctx, "triangle", 155, 95, 0.07, 0, 0.045);
      scheduleTone(ctx, "triangle", 125, 80, 0.09, 0.07, 0.04);
      break;
    case "planSubmit":
      // Crisp 2-note confirmation chime
      scheduleTone(ctx, "sine", 440, 440, 0.06, 0, 0.045);
      scheduleTone(ctx, "triangle", 659, 659, 0.1, 0.055, 0.05);
      break;
    case "emote":
      // Light playful pop-chime
      scheduleTone(ctx, "sine", 587, 880, 0.08, 0, 0.04);
      scheduleTone(ctx, "sine", 880, 1046, 0.09, 0.06, 0.035);
      break;
    case "error":
      // Descending dissonant double-buzz
      scheduleTone(ctx, "square", 230, 175, 0.1, 0, 0.04);
      scheduleTone(ctx, "square", 175, 120, 0.14, 0.09, 0.04);
      break;
    case "victory":
      // Triumphant major-7th arpeggio
      scheduleTone(ctx, "triangle", 523, 523, 0.1, 0, 0.055);
      scheduleTone(ctx, "triangle", 659, 659, 0.1, 0.08, 0.055);
      scheduleTone(ctx, "triangle", 784, 784, 0.1, 0.16, 0.06);
      scheduleTone(ctx, "sine", 988, 1046, 0.22, 0.24, 0.065);
      break;
    case "defeat":
      // Somber descending minor triad
      scheduleTone(ctx, "sawtooth", 330, 294, 0.14, 0, 0.045);
      scheduleTone(ctx, "sawtooth", 262, 220, 0.16, 0.12, 0.045);
      scheduleTone(ctx, "triangle", 196, 131, 0.24, 0.24, 0.05);
      break;
    case "turnReady":
      // Warm single radar ping
      scheduleTone(ctx, "sine", 523, 784, 0.14, 0, 0.05);
      break;
    case "urgentTick":
      // Crisp high tick
      scheduleTone(ctx, "triangle", 980, 740, 0.055, 0, 0.035);
      break;
  }
}

export function playTurnReady(muted: boolean): void {
  playSfxCue("turnReady", muted);
}

export function playUrgentTick(muted: boolean): void {
  playSfxCue("urgentTick", muted);
}
