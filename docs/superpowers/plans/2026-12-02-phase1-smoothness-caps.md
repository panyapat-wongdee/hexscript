# Phase 1: Gameplay Smoothness, Stability & Resource Caps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver Phase 1 smoothness, balance, debugger, and resource-efficiency upgrades across `apps/server` and `apps/web` without breaking existing UPBEAT mechanics or backwards compatibility.

**Architecture:** Backend (`Java 25 / Spring Boot 4.2.0`) tightens spectator capacity (`6 -> 3`), adds geometry-bounded `minSpawnDistance` and `maxTurns` tie-breaking to `GameConfig`/`GameEngine`, hardens `BinaryExpr`/`PlanExecutor` diagnostics, fixes `BotPlanLibrary`, and adds `/playback/step`. Frontend (`Next.js 16 / React 19 / Zustand / Monaco`) mirrors `PlanTokenizer`/`PlanParser` in `hexscriptValidator.ts` for zero-network live linting, upgrades editor/draft/Auto-Play UX, adds `Step` + audio throttling, and upgrades `HexBoard` camera follow and pointer drag-pan.

**Tech Stack:** Java 25, Spring Boot 4.2.0, JUnit 5, Next.js 16, React 19, TypeScript (strict), Zustand, Monaco Editor, Vitest, React Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-02-phase1-smoothness-caps-design.md`

## Global Constraints
- `GameSession.MAX_SPECTATORS_PER_ROOM` must be `3` (down from `6`).
- UPBEAT 1-budget action fee (`chargeActionFee`) on `move`, `invest`, `collect`, `shoot` must remain preserved even when actions are skipped; only diagnostic messages and `[Line N]` context are enriched.
- Legacy 11-argument `GameConfig` constructor and JSON payloads omitting `minSpawnDistance` / `maxTurns` must remain valid and resolve via boxed `Integer` defaults (`defaultMinSpawnDistance(rows, cols)`, `DEFAULT_MAX_TURNS = 100`).
- `EvalError` on division/modulo by zero must retain `"/ by zero"` substring for compatibility with `PlanExecutorTest`.
- Successful action event prefixes (`^Invested `, `^Collected `, `^Shot `) must remain intact so `PlayWorkspace.extractAmountLabel` keeps matching.

## Review Focus
1. **Omitted JSON fields (`minSpawnDistance` / `maxTurns`)**: Missing fields in `CreateRoomRequest.config` deserialize as `null` in boxed `Integer`, resolving to `defaultMinSpawnDistance(rows, cols)` and `100` (never `0`).
2. **Impossible `minSpawnDistance` on small boards (e.g., `4×4`)**: Both `GameConfig` and `CreateRoomForm` must reject `minSpawnDistance > maxCornerDistance(rows, cols)` cleanly.
3. **Rapid `INSTANT` tick SFX flooding**: Multiple events arriving in a single `applySnapshot` / `applyDelta` must emit at most one prioritized Web Audio cue per batch (`>= 65ms` cooldown).
4. **Starter draft vs persisted draft on reload**: Prefilling `DEFAULT_STARTER_SCRIPT` in `INIT_PLANNING` must never overwrite a non-empty `myPlan` or an existing `localStorage` draft for that `roomId`.
5. **Unauthorized or unpaused `/playback/step`**: Calling `stepSinglePlayback` when unpaused, outside `EXECUTING`, or by a non-active seat in `2P Online` must fail with `IllegalRoomStateException` (`409`) without mutating state.

---

### Task 1: Reduce Spectator Cap from 6 to 3

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java:35`
- Modify: `apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java:432-446`
- Modify: `docs/architecture.md:53`

**Interfaces:**
- Produces: `GameSession.MAX_SPECTATORS_PER_ROOM == 3`

- [ ] **Step 1: Update failing assertion in `RoomManagerTest` to expect cap 3**

In `apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java`, update the spectator limit loop from `6` to `3` and the post-leave assertion from `5` to `2` (`spectatorLimit` overflow at 4th spectator).

