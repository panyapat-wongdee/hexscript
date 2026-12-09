import { HEX_DIRECTIONS, hexShortestDistance, stepHexCoord, type HexCoord } from "@/lib/hexGeometry";
import { parseHexScript } from "@/lib/hexscriptValidator";
import type { PuzzleEvaluationState, PuzzleMission } from "@/lib/puzzles";
import {
  computeInterestRate,
  stepHexScriptStatements,
  type SimStep,
  type SimTile,
  type TurnExecutionContext,
} from "@/lib/turnSimulator";
import type {
  PlayerSummaryView,
  RoomViewResponse,
  TileView,
  TurnEventView,
  TurnPhase,
} from "@/types/hexscript";

export type PuzzleOutcome = "IN_PROGRESS" | "VICTORY" | "FAILED";

export interface PuzzleSeatRuntime {
  seatIndex: number;
  displayName: string;
  bot: boolean;
  budget: number;
  centerCoord: HexCoord;
  crewCoord: HexCoord;
  defeated: boolean;
  variables: Map<string, number>;
  planSource: string;
}

export interface PuzzleSession {
  mission: PuzzleMission;
  phase: TurnPhase;
  realTurn: number;
  totalTurn: number;
  activeSeatIndex: number;
  outcome: PuzzleOutcome;
  failureReason: string | null;
  runtimeError: string | null;
  stepLimitReached: boolean;
  currentExecutingLine: number | null;
  blockedByObstacleCount: number;
  tiles: Map<string, SimTile>;
  seats: PuzzleSeatRuntime[];
  events: TurnEventView[];
  generator: Generator<SimStep, void, void> | null;
  execCtx: TurnExecutionContext | null;
  seqCounter: number;
}

function keyOf(row: number, col: number): string {
  return `${row},${col}`;
}

function cloneTiles(tiles: Map<string, SimTile>): Map<string, SimTile> {
  const copy = new Map<string, SimTile>();
  for (const [k, v] of tiles.entries()) {
    copy.set(k, { ...v });
  }
  return copy;
}

function cloneSeats(seats: PuzzleSeatRuntime[]): PuzzleSeatRuntime[] {
  return seats.map((s) => ({
    ...s,
    centerCoord: { ...s.centerCoord },
    crewCoord: { ...s.crewCoord },
    variables: new Map(s.variables),
  }));
}

function buildEvaluationState(session: PuzzleSession): PuzzleEvaluationState {
  return {
    realTurn: session.realTurn,
    seats: session.seats.map((s) => ({
      seatIndex: s.seatIndex,
      budget: s.budget,
      defeated: s.defeated,
    })),
    tiles: Array.from(session.tiles.values()).map((t) => ({
      row: t.row,
      col: t.col,
      ownerSeat: t.ownerSeat,
      deposit: t.deposit,
      isCityCenter: t.isCityCenter,
      terrain: t.terrain,
    })),
    blockedByObstacleCount: session.blockedByObstacleCount,
  };
}

