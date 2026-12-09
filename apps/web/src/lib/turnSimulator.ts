import {
  stepHexCoord,
  hexShortestDistance,
  type HexCoord,
  type HexDirection,
} from "@/lib/hexGeometry";
import {
  HexSyntaxError,
  parseHexScript,
  type HexExpr,
  type HexStatement,
} from "@/lib/hexscriptValidator";
import type {
  RoomViewResponse,
  SyntaxDiagnostic,
  TileTerrain,
  TileView,
  TileVisibility,
} from "@/types/hexscript";

export type SimStepOutcome =
  | "EXECUTED"
  | "SKIPPED"
  | "BLOCKED"
  | "INSUFFICIENT_BUDGET"
  | "UNCONFIRMED_FOG";

export type SimEstimateMode =
  | "INITIAL_TURN_1"
  | "CURRENT_REVISION_TURN"
  | "NEXT_TURN_ESTIMATE";

export interface SimStep {
  index: number;
  line: number;
  action: "MOVE" | "INVEST" | "COLLECT" | "SHOOT" | "RELOCATE" | "LOG" | "DONE";
  direction?: HexDirection;
  amount?: number;
  from: HexCoord;
  to: HexCoord;
  budgetAfter: number;
  outcome: SimStepOutcome;
  note: string;
}

export interface TurnSimulationResult {
  valid: boolean;
  diagnostics: SyntaxDiagnostic[];
  runtimeError: string | null;
  estimateMode: SimEstimateMode;
  simulatedTurn: number;
  revCostDeducted: number;
  revCostInsufficient: boolean;
  startCoord: HexCoord;
  finalCoord: HexCoord;
  startBudget: number;
  endBudget: number;
  stepLimitReached: boolean;
  steps: SimStep[];
  finalVariables?: Record<string, number>;
}

export interface SimulateTurnOptions {
  room: RoomViewResponse;
  script: string;
  isDirtyDraft?: boolean;
  randomSeedValue?: number;
}

export interface SimTile {
  row: number;
  col: number;
  visibility: TileVisibility;
  ownerSeat: number | null;
  isCityCenter: boolean;
  deposit: number;
  terrain: TileTerrain;
  initialTerrain?: TileTerrain;
}

export interface TurnExecutionContext {
  rows: number;
  cols: number;
  seatIndex: number;
  turn: number;
  maxDeposit: number;
  interestPct: number;
  maxStatementsPerTurn: number;
  maxActionsPerTurn?: number;
  tileMap: Map<string, SimTile>;
  crewCoord: HexCoord;
  centerCoord: HexCoord;
  budget: number;
  variables: Map<string, number>;
  randomSeed: number;
  randomCalls?: number;
  randomState?: number;
  fogSafePreview: boolean;
  fogOfWar?: boolean;
  defeatedSeats: Set<number>;
  steps: SimStep[];
  executedStatements: number;
  stepLimitReached: boolean;
  turnEnded: boolean;
  runtimeError: string | null;
}

export function resolveTileTerrain(
  tile?: Pick<TileView, "terrain"> | null
): TileTerrain {
  return tile?.terrain ?? "NORMAL";
}

class SimEvalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimEvalError";
  }
}

export const RANDOM_BOUND = 999;
const INT32_MIN = -2_147_483_648;
const INT32_MAX = 2_147_483_647;
const MAX_WHILE_ITERATIONS = 10_000;

function nextSimRandom(ctx: TurnExecutionContext): number {
  const calls = ctx.randomCalls ?? 0;
  ctx.randomCalls = calls + 1;
  if (calls === 0) {
    const first = ((Math.trunc(ctx.randomSeed) % RANDOM_BOUND) + RANDOM_BOUND) % RANDOM_BOUND;
    ctx.randomState = (Math.trunc(ctx.randomSeed) ^ 0x9e3779b9) >>> 0;
    return first;
  }
  let s = (ctx.randomState ?? 0x9e3779b9) >>> 0;
  s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
  ctx.randomState = s;
  return s % RANDOM_BOUND;
}

const SPECIAL_READONLY_VARS = new Set([
  "rows",
  "cols",
  "currow",
  "curcol",
  "budget",
  "deposit",
  "int",
  "maxdeposit",
  "random",
  "turn",
  "centerrow",
  "centercol",
  "terrain",
  "owner",
  "centerdeposit",
  "ownedcount",
]);

function directionFromCode(code: number): HexDirection | null {
  return DIRECTIONS_ORDERED.find((entry) => entry.code === code)?.dir ?? null;
}

const DIRECTIONS_ORDERED: readonly { dir: HexDirection; code: number }[] = [
  { dir: "up", code: 1 },
  { dir: "upright", code: 2 },
  { dir: "downright", code: 3 },
  { dir: "down", code: 4 },
  { dir: "downleft", code: 5 },
  { dir: "upleft", code: 6 },
];

function checkInt32(value: number): number {
  if (!Number.isSafeInteger(value) || value < INT32_MIN || value > INT32_MAX) {
    throw new SimEvalError("Integer overflow in expression");
  }
  return value;
}

function intPow(base: number, exp: number): number {
  if (exp < 0) {
    throw new SimEvalError("Negative exponent is not supported");
  }
  if (exp === 0) {
    return 1;
  }
  let result = 1;
  let b = base;
  let e = exp;
  while (e > 0) {
    if ((e & 1) === 1) {
      result = checkInt32(result * b);
    }
    e >>= 1;
    if (e > 0) {
      b = checkInt32(b * b);
    }
  }
  return result;
}

