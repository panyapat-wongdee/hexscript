# Phase 2: HexScript Language Expansion & Dry-Run Turn Simulator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expand HexScript's DSL across both Java and TypeScript with comparison/logical operators, `min`/`max`/`abs`, `turn`/`centerrow`/`centercol`, and `canmove <dir>`, and ship a 100% client-side, Fog-of-War-safe 1-turn Dry-Run Simulator with live SVG trajectory previews on `HexBoard`.

**Architecture:** Backend (`apps/server`) extends `TokenType`, `PlanTokenizer`, AST nodes, `PlanParser`, `GameContext`, and `GameEngine.SeatContext` with strict 32-bit overflow guards and short-circuit boolean semantics (`1` / `0`). Frontend (`apps/web`) evolves `hexscriptValidator.ts` into a shared tokenizer + AST parser consumed by both the 200ms live linter and the new `turnSimulator.ts` (which mirrors `PlanExecutor`, `GameEngine`, and `Region` interest formulas locally on `RoomViewResponse` without server calls or Fog leaks), rendered via `HexBoard` SVG overlay and `HexScriptEditor` preview controls.

**Tech Stack:** Java 25, Spring Boot 4.2.0, JUnit 5, Next.js 16, React 19, TypeScript (strict), Monaco Editor, Zustand, Vitest, React Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-02-phase2-language-simulator-design.md`

## Global Constraints
- **100% Backward Compatibility:** All existing `AllPlanTestFiles/**`, `ConstructionPlan.txt`, and `PlanParserTest` invariants (mandatory `else`, no unary `-`, leading `_` rejected as `Unexpected character: '_'`, `10x` tokenized as `NUMBER` + `IDENTIFIER`, `MAX_AST_DEPTH = 256`, `MAX_WHILE_ITERATIONS = 10_000`) MUST remain preserved.
- **Exact Java ↔ TypeScript Parity:** Precedence (`||` < `&&` < `== !=` < `< <= > >=` < `+ -` < `* / %` < `!` < `^` (right-assoc) < Primary), truthiness (`> 0`), 32-bit signed overflow checks (`abs(Integer.MIN_VALUE)` throws `EvalError`), and UPBEAT 1-budget fee rules MUST match identically between Java and TypeScript.
- **Zero Fog-of-War Side-Channel Leaks:** `turnSimulator.ts` must ONLY read viewer-visible `RoomViewResponse` data. On `visibility === "FOG"` tiles, `canmove` optimistically returns `1` and `move` marks `outcome: "UNCONFIRMED_FOG"`. `opponent` and `nearby` only inspect visible `ENEMY` tiles (`visibility === "ENEMY"` or known enemy owner).
- **Short-Circuit Semantics:** `&&` (`left <= 0 ? 0 : right > 0 ? 1 : 0`) and `||` (`left > 0 ? 1 : right > 0 ? 1 : 0`) MUST NOT evaluate `right` when `left` decides the result (preventing division by zero like `x != 0 && (100 / x) > 5`).

## Review Focus
1. **Precedence of unary `!` vs `^`**: `!2 ^ 2` parses as `!(2 ^ 2)` (`0`), while `2 ^ !0` parses as `2 ^ 1` (`2`). Verify in both Java `PlanParserTest` and TS `hexscriptValidator.test.ts`.
2. **Short-circuit avoids runtime error**: `x = 0\nif (x != 0 && 10 / x > 1) then invest 1 else done` MUST evaluate cleanly without division-by-zero `EvalError` in both `PlanExecutor` and `turnSimulator.ts`.
3. **`abs(0 - 2147483647 - 1)`**: `abs(Integer.MIN_VALUE)` cannot be represented as signed 32-bit int and MUST produce `EvalError` cleanly (`runtimeError` in executor & simulator).
4. **Fog-safety during 2P Dry-Run**: Stepping onto a `FOG` tile produces `outcome: "UNCONFIRMED_FOG"`, never inspects hidden server coordinates, and clears automatically if the room enters `EXECUTING` or `GAME_OVER`.
5. **Turn-start interest & `revCost` in Simulator**: Editing a dirty draft during viewer's `REVISION` deducts `revCost` once before simulated step 1 (or reports `revCostInsufficient: true` without running steps), whereas `NEXT_TURN_ESTIMATE` uses round-wrap turn math + `Region.interestRate(turn)` before step 1.

---

### Task 1: Backend Lexer & Tokens (`TokenType`, `PlanTokenizer`)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/lang/TokenType.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanTokenizer.java`
- Test: `apps/server/src/test/java/com/hexscript/lang/PlanParserTest.java`

**Interfaces:**
- Produces:
  - `TokenType`: `EQ`, `NEQ`, `LT`, `LTE`, `GT`, `GTE`, `AND`, `OR`, `BANG`, `COMMA`, `CANMOVE`, `MIN`, `MAX`, `ABS`
  - `PlanTokenizer.tokenize(String)` supporting `==`, `!=`, `<`, `<=`, `>`, `>=`, `&&`, `||`, `!`, `,`, `canmove`, `min`, `max`, `abs`

- [ ] **Step 1: Write failing tokenizer tests in `PlanParserTest.java`**

Add `tokenizesNewComparisonLogicalCommaAndMathTokensAndRejectsLoneAmpOrPipe()`:
- Tokenize `"a == 1 != 2 < 3 <= 4 > 5 >= 6 && !0 || min(a, max(b, abs(0 - 3))) + canmove up"` and verify exact `TokenType` sequence.
- Assert `PlanTokenizer.tokenize("a & b")` throws `LexicalError` containing `'&'` and `"a | b"` throws `LexicalError` containing `'|'`.

- [ ] **Step 2: Run test to verify failure**

Run: `cd apps/server && .\gradlew.bat test --tests "com.hexscript.lang.PlanParserTest" --no-daemon`
Expected: FAIL (missing `TokenType` enum values).

- [ ] **Step 3: Implement tokens in `TokenType.java` and `PlanTokenizer.java`**

- Add `CANMOVE`, `MIN`, `MAX`, `ABS`, `EQ`, `NEQ`, `LT`, `LTE`, `GT`, `GTE`, `AND`, `OR`, `BANG`, `COMMA` to `TokenType`.
- Update `KEYWORDS` map in `PlanTokenizer` (`"canmove"`, `"min"`, `"max"`, `"abs"`).
- Update `switch (ch)` in `PlanTokenizer`: lookahead `peekNext()` for `=` (`EQ`/`ASSIGN`), `!` (`NEQ`/`BANG`), `<` (`LTE`/`LT`), `>` (`GTE`/`GT`), `&` (`AND` if next `&` else throw `LexicalError("Unexpected character: '&'")`), `|` (`OR` if next `|` else throw `LexicalError("Unexpected character: '|'")`), `,` (`COMMA`).

- [ ] **Step 4: Run test to verify pass**

Run: `cd apps/server && .\gradlew.bat test --tests "com.hexscript.lang.PlanParserTest" --no-daemon`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/main/java/com/hexscript/lang/TokenType.java apps/server/src/main/java/com/hexscript/lang/PlanTokenizer.java apps/server/src/test/java/com/hexscript/lang/PlanParserTest.java
git commit -m "feat(lang): add comparison, logical, comma, canmove, and math tokens"
```

---

### Task 2: Backend AST Nodes & Parser Precedence

**Files:**
- Create: `apps/server/src/main/java/com/hexscript/lang/ast/CompareExpr.java`
- Create: `apps/server/src/main/java/com/hexscript/lang/ast/LogicalExpr.java`
- Create: `apps/server/src/main/java/com/hexscript/lang/ast/UnaryNotExpr.java`
- Create: `apps/server/src/main/java/com/hexscript/lang/ast/MathFuncExpr.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/InfoExpr.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanParser.java`
- Test: `apps/server/src/test/java/com/hexscript/lang/PlanParserTest.java`
- Test: `apps/server/src/test/java/com/hexscript/lang/PlanExecutorTest.java`

**Interfaces:**
- Consumes: Task 1 `TokenType`
- Produces:
  - `CompareExpr(Expr left, Operator op, Expr right)` (`EQ`, `NEQ`, `LT`, `LTE`, `GT`, `GTE`)
  - `LogicalExpr(Expr left, Operator op, Expr right)` (`AND`, `OR`)
  - `UnaryNotExpr(Expr operand)`
  - `MathFuncExpr(Func func, Expr first, Expr second)` (`MIN`, `MAX`, `ABS`)
  - `InfoExpr.Kind.CANMOVE` + `InfoExpr.canMove(Direction)`

- [ ] **Step 1: Write failing parser & evaluator tests in `PlanParserTest.java` and `PlanExecutorTest.java`**

- `PlanParserTest`: verify operator precedence (`1 + 2 == 3 && 4 < 5 || !0`), unary `!` vs `^` (`!2 ^ 2` → `0`, `2 ^ !0` → `2`), `min(1, 2)`, `max(1, 2)`, `abs(0 - 5)`, `canmove upright`, and errors on `min(1)` (missing `,`), `abs(1, 2)` (extra arg).
- `PlanExecutorTest`: verify short-circuit (`x = 0\nif (x != 0 && 10 / x > 1) then invest 1 else done` finishes with `done` and zero `runtimeError`; `1 || (10 / 0)` returns `1` without error) and `abs(0 - 2147483647 - 1)` sets `runtimeError` containing `"overflow"`.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd apps/server && .\gradlew.bat test --tests "com.hexscript.lang.*" --no-daemon`
Expected: FAIL.

- [ ] **Step 3: Implement AST classes and `PlanParser` precedence chain**

- Create `CompareExpr`, `LogicalExpr` (short-circuit), `UnaryNotExpr` (`operand.eval(...) <= 0 ? 1 : 0`), and `MathFuncExpr` (calling `Math.min`, `Math.max`, and checking `v == Integer.MIN_VALUE` before `Math.abs` -> `EvalError("Integer overflow in abs()")`).
- Extend `InfoExpr` with `CANMOVE` and factory `InfoExpr.canMove(Direction)` (delegating to `ctx.canMove(direction)` — add stub or default in `PlanExecutorTest.StubGameContext` temporarily or coordinate interface method cleanly).
- Note: To keep this task green on its own commit, also add `default int canMove(Direction dir) { return 1; }`? Better: implement `GameContext.canMove(Direction)` (or add Task 3's `GameContext` signature here vs keep Task 2/3 atomic). Wait: adding `canMove(Direction)` on `GameContext` causes `GameEngine.SeatContext` and `PlanExecutorTest.StubGameContext` to need it at compile time! **Decision:** Add a `default int canMove(Direction direction)` method in `GameContext` temporarily if needed, OR fold `GameContext.canMove` cleanly into Task 3 and have `GameContext` updated here? No — clean Java compiles cleanly if Task 2 adds `GameContext` (`turn`, `centerRow`, `centerCol`, `canMove`) OR Task 2 creates the AST/Parser and Task 3 wires `GameContext`? Wait: `InfoExpr` calls `ctx.canMove(direction)`, which won't compile unless `GameContext` declares `canMove`! So put `GameContext`, `SeatContext`, `IdentifierExpr.SPECIAL_READERS`, and `StubGameContext` into **Task 3** OR move `GameContext.canMove` into **Task 2** and `turn/centerRow/centerCol` into **Task 3** — better yet, fold `GameContext` + `SPECIAL_READERS` cleanly or keep Task 2 for `Compare`/`Logical`/`UnaryNot`/`MathFunc` and Task 3 for `canmove` + `turn` + `centerrow` + `centercol`! Wait: check `PlanParser` grammar: putting `Compare`, `Logical`, `UnaryNot`, `MathFunc` in Task 2 and `canmove` + `turn` + `centerrow` + `centercol` (`InfoExpr`, `IdentifierExpr`, `GameContext`, `GameEngine`) in **Task 3** makes EVERY task compile cleanly with zero temporary `default` hacks! Let's structure Task 2 & Task 3 that exact clean way.
- Update `PlanParser` chain: `parseExpression()` → `parseOrExpr()` → `parseAndExpr()` → `parseEqualityExpr()` → `parseRelationalExpr()` → `parseAdditiveExpr()` → `parseMultiplicativeExpr()` → `parseUnaryExpr()` → `parsePowerExpr()` → `parsePrimaryExpr()`, guarding recursion depth on statements, right-assoc `^`, `(`, and `min`/`max`/`abs` call arguments.

- [ ] **Step 4: Run tests to verify pass**

Run: `cd apps/server && .\gradlew.bat test --tests "com.hexscript.lang.*" --no-daemon`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/main/java/com/hexscript/lang/PlanParser.java apps/server/src/main/java/com/hexscript/lang/ast/*.java apps/server/src/test/java/com/hexscript/lang/*.java
git commit -m "feat(lang): add CompareExpr, LogicalExpr, UnaryNotExpr, MathFuncExpr and updated precedence"
```

---

### Task 3: Spatial Sensor `canmove` & Built-in Variables (`turn`, `centerrow`, `centercol`)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameContext.java`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameEngine.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/InfoExpr.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/IdentifierExpr.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanParser.java`
- Test: `apps/server/src/test/java/com/hexscript/lang/PlanExecutorTest.java`
- Test: `apps/server/src/test/java/com/hexscript/engine/GameEngineTest.java`

**Interfaces:**
- Consumes: Task 1 `TokenType.CANMOVE`
- Produces:
  - `GameContext`: `turn()`, `centerRow()`, `centerCol()`, `canMove(Direction)`
  - `InfoExpr.Kind.CANMOVE`, `IdentifierExpr.SPECIAL_READERS` (`"turn"`, `"centerrow"`, `"centercol"`)

- [ ] **Step 1: Write failing tests in `PlanExecutorTest.java` and `GameEngineTest.java`**

- In `GameEngineTest`: `canmoveAndBuiltInCenterAndTurnVarsMatchEngineState()`:
  - Verify `turn == 0` before `startTurn()`, `1` on round 1, `2` on round 2.
  - Verify `centerrow` & `centercol` equal player's `cityCenter` even after `crew` moves or `relocate` runs!
  - Verify `canMove(dir)` returns `0` when stepping off-grid (e.g., `UP` from `(0, 0)`), `0` when adjacent tile is owned by an opponent, and `1` when adjacent tile is neutral or self-owned.
  - Execute a script using `turn`, `centerrow`, `centercol`, `canmove`, `==`, `&&`, `min`, `max`, `abs` through `GameEngine`.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd apps/server && .\gradlew.bat test --tests "com.hexscript.lang.*" --tests "com.hexscript.engine.GameEngineTest" --no-daemon`
Expected: FAIL.

- [ ] **Step 3: Implement `GameContext`, `GameEngine.SeatContext`, `InfoExpr.CANMOVE`, `IdentifierExpr`, and `PlanParser` `CANMOVE` case**

- Add `int turn()`, `int centerRow()`, `int centerCol()`, `int canMove(Direction direction)` to `GameContext`.
- Implement in `GameEngine.SeatContext` and `PlanExecutorTest.StubGameContext`.
- Add `"turn"`, `"centerrow"`, `"centercol"` to `IdentifierExpr.SPECIAL_READERS`.
- Add `CANMOVE` to `InfoExpr` and `PlanParser.parsePrimaryExpr()`.

- [ ] **Step 4: Run full backend test suite**

Run: `cd apps/server && .\gradlew.bat test --no-daemon`
Expected: All backend tests (including `AllPlanTestFiles` & `ConstructionPlan.txt`) PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/main/java/com/hexscript/engine/GameContext.java apps/server/src/main/java/com/hexscript/engine/GameEngine.java apps/server/src/main/java/com/hexscript/lang/PlanParser.java apps/server/src/main/java/com/hexscript/lang/ast/InfoExpr.java apps/server/src/main/java/com/hexscript/lang/ast/IdentifierExpr.java apps/server/src/test/java/com/hexscript/lang/PlanExecutorTest.java apps/server/src/test/java/com/hexscript/engine/GameEngineTest.java
git commit -m "feat(engine,lang): add canmove sensor and turn/centerrow/centercol built-in vars"
```

---

### Task 4: Frontend Shared Tokenizer, AST Builder & Phase 2 Validator (`hexscriptValidator.ts`)

**Files:**
- Modify: `apps/web/src/lib/hexscriptValidator.ts`
- Modify: `apps/web/src/lib/__tests__/hexscriptValidator.test.ts`

**Interfaces:**
- Produces:
  - Exported TS AST types (`HexProgram`, `HexStatement`, `HexExpr`)
  - `parseHexScript(source: string): HexProgram` (throws `HexSyntaxError`)
  - Updated `validateHexScript(source: string): SyntaxDiagnostic[]` supporting `==`, `!=`, `<`, `<=`, `>`, `>=`, `&&`, `||`, `!`, `,`, `canmove`, `min`, `max`, `abs`

- [ ] **Step 1: Write failing tests in `hexscriptValidator.test.ts`**

- Verify valid Phase 2 expressions & AST parsing: `if (turn >= 2 && canmove upright && !opponent) then x = min(budget, max(100, abs(centerrow - currow))) else done`.
- Verify `!2 ^ 2` parses with `UnaryNotExpr` wrapping `PowerExpr(2, 2)` and `2 ^ !0` parses with `PowerExpr(2, UnaryNotExpr(0))`.
- Verify errors on lone `&`, lone `|`, wrong arity `min(1)`, `abs(1, 2)`, reserved assignment `turn = 5` / `min = 3`? Wait: `MIN`, `MAX`, `ABS`, `CANMOVE` are keywords, while `turn`, `centerrow`, `centercol` are `IDENTIFIER`s (assignments allowed syntactically and ignored at runtime just like Java `budget = 1` — confirm `IdentifierExpr.SPECIAL_READERS`!).

- [ ] **Step 2: Run tests to verify failure**

Run: `cd apps/web && npm.cmd run test:run -- src/lib/__tests__/hexscriptValidator.test.ts`
Expected: FAIL.

- [ ] **Step 3: Upgrade `hexscriptValidator.ts` to emit immutable AST + support all Phase 2 tokens & precedence**

- Keep `validateHexScript(source)` calling `parseHexScript(source)` cleanly and preserving exact `MAX_AST_DEPTH = 256` counting parity with `PlanParser`.

- [ ] **Step 4: Run tests to verify pass**

Run: `cd apps/web && npm.cmd run test:run -- src/lib/__tests__/hexscriptValidator.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/hexscriptValidator.ts apps/web/src/lib/__tests__/hexscriptValidator.test.ts
git commit -m "feat(web): extend hexscriptValidator into shared Phase 2 tokenizer and AST parser"
```

---

### Task 5: Client-Side Fog-Safe Dry-Run Turn Simulator (`turnSimulator.ts`)

**Files:**
- Create: `apps/web/src/lib/turnSimulator.ts`
- Create: `apps/web/src/lib/__tests__/turnSimulator.test.ts`

**Interfaces:**
- Consumes: `parseHexScript` (`hexscriptValidator.ts`), `stepHexCoord`, `hexShortestDistance` (`hexGeometry.ts`)
- Produces:
  - `SimStep`, `TurnSimulationResult`, `SimulateTurnOptions`
  - `simulateTurnPreview(options: SimulateTurnOptions): TurnSimulationResult`

- [ ] **Step 1: Write comprehensive unit & parity tests in `turnSimulator.test.ts`**

Test every simulator contract rule:
1. Syntax error input returns `valid: false`, `diagnostics`, 0 steps.
2. **Short-circuit & math parity:** `x = 0\nif (x != 0 && 10 / x > 1) then invest 1 else done` → `valid: true`, `runtimeError: null`; `!2 ^ 2` → `0`, `2 ^ !0` → `2`; `abs(0 - 2147483647 - 1)` → `runtimeError` containing `"overflow"`.
3. **1-budget UPBEAT action fees & local tile state:** Sequential `move`, `invest`, `collect`, `shoot`, `relocate` update simulated budget & tile deposits accurately across steps (respecting `maxDeposit`).
4. **Fog-of-War safety:** On `visibility === "FOG"`, `canmove` returns `1`, `move` records `outcome: "UNCONFIRMED_FOG"`, and `opponent`/`nearby` never read hidden tiles.
5. **Phase modes, `revCost`, and Turn-Start Interest:**
   - `INIT_PLANNING`: `estimateMode = "INITIAL_TURN_1"`, `simulatedTurn = 1`, `revCostDeducted = 0`.
   - Active `REVISION` with dirty script (`draftPlan !== myPlan`) & `revCost = 100`: deducts `100` before step 1 (`revCostDeducted = 100`); if `budget < 100`, returns `revCostInsufficient: true` with 0 steps.
   - `EXECUTING` or inactive `REVISION`: `estimateMode = "NEXT_TURN_ESTIMATE"`, computes wrapped `simulatedTurn` (`viewerSeat <= activeSeatIndex ? realTurn + 1 : realTurn`), applies `Region.interestRate(turn)` (`interestPct * Math.log10(deposit) * Math.log(turn)`) to visible `OWNED` tiles before step 1.
6. **`randomSeedValue`:** Evaluates `random` deterministically using provided seed (`0` default or custom).

- [ ] **Step 2: Run test to verify failure**

Run: `cd apps/web && npm.cmd run test:run -- src/lib/__tests__/turnSimulator.test.ts`
Expected: FAIL (`Cannot find module '@/lib/turnSimulator'`).

- [ ] **Step 3: Implement `turnSimulator.ts`**

Implement frame-stack AST interpreter matching `PlanExecutor.java` (`MAX_WHILE_ITERATIONS = 10_000`, `config.maxStatementsPerTurn`, 32-bit `toInt32`/overflow checks), `GameEngine` fee/action semantics, `computeOpponent`/`computeNearby`/`canMove`, and `Region` interest math.

- [ ] **Step 4: Run test to verify pass**

Run: `cd apps/web && npm.cmd run test:run -- src/lib/__tests__/turnSimulator.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/turnSimulator.ts apps/web/src/lib/__tests__/turnSimulator.test.ts
git commit -m "feat(web): implement client-side Fog-safe 1-turn HexScript dry-run simulator"
```

---

### Task 6: Monaco Language Grammar & Autocomplete Updates (`hexscriptLanguage.ts`)

**Files:**
- Modify: `apps/web/src/lib/hexscriptLanguage.ts`
- Modify: `apps/web/src/lib/__tests__/hexscriptLanguage.test.ts`

**Interfaces:**
- Produces: Updated `HEXSCRIPT_KEYWORDS`, `HEXSCRIPT_BUILTIN_VARS`, `HEXSCRIPT_FUNCTIONS`, `HEXSCRIPT_MONARCH_TOKENS`, and Monaco completion items for `canmove`, `min`, `max`, `abs`, `turn`, `centerrow`, `centercol`, plus `==`, `!=`, `<`, `<=`, `>`, `>=`, `&&`, `||`, `!`.

- [ ] **Step 1: Write failing tests in `hexscriptLanguage.test.ts`**

Assert `HEXSCRIPT_MONARCH_TOKENS` includes `canmove`, `min`, `max`, `abs`, `turn`, `centerrow`, `centercol`, and `operators` includes `==`, `!=`, `<=`, `>=`, `&&`, `||`, `!`, `<`, `>`, and completion items cover every new built-in/function/sensor.

- [ ] **Step 2: Run test to verify failure**

Run: `cd apps/web && npm.cmd run test:run -- src/lib/__tests__/hexscriptLanguage.test.ts`
Expected: FAIL.

- [ ] **Step 3: Update `hexscriptLanguage.ts`**

Add new Monarch categories/tokens, operators/symbols regex, and detailed autocomplete entries (`min(a, b)`, `max(a, b)`, `abs(a)`, `canmove`, `turn`, `centerrow`, `centercol`).

- [ ] **Step 4: Run test to verify pass**

Run: `cd apps/web && npm.cmd run test:run -- src/lib/__tests__/hexscriptLanguage.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/hexscriptLanguage.ts apps/web/src/lib/__tests__/hexscriptLanguage.test.ts
git commit -m "feat(web): update Monaco syntax highlighting and completions for Phase 2 DSL"
```

---

### Task 7: `HexBoard.tsx` Ghost Trajectory Overlay (`hex-sim-preview-layer`)

**Files:**
- Modify: `apps/web/src/components/game/HexBoard.tsx`
- Modify: `apps/web/src/components/game/__tests__/HexBoard.test.tsx`

**Interfaces:**
- Consumes: `TurnSimulationResult` (`turnSimulator.ts`)
- Produces: Optional `simulationPreview?: TurnSimulationResult | null` prop on `HexBoard`, rendering `<g data-testid="hex-sim-preview-layer">` (`pointer-events-none`) above VFX/tiles.

- [ ] **Step 1: Write failing tests in `HexBoard.test.tsx`**

Render `<HexBoard ... simulationPreview={mockPreview} />` containing `MOVE`, `INVEST`, `SHOOT`, and an `UNCONFIRMED_FOG` move:
- Assert `[data-testid="hex-sim-preview-layer"]` is rendered with SVG path/line and step badge (`1`, `2`, ...) and Fog badge (`?`).
- Assert layer has `pointer-events-none`.
- When `simulationPreview={null}`, assert layer is absent.

- [ ] **Step 2: Run test to verify failure**

Run: `cd apps/web && npm.cmd run test:run -- src/components/game/__tests__/HexBoard.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `hex-sim-preview-layer` in `HexBoard.tsx`**

Render dashed cyan movement segments with directional arrowheads/step badges, dashed target rings (`INVEST` emerald, `COLLECT` amber, `SHOOT` rose dashed beam, `RELOCATE` indigo ring), and `UNCONFIRMED_FOG` amber `?` pill.

- [ ] **Step 4: Run test to verify pass**

Run: `cd apps/web && npm.cmd run test:run -- src/components/game/__tests__/HexBoard.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/game/HexBoard.tsx apps/web/src/components/game/__tests__/HexBoard.test.tsx
git commit -m "feat(web): render SVG dry-run trajectory and action preview overlay on HexBoard"
```

---

### Task 8: Simulator Controls & Summary Panel (`HexScriptEditor.tsx`, `PlayWorkspace.tsx`)

**Files:**
- Modify: `apps/web/src/components/game/HexScriptEditor.tsx`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Modify: `apps/web/src/components/game/__tests__/HexScriptEditor.test.tsx`
- Modify: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`

**Interfaces:**
- Consumes: `simulateTurnPreview` (`turnSimulator.ts`), `HexBoard` `simulationPreview`
- Produces: **Simulate** button, **Dry-Run Preview** bar (`start → end` budget, final coord, `"Rand:"` toggle, clickable step list jumping to hex & line, **Clear Preview**), auto-clearing on `EXECUTING` or `GAME_OVER`.

- [ ] **Step 1: Write failing tests in `HexScriptEditor.test.tsx` and `PlayWorkspace.test.tsx`**

- In `HexScriptEditor.test.tsx`: assert clicking **Simulate** triggers `onSimulate`, active preview renders summary (`Budget: ... → ...`, step list), clicking a step calls `onSelectSimStep`, and **Clear Preview** clears it.
- In `PlayWorkspace.test.tsx`: click **Simulate** → verify `hex-sim-preview-layer` renders on `HexBoard` and summary shows predicted delta; transition snapshot `phase` to `"EXECUTING"` → verify preview clears automatically.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd apps/web && npm.cmd run test:run -- src/components/game/__tests__/HexScriptEditor.test.tsx src/components/game/__tests__/PlayWorkspace.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Wire simulator state & UI into `PlayWorkspace.tsx` and `HexScriptEditor.tsx`**

Compute `simulateTurnPreview(...)` on **Simulate** click in `PlayWorkspace` (passing `room`, `draftPlan`, `isDirty`, `randomSeed`), pass `simulationPreview` to `HexBoard` and `HexScriptEditor`, clear when `phase` transitions to `"EXECUTING"` or `"GAME_OVER"` or when user edits/clears preview.

- [ ] **Step 4: Run tests to verify pass**

Run: `cd apps/web && npm.cmd run test:run -- src/components/game/__tests__/HexScriptEditor.test.tsx src/components/game/__tests__/PlayWorkspace.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/game/HexScriptEditor.tsx apps/web/src/components/game/PlayWorkspace.tsx apps/web/src/components/game/__tests__/HexScriptEditor.test.tsx apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx
git commit -m "feat(web): integrate Dry-Run Simulate controls and preview summary into workspace"
```

---

### Task 9: Cheat Sheet, Language Spec & `/how-to-play` Documentation

**Files:**
- Modify: `apps/web/src/components/game/HexScriptCheatSheet.tsx`
- Modify: `apps/web/src/app/how-to-play/page.tsx`
- Modify: `docs/language-spec.md`
- Modify: `apps/web/src/app/how-to-play/__tests__/page.test.tsx`

**Interfaces:**
- Consumes: Task 4 `validateHexScript` (all snippets in `HexScriptCheatSheet.tsx` must pass `validateHexScript`)

- [ ] **Step 1: Write/update tests in `page.test.tsx` and `HexScriptEditor.test.tsx`**

Assert `/how-to-play` documents `canmove`, `min/max/abs`, comparison/logical operators, `turn`/`centerrow`/`centercol`, and Dry-Run Simulator; assert Cheat Sheet includes `"Safe Expand"` snippet and valid grammar.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd apps/web && npm.cmd run test:run -- src/app/how-to-play/__tests__/page.test.tsx src/components/game/__tests__/HexScriptEditor.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Update `HexScriptCheatSheet.tsx`, `how-to-play/page.tsx`, and `docs/language-spec.md`**

- Update built-ins/precedence card and add `"Safe Expand"` snippet in `HexScriptCheatSheet.tsx`.
- Update grammar EBNF, precedence table, built-in variables, and examples in `docs/language-spec.md` and `how-to-play/page.tsx`.

- [ ] **Step 4: Run full verification gates (Backend & Frontend)**

Run:
- `cd apps/server && .\gradlew.bat clean test bootJar --no-daemon`
- `cd apps/web && npm.cmd run lint && npm.cmd run typecheck && npm.cmd run test:run`
- `cd apps/web && .\node_modules\.bin\next.cmd build --webpack`
Expected: All suites, linters, typechecks, and production builds PASS cleanly.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/game/HexScriptCheatSheet.tsx apps/web/src/app/how-to-play/page.tsx docs/language-spec.md apps/web/src/app/how-to-play/__tests__/page.test.tsx apps/web/src/components/game/__tests__/HexScriptEditor.test.tsx
git commit -m "docs,feat(web): document Phase 2 operators, sensors, and Safe Expand snippet"
```
