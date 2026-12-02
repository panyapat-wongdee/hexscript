# Phase 2 Design: HexScript Language Expansion & Dry-Run Turn Simulator

**Date:** 2026-12-02  
**Status:** Draft (Pending User Approval)  
**Scope:** Phase 2 of 3 — DSL Ergonomics, Tactical Sensors & Client-Side 1-Turn Simulator  
**Prerequisites:** Phase 1 ([2026-12-02-phase1-smoothness-caps-design.md](2026-12-02-phase1-smoothness-caps-design.md)) is **assumed already implemented and merged** before Phase 2 planning/execution begins — specifically `hexscriptValidator.ts` (TypeScript tokenizer/parser), `BinaryExpr` 32-bit overflow/negative-exponent `EvalError` guards, and `HexScriptEditor` allowing drafts during `EXECUTING`.  
**Deferred to Phase 3:** Special terrain modifiers, 1P-vs-Bot Fog-of-War toggle, and interactive Puzzle/Campaign missions.

---

## 1. Intent & Why

Even with Phase 1's UX polish, HexScript's original UPBEAT grammar forces players to write verbose arithmetic workarounds for basic logic (e.g., `if (a - b)` instead of `a > b`, nested 6-branch `if-else` chains without `==`, and no `&&`/`||` or `min`/`max`). Furthermore, players lack safe ways to check boundaries/enemy obstacles before spending budget (`canmove <dir>`), track their own City Center (`centerrow`, `centercol`) or round number (`turn`), and preview what a script will actually do before committing `revCost` or ending `INIT_PLANNING`.

Phase 2 addresses both bottlenecks cleanly:
1. **Expressive, Backward-Compatible Language Upgrade:** Add comparison/logical operators, `min`/`max`/`abs` helpers, `turn`/`centerrow`/`centercol` built-ins, and `canmove <dir>` radar while keeping 100% of existing UPBEAT syntax and `PlanParserTest` invariants intact.
2. **Instant Fog-Safe Dry-Run Turn Simulator:** Let players click **"Simulate 1 Turn"** to preview their City Crew's predicted movement path, actions, budget delta, and variable state directly on `HexBoard` before submitting.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Extend `PlanTokenizer`, `PlanParser`, AST nodes, `GameContext`, `GameEngine`, and `hexscriptLanguage.ts` / `hexscriptValidator.ts` with:
  - Comparison operators: `==`, `!=`, `<`, `<=`, `>`, `>=` (returning `1` or `0`).
  - Logical operators: `&&`, `||` (short-circuiting, returning `1` or `0`) and unary `!` (logical NOT: `expr <= 0 ? 1 : 0`).
  - Built-in math helpers: `min(a, b)`, `max(a, b)`, `abs(a)`.
  - Built-in read-only variables: `turn` (`realTurn`, `0` before Turn 1), `centerrow`, `centercol`.
  - Spatial sensor expression: `canmove <dir>` (returns `1` if adjacent hex in `<dir>` is within bounds and not owned by an opponent, else `0`).
- Build a **Client-Side Fog-Safe Dry-Run Simulator** (`simulateTurnPreview`) sharing the TypeScript AST from `hexscriptValidator.ts` to preview 1 turn of execution on `HexBoard` (dashed trajectory line + ghost action badges + predicted budget/deposit/variables summary) with zero server calls and zero Fog-of-War leaks.
- Update `HexScriptCheatSheet.tsx`, Monaco autocomplete (`hexscriptLanguage.ts`), `docs/language-spec.md`, and `/how-to-play` documentation.

### Non-Goals
- Changing mandatory `else` on `if (...) then ... else ...` (existing `PlanParserTest` requires `else`, and `else if` already parses naturally).
- Adding unary `-` negative literals (existing `PlanParserTest` explicitly rejects `-1`; players continue using `0 - 1`).
- Multi-turn future simulation or simulating opponent turns.
- Special terrain types or campaign levels (Phase 3).

### Anti-Goals
- **Fog-of-War Side-Channel Leaks:** The simulator must **never** query hidden server state (`2P Online` opponent tiles in `FOG`) to answer whether a move would hit an unrevealed enemy tile.
- **Parser Drift Between Backend & Frontend:** Every new token, operator precedence, `EvalError` rule, and sensor must behave identically in Java (`PlanTokenizer`/`PlanParser`/`PlanExecutor`) and TypeScript (`hexscriptValidator.ts`/`turnSimulator.ts`).
- **Breaking Golden Fixtures:** Existing fixtures in `apps/server/src/test/AllPlanTestFiles/**` and `ConstructionPlan.txt` must continue parsing and executing identically.

---

## 3. Approaches Considered

