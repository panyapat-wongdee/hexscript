import type {
  GameConfig,
  GameMode,
  PlayerSummaryView,
  TileView,
  TurnEventView,
} from "@/types/hexscript";

export const REPLAY_STORAGE_KEY = "hexscript.replays.v1";
const MAX_REPLAY_COUNT = 20;
const MAX_REPLAY_BYTES = 2 * 1024 * 1024;
const MAX_SHARE_HASH_CHARS = 8192;

export interface HexScriptReplayV1 {
  version: "HexScriptReplayV1";
  roomId: string;
  mode: GameMode;
  config: GameConfig;
  recordedAtEpochMs: number;
  winnerSeat: number | null;
  winReason?: string | null;
  players: PlayerSummaryView[];
  initialTiles: TileView[];
  events: TurnEventView[];
  finalPlans: Record<string, string>;
}

function isValidReplay(value: unknown): value is HexScriptReplayV1 {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const r = value as Partial<HexScriptReplayV1>;
  return (
    r.version === "HexScriptReplayV1" &&
    typeof r.roomId === "string" &&
    Array.isArray(r.initialTiles) &&
    Array.isArray(r.events)
  );
}

export function loadMatchReplayHistory(): HexScriptReplayV1[] {
  if (typeof window === "undefined" || !window.localStorage) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(REPLAY_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(isValidReplay).sort((a, b) => b.recordedAtEpochMs - a.recordedAtEpochMs);
  } catch {
    return [];
  }
}

export function saveMatchReplay(replay: HexScriptReplayV1): HexScriptReplayV1[] {
  const existing = loadMatchReplayHistory().filter((item) => item.roomId !== replay.roomId);
  const next = [replay, ...existing]
    .sort((a, b) => b.recordedAtEpochMs - a.recordedAtEpochMs)
    .slice(0, MAX_REPLAY_COUNT);

  let serialized = JSON.stringify(next);
  while (serialized.length > MAX_REPLAY_BYTES && next.length > 1) {
    next.pop();
    serialized = JSON.stringify(next);
  }

  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(REPLAY_STORAGE_KEY, serialized);
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function deleteMatchReplay(roomId: string): HexScriptReplayV1[] {
  const next = loadMatchReplayHistory().filter((item) => item.roomId !== roomId);
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(REPLAY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

function toBase64Url(utf8: string): string {
  const bytes = new TextEncoder().encode(utf8);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(b64: string): string {
  const padded = b64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeReplayToHash(replay: HexScriptReplayV1): string {
  const compact: HexScriptReplayV1 = {
    ...replay,
    initialTiles: replay.initialTiles.filter(
      (t) => t.ownerSeat !== null || (t.terrain && t.terrain !== "NORMAL")
    ),
  };
  const encoded = `#replay=${toBase64Url(JSON.stringify(compact))}`;
  if (encoded.length > MAX_SHARE_HASH_CHARS) {
    throw new Error("Replay exceeds 8 KB URL hash share limit; use JSON export instead.");
  }
  return encoded;
}

export function decodeReplayFromHash(hash: string): HexScriptReplayV1 | null {
  try {
    const trimmed = hash.startsWith("#") ? hash.slice(1) : hash;
    if (!trimmed.startsWith("replay=")) {
      return null;
    }
    const json = fromBase64Url(trimmed.slice("replay=".length));
    const parsed = JSON.parse(json) as unknown;
    return isValidReplay(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
