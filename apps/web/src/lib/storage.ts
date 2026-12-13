import { normalizeRoomId } from "@/lib/api";
import type { GameMode } from "@/types/hexscript";

const SEAT_STORAGE_PREFIX = "hexscript.seat.";
const LAST_ROOM_ID_KEY = "hexscript.lastRoomId";
const PLAYER_NAME_KEY = "hexscript.playerName";
const SAVED_SCRIPTS_KEY = "hexscript.savedScripts.v1";
const SFX_MUTED_KEY = "hexscript.sfxMuted.v1";
const MAX_SAVED_SCRIPTS = 20;

export interface SavedScript {
  id: string;
  name: string;
  script: string;
  updatedAt: number;
}

export interface SeatSession {
  roomId: string;
  seatToken: string;
  seatIndex: number;
  mode: GameMode;
  playerName: string;
  savedAt: number;
}

export type SaveSeatSessionInput = Omit<SeatSession, "savedAt"> & {
  savedAt?: number;
};

const memorySeatSessions = new Map<string, SeatSession>();
let memoryLastRoomId: string | null = null;

function getSafeSessionStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const storage = window.sessionStorage;
    if (
      !storage ||
      typeof storage.getItem !== "function" ||
      typeof storage.setItem !== "function" ||
      typeof storage.removeItem !== "function"
    ) {
      return null;
    }
    return storage;
  } catch {
    return null;
  }
}

function getSafeStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const storage = window.localStorage;
    if (
      !storage ||
      typeof storage.getItem !== "function" ||
      typeof storage.setItem !== "function" ||
      typeof storage.removeItem !== "function"
    ) {
      return null;
    }
    return storage;
  } catch {
    return null;
  }
}

function seatStorageKey(roomId: string): string {
  return `${SEAT_STORAGE_PREFIX}${normalizeRoomId(roomId)}`;
}

function isValidSeatSession(value: unknown): value is SeatSession {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.roomId === "string" &&
    candidate.roomId.trim().length > 0 &&
    typeof candidate.seatToken === "string" &&
    candidate.seatToken.trim().length > 0 &&
    typeof candidate.seatIndex === "number" &&
    Number.isInteger(candidate.seatIndex) &&
    candidate.seatIndex >= -1 &&
    (candidate.mode === "ONE_PLAYER_BOT" ||
      candidate.mode === "TWO_PLAYER_ONLINE") &&
    typeof candidate.playerName === "string" &&
    typeof candidate.savedAt === "number" &&
    Number.isFinite(candidate.savedAt)
  );
}

export function saveSeatSession(input: SaveSeatSessionInput): SeatSession | null {
  if (typeof window === "undefined") {
    return null;
  }
  const roomId = normalizeRoomId(input.roomId);
  const seatToken = input.seatToken.trim();
  if (!roomId || !seatToken) {
    return null;
  }

  const session: SeatSession = {
    roomId,
    seatToken,
    seatIndex: input.seatIndex,
    mode: input.mode,
    playerName:
      input.playerName.trim() ||
      (input.seatIndex === -1 ? "Spectator" : `Player ${input.seatIndex + 1}`),
    savedAt: input.savedAt ?? Date.now(),
  };

  const serialized = JSON.stringify(session);
  const key = seatStorageKey(roomId);
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(key, serialized);
      storage.setItem(LAST_ROOM_ID_KEY, roomId);
      memorySeatSessions.delete(roomId);
      if (memoryLastRoomId === roomId) {
        memoryLastRoomId = null;
      }
      return session;
    } catch {
      // Remove stale localStorage entries so fallback session is not shadowed
      try {
        storage.removeItem(key);
        const staleLast = storage.getItem(LAST_ROOM_ID_KEY);
        if (staleLast && normalizeRoomId(staleLast) === roomId) {
          storage.removeItem(LAST_ROOM_ID_KEY);
        }
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  const sessionStore = getSafeSessionStorage();
  if (sessionStore) {
    try {
      sessionStore.setItem(key, serialized);
      sessionStore.setItem(LAST_ROOM_ID_KEY, roomId);
    } catch {
      // Ignore quota errors
    }
  }
  memorySeatSessions.set(roomId, session);
  memoryLastRoomId = roomId;
  return session;
}

function readSeatFromStorage(storage: Storage, key: string): SeatSession | null {
  let raw: string | null = null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isValidSeatSession(parsed)) {
      storage.removeItem(key);
      return null;
    }
    return {
      ...parsed,
      roomId: normalizeRoomId(parsed.roomId),
    };
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore storage cleanup errors
    }
    return null;
  }
}

