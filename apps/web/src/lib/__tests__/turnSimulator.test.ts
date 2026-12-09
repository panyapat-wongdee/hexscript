// @vitest-environment node
import { describe, expect, it } from "vitest";
import { simulateTurnPreview } from "@/lib/turnSimulator";
import { DEFAULT_GAME_CONFIG, type RoomViewResponse, type TileView } from "@/types/hexscript";

function makeRoom(overrides: Partial<RoomViewResponse> = {}): RoomViewResponse {
  const rows = overrides.rows ?? 6;
  const cols = overrides.cols ?? 6;
  const tiles: TileView[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      tiles.push({
        row: r,
        col: c,
        visibility: "NEUTRAL",
        ownerSeat: null,
        type: "NEUTRAL",
        deposit: 0,
      });
    }
  }
  const setTile = (row: number, col: number, patch: Partial<TileView>) => {
    const idx = tiles.findIndex((t) => t.row === row && t.col === col);
    if (idx >= 0) {
      tiles[idx] = { ...tiles[idx], ...patch };
    }
  };
  setTile(2, 2, {
    visibility: "OWNED",
    ownerSeat: 0,
    type: "CITY_CENTER",
    deposit: 100,
  });
  setTile(1, 2, {
    visibility: "ENEMY",
    ownerSeat: 1,
    type: "CITY_CENTER",
    deposit: 100,
  });

  return {
    roomId: "room-1",
    mode: "TWO_PLAYER_ONLINE",
    phase: "INIT_PLANNING",
    viewerSeat: 0,
    realTurn: 0,
    totalTurn: 0,
    activeSeatIndex: 0,
    winnerSeat: null,
    paused: false,
    speed: "X1",
    unlimitedTimers: true,
    phaseDeadlineEpochMs: null,
    rows,
    cols,
    config: { ...DEFAULT_GAME_CONFIG, rows, cols, revCost: 100, interestPct: 5 },
    myPlan: "done",
    players: [
      {
        seatIndex: 0,
        displayName: "Host",
        bot: false,
        botDifficulty: null,
        joined: true,
        submittedInitialPlan: false,
        autoPlay: false,
        defeated: false,
        budget: 1000,
        ownedRegionCount: 1,
        cityCenterRow: 2,
        cityCenterCol: 2,
        crewRow: 2,
        crewCol: 2,
      },
      {
        seatIndex: 1,
        displayName: "Guest",
        bot: false,
        botDifficulty: null,
        joined: true,
        submittedInitialPlan: false,
        autoPlay: false,
        defeated: false,
        budget: null,
        ownedRegionCount: 1,
        cityCenterRow: null,
        cityCenterCol: null,
        crewRow: null,
        crewCol: null,
      },
    ],
    tiles: overrides.tiles ?? tiles,
    recentEvents: [],
    myVariables: {},
    currentExecutingLine: null,
    ...overrides,
  };
}

