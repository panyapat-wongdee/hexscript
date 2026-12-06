import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { simulateTurnPreview } from "@/lib/turnSimulator";
import {
  DEFAULT_GAME_CONFIG,
  type RoomViewResponse,
  type TileTerrain,
  type TileView,
} from "@/types/hexscript";

interface ExecParityCase {
  id: string;
  rows: number;
  cols: number;
  spawns: [number, number][];
  initBudget: number;
  initCenterDeposit: number;
  maxDeposit: number;
  interestPct: number;
  maxStatementsPerTurn: number;
  fogOfWar: boolean;
  terrains?: Array<{ row: number; col: number; terrain: TileTerrain }>;
  script: string;
  expectedCrew?: [number, number];
  expectedCenter?: [number, number];
  expectedEndBudget?: number;
  expectedOwnedDepositAtCrew?: number;
  expectedTargetDeposit?: { row: number; col: number; deposit: number };
  expectedVariables?: Record<string, number>;
  expectedStepLimitReached?: boolean;
}

function buildRoomForCase(tc: ExecParityCase): RoomViewResponse {
  const [s0, s1] = tc.spawns;
  const terrainMap = new Map<string, TileTerrain>();
  for (const spec of tc.terrains ?? []) {
    terrainMap.set(`${spec.row},${spec.col}`, spec.terrain);
  }

  const tiles: TileView[] = [];
  for (let r = 0; r < tc.rows; r++) {
    for (let c = 0; c < tc.cols; c++) {
      const isS0 = r === s0[0] && c === s0[1];
      const isS1 = r === s1[0] && c === s1[1];
      const terrain = terrainMap.get(`${r},${c}`) ?? "NORMAL";
      tiles.push({
        row: r,
        col: c,
        type: isS0 || isS1 ? "CITY_CENTER" : "NEUTRAL",
        terrain,
        ownerSeat: isS0 ? 0 : isS1 ? 1 : null,
        deposit: isS0 || isS1 ? tc.initCenterDeposit : null,
        visibility: isS0 ? "OWNED" : isS1 ? "ENEMY" : "SCOUTED",
      });
    }
  }

  return {
    kind: "SNAPSHOT",
    roomId: "PARITY",
    mode: "TWO_PLAYER_ONLINE",
    phase: "INIT_PLANNING",
    rows: tc.rows,
    cols: tc.cols,
    realTurn: 1,
    totalTurn: 0,
    activeSeatIndex: 0,
    viewerSeat: 0,
    winnerSeat: null,
    paused: false,
    speed: "X1",
    unlimitedTimers: true,
    allowSpectators: true,
    spectatorCount: 0,
    forfeitedByDisconnect: false,
    canContinueVsBot: false,
    evictionDeadlineEpochMs: null,
    evictionReason: null,
    phaseDeadlineEpochMs: null,
    serverNowEpochMs: 1_000,
    rematchReady: [false, false],
    winReason: null,
    territoryControlStreak: [0, 0],
    config: {
      ...DEFAULT_GAME_CONFIG,
      rows: tc.rows,
      cols: tc.cols,
      initBudget: tc.initBudget,
      initCenterDeposit: tc.initCenterDeposit,
      revCost: 50,
      maxDeposit: tc.maxDeposit,
      interestPct: tc.interestPct,
      unlimitedTimers: true,
      maxStatementsPerTurn: tc.maxStatementsPerTurn,
      minSpawnDistance: 1,
      maxTurns: 100,
      enableTerrain: false,
      fogOfWar: tc.fogOfWar,
      territoryWinPercent: 0,
    },
    players: [
      {
        seatIndex: 0,
        displayName: "Seat0",
        bot: false,
        botDifficulty: null,
        joined: true,
        connected: true,
        defeated: false,
        autoPlay: false,
        submittedInitialPlan: false,
        ownedRegionCount: 1,
        budget: tc.initBudget,
        cityCenterRow: s0[0],
        cityCenterCol: s0[1],
        crewRow: s0[0],
        crewCol: s0[1],
      },
      {
        seatIndex: 1,
        displayName: "Seat1",
        bot: false,
        botDifficulty: null,
        joined: true,
        connected: true,
        defeated: false,
        autoPlay: false,
        submittedInitialPlan: false,
        ownedRegionCount: 1,
        budget: tc.initBudget,
        cityCenterRow: s1[0],
        cityCenterCol: s1[1],
        crewRow: s1[0],
        crewCol: s1[1],
      },
    ],
    tiles,
    recentEvents: [],
    myPlan: "",
    myVariables: {},
    currentExecutingLine: null,
    postMatchStats: null,
    revealedPlans: null,
  };
}

describe("HexScript cross-language execution parity corpus", () => {
  it("matches every scenario in docs/parity/hexscript-exec-corpus.json", () => {
    const corpusPath = path.resolve(
      __dirname,
      "../../../../../docs/parity/hexscript-exec-corpus.json"
    );
    const raw = fs.readFileSync(corpusPath, "utf8");
    const corpus = JSON.parse(raw) as { cases: ExecParityCase[] };

    for (const tc of corpus.cases) {
      const result = simulateTurnPreview({
        room: buildRoomForCase(tc),
        script: tc.script,
        isDirtyDraft: true,
      });

      expect(result.valid, `${tc.id} valid`).toBe(true);
      if (tc.expectedCrew) {
        expect([result.finalCoord.row, result.finalCoord.col], `${tc.id} crew`).toEqual(
          tc.expectedCrew
        );
      }
      if (tc.expectedEndBudget !== undefined) {
        expect(result.endBudget, `${tc.id} endBudget`).toBe(tc.expectedEndBudget);
      }
      if (tc.expectedVariables) {
        for (const [key, val] of Object.entries(tc.expectedVariables)) {
          expect(result.finalVariables?.[key], `${tc.id} var ${key}`).toBe(val);
        }
      }
      if (tc.expectedStepLimitReached !== undefined) {
        expect(result.stepLimitReached, `${tc.id} stepLimitReached`).toBe(
          tc.expectedStepLimitReached
        );
      }
      if (tc.expectedTargetDeposit) {
        const lastStep = [...result.steps]
          .reverse()
          .find((s) => s.to?.row === tc.expectedTargetDeposit!.row && s.to?.col === tc.expectedTargetDeposit!.col);
        expect(lastStep, `${tc.id} target step`).toBeDefined();
      }
    }
  });
});
