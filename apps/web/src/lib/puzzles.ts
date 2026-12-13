import type { HexCoord } from "@/lib/hexGeometry";
import type { TileTerrain } from "@/types/hexscript";

export const PUZZLE_STORAGE_KEY = "hexscript.puzzles.v1";
export const PUZZLE_STORAGE_KEY_V2 = "hexscript.puzzles.v2";

export interface PuzzleProgressEntry {
  solved: boolean;
  bestTurns: number;
  stars?: 1 | 2 | 3;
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
  parTurns: number;
  star3MaxTurns?: number;
  star3Criteria?: string;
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
    parTurns: 2,
    star3MaxTurns: 1,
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
    parTurns: 5,
    star3MaxTurns: 4,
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
    parTurns: 4,
    star3MaxTurns: 2,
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
      "`opponent` returns `10 * distance + dirCode` for visible enemy tiles (`dirCode == 1` means `up`, stops at Fog/Obstacles).",
      "When `opp / 10 == 1`, the target is adjacent — fire `shoot up 120`!",
    ],
    solutionOutline: [
      "steps = 0",
      "while (steps < 4) {",
      "  steps = steps + 1",
      "  opp = opponent",
      "  if (opp && opp / 10 == 1) then {",
      "    # TODO: shoot toward the target",
      "  } else {",
      "    move up",
      "  }",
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
    parTurns: 4,
    star3MaxTurns: 2,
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
    parTurns: 5,
    star3MaxTurns: 3,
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
      "} else if (budget > 100) then {",
      "  if (canmove downleft) then move downleft",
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
      "steps = 0",
      "while (steps < 6) {",
      "  steps = steps + 1",
      "  opp = opponent",
      "  if (opp && opp / 10 == 1) then {",
      "    # TODO: shoot adjacent enemy using d = opp % 10",
      "  } else if (opp) then {",
      "    # TODO: chase using canmove fallbacks",
      "  } else {",
      "    # TODO: scout toward enemy territory using canmove",
      "  }",
      "}",
      "done",
    ].join("\n"),
    checkVictory: (state) => state.seats[1]?.defeated === true,
  },
  {
    id: "mission-6-forward-base",
    order: 6,
    title: "Mission 6 — Forward Base",
    subtitle: "Relocate & Territory · 8×8 · 6 Turns",
    objectiveSummary:
      "Expand north, claim a forward tile, and `relocate` your City Center to row < 4 within 6 turns.",
    rows: 8,
    cols: 8,
    maxTurns: 6,
    parTurns: 5,
    star3MaxTurns: 3,
    star3Criteria: "Relocate within 3 turns",
    fogOfWar: false,
    initBudget: 400,
    initCenterDeposit: 100,
    interestPct: 5,
    maxDeposit: 1_000_000,
    seat0Spawn: { row: 6, col: 3 },
    specialTiles: [{ row: 4, col: 3, terrain: "GOLD_VEIN" }],
    hints: [
      "Move `up` three times to reach (3, 3), `invest 30` to claim it, then `relocate` (cost: 5*dist + 10).",
    ],
    solutionOutline: "move up\n# TODO: move north to row < 4, invest to claim, then relocate\ndone",
    checkVictory: (state) =>
      state.tiles.some((t) => t.ownerSeat === 0 && t.isCityCenter && t.row < 4),
  },
  {
    id: "mission-7-precision-strike",
    order: 7,
    title: "Mission 7 — Precision Strike",
    subtitle: "HexScript v2 Dynamic Shoot · 6×6 · 5 Turns",
    objectiveSummary:
      "Use `opponent` and `shoot(d, amt)` to destroy Seat 1's City Center (deposit 80) within 5 turns.",
    rows: 6,
    cols: 6,
    maxTurns: 5,
    parTurns: 4,
    star3MaxTurns: 2,
    star3Criteria: "Win within 2 turns",
    fogOfWar: false,
    initBudget: 350,
    initCenterDeposit: 100,
    interestPct: 5,
    maxDeposit: 1_000_000,
    seat0Spawn: { row: 4, col: 2 },
    seat1Spawn: { row: 2, col: 2 },
    seat1CenterDeposit: 80,
    seat1Budget: 50,
    specialTiles: [],
    hints: [
      "Read `opp = opponent`. If `opp > 19`, `move(opp % 10)`. If `opp > 0`, `shoot(opp % 10, 90)`!",
    ],
    solutionOutline: "opp = opponent\n# TODO: move(opp % 10) when distant, or shoot(opp % 10, 90) when adjacent\ndone",
    checkVictory: (state) => state.seats[1]?.defeated === true,
  },
  {
    id: "mission-8-fortress-siege",
    order: 8,
    title: "Mission 8 — Fortress Siege",
    subtitle: "Fortress Terrain (½ Dmg) · 6×6 · 6 Turns",
    objectiveSummary:
      "Enemy City Center stands on a FORTRESS (halves shoot damage). Breach its 100 deposit within 6 turns.",
    rows: 6,
    cols: 6,
    maxTurns: 6,
    parTurns: 5,
    star3MaxTurns: 3,
    star3Criteria: "Win within 3 turns",
    fogOfWar: false,
    initBudget: 500,
    initCenterDeposit: 100,
    interestPct: 5,
    maxDeposit: 1_000_000,
    seat0Spawn: { row: 4, col: 2 },
    seat1Spawn: { row: 2, col: 2 },
    seat1CenterDeposit: 100,
    seat1Budget: 50,
    specialTiles: [{ row: 2, col: 2, terrain: "FORTRESS" }],
    hints: [
      "FORTRESS halves `shoot` damage, so fire `shoot(1, 200)` once adjacent to deal 100 effective damage!",
    ],
    solutionOutline: "if (canmove(1)) then move(1)\n# TODO: fire enough shoot damage to breach the FORTRESS\ndone",
    checkVictory: (state) => state.seats[1]?.defeated === true,
  },
  {
    id: "mission-9-watchtower-recon",
    order: 9,
    title: "Mission 9 — Watchtower Recon",
    subtitle: "Watchtower & Ruin in Fog · 8×8 · 6 Turns",
    objectiveSummary:
      "Claim the WATCHTOWER at (4, 3) to pierce Fog of War or loot the RUIN at (4, 4), then defeat Seat 1.",
    rows: 8,
    cols: 8,
    maxTurns: 6,
    parTurns: 5,
    star3MaxTurns: 3,
    star3Criteria: "Win within 3 turns",
    fogOfWar: true,
    initBudget: 350,
    initCenterDeposit: 100,
    interestPct: 5,
    maxDeposit: 1_000_000,
    seat0Spawn: { row: 5, col: 3 },
    seat1Spawn: { row: 2, col: 3 },
    seat1CenterDeposit: 80,
    seat1Budget: 50,
    specialTiles: [
      { row: 4, col: 3, terrain: "WATCHTOWER" },
      { row: 4, col: 4, terrain: "RUIN" },
    ],
    hints: [
      "Step `up` onto (4, 3) and `invest 20` to activate Watchtower vision, then advance `up` and `shoot up 90`.",
    ],
    solutionOutline: "move up\n# TODO: claim the WATCHTOWER with invest, then advance north and defeat Seat 1\ndone",
    checkVictory: (state) => state.seats[1]?.defeated === true,
  },
  {
    id: "mission-10-grandmaster-gauntlet",
    order: 10,
    title: "Mission 10 — Grandmaster Gauntlet",
    subtitle: "Full v2 Tactics vs Bot · 10×10 · 12 Turns",
    objectiveSummary:
      "Combine v2 dynamic routing, terrain awareness, and decisive combat to defeat the Gauntlet Bot within 12 turns.",
    rows: 10,
    cols: 10,
    maxTurns: 12,
    parTurns: 9,
    star3MaxTurns: 6,
    star3Criteria: "Win within 6 turns",
    fogOfWar: true,
    initBudget: 3000,
    initCenterDeposit: 150,
    interestPct: 8,
    maxDeposit: 1_000_000,
    seat0Spawn: { row: 7, col: 2 },
    seat1Spawn: { row: 2, col: 7 },
    seat1CenterDeposit: 100,
    seat1Budget: 800,
    specialTiles: [
      { row: 6, col: 3, terrain: "WATCHTOWER" },
      { row: 5, col: 4, terrain: "RUIN" },
      { row: 4, col: 4, terrain: "OBSTACLE" },
      { row: 5, col: 5, terrain: "GOLD_VEIN" },
      { row: 2, col: 7, terrain: "FORTRESS" },
    ],
    botPlan: [
      "opp = opponent",
      "if (opp > 0 && opp < 20) then shoot(opp % 10, min(budget - 5, 50))",
      "else if (canmove(5)) then move(5)",
      "done",
    ].join("\n"),
    hints: [
      "Claim the Watchtower at (6, 3), loot the Ruin at (5, 4), and use `move(d)` / `shoot(d, amt)` to breach Seat 1's Fortress.",
    ],
    solutionOutline: "steps = 0\nwhile (steps < 4) {\n  steps = steps + 1\n  # TODO: scout with opponent, navigate obstacles, and breach Seat 1's Fortress\n}\ndone",
    checkVictory: (state) => state.seats[1]?.defeated === true,
  },
];