export function computeInterestRate(
  deposit: number,
  interestPct: number,
  turn: number,
  terrain: TileTerrain = "NORMAL"
): number {
  if (deposit < 1 || turn < 1) {
    return 0;
  }
  const rate = interestPct * Math.log10(deposit) * Math.log(turn);
  if (!Number.isFinite(rate) || rate <= 0) {
    return 0;
  }
  return terrain === "GOLD_VEIN" ? rate * 2 : rate;
}

function tileKey(row: number, col: number): string {
  return `${row},${col}`;
}

function computeSimVisionSet(ctx: TurnExecutionContext): Set<string> {
  const vision = new Set<string>();
  const addNeighbors = (row: number, col: number) => {
    for (const d of DIRECTIONS_ORDERED) {
      const n = stepHexCoord(ctx.rows, ctx.cols, row, col, d.dir);
      if (n) vision.add(tileKey(n.row, n.col));
    }
  };
  const addRadius = (originRow: number, originCol: number, radius: number) => {
    const visited = new Set<string>([tileKey(originRow, originCol)]);
    let frontier: HexCoord[] = [{ row: originRow, col: originCol }];
    for (let step = 0; step < radius && frontier.length > 0; step++) {
      const next: HexCoord[] = [];
      for (const c of frontier) {
        for (const d of DIRECTIONS_ORDERED) {
          const n = stepHexCoord(ctx.rows, ctx.cols, c.row, c.col, d.dir);
          if (!n) continue;
          const k = tileKey(n.row, n.col);
          vision.add(k);
          if (!visited.has(k)) {
            visited.add(k);
            next.push(n);
          }
        }
      }
      frontier = next;
    }
  };
  for (const tile of ctx.tileMap.values()) {
    if (tile.ownerSeat === ctx.seatIndex) {
      vision.add(tileKey(tile.row, tile.col));
      addNeighbors(tile.row, tile.col);
      if (tile.terrain === "WATCHTOWER") {
        addRadius(tile.row, tile.col, 3);
      }
    }
  }
  vision.add(tileKey(ctx.crewCoord.row, ctx.crewCoord.col));
  addNeighbors(ctx.crewCoord.row, ctx.crewCoord.col);
  return vision;
}

function isEnemyTile(
  tile: SimTile | undefined,
  viewerSeat: number,
  fogSafePreview: boolean
): boolean {
  if (!tile) {
    return false;
  }
  if (fogSafePreview) {
    if (tile.visibility === "FOG") {
      return false;
    }
    if (tile.visibility === "ENEMY") {
      return true;
    }
  }
  return tile.ownerSeat !== null && tile.ownerSeat !== viewerSeat;
}