function beginTurn(session: PuzzleSession, seatIndex: number): PuzzleSession {
  const tiles = cloneTiles(session.tiles);
  const seats = cloneSeats(session.seats);
  const nextTotalTurn = session.totalTurn + 1;
  const nextRealTurn =
    seatIndex === 0 ? session.realTurn + 1 : session.realTurn;

  if (seatIndex === 0 && nextRealTurn > session.mission.maxTurns) {
    return {
      ...session,
      phase: "GAME_OVER",
      outcome: "FAILED",
      failureReason: `Turn limit (${session.mission.maxTurns}) reached`,
      currentExecutingLine: null,
      generator: null,
      execCtx: null,
    };
  }

  const activeSeat = seats[seatIndex];
  for (const tile of tiles.values()) {
    if (
      tile.ownerSeat === seatIndex &&
      tile.deposit >= 1 &&
      tile.deposit < session.mission.maxDeposit
    ) {
      const rate = computeInterestRate(
        tile.deposit,
        session.mission.interestPct,
        nextRealTurn,
        tile.terrain
      );
      const profit = (tile.deposit * rate) / 100;
      if (Number.isFinite(profit) && profit > 0) {
        tile.deposit = Math.min(session.mission.maxDeposit, tile.deposit + profit);
      }
    }
  }
  activeSeat.crewCoord = { ...activeSeat.centerCoord };

  const program = parseHexScript(activeSeat.planSource);
  const execCtx: TurnExecutionContext = {
    rows: session.mission.rows,
    cols: session.mission.cols,
    seatIndex,
    turn: nextRealTurn,
    maxDeposit: session.mission.maxDeposit,
    interestPct: session.mission.interestPct,
    maxStatementsPerTurn: 10_000,
    maxActionsPerTurn: 0,
    tileMap: tiles,
    crewCoord: { ...activeSeat.crewCoord },
    centerCoord: { ...activeSeat.centerCoord },
    budget: activeSeat.budget,
    variables: activeSeat.variables,
    randomSeed: ((nextTotalTurn * 131 + seatIndex) % 999 + 999) % 999,
    fogSafePreview: false,
    fogOfWar: Boolean(session.mission.fogOfWar),
    defeatedSeats: new Set<number>(),
    steps: [],
    executedStatements: 0,
    stepLimitReached: false,
    turnEnded: false,
    runtimeError: null,
  };

  const seqCounter = session.seqCounter + 1;
  const events: TurnEventView[] = [
    ...session.events,
    {
      turn: nextRealTurn,
      seatIndex,
      type: "TURN_START",
      message: `Turn ${nextRealTurn} started for ${activeSeat.displayName}`,
      row: null,
      col: null,
      redacted: false,
      seq: seqCounter,
    },
  ];

  return {
    ...session,
    phase: "EXECUTING",
    realTurn: nextRealTurn,
    totalTurn: nextTotalTurn,
    activeSeatIndex: seatIndex,
    currentExecutingLine: null,
    tiles,
    seats,
    events,
    generator: stepHexScriptStatements(program.statements, execCtx),
    execCtx,
    seqCounter,
  };
}

export function createPuzzleSession(mission: PuzzleMission): PuzzleSession {
  const tiles = new Map<string, SimTile>();
  for (let r = 0; r < mission.rows; r++) {
    for (let c = 0; c < mission.cols; c++) {
      tiles.set(keyOf(r, c), {
        row: r,
        col: c,
        visibility: "NEUTRAL",
        ownerSeat: null,
        isCityCenter: false,
        deposit: 0,
        terrain: "NORMAL",
        initialTerrain: "NORMAL",
      });
    }
  }
  for (const spec of mission.specialTiles) {
    const tile = tiles.get(keyOf(spec.row, spec.col));
    if (tile) {
      tile.terrain = spec.terrain;
      tile.initialTerrain = spec.terrain;
    }
  }

  const seats: PuzzleSeatRuntime[] = [
    {
      seatIndex: 0,
      displayName: "You",
      bot: false,
      budget: mission.initBudget,
      centerCoord: { ...mission.seat0Spawn },
      crewCoord: { ...mission.seat0Spawn },
      defeated: false,
      variables: new Map<string, number>(),
      planSource: mission.solutionOutline,
    },
  ];

  const center0 = tiles.get(keyOf(mission.seat0Spawn.row, mission.seat0Spawn.col));
  if (center0) {
    center0.ownerSeat = 0;
    center0.isCityCenter = true;
    center0.deposit = mission.initCenterDeposit;
    center0.visibility = "OWNED";
  }

  if (mission.seat1Spawn) {
    seats.push({
      seatIndex: 1,
      displayName: "Target Bot",
      bot: true,
      budget: mission.seat1Budget ?? mission.initBudget,
      centerCoord: { ...mission.seat1Spawn },
      crewCoord: { ...mission.seat1Spawn },
      defeated: false,
      variables: new Map<string, number>(),
      planSource: mission.botPlan ?? "done",
    });
    const center1 = tiles.get(
      keyOf(mission.seat1Spawn.row, mission.seat1Spawn.col)
    );
    if (center1) {
      center1.ownerSeat = 1;
      center1.isCityCenter = true;
      center1.deposit = mission.seat1CenterDeposit ?? 100;
      center1.visibility = "ENEMY";
    }
  }

  return {
    mission,
    phase: "INIT_PLANNING",
    realTurn: 0,
    totalTurn: 0,
    activeSeatIndex: 0,
    outcome: "IN_PROGRESS",
    failureReason: null,
    runtimeError: null,
    stepLimitReached: false,
    currentExecutingLine: null,
    blockedByObstacleCount: 0,
    tiles,
    seats,
    events: [],
    generator: null,
    execCtx: null,
    seqCounter: 0,
  };
}

