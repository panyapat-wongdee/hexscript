import {
  GAME_CONFIG_LIMITS,
  type GameConfig,
  type GameMode,
  type PlayerSummaryView,
  type TileView,
  type TurnEventView,
} from "@/types/hexscript";
import { computeInterestRate } from "@/lib/turnSimulator";

export const REPLAY_STORAGE_KEY = "hexscript.replays.v1";
const MAX_REPLAY_COUNT = 20;
const MAX_REPLAY_BYTES = 2 * 1024 * 1024;
const MAX_SHARE_HASH_CHARS = 8192;
const MAX_REPLAY_PLAYERS = 8;
const MAX_REPLAY_EVENTS = 25_000;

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
  truncated?: boolean;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function isValidReplay(value: unknown): value is HexScriptReplayV1 {
  if (!isPlainObject(value)) {
    return false;
  }
  const r = value as Partial<HexScriptReplayV1>;
  if (
    r.version !== "HexScriptReplayV1" ||
    typeof r.roomId !== "string" ||
    r.roomId.length === 0 ||
    (r.mode !== "ONE_PLAYER_BOT" && r.mode !== "TWO_PLAYER_ONLINE") ||
    typeof r.recordedAtEpochMs !== "number" ||
    !Number.isFinite(r.recordedAtEpochMs) ||
    !isPlainObject(r.config) ||
    !Array.isArray(r.players) ||
    !Array.isArray(r.initialTiles) ||
    !Array.isArray(r.events)
  ) {
    return false;
  }
  const rows = r.config.rows;
  const cols = r.config.cols;
  if (
    typeof rows !== "number" ||
    !Number.isInteger(rows) ||
    rows < 1 ||
    rows > GAME_CONFIG_LIMITS.maxGridSize ||
    typeof cols !== "number" ||
    !Number.isInteger(cols) ||
    cols < 1 ||
    cols > GAME_CONFIG_LIMITS.maxGridSize
  ) {
    return false;
  }
  if (
    r.winnerSeat !== null &&
    (typeof r.winnerSeat !== "number" ||
      !Number.isInteger(r.winnerSeat) ||
      r.winnerSeat < 0)
  ) {
    return false;
  }
  if (
    r.players.length > MAX_REPLAY_PLAYERS ||
    r.initialTiles.length > rows * cols ||
    r.events.length > MAX_REPLAY_EVENTS
  ) {
    return false;
  }
  for (const player of r.players) {
    if (
      !isPlainObject(player) ||
      typeof player.seatIndex !== "number" ||
      !Number.isInteger(player.seatIndex) ||
      (player.displayName !== null &&
        player.displayName !== undefined &&
        typeof player.displayName !== "string")
    ) {
      return false;
    }
  }
  for (const tile of r.initialTiles) {
    if (
      !isPlainObject(tile) ||
      typeof tile.row !== "number" ||
      !Number.isInteger(tile.row) ||
      tile.row < 0 ||
      tile.row >= rows ||
      typeof tile.col !== "number" ||
      !Number.isInteger(tile.col) ||
      tile.col < 0 ||
      tile.col >= cols ||
      (tile.deposit !== null &&
        tile.deposit !== undefined &&
        (typeof tile.deposit !== "number" || !Number.isFinite(tile.deposit)))
    ) {
      return false;
    }
  }
  for (const ev of r.events) {
    if (
      !isPlainObject(ev) ||
      typeof ev.type !== "string" ||
      typeof ev.message !== "string" ||
      typeof ev.turn !== "number" ||
      !Number.isFinite(ev.turn) ||
      typeof ev.seatIndex !== "number" ||
      !Number.isFinite(ev.seatIndex) ||
      (ev.row !== null &&
        ev.row !== undefined &&
        (typeof ev.row !== "number" || !Number.isInteger(ev.row))) ||
      (ev.col !== null &&
        ev.col !== undefined &&
        (typeof ev.col !== "number" || !Number.isInteger(ev.col)))
    ) {
      return false;
    }
  }
  if (r.finalPlans !== undefined && r.finalPlans !== null) {
    if (!isPlainObject(r.finalPlans)) {
      return false;
    }
    for (const val of Object.values(r.finalPlans)) {
      if (typeof val !== "string") {
        return false;
      }
    }
  }
  if (r.truncated !== undefined && typeof r.truncated !== "boolean") {
    return false;
  }
  return true;
}

function getSafeLocalStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const storage = window.localStorage;
    if (
      !storage ||
      typeof storage.getItem !== "function" ||
      typeof storage.setItem !== "function"
    ) {
      return null;
    }
    return storage;
  } catch {
    return null;
  }
}

