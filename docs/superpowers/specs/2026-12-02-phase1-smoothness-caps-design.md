# Phase 1 Design: Gameplay Smoothness, Stability & Resource Caps

**Date:** 2026-12-02  
**Status:** Draft (Pending User Approval)  
**Scope:** Phase 1 of 3 — Core Smoothness, Bug Fixes, Balance & Resource Caps  
**Deferred to Later Phases:**  
- **Phase 2:** Comparison/logical operators (`==`, `<`, `>`, etc.), new spatial sensors (`canmove`, `turn`, `centerrow/centercol`), and Dry-Run 1-Turn Simulator.  
- **Phase 3:** Special terrain modifiers, 1P-vs-Bot Fog-of-War toggle, and interactive Puzzle/Campaign missions.

---

## 1. Intent & Why

HexScript's core engine, WebSocket sync, Monaco IDE, and SVG board are functional, but real-world playtesting and code inspection reveal several friction points that hurt smoothness, fairness, and resource efficiency:
1. **Unfair/Opaque Early Spawns:** `GameEngine.generateSeparatedSpawns` currently uses `Math.max(2, Math.min(rows, cols) / 3)`, allowing City Centers to spawn only `2` hexes apart on `8×8` Quick Duel or `5` hexes apart on `20×15` Standard, with no user-configurable minimum distance.
2. **Spectator Resource Overhead:** `GameSession.MAX_SPECTATORS_PER_ROOM` is `6`, multiplying STOMP `RoomViewProjection` projections and delta broadcasts per room. Lowering it to `3` halves spectator broadcast overhead on single-instance deployments.
3. **Silent Stalemates & Weak Bot Fallbacks:** Matches with passive scripts (`Turtle Economy`) or `0` budget never end, while `BotPlanLibrary` and `Aggressive Raider` abort turns with `done` when `budget < 10 ^ (nearby % 100 + 1)` instead of firing an affordable shot.
4. **IDE, Playback & Camera Friction:** Checking syntax hits the rate-limited `/api/plans/validate` endpoint; `INIT_PLANNING` starts with an empty editor that errors on submit; `EXECUTING` and `Auto-Play` block editing; `INSTANT` playback stacks Web Audio SFX cues in the same frame; `Follow Action` only highlights tiles without scrolling the viewport; touch drag-pan is missing; and `PlaybackControls` lacks a **Step (+1 Action)** control to complement `Live Script Watch`.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Reduce `MAX_SPECTATORS_PER_ROOM` from `6` to `3`.
- Improve default City Center spawn separation (`~60%` of the shorter board dimension, safely bounded by actual board geometry) and expose `minSpawnDistance` in `GameConfig` and `CreateRoomForm` ("Match Rules").
- Preserve the UPBEAT 1-budget action fee rule while upgrading skipped/failed action messages and script error events with exact numeric reasons and 1-based line numbers.
- Guard `BinaryExpr` against integer overflow and negative exponents with clear `EvalError` messages.
- Prevent infinite matches by adding `maxTurns` (`0` = unlimited, default `100`) and a deterministic round-end tie-breaker (including Draw support).
- Fix `BotPlanLibrary` and `HEXSCRIPT_PRESETS` (`Aggressive Raider`, `Turtle Economy`) so adjacent enemies trigger affordable shots when `10 ^ (...)` exceeds budget, and `Turtle Economy` chases rather than blindly stepping `up`.
- Add **Step (+1 Action)** debugging when paused during `EXECUTING`, throttle `INSTANT` SFX cues, enable **client-side real-time syntax validation**, persist per-room drafts, prefill a valid starter script in `INIT_PLANNING`, keep the editor editable during `EXECUTING`, and make `Follow Action` scroll the board + support pointer/touch drag-pan.

### Non-Goals
- Changing HexScript grammar tokens/operators or adding new built-in functions/sensors (Phase 2).
- Adding Dry-Run ghost previews, special terrain tiles, or puzzle campaigns (Phases 2–3).
- Changing the UPBEAT 1-budget fee-on-skip semantics or `HEXSCRIPT_MAX_ROOMS=3`.

### Anti-Goals
- Breaking existing `GameConfig` 11-argument test callers or backwards-incompatible JSON payloads that omit new optional config fields.
- Allowing client-side validation to bypass server-side `PlanParser` enforcement on `submitPlan`.
- Leaving `Follow Action` fighting manual user drag-scrolling when `followAction == false`.