function sanitizeProgressMap(parsed: unknown): PuzzleProgressMap {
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
      const e = entry as PuzzleProgressEntry;
      const mission = PUZZLE_MISSIONS.find((m) => m.id === id);
      const computedStars: 1 | 2 | 3 =
        e.stars === 1 || e.stars === 2 || e.stars === 3
          ? e.stars
          : e.bestTurns <= (mission?.parTurns ?? 99)
            ? 2
            : 1;
      clean[id] = { ...e, stars: computedStars };
    }
  }
  return clean;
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

export function loadPuzzleProgress(): PuzzleProgressMap {
  const storage = getSafeLocalStorage();
  if (!storage) {
    return {};
  }
  try {
    const rawV2 = storage.getItem(PUZZLE_STORAGE_KEY_V2);
    if (rawV2) {
      return sanitizeProgressMap(JSON.parse(rawV2));
    }
    const rawV1 = storage.getItem(PUZZLE_STORAGE_KEY);
    if (!rawV1) {
      return {};
    }
    const migrated = sanitizeProgressMap(JSON.parse(rawV1));
    if (Object.keys(migrated).length > 0) {
      storage.setItem(PUZZLE_STORAGE_KEY_V2, JSON.stringify(migrated));
    }
    return migrated;
  } catch {
    return {};
  }
}

export function savePuzzleCompletion(
  missionId: string,
  turnsUsed: number,
  star3Bonus = false
): PuzzleProgressMap {
  const current = loadPuzzleProgress();
  const prev = current[missionId];
  const bestTurns =
    prev && prev.bestTurns > 0 ? Math.min(prev.bestTurns, turnsUsed) : turnsUsed;
  const mission = PUZZLE_MISSIONS.find((m) => m.id === missionId);
  const par = mission?.parTurns ?? 99;
  const star3Limit = mission?.star3MaxTurns ?? Math.max(1, Math.floor(par / 2));
  const earnedStars: 1 | 2 | 3 =
    bestTurns <= star3Limit || (bestTurns <= par && star3Bonus)
      ? 3
      : bestTurns <= par
        ? 2
        : 1;
  const bestStars = Math.max(prev?.stars ?? 1, earnedStars) as 1 | 2 | 3;
  const next: PuzzleProgressMap = {
    ...current,
    [missionId]: {
      solved: true,
      bestTurns,
      stars: bestStars,
      updatedAt: Date.now(),
    },
  };
  const storage = getSafeLocalStorage();
  if (storage) {
    try {
      storage.setItem(PUZZLE_STORAGE_KEY_V2, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}
