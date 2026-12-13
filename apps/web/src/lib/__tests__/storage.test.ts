import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearLastRoomId,
  clearRoomDraft,
  clearSeatSession,
  deleteCustomScript,
  listSavedRooms,
  loadLastRoomId,
  loadLastSeatSession,
  loadPlayerName,
  loadRoomDraft,
  loadSavedScripts,
  loadSeatSession,
  loadSfxMuted,
  saveCustomScript,
  savePlayerName,
  saveRoomDraft,
  saveSeatSession,
  saveSfxMuted,
} from "@/lib/storage";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe("storage helpers", () => {
  let memoryStorage: Storage;

  beforeEach(() => {
    memoryStorage = createMemoryStorage();
    Object.defineProperty(window, "localStorage", {
      value: memoryStorage,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("saves, normalizes, loads, lists, and clears seat sessions", () => {
    const savedA = saveSeatSession({
      roomId: "  ab12 ",
      seatToken: "token-a",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: " Alice ",
      savedAt: 1000,
    });
    const savedB = saveSeatSession({
      roomId: "xy99",
      seatToken: "token-b",
      seatIndex: 1,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "",
      savedAt: 2000,
    });

    expect(savedA).toEqual({
      roomId: "AB12",
      seatToken: "token-a",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
      savedAt: 1000,
    });
    expect(savedB?.playerName).toBe("Player 2");

    expect(loadSeatSession("ab12")).toEqual(savedA);
    expect(loadSeatSession(" XY99 ")).toEqual(savedB);
    expect(loadLastRoomId()).toBe("XY99");
    expect(loadLastSeatSession()).toEqual(savedB);

    expect(listSavedRooms().map((s) => s.roomId)).toEqual(["XY99", "AB12"]);

    // Clearing non-last room keeps lastRoomId intact
    clearSeatSession("ab12");
    expect(loadSeatSession("AB12")).toBeNull();
    expect(loadLastRoomId()).toBe("XY99");

    // Clearing last room also removes lastRoomId
    clearSeatSession("xy99");
    expect(loadSeatSession("XY99")).toBeNull();
    expect(loadLastRoomId()).toBeNull();
    expect(loadLastSeatSession()).toBeNull();
  });

  it("returns null and prunes corrupt JSON or invalid session shapes", () => {
    memoryStorage.setItem("hexscript.seat.BAD1", "{not valid json");
    memoryStorage.setItem(
      "hexscript.seat.BAD2",
      JSON.stringify({ roomId: "BAD2", seatIndex: "zero" })
    );
    memoryStorage.setItem("hexscript.lastRoomId", "bad1");

    expect(loadSeatSession("BAD1")).toBeNull();
    expect(memoryStorage.getItem("hexscript.seat.BAD1")).toBeNull();

    expect(loadSeatSession("BAD2")).toBeNull();
    expect(memoryStorage.getItem("hexscript.seat.BAD2")).toBeNull();

    // loadLastSeatSession clears stale lastRoomId if its session is gone
    expect(loadLastSeatSession()).toBeNull();
    expect(loadLastRoomId()).toBeNull();
  });

  it("supports clearing lastRoomId independently", () => {
    saveSeatSession({
      roomId: "ROOM7",
      seatToken: "tok-7",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Commander",
      savedAt: 5000,
    });

    clearLastRoomId();
    expect(loadLastRoomId()).toBeNull();
    expect(loadLastSeatSession()).toBeNull();
    expect(loadSeatSession("ROOM7")).not.toBeNull();
  });

  it("is SSR-safe when window is undefined", () => {
    vi.stubGlobal("window", undefined);

    expect(
      saveSeatSession({
        roomId: "SSR1",
        seatToken: "tok",
        seatIndex: 0,
        mode: "ONE_PLAYER_BOT",
        playerName: "SSR",
      })
    ).toBeNull();
    expect(loadSeatSession("SSR1")).toBeNull();
    expect(loadLastRoomId()).toBeNull();
    expect(loadLastSeatSession()).toBeNull();
    expect(listSavedRooms()).toEqual([]);
    expect(() => clearSeatSession("SSR1")).not.toThrow();
    expect(() => clearLastRoomId()).not.toThrow();
  });

  it("handles localStorage access errors gracefully via session/in-memory fallback", () => {
    const getItemSpy = vi
      .spyOn(memoryStorage, "getItem")
      .mockImplementation(() => {
        throw new Error("SecurityError");
      });
    const setItemSpy = vi
      .spyOn(memoryStorage, "setItem")
      .mockImplementation(() => {
        throw new Error("QuotaExceededError");
      });

    const saved = saveSeatSession({
      roomId: "ERR1",
      seatToken: "tok",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
    });
    expect(saved).not.toBeNull();
    expect(saved?.roomId).toBe("ERR1");
    expect(loadSeatSession("ERR1")?.seatToken).toBe("tok");
    expect(loadLastRoomId()).toBe("ERR1");
    expect(listSavedRooms().map((s) => s.roomId)).toContain("ERR1");
    expect(getItemSpy).toHaveBeenCalled();
    expect(setItemSpy).toHaveBeenCalled();

    clearSeatSession("ERR1");
    expect(loadSeatSession("ERR1")).toBeNull();
    expect(loadLastRoomId()).toBeNull();
  });

  it("saves, lists, deletes custom scripts, recovers corrupt JSON, and enforces max 20 cap", () => {
    memoryStorage.setItem("hexscript.savedScripts.v1", "{bad-json");
    expect(loadSavedScripts()).toEqual([]);

    for (let i = 1; i <= 22; i += 1) {
      saveCustomScript(`Script ${i}`, `invest ${i}\ndone`);
    }

    const loaded = loadSavedScripts();
    expect(loaded).toHaveLength(20);
    expect(loaded[0]?.name).toBe("Script 22");
    expect(loaded[loaded.length - 1]?.name).toBe("Script 3");

    const idToDelete = loaded[0]!.id;
    const afterDelete = deleteCustomScript(idToDelete);
    expect(afterDelete).toHaveLength(19);
    expect(afterDelete.some((s) => s.id === idToDelete)).toBe(false);
  });

  it("persists SFX mute toggle cleanly with safe fallback", () => {
    expect(loadSfxMuted()).toBe(false);
    saveSfxMuted(true);
    expect(loadSfxMuted()).toBe(true);
    memoryStorage.setItem("hexscript.sfxMuted.v1", "not-a-bool");
    expect(loadSfxMuted()).toBe(false);
  });

  it("supports seatIndex -1 for spectators while rejecting seatIndex below -1", () => {
    const saved = saveSeatSession({
      roomId: "SPC9",
      seatToken: "spec-tok",
      seatIndex: -1,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Watcher",
    });
    expect(saved).not.toBeNull();
    expect(loadSeatSession("SPC9")?.seatIndex).toBe(-1);

    memoryStorage.setItem(
      "hexscript.seat.BAD2",
      JSON.stringify({
        roomId: "BAD2",
        seatToken: "tok",
        seatIndex: -2,
        mode: "ONE_PLAYER_BOT",
        playerName: "Bad",
        savedAt: 1000,
      })
    );
    expect(loadSeatSession("BAD2")).toBeNull();
  });

  it("persists and clears per-room HexScript drafts safely", () => {
    expect(loadRoomDraft("RM01")).toBeNull();
    saveRoomDraft(" rm01 ", "invest 10\ndone");
    expect(loadRoomDraft("RM01")).toBe("invest 10\ndone");
    clearRoomDraft("RM01");
    expect(loadRoomDraft("RM01")).toBeNull();

    saveSeatSession({
      roomId: "RM02",
      seatToken: "tok",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
    });
    saveRoomDraft("RM02", "move up\ndone");
    clearSeatSession("RM02");
    expect(loadRoomDraft("RM02")).toBeNull();
  });

  it("truncates persisted player names to 24 characters matching server GameConfig", () => {
    const saved = savePlayerName("A".repeat(32));
    expect(saved).toHaveLength(24);
    expect(loadPlayerName()).toBe("A".repeat(24));
  });
});