- [ ] **Step 2: Run test to verify it fails**

Run: `cd apps/server && .\gradlew.bat test --tests "com.hexscript.room.RoomManagerTest" --no-daemon`
Expected: FAIL (`Expected RoomJoinException to be thrown` on 4th spectator because cap is still 6).

- [ ] **Step 3: Update `GameSession.MAX_SPECTATORS_PER_ROOM` and docs**

Change `public static final int MAX_SPECTATORS_PER_ROOM = 3;` in `apps/server/src/main/java/com/hexscript/room/GameSession.java` and update `docs/architecture.md` (`up to 3 per eligible room`).

- [ ] **Step 4: Run test to verify it passes**

Run: `cd apps/server && .\gradlew.bat test --tests "com.hexscript.room.RoomManagerTest" --no-daemon`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/main/java/com/hexscript/room/GameSession.java apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java docs/architecture.md
git commit -m "chore(room): reduce MAX_SPECTATORS_PER_ROOM from 6 to 3"
```

---

### Task 2: Add Configurable `minSpawnDistance` & `maxTurns` to `GameConfig`, `CreateRoomRequest`, and `GameEngine` Spawns

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameConfig.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/CreateRoomRequest.java:51-72`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameEngine.java:95-110`
- Test: `apps/server/src/test/java/com/hexscript/engine/GameEngineTest.java`

**Interfaces:**
- Produces:
  - `GameConfig(..., Integer minSpawnDistance, Integer maxTurns)` canonical constructor + backward-compatible 11-arg constructor
  - `GameConfig.DEFAULT_MAX_TURNS = 100`
  - `GameConfig.defaultMinSpawnDistance(int rows, int cols)`
  - `GameConfig.maxCornerDistance(int rows, int cols)`

- [ ] **Step 1: Write failing tests in `GameEngineTest.java`**

Add `spawnDistanceRespectsMinPreferredAndRejectsOutOfRangeConfig()`:
- Assert `GameConfig.defaultMinSpawnDistance(4, 4) == 3`, `(8, 8) == 5`, `(20, 15) == 9`, `(28, 22) == 14`.
- Assert `new GameConfig(..., 0, 100)` and `new GameConfig(..., GameConfig.maxCornerDistance(4, 4) + 1, 100)` throw `IllegalArgumentException`.
- Assert `new GameConfig(..., null, null)` resolves to `defaultMinSpawnDistance` and `100` (`DEFAULT_MAX_TURNS`).
- Assert `new GameConfig(..., 5, -1)` throws `IllegalArgumentException` (`maxTurns < 0`), while `0` is valid.
- Assert `new GameEngine(configWithMinDist6On10x10, 2, new Random(seed))` produces spawns with `HexGrid.shortestDistance >= 6` across multiple seeds.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd apps/server && .\gradlew.bat test --tests "com.hexscript.engine.GameEngineTest" --no-daemon`
Expected: FAIL (constructor/methods do not exist).

- [ ] **Step 3: Implement `minSpawnDistance` and `maxTurns` in `GameConfig`, `CreateRoomRequest`, and `GameEngine`**

- In `GameConfig.java`:
  - Add `Integer minSpawnDistance, Integer maxTurns` to record components.
  - Add 11-arg overloaded constructor delegating with `null, null`.
  - Add `maxCornerDistance(rows, cols)` checking `HexGrid.shortestDistance` across the 4 corners `(0,0)`, `(0,cols-1)`, `(rows-1,0)`, `(rows-1,cols-1)`.
  - Add `defaultMinSpawnDistance(rows, cols) = Math.min(maxCornerDistance(rows, cols), Math.max(2, (int) Math.ceil(Math.min(rows, cols) * 0.6)))`.
  - Normalize `null` to defaults and validate `1 <= minSpawnDistance <= maxCornerDistance(rows, cols)` and `maxTurns >= 0`.
- In `CreateRoomRequest.java`: preserve `config.minSpawnDistance()` and `config.maxTurns()` when rebuilding `GameConfig` for `unlimitedTimers`.
- In `GameEngine.generateSeparatedSpawns`: use `int minPreferredDist = config.minSpawnDistance();`.