export function loadMatchReplayHistory(): HexScriptReplayV1[] {
  const storage = getSafeLocalStorage();
  if (!storage) {
    return [];
  }
  try {
    const raw = storage.getItem(REPLAY_STORAGE_KEY);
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

export function getReplayStorageKey(
  replay: Pick<HexScriptReplayV1, "roomId" | "recordedAtEpochMs">
): string {
  return `${replay.roomId}:${replay.recordedAtEpochMs}`;
}

export function saveMatchReplay(replay: HexScriptReplayV1): HexScriptReplayV1[] {
  const targetKey = getReplayStorageKey(replay);
  const existing = loadMatchReplayHistory().filter(
    (item) => getReplayStorageKey(item) !== targetKey
  );
  const next = [replay, ...existing]
    .sort((a, b) => b.recordedAtEpochMs - a.recordedAtEpochMs)
    .slice(0, MAX_REPLAY_COUNT);

  let serialized = JSON.stringify(next);
  while (serialized.length > MAX_REPLAY_BYTES && next.length > 1) {
    next.pop();
    serialized = JSON.stringify(next);
  }

  const storage = getSafeLocalStorage();
  if (storage) {
    while (true) {
      try {
        storage.setItem(REPLAY_STORAGE_KEY, serialized);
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

export function deleteMatchReplay(keyOrRoomId: string): HexScriptReplayV1[] {
  const next = loadMatchReplayHistory().filter(
    (item) => getReplayStorageKey(item) !== keyOrRoomId && item.roomId !== keyOrRoomId
  );
  const storage = getSafeLocalStorage();
  if (storage) {
    try {
      storage.setItem(REPLAY_STORAGE_KEY, JSON.stringify(next));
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

const REPLAY_KEYFRAME_INTERVAL = 50;

interface ReplayCheckpoint {
  tileMap: Map<string, TileView>;
  exactDepositMap: Map<string, number>;
  players: PlayerSummaryView[];
}

const replayKeyframeCache = new WeakMap<HexScriptReplayV1, Map<number, ReplayCheckpoint>>();

function cloneCheckpoint(cp: ReplayCheckpoint): ReplayCheckpoint {
  return {
    tileMap: new Map(cp.tileMap),
    exactDepositMap: new Map(cp.exactDepositMap),
    players: cp.players.map((p) => ({ ...p })),
  };
}

function buildInitialCheckpoint(replay: HexScriptReplayV1): ReplayCheckpoint {
  const tileMap = new Map<string, TileView>();
  const exactDepositMap = new Map<string, number>();
  for (let r = 0; r < replay.config.rows; r++) {
    for (let c = 0; c < replay.config.cols; c++) {
      const key = `${r},${c}`;
      tileMap.set(key, {
        row: r,
        col: c,
        visibility: "NEUTRAL",
        ownerSeat: null,
        type: "NEUTRAL",
        deposit: 0,
        terrain: "NORMAL",
      });
      exactDepositMap.set(key, 0);
    }
  }

  const initialCenters = new Map<number, { row: number; col: number }>();
  for (const t of replay.initialTiles) {
    const key = `${t.row},${t.col}`;
    tileMap.set(key, { ...t });
    exactDepositMap.set(key, t.deposit ?? 0);
    if (t.type === "CITY_CENTER" && t.ownerSeat !== null) {
      initialCenters.set(t.ownerSeat, { row: t.row, col: t.col });
    }
  }

  const players: PlayerSummaryView[] = replay.players.map((p) => {
    const center = initialCenters.get(p.seatIndex);
    return {
      ...p,
      budget: null,
      defeated: false,
      cityCenterRow: center ? center.row : p.cityCenterRow,
      cityCenterCol: center ? center.col : p.cityCenterCol,
      crewRow: center ? center.row : p.crewRow,
      crewCol: center ? center.col : p.crewCol,
    };
  });

  return { tileMap, exactDepositMap, players };
}

export function buildReplayFrameAtCursor(replay: HexScriptReplayV1, cursor: number): ReplayFrameState {
  const limit = Math.max(0, Math.min(cursor, replay.events.length));

  let checkpoints = replayKeyframeCache.get(replay);
  if (!checkpoints) {
    checkpoints = new Map<number, ReplayCheckpoint>();
    checkpoints.set(0, buildInitialCheckpoint(replay));
    replayKeyframeCache.set(replay, checkpoints);
  }

  let startCursor = 0;
  for (const keyCursor of checkpoints.keys()) {
    if (keyCursor <= limit && keyCursor > startCursor) {
      startCursor = keyCursor;
    }
  }

  const state = cloneCheckpoint(checkpoints.get(startCursor)!);
  const { tileMap, exactDepositMap, players } = state;

  const interestPct =
    typeof replay.config.interestPct === "number" && Number.isFinite(replay.config.interestPct)
      ? replay.config.interestPct
      : 0;
  const maxDeposit =
    typeof replay.config.maxDeposit === "number" && Number.isFinite(replay.config.maxDeposit)
      ? replay.config.maxDeposit
      : Number.MAX_SAFE_INTEGER;

  for (let i = startCursor; i < limit; i++) {
    const ev = replay.events[i];
    if (ev.type === "TURN_START" && ev.seatIndex >= 0 && ev.turn >= 1) {
      for (const [k, t] of tileMap.entries()) {
        if (t.ownerSeat === ev.seatIndex) {
          const curExact = exactDepositMap.get(k) ?? t.deposit ?? 0;
          if (curExact >= 1) {
            const rate = computeInterestRate(
              curExact,
              interestPct,
              ev.turn,
              t.terrain ?? "NORMAL"
            );
            const nextExact = Math.min(maxDeposit, curExact + (curExact * rate) / 100);
            exactDepositMap.set(k, nextExact);
            tileMap.set(k, { ...t, deposit: Math.trunc(nextExact) });
          }
        }
      }
    }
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
          const nextDeposit =
            ev.tileDepositAfter !== undefined && ev.tileDepositAfter !== null
              ? ev.tileDepositAfter
              : cur.deposit;
          exactDepositMap.set(key, nextDeposit ?? 0);
          tileMap.set(key, {
            ...cur,
            ownerSeat: nextOwner,
            visibility: nextVisibility,
            type: nextType,
            deposit: nextDeposit,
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
          exactDepositMap.set(k, 0);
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

    const nextCursor = i + 1;
    if (nextCursor % REPLAY_KEYFRAME_INTERVAL === 0 && !checkpoints.has(nextCursor)) {
      checkpoints.set(nextCursor, cloneCheckpoint(state));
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
