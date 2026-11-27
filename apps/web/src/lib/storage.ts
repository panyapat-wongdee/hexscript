import { normalizeRoomId } from "@/lib/api";
import type { GameMode } from "@/types/hexscript";

const SEAT_STORAGE_PREFIX = "hexscript.seat.";
const LAST_ROOM_ID_KEY = "hexscript.lastRoomId";
const PLAYER_NAME_KEY = "hexscript.playerName";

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
    candidate.seatIndex >= 0 &&
    (candidate.mode === "ONE_PLAYER_BOT" ||
      candidate.mode === "TWO_PLAYER_ONLINE") &&
    typeof candidate.playerName === "string" &&
    typeof candidate.savedAt === "number" &&
    Number.isFinite(candidate.savedAt)
  );
}

export function saveSeatSession(input: SaveSeatSessionInput): SeatSession | null {
  const storage = getSafeStorage();
  const roomId = normalizeRoomId(input.roomId);
  const seatToken = input.seatToken.trim();
  if (!storage || !roomId || !seatToken) {
    return null;
  }

  const session: SeatSession = {
    roomId,
    seatToken,
    seatIndex: input.seatIndex,
    mode: input.mode,
    playerName: input.playerName.trim() || `Player ${input.seatIndex + 1}`,
    savedAt: input.savedAt ?? Date.now(),
  };

  try {
    storage.setItem(seatStorageKey(roomId), JSON.stringify(session));
    storage.setItem(LAST_ROOM_ID_KEY, roomId);
    return session;
  } catch {
    return null;
  }
}

export function loadSeatSession(roomId: string): SeatSession | null {
  const storage = getSafeStorage();
  const normalizedId = normalizeRoomId(roomId);
  if (!storage || !normalizedId) {
    return null;
  }

  const key = seatStorageKey(normalizedId);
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

export function clearSeatSession(roomId: string): void {
  const storage = getSafeStorage();
  const normalizedId = normalizeRoomId(roomId);
  if (!storage || !normalizedId) {
    return;
  }

  try {
    storage.removeItem(seatStorageKey(normalizedId));
    const lastRoom = storage.getItem(LAST_ROOM_ID_KEY);
    if (lastRoom && normalizeRoomId(lastRoom) === normalizedId) {
      storage.removeItem(LAST_ROOM_ID_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadLastRoomId(): string | null {
  const storage = getSafeStorage();
  if (!storage) {
    return null;
  }

  try {
    const raw = storage.getItem(LAST_ROOM_ID_KEY);
    if (!raw) {
      return null;
    }
    const normalized = normalizeRoomId(raw);
    return normalized || null;
  } catch {
    return null;
  }
}

export function clearLastRoomId(): void {
  const storage = getSafeStorage();
  if (!storage) {
    return;
  }

  try {
    storage.removeItem(LAST_ROOM_ID_KEY);
  } catch {
    // Ignore storage errors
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
  const storage = getSafeStorage();
  if (!storage) {
    return [];
  }

  const roomIds: string[] = [];
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && key.startsWith(SEAT_STORAGE_PREFIX)) {
        roomIds.push(key.slice(SEAT_STORAGE_PREFIX.length));
      }
    }
  } catch {
    return [];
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
    const trimmed = raw.trim().slice(0, 32);
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

export function savePlayerName(name: string): string | null {
  const storage = getSafeStorage();
  const trimmed = name.trim().slice(0, 32);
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