export function simulateTurnPreview(
  options: SimulateTurnOptions
): TurnSimulationResult {
  const { room, script } = options;
  const viewer = room.players.find((p) => p.seatIndex === room.viewerSeat);
  let estimateMode: SimEstimateMode = "INITIAL_TURN_1";
  let simulatedTurn = 1;
  if (room.phase === "INIT_PLANNING") {
    estimateMode = "INITIAL_TURN_1";
    simulatedTurn = 1;
  } else if (room.phase === "REVISION" && room.activeSeatIndex === room.viewerSeat) {
    estimateMode = "CURRENT_REVISION_TURN";
    simulatedTurn = Math.max(1, room.realTurn);
  } else {
    estimateMode = "NEXT_TURN_ESTIMATE";
    simulatedTurn = Math.max(
      1,
      room.viewerSeat <= room.activeSeatIndex ? room.realTurn + 1 : room.realTurn
    );
  }

  const startCoord: HexCoord =
    estimateMode === "CURRENT_REVISION_TURN"
      ? {
          row: viewer?.crewRow ?? viewer?.cityCenterRow ?? 0,
          col: viewer?.crewCol ?? viewer?.cityCenterCol ?? 0,
        }
      : {
          row: viewer?.cityCenterRow ?? viewer?.crewRow ?? 0,
          col: viewer?.cityCenterCol ?? viewer?.crewCol ?? 0,
        };
  const centerCoord: HexCoord = {
    row: viewer?.cityCenterRow ?? startCoord.row,
    col: viewer?.cityCenterCol ?? startCoord.col,
  };
  const initialBudget = viewer?.budget ?? 0;

  let revCostDeducted = 0;
  let budget = initialBudget;

  if (estimateMode === "CURRENT_REVISION_TURN") {
    const isDirty = options.isDirtyDraft ?? script !== room.myPlan;
    if (isDirty && room.config.revCost > 0) {
      if (budget < room.config.revCost) {
        return {
          valid: true,
          diagnostics: [],
          runtimeError: "Insufficient budget to cover revision cost before simulating.",
          estimateMode,
          simulatedTurn,
          revCostDeducted: 0,
          revCostInsufficient: true,
          startCoord,
          finalCoord: startCoord,
          startBudget: initialBudget,
          endBudget: initialBudget,
          stepLimitReached: false,
          steps: [],
        };
      }
      budget -= room.config.revCost;
      revCostDeducted = room.config.revCost;
    }
  }

  const startBudgetAfterRev = budget;

  let program;
  try {
    program = parseHexScript(script);
  } catch (err) {
    const diagnostics: SyntaxDiagnostic[] =
      err instanceof HexSyntaxError
        ? [{ line: err.line, column: err.column, message: err.message }]
        : [
            {
              line: 1,
              column: 1,
              message: err instanceof Error ? err.message : "Syntax error",
            },
          ];
    return {
      valid: false,
      diagnostics,
      runtimeError: null,
      estimateMode,
      simulatedTurn,
      revCostDeducted,
      revCostInsufficient: false,
      startCoord,
      finalCoord: startCoord,
      startBudget: startBudgetAfterRev,
      endBudget: startBudgetAfterRev,
      stepLimitReached: false,
      steps: [],
    };
  }

  if (!viewer || viewer.defeated || viewer.crewRow === null || viewer.crewCol === null) {
    return {
      valid: false,
      diagnostics: [],
      runtimeError: "No active seat available for simulation",
      estimateMode,
      simulatedTurn,
      revCostDeducted,
      revCostInsufficient: false,
      startCoord,
      finalCoord: startCoord,
      startBudget: startBudgetAfterRev,
      endBudget: startBudgetAfterRev,
      stepLimitReached: false,
      steps: [],
    };
  }

  // Clone visible tile state (never reading hidden FOG internals)
  const tileMap = new Map<string, SimTile>();
  const tileKey = (r: number, c: number) => `${r},${c}`;
  for (const t of room.tiles) {
    const isFog = t.visibility === "FOG";
    const terrain = resolveTileTerrain(t);
    let deposit = isFog ? 0 : (t.deposit ?? 0);
    if (
      estimateMode === "NEXT_TURN_ESTIMATE" &&
      !isFog &&
      t.ownerSeat === room.viewerSeat &&
      deposit >= 1 &&
      deposit < room.config.maxDeposit
    ) {
      const rate = computeInterestRate(
        deposit,
        room.config.interestPct,
        simulatedTurn,
        terrain
      );
      const profit = (deposit * rate) / 100;
      if (Number.isFinite(profit) && profit > 0) {
        deposit = Math.min(room.config.maxDeposit, deposit + profit);
      }
    }
    tileMap.set(tileKey(t.row, t.col), {
      row: t.row,
      col: t.col,
      visibility: t.visibility,
      ownerSeat: isFog ? null : t.ownerSeat,
      isCityCenter: !isFog && t.type === "CITY_CENTER",
      deposit,
      terrain,
    });
  }

  const rawSeed = Math.trunc(options.randomSeedValue ?? 0);
  const randomSeed = Number.isFinite(rawSeed)
    ? Math.max(0, Math.min(INT32_MAX, rawSeed))
    : 0;
  const ctx: TurnExecutionContext = {
    rows: room.rows,
    cols: room.cols,
    seatIndex: room.viewerSeat,
    turn: simulatedTurn,
    maxDeposit: room.config.maxDeposit,
    interestPct: room.config.interestPct,
    maxStatementsPerTurn: Math.max(1, room.config.maxStatementsPerTurn || 10_000),
    maxActionsPerTurn: Math.max(0, room.config.maxActionsPerTurn ?? 0),
    tileMap,
    crewCoord: { ...startCoord },
    centerCoord: { ...centerCoord },
    budget,
    variables: new Map<string, number>(Object.entries(room.myVariables ?? {})),
    randomSeed,
    fogSafePreview: true,
    fogOfWar: Boolean(room.config.fogOfWar),
    defeatedSeats: new Set<number>(),
    steps: [],
    executedStatements: 0,
    stepLimitReached: false,
    turnEnded: false,
    runtimeError: null,
  };

  for (const _step of stepHexScriptStatements(program.statements, ctx)) {
    void _step;
  }

  return {
    valid: true,
    diagnostics: [],
    runtimeError: ctx.runtimeError,
    estimateMode,
    simulatedTurn,
    revCostDeducted,
    revCostInsufficient: false,
    startCoord,
    finalCoord: ctx.crewCoord,
    startBudget: startBudgetAfterRev,
    endBudget: Math.trunc(ctx.budget),
    stepLimitReached: ctx.stepLimitReached,
    steps: ctx.steps,
    finalVariables: Object.fromEntries(ctx.variables),
  };
}