export function submitPuzzlePlan(
  session: PuzzleSession,
  script: string
): PuzzleSession {
  try {
    parseHexScript(script);
  } catch (err) {
    return {
      ...session,
      phase: "GAME_OVER",
      outcome: "FAILED",
      runtimeError: err instanceof Error ? err.message : "Syntax error",
      failureReason: err instanceof Error ? err.message : "Syntax error",
    };
  }

  const seats = cloneSeats(session.seats);
  seats[0].planSource = script;

  return beginTurn(
    {
      ...session,
      seats,
      runtimeError: null,
      stepLimitReached: false,
      failureReason: null,
      outcome: "IN_PROGRESS",
    },
    0
  );
}

export function stepPuzzleExecution(session: PuzzleSession): PuzzleSession {
  if (
    session.outcome !== "IN_PROGRESS" ||
    !session.generator ||
    !session.execCtx
  ) {
    return session;
  }

  const next = session.generator.next();
  const ctx = session.execCtx;
  const seats = cloneSeats(session.seats);
  const activeSeat = seats[session.activeSeatIndex];
  activeSeat.budget = Math.trunc(ctx.budget);
  activeSeat.crewCoord = { ...ctx.crewCoord };
  activeSeat.centerCoord = { ...ctx.centerCoord };
  activeSeat.variables = new Map(ctx.variables);
  for (const defeatedSeat of ctx.defeatedSeats) {
    if (seats[defeatedSeat]) {
      seats[defeatedSeat].defeated = true;
    }
  }

  let seqCounter = session.seqCounter;
  const events = [...session.events];
  let blockedByObstacleCount = session.blockedByObstacleCount;
  let currentExecutingLine = session.currentExecutingLine;

  if (!next.done && next.value) {
    seqCounter += 1;
    if (session.activeSeatIndex === 0) {
      currentExecutingLine = next.value.line;
      if (/blocked by obstacle/i.test(next.value.note)) {
        blockedByObstacleCount += 1;
      }
    } else {
      currentExecutingLine = null;
    }
    events.push({
      turn: session.realTurn,
      seatIndex: session.activeSeatIndex,
      type: next.value.action,
      message: next.value.note,
      row: next.value.to.row,
      col: next.value.to.col,
      redacted: false,
      seq: seqCounter,
    });
  }

  const updated: PuzzleSession = {
    ...session,
    seats,
    events,
    seqCounter,
    blockedByObstacleCount,
    currentExecutingLine,
    runtimeError: ctx.runtimeError,
    stepLimitReached: ctx.stepLimitReached,
  };

  if (ctx.runtimeError || ctx.stepLimitReached) {
    return {
      ...updated,
      phase: "GAME_OVER",
      outcome: "FAILED",
      failureReason:
        ctx.runtimeError ?? "Turn statement limit reached (infinite loop guard)",
      generator: null,
      execCtx: null,
    };
  }

  const evalState = buildEvaluationState(updated);
  if (session.mission.checkVictory(evalState)) {
    return {
      ...updated,
      phase: "GAME_OVER",
      outcome: "VICTORY",
      failureReason: null,
      currentExecutingLine: null,
      generator: null,
      execCtx: null,
    };
  }

  const missionFailure = session.mission.checkFailure?.(evalState);
  if (missionFailure) {
    return {
      ...updated,
      phase: "GAME_OVER",
      outcome: "FAILED",
      failureReason: missionFailure,
      currentExecutingLine: null,
      generator: null,
      execCtx: null,
    };
  }

  if (seats[0].defeated) {
    return {
      ...updated,
      phase: "GAME_OVER",
      outcome: "FAILED",
      failureReason: "Your City Center was destroyed",
      currentExecutingLine: null,
      generator: null,
      execCtx: null,
    };
  }

  if (next.done || ctx.turnEnded) {
    const hasAliveBot = seats.length > 1 && !seats[1].defeated;
    const nextSeat = hasAliveBot && session.activeSeatIndex === 0 ? 1 : 0;
    return beginTurn(updated, nextSeat);
  }

  return updated;
}