---

## 3. Approaches Considered

### 3.1 Minimum City Center Spawn Distance
- **Approach A — Smart Auto-Formula Only:** Change `generateSeparatedSpawns` internally without exposing configuration in `GameConfig` or UI. *Rejected:* Gives no control to hosts creating custom boards.
- **Approach B — Smart Default Formula + Configurable `minSpawnDistance` (`Chosen`):** Raise the automatic default formula and add `minSpawnDistance` to `GameConfig` + `CreateRoomForm` ("Match Rules") with geometry-aware upper-bound validation.

### 3.2 UPBEAT Action Fee on Skipped Actions
- **Approach A — Preserve UPBEAT 1-Fee Rule + Detailed Skip Diagnostics (`Chosen`):** Keep `chargeActionFee(active)` intact (preserving strategic cost of failed instructions and existing `GameEngineTest` invariants), and enrich `TurnEvent` messages with exact numeric reasons (e.g., `have` vs `need`, `maxDeposit`, boundary/opponent block) plus `[Line N]` context.
- **Approach B — Waive 1-Budget Fee When Skipped:** Validate preconditions before deducting 1 budget. *Rejected:* Alters core UPBEAT strategic penalty and breaks existing engine contract tests.

---

## 4. Detailed Design

### 4.1 Spectator Cap (`6 -> 3`)
- Change `GameSession.MAX_SPECTATORS_PER_ROOM` from `6` to `3`.
- Error message automatically reports `"Spectator limit reached (3/3)"`.
- Update `RoomManagerTest` spectator cap test loop and assertions (`6` → `3`, `5` → `2`) and any documentation referencing the old `6` cap.

### 4.2 Configurable Minimum City Center Spawn Distance
- Add `Integer minSpawnDistance` to `GameConfig` (boxed `Integer` so omitted JSON fields resolve to the smart default rather than `0`):
  - Add helper `GameConfig.defaultMinSpawnDistance(int rows, int cols)`:
    - Compute `maxCornerDist = maxShortestDistanceAmongCorners(rows, cols)` using `HexGrid.shortestDistance` across the four grid corners `(0,0)`, `(0, cols-1)`, `(rows-1, 0)`, `(rows-1, cols-1)`.
    - Compute `preferred = Math.max(2, (int) Math.ceil(Math.min(rows, cols) * 0.6))`.
    - Return `Math.min(preferred, maxCornerDist)` (so `4×4` → `3`, `8×8` → `5`, `20×15` → `9`, `28×22` → `14`).
  - Validation in `GameConfig` compact constructor:
    - If `minSpawnDistance == null`: resolve to `defaultMinSpawnDistance(rows, cols)`.
    - Otherwise require `1 <= minSpawnDistance <= maxCornerDist` (throwing `IllegalArgumentException` if out of range).
  - Keep an overloaded 11-arg constructor on `GameConfig` delegating with `null, null` (so all existing backend unit/integration tests compile unchanged and automatically benefit from the smart defaults).
- Update `GameEngine.generateSeparatedSpawns`:
  - Read `int minPreferredDist = config.minSpawnDistance();` instead of hardcoded `Math.max(2, Math.min(rows, cols) / 3)`.
  - Preserve existing 64-attempt random sampling + full-grid `preferred` vs `fallback` pool logic.
- Frontend (`types/hexscript.ts`, `CreateRoomForm.tsx`):
  - Add `minSpawnDistance?: number` on TypeScript `GameConfig` (sent in `CreateRoomRequest` and defaulted per archetype: Quick Duel `5`, Standard `9`, Mega Map `14`).
  - Expose `"Min Spawn Distance"` numeric input inside `"Match Rules"` (`min={1}`, dynamic max hint or client check against `maxCornerDistance(rows, cols)` matching `HexGrid.shortestDistance` parity).

### 4.3 Stalemate Prevention (`maxTurns` & Deterministic Tie-Breaker)
- Add `Integer maxTurns` to `GameConfig`:
  - `DEFAULT_MAX_TURNS = 100` (`0` = unlimited turns; `null` resolves to `DEFAULT_MAX_TURNS`).
  - Reject negative values (`maxTurns < 0`).
  - Archetype defaults in `CreateRoomForm.tsx`: Quick Duel `60`, Standard `100`, Mega Map `150` (`0` allowed for Unlimited).
  - Note: Check existing `GameEngineTest` / `GameSessionTest` / `StompMultiRoomIntegrationTest` — none exceed 100 rounds, and legacy 11-arg constructor defaulting to `DEFAULT_MAX_TURNS = 100` (or `null` → `100`) stays fully compatible.