- [ ] **Step 4: Run tests to verify pass**

Run: `cd apps/server && .\gradlew.bat test --tests "com.hexscript.engine.GameEngineTest" --no-daemon`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/main/java/com/hexscript/engine/GameConfig.java apps/server/src/main/java/com/hexscript/api/dto/CreateRoomRequest.java apps/server/src/main/java/com/hexscript/engine/GameEngine.java apps/server/src/test/java/com/hexscript/engine/GameEngineTest.java
git commit -m "feat(engine): add configurable minSpawnDistance and maxTurns to GameConfig"
```

---

### Task 3: Stalemate Prevention (`maxTurns` & Deterministic 3-Tier Tie-Breaker / Draw)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameEngine.java:195-252`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java:1173-1211`
- Test: `apps/server/src/test/java/com/hexscript/engine/GameEngineTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`

**Interfaces:**
- Consumes: `GameConfig.maxTurns()`
- Produces:
  - `GameEngine.isEndedByTurnLimit()`
  - `GameEngine.winnerSeat()` (returns tie-breaker winner or `Optional.empty()` on exact Draw)

- [ ] **Step 1: Write failing tests in `GameEngineTest` and `GameSessionTest`**

- In `GameEngineTest`: `turnLimitResolvesByRegionsAssetsCenterAndDrawOnTie()`:
  - Test case 1: `maxTurns = 2`; Seat 0 owns more regions at end of Round 2 → `startTurn()` triggers `isGameOver() == true`, `winnerSeat() == Optional.of(0)`.
  - Test case 2: equal regions, Seat 1 has higher `sum(deposits) + budget` → `winnerSeat() == Optional.of(1)`.
  - Test case 3: exact tie on regions, total assets, and center deposit → `isGameOver() == true`, `isEndedByTurnLimit() == true`, `winnerSeat() == Optional.empty()`.
- In `GameSessionTest`: `matchTransitionsToGameOverAtMaxTurnsWithPostMatchStatsAndDrawSupport()` verifying `phase == TurnPhase.GAME_OVER`, `postMatchStats != null`, `revealedPlans != null`, and Draw when tied.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd apps/server && .\gradlew.bat test --tests "com.hexscript.engine.GameEngineTest" --tests "com.hexscript.room.GameSessionTest" --no-daemon`
Expected: FAIL.

- [ ] **Step 3: Implement turn-limit resolution in `GameEngine` and `GameSession`**

- In `GameEngine.startTurn()`: when `totalTurn > 1` and `nextSeat <= previousSeat` (wrapping to a new round) and `config.maxTurns() > 0 && realTurn >= config.maxTurns()`, set `endedByTurnLimit = true`, compute `resolvedWinnerSeat` via the 3-tier tie-breaker (`ownedCoords.size()` → `sum(owned deposits) + budget` → `cityCenter deposit`), and return `VICTORY` (or `DONE` draw message).
- Update `GameEngine.winnerSeat()` and `isGameOver()` to honor `endedByTurnLimit`.
- In `GameSession.finishTurnAndAdvanceLocked`: call `engine.startTurn()`, record event, and if `engine.isGameOver()`, record public `VICTORY` (when `winnerSeat` present) or public `DONE` (`"Turn limit reached — match ended in a draw"`) and call `markGameOverLocked(nowMs)`.

- [ ] **Step 4: Run tests to verify pass**

