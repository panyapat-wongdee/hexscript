import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  decodeReplayFromHash,
  encodeReplayToHash,
  loadMatchReplayHistory,
  saveMatchReplay,
  type HexScriptReplayV1,
} from "@/lib/replay";
import { DEFAULT_GAME_CONFIG } from "@/types/hexscript";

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
      return store.get(key) ?? null;
    },
    key(i: number) {
      return Array.from(store.keys())[i] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function makeSampleReplay(roomId: string, recordedAtEpochMs = 1_000): HexScriptReplayV1 {
  return {
    version: "HexScriptReplayV1",
    roomId,
    mode: "ONE_PLAYER_BOT",
    config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6 },
    recordedAtEpochMs,
    winnerSeat: 0,
    winReason: "CITY_CENTER_DESTROYED",
    players: [],
    initialTiles: [
      { row: 0, col: 0, visibility: "OWNED", ownerSeat: 0, type: "CITY_CENTER", deposit: 100, terrain: "NORMAL" },
    ],
    events: [
      { turn: 1, seatIndex: 0, type: "MOVE", message: "Moved down", row: 1, col: 0, redacted: false, seq: 1 },
    ],
    finalPlans: { "0": "done", "1": "done" },
  };
}

describe("replay storage and URL hash sharing", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { localStorage: createMemoryStorage() });
  });

  it("caps local history at 20 matches and evicts oldest first", () => {
    for (let i = 1; i <= 22; i++) {
      saveMatchReplay(makeSampleReplay(`RM${i}`, i * 1_000));
    }
    const history = loadMatchReplayHistory();
    expect(history).toHaveLength(20);
    expect(history[0].roomId).toBe("RM22");
    expect(history.some((r) => r.roomId === "RM1")).toBe(false);
    expect(history.some((r) => r.roomId === "RM2")).toBe(false);
  });

  it("round-trips compact replay through #replay= URL hash", () => {
    const sample = makeSampleReplay("HASH1");
    const hash = encodeReplayToHash(sample);
    expect(hash).toMatch(/^#replay=/);
    expect(hash.length).toBeLessThan(8192);
    const decoded = decodeReplayFromHash(hash);
    expect(decoded?.roomId).toBe("HASH1");
    expect(decoded?.events).toHaveLength(1);
  });
});