### 3.1 Dry-Run 1-Turn Simulator Architecture
- **Approach A — Client-Side Fog-Safe Simulator (`Chosen`):**
  - Runs 100% in TypeScript inside the browser against the viewer's already-projected `RoomViewResponse` (`tiles`, `players`, `myVariables`, `config`, `realTurn`).
  - *Trade-offs:*
    - **Pros:** `0ms` instant feedback; zero backend CPU/RAM or rate-limit consumption; mathematically impossible to leak Fog of War because hidden tiles are literally absent (`visibility: "FOG"`).
    - **Cons:** When a simulated move enters a `FOG` tile, the simulator cannot know if an unrevealed enemy owns it, so it assumes passable and flags that step as `"Unconfirmed (Fog)"` in the preview. `random` uses a deterministic preview value (`0` by default, or user-editable `"Test Random"` seed in the simulator bar).
- **Approach B — Server-Side Simulation Endpoint (`POST /api/rooms/{roomId}/simulate`):**
  - Clones `GameEngine` in memory on the server and runs 1 turn.
  - *Rejected:* Consumes server memory/CPU on single-instance deployments, requires rate limiting, and risks acting as a Fog-of-War oracle if hidden enemy collisions stop movement differently than empty tiles unless re-projected onto a Fog-masked board anyway (in which case doing it on the client is simpler and cheaper).

### 3.2 New Sensor & Function Syntax (`canmove`, `min`/`max`/`abs`)
- **Approach A — Dedicated Keywords Matching Existing `nearby <dir>` Pattern + Function Calls (`Chosen`):**
  - `canmove <dir>` mirrors `nearby <dir>` (no parentheses required, works directly inside `if (canmove up)` or `x = canmove upright`).
  - `min(a, b)`, `max(a, b)`, `abs(a)` use standard function-call syntax `( ... )` with `COMMA` token `,` only valid inside call argument lists.
  - *Trade-offs:* Cleanly avoids polluting identifier space with unnecessary non-function keywords while remaining consistent with `nearby <dir>`.
- **Approach B — Infix Operators or Statement-only Commands:**
  - *Rejected:* Harder to read (`canmove` as an expression fits directly in `while`/`if` conditions).

---

## 4. Detailed Design

### 4.1 Lexical & Grammar Extensions (`apps/server` & `apps/web`)

#### New Tokens (`TokenType.java` & TS Tokenizer)
- Multi-character and single-character operators:
  - `EQ` (`==`), `NEQ` (`!=`), `LT` (`<`), `LTE` (`<=`), `GT` (`>`), `GTE` (`>=`)
  - `AND` (`&&`), `OR` (`||`), `BANG` (`!`)
  - `COMMA` (`,`)
- Tokenizer rules:
  - `=` followed by `=` → `EQ` (`==`); otherwise `ASSIGN` (`=`).
  - `!` followed by `=` → `NEQ` (`!=`); otherwise `BANG` (`!`).
  - `<` followed by `=` → `LTE` (`<=`); otherwise `LT` (`<`).
  - `>` followed by `=` → `GTE` (`>=`); otherwise `GT` (`>`).
  - `&` must be followed by `&` → `AND` (`&&`); lone `&` throws `LexicalError("Unexpected character: '&'")`.
  - `|` must be followed by `|` → `OR` (`||`); lone `|` throws `LexicalError("Unexpected character: '|'")`.
- New keywords:
  - `CANMOVE` (`canmove`)
  - `MIN` (`min`), `MAX` (`max`), `ABS` (`abs`)

#### Operator Precedence & Semantics (Lowest → Highest)
All boolean results evaluate to `1` (true) or `0` (false). Truthiness remains `value > 0` for `if`, `while`, `&&`, `||`, `!`.

1. `OrExpr`: `AndExpr ( "||" AndExpr )*` — **short-circuit**: evaluates left; if `> 0`, returns `1` immediately without evaluating right; else evaluates right and returns `(right > 0) ? 1 : 0`.
2. `AndExpr`: `EqualityExpr ( "&&" EqualityExpr )*` — **short-circuit**: evaluates left; if `<= 0`, returns `0` immediately without evaluating right; else evaluates right and returns `(right > 0) ? 1 : 0`.
3. `EqualityExpr`: `RelationalExpr ( ( "==" | "!=" ) RelationalExpr )*` — returns `1` or `0`.
4. `RelationalExpr`: `AdditiveExpr ( ( "<" | "<=" | ">" | ">=" ) AdditiveExpr )*` — returns `1` or `0`.
5. `AdditiveExpr`: `MultiplicativeExpr ( ( "+" | "-" ) MultiplicativeExpr )*` (existing `parseExpr`).
6. `MultiplicativeExpr`: `UnaryExpr ( ( "*" | "/" | "%" ) UnaryExpr )*` (existing `parseTerm`).
7. `UnaryExpr`: `"!" UnaryExpr | PowerExpr` — `!expr` evaluates `expr` and returns `val <= 0 ? 1 : 0`. *(Note: unary `-` remains disallowed per `PlanParserTest`.)*
8. `PowerExpr`: `PrimaryExpr ( "^" UnaryExpr )?` (right-associative, so `2 ^ 3 ^ 3` = `2 ^ (3 ^ 3)` and `!2 ^ 2` = `!(2 ^ 2)` while `2 ^ !0` = `2 ^ 1`).
9. `PrimaryExpr`:
   - `NUMBER` | `IDENTIFIER` | `"(" Expr ")"` | `"opponent"` | `"nearby" Dir`
   - `"canmove" Dir` → `InfoExpr.canMove(dir)`
   - `"min" "(" Expr "," Expr ")"` → `MathFuncExpr(MIN, a, b)`
   - `"max" "(" Expr "," Expr ")"` → `MathFuncExpr(MAX, a, b)`
   - `"abs" "(" Expr ")"` → `MathFuncExpr(ABS, a)` (guarded against `Integer.MIN_VALUE` overflow via `EvalError`)