- Engine enforcement (`GameEngine.java`):
  - Track `private boolean endedByTurnLimit = false;` and `private Optional<Integer> resolvedWinnerSeat = Optional.empty();`.
  - In `startTurn()`: when advancing from the last alive seat wraps around to `nextSeat <= previousSeat` (i.e. `realTurn + 1` would start) AND `config.maxTurns() > 0 && realTurn >= config.maxTurns()`:
    - Instead of starting round `maxTurns + 1`, resolve match via `resolveTurnLimitOutcome()`:
      - Rank alive seats by:
        1. `ownedRegionCount` (descending)
        2. `totalAssets` = `sum(long depositInt of owned regions) + player.budget()` (descending)
        3. `cityCenterDeposit` = `territory.regionAt(center).depositInt()` (descending)
      - If top 1 is strictly ahead of #2, set `resolvedWinnerSeat = Optional.of(top.seatIndex())`; if strictly tied on all 3 metrics, keep `resolvedWinnerSeat = Optional.empty()` (Draw).
      - Set `endedByTurnLimit = true`.
      - Return a `TurnEvent.publicEvent(realTurn, activeSeatIndex, TurnEvent.EventType.GAME_OVER / VICTORY or DONE? ...)` — specifically: keep `TurnEvent.EventType` intact or add `TURN_LIMIT` / emit `VICTORY` when winner exists and `DONE` (`"Turn limit (N) reached — Match ended in a Draw"`) when Draw, while `GameEngine.isGameOver()` returns `endedByTurnLimit || survivorCount <= 1` and `GameEngine.winnerSeat()` returns `endedByTurnLimit ? resolvedWinnerSeat : singleSurvivorSeat`.
  - In `GameSession`:
    - When `finishTurnAndAdvanceLocked` calls `engine.startTurn()` (or checks `engine.isGameOver()` immediately after `startTurn()` returns when `endedByTurnLimit` triggers!), check `if (engine.isGameOver())`: emit `VICTORY` (if `winnerSeat` present) or public `DONE` (`"Match ended in a Draw after reaching turn limit"`) and call `markGameOverLocked(nowMs)`.
  - Frontend (`GameOverOverlay` in `RoomOverlays.tsx`):
    - Already handles `winnerSeat === null` with `"Match Ended"`; update headline when `winnerSeat === null && phase === "GAME_OVER"` to `"Draw — Turn Limit Reached"` so draws are unmistakable.

### 4.4 Safe Arithmetic & Action Diagnostics (`BinaryExpr`, `GameEngine`, `GameSession`)
- `BinaryExpr.java`:
  - Wrap `ADD`, `SUB`, `MUL` with `Math.addExact`, `Math.subtractExact`, `Math.multiplyExact`, catching `ArithmeticException` and throwing `EvalError("Integer overflow in expression")`.
  - For `POW`: if `rv < 0`, throw `EvalError("Negative exponent is not supported: " + rv)`. Compute via `Math.pow(lv, rv)` (or integer loop) and if `!Double.isFinite(res) || res > Integer.MAX_VALUE || res < Integer.MIN_VALUE`, throw `EvalError("Integer overflow in exponentiation")`.
- `PlanExecutor.java` & `GameSession.java`:
  - Ensure `runtimeError` includes `currentLine` when non-zero (`"Line " + currentLine + ": " + msg`).
  - Note: Preserve `" / by zero"` substring on `DIV`/`MOD` by zero so `PlanExecutorTest.capturesDivisionByZeroInRuntimeErrorAndFinishesCleanly` continues to pass (`"Line 2: / by zero"` contains `"/ by zero"`!).