export function runPuzzleToCompletion(
  session: PuzzleSession,
  script?: string,
  maxTotalSteps = 20_000
): PuzzleSession {
  let cur =
    script !== undefined ? submitPuzzlePlan(session, script) : session;
  let guard = 0;
  while (cur.outcome === "IN_PROGRESS" && guard < maxTotalSteps) {
    cur = stepPuzzleExecution(cur);
    guard++;
  }
  if (cur.outcome === "IN_PROGRESS") {
    return {
      ...cur,
      phase: "GAME_OVER",
      outcome: "FAILED",
      failureReason: "Execution guard exceeded",
    };
  }
  return cur;
}

function neighborsOf(rows: number, cols: number, row: number, col: number): HexCoord[] {
  const result: HexCoord[] = [];
  for (const dir of HEX_DIRECTIONS) {
    const next = stepHexCoord(rows, cols, row, col, dir);
    if (next) result.push(next);
  }
  return result;
}

function computeVisionSet(session: PuzzleSession): Set<string> {
  const vision = new Set<string>();
  const { rows, cols } = session.mission;

  for (const tile of session.tiles.values()) {
    if (tile.ownerSeat === 0) {
      vision.add(keyOf(tile.row, tile.col));
      for (const n of neighborsOf(rows, cols, tile.row, tile.col)) {
        vision.add(keyOf(n.row, n.col));
      }
      if (tile.terrain === "WATCHTOWER") {
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            if (hexShortestDistance(rows, cols, tile.row, tile.col, r, c) <= 3) {
              vision.add(keyOf(r, c));
            }
          }
        }
      }
    }
  }
  const seat0 = session.seats[0];
  if (seat0 && !seat0.defeated) {
    vision.add(keyOf(seat0.crewCoord.row, seat0.crewCoord.col));
    for (const n of neighborsOf(
      rows,
      cols,
      seat0.crewCoord.row,
      seat0.crewCoord.col
    )) {
      vision.add(keyOf(n.row, n.col));
    }
  }
  return vision;
}