Run: `cd apps/server && .\gradlew.bat test --tests "com.hexscript.engine.GameEngineTest" --tests "com.hexscript.room.GameSessionTest" --no-daemon`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/main/java/com/hexscript/engine/GameEngine.java apps/server/src/main/java/com/hexscript/room/GameSession.java apps/server/src/test/java/com/hexscript/engine/GameEngineTest.java apps/server/src/test/java/com/hexscript/room/GameSessionTest.java
git commit -m "feat(engine): add maxTurns stalemate resolution with 3-tier tie-breaker"
```

---

### Task 4: Safe Arithmetic Guards (`BinaryExpr`) & Detailed Line-Aware Diagnostics

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/BinaryExpr.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanExecutor.java:140-150`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameEngine.java:289-441`
- Test: `apps/server/src/test/java/com/hexscript/lang/PlanExecutorTest.java`
- Test: `apps/server/src/test/java/com/hexscript/engine/GameEngineTest.java`

**Interfaces:**
- Produces: `BinaryExpr.eval` throwing `EvalError` on 32-bit overflow or negative exponent; `PlanExecutor.runtimeError()` prefixed with `"Line N: "` when `currentLine > 0`; detailed skip reasons in `GameEngine`.

- [ ] **Step 1: Write failing tests in `PlanExecutorTest` and `GameEngineTest`**

- In `PlanExecutorTest`: `capturesOverflowAndNegativeExponentWithLineNumberInRuntimeError()` verifying `10 ^ 20`, `2000000000 + 2000000000`, `2 ^ (0 - 1)` set `runtimeError` containing `"Line "` and finish cleanly without throwing uncaught exceptions; verify existing `capturesDivisionByZeroInRuntimeErrorAndFinishesCleanly` still passes (`contains("/ by zero")`).
- In `GameEngineTest`: assert skipped `invest` / `collect` / `shoot` / failed `relocate` event messages include `insufficient budget`, `maxDeposit`, `deposit`, or `not owned` details while keeping `"skipped"` and `^Invested`/`^Collected`/`^Shot` on successes.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd apps/server && .\gradlew.bat test --tests "com.hexscript.lang.PlanExecutorTest" --tests "com.hexscript.engine.GameEngineTest" --no-daemon`
Expected: FAIL.

- [ ] **Step 3: Implement `BinaryExpr` safe math, `PlanExecutor` line prefix, and `GameEngine` skip reasons**

- `BinaryExpr.java`: use `Math.addExact`, `Math.subtractExact`, `Math.multiplyExact` wrapping `ArithmeticException` into `EvalError("Integer overflow in expression")`; reject `rv < 0` in `POW` (`EvalError("Negative exponent is not supported: " + rv)`) and bounds-check `Math.pow(lv, rv)` against `[Integer.MIN_VALUE, Integer.MAX_VALUE]`.
- `PlanExecutor.java`: in `catch (ArithmeticException | EvalError ex)`, capture `int errLine = this.currentLine;` before resetting and format `"Line " + errLine + ": " + baseMsg` when `errLine > 0`.
- `GameEngine.java`: enrich skipped/failed strings while preserving `"skipped"` keyword and exact success formats (`^Invested `, `^Collected `, `^Shot `).

- [ ] **Step 4: Run tests to verify pass**

Run: `cd apps/server && .\gradlew.bat test --tests "com.hexscript.lang.*" --tests "com.hexscript.engine.GameEngineTest" --no-daemon`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/main/java/com/hexscript/lang/ast/BinaryExpr.java apps/server/src/main/java/com/hexscript/lang/PlanExecutor.java apps/server/src/main/java/com/hexscript/engine/GameEngine.java apps/server/src/test/java/com/hexscript/lang/PlanExecutorTest.java apps/server/src/test/java/com/hexscript/engine/GameEngineTest.java
git commit -m "fix(lang,engine): guard integer overflow/negative exponents and enrich runtime diagnostics"
```

---

### Task 5: Fix `BotPlanLibrary` Damage Fallback & Add `/playback/step` Endpoint

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/bot/BotPlanLibrary.java:69-209`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java:768-803`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomWebSocketController.java:86-105`
- Test: `apps/server/src/test/java/com/hexscript/bot/BotPlanLibraryTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomWebSocketControllerTest.java`

**Interfaces:**
- Produces:
  - `GameSession.stepSinglePlayback(int seatIndex, long nowMs)`
  - STOMP `@MessageMapping("/rooms/{roomId}/playback/step")`

- [ ] **Step 1: Write failing tests**