export function* stepHexScriptStatements(
  statements: HexStatement[],
  ctx: TurnExecutionContext
): Generator<SimStep, void, void> {
  const computeOpponent = (): number => {
    const vision = ctx.fogOfWar ? computeSimVisionSet(ctx) : null;
    const rays: (HexCoord | null)[] = DIRECTIONS_ORDERED.map(() => ({ ...ctx.crewCoord }));
    for (let distance = 1; ; distance++) {
      let anyActive = false;
      for (let i = 0; i < DIRECTIONS_ORDERED.length; i++) {
        const cur = rays[i];
        if (!cur) continue;
        const next = stepHexCoord(
          ctx.rows,
          ctx.cols,
          cur.row,
          cur.col,
          DIRECTIONS_ORDERED[i].dir
        );
        if (!next) {
          rays[i] = null;
          continue;
        }
        rays[i] = next;
        const tile = ctx.tileMap.get(tileKey(next.row, next.col));
        if (ctx.fogOfWar && tile?.terrain === "OBSTACLE") {
          rays[i] = null;
          continue;
        }
        anyActive = true;
        if (
          isEnemyTile(tile, ctx.seatIndex, ctx.fogSafePreview) &&
          (!vision || vision.has(tileKey(next.row, next.col)))
        ) {
          return distance * 10 + DIRECTIONS_ORDERED[i].code;
        }
      }
      if (!anyActive) {
        return 0;
      }
    }
  };

  const computeNearby = (dir: HexDirection): number => {
    const vision = ctx.fogOfWar ? computeSimVisionSet(ctx) : null;
    let cur: HexCoord = { ...ctx.crewCoord };
    for (let step = 1; ; step++) {
      const next = stepHexCoord(ctx.rows, ctx.cols, cur.row, cur.col, dir);
      if (!next) return 0;
      cur = next;
      const tile = ctx.tileMap.get(tileKey(cur.row, cur.col));
      if (ctx.fogOfWar && tile?.terrain === "OBSTACLE") {
        return 0;
      }
      if (
        isEnemyTile(tile, ctx.seatIndex, ctx.fogSafePreview) &&
        (!vision || vision.has(tileKey(cur.row, cur.col)))
      ) {
        const digits = Math.floor(Math.log10(Math.max(1, tile?.deposit ?? 1)));
        return 100 * step + digits;
      }
    }
  };

  const computeCanMove = (dir: HexDirection): number => {
    const next = stepHexCoord(ctx.rows, ctx.cols, ctx.crewCoord.row, ctx.crewCoord.col, dir);
    if (!next) return 0;
    const tile = ctx.tileMap.get(tileKey(next.row, next.col));
    if (tile?.terrain === "OBSTACLE") {
      return 0;
    }
    if (ctx.fogSafePreview && (!tile || tile.visibility === "FOG")) {
      return 1;
    }
    return isEnemyTile(tile, ctx.seatIndex, ctx.fogSafePreview) ? 0 : 1;
  };

  const evalExpr = (expr: HexExpr): number => {
    switch (expr.type) {
      case "number":
        return expr.value;
      case "identifier": {
        recordExprEval();
        switch (expr.name) {
          case "rows":
            return ctx.rows;
          case "cols":
            return ctx.cols;
          case "currow":
            return ctx.crewCoord.row;
          case "curcol":
            return ctx.crewCoord.col;
          case "budget":
            return Math.trunc(ctx.budget);
          case "deposit": {
            const tile = ctx.tileMap.get(tileKey(ctx.crewCoord.row, ctx.crewCoord.col));
            return tile ? Math.trunc(tile.deposit) : 0;
          }
          case "int": {
            const tile = ctx.tileMap.get(tileKey(ctx.crewCoord.row, ctx.crewCoord.col));
            return Math.trunc(
              computeInterestRate(
                tile?.deposit ?? 0,
                ctx.interestPct,
                ctx.turn,
                tile?.terrain ?? "NORMAL"
              )
            );
          }
          case "maxdeposit":
            return ctx.maxDeposit;
          case "random":
            recordSensorEval();
            return nextSimRandom(ctx);
          case "turn":
            return ctx.turn;
          case "centerrow":
            return ctx.centerCoord.row;
          case "centercol":
            return ctx.centerCoord.col;
          case "terrain": {
            const tile = ctx.tileMap.get(tileKey(ctx.crewCoord.row, ctx.crewCoord.col));
            if (!tile) return 0;
            if (tile.terrain === "GOLD_VEIN") return 1;
            if (tile.terrain === "OBSTACLE") return 2;
            if (tile.terrain === "FORTRESS") return 3;
            if (tile.terrain === "WATCHTOWER") return 4;
            if (tile.terrain === "RUIN") return 5;
            return 0;
          }
          case "owner": {
            const tile = ctx.tileMap.get(tileKey(ctx.crewCoord.row, ctx.crewCoord.col));
            if (!tile || tile.ownerSeat == null) return 0;
            return tile.ownerSeat === ctx.seatIndex ? 1 : 2;
          }
          case "centerdeposit": {
            const centerTile = ctx.tileMap.get(tileKey(ctx.centerCoord.row, ctx.centerCoord.col));
            return centerTile ? Math.trunc(centerTile.deposit) : 0;
          }
          case "ownedcount": {
            recordSensorEval();
            let count = 0;
            for (const tile of ctx.tileMap.values()) {
              if (tile.ownerSeat === ctx.seatIndex) {
                count++;
              }
            }
            return count;
          }
          default:
            return ctx.variables.get(expr.name) ?? 0;
        }
      }
      case "info": {
        recordExprEval();
        if (expr.kind === "OPPONENT") {
          recordSensorEval();
          return computeOpponent();
        }
        const dir =
          expr.direction ??
          (expr.directionExpr ? directionFromCode(evalExpr(expr.directionExpr)) : null);
        if (!dir) return 0;
        if (expr.kind === "NEARBY") {
          recordSensorEval();
          return computeNearby(dir);
        }
        if (expr.kind === "CANMOVE") {
          recordSensorEval();
          return computeCanMove(dir);
        }
        return 0;
      }
      case "unaryNot":
        recordExprEval();
        return evalExpr(expr.operand) <= 0 ? 1 : 0;
      case "unaryMinus": {
        recordExprEval();
        const val = evalExpr(expr.operand);
        if (val === INT32_MIN) {
          throw new SimEvalError("Integer overflow in unary minus");
        }
        return -val;
      }
      case "mathFunc": {
        recordExprEval();
        const a = evalExpr(expr.first);
        if (expr.func === "MIN") {
          return Math.min(a, evalExpr(expr.second!));
        }
        if (expr.func === "MAX") {
          return Math.max(a, evalExpr(expr.second!));
        }
        if (a === INT32_MIN) {
          throw new SimEvalError("Integer overflow in abs()");
        }
        return Math.abs(a);
      }
      case "logical": {
        recordExprEval();
        const lv = evalExpr(expr.left);
        if (expr.op === "AND") {
          if (lv <= 0) return 0;
          return evalExpr(expr.right) > 0 ? 1 : 0;
        }
        if (lv > 0) return 1;
        return evalExpr(expr.right) > 0 ? 1 : 0;
      }
      case "compare": {
        recordExprEval();
        const lv = evalExpr(expr.left);
        const rv = evalExpr(expr.right);
        let ok = false;
        switch (expr.op) {
          case "EQ":
            ok = lv === rv;
            break;
          case "NEQ":
            ok = lv !== rv;
            break;
          case "LT":
            ok = lv < rv;
            break;
          case "LTE":
            ok = lv <= rv;
            break;
          case "GT":
            ok = lv > rv;
            break;
          case "GTE":
            ok = lv >= rv;
            break;
        }
        return ok ? 1 : 0;
      }
      case "binary": {
        recordExprEval();
        const lv = evalExpr(expr.left);
        const rv = evalExpr(expr.right);
        switch (expr.op) {
          case "ADD":
            return checkInt32(lv + rv);
          case "SUB":
            return checkInt32(lv - rv);
          case "MUL":
            return checkInt32(lv * rv);
          case "DIV":
            if (rv === 0) throw new SimEvalError("Division by zero");
            if (lv === INT32_MIN && rv === -1) {
              throw new SimEvalError("Integer overflow in division");
            }
            return Math.trunc(lv / rv) | 0;
          case "MOD":
            if (rv === 0) throw new SimEvalError("Modulo by zero");
            return (lv % rv) | 0;
          case "POW":
            return intPow(lv, rv);
        }
      }
    }
  };

  const chargeFee = (): boolean => {
    if (Math.trunc(ctx.budget) < 1) {
      return false;
    }
    ctx.budget -= 1;
    return true;
  };

  let segmentStatements = 0;
  let actionsThisTurn = 0;
  let sensorEvalsThisAction = 0;
  let totalSensorEvalsThisTurn = 0;
  let exprEvalsThisAction = 0;
  let totalExprEvalsThisTurn = 0;
  const MAX_SENSOR_EVALS_PER_ACTION = 5_000;
  const MAX_TOTAL_TURN_SENSOR_EVALS = 25_000;
  const MAX_EXPR_EVALS_PER_ACTION = 50_000;
  const MAX_TOTAL_TURN_EXPR_EVALS = 250_000;
  const recordSensorEval = () => {
    sensorEvalsThisAction += 1;
    totalSensorEvalsThisTurn += 1;
    if (sensorEvalsThisAction > MAX_SENSOR_EVALS_PER_ACTION) {
      throw new SimEvalError(`Sensor evaluation limit exceeded (max ${MAX_SENSOR_EVALS_PER_ACTION})`);
    }
    if (totalSensorEvalsThisTurn > MAX_TOTAL_TURN_SENSOR_EVALS) {
      throw new SimEvalError(`Sensor evaluation limit exceeded (max ${MAX_TOTAL_TURN_SENSOR_EVALS} per turn)`);
    }
  };
  const recordExprEval = () => {
    exprEvalsThisAction += 1;
    totalExprEvalsThisTurn += 1;
    if (exprEvalsThisAction > MAX_EXPR_EVALS_PER_ACTION) {
      throw new SimEvalError(`Expression evaluation limit exceeded (max ${MAX_EXPR_EVALS_PER_ACTION})`);
    }
    if (totalExprEvalsThisTurn > MAX_TOTAL_TURN_EXPR_EVALS) {
      throw new SimEvalError(`Expression evaluation limit exceeded (max ${MAX_TOTAL_TURN_EXPR_EVALS} per turn)`);
    }
  };
  const maxTurnStatements = Math.max(
    ctx.maxStatementsPerTurn,
    Math.min(250_000, ctx.maxStatementsPerTurn * 5)
  );

  function* triggerStepLimit(line: number): Generator<SimStep, void, void> {
    ctx.stepLimitReached = true;
    ctx.turnEnded = true;
    const step: SimStep = {
      index: ctx.steps.length + 1,
      line,
      action: "DONE",
      from: { ...ctx.crewCoord },
      to: { ...ctx.crewCoord },
      budgetAfter: Math.trunc(ctx.budget),
      outcome: "EXECUTED",
      note: `Turn statement limit reached (${ctx.maxStatementsPerTurn}) — ended turn`,
    };
    ctx.steps.push(step);
    yield step;
  }

  function* executeStatement(stmt: HexStatement): Generator<SimStep, void, void> {
    if (ctx.turnEnded || ctx.runtimeError !== null) {
      return;
    }
    if (
      segmentStatements >= ctx.maxStatementsPerTurn ||
      ctx.executedStatements >= maxTurnStatements
    ) {
      yield* triggerStepLimit("line" in stmt ? stmt.line : 0);
      return;
    }

    switch (stmt.type) {
      case "block":
        if (stmt.statements.length === 0) {
          return;
        }
        for (const inner of stmt.statements) {
          yield* executeStatement(inner);
          if (ctx.turnEnded || ctx.runtimeError !== null) break;
        }
        return;

      case "assign": {
        segmentStatements++;
        ctx.executedStatements++;
        try {
          const val = evalExpr(stmt.value);
          if (!SPECIAL_READONLY_VARS.has(stmt.name)) {
            if (!ctx.variables.has(stmt.name) && ctx.variables.size >= 128) {
              throw new SimEvalError("Variable limit exceeded (max 128)");
            }
            ctx.variables.set(stmt.name, val);
          }
        } catch (err) {
          ctx.runtimeError = `Line ${stmt.line}: ${err instanceof Error ? err.message : "Evaluation error"}`;
          ctx.turnEnded = true;
        }
        return;
      }

      case "if": {
        segmentStatements++;
        ctx.executedStatements++;
        try {
          const cond = evalExpr(stmt.condition);
          const branch = cond > 0 ? stmt.thenBranch : stmt.elseBranch;
          if (branch) {
            yield* executeStatement(branch);
          }
        } catch (err) {
          ctx.runtimeError = `Line ${stmt.line}: ${err instanceof Error ? err.message : "Evaluation error"}`;
          ctx.turnEnded = true;
        }
        return;
      }

      case "log": {
        segmentStatements++;
        ctx.executedStatements++;
        try {
          const val = evalExpr(stmt.expr);
          const existingLogs = ctx.steps.filter((s) => s.action === "LOG").length;
          if (existingLogs < 10) {
            const step: SimStep = {
              index: ctx.steps.length + 1,
              line: stmt.line,
              action: "LOG",
              amount: val,
              from: { ...ctx.crewCoord },
              to: { ...ctx.crewCoord },
              budgetAfter: Math.trunc(ctx.budget),
              outcome: "EXECUTED",
              note: `Log: ${val}`,
            };
            ctx.steps.push(step);
            yield step;
          }
        } catch (err) {
          ctx.runtimeError = `Line ${stmt.line}: ${err instanceof Error ? err.message : "Evaluation error"}`;
          ctx.turnEnded = true;
        }
        return;
      }

      case "while": {
        let iterations = 0;
        while (!ctx.turnEnded && ctx.runtimeError === null) {
          if (iterations >= MAX_WHILE_ITERATIONS) {
            return;
          }
          if (
            segmentStatements >= ctx.maxStatementsPerTurn ||
            ctx.executedStatements >= maxTurnStatements
          ) {
            yield* triggerStepLimit(stmt.line);
            return;
          }
          segmentStatements++;
          ctx.executedStatements++;
          let cond: number;
          try {
            cond = evalExpr(stmt.condition);
          } catch (err) {
            ctx.runtimeError = `Line ${stmt.line}: ${err instanceof Error ? err.message : "Evaluation error"}`;
            ctx.turnEnded = true;
            return;
          }
          if (cond <= 0) {
            return;
          }
          iterations++;
          yield* executeStatement(stmt.body);
        }
        return;
      }

      case "action": {
        segmentStatements++;
        ctx.executedStatements++;
        const from: HexCoord = { ...ctx.crewCoord };
        const makeStep = (
          patch: Omit<SimStep, "index" | "line" | "from" | "budgetAfter">
        ): SimStep => {
          segmentStatements = 0;
          sensorEvalsThisAction = 0;
          exprEvalsThisAction = 0;
          const step: SimStep = {
            index: ctx.steps.length + 1,
            line: stmt.line,
            from,
            budgetAfter: Math.trunc(ctx.budget),
            ...patch,
          };
          ctx.steps.push(step);
          return step;
        };

        if (stmt.action === "DONE") {
          ctx.turnEnded = true;
          yield makeStep({
            action: "DONE",
            to: from,
            outcome: "EXECUTED",
            note: "Ended turn",
          });
          return;
        }

        const actionLimit = ctx.maxActionsPerTurn ?? 0;
        if (actionLimit > 0 && actionsThisTurn >= actionLimit) {
          ctx.turnEnded = true;
          yield makeStep({
            action: "DONE",
            to: from,
            outcome: "EXECUTED",
            note: `Turn action limit reached (${actionLimit}) — ended turn`,
          });
          return;
        }
        actionsThisTurn += 1;

        if (stmt.action === "RELOCATE") {
          const tile = ctx.tileMap.get(tileKey(from.row, from.col));
          const dist = hexShortestDistance(
            ctx.rows,
            ctx.cols,
            ctx.centerCoord.row,
            ctx.centerCoord.col,
            from.row,
            from.col
          );
          const cost = 5 * dist + 10;
          if (!tile || tile.ownerSeat !== ctx.seatIndex) {
            ctx.turnEnded = true;
            yield makeStep({
              action: "RELOCATE",
              amount: cost,
              to: from,
              outcome: "BLOCKED",
              note: "Relocate blocked (tile not owned)",
            });
            return;
          }
          if (Math.trunc(ctx.budget) < cost) {
            ctx.turnEnded = true;
            yield makeStep({
              action: "RELOCATE",
              amount: cost,
              to: from,
              outcome: "INSUFFICIENT_BUDGET",
              note: `Relocate skipped (need ${cost}, have ${Math.trunc(ctx.budget)})`,
            });
            return;
          }
          ctx.budget -= cost;
          const oldCenter = ctx.tileMap.get(tileKey(ctx.centerCoord.row, ctx.centerCoord.col));
          if (oldCenter) oldCenter.isCityCenter = false;
          tile.isCityCenter = true;
          ctx.centerCoord = { ...from };
          yield makeStep({
            action: "RELOCATE",
            amount: cost,
            to: from,
            outcome: "EXECUTED",
            note: `Relocated City Center to (${from.row}, ${from.col}) for ${cost}`,
          });
          return;
        }

        if (stmt.action === "MOVE" && (stmt.direction || stmt.directionExpr)) {
          let moveDir: HexDirection | null = stmt.direction ?? null;
          if (!moveDir && stmt.directionExpr) {
            try {
              moveDir = directionFromCode(evalExpr(stmt.directionExpr));
            } catch (err) {
              ctx.runtimeError = `Line ${stmt.line}: ${err instanceof Error ? err.message : "Evaluation error"}`;
              ctx.turnEnded = true;
              return;
            }
          }
          if (!moveDir) {
            return;
          }
          if (!chargeFee()) {
            ctx.turnEnded = true;
            yield makeStep({
              action: "MOVE",
              direction: moveDir,
              to: from,
              outcome: "INSUFFICIENT_BUDGET",
              note: "Ended turn (budget < 1 for move)",
            });
            return;
          }
          const next = stepHexCoord(
            ctx.rows,
            ctx.cols,
            from.row,
            from.col,
            moveDir
          );
          if (!next) {
            yield makeStep({
              action: "MOVE",
              direction: moveDir,
              to: from,
              outcome: "BLOCKED",
              note: `Move ${moveDir} blocked by grid boundary`,
            });
            return;
          }
          const destTile = ctx.tileMap.get(tileKey(next.row, next.col));
          if (destTile?.terrain === "OBSTACLE") {
            yield makeStep({
              action: "MOVE",
              direction: moveDir,
              to: from,
              outcome: "BLOCKED",
              note: `Move ${moveDir} blocked by obstacle at (${next.row}, ${next.col})`,
            });
            return;
          }
          if (isEnemyTile(destTile, ctx.seatIndex, ctx.fogSafePreview)) {
            yield makeStep({
              action: "MOVE",
              direction: moveDir,
              to: from,
              outcome: "BLOCKED",
              note: `Move ${moveDir} blocked by opponent region`,
            });
            return;
          }
          ctx.crewCoord = next;
          const isFog = ctx.fogSafePreview && (!destTile || destTile.visibility === "FOG");
          let ruinNote = "";
          if (destTile?.terrain === "RUIN") {
            if (isFog) {
              ruinNote = " (unconfirmed FOG Ruin — bounty not guaranteed)";
            } else {
              destTile.terrain = "NORMAL";
              ctx.budget += 500;
              ruinNote = " (+500 Ruin bounty)";
            }
          }
          yield makeStep({
            action: "MOVE",
            direction: moveDir,
            to: next,
            outcome: isFog ? "UNCONFIRMED_FOG" : "EXECUTED",
            note: isFog
              ? `Move ${moveDir} to (${next.row}, ${next.col}) (unconfirmed: FOG)${ruinNote}`
              : `Move ${moveDir} to (${next.row}, ${next.col})${ruinNote}`,
          });
          return;
        }

        if (stmt.action === "INVEST" && stmt.expr) {
          let amount: number;
          try {
            amount = evalExpr(stmt.expr);
          } catch (err) {
            ctx.runtimeError = `Line ${stmt.line}: ${err instanceof Error ? err.message : "Evaluation error"}`;
            ctx.turnEnded = true;
            return;
          }
          if (!chargeFee()) {
            ctx.turnEnded = true;
            yield makeStep({
              action: "INVEST",
              amount,
              to: from,
              outcome: "INSUFFICIENT_BUDGET",
              note: "Ended turn (budget < 1 for invest)",
            });
            return;
          }
          const tile = ctx.tileMap.get(tileKey(from.row, from.col));
          if (amount <= 0) {
            yield makeStep({
              action: "INVEST",
              amount,
              to: from,
              outcome: "SKIPPED",
              note: `Invest ${amount} skipped (amount <= 0)`,
            });
            return;
          }
          if (isEnemyTile(tile, ctx.seatIndex, ctx.fogSafePreview)) {
            yield makeStep({
              action: "INVEST",
              amount,
              to: from,
              outcome: "SKIPPED",
              note: `Invest ${amount} skipped (tile owned by opponent)`,
            });
            return;
          }
          if (Math.trunc(ctx.budget) < amount) {
            yield makeStep({
              action: "INVEST",
              amount,
              to: from,
              outcome: "INSUFFICIENT_BUDGET",
              note: `Invest ${amount} skipped (need ${amount}, have ${Math.trunc(ctx.budget)})`,
            });
            return;
          }
          const gap = Math.max(0, Math.floor(ctx.maxDeposit - (tile?.deposit ?? 0)));
          const actual = Math.min(amount, gap);
          if (actual <= 0) {
            yield makeStep({
              action: "INVEST",
              amount: 0,
              to: from,
              outcome: "SKIPPED",
              note: `Invest ${amount} skipped (tile at maxDeposit)`,
            });
            return;
          }
          ctx.budget -= actual;
          if (tile) {
            if (tile.ownerSeat === null) {
              tile.ownerSeat = ctx.seatIndex;
              tile.visibility = "OWNED";
            }
            tile.deposit = Math.min(ctx.maxDeposit, tile.deposit + actual);
          }
          const displayInvest = Math.trunc(actual);
          yield makeStep({
            action: "INVEST",
            amount: displayInvest,
            to: from,
            outcome: "EXECUTED",
            note: `Invest ${displayInvest} at (${from.row}, ${from.col})`,
          });
          return;
        }

        if (stmt.action === "COLLECT" && stmt.expr) {
          let amount: number;
          try {
            amount = evalExpr(stmt.expr);
          } catch (err) {
            ctx.runtimeError = `Line ${stmt.line}: ${err instanceof Error ? err.message : "Evaluation error"}`;
            ctx.turnEnded = true;
            return;
          }
          if (!chargeFee()) {
            ctx.turnEnded = true;
            yield makeStep({
              action: "COLLECT",
              amount,
              to: from,
              outcome: "INSUFFICIENT_BUDGET",
              note: "Ended turn (budget < 1 for collect)",
            });
            return;
          }
          const tile = ctx.tileMap.get(tileKey(from.row, from.col));
          if (
            amount <= 0 ||
            !tile ||
            tile.ownerSeat !== ctx.seatIndex ||
            tile.deposit < amount
          ) {
            yield makeStep({
              action: "COLLECT",
              amount,
              to: from,
              outcome: "SKIPPED",
              note: `Collect ${amount} skipped at (${from.row}, ${from.col})`,
            });
            return;
          }
          tile.deposit = Math.max(0, tile.deposit - amount);
          ctx.budget += amount;
          const lostTile = tile.deposit < 1;
          const wasCenter = tile.isCityCenter;
          if (lostTile) {
            tile.ownerSeat = null;
            tile.deposit = 0;
            tile.isCityCenter = false;
            tile.visibility = "NEUTRAL";
            if (wasCenter) {
              for (const t of ctx.tileMap.values()) {
                if (t.ownerSeat === ctx.seatIndex) {
                  t.ownerSeat = null;
                  t.deposit = 0;
                  t.isCityCenter = false;
                  t.visibility = "NEUTRAL";
                }
              }
              ctx.defeatedSeats.add(ctx.seatIndex);
              ctx.turnEnded = true;
            }
          }
          yield makeStep({
            action: "COLLECT",
            amount,
            to: from,
            outcome: "EXECUTED",
            note: `Collect ${amount} at (${from.row}, ${from.col})`,
          });
          return;
        }

        if (stmt.action === "SHOOT" && (stmt.direction || stmt.directionExpr) && stmt.expr) {
          let shootDir: HexDirection | null = stmt.direction ?? null;
          if (!shootDir && stmt.directionExpr) {
            try {
              shootDir = directionFromCode(evalExpr(stmt.directionExpr));
            } catch (err) {
              ctx.runtimeError = `Line ${stmt.line}: ${err instanceof Error ? err.message : "Evaluation error"}`;
              ctx.turnEnded = true;
              return;
            }
          }
          if (!shootDir) {
            return;
          }
          let amount: number;
          try {
            amount = evalExpr(stmt.expr);
          } catch (err) {
            ctx.runtimeError = `Line ${stmt.line}: ${err instanceof Error ? err.message : "Evaluation error"}`;
            ctx.turnEnded = true;
            return;
          }
          if (!chargeFee()) {
            ctx.turnEnded = true;
            yield makeStep({
              action: "SHOOT",
              direction: shootDir,
              amount,
              to: from,
              outcome: "INSUFFICIENT_BUDGET",
              note: "Ended turn (budget < 1 for shoot)",
            });
            return;
          }
          if (amount <= 0 || Math.trunc(ctx.budget) < amount) {
            yield makeStep({
              action: "SHOOT",
              direction: shootDir,
              amount,
              to: from,
              outcome:
                amount <= 0 ? "SKIPPED" : "INSUFFICIENT_BUDGET",
              note: `Shoot ${shootDir} ${amount} skipped`,
            });
            return;
          }
          ctx.budget -= amount;
          const target = stepHexCoord(
            ctx.rows,
            ctx.cols,
            from.row,
            from.col,
            shootDir
          );
          if (!target) {
            yield makeStep({
              action: "SHOOT",
              direction: shootDir,
              amount,
              to: from,
              outcome: "EXECUTED",
              note: `Shot ${shootDir} missed off-grid`,
            });
            return;
          }
          const targetTile = ctx.tileMap.get(tileKey(target.row, target.col));
          if (targetTile?.terrain === "OBSTACLE") {
            yield makeStep({
              action: "SHOOT",
              direction: shootDir,
              amount,
              to: target,
              outcome: "EXECUTED",
              note: `Shot obstacle at (${target.row}, ${target.col})`,
            });
            return;
          }
          if (targetTile && targetTile.ownerSeat !== null) {
            const defeatedSeat = targetTile.ownerSeat;
            const wasCityCenter = targetTile.isCityCenter;
            const effectiveDamage =
              targetTile.terrain === "FORTRESS" && amount > 0
                ? Math.max(1, Math.floor(amount / 2))
                : amount;
            targetTile.deposit = Math.max(0, targetTile.deposit - effectiveDamage);
            if (targetTile.deposit < 1) {
              targetTile.ownerSeat = null;
              targetTile.deposit = 0;
              targetTile.isCityCenter = false;
              targetTile.visibility = "NEUTRAL";
              if (wasCityCenter) {
                for (const tile of ctx.tileMap.values()) {
                  if (tile.ownerSeat === defeatedSeat) {
                    tile.ownerSeat = null;
                    tile.deposit = 0;
                    tile.isCityCenter = false;
                    tile.visibility = "NEUTRAL";
                  }
                }
                ctx.defeatedSeats.add(defeatedSeat);
                let aliveSeats = 0;
                for (const t of ctx.tileMap.values()) {
                  if (t.isCityCenter && t.ownerSeat !== null && !ctx.defeatedSeats.has(t.ownerSeat)) {
                    aliveSeats += 1;
                  }
                }
                if (defeatedSeat === ctx.seatIndex || aliveSeats <= 1) {
                  ctx.turnEnded = true;
                }
              }
            }
          }
          yield makeStep({
            action: "SHOOT",
            direction: shootDir,
            amount,
            to: target,
            outcome: "EXECUTED",
            note: `Shoot ${shootDir} ${amount} at (${target.row}, ${target.col})`,
          });
        }
      }
    }
  }

  for (const stmt of statements) {
    yield* executeStatement(stmt);
    if (ctx.turnEnded || ctx.runtimeError !== null) {
      break;
    }
  }
}
