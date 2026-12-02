import type { HexCoord } from "@/lib/hexGeometry";
import type { TileTerrain } from "@/types/hexscript";

export const PUZZLE_STORAGE_KEY = "hexscript.puzzles.v1";

export interface PuzzleProgressEntry {
  solved: boolean;
  bestTurns: number;
  updatedAt: number;
}

export type PuzzleProgressMap = Record<string, PuzzleProgressEntry>;

export interface PuzzleEvaluationState {
  realTurn: number;
  seats: { seatIndex: number; budget: number; defeated: boolean }[];
  tiles: {
    row: number;
    col: number;
    ownerSeat: number | null;
    deposit: number;
    isCityCenter: boolean;
    terrain: TileTerrain;
  }[];
  blockedByObstacleCount: number;
}

export interface PuzzleMission {
  id: string;
  order: number;
  title: string;
  subtitle: string;
  objectiveSummary: string;
  rows: number;
  cols: number;
  maxTurns: number;
  fogOfWar: boolean;
  initBudget: number;
  initCenterDeposit: number;
  interestPct: number;
  maxDeposit: number;
  seat0Spawn: HexCoord;
  seat1Spawn?: HexCoord;
  seat1CenterDeposit?: number;
  seat1Budget?: number;
  specialTiles: { row: number; col: number; terrain: TileTerrain }[];
  botPlan?: string;
  hints: string[];
  solutionOutline: string;
  checkVictory: (state: PuzzleEvaluationState) => boolean;
  checkFailure?: (state: PuzzleEvaluationState) => string | null;
}