- In `BotPlanLibraryTest`: `easyAndNormalBotsFireAffordableFallbackShotWhenNearbyEstimateExceedsBudget()` (adjacent enemy with deposit `200`, bot budget `150`: `dmg = 1000 > 150`, verify bot shoots instead of immediately returning `done`).
- In `GameSessionTest` & `RoomWebSocketControllerTest`: test `stepSinglePlayback` advances exactly 1 action while `paused && EXECUTING`, works even when `speed == INSTANT`, and throws `IllegalRoomStateException` when unpaused, outside `EXECUTING`, or invoked by non-active seat in `2P Online`.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd apps/server && .\gradlew.bat test --tests "com.hexscript.bot.BotPlanLibraryTest" --tests "com.hexscript.room.GameSessionTest" --tests "com.hexscript.api.RoomWebSocketControllerTest" --no-daemon`
Expected: FAIL.

- [ ] **Step 3: Implement `BotPlanLibrary` fallback fix and `stepSinglePlayback`**

- In `BotPlanLibrary.java`: update `EASY` fallback to `"if (budget - 20) then shoot %s (budget / 3) else done"` and `NORMAL`/`HARD`/`EXPERT` fallback to `"if (budget - 20) then shoot %s (budget / 2) else done"`.
- In `GameSession.java`: extract `authorizePlaybackControlLocked(int seatIndex)` shared by `setPlayback` and `stepSinglePlayback`, require `phase == TurnPhase.EXECUTING && paused`, call `stepSingleActionLocked(nowMs)`, update `lastTickEpochMs`/`lastActivityEpochMs`/`stateSeq++`.
- In `RoomWebSocketController.java`: add `@MessageMapping("/rooms/{roomId}/playback/step")` calling `stepSinglePlayback` and `broadcaster.broadcastRoomTick(auth.session())`.

- [ ] **Step 4: Run full backend test suite**

Run: `cd apps/server && .\gradlew.bat test --no-daemon`
Expected: All backend tests PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/main/java/com/hexscript/bot/BotPlanLibrary.java apps/server/src/main/java/com/hexscript/room/GameSession.java apps/server/src/main/java/com/hexscript/api/RoomWebSocketController.java apps/server/src/test/java/com/hexscript/bot/BotPlanLibraryTest.java apps/server/src/test/java/com/hexscript/room/GameSessionTest.java apps/server/src/test/java/com/hexscript/api/RoomWebSocketControllerTest.java
git commit -m "feat(bot,playback): fix bot fallback shots and add paused single-step execution"
```

---

### Task 6: Frontend Types, `CreateRoomForm` (`minSpawnDistance`, `maxTurns`), & Draw Headline

**Files:**
- Modify: `apps/web/src/types/hexscript.ts:55-95`
- Modify: `apps/web/src/lib/hexGeometry.ts`
- Modify: `apps/web/src/components/lobby/CreateRoomForm.tsx`
- Modify: `apps/web/src/components/game/RoomOverlays.tsx:507-521`
- Test: `apps/web/src/lib/__tests__/hexGeometry.test.ts`
- Test: `apps/web/src/components/lobby/__tests__/LobbyClient.test.tsx`

**Interfaces:**
- Produces:
  - `hexGeometry.ts`: `hexShortestDistance(rows, cols, r1, c1, r2, c2)`, `maxCornerHexDistance(rows, cols)`, `defaultMinSpawnDistance(rows, cols)`
  - `GameConfig`: `minSpawnDistance?: number`, `maxTurns?: number`

- [ ] **Step 1: Write failing tests**

- In `hexGeometry.test.ts`: verify `maxCornerHexDistance(4, 4) === 5`, `defaultMinSpawnDistance(4, 4) === 3`, `(8, 8) === 5`, `(20, 15) === 9`, `(28, 22) === 14`.
- In `LobbyClient.test.tsx`: verify `CreateRoomForm` sends `minSpawnDistance` & `maxTurns` in `createRoom`, and rejects `minSpawnDistance > maxCornerHexDistance(rows, cols)` with a validation alert without calling `createRoom`.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd apps/web && npm run test:run -- src/lib/__tests__/hexGeometry.test.ts src/components/lobby/__tests__/LobbyClient.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement geometry helpers, `GameConfig` fields, `CreateRoomForm` inputs, and Draw headline**