#### New AST Nodes (`com.hexscript.lang.ast`)
- `LogicalExpr(Expr left, Operator op, Expr right)` for `AND`, `OR` (short-circuiting).
- `CompareExpr(Expr left, Operator op, Expr right)` for `EQ`, `NEQ`, `LT`, `LTE`, `GT`, `GTE`.
- `UnaryNotExpr(Expr operand)` for `!`.
- `MathFuncExpr(Func func, Expr first, Expr second)` for `MIN`, `MAX`, `ABS`.
- Extend `InfoExpr.Kind` with `CANMOVE`.

#### New Built-in Special Variables & `GameContext`
- Extend `GameContext`:
  - `int turn()` — returns `realTurn` (`0` before first `startTurn()`).
  - `int centerRow()` — returns `players.get(seatIndex).centerRow()`.
  - `int centerCol()` — returns `players.get(seatIndex).centerCol()`.
  - `int canMove(Direction direction)` — returns `1` if `HexGrid.step(...)` is present AND `!territory.regionAt(next).isOwnedByOpponent(seatIndex)`, else `0`.
- Extend `IdentifierExpr.SPECIAL_READERS`:
  - `"turn"` → `GameContext::turn`
  - `"centerrow"` → `GameContext::centerRow`
  - `"centercol"` → `GameContext::centerCol`
- Existing `AssignStmt` automatically ignores writes to these read-only built-ins.

### 4.2 Client-Side Fog-Safe Dry-Run Simulator (`turnSimulator.ts`)
- Create `apps/web/src/lib/turnSimulator.ts` exposing:
  ```ts
  export interface SimStep {
    line: number;
    type: "MOVE" | "INVEST" | "COLLECT" | "SHOOT" | "RELOCATE" | "DONE";
    fromRow: number;
    fromCol: number;
    toRow: number;
    toCol: number;
    outcome: "OK" | "SKIPPED" | "UNCONFIRMED_FOG" | "ERROR";
    summary: string;
    cost: number;
  }

  export interface TurnSimulationResult {
    valid: boolean;
    diagnostics: SyntaxDiagnostic[];
    runtimeError: string | null;
    stepLimitReached: boolean;
    estimateMode: "CURRENT_TURN" | "INITIAL_TURN_1" | "NEXT_TURN_ESTIMATE";
    simulatedTurn: number;
    revCostDeducted: number;
    revCostInsufficient: boolean;
    steps: SimStep[];
    finalCrewRow: number;
    finalCrewCol: number;
    startBudget: number;
    endBudget: number;
    finalVariables: Record<string, number>;
  }
  ```
