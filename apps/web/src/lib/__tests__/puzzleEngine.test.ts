import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PUZZLE_MISSIONS, loadPuzzleProgress, savePuzzleCompletion } from "@/lib/puzzles";
import {
  createPuzzleSession,
  runPuzzleToCompletion,
  submitPuzzlePlan,
  stepPuzzleExecution,
  toRoomViewResponse,
} from "@/lib/puzzleEngine";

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
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

const REFERENCE_SOLUTIONS: Record<string, string> = {
  "mission-1-first-expansion": [
    "move down",
    "invest 80",
    "move downright",
    "invest 40",
    "done",
  ].join("\n"),
  "mission-2-compound-harvest": [
    "if (turn == 1) then {",
    "  move downright",
    "  move upright",
    "  invest 450",
    "} else if (turn == 4) then {",
    "  move downright",
    "  move upright",
    "  collect (deposit - 50)",
    "} else {}",
    "done",
  ].join("\n"),
  "mission-3-fog-sniper": [
    "steps = 0",
    "while (steps < 5) {",
    "  steps = steps + 1",
    "  opp = opponent",
    "  if (opp && opp / 10 == 1) then {",
    "    shoot up 120",
    "  } else if (opp) then {",
    "    move up",
    "  } else {",
    "    if (canmove up) then move up",
    "    else if (canmove upright) then move upright",
    "    else if (canmove upleft) then move upleft",
    "    else if (canmove downright) then move downright",
    "    else {}",
    "  }",
    "}",
    "done",
  ].join("\n"),
  "mission-4-mountain-pathfinder": [
    "steps = 0",
    "while (steps < 5) {",
    "  steps = steps + 1",
    "  if (nearby upright > 0 && nearby upright / 100 == 1) then shoot upright 80",
    "  else if (nearby up > 0 && nearby up / 100 == 1) then shoot up 80",
    "  else if (canmove up) then move up",
    "  else if (canmove upleft) then move upleft",
    "  else move upright",
    "}",
    "done",
  ].join("\n"),
  "mission-5-tactical-duel": [
    "if (turn == 1) then invest 150 else {}",
    "steps = 0",
    "while (steps < 8) {",
    "  steps = steps + 1",
    "  opp = opponent",
    "  if (opp && opp / 10 == 1) then {",
    "    d = opp % 10",
    "    if (d == 1) then shoot up min(budget - 5, 160)",
    "    else if (d == 2) then shoot upright min(budget - 5, 160)",
    "    else if (d == 3) then shoot downright min(budget - 5, 160)",
    "    else if (d == 4) then shoot down min(budget - 5, 160)",
    "    else if (d == 5) then shoot downleft min(budget - 5, 160)",
    "    else shoot upleft min(budget - 5, 160)",
    "  } else if (opp) then {",
    "    d = opp % 10",
    "    if (d == 1 && canmove up) then move up",
    "    else if (d == 2 && canmove upright) then move upright",
    "    else if (d == 3 && canmove downright) then move downright",
    "    else if (d == 4 && canmove down) then move down",
    "    else if (d == 5 && canmove downleft) then move downleft",
    "    else if (d == 6 && canmove upleft) then move upleft",
    "    else if (canmove upright) then move upright",
    "    else if (canmove up) then move up",
    "    else if (canmove upleft) then move upleft",
    "    else if (canmove downright) then move downright",
    "    else if (canmove downleft) then move downleft",
    "    else if (canmove down) then move down",
    "    else {}",
    "  } else {",
    "    if (curcol < 7 && canmove upright) then move upright",
    "    else if (canmove up) then move up",
    "    else if (canmove upleft) then move upleft",
    "    else if (canmove downright) then move downright",
    "    else {}",
    "  }",
    "}",
    "done",
  ].join("\n"),
  "mission-6-forward-base": "move up\nmove up\nmove up\ninvest 30\nrelocate\ndone",
  "mission-7-precision-strike": "steps = 0\nwhile (steps < 2) {\n  steps = steps + 1\n  opp = opponent\n  if (opp > 19) then move(opp % 10)\n  else if (opp > 0) then shoot(opp % 10, 90)\n}\ndone",
  "mission-8-fortress-siege": "if (canmove(1)) then move(1)\nshoot(1, 200)\ndone",
  "mission-9-watchtower-recon": "move up\ninvest 20\nmove up\nshoot up 90\ndone",
  "mission-10-grandmaster-gauntlet": [
    "steps = 0",
    "while (steps < 14) {",
    "  steps = steps + 1",
    "  opp = opponent",
    "  if (opp > 0 && opp < 20) then shoot(opp % 10, min(budget - 5, 220))",
    "  else if (opp > 19 && canmove(opp % 10)) then move(opp % 10)",
    "  else if (curcol < 7 && canmove(2)) then move(2)",
    "  else if (canmove(1)) then move(1)",
    "}",
    "done",
  ].join("\n"),
};