export function toRoomViewResponse(session: PuzzleSession): RoomViewResponse {
  const fog = session.mission.fogOfWar;
  const vision = fog ? computeVisionSet(session) : new Set<string>();

  const tiles: TileView[] = [];
  for (let r = 0; r < session.mission.rows; r++) {
    for (let c = 0; c < session.mission.cols; c++) {
      const tile = session.tiles.get(keyOf(r, c))!;
      if (!fog) {
        const visibility =
          tile.ownerSeat === 0
            ? "OWNED"
            : tile.ownerSeat !== null
              ? "ENEMY"
              : "NEUTRAL";
        tiles.push({
          row: r,
          col: c,
          visibility,
          ownerSeat: tile.ownerSeat,
          type: tile.isCityCenter
            ? "CITY_CENTER"
            : tile.ownerSeat !== null
              ? "TERRITORY"
              : "NEUTRAL",
          deposit: Math.trunc(tile.deposit),
          terrain: tile.terrain,
        });
      } else if (tile.ownerSeat === 0) {
        tiles.push({
          row: r,
          col: c,
          visibility: "OWNED",
          ownerSeat: 0,
          type: tile.isCityCenter ? "CITY_CENTER" : "TERRITORY",
          deposit: Math.trunc(tile.deposit),
          terrain: tile.terrain,
        });
      } else if (vision.has(keyOf(r, c))) {
        tiles.push({
          row: r,
          col: c,
          visibility: "SCOUTED",
          ownerSeat: tile.ownerSeat,
          type: tile.isCityCenter
            ? "CITY_CENTER"
            : tile.ownerSeat !== null
              ? "TERRITORY"
              : "NEUTRAL",
          deposit: Math.trunc(tile.deposit),
          terrain: tile.terrain,
        });
      } else {
        tiles.push({
          row: r,
          col: c,
          visibility: "FOG",
          ownerSeat: null,
          type: "HIDDEN",
          deposit: null,
          terrain: tile.initialTerrain ?? tile.terrain,
        });
      }
    }
  }

  const players: PlayerSummaryView[] = session.seats.map((seat) => {
    const ownedCount = Array.from(session.tiles.values()).filter(
      (t) => t.ownerSeat === seat.seatIndex
    ).length;
    const unrestricted = !fog || seat.seatIndex === 0;
    const showCenter =
      unrestricted || vision.has(keyOf(seat.centerCoord.row, seat.centerCoord.col));
    const showCrew =
      unrestricted || vision.has(keyOf(seat.crewCoord.row, seat.crewCoord.col));

    return {
      seatIndex: seat.seatIndex,
      displayName: seat.displayName,
      bot: seat.bot,
      botDifficulty: seat.bot ? "NORMAL" : null,
      joined: true,
      submittedInitialPlan: session.phase !== "INIT_PLANNING",
      autoPlay: false,
      defeated: seat.defeated,
      budget: unrestricted ? seat.budget : null,
      ownedRegionCount: unrestricted ? ownedCount : null,
      cityCenterRow: showCenter ? seat.centerCoord.row : null,
      cityCenterCol: showCenter ? seat.centerCoord.col : null,
      crewRow: showCrew ? seat.crewCoord.row : null,
      crewCol: showCrew ? seat.crewCoord.col : null,
    };
  });

  const recentEvents = session.events.slice(-60).map((ev) => {
    if (
      fog &&
      ev.seatIndex !== 0 &&
      ev.type !== "TURN_START" &&
      ev.type !== "DONE" &&
      (ev.row === null || ev.col === null || !vision.has(keyOf(ev.row, ev.col)))
    ) {
      return {
        ...ev,
        message: "Opponent performed an action in fog of war",
        row: null,
        col: null,
        redacted: true,
      };
    }
    return ev;
  });

  return {
    roomId: session.mission.id,
    mode: "ONE_PLAYER_BOT",
    phase: session.phase,
    viewerSeat: 0,
    realTurn: session.realTurn,
    totalTurn: session.totalTurn,
    activeSeatIndex: session.activeSeatIndex,
    winnerSeat:
      session.outcome === "VICTORY"
        ? 0
        : session.outcome === "FAILED" && session.seats.length > 1
          ? 1
          : null,
    paused: false,
    speed: "X1",
    unlimitedTimers: true,
    phaseDeadlineEpochMs: null,
    rows: session.mission.rows,
    cols: session.mission.cols,
    config: {
      rows: session.mission.rows,
      cols: session.mission.cols,
      initPlanSeconds: 300,
      planRevSeconds: 1800,
      initBudget: session.mission.initBudget,
      initCenterDeposit: session.mission.initCenterDeposit,
      revCost: 0,
      maxDeposit: session.mission.maxDeposit,
      interestPct: session.mission.interestPct,
      unlimitedTimers: true,
      maxStatementsPerTurn: 10_000,
      maxActionsPerTurn: 0,
      maxTurns: session.mission.maxTurns,
      enableTerrain: session.mission.specialTiles.length > 0,
      fogOfWar: session.mission.fogOfWar,
    },
    myPlan: session.seats[0]?.planSource ?? "done",
    players,
    tiles,
    recentEvents,
    myVariables: Object.fromEntries(session.seats[0]?.variables ?? []),
    currentExecutingLine:
      session.activeSeatIndex === 0 ? session.currentExecutingLine : null,
    stateSeq: session.seqCounter,
  };
}
