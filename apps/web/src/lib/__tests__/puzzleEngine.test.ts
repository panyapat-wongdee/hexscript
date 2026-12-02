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
    "    if (canmove upright) then move upright",
    "    else if (canmove up) then move up",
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
    "    if (canmove upright) then move upright",
    "    else if (canmove up) then move up",
    "    else if (canmove upleft) then move upleft",
    "    else if (canmove downright) then move downright",
    "    else {}",
    "  }",
    "}",
    "done",
  ].join("\n"),
};

describe("puzzleEngine & 5 curated missions", () => {
  let memoryStorage: Storage;

  beforeEach(() => {
    memoryStorage = createMemoryStorage();
    vi.stubGlobal("window", { localStorage: memoryStorage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("provides 5 missions and solves every mission within maxTurns without calling fetch", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(PUZZLE_MISSIONS).toHaveLength(5);

    for (const mission of PUZZLE_MISSIONS) {
      const solution = REFERENCE_SOLUTIONS[mission.id];
      expect(solution, `Missing reference solution for ${mission.id}`).toBeTruthy();

      const session = createPuzzleSession(mission);
      const result = runPuzzleToCompletion(session, solution);

      expect(result.outcome, `Mission ${mission.id} failed: ${result.failureReason}`).toBe("VICTORY");
      expect(result.realTurn).toBeLessThanOrEqual(mission.maxTurns);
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

  it("persists solved mission IDs and best turn counts in localStorage", () => {
    expect(loadPuzzleProgress()).toEqual({});
    savePuzzleCompletion("mission-1-first-expansion", 3);
    savePuzzleCompletion("mission-1-first-expansion", 1);
    savePuzzleCompletion("mission-1-first-expansion", 4);

    const saved = loadPuzzleProgress();
    expect(saved["mission-1-first-expansion"]).toMatchObject({
      solved: true,
      bestTurns: 1,
    });
    expect(memoryStorage.getItem("hexscript.puzzles.v1")).toContain("mission-1-first-expansion");
  });
});