- **Simulation Rules (matching `GameEngine`, `GameSession`, `Region`, & `PlanExecutor`):**
  - **Initial state, `revCost`, and Turn/Interest alignment:**
    - `INIT_PLANNING`: `estimateMode = "INITIAL_TURN_1"`, `simulatedTurn = 1`, `revCostDeducted = 0`, `crew` at `cityCenter`, no additional interest (`ln(1) == 0`).
    - `REVISION` when `activeSeatIndex === viewerSeat`: `estimateMode = "CURRENT_TURN"`, `simulatedTurn = room.realTurn`, `crew` is already at `cityCenter` with current turn's interest applied. If `isDirty` (edited draft differs from `room.myPlan`) and `config.revCost > 0`:
      - If `viewerBudget >= config.revCost`: deduct `revCostDeducted = config.revCost` before executing step 1 (`startBudget = viewerBudget`, execution starts with `viewerBudget - revCost`).
      - Else: set `revCostInsufficient = true`, `runtimeError = "Insufficient budget to revise construction plan (requires <revCost>)"`, and return 0 steps.
    - `EXECUTING`, `LOBBY`, or opponent's `REVISION` turn: `estimateMode = "NEXT_TURN_ESTIMATE"`, `revCostDeducted = 0` (or optionally shows pending `revCost` note if dirty), `crew` starts at `cityCenter`, and `simulatedTurn` matches `GameEngine.startTurn()` round-wrap rule:
      - If `room.realTurn === 0` → `simulatedTurn = 1`;
      - Else if `viewerSeat <= room.activeSeatIndex` (turn order wraps past Seat 0) → `simulatedTurn = room.realTurn + 1`;
      - Else (`viewerSeat > room.activeSeatIndex`) → `simulatedTurn = room.realTurn`.
      - Port `Region.interestRate(turn)` (`interestPct * Math.log10(deposit) * Math.log(turn)`) and `Region.applyInterest(turn)` identically to TypeScript, and pre-apply turn-start interest onto the viewer's visible `OWNED` tiles before executing step 1 in `NEXT_TURN_ESTIMATE`.
  - Clones visible `room.tiles` into a mutable local map for the dry run so simulated `invest` / `collect` / `shoot` updates deposits locally across steps within that single simulated turn!
  - Fog safety:
    - If `targetTile.visibility === "FOG"`: `canmove` returns `1` (optimistic/unknown), `move` advances the ghost crew onto it with `outcome: "UNCONFIRMED_FOG"`, and `opponent`/`nearby` only detect visible enemy tiles (`visibility === "ENEMY"` or `visibility === "SCOUTED"` with `ownerSeat !== viewerSeat`).
  - Deterministic `random` preview: accept `randomSeedValue?: number` (defaults to `0`, with a compact `"Rand:"` input/toggle `0` / `random` in the simulator popover).
  - Step cap: respects `room.config.maxStatementsPerTurn` and `MAX_WHILE_ITERATIONS = 10_000`.

### 4.3 Simulator UI (`HexScriptEditor.tsx`, `HexBoard.tsx`, `PlayWorkspace.tsx`)
- **Simulator Trigger & Summary Bar (`HexScriptEditor.tsx`):**
  - Add **"Simulate"** button (`FlaskConical` / `PlayCircle` icon) next to `Check Syntax` (disabled only when `spectator` or empty/invalid syntax).
  - When active, show a compact **"Dry-Run Preview"** banner below the editor toolbar:
    - Predicted actions count, `Budget: start → end (Δ)`, final crew `(row, col)`, any `"Unconfirmed (Fog)"` step warning, and a **"Clear Preview"** (`X`) button.
    - Clicking a simulated step in a collapsible step list highlights that hex and line in Monaco.
- **Ghost Trajectory Overlay (`HexBoard.tsx`):**
  - Accept optional `simulationPreview?: TurnSimulationResult | null`.
  - Render a translucent SVG layer (`data-testid="hex-sim-preview-layer"`, `pointerEvents="none"`):
    - Dashed cyan polyline connecting each `MOVE` segment from start to final crew position, with step numbers (`1`, `2`, ...) or directional arrowheads.
    - Target ring markers for simulated `INVEST` (emerald dashed), `COLLECT` (amber dashed), `SHOOT` (rose dashed beam), `RELOCATE` (indigo ring), and `UNCONFIRMED_FOG` (dotted slate/amber warning badge).
  - Automatically clear simulation preview when `phase` transitions into `EXECUTING` or `GAME_OVER` or when user clicks **"Clear Preview"**.

### 4.4 IDE, Presets & Docs Updates
- `apps/web/src/lib/hexscriptLanguage.ts`:
  - Add `canmove`, `min`, `max`, `abs`, `turn`, `centerrow`, `centercol` to Monarch tokens (`radarQueries` / `builtinVariables` / `functions`) and Monaco completion items with parameter hints/docs, plus highlight operators `==`, `!=`, `<`, `<=`, `>`, `>=`, `&&`, `||`, `!`.
- `apps/web/src/components/game/HexScriptCheatSheet.tsx`:
  - Document comparison/logic operators, `min/max/abs`, `canmove <dir>`, `turn`, `centerrow`, `centercol`, and add 1–2 modern concise snippets (e.g., `"Safe Expand"` using `canmove` and `<`/`>`).
- `docs/language-spec.md` and `apps/web/src/app/how-to-play/page.tsx`:
  - Update grammar EBNF, precedence table, built-in variables table, and examples.

---

## 5. What's Left to the Builder

- Exact SVG arrowhead/polyline styling and badge sizing for `hex-sim-preview-layer` in `HexBoard.tsx`.
- Exact helper design for syncing `hexscriptValidator.ts` AST types with `turnSimulator.ts` so the TypeScript parser is written once and shared by both the live linter and the dry-run simulator.
- Comprehensive cross-parity unit tests verifying identical evaluation between Java (`PlanParserTest`, `PlanExecutorTest`) and TypeScript (`hexscriptValidator.test.ts`, `turnSimulator.test.ts`).