- `GameEngine.java` & `GameSession.java` skip diagnostics:
  - Enrich skipped `TurnEvent` messages with exact numeric reasons:
    - `INVEST`: `"Invest " + amount + " skipped at (r, c) (amount <= 0)"` / `"(insufficient budget: need " + amount + ", have " + active.budget() + ")"` / `"(tile already at maxDeposit " + config.maxDeposit() + ")"`
    - `COLLECT`: `"Collect " + amount + " skipped at (r, c) (deposit " + region.depositInt() + " < " + amount + ")"` (note: keep `"skipped"` word so `PlayWorkspace.isSkippedOrNonDamagingAction` matches!)
    - `SHOOT`: `"Shoot " + dir.keyword() + " " + amount + " skipped (need " + amount + ", have " + active.budget() + ")"`
    - `RELOCATE`: `"Relocate failed at (r, c) (" + (!owned ? "tile not owned" : "need " + cost + ", have " + active.budget()) + "); Seat X ended turn"`
  - In `GameSession.stepSingleActionLocked`: when `executedLine > 0` and an action is skipped/failed (or `RELOCATE` fails), prefix message or expose `line`? Prefixing only on `SCRIPT_ERROR` or keeping `PlayWorkspace.extractAmountLabel` regex intact (`^Shot ...`, `^Invested ...`, `^Collected ...`) — **important:** `extractAmountLabel` uses `^Invested`, `^Collected`, `^Shot` anchors, so do NOT prefix successful `INVEST`/`COLLECT`/`SHOOT` messages; only enrich the failure/skip messages and `SCRIPT_ERROR` messages!

### 4.5 Bot & Preset Combat Formula Fixes
- `BotPlanLibrary.java` (`shootAdjacentBlock`):
  - Replace the `"done"` fallback in `EASY`/`NORMAL` and improve `HARD`/`EXPERT` so that when `budget < dmg` (where `dmg = 10 ^ (nearby <dir> % 100 + 1)`), the bot checks if `budget >= 20` and fires an affordable shot (`shoot <dir> (budget / 2)` for `NORMAL`/`HARD`/`EXPERT`, `shoot <dir> (budget / 3)` for `EASY`), only falling back to `done` when `budget < 20`.
- `apps/web/src/lib/presets.ts`:
  - Update `Aggressive Raider`: when `budget < dmg`, fire `shoot <dir> (budget / 2)` if `budget - 20` else `done`.
  - Update `Turtle Economy`: when `opp / 10 - 1 > 0` and `budget - 400 > 0`, move toward `opp % 10` instead of always `move up`.

### 4.6 Step-by-Step Debugger (`Step +1 Action`) & Audio Throttling
- **Backend Step Command:**
  - `RoomWebSocketController`: add `@MessageMapping("/rooms/{roomId}/playback/step")` calling `auth.session().stepSinglePlayback(auth.principal().seatIndex(), clock.millis())` followed by `broadcaster.broadcastRoomTick(auth.session())`.
  - `GameSession.stepSinglePlayback(int callerSeat, long nowMs)`:
    - Enforce same seat authorization as `setPlayback(...)` (`1P`: human; `2P`: active seat).
    - Require `phase == TurnPhase.EXECUTING && paused` (else throw `IllegalRoomStateException("Playback must be paused during EXECUTING to step")`).
    - Call `stepSingleActionLocked(nowMs)` once (regardless of `speed == INSTANT`), update `lastTickEpochMs = nowMs`, `lastActivityEpochMs = nowMs`, increment `stateSeq++`.
- **Frontend Step Control & Store:**
  - `gameStore.ts`: add `stepPlayback()` publishing to `/app/rooms/${roomId}/playback/step`.
  - `PlaybackControls.tsx`: add a compact **Step** button (`StepForward` icon) enabled when `playbackAllowed && phase === "EXECUTING" && paused`.
- **Web Audio Throttling (`PlayWorkspace.tsx` / `sound.ts`):**
  - When `appended` contains multiple events in a single update (e.g., `PlaybackSpeed.INSTANT`):
    - Do not call `playSfxCue` for every single event in the loop; instead determine the single highest-priority non-skipped cue in that batch (`victory`/`defeat` > `error` > `shoot` > `relocate` > `collect` > `invest` > `move`) and play it once, plus enforce a `65ms` per-cue cooldown inside `sound.ts` so rapid `X4` ticks never clip.

### 4.7 Client-Side Real-Time Syntax Linter (`hexscriptValidator.ts`)
- Create `apps/web/src/lib/hexscriptValidator.ts` porting `PlanTokenizer` and `PlanParser` rules:
  - Same keywords (`if`, `then`, `else`, `while`, `opponent`, `nearby`, `done`, `relocate`, `move`, `invest`, `collect`, `shoot`, `up`, `upright`, `downright`, `down`, `downleft`, `upleft`), `#` comments, single-char symbols, integer range (`<= 2147483647`), `MAX_AST_DEPTH = 256`, and matching `SyntaxDiagnostic { line, column, message }` output.
