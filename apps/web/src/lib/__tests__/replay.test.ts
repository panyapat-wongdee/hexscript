import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildReplayFrameAtCursor,
  decodeReplayFromHash,
  decodeReplayFromHashAsync,
  deleteMatchReplay,
  encodeReplayToHash,
  encodeReplayToHashAsync,
  isValidReplay,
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

  it("reconstructs board tiles, deposits, relocate centers, and crew positions across replay events", () => {
    const replay: HexScriptReplayV1 = {
      version: "HexScriptReplayV1",
      roomId: "RPLAY1",
      mode: "ONE_PLAYER_BOT",
      config: { ...DEFAULT_GAME_CONFIG, rows: 4, cols: 4 },
      recordedAtEpochMs: 5_000,
      winnerSeat: 0,
      winReason: "CITY_CENTER_DESTROYED",
      players: [
        {
          seatIndex: 0,
          displayName: "Alice",
          bot: false,
          botDifficulty: null,
          joined: true,
          submittedInitialPlan: true,
          autoPlay: false,
          defeated: false,
          budget: 500,
          ownedRegionCount: 2,
          cityCenterRow: 1,
          cityCenterCol: 1,
          crewRow: 1,
          crewCol: 1,
        },
      ],
      initialTiles: [
        { row: 0, col: 0, visibility: "OWNED", ownerSeat: 0, type: "CITY_CENTER", deposit: 100, terrain: "NORMAL" },
        { row: 1, col: 1, visibility: "NEUTRAL", ownerSeat: null, type: "NEUTRAL", deposit: 0, terrain: "RUIN" },
      ],
      events: [
        {
          turn: 1,
          seatIndex: 0,
          type: "MOVE",
          message: "Moved to (1,1) and claimed Ancient Ruin",
          row: 1,
          col: 1,
          redacted: false,
          seq: 1,
          crewRowAfter: 1,
          crewColAfter: 1,
          ruinClaimed: true,
          tileDepositAfter: 0,
          tileOwnerAfter: -1,
          tileTypeAfter: "NEUTRAL",
        },
        {
          turn: 1,
          seatIndex: 0,
          type: "INVEST",
          message: "Invested 50",
          row: 1,
          col: 1,
          redacted: false,
          seq: 2,
          tileDepositAfter: 50,
          tileOwnerAfter: 0,
          tileTypeAfter: "TERRITORY",
          crewRowAfter: 1,
          crewColAfter: 1,
        },
        {
          turn: 1,
          seatIndex: 0,
          type: "RELOCATE",
          message: "Relocated City Center",
          row: 1,
          col: 1,
          redacted: false,
          seq: 3,
          tileDepositAfter: 50,
          tileOwnerAfter: 0,
          tileTypeAfter: "CITY_CENTER",
          crewRowAfter: 1,
          crewColAfter: 1,
          centerRowAfter: 1,
          centerColAfter: 1,
        },
      ],
      finalPlans: { "0": "done", "1": "done" },
    };

    const startFrame = buildReplayFrameAtCursor(replay, 0);
    expect(startFrame.players[0].cityCenterRow).toBe(0);
    expect(startFrame.players[0].crewRow).toBe(0);

    const endFrame = buildReplayFrameAtCursor(replay, 3);
    const oldCenter = endFrame.tiles.find((t) => t.row === 0 && t.col === 0);
    const newCenter = endFrame.tiles.find((t) => t.row === 1 && t.col === 1);
    expect(oldCenter?.type).toBe("TERRITORY");
    expect(newCenter?.type).toBe("CITY_CENTER");
    expect(newCenter?.deposit).toBe(50);
    expect(newCenter?.terrain).toBe("NORMAL");
    expect(endFrame.players[0].cityCenterRow).toBe(1);
    expect(endFrame.players[0].crewRow).toBe(1);
  });

  it("rejects malformed replay payloads and retries saving by evicting older replays on QuotaExceededError", () => {
    expect(decodeReplayFromHash(`#replay=${btoa(JSON.stringify({ version: "HexScriptReplayV1" }))}`)).toBeNull();

    let failOnce = true;
    const quotaStorage: Storage = {
      ...createMemoryStorage(),
      setItem(key: string, value: string) {
        if (failOnce && JSON.parse(value).length > 1) {
          failOnce = false;
          throw new DOMException("Quota exceeded", "QuotaExceededError");
        }
        createMemoryStorage().setItem(key, value);
      },
    };
    const storeMap = new Map<string, string>();
    quotaStorage.getItem = (k) => storeMap.get(k) ?? null;
    quotaStorage.setItem = (k, v) => {
      if (failOnce && JSON.parse(v).length > 1) {
        failOnce = false;
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      storeMap.set(k, v);
    };
    vi.stubGlobal("window", { localStorage: quotaStorage });

    saveMatchReplay(makeSampleReplay("OLD1", 1_000));
    const afterRetry = saveMatchReplay(makeSampleReplay("NEW1", 2_000));
    expect(afterRetry.some((r) => r.roomId === "NEW1")).toBe(true);
    expect(JSON.parse(storeMap.get("hexscript.replays.v1") ?? "[]")).toHaveLength(1);
  });

  it("clears all territories owned by a defeated seat on DEFEAT event", () => {
    const replay: HexScriptReplayV1 = {
      version: "HexScriptReplayV1",
      roomId: "DEF1",
      mode: "TWO_PLAYER_ONLINE",
      config: { ...DEFAULT_GAME_CONFIG, rows: 4, cols: 4 },
      recordedAtEpochMs: 5_000,
      winnerSeat: 0,
      winReason: "CITY_CENTER_DESTROYED",
      players: [
        {
          seatIndex: 0,
          displayName: "Alice",
          bot: false,
          botDifficulty: null,
          joined: true,
          submittedInitialPlan: true,
          autoPlay: false,
          defeated: false,
          budget: 500,
          ownedRegionCount: 1,
          cityCenterRow: 0,
          cityCenterCol: 0,
          crewRow: 0,
          crewCol: 0,
        },
        {
          seatIndex: 1,
          displayName: "Bob",
          bot: false,
          botDifficulty: null,
          joined: true,
          submittedInitialPlan: true,
          autoPlay: false,
          defeated: false,
          budget: 100,
          ownedRegionCount: 2,
          cityCenterRow: 3,
          cityCenterCol: 3,
          crewRow: 3,
          crewCol: 3,
        },
      ],
      initialTiles: [
        { row: 0, col: 0, visibility: "OWNED", ownerSeat: 0, type: "CITY_CENTER", deposit: 100, terrain: "NORMAL" },
        { row: 3, col: 3, visibility: "ENEMY", ownerSeat: 1, type: "CITY_CENTER", deposit: 50, terrain: "NORMAL" },
        { row: 3, col: 2, visibility: "ENEMY", ownerSeat: 1, type: "TERRITORY", deposit: 80, terrain: "NORMAL" },
      ],
      events: [
        {
          turn: 1,
          seatIndex: 0,
          type: "DEFEAT",
          message: "Seat 1 defeated",
          row: 3,
          col: 3,
          redacted: false,
          seq: 1,
          tileDepositAfter: 0,
          tileOwnerAfter: -1,
          tileTypeAfter: "NEUTRAL",
        },
      ],
      finalPlans: { "0": "done", "1": "done" },
    };

    const afterDefeat = buildReplayFrameAtCursor(replay, 1);
    const bobCenter = afterDefeat.tiles.find((t) => t.row === 3 && t.col === 3);
    const bobTerr = afterDefeat.tiles.find((t) => t.row === 3 && t.col === 2);
    expect(bobCenter?.ownerSeat).toBeNull();
    expect(bobTerr?.ownerSeat).toBeNull();
    expect(bobTerr?.deposit).toBe(0);
    expect(afterDefeat.players[1].defeated).toBe(true);
    expect(afterDefeat.players[1].ownedRegionCount).toBe(0);
    expect(afterDefeat.players[0].ownedRegionCount).toBe(1);

    // At cursor = 0, defeated must be reset to false and ownedRegionCount recomputed
    const atStart = buildReplayFrameAtCursor(replay, 0);
    expect(atStart.players[1].defeated).toBe(false);
    expect(atStart.players[1].ownedRegionCount).toBe(2);
  });

  it("handles Resign DEFEAT with null row/col and deleteMatchReplay", () => {
    const replay: HexScriptReplayV1 = {
      version: "HexScriptReplayV1",
      roomId: "RSGN01",
      mode: "TWO_PLAYER_ONLINE",
      config: { ...DEFAULT_GAME_CONFIG, rows: 4, cols: 4 },
      recordedAtEpochMs: 10_000,
      winnerSeat: 0,
      winReason: "SURRENDER",
      players: [
        {
          seatIndex: 0, displayName: "Alice", bot: false, botDifficulty: null,
          joined: true, submittedInitialPlan: true, autoPlay: false, defeated: false,
          budget: 100, ownedRegionCount: 1, cityCenterRow: 0, cityCenterCol: 0, crewRow: 0, crewCol: 0,
        },
        {
          seatIndex: 1, displayName: "Bob", bot: false, botDifficulty: null,
          joined: true, submittedInitialPlan: true, autoPlay: false, defeated: true,
          budget: 100, ownedRegionCount: 0, cityCenterRow: 3, cityCenterCol: 3, crewRow: 3, crewCol: 3,
        },
      ],
      initialTiles: [
        { row: 0, col: 0, visibility: "OWNED", ownerSeat: 0, type: "CITY_CENTER", deposit: 100, terrain: "NORMAL" },
        { row: 3, col: 3, visibility: "ENEMY", ownerSeat: 1, type: "CITY_CENTER", deposit: 100, terrain: "NORMAL" },
      ],
      events: [
        { turn: 1, seatIndex: 1, type: "DEFEAT", message: "Bob resigned", row: null, col: null, redacted: false, seq: 1 },
      ],
      finalPlans: { "0": "done", "1": "done" },
    };

    expect(buildReplayFrameAtCursor(replay, 0).players[1].defeated).toBe(false);
    const afterResign = buildReplayFrameAtCursor(replay, 1);
    expect(afterResign.players[1].defeated).toBe(true);
    expect(afterResign.players[1].ownedRegionCount).toBe(0);

    saveMatchReplay(replay);
    expect(loadMatchReplayHistory().some((r) => r.roomId === "RSGN01")).toBe(true);
    deleteMatchReplay("RSGN01");
    expect(loadMatchReplayHistory().some((r) => r.roomId === "RSGN01")).toBe(false);
  });

  it("round-trips #replay2= hashes without deadlocking on >64KB payloads and rejects bombs", async () => {
    if (typeof CompressionStream === "undefined" || typeof DecompressionStream === "undefined") {
      return;
    }
    const largeEvents = Array.from({ length: 1_200 }, (_, i) => ({
      turn: 1,
      seatIndex: 0,
      type: "MOVE",
      message: "Moved up across sector with standard telemetry payload",
      row: 1,
      col: 1,
      redacted: false,
      seq: i + 1,
    }));
    const replay: HexScriptReplayV1 = {
      version: "HexScriptReplayV1",
      roomId: "COMP01",
      mode: "ONE_PLAYER_BOT",
      config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6 },
      recordedAtEpochMs: 12_000,
      winnerSeat: 0,
      winReason: "CITY_CENTER_DESTROYED",
      players: [
        {
          seatIndex: 0, displayName: "Alice", bot: false, botDifficulty: null,
          joined: true, submittedInitialPlan: true, autoPlay: false, defeated: false,
          budget: 100, ownedRegionCount: 1, cityCenterRow: 0, cityCenterCol: 0, crewRow: 0, crewCol: 0,
        },
      ],
      initialTiles: [
        { row: 0, col: 0, visibility: "OWNED", ownerSeat: 0, type: "CITY_CENTER", deposit: 100, terrain: "NORMAL" },
      ],
      events: largeEvents,
      finalPlans: { "0": "done" },
    };

    const hash = await encodeReplayToHashAsync(replay);
    expect(hash.startsWith("#replay2=")).toBe(true);
    const decoded = await decodeReplayFromHashAsync(hash);
    expect(decoded?.roomId).toBe("COMP01");
    expect(decoded?.events).toHaveLength(1_200);

    // Oversized hash string rejected cleanly
    expect(await decodeReplayFromHashAsync(`#replay2=${"A".repeat(40_000)}`)).toBeNull();
  });

  it("rejects crafted replays with oversized/non-integer dimensions, null events, or missing winnerSeat", () => {
    const base = makeSampleReplay("SAFE01", 10_000);
    expect(isValidReplay(base)).toBe(true);
    expect(isValidReplay({ ...base, config: { ...base.config, rows: 10_000, cols: 10_000 } })).toBe(false);
    expect(isValidReplay({ ...base, config: { ...base.config, rows: Number.POSITIVE_INFINITY } })).toBe(false);
    expect(isValidReplay({ ...base, config: { ...base.config, cols: 4.5 } })).toBe(false);
    expect(isValidReplay({ ...base, events: [null] })).toBe(false);
    expect(isValidReplay({ ...base, winnerSeat: undefined })).toBe(false);
    expect(isValidReplay({ ...base, players: Array.from({ length: 9 }, () => base.players[0]) })).toBe(false);
  });

  it("accrues compound interest on untouched owned tiles during TURN_START events", () => {
    const replay: HexScriptReplayV1 = {
      version: "HexScriptReplayV1",
      roomId: "INT01",
      mode: "ONE_PLAYER_BOT",
      config: { ...DEFAULT_GAME_CONFIG, rows: 4, cols: 4, interestPct: 20, maxDeposit: 1_000 },
      recordedAtEpochMs: 15_000,
      winnerSeat: 0,
      winReason: "TURN_LIMIT",
      players: [
        {
          seatIndex: 0, displayName: "Alice", bot: false, botDifficulty: null,
          joined: true, submittedInitialPlan: true, autoPlay: false, defeated: false,
          budget: 100, ownedRegionCount: 2, cityCenterRow: 0, cityCenterCol: 0, crewRow: 0, crewCol: 0,
        },
      ],
      initialTiles: [
        { row: 0, col: 0, visibility: "OWNED", ownerSeat: 0, type: "CITY_CENTER", deposit: 100, terrain: "NORMAL" },
        { row: 0, col: 1, visibility: "OWNED", ownerSeat: 0, type: "TERRITORY", deposit: 100, terrain: "GOLD_VEIN" },
      ],
      events: [
        { turn: 1, seatIndex: 0, type: "TURN_START", message: "Turn 1", row: null, col: null, redacted: false, seq: 1 },
        { turn: 2, seatIndex: 0, type: "TURN_START", message: "Turn 2", row: null, col: null, redacted: false, seq: 2 },
        { turn: 3, seatIndex: 0, type: "TURN_START", message: "Turn 3", row: null, col: null, redacted: false, seq: 3 },
      ],
      finalPlans: { "0": "done" },
    };

    const frame = buildReplayFrameAtCursor(replay, 3);
    const normalTile = frame.tiles.find((t) => t.row === 0 && t.col === 0)!;
    const goldTile = frame.tiles.find((t) => t.row === 0 && t.col === 1)!;
    expect(normalTile.deposit!).toBeGreaterThan(100);
    expect(goldTile.deposit!).toBeGreaterThan(normalTile.deposit!);
  });

  it("rejects crafted non-string event messages, invalid finalPlans, invalid mode, and out-of-bounds initialTiles", () => {
    const valid = {
      version: "HexScriptReplayV1",
      roomId: "SAFE1",
      mode: "ONE_PLAYER_BOT",
      config: { ...DEFAULT_GAME_CONFIG, rows: 4, cols: 4 },
      recordedAtEpochMs: 1_000,
      winnerSeat: 0,
      winReason: "TURN_LIMIT",
      players: [
        { seatIndex: 0, displayName: "Alice" },
      ],
      initialTiles: [
        { row: 0, col: 0, deposit: 100 },
      ],
      events: [
        { turn: 1, seatIndex: 0, type: "MOVE", message: "Moved", row: 0, col: 1 },
      ],
      finalPlans: { "0": "done" },
    };
    expect(isValidReplay(valid)).toBe(true);
    expect(isValidReplay({ ...valid, mode: "BOGUS" })).toBe(false);
    expect(isValidReplay({ ...valid, initialTiles: [{ row: 99, col: 0, deposit: 100 }] })).toBe(false);
    expect(isValidReplay({ ...valid, players: [{ seatIndex: 0, displayName: {} }] })).toBe(false);
    expect(isValidReplay({ ...valid, events: [{ turn: 1, seatIndex: 0, type: "MOVE", message: {}, row: 0, col: 1 }] })).toBe(false);
    expect(isValidReplay({ ...valid, finalPlans: { "0": {} } })).toBe(false);
  });

  it("retains multiple same-room rematches via composite key and sets historical budget to null", () => {
    const storeMap = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => storeMap.get(k) ?? null,
        setItem: (k: string, v: string) => {
          storeMap.set(k, v);
        },
        removeItem: (k: string) => {
          storeMap.delete(k);
        },
      },
    });

    const match1: HexScriptReplayV1 = {
      ...makeSampleReplay("REMATCH1", 1_000),
      players: [
        {
          seatIndex: 0,
          displayName: "Alice",
          bot: false,
          botDifficulty: null,
          joined: true,
          submittedInitialPlan: true,
          autoPlay: false,
          defeated: false,
          budget: 500,
          ownedRegionCount: 1,
          cityCenterRow: 0,
          cityCenterCol: 0,
          crewRow: 0,
          crewCol: 0,
        },
      ],
    };
    const match2 = makeSampleReplay("REMATCH1", 2_000);
    saveMatchReplay(match1);
    const both = saveMatchReplay(match2);
    expect(both).toHaveLength(2);

    const frame0 = buildReplayFrameAtCursor(match1, 0);
    expect(frame0.players[0].budget).toBeNull();
  });

  it("caches periodic keyframes and produces identical frames when stepping forward and scrubbing backward", () => {
    const events = Array.from({ length: 120 }, (_, i) => ({
      turn: Math.floor(i / 4) + 1,
      seatIndex: 0,
      type: i % 4 === 0 ? "TURN_START" : "INVEST",
      message: i % 4 === 0 ? `Turn ${Math.floor(i / 4) + 1}` : "Invested 10",
      row: i % 4 === 0 ? null : 0,
      col: i % 4 === 0 ? null : 1,
      redacted: false,
      seq: i + 1,
      tileOwnerAfter: i % 4 === 0 ? undefined : 0,
      tileTypeAfter: i % 4 === 0 ? undefined : ("TERRITORY" as const),
      tileDepositAfter: i % 4 === 0 ? undefined : 10 + i,
    }));
    const replay: HexScriptReplayV1 = {
      ...makeSampleReplay("KEYF01", 30_000),
      events,
    };

    // Forward across keyframe boundaries (50, 100, 120)
    const frame120 = buildReplayFrameAtCursor(replay, 120);
    const frame75 = buildReplayFrameAtCursor(replay, 75);
    const frame120Again = buildReplayFrameAtCursor(replay, 120);

    expect(frame120Again).toEqual(frame120);
    const tile01At75 = frame75.tiles.find((t) => t.row === 0 && t.col === 1);
    const tile01At120 = frame120.tiles.find((t) => t.row === 0 && t.col === 1);
    expect(tile01At75?.ownerSeat).toBe(0);
    expect(tile01At120?.deposit).toBeGreaterThan(tile01At75?.deposit ?? 0);
  });
});
