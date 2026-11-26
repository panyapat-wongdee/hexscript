import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearLastRoomId,
  clearSeatSession,
  listSavedRooms,
  loadLastRoomId,
  loadLastSeatSession,
  loadSeatSession,
  saveSeatSession,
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

  it("handles localStorage access errors gracefully", () => {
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

    expect(
      saveSeatSession({
        roomId: "ERR1",
        seatToken: "tok",
        seatIndex: 0,
        mode: "ONE_PLAYER_BOT",
        playerName: "Alice",
      })
    ).toBeNull();
    expect(loadSeatSession("ERR1")).toBeNull();
    expect(loadLastRoomId()).toBeNull();
    expect(getItemSpy).toHaveBeenCalled();
    expect(setItemSpy).toHaveBeenCalled();
  });
});