- Wire into `gameStore.ts` / `HexScriptEditor.tsx`:
  - Run `validateHexScript(script)` debounced (`200ms`) whenever `draftPlan` changes, updating `liveDiagnostics` locally **without** hitting `/api/plans/validate`.
  - Keep the `Check Syntax` button working instantaneously via local validation (or optionally calling `api.validatePlan` only if explicitly desired — wait: running local check immediately + keeping `api.validatePlan` in `api.ts` for compatibility avoids rate-limit exhaustion completely; or `validateDraftPlan` runs local check immediately and skips network when valid? Wait: let's check existing `gameStore.test.ts` and `HexScriptEditor.test.tsx` to make sure we don't break tests expecting `api.validatePlan` on `validateDraftPlan()`! Solution: keep `validateDraftPlan()` calling `api.validatePlan` when the user explicitly clicks `Check Syntax`, while the **200ms auto-lint on typing** runs `validateHexScript()` purely locally!).

### 4.8 Editor UX: Starter Template, Persistent Drafts & Auto-Play Revise Flow
- **Starter Template in `INIT_PLANNING`:**
  - Add a concise default starter script in `presets.ts` (`DEFAULT_STARTER_SCRIPT`, e.g., `Starter Balanced` or a clean 12-line starter) and prefill `draftPlan` on initial `INIT_PLANNING` room load if `myPlan === ""` and no saved draft exists in `localStorage`. Show a clear hint badge `"Starter loaded — ready to submit or customize"`.
- **Per-Room Draft Persistence (`storage.ts` + `gameStore.ts`):**
  - Save `draftPlan` per room in `localStorage` (`hexscript.draft.<roomId>`) whenever `isDirty` is true, restore on reconnect/reload if `myPlan` hasn't superseded it, and clear on `closeRoom` / `rematch`? (Keep draft across `rematch` since server preserves human draft!).
- **Unblock Typing During `EXECUTING` & Opponent Turn:**
  - In `HexScriptEditor.tsx`: set `effectiveReadOnly = readOnly || phase === "GAME_OVER"` (allow editing during `EXECUTING` and `LOBBY`/`REVISION` while keeping the `Submit` button disabled with an explanatory lock note until `canSubmit`).
- **Auto-Play + Revise Helper:**
  - When `viewerPlayer?.autoPlay` is `true` and `isDirty` is `true` (meaning user edited code while Auto-Play is on), display a prominent inline action bar in `HexScriptEditor` / `PlaybackControls`: `"Auto-Play is active — turns will auto-run without pausing to revise"` with a one-click **"Pause Auto-Play to Revise"** button (`onSetAutoPlay(false)`).

### 4.9 HexBoard Camera Follow & Touch Drag-Pan
- **True Camera Follow (`HexBoard.tsx`):**
  - Track `highlightedTile` changes when `followAction === true` (and not currently dragging).
  - If `scrollContainerRef.current` overflows (`scrollWidth > clientWidth || scrollHeight > clientHeight`), smoothly `scrollTo` center `highlightedTile` using the same `scaleX`/`scaleY` math as `handleCenterCrew`.
- **Pointer/Touch Drag-Pan (`HexBoard.tsx`):**
  - Upgrade mouse-only drag (`onMouseDown` / `onMouseMove` / `onMouseUp`) to unified `PointerEvent` (`onPointerDown` / `onPointerMove` / `onPointerUp` / `onPointerCancel` with `touch-action: pan-x pan-y` or `none` when zoomed) so dragging works smoothly on both mouse and touch screens while preserving tap-to-select hex (`hypot(dx, dy) <= 5`).

---

## 5. What's Left to the Builder

- Exact debounce timer (`200ms`) and cleanup inside `HexScriptEditor` / `gameStore` for `validateHexScript`.
- Exact helper extraction for `centerOnCoord(row, col)` shared between `handleCenterCrew` and `followAction` `useEffect` in `HexBoard.tsx`.
- Ensuring all existing backend (`JUnit 5`) and frontend (`Vitest` + `ESLint` + `tsc`) tests are updated/extended to cover every new rule and bug fix without breaking existing mock contracts.