- Add `minSpawnDistance` and `maxTurns` to `GameConfig` & `DEFAULT_GAME_CONFIG` (`minSpawnDistance: 9, maxTurns: 100`) and archetype patches (`Quick Duel: 5 / 60`, `Standard: 9 / 100`, `Mega Map: 14 / 150`).
- Update `CreateRoomForm` Match Rules grid with `"Min Spawn Distance"` and `"Max Turns (0 = Unlimited)"` inputs and validation.
- Update `GameOverOverlay` headline when `phase === "GAME_OVER" && winnerSeat === null` to `"Draw — Turn Limit Reached"`.

- [ ] **Step 4: Run tests to verify pass**

Run: `cd apps/web && npm run test:run -- src/lib/__tests__/hexGeometry.test.ts src/components/lobby/__tests__/LobbyClient.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/types/hexscript.ts apps/web/src/lib/hexGeometry.ts apps/web/src/components/lobby/CreateRoomForm.tsx apps/web/src/components/game/RoomOverlays.tsx apps/web/src/lib/__tests__/hexGeometry.test.ts apps/web/src/components/lobby/__tests__/LobbyClient.test.tsx
git commit -m "feat(web): expose minSpawnDistance, maxTurns, and turn-limit draw UI"
```

---

### Task 7: Client-Side Real-Time HexScript Validator (`hexscriptValidator.ts`)

**Files:**
- Create: `apps/web/src/lib/hexscriptValidator.ts`
- Test: `apps/web/src/lib/__tests__/hexscriptValidator.test.ts`

**Interfaces:**
- Produces: `validateHexScript(source: string): SyntaxDiagnostic[]` (plus exported AST/tokenizer types for Phase 2 reuse).

- [ ] **Step 1: Write failing tests in `hexscriptValidator.test.ts`**

Test parity with `PlanParserTest`:
- Valid scripts (all actions, `while`, `if/then/else`, `opponent`, `nearby`, `#` comments, presets) return `[]`.
- Empty/comment-only returns `[{ line: 1, column: 1, message: "Construction plan cannot be empty" }]`.
- Lexical error (`y = x ~ 2`) returns exact `{ line: 2, column: 7, message: "Unexpected character: '~'" }`.
- Missing `else`, invalid direction (`move north`), unary `-1`, 32-bit integer overflow literal (`99999999999999`), reserved word assignment (`done = 2`), and nesting depth > `256` all return exact line/column diagnostics.

- [ ] **Step 2: Run test to verify failure**

Run: `cd apps/web && npm run test:run -- src/lib/__tests__/hexscriptValidator.test.ts`
Expected: FAIL (`Cannot find module '@/lib/hexscriptValidator'`).

- [ ] **Step 3: Implement `hexscriptValidator.ts`**

Port `PlanTokenizer` and `PlanParser` (recursive descent with `MAX_AST_DEPTH = 256` and signed 32-bit int literal check `<= 2147483647`) into clean typed TypeScript returning `SyntaxDiagnostic[]`.

- [ ] **Step 4: Run test to verify pass**

Run: `cd apps/web && npm run test:run -- src/lib/__tests__/hexscriptValidator.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/hexscriptValidator.ts apps/web/src/lib/__tests__/hexscriptValidator.test.ts
git commit -m "feat(web): add client-side HexScript tokenizer and parser validator"
```

---

### Task 8: Editor UX (Starter Script, Draft Persistence, Live Lint, Step Button & Auto-Play Revise)