export function loadSeatSession(roomId: string): SeatSession | null {
  if (typeof window === "undefined") {
    return null;
  }
  const normalizedId = normalizeRoomId(roomId);
  if (!normalizedId) {
    return null;
  }

  const key = seatStorageKey(normalizedId);
  const candidates: SeatSession[] = [];
  for (const storage of [getSafeStorage(), getSafeSessionStorage()]) {
    if (!storage) continue;
    const found = readSeatFromStorage(storage, key);
    if (found) {
      candidates.push(found);
    }
  }
  const mem = memorySeatSessions.get(normalizedId);
  if (mem) {
    candidates.push(mem);
  }
  if (candidates.length === 0) {
    return null;
  }
  return candidates.reduce((best, cur) =>
    cur.savedAt > best.savedAt ? cur : best
  );
}

const ROOM_DRAFT_PREFIX = "hexscript.draft.";

export function clearSeatSession(roomId: string): void {
  if (typeof window === "undefined") {
    return;
  }
  const normalizedId = normalizeRoomId(roomId);
  if (!normalizedId) {
    return;
  }

  memorySeatSessions.delete(normalizedId);
  if (memoryLastRoomId === normalizedId) {
    memoryLastRoomId = null;
  }

  for (const storage of [getSafeStorage(), getSafeSessionStorage()]) {
    if (!storage) continue;
    try {
      storage.removeItem(seatStorageKey(normalizedId));
      storage.removeItem(`${ROOM_DRAFT_PREFIX}${normalizedId}`);
      const lastRoom = storage.getItem(LAST_ROOM_ID_KEY);
      if (lastRoom && normalizeRoomId(lastRoom) === normalizedId) {
        storage.removeItem(LAST_ROOM_ID_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }
}

export function loadLastRoomId(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  let bestRoomId: string | null = null;
  let bestSavedAt = -1;

  for (const storage of [getSafeStorage(), getSafeSessionStorage()]) {
    if (!storage) continue;
    try {
      const raw = storage.getItem(LAST_ROOM_ID_KEY);
      if (!raw) continue;
      const normalized = normalizeRoomId(raw);
      if (!normalized) continue;
      const session = readSeatFromStorage(storage, seatStorageKey(normalized));
      const savedAt = session?.savedAt ?? 0;
      if (bestRoomId === null || savedAt > bestSavedAt) {
        bestRoomId = normalized;
        bestSavedAt = savedAt;
      }
    } catch {
      // Ignore storage errors
    }
  }

  if (memoryLastRoomId) {
    const memSavedAt = memorySeatSessions.get(memoryLastRoomId)?.savedAt ?? 0;
    if (bestRoomId === null || memSavedAt > bestSavedAt) {
      bestRoomId = memoryLastRoomId;
    }
  }
  return bestRoomId;
}

export function clearLastRoomId(): void {
  if (typeof window === "undefined") {
    return;
  }
  memoryLastRoomId = null;
  for (const storage of [getSafeStorage(), getSafeSessionStorage()]) {
    if (!storage) continue;
    try {
      storage.removeItem(LAST_ROOM_ID_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

export function loadLastSeatSession(): SeatSession | null {
  const lastRoomId = loadLastRoomId();
  if (!lastRoomId) {
    return null;
  }
  const session = loadSeatSession(lastRoomId);
  if (!session) {
    clearLastRoomId();
    return null;
  }
  return session;
}

export function listSavedRooms(): SeatSession[] {
  if (typeof window === "undefined") {
    return [];
  }

  const roomIds = new Set<string>(memorySeatSessions.keys());
  for (const storage of [getSafeStorage(), getSafeSessionStorage()]) {
    if (!storage) continue;
    try {
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key && key.startsWith(SEAT_STORAGE_PREFIX)) {
          const normalized = normalizeRoomId(
            key.slice(SEAT_STORAGE_PREFIX.length)
          );
          if (normalized) {
            roomIds.add(normalized);
          }
        }
      }
    } catch {
      // Ignore storage enumeration errors
    }
  }

  const sessions: SeatSession[] = [];
  for (const roomId of roomIds) {
    const session = loadSeatSession(roomId);
    if (session) {
      sessions.push(session);
    }
  }

  return sessions.sort((a, b) => b.savedAt - a.savedAt);
}

export const MAX_PLAYER_NAME_LENGTH = 24;

export function loadPlayerName(): string | null {
  const storage = getSafeStorage();
  if (!storage) {
    return null;
  }
  try {
    const raw = storage.getItem(PLAYER_NAME_KEY);
    if (!raw) {
      return null;
    }
    const trimmed = raw.trim().slice(0, MAX_PLAYER_NAME_LENGTH);
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

export function savePlayerName(name: string): string | null {
  const storage = getSafeStorage();
  const trimmed = name.trim().slice(0, MAX_PLAYER_NAME_LENGTH);
  if (!storage || !trimmed) {
    return null;
  }
  try {
    storage.setItem(PLAYER_NAME_KEY, trimmed);
    return trimmed;
  } catch {
    return null;
  }
}

export function clearPlayerName(): void {
  const storage = getSafeStorage();
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(PLAYER_NAME_KEY);
  } catch {
    // Ignore storage errors
  }
}

function isValidSavedScript(value: unknown): value is SavedScript {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    candidate.id.trim().length > 0 &&
    typeof candidate.name === "string" &&
    candidate.name.trim().length > 0 &&
    typeof candidate.script === "string" &&
    typeof candidate.updatedAt === "number" &&
    Number.isFinite(candidate.updatedAt)
  );
}

export function loadSavedScripts(): SavedScript[] {
  const storage = getSafeStorage();
  if (!storage) {
    return [];
  }
  let raw: string | null = null;
  try {
    raw = storage.getItem(SAVED_SCRIPTS_KEY);
  } catch {
    return [];
  }
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      storage.removeItem(SAVED_SCRIPTS_KEY);
      return [];
    }
    return parsed
      .filter(isValidSavedScript)
      .slice(0, MAX_SAVED_SCRIPTS);
  } catch {
    try {
      storage.removeItem(SAVED_SCRIPTS_KEY);
    } catch {
      // Ignore storage errors
    }
    return [];
  }
}

export function saveCustomScript(name: string, script: string): SavedScript[] {
  const storage = getSafeStorage();
  const current = loadSavedScripts();
  const resolvedName = name.trim().slice(0, 48) || "Custom Script";
  const now = Date.now();
  const entry: SavedScript = {
    id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
    name: resolvedName,
    script,
    updatedAt: now,
  };
  const next = [entry, ...current.filter((item) => item.name !== resolvedName)].slice(
    0,
    MAX_SAVED_SCRIPTS
  );
  if (!storage) {
    return next;
  }
  try {
    storage.setItem(SAVED_SCRIPTS_KEY, JSON.stringify(next));
  } catch {
    // Return latest list in memory even if quota exceeded
  }
  return next;
}

export function deleteCustomScript(id: string): SavedScript[] {
  const storage = getSafeStorage();
  const next = loadSavedScripts().filter((item) => item.id !== id);
  if (!storage) {
    return next;
  }
  try {
    storage.setItem(SAVED_SCRIPTS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function loadSfxMuted(): boolean {
  const storage = getSafeStorage();
  if (!storage) {
    return false;
  }
  try {
    return storage.getItem(SFX_MUTED_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveSfxMuted(muted: boolean): void {
  const storage = getSafeStorage();
  if (!storage) {
    return;
  }
  try {
    storage.setItem(SFX_MUTED_KEY, muted ? "true" : "false");
  } catch {
    // Ignore storage errors
  }
}

export function loadRoomDraft(roomId: string): string | null {
  const storage = getSafeStorage();
  const normalized = normalizeRoomId(roomId);
  if (!storage || !normalized) {
    return null;
  }
  try {
    return storage.getItem(`${ROOM_DRAFT_PREFIX}${normalized}`);
  } catch {
    return null;
  }
}

export function saveRoomDraft(roomId: string, script: string): void {
  const storage = getSafeStorage();
  const normalized = normalizeRoomId(roomId);
  if (!storage || !normalized) {
    return;
  }
  try {
    storage.setItem(`${ROOM_DRAFT_PREFIX}${normalized}`, script);
  } catch {
    // Ignore storage errors
  }
}

export function clearRoomDraft(roomId: string): void {
  const storage = getSafeStorage();
  const normalized = normalizeRoomId(roomId);
  if (!storage || !normalized) {
    return;
  }
  try {
    storage.removeItem(`${ROOM_DRAFT_PREFIX}${normalized}`);
  } catch {
    // Ignore storage errors
  }
}