describe("turnSimulator", () => {
  it("returns syntax diagnostics and zero steps on invalid scripts", () => {
    const res = simulateTurnPreview({
      room: makeRoom(),
      script: "if (1) done",
      isDirtyDraft: true,
    });
    expect(res.valid).toBe(false);
    expect(res.diagnostics.length).toBeGreaterThan(0);
    expect(res.steps).toEqual([]);
  });

  it("matches Java short-circuit, ! vs ^ precedence, and abs(Integer.MIN_VALUE) overflow", () => {
    const room = makeRoom();
    const shortCircuit = simulateTurnPreview({
      room,
      script: "x = 0\nif (x != 0 && 10 / x > 1) then invest 10 else done",
      isDirtyDraft: true,
    });
    expect(shortCircuit.valid).toBe(true);
    expect(shortCircuit.runtimeError).toBeNull();
    expect(shortCircuit.steps.map((s) => s.action)).toEqual(["DONE"]);

    const prec = simulateTurnPreview({
      room,
      script: "a = !2 ^ 2\nb = 2 ^ !0\ninvest a + b\ndone",
      isDirtyDraft: true,
    });
    expect(prec.runtimeError).toBeNull();
    expect(prec.steps[0].amount).toBe(2); // 0 + 2

    const overflow = simulateTurnPreview({
      room,
      script: "x = abs(0 - 2147483647 - 1)\ndone",
      isDirtyDraft: true,
    });
    expect(overflow.runtimeError?.toLowerCase()).toContain("overflow");
  });

  it("simulates 1-budget UPBEAT fees, local tile state, and maxDeposit cap", () => {
    const room = makeRoom({
      config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6, maxDeposit: 150 },
    });
    const res = simulateTurnPreview({
      room,
      script: "move upright\ninvest 200\ncollect 50\nshoot upleft 10\ndone",
      isDirtyDraft: true,
    });
    expect(res.valid).toBe(true);
    expect(res.runtimeError).toBeNull();
    // start 1000 -> move (-1=999) -> invest 200 capped at 150 (-1-150=848) -> collect 50 (-1+50=897) -> shoot 10 (-1-10=886) -> done
    expect(res.startBudget).toBe(1000);
    expect(res.endBudget).toBe(886);
    expect(res.finalCoord).toEqual({ row: 2, col: 3 });
    expect(res.steps[1]).toMatchObject({ action: "INVEST", amount: 150, outcome: "EXECUTED" });
    expect(res.steps[2]).toMatchObject({ action: "COLLECT", amount: 50, outcome: "EXECUTED" });
    expect(res.steps[3]).toMatchObject({ action: "SHOOT", amount: 10, outcome: "EXECUTED" });
  });

  it("remains Fog-safe: canmove returns 1 on FOG, move records UNCONFIRMED_FOG, opponent ignores hidden", () => {
    const room = makeRoom();
    const fogTiles = room.tiles.map((t) =>
      t.row === 2 && t.col === 3
        ? { ...t, visibility: "FOG" as const, type: "HIDDEN" as const, ownerSeat: null, deposit: null }
        : t.visibility === "ENEMY"
          ? { ...t, visibility: "FOG" as const, type: "HIDDEN" as const, ownerSeat: null, deposit: null }
          : t
    );
    const fogRoom = makeRoom({ tiles: fogTiles });
    const res = simulateTurnPreview({
      room: fogRoom,
      script: "if (canmove upright && opponent == 0) then move upright else done",
      isDirtyDraft: true,
    });
    expect(res.steps[0]).toMatchObject({
      action: "MOVE",
      to: { row: 2, col: 3 },
      outcome: "UNCONFIRMED_FOG",
    });
  });

  it("handles INIT_PLANNING, active REVISION revCost deduction/insufficient, and NEXT_TURN_ESTIMATE interest", () => {
    const initRes = simulateTurnPreview({
      room: makeRoom({ phase: "INIT_PLANNING", realTurn: 0 }),
      script: "done",
      isDirtyDraft: true,
    });
    expect(initRes.estimateMode).toBe("INITIAL_TURN_1");
    expect(initRes.simulatedTurn).toBe(1);
    expect(initRes.revCostDeducted).toBe(0);

    const dirtyRev = simulateTurnPreview({
      room: makeRoom({
        phase: "REVISION",
        realTurn: 2,
        activeSeatIndex: 0,
        myPlan: "move up",
      }),
      script: "invest 10\ndone",
      isDirtyDraft: true,
    });
    expect(dirtyRev.estimateMode).toBe("CURRENT_REVISION_TURN");
    expect(dirtyRev.simulatedTurn).toBe(2);
    expect(dirtyRev.revCostDeducted).toBe(100);
    expect(dirtyRev.startBudget).toBe(900);
    expect(dirtyRev.endBudget).toBe(889);

    const brokeRev = simulateTurnPreview({
      room: makeRoom({
        phase: "REVISION",
        realTurn: 2,
        activeSeatIndex: 0,
        myPlan: "move up",
        players: [
          { ...makeRoom().players[0], budget: 50 },
          makeRoom().players[1],
        ],
      }),
      script: "invest 10\ndone",
      isDirtyDraft: true,
    });
    expect(brokeRev.revCostInsufficient).toBe(true);
    expect(brokeRev.steps).toEqual([]);

    const execRoom = makeRoom({
      phase: "EXECUTING",
      realTurn: 3,
      activeSeatIndex: 0,
      viewerSeat: 0,
    });
    const nextTurn = simulateTurnPreview({
      room: execRoom,
      script: "x = int\ninvest x\ndone",
      isDirtyDraft: false,
    });
    expect(nextTurn.estimateMode).toBe("NEXT_TURN_ESTIMATE");
    expect(nextTurn.simulatedTurn).toBe(4); // viewerSeat (0) <= activeSeatIndex (0) -> realTurn + 1
    // Turn-start interest raises deposit from 100 -> 113.86; then `int` at turn 4 is floor(5 * log10(113.86) * ln(4)) = 14
    expect(nextTurn.steps[0].amount).toBe(14);
  });

  it("evaluates random deterministically using randomSeedValue", () => {
    const res = simulateTurnPreview({
      room: makeRoom(),
      script: "invest random + 1\ndone",
      isDirtyDraft: true,
      randomSeedValue: 42,
    });
    expect(res.steps[0].amount).toBe(43);
  });

  it("resets crew to cityCenter in NEXT_TURN_ESTIMATE, truncates budget after fractional invest, and continues past 10000 while iterations", () => {
    // Important #2: NEXT_TURN_ESTIMATE starts at cityCenter (2, 2), not stale crew (0, 0)
    const movedRoom = makeRoom({
      phase: "EXECUTING",
      realTurn: 3,
      activeSeatIndex: 0,
      viewerSeat: 0,
      players: [
        {
          ...makeRoom().players[0],
          cityCenterRow: 2,
          cityCenterCol: 2,
          crewRow: 0,
          crewCol: 0,
        },
        makeRoom().players[1],
      ],
    });
    const resetRes = simulateTurnPreview({
      room: movedRoom,
      script: "invest 1\ndone",
      isDirtyDraft: false,
    });
    expect(resetRes.startCoord).toEqual({ row: 2, col: 2 });
    expect(resetRes.finalCoord).toEqual({ row: 2, col: 2 });

    // Important #3: fractional deposit after turn-start interest + maxDeposit cap must not make budget fractional
    const capRoom = makeRoom({
      phase: "EXECUTING",
      realTurn: 3,
      activeSeatIndex: 0,
      viewerSeat: 0,
      config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6, maxDeposit: 120, interestPct: 5 },
    });
    const capRes = simulateTurnPreview({
      room: capRoom,
      script: "invest 50\nx = budget + 1\ninvest x - budget\ndone",
      isDirtyDraft: false,
    });
    expect(capRes.runtimeError).toBeNull();
    expect(Number.isInteger(capRes.endBudget)).toBe(true);
    expect(Number.isInteger(capRes.steps[0].amount ?? 0)).toBe(true);

    // Important #4: 10,000 while iterations exits only the loop and runs subsequent statement
    const loopRoom = makeRoom({
      config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6, maxStatementsPerTurn: 25_000 },
    });
    const loopRes = simulateTurnPreview({
      room: loopRoom,
      script: "while (1) {}\ninvest 5\ndone",
      isDirtyDraft: true,
    });
    expect(loopRes.stepLimitReached).toBe(false);
    expect(loopRes.steps.map((s) => s.action)).toEqual(["INVEST", "DONE"]);
  });

  it("ignores writes to built-in variables, clamps randomSeedValue, sets revCostInsufficient runtimeError, and ends turn on lethal City Center shoot", () => {
    // Minor #1 & #4: built-in writes ignored; negative randomSeedValue clamped to 0
    const res = simulateTurnPreview({
      room: makeRoom(),
      script: "turn = 99\nuserVar = 5\ninvest random + userVar\ndone",
      isDirtyDraft: true,
      randomSeedValue: -10,
    });
    expect(res.finalVariables?.turn).toBeUndefined();
    expect(res.finalVariables?.userVar).toBe(5);
    expect(res.steps[0].amount).toBe(5); // clamped random(0) + 5

    // Minor #4: revCostInsufficient also populates runtimeError
    const brokeRev = simulateTurnPreview({
      room: makeRoom({
        phase: "REVISION",
        realTurn: 2,
        activeSeatIndex: 0,
        myPlan: "move up",
        players: [
          { ...makeRoom().players[0], budget: 50 },
          makeRoom().players[1],
        ],
      }),
      script: "invest 10\ndone",
      isDirtyDraft: true,
    });
    expect(brokeRev.revCostInsufficient).toBe(true);
    expect(brokeRev.runtimeError).toMatch(/revision cost/i);

    // Minor #5: lethal shoot on enemy City Center (1, 2) ends turn and skips trailing invest
    const shootKill = simulateTurnPreview({
      room: makeRoom(),
      script: "shoot up 100\ninvest 50\ndone",
      isDirtyDraft: true,
    });
    expect(shootKill.steps.map((s) => s.action)).toEqual(["SHOOT"]);
  });

  it("treats OBSTACLE as impassable for canmove, move, and shoot", () => {
    const room = makeRoom();
    // From (2, 2) even col, upright steps to (2, 3)
    const obstacleIdx = room.tiles.findIndex((t) => t.row === 2 && t.col === 3);
    room.tiles[obstacleIdx] = {
      ...room.tiles[obstacleIdx],
      visibility: "FOG",
      type: "HIDDEN",
      terrain: "OBSTACLE",
    };

    const res = simulateTurnPreview({
      room,
      script: "canGo = canmove upright\nmove upright\nshoot upright 25\ndone",
      isDirtyDraft: true,
    });
    expect(res.finalVariables?.canGo).toBe(0);
    expect(res.finalCoord).toEqual({ row: 2, col: 2 });
    expect(res.steps[0].outcome).toBe("BLOCKED");
    expect(res.steps[0].note).toMatch(/obstacle/i);
    expect(res.steps[1].outcome).toBe("EXECUTED");
    expect(res.steps[1].note).toMatch(/Shot obstacle at \(2, 3\)/i);
    expect(res.endBudget).toBe(1000 - 1 - 1 - 25);
  });

  it("doubles interest rate on GOLD_VEIN tiles in NEXT_TURN_ESTIMATE", () => {
    const normalRoom = makeRoom({
      phase: "EXECUTING",
      realTurn: 4,
      activeSeatIndex: 1,
    });
    const goldRoom = makeRoom({
      phase: "EXECUTING",
      realTurn: 4,
      activeSeatIndex: 1,
    });
    const goldIdx = goldRoom.tiles.findIndex((t) => t.row === 2 && t.col === 2);
    goldRoom.tiles[goldIdx] = {
      ...goldRoom.tiles[goldIdx],
      terrain: "GOLD_VEIN",
    };

    const normalRes = simulateTurnPreview({
      room: normalRoom,
      script: "rate = int\ncollect deposit\ndone",
      isDirtyDraft: true,
    });
    const goldRes = simulateTurnPreview({
      room: goldRoom,
      script: "rate = int\ncollect deposit\ndone",
      isDirtyDraft: true,
    });
    expect(goldRes.finalVariables?.rate).toBeGreaterThan(
      normalRes.finalVariables?.rate ?? 0
    );
    expect((goldRes.steps[0].amount ?? 0) - 100).toBeGreaterThan(
      (normalRes.steps[0].amount ?? 0) - 100
    );
  });

  it("emits a DONE step on stepLimitReached and bounds total statements across action segments", () => {
    const infRoom = makeRoom({
      config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6, maxStatementsPerTurn: 100 },
    });
    const infRes = simulateTurnPreview({
      room: infRoom,
      script: "x = 0\nwhile (1) {\n  x = x + 1\n}",
      isDirtyDraft: true,
    });
    expect(infRes.stepLimitReached).toBe(true);
    expect(infRes.steps.at(-1)?.action).toBe("DONE");

    const heavyRoom = makeRoom({
      config: {
        ...DEFAULT_GAME_CONFIG,
        rows: 6,
        cols: 6,
        maxStatementsPerTurn: 20,
        maxActionsPerTurn: 0,
      },
    });
    const heavyRes = simulateTurnPreview({
      room: heavyRoom,
      script: "i = 0\nwhile (i < 100) {\n  a = a + 1\n  b = b + 1\n  c = c + 1\n  invest 1\n  i = i + 1\n}",
      isDirtyDraft: true,
    });
    expect(heavyRes.stepLimitReached).toBe(true);
    expect(heavyRes.steps.at(-1)?.action).toBe("DONE");
  });

  it("enforces maxActionsPerTurn and supports unlimited (0)", () => {
    const cappedRoom = makeRoom({
      config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6, maxActionsPerTurn: 3 },
    });
    const cappedRes = simulateTurnPreview({
      room: cappedRoom,
      script: "i = 0\nwhile (i < 10) {\n  invest 1\n  i = i + 1\n}\ndone",
      isDirtyDraft: true,
    });
    expect(cappedRes.runtimeError).toBeNull();
    expect(cappedRes.stepLimitReached).toBe(false);
    expect(cappedRes.steps.map((s) => s.action)).toEqual([
      "INVEST",
      "INVEST",
      "INVEST",
      "DONE",
    ]);
    expect(cappedRes.steps.at(-1)?.note).toContain("Turn action limit reached (3)");

    const unlimitedRoom = makeRoom({
      config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6, maxActionsPerTurn: 0 },
    });
    const unlimitedRes = simulateTurnPreview({
      room: unlimitedRoom,
      script: "i = 0\nwhile (i < 5) {\n  invest 1\n  i = i + 1\n}\ndone",
      isDirtyDraft: true,
    });
    expect(unlimitedRes.runtimeError).toBeNull();
    expect(unlimitedRes.steps.filter((s) => s.action === "INVEST")).toHaveLength(5);
    expect(unlimitedRes.steps.at(-1)?.action).toBe("DONE");
  });

  it("simulates HexScript v2 optional else, unary minus, dynamic directions, info vars, and max 10 logs/turn", () => {
    const res = simulateTurnPreview({
      room: makeRoom(),
      script: [
        "d = 4",
        "neg = -5",
        "if (canmove(d)) then move(d)",
        "log terrain",
        "log owner",
        "log centerdeposit",
        "log ownedcount",
        "move(9)",
        "i = 0",
        "while (i < 12) {",
        "  log i",
        "  i = i + 1",
        "}",
        "done",
      ].join("\n"),
      isDirtyDraft: true,
    });
    expect(res.runtimeError).toBeNull();
    expect(res.finalCoord).toEqual({ row: 3, col: 2 });
    expect(res.finalVariables?.neg).toBe(-5);
    expect(res.steps.filter((s) => s.action === "MOVE")).toHaveLength(1);
    const logSteps = res.steps.filter((s) => s.action === "LOG");
    expect(logSteps).toHaveLength(10);
    expect(logSteps[0].amount).toBe(0); // NORMAL terrain
    expect(logSteps[1].amount).toBe(0); // unowned after moving up
    expect(logSteps[2].amount).toBe(100); // centerdeposit
    expect(logSteps[3].amount).toBe(1); // ownedcount
  });

  it("stops opponent and nearby rays at OBSTACLE when fogOfWar is active", () => {
    const room = makeRoom({
      config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6, fogOfWar: true },
    });
    const tiles = room.tiles.map((t) => {
      if (t.row === 1 && t.col === 2) {
        return { ...t, visibility: "NEUTRAL" as const, ownerSeat: null, type: "NEUTRAL" as const, deposit: 0, terrain: "OBSTACLE" as const };
      }
      if (t.row === 0 && t.col === 2) {
        return { ...t, visibility: "ENEMY" as const, ownerSeat: 1, type: "CITY_CENTER" as const, deposit: 100 };
      }
      return t;
    });
    const res = simulateTurnPreview({
      room: { ...room, tiles },
      script: "opp = opponent\nnb = nearby up\ndone",
      isDirtyDraft: true,
    });
    expect(res.finalVariables?.opp).toBe(0);
    expect(res.finalVariables?.nb).toBe(0);

    // When fogOfWar is false, obstacle does not block radar rays (matches GameEngine)
    const openRes = simulateTurnPreview({
      room: { ...room, config: { ...room.config, fogOfWar: false }, tiles },
      script: "opp = opponent\nnb = nearby up\ndone",
      isDirtyDraft: true,
    });
    expect(openRes.finalVariables?.opp).toBe(21);
    expect(openRes.finalVariables?.nb).toBe(202);
  });

  it("uses Math.floor(maxDeposit - deposit) for INVEST, bounds invalid dynamic direction loops, and meters sensors", () => {
    const room = makeRoom();
    const tiles = room.tiles.map((t) =>
      t.row === 2 && t.col === 2 ? { ...t, deposit: 998.4 } : t
    );
    const res = simulateTurnPreview({
      room: { ...room, config: { ...room.config, maxDeposit: 1000 }, tiles },
      script: "invest 10\ndone",
      isDirtyDraft: true,
    });
    expect(res.steps[0].note).toBe("Invest 1 at (2, 2)");
    expect(res.endBudget).toBe(room.players[0].budget! - 2); // 1 fee + 1 invest

    // Invalid dynamic direction loop must terminate at statement limit instead of resetting counter
    const loopRes = simulateTurnPreview({
      room: { ...room, config: { ...room.config, maxStatementsPerTurn: 10 } },
      script: "while (1) move(0)\ndone",
      isDirtyDraft: true,
    });
    expect(loopRes.stepLimitReached).toBe(true);

    // Excessive sensor evaluations trip SimEvalError
    const sensorChain = Array.from({ length: 60 }, () => "opponent").join(" + ");
    const sensorRes = simulateTurnPreview({
      room,
      script: `i = 0\nwhile (i < 1000) {\n x = ${sensorChain}\n i = i + 1\n}\ndone`,
      isDirtyDraft: true,
    });
    expect(sensorRes.runtimeError).toMatch(/Sensor evaluation limit exceeded/i);
  });

  it("meters expression evaluations, checks MAX_WHILE_ITERATIONS before step limit, and meters empty blocks", () => {
    const room = makeRoom({
      config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6, maxStatementsPerTurn: 10_000 },
    });
    // while (1) {} at maxStatementsPerTurn=10,000 hits MAX_WHILE_ITERATIONS cleanly without stepLimitReached
    const whileRes = simulateTurnPreview({
      room,
      script: "i = 0\nwhile (1) i = i + 1\ndone",
      isDirtyDraft: true,
    });
    // i = i + 1 counts as 2 statements/iter, so test empty condition loop with 10_000 limit:
    const emptyWhile = simulateTurnPreview({
      room: makeRoom({
        config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6, maxStatementsPerTurn: 20_001 },
      }),
      script: "while (1) {}\ndone",
      isDirtyDraft: true,
    });
    expect(emptyWhile.stepLimitReached).toBe(false);
    expect(whileRes.runtimeError).toBeNull();

    // Dense expression loop exceeds 50,000 expression evals (matching PlanExecutor.java)
    const arithChain = Array.from({ length: 101 }, () => "1").join(" + ");
    const exprRes = simulateTurnPreview({
      room: makeRoom({
        config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6, maxStatementsPerTurn: 25_000 },
      }),
      script: `i = 0\nwhile (i < 600) {\n x = ${arithChain}\n i = i + 1\n}\ndone`,
      isDirtyDraft: true,
    });
    expect(exprRes.runtimeError).toMatch(/Expression evaluation limit exceeded \(max 50000\)/i);

    // Dense sensor loop exceeds 5,000 sensor evals per action (matching PlanExecutor.java)
    const sensorRes = simulateTurnPreview({
      room: makeRoom({
        config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6, maxStatementsPerTurn: 25_000 },
      }),
      script: "i = 0\nwhile (i < 5100) {\n x = ownedcount\n i = i + 1\n}\ndone",
      isDirtyDraft: true,
    });
    expect(sensorRes.runtimeError).toMatch(/Sensor evaluation limit exceeded \(max 5000\)/i);
  });

  it("uses Math.floor(maxDeposit - deposit) for fractional deposits matching GameEngine", () => {
    const base = makeRoom({
      config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6, maxDeposit: 1000, interestPct: 5 },
      realTurn: 1,
    });
    const fractionalTiles = base.tiles.map((t) =>
      t.row === 2 && t.col === 2 ? { ...t, deposit: 999.7 } : t
    );
    const res = simulateTurnPreview({
      room: { ...base, tiles: fractionalTiles },
      script: "invest 10\ndone",
      isDirtyDraft: true,
    });
    expect(res.steps[0].outcome).toBe("SKIPPED");
    expect(res.steps[0].amount).toBe(0);
    expect(res.endBudget).toBe(base.players[0].budget! - 1); // 1-budget fee only
  });

  it("steps random deterministically within 0..998 and meters empty {} blocks against statement limit", () => {
    const base = makeRoom({
      config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6, maxStatementsPerTurn: 10 },
      realTurn: 1,
    });
    const randRes = simulateTurnPreview({
      room: base,
      script: "a = random\nb = random\nc = random\ndone",
      isDirtyDraft: true,
      randomSeedValue: 42,
    });
    expect(randRes.finalVariables?.a).toBe(42);
    expect(randRes.finalVariables?.b).not.toBe(42);
    expect(randRes.finalVariables?.c).not.toBe(randRes.finalVariables?.b);
    for (const v of [randRes.finalVariables?.a, randRes.finalVariables?.b, randRes.finalVariables?.c]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(999);
    }

    const outOfRangeSeed = simulateTurnPreview({
      room: base,
      script: "a = random\ndone",
      isDirtyDraft: true,
      randomSeedValue: 1500,
    });
    expect(outOfRangeSeed.finalVariables?.a).toBeLessThan(999);

    const emptyBlockRes = simulateTurnPreview({
      room: makeRoom({
        config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6, maxStatementsPerTurn: 14 },
        realTurn: 1,
      }),
      script: "i = 0\nwhile (i < 4) {\n  i = i + 1\n  if (1) then { }\n}\ndone",
      isDirtyDraft: true,
    });
    // 1 (i=0) + 5 (while checks) + 4 (i=i+1) + 4 (if) + 1 (done) = 15 > 14
    expect(emptyBlockRes.stepLimitReached).toBe(true);
  });

  it("does not optimistically credit +500 Ruin bounty on FOG tiles", () => {
    const base = makeRoom({
      config: { ...DEFAULT_GAME_CONFIG, rows: 6, cols: 6, fogOfWar: true },
      realTurn: 1,
    });
    const tiles = base.tiles.map((t) =>
      t.row === 1 && t.col === 2 ? { ...t, visibility: "FOG" as const, terrain: "RUIN" as const } : t
    );
    const res = simulateTurnPreview({
      room: { ...base, tiles },
      script: "move up\ndone",
      isDirtyDraft: true,
    });
    expect(res.endBudget).toBe(base.players[0].budget! - 1);
    expect(res.steps[0].note).toContain("unconfirmed FOG Ruin");
  });
});