**Files:**
- Modify: `apps/web/src/lib/presets.ts`
- Modify: `apps/web/src/lib/storage.ts`
- Modify: `apps/web/src/stores/gameStore.ts`
- Modify: `apps/web/src/components/game/HexScriptEditor.tsx`
- Modify: `apps/web/src/components/game/PlaybackControls.tsx`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Test: `apps/web/src/lib/__tests__/presets.test.ts`
- Test: `apps/web/src/lib/__tests__/storage.test.ts`
- Test: `apps/web/src/stores/__tests__/gameStore.test.ts`
- Test: `apps/web/src/components/game/__tests__/HexScriptEditor.test.tsx`
- Test: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`

**Interfaces:**
- Consumes: `validateHexScript` (`hexscriptValidator.ts`)
- Produces:
  - `DEFAULT_STARTER_SCRIPT` (`presets.ts`)
  - `loadRoomDraft(roomId)`, `saveRoomDraft(roomId, script)`, `clearRoomDraft(roomId)` (`storage.ts`)
  - `GameStore.stepPlayback()` (`gameStore.ts`)

- [ ] **Step 1: Write failing tests across `presets`, `storage`, `gameStore`, `HexScriptEditor`, and `PlayWorkspace`**

- `presets.test.ts`: verify every preset and `DEFAULT_STARTER_SCRIPT` pass `validateHexScript`, `Aggressive Raider` shoots `budget / 2` fallback instead of `done`, and `Turtle Economy` chases `opp` instead of blind `move up`.
- `storage.test.ts`: verify `saveRoomDraft`/`loadRoomDraft`/`clearRoomDraft` round-trip and SSR safety.
- `gameStore.test.ts`:
  - `stepPlayback()` publishes `/app/rooms/${roomId}/playback/step`.
  - Initial `INIT_PLANNING` snapshot with `myPlan === ""` and no saved draft loads `DEFAULT_STARTER_SCRIPT` with `isDirty: true`; when saved draft exists in `localStorage`, restores saved draft instead; when `myPlan` is non-empty, keeps `myPlan`.
  - Debounced `setDraftPlan` populates `liveDiagnostics` locally after 200ms without calling `api.validatePlan`.
- `HexScriptEditor.test.tsx` & `PlayWorkspace.test.tsx`:
  - Editor remains editable (`readOnly === false`) during `EXECUTING` while Submit stays disabled.
  - `"Pause Auto-Play to Revise"` banner appears when `autoPlay && isDirty` and clicking it calls `setAutoPlay(false)`.
  - **Step** button is enabled only when `playbackAllowed && phase === "EXECUTING" && paused` and triggers `stepPlayback`.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd apps/web && npm run test:run -- src/lib/__tests__/presets.test.ts src/lib/__tests__/storage.test.ts src/stores/__tests__/gameStore.test.ts src/components/game/__tests__/HexScriptEditor.test.tsx src/components/game/__tests__/PlayWorkspace.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement presets, draft storage, store updates, `HexScriptEditor`, `PlaybackControls`, and `PlayWorkspace`**

- Update `presets.ts` (`DEFAULT_STARTER_SCRIPT`, `Aggressive Raider`, `Turtle Economy`).
- Add draft persistence helpers to `storage.ts` (`hexscript.draft.<roomId>`).
- Update `gameStore.ts`: add `stepPlayback()`, initial starter/draft resolution in `applyRoomSnapshot`, debounced (`200ms`) local `validateHexScript` on `setDraftPlan` (clearing timer on `disconnectRoom`), and clear saved draft on `clearSeatSession` / successful submit matching draft.
- Update `HexScriptEditor.tsx`: unlock editing during `EXECUTING` (`effectiveReadOnly = readOnly || phase === "GAME_OVER"`), show starter hint badge, and show `"Pause Auto-Play to Revise"` button when `autoPlay && isDirty`.
- Update `PlaybackControls.tsx` & `PlayWorkspace.tsx`: wire `onStepPlayback` and **Step** button (`StepForward`).

- [ ] **Step 4: Run tests to verify pass**

Run: `cd apps/web && npm run test:run -- src/lib/__tests__/presets.test.ts src/lib/__tests__/storage.test.ts src/stores/__tests__/gameStore.test.ts src/components/game/__tests__/HexScriptEditor.test.tsx src/components/game/__tests__/PlayWorkspace.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/presets.ts apps/web/src/lib/storage.ts apps/web/src/stores/gameStore.ts apps/web/src/components/game/HexScriptEditor.tsx apps/web/src/components/game/PlaybackControls.tsx apps/web/src/components/game/PlayWorkspace.tsx apps/web/src/lib/__tests__/presets.test.ts apps/web/src/lib/__tests__/storage.test.ts apps/web/src/stores/__tests__/gameStore.test.ts apps/web/src/components/game/__tests__/HexScriptEditor.test.tsx apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx
git commit -m "feat(web): add live linter, starter draft persistence, step debugger, and auto-play revise flow"
```

---

### Task 9: Audio Throttling & `HexBoard` Smooth Camera Follow + Pointer Drag-Pan

**Files:**
- Modify: `apps/web/src/lib/sound.ts`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx:664-700`
- Modify: `apps/web/src/components/game/HexBoard.tsx`
- Test: `apps/web/src/lib/__tests__/sound.test.ts`
- Test: `apps/web/src/components/game/__tests__/HexBoard.test.tsx`
- Test: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`

**Interfaces:**
- Produces:
  - `sound.ts`: 65ms per-cue throttling (`resetSfxThrottleForTest()` for deterministic Vitest tests)
  - `HexBoard.tsx`: `centerOnCoord` shared by `Center Crew` and `followAction` `useEffect`, plus `PointerEvent` drag-pan

- [ ] **Step 1: Write failing tests**

- In `sound.test.ts`: calling `playSfxCue("move", false)` twice within `65ms` creates only 1 oscillator burst; calling after `>= 65ms` plays again.
- In `PlayWorkspace.test.tsx`: appending a batch of `[MOVE, INVEST, SHOOT]` events in a single delta plays only the highest-priority cue (`"shoot"`), never stacking all 3.
- In `HexBoard.test.tsx`:
  - Updating `highlightedTile` while `followAction === true` and `scrollWidth > clientWidth` calls `container.scrollTo` toward that tile's center; when `followAction === false`, does not call `scrollTo`.
  - Pointer drag (`pointerdown` → `pointermove` > 5px → `pointerup`) pans `scrollLeft`/`scrollTop` and suppresses accidental tile click.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd apps/web && npm run test:run -- src/lib/__tests__/sound.test.ts src/components/game/__tests__/HexBoard.test.tsx src/components/game/__tests__/PlayWorkspace.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement audio throttling, prioritized batch cue, `Follow Action` scroll, and pointer pan**

- In `sound.ts`: track `lastPlayedByCue: Map<SfxCue, number>` (`performance.now()` / `Date.now()`) and skip if `< 65ms` since last play of that cue; export `resetSfxThrottleForTest()`.
- In `PlayWorkspace.tsx`: pick the single highest-priority non-skipped cue in `appended` (`victory`/`defeat` > `error` > `shoot` > `relocate` > `collect` > `invest` > `move`) and invoke `playSfxCue` once.
- In `HexBoard.tsx`: extract `centerOnCoord(row, col)` and invoke in `useEffect` when `followAction && highlightedTile && !dragStateRef.current.active` and container overflows; replace `onMouseDown`/`onMouseMove`/`onMouseUp` with `onPointerDown`/`onPointerMove`/`onPointerUp`/`onPointerCancel` (ignoring secondary mouse buttons, preserving click suppression > 5px).

- [ ] **Step 4: Run full frontend & backend verification gates**

Run:
- `cd apps/web && npm run lint && npm run typecheck && npm run test:run && npm run build`
- `cd apps/server && .\gradlew.bat clean test bootJar --no-daemon`
Expected: All checks and builds PASS cleanly.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/sound.ts apps/web/src/components/game/PlayWorkspace.tsx apps/web/src/components/game/HexBoard.tsx apps/web/src/lib/__tests__/sound.test.ts apps/web/src/components/game/__tests__/HexBoard.test.tsx apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx
git commit -m "feat(web): add SFX throttling, Follow Action viewport scroll, and pointer drag-pan"
```