export const PUZZLE_MISSIONS: readonly PuzzleMission[] = [
  {
    id: "mission-1-first-expansion",
    order: 1,
    title: "Mission 1 — First Expansion",
    subtitle: "Economy Basics · 6×6 · 5 Turns",
    objectiveSummary:
      "Claim at least 3 territory tiles and build at least 1 tile with deposit ≥ 80 within 5 turns (Budget: 200).",
    rows: 6,
    cols: 6,
    maxTurns: 5,
    fogOfWar: false,
    initBudget: 200,
    initCenterDeposit: 50,
    interestPct: 5,
    maxDeposit: 1_000_000,
    seat0Spawn: { row: 2, col: 1 },
    specialTiles: [],
    hints: [
      "Every move or invest action costs 1 budget fee in addition to the invested amount.",
      "Move onto adjacent neutral tiles and call `invest 80` on one, then move again and `invest 40` on a second tile.",
    ],
    solutionOutline: [
      "# Claim 2 more tiles and fortify one to >= 80",
      "move down",
      "invest 80",
      "# TODO: move to another neutral hex and invest",
      "done",
    ].join("\n"),
    checkVictory: (state) => {
      const owned = state.tiles.filter((t) => t.ownerSeat === 0);
      return owned.length >= 3 && owned.some((t) => t.deposit >= 80);
    },
  },
  {
    id: "mission-2-compound-harvest",
    order: 2,
    title: "Mission 2 — Compound Harvest",
    subtitle: "Gold Vein 2× Interest · 7×7 · 6 Turns",
    objectiveSummary:
      "Reach budget ≥ 1,200 within 6 turns by investing on the Gold Vein 2 hexes east (3, 3) and collecting compound interest.",
    rows: 7,
    cols: 7,
    maxTurns: 6,
    fogOfWar: false,
    initBudget: 500,
    initCenterDeposit: 100,
    interestPct: 12,
    maxDeposit: 1_000_000,
    seat0Spawn: { row: 3, col: 1 },
    specialTiles: [{ row: 3, col: 3, terrain: "GOLD_VEIN" }],
    hints: [
      "From (3, 1), `move downright` reaches (3, 2), then `move upright` lands on the Gold Vein at (3, 3).",
      "Invest heavily on Turn 1, let compound interest multiply across Turns 2–4, then `collect` when `turn >= 4`.",
    ],
    solutionOutline: [
      "if (turn == 1) then {",
      "  move downright",
      "  move upright",
      "  invest 450",
      "} else if (turn >= 4) then {",
      "  # TODO: move back to (3, 3) and collect deposit",
      "} else {}",
      "done",
    ].join("\n"),
    checkVictory: (state) => (state.seats[0]?.budget ?? 0) >= 1200,
  },
  {
    id: "mission-3-fog-sniper",
    order: 3,
    title: "Mission 3 — Fog Sniper",
    subtitle: "Radar & Fog of War · 8×8 · 6 Turns",
    objectiveSummary:
      "Locate and destroy the hidden Target City Center (120 deposit) in Fog of War within 6 turns.",
    rows: 8,
    cols: 8,
    maxTurns: 6,
    fogOfWar: true,
    initBudget: 600,
    initCenterDeposit: 100,
    interestPct: 5,
    maxDeposit: 1_000_000,
    seat0Spawn: { row: 4, col: 2 },
    seat1Spawn: { row: 1, col: 2 },
    seat1CenterDeposit: 120,
    seat1Budget: 0,
    specialTiles: [],
    botPlan: "done",
    hints: [
      "`opponent` returns `10 * distance + dirCode` even through Fog of War (`dirCode == 1` means `up`).",
      "When `opp / 10 == 1`, the target is adjacent — fire `shoot up 120`!",
    ],
    solutionOutline: [
      "opp = opponent",
      "if (opp && opp / 10 == 1) then {",
      "  # TODO: shoot toward the target",
      "} else {",
      "  move up",
      "}",
      "done",
    ].join("\n"),
    checkVictory: (state) => state.seats[1]?.defeated === true,
  },
  {
    id: "mission-4-mountain-pathfinder",
    order: 4,
    title: "Mission 4 — Mountain Pathfinder",
    subtitle: "Obstacles & canmove · 8×8 · 8 Turns",
    objectiveSummary:
      "Navigate around the Obstacle wall without hitting any mountain and destroy the enemy beacon (2, 2) within 8 turns.",
    rows: 8,
    cols: 8,
    maxTurns: 8,
    fogOfWar: false,
    initBudget: 500,
    initCenterDeposit: 100,
    interestPct: 5,
    maxDeposit: 1_000_000,
    seat0Spawn: { row: 4, col: 2 },
    seat1Spawn: { row: 2, col: 2 },
    seat1CenterDeposit: 80,
    seat1Budget: 0,
    specialTiles: [
      { row: 3, col: 2, terrain: "OBSTACLE" },
      { row: 4, col: 3, terrain: "OBSTACLE" },
    ],
    botPlan: "done",
    hints: [
      "Use `canmove <dir>` before `move <dir>` so your crew never wastes budget colliding with an Obstacle.",
      "Route around `(4, 1)` -> `(3, 1)` and check `nearby upright > 0` before firing `shoot upright 80`.",
    ],
    solutionOutline: [
      "steps = 0",
      "while (steps < 5) {",
      "  steps = steps + 1",
      "  # TODO: check nearby upright / up to shoot, or route around obstacles using canmove",
      "}",
      "done",
    ].join("\n"),
    checkVictory: (state) =>
      state.seats[1]?.defeated === true && state.blockedByObstacleCount === 0,
    checkFailure: (state) =>
      state.blockedByObstacleCount > 0
        ? "Collided with an Obstacle — use canmove <dir> to route around mountains"
        : null,
  },
  {
    id: "mission-5-tactical-duel",
    order: 5,
    title: "Mission 5 — Tactical Duel",
    subtitle: "Mini Boss · 10×10 · Terrain + Fog · 25 Turns",
    objectiveSummary:
      "Defeat the obstacle-aware Bot Commander on a 10×10 Fog-of-War map with Gold Veins & Obstacles within 25 turns.",
    rows: 10,
    cols: 10,
    maxTurns: 25,
    fogOfWar: true,
    initBudget: 2500,
    initCenterDeposit: 100,
    interestPct: 8,
    maxDeposit: 1_000_000,
    seat0Spawn: { row: 7, col: 2 },
    seat1Spawn: { row: 2, col: 7 },
    seat1CenterDeposit: 100,
    seat1Budget: 1200,
    specialTiles: [
      { row: 5, col: 4, terrain: "GOLD_VEIN" },
      { row: 4, col: 5, terrain: "GOLD_VEIN" },
      { row: 4, col: 4, terrain: "OBSTACLE" },
      { row: 5, col: 5, terrain: "OBSTACLE" },
      { row: 6, col: 3, terrain: "OBSTACLE" },
      { row: 3, col: 6, terrain: "OBSTACLE" },
    ],
    botPlan: [
      "opp = opponent",
      "if (opp && opp / 10 == 1) then {",
      "  d = opp % 10",
      "  if (d == 1) then shoot up min(budget - 5, 60)",
      "  else if (d == 2) then shoot upright min(budget - 5, 60)",
      "  else if (d == 3) then shoot downright min(budget - 5, 60)",
      "  else if (d == 4) then shoot down min(budget - 5, 60)",
      "  else if (d == 5) then shoot downleft min(budget - 5, 60)",
      "  else shoot upleft min(budget - 5, 60)",
      "} else if (opp && budget > 100) then {",
      "  d = opp % 10",
      "  if (d == 1 && canmove up) then move up",
      "  else if (d == 2 && canmove upright) then move upright",
      "  else if (d == 3 && canmove downright) then move downright",
      "  else if (d == 4 && canmove down) then move down",
      "  else if (d == 5 && canmove downleft) then move downleft",
      "  else if (d == 6 && canmove upleft) then move upleft",
      "  else if (canmove downleft) then move downleft",
      "  else if (canmove down) then move down",
      "  else {}",
      "} else {}",
      "done",
    ].join("\n"),
    hints: [
      "Decode `d = opp % 10` (1=up, 2=upright, 3=downright, 4=down, 5=downleft, 6=upleft) and pair it with `canmove` fallback directions.",
      "When `opp / 10 == 1`, fire a lethal shot (`shoot <dir> min(budget - 5, 160)`) to finish the Bot City Center!",
    ],
    solutionOutline: [
      "opp = opponent",
      "if (opp && opp / 10 == 1) then {",
      "  # TODO: shoot adjacent enemy using d = opp % 10",
      "} else if (opp) then {",
      "  # TODO: chase using canmove fallbacks",
      "} else {}",
      "done",
    ].join("\n"),
    checkVictory: (state) => state.seats[1]?.defeated === true,
  },
];

export function loadPuzzleProgress(): PuzzleProgressMap {
  if (typeof window === "undefined" || !window.localStorage) {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(PUZZLE_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const clean: PuzzleProgressMap = {};
    for (const [id, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry === "object" &&
        !Array.isArray(entry) &&
        (entry as PuzzleProgressEntry).solved === true &&
        typeof (entry as PuzzleProgressEntry).bestTurns === "number" &&
        Number.isFinite((entry as PuzzleProgressEntry).bestTurns) &&
        (entry as PuzzleProgressEntry).bestTurns > 0
      ) {
        clean[id] = entry as PuzzleProgressEntry;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function savePuzzleCompletion(
  missionId: string,
  turnsUsed: number
): PuzzleProgressMap {
  const current = loadPuzzleProgress();
  const prev = current[missionId];
  const bestTurns =
    prev && prev.bestTurns > 0 ? Math.min(prev.bestTurns, turnsUsed) : turnsUsed;
  const next: PuzzleProgressMap = {
    ...current,
    [missionId]: {
      solved: true,
      bestTurns,
      updatedAt: Date.now(),
    },
  };
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(PUZZLE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}
