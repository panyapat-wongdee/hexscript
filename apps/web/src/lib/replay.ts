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

export function isValidReplay(value: unknown): value is HexScriptReplayV1 {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const r = value as Partial<HexScriptReplayV1>;
  return (
    r.version === "HexScriptReplayV1" &&
    typeof r.roomId === "string" &&
    typeof r.recordedAtEpochMs === "number" &&
    Number.isFinite(r.recordedAtEpochMs) &&
    Boolean(r.config) &&
    typeof r.config === "object" &&
    typeof r.config.rows === "number" &&
    r.config.rows > 0 &&
    typeof r.config.cols === "number" &&
    r.config.cols > 0 &&
    Array.isArray(r.players) &&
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
    while (true) {
      try {
        window.localStorage.setItem(REPLAY_STORAGE_KEY, serialized);
        break;
      } catch {
        if (next.length <= 1) {
          break;
        }
        next.pop();
        serialized = JSON.stringify(next);
      }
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

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toBase64Url(utf8: string): string {
  return bytesToBase64Url(new TextEncoder().encode(utf8));
}

function fromBase64Url(b64: string): string {
  return new TextDecoder().decode(base64UrlToBytes(b64));
}

const MAX_INCOMING_HASH_CHARS = 32_768;

async function readStreamWithLimit(
  readable: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<Uint8Array> {
  const reader = readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(`Stream output exceeds ${maxBytes} byte cap`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function compressDeflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream("deflate-raw");
  const writer = cs.writable.getWriter();
  const readPromise = readStreamWithLimit(cs.readable, MAX_REPLAY_BYTES);
  const writePromise = (async () => {
    await writer.write(bytes as unknown as BufferSource);
    await writer.close();
  })();
  const [compressed] = await Promise.all([readPromise, writePromise]);
  return compressed;
}

async function decompressDeflateRaw(bytes: Uint8Array, maxOutputBytes = MAX_REPLAY_BYTES): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const readPromise = readStreamWithLimit(ds.readable, maxOutputBytes);
  const writePromise = (async () => {
    await writer.write(bytes as unknown as BufferSource);
    await writer.close();
  })().catch(() => {
    // Ignore write/close rejection when reader aborts an oversized stream
  });
  const [decompressed] = await Promise.all([readPromise, writePromise]);
  return decompressed;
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

export async function encodeReplayToHashAsync(replay: HexScriptReplayV1): Promise<string> {
  const compact: HexScriptReplayV1 = {
    ...replay,
    initialTiles: replay.initialTiles.filter(
      (t) => t.ownerSeat !== null || (t.terrain && t.terrain !== "NORMAL")
    ),
  };
  const json = JSON.stringify(compact);
  if (typeof CompressionStream !== "undefined") {
    try {
      const compressed = await compressDeflateRaw(new TextEncoder().encode(json));
      const encoded2 = `#replay2=${bytesToBase64Url(compressed)}`;
      if (encoded2.length <= MAX_SHARE_HASH_CHARS) {
        return encoded2;
      }
    } catch {
      // fall through to uncompressed check
    }
  }
  return encodeReplayToHash(replay);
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

export async function decodeReplayFromHashAsync(hash: string): Promise<HexScriptReplayV1 | null> {
  try {
    if (hash.length > MAX_INCOMING_HASH_CHARS) {
      return null;
    }
    const trimmed = hash.startsWith("#") ? hash.slice(1) : hash;
    if (trimmed.startsWith("replay2=") && typeof DecompressionStream !== "undefined") {
      const raw = base64UrlToBytes(trimmed.slice("replay2=".length));
      const decompressed = await decompressDeflateRaw(raw, MAX_REPLAY_BYTES);
      const parsed = JSON.parse(new TextDecoder().decode(decompressed)) as unknown;
      return isValidReplay(parsed) ? parsed : null;
    }
  } catch {
    return null;
  }
  return decodeReplayFromHash(hash);
}

export interface ReplayFrameState {
  tiles: TileView[];
  players: PlayerSummaryView[];
}

export function buildReplayFrameAtCursor(replay: HexScriptReplayV1, cursor: number): ReplayFrameState {
  const tileMap = new Map<string, TileView>();
  for (let r = 0; r < replay.config.rows; r++) {
    for (let c = 0; c < replay.config.cols; c++) {
      tileMap.set(`${r},${c}`, {
        row: r,
        col: c,
        visibility: "NEUTRAL",
        ownerSeat: null,
        type: "NEUTRAL",
        deposit: 0,
        terrain: "NORMAL",
      });
    }
  }

  const initialCenters = new Map<number, { row: number; col: number }>();
  for (const t of replay.initialTiles) {
    tileMap.set(`${t.row},${t.col}`, { ...t });
    if (t.type === "CITY_CENTER" && t.ownerSeat !== null) {
      initialCenters.set(t.ownerSeat, { row: t.row, col: t.col });
    }
  }

  const players: PlayerSummaryView[] = replay.players.map((p) => {
    const center = initialCenters.get(p.seatIndex);
    return {
      ...p,
      defeated: false,
      cityCenterRow: center ? center.row : p.cityCenterRow,
      cityCenterCol: center ? center.col : p.cityCenterCol,
      crewRow: center ? center.row : p.crewRow,
      crewCol: center ? center.col : p.crewCol,
    };
  });

  const limit = Math.max(0, Math.min(cursor, replay.events.length));
  for (let i = 0; i < limit; i++) {
    const ev = replay.events[i];
    const defeatedSeatBefore =
      ev.type === "DEFEAT"
        ? ev.row !== null && ev.col !== null
          ? (tileMap.get(`${ev.row},${ev.col}`)?.ownerSeat ?? (ev.seatIndex >= 0 ? ev.seatIndex : null))
          : ev.seatIndex >= 0
            ? ev.seatIndex
            : null
        : null;
    if (ev.row !== null && ev.col !== null) {
      const key = `${ev.row},${ev.col}`;
      const cur = tileMap.get(key);
      if (cur) {
        if (ev.tileOwnerAfter !== undefined && ev.tileOwnerAfter !== null) {
          const nextOwner = ev.tileOwnerAfter >= 0 ? ev.tileOwnerAfter : null;
          const nextType =
            ev.tileTypeAfter === "CITY_CENTER" || ev.tileTypeAfter === "TERRITORY" || ev.tileTypeAfter === "NEUTRAL"
              ? ev.tileTypeAfter
              : nextOwner !== null
                ? "TERRITORY"
                : "NEUTRAL";
          const nextVisibility = nextOwner === 0 ? "OWNED" : nextOwner !== null ? "ENEMY" : "NEUTRAL";
          tileMap.set(key, {
            ...cur,
            ownerSeat: nextOwner,
            visibility: nextVisibility,
            type: nextType,
            deposit: ev.tileDepositAfter !== undefined && ev.tileDepositAfter !== null ? ev.tileDepositAfter : cur.deposit,
            terrain: ev.ruinClaimed ? "NORMAL" : cur.terrain,
          });
        } else if (ev.type === "INVEST" && cur.ownerSeat === null) {
          // Legacy fallback for replays recorded before post-action delta fields
          tileMap.set(key, {
            ...cur,
            ownerSeat: ev.seatIndex,
            visibility: ev.seatIndex === 0 ? "OWNED" : "ENEMY",
            type: "TERRITORY",
          });
        }
      }
    }

    const actingPlayer = players.find((p) => p.seatIndex === ev.seatIndex);
    if (actingPlayer) {
      if (ev.crewRowAfter !== undefined && ev.crewRowAfter !== null && ev.crewColAfter !== undefined && ev.crewColAfter !== null) {
        actingPlayer.crewRow = ev.crewRowAfter;
        actingPlayer.crewCol = ev.crewColAfter;
      } else if (ev.type === "MOVE" && ev.row !== null && ev.col !== null) {
        actingPlayer.crewRow = ev.row;
        actingPlayer.crewCol = ev.col;
      }

      if (ev.centerRowAfter !== undefined && ev.centerRowAfter !== null && ev.centerColAfter !== undefined && ev.centerColAfter !== null) {
        // Demote previous CITY_CENTER owned by this seat to TERRITORY
        for (const [k, t] of tileMap.entries()) {
          if (
            t.ownerSeat === ev.seatIndex &&
            t.type === "CITY_CENTER" &&
            (t.row !== ev.centerRowAfter || t.col !== ev.centerColAfter)
          ) {
            tileMap.set(k, { ...t, type: "TERRITORY" });
          }
        }
        actingPlayer.cityCenterRow = ev.centerRowAfter;
        actingPlayer.cityCenterCol = ev.centerColAfter;
      }
    }

    if (ev.type === "DEFEAT" && defeatedSeatBefore !== null) {
      for (const [k, t] of tileMap.entries()) {
        if (t.ownerSeat === defeatedSeatBefore) {
          tileMap.set(k, {
            ...t,
            ownerSeat: null,
            visibility: "NEUTRAL",
            type: "NEUTRAL",
            deposit: 0,
          });
        }
      }
      const defeatedPlayer = players.find((p) => p.seatIndex === defeatedSeatBefore);
      if (defeatedPlayer) {
        defeatedPlayer.defeated = true;
      }
    }
  }

  const ownedCounts = new Map<number, number>();
  for (const tile of tileMap.values()) {
    if (tile.ownerSeat !== null) {
      ownedCounts.set(tile.ownerSeat, (ownedCounts.get(tile.ownerSeat) ?? 0) + 1);
    }
  }
  for (const player of players) {
    player.ownedRegionCount = ownedCounts.get(player.seatIndex) ?? 0;
  }

  return {
    tiles: Array.from(tileMap.values()),
    players,
  };
}