describe("puzzleEngine & 10 curated missions", () => {
  let memoryStorage: Storage;

  beforeEach(() => {
    memoryStorage = createMemoryStorage();
    vi.stubGlobal("window", { localStorage: memoryStorage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("provides 10 missions and solves every mission within maxTurns without calling fetch", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(PUZZLE_MISSIONS).toHaveLength(10);

    for (const mission of PUZZLE_MISSIONS) {
      const solution = REFERENCE_SOLUTIONS[mission.id];
      expect(solution, `Missing reference solution for ${mission.id}`).toBeTruthy();

      const session = createPuzzleSession(mission);
      const result = runPuzzleToCompletion(session, solution);

      expect(result.outcome, `Mission ${mission.id} failed: ${result.failureReason}`).toBe("VICTORY");
      expect(result.realTurn).toBeLessThanOrEqual(mission.maxTurns);
      if (mission.star3MaxTurns !== undefined) {
        expect(result.realTurn, `Mission ${mission.id} exceeded star3MaxTurns`).toBeLessThanOrEqual(
          mission.star3MaxTurns
        );
      }
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("dynamically updates Fog-of-War vision in Mission 3 until the target enters scouted range", () => {
    const mission3 = PUZZLE_MISSIONS.find((m) => m.id === "mission-3-fog-sniper")!;
    let session = createPuzzleSession(mission3);

    const initialView = toRoomViewResponse(session);
    const hiddenTarget = initialView.tiles.find((t) => t.row === 1 && t.col === 2)!;
    expect(hiddenTarget.visibility).toBe("FOG");
    expect(hiddenTarget.type).toBe("HIDDEN");

    session = submitPuzzlePlan(session, REFERENCE_SOLUTIONS[mission3.id]);
    // Step twice in Turn 1: move up (3,2) then move up (2,2) -> (1,2) enters scouted vision
    session = stepPuzzleExecution(session);
    session = stepPuzzleExecution(session);
    const scoutedView = toRoomViewResponse(session);
    const revealedTarget = scoutedView.tiles.find((t) => t.row === 1 && t.col === 2)!;
    expect(revealedTarget.visibility).toBe("SCOUTED");
    expect(revealedTarget.type).toBe("CITY_CENTER");
  });

  it("marks FAILED on turn limit exceeded and bounds infinite loops via statement limit", () => {
    const mission1 = PUZZLE_MISSIONS[0];
    const stalled = runPuzzleToCompletion(createPuzzleSession(mission1), "done");
    expect(stalled.outcome).toBe("FAILED");
    expect(stalled.failureReason).toMatch(/turn limit/i);

    const loopSession = runPuzzleToCompletion(
      createPuzzleSession(mission1),
      "x = 0\nwhile (1) {\n  x = x + 1\n}\ndone"
    );
    expect(loopSession.outcome).toBe("FAILED");
    expect(loopSession.stepLimitReached || Boolean(loopSession.runtimeError)).toBe(true);
  });

  it("persists solved mission IDs and best turn counts in localStorage and rejects malformed storage", () => {
    expect(loadPuzzleProgress()).toEqual({});
    memoryStorage.setItem("hexscript.puzzles.v1", "[]");
    expect(loadPuzzleProgress()).toEqual({});
    memoryStorage.setItem("hexscript.puzzles.v1", JSON.stringify({ bad: { solved: false, bestTurns: -1 } }));
    expect(loadPuzzleProgress()).toEqual({});

    savePuzzleCompletion("mission-1-first-expansion", 3);
    savePuzzleCompletion("mission-1-first-expansion", 1);
    savePuzzleCompletion("mission-1-first-expansion", 4);

    const saved = loadPuzzleProgress();
    expect(saved["mission-1-first-expansion"]).toMatchObject({
      solved: true,
      bestTurns: 1,
    });
    expect(memoryStorage.getItem("hexscript.puzzles.v2")).toContain("mission-1-first-expansion");
  });

  it("hides bot executing line, preserves TURN_START/DONE unredacted, and fails Mission 4 immediately on obstacle hit", () => {
    // Mission 4 immediate failure after obstacle hit + target kill
    const mission4 = PUZZLE_MISSIONS.find((m) => m.id === "mission-4-mountain-pathfinder")!;
    const hitObstacle = runPuzzleToCompletion(
      createPuzzleSession(mission4),
      "move up\nshoot up 10\ndone"
    );
    expect(hitObstacle.outcome).toBe("FAILED");
    expect(hitObstacle.failureReason).toMatch(/Obstacle/i);

    // Mission 5: Bot executing line is hidden from player view, while TURN_START stays unredacted
    const mission5 = PUZZLE_MISSIONS.find((m) => m.id === "mission-5-tactical-duel")!;
    let m5 = submitPuzzlePlan(createPuzzleSession(mission5), "done");
    m5 = stepPuzzleExecution(m5); // Seat 0 executes done -> advances to Seat 1 Bot turn
    expect(m5.activeSeatIndex).toBe(1);
    m5 = stepPuzzleExecution(m5); // Seat 1 Bot executes first action
    const botTurnView = toRoomViewResponse(m5);
    expect(botTurnView.currentExecutingLine).toBeNull();
    const botTurnStart = botTurnView.recentEvents.find(
      (e) => e.seatIndex === 1 && e.type === "TURN_START"
    );
    expect(botTurnStart?.redacted).toBe(false);
  });

  it("provides 10 missions with parTurns and 3-star rating + v1 storage migration", () => {
    expect(PUZZLE_MISSIONS).toHaveLength(10);
    for (const mission of PUZZLE_MISSIONS) {
      expect(mission.parTurns).toBeGreaterThan(0);
    }

    memoryStorage.clear();
    memoryStorage.setItem(
      "hexscript.puzzles.v1",
      JSON.stringify({
        "mission-1-first-expansion": { solved: true, bestTurns: 2, updatedAt: 1000 },
      })
    );
    const migrated = loadPuzzleProgress();
    expect(migrated["mission-1-first-expansion"]).toMatchObject({
      solved: true,
      bestTurns: 2,
      stars: 2,
    });

    savePuzzleCompletion("mission-1-first-expansion", 1, true);
    const upgraded = loadPuzzleProgress();
    expect(upgraded["mission-1-first-expansion"].stars).toBe(3);
  });

  it("expands Fog-of-War vision to radius 3 when claiming a WATCHTOWER in Mission 9", () => {
    const mission9 = PUZZLE_MISSIONS.find((m) => m.id === "mission-9-watchtower-recon")!;
    let session = createPuzzleSession(mission9);
    expect(toRoomViewResponse(session).tiles.find((t) => t.row === 1 && t.col === 3)?.visibility).toBe("FOG");

    session = submitPuzzlePlan(session, "move up\ninvest 20\ndone");
    session = stepPuzzleExecution(session);
    session = stepPuzzleExecution(session);
    expect(toRoomViewResponse(session).tiles.find((t) => t.row === 1 && t.col === 3)?.visibility).not.toBe("FOG");
  });

  it("keeps starter stubs for Missions 6-10 uncompleted and aligns 3-star ratings with star3MaxTurns", () => {
    for (const m of PUZZLE_MISSIONS.filter((x) => x.order >= 6)) {
      const result = runPuzzleToCompletion(createPuzzleSession(m), m.solutionOutline);
      expect(result.outcome, `Starter stub for ${m.id} should not auto-win`).not.toBe("VICTORY");
    }

    savePuzzleCompletion("mission-6-forward-base", 3);
    expect(loadPuzzleProgress()["mission-6-forward-base"]?.stars).toBe(3);
  });

  it("persists user variables mutated after the first action across steps and turns", () => {
    const mission1 = PUZZLE_MISSIONS.find((m) => m.id === "mission-1-first-expansion")!;
    let session = createPuzzleSession(mission1);
    session = submitPuzzlePlan(session, "move up\ncounter = counter + 1\ndone");
    // Step 1: move up
    session = stepPuzzleExecution(session);
    // Step 2: counter = counter + 1, then done
    session = stepPuzzleExecution(session);
    expect(session.seats[0].variables.get("counter")).toBe(1);

    // Turn 2: counter increments again from persisted 1 -> 2
    session = submitPuzzlePlan(session, "counter = counter + 1\ndone");
    session = stepPuzzleExecution(session);
    expect(session.seats[0].variables.get("counter")).toBe(2);
  });

  it("does not misclassify Seat 1 Bot own City Center as enemy in Fog-of-War missions", () => {
    const mission3 = PUZZLE_MISSIONS.find((m) => m.id === "mission-3-fog-sniper")!;
    const botMission = {
      ...mission3,
      rows: 10,
      cols: 10,
      seat0Spawn: { row: 0, col: 0 },
      seat1Spawn: { row: 9, col: 9 },
      seat1Budget: 500,
      botPlan: "if (opponent > 0) then { shoot(opponent % 10, 10) } else { invest 10 }\ndone",
    };
    let session = createPuzzleSession(botMission);
    session = submitPuzzlePlan(session, "done");
    while (session.phase === "EXECUTING" && session.activeSeatIndex === 0) {
      session = stepPuzzleExecution(session);
    }
    // Step Seat 1 Bot turn: Seat 1 must invest on its own center rather than shooting itself
    while (session.phase === "EXECUTING" && session.activeSeatIndex === 1) {
      session = stepPuzzleExecution(session);
    }
    const botInvested = session.events.some(
      (e) => e.seatIndex === 1 && e.type === "INVEST"
    );
    expect(botInvested).toBe(true);
    expect(session.tiles.get("9,9")?.deposit).toBeGreaterThan(mission3.seat1CenterDeposit ?? 100);
  });

  it("masks enemy ownedRegionCount and preserves initial RUIN terrain in Fog-of-War", () => {
    const mission10 = PUZZLE_MISSIONS.find((m) => m.fogOfWar && m.specialTiles.some((t) => t.terrain === "RUIN"));
    expect(mission10).toBeDefined();
    const session = createPuzzleSession(mission10!);
    const ruinSpec = mission10!.specialTiles.find((t) => t.terrain === "RUIN")!;
    const ruinTile = session.tiles.get(`${ruinSpec.row},${ruinSpec.col}`)!;
    // Simulate enemy bot claiming the RUIN while still hidden in Fog
    ruinTile.terrain = "NORMAL";
    const view = toRoomViewResponse(session);
    const projectedRuin = view.tiles.find((t) => t.row === ruinSpec.row && t.col === ruinSpec.col)!;
    if (projectedRuin.visibility === "FOG") {
      expect(projectedRuin.terrain).toBe("RUIN");
    }
    const enemyPlayer = view.players.find((p) => p.seatIndex === 1);
    if (enemyPlayer) {
      expect(enemyPlayer.ownedRegionCount).toBeNull();
    }
  });
});
