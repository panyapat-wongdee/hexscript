# HexScript Round 5: Engine Safety, Security Hardening, Replay Integrity & Product Polish — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve all 1 Critical, 8 High, 15 Medium, and 10 Low/Polish findings from the Round 5 codebase audit, including replacing legacy `/how-to-play` prototype screenshots with interactive HexScript visual walkthrough cards/diagrams.

**Architecture:** Three sequential, independently verifiable phases committed natively on `main`: Phase 5A hardens `apps/server` (stack-safe iterative expression chains, scheduler fault isolation, Fog-of-War & spectator closures, URI normalization, STOMP/presence hardening, Bot AI economy, Quick Play/lifecycle atomicity); Phase 5B hardens `apps/web` (auto-replay auth, strict replay validation & compound-interest reconstruction, Java↔TS parity, Board/Puzzle/Lobby UX, interactive `/how-to-play` walkthrough, SSR/metadata/logo optimization); Phase 5C aligns `next.config.ts`, Docker Compose, Cloud Run, CI smoke checks, docs, and repo hygiene.

**Tech Stack:** Java 25 LTS, Spring Boot 4, Gradle 9.9.2, JUnit 5; Node 24, Next.js 16 (App Router), React 19, TypeScript, Vitest, ESLint 9; Docker, Cloud Run, Render, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-04-round5-engine-security-replay-and-product-polish-design.md`

## Global Constraints

- Strictly Serverless / Zero-DB: no database, Redis, or external state store.
- Backend verification: `.\apps\server\gradlew.bat -p apps\server test` (0 failures).
- Frontend verification (from `apps/web`): `npx.cmd eslint . --max-warnings=0`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run --maxWorkers=2`, `npm.cmd run build`.
- Keep `GameSession.lock` strictly a leaf lock (never invoke `RoomManager`, `RoomBroadcaster`, or `WebSocketPresenceListener` while holding `GameSession.lock`).
- Preserve 100% Java ↔ TypeScript parser/validator parity across `docs/parity/hexscript-corpus.json`.

## Review Focus

1. **Nested parenthesized binary chains (`((((0+1+...+1)+1+...)...))`) under tight thread stack (`-Xss256k`):** Evaluating a 31-deep nested 128-chain (~3,968 binary ops) must succeed without `StackOverflowError`, and even if `StackOverflowError` is injected in a room tick, `TurnScheduler` must keep ticking all other rooms. (Pinned in Task 1.)
2. **1P-vs-Bot Fog-of-War & `/bot-fill` / `/continue-bot` spectator bypass + disconnect-forfeit Fog reveal:** Creating a 1P Fog room via REST (with omitted or `false` `allowSpectators`) or converting a Fog lobby to bot must reject `POST /spectate` with 403, and a disconnect-forfeit `GAME_OVER` in Fog must not expose hidden tiles or `revealedPlans` while `continueVsBot` is available. (Pinned in Task 2.)
3. **Servlet matrix-parameter bypass (`POST /api/rooms;a=1`, `GET /api;a=1/rooms/ABC`):** Both `RateLimitFilter` and `SecurityHeadersFilter` must normalize matrix segments before rule matching so rate limits and `Cache-Control: no-store` apply identically to Spring MVC routes. (Pinned in Task 3.)
4. **Auto-save replay on private/Quick Play/forfeit matches & crafted malicious `#replay=` URL hashes:** `PlayWorkspace` must pass `seatToken` on `GAME_OVER` replay fetch (including across identical-turn rematches), and `isValidReplay` must reject `rows: 10000`, `Infinity`, floats, `null` event entries, and missing `winnerSeat` before saving to `localStorage`. (Pinned in Tasks 5 & 6.)
5. **Local production build CSP (`npm run build && npm run start` without `.env.local`) & interactive `/how-to-play` walkthrough:** Default `http://localhost:8080` / `ws://localhost:8080` must be permitted when `NEXT_PUBLIC_*` vars are unset, cloud builds with `NEXT_PUBLIC_*` stay strictly origin-pinned, and `/how-to-play` renders interactive HexScript cards with zero legacy UPBEAT screenshots. (Pinned in Tasks 8 & 9.)

---

## Phase 5A — Backend Engine Safety, Security, Fog-of-War, Bot AI & Lifecycle (`apps/server`)

### Task 1: Stack-Safe Expression Chains, Empty-Block Metering & Scheduler Fault Isolation

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanParser.java:195-275`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/BinaryExpr.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/CompareExpr.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/LogicalExpr.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanExecutor.java:105-179`
- Modify: `apps/server/src/main/java/com/hexscript/room/TurnScheduler.java:207-250`
- Test: `apps/server/src/test/java/com/hexscript/lang/PlanExecutorTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/TurnSchedulerTest.java`

**Interfaces:**
- Produces:
  - Iterative evaluation in `BinaryExpr`, `CompareExpr`, `LogicalExpr` (retaining existing 3-arg constructors for any direct test callers, plus list/chain constructors used by `PlanParser`).
  - `PlanExecutor.nextAction()` catches `StackOverflowError` -> sets `runtimeError`.
  - `TurnScheduler.tick()` catches `RuntimeException | StackOverflowError` per session.

- [ ] **Step 1: Write failing backend tests**
  - In `PlanExecutorTest`:
    - `nestedParenthesizedBinaryChainsEvaluateWithoutStackOverflow`: build a script with 25 nested parenthesized 100-term `+1` chains (`2,500` ops), run it on a `Thread` with `256 * 1024` stack size (`new Thread(null, runnable, "tight-stack", 256 * 1024)`), assert it evaluates to `2500` with `runtimeError() == null`.
    - `emptyBlocksAreMeteredAgainstStatementLimit`: `while (1) { {} {} {} ... (500 empty blocks) }` with `maxStatementsPerTurn = 100` trips `stepLimitReached() == true` promptly instead of spinning unboundedly.
  - In `TurnSchedulerTest`:
    - `stackOverflowErrorInOneSessionDoesNotStopSchedulerOrOtherRooms`: stub/trigger `StackOverflowError` during one room's tick and assert `TurnScheduler.tick()` does not throw and still ticks the second active room.

- [ ] **Step 2: Run targeted tests to verify they fail**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.lang.PlanExecutorTest" --tests "com.hexscript.room.TurnSchedulerTest"`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement iterative chain AST evaluation, empty-block metering & `StackOverflowError` isolation**
  - Refactor `BinaryExpr`, `CompareExpr`, and `LogicalExpr` to store `Expr first` + `List<Step>` (`record Step(Operator op, Expr right)`) and evaluate in a `for` loop (calling `ctx.recordExprEval()` on each step, preserving short-circuiting in `LogicalExpr` and exact overflow/div0 checks in `BinaryExpr`), while keeping the `(Expr left, Operator op, Expr right)` convenience constructor delegating to `List.of(new Step(op, right))`.
  - Update `PlanParser.parseOrExpr`, `parseAndExpr`, `parseEqualityExpr`, `parseRelationalExpr`, `parseAdditiveExpr`, and `parseTerm` to collect `List<Step>` inside each `while` loop (still enforcing `checkChain(tkz, ++chain)`) and construct a single flattened node if `!steps.isEmpty()`.
  - In `PlanExecutor.nextAction()`:
    - When `stmt instanceof BlockStmt nested`: if `nested.statements().isEmpty()`, check `stepsEvaluatedThisTurn >= maxStepsPerTurn || totalStatementsThisTurn >= maxTurnStatements` (`return finishAtStepLimit()`), increment both counters, and `continue;`.
    - Expand catch clause from `catch (ArithmeticException | EvalError ex)` to handle `StackOverflowError` cleanly with `"Expression evaluation stack limit exceeded"`.
  - In `TurnScheduler.tick()`: catch `RuntimeException | StackOverflowError` in both the presence loop (`line 217`) and execution loop (`line 246`), logging at `ERROR`.

- [ ] **Step 4: Re-run targeted tests**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.lang.PlanExecutorTest" --tests "com.hexscript.room.TurnSchedulerTest"`
  - Expected: PASS.

---

### Task 2: Fog-of-War, Spectator Access Control & Event Privacy Closures

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/CreateRoomRequest.java:45-56`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameEngine.java:489-500`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java:240-270, 675-695, 770-805, 1300-1325, 1635-1695`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java:65-115, 280-338`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomViewProjectionTest.java`

**Interfaces:**
- Produces:
  - `CreateRoomRequest.resolvedAllowSpectators() -> boolean` (honors explicit `allowSpectators`, defaults to `mode == ONE_PLAYER_BOT && !fogOfWar`).
  - `GameSession.SequencedEvent(long seq, TurnEvent event, boolean[] visibleToSeatsAtRecord)` with `boolean wasVisibleAtRecord(int seatIndex)`.

- [ ] **Step 1: Write failing tests**
  - In `RoomRestControllerTest`:
    - `onePlayerBotFogRoomRejectsSpectatorsByDefaultAndWhenExplicitlyFalse`: `POST /api/rooms` with `ONE_PLAYER_BOT` + `fogOfWar: true` (both omitted and `allowSpectators: false`) returns room where `POST /api/rooms/{id}/spectate` fails with `403`.
    - `onePlayerBotNonFogRoomRespectsExplicitAllowSpectatorsFalse`: `POST /api/rooms` with `ONE_PLAYER_BOT`, `fogOfWar: false`, `allowSpectators: false` rejects `/spectate` with `403`.
  - In `GameSessionTest`:
    - `convertToBotAndContinueVsBotPreserveFogSpectatorRestriction`: 2P Fog lobby converted via `convertToBot()` or post-disconnect `continueVsBot()` keeps `allowSpectators == false`.
    - `disconnectForfeitInFogKeepsBoardAndPlansMaskedUntilResolved`: after 60s disconnect forfeit in Fog of War, winner's `GAME_OVER` projection has `revealedPlans == null` and fogged opponent City Center remains `HIDDEN`, whereas natural defeat reveals both.
    - `resignMarksCallerPlayerDefeated`: after `resign(0, now)`, player 0 reports `defeated == true` in both `RoomViewResponse` and `MatchReplayResponse`.
  - In `RoomViewProjectionTest`:
    - `historicalFogEventStaysRedactedAfterTileIsLaterScouted`: Seat 1 acts at `(r, c)` while hidden from Seat 0; Seat 0 later scouts `(r, c)`; historical Turn 1 event remains redacted (`HIDDEN`) in Seat 0's snapshot.
    - `skippedCollectEventIsPrivateToActingSeat`: failed `collect` emits `ownerOnly = true` and is absent from opponent's projected events.

- [ ] **Step 2: Run targeted tests to verify they fail**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.api.RoomRestControllerTest" --tests "com.hexscript.room.GameSessionTest" --tests "com.hexscript.room.RoomViewProjectionTest"`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement Fog-of-War & spectator access fixes**
  - Update `CreateRoomRequest.resolvedAllowSpectators()` to honor non-null `allowSpectators` and default to `resolvedMode() == GameMode.ONE_PLAYER_BOT && !Boolean.TRUE.equals(resolvedConfig().fogOfWar())`.
  - Update `GameSession` constructor (`this.allowSpectators = allowSpectators;`), `convertToBot()` (`if (!Boolean.TRUE.equals(config.fogOfWar())) { this.allowSpectators = true; }`), and `continueVsBot()` (same guard). Check `GameSession.withSpawns` helper overloads to keep existing non-fog tests passing.
  - In `RoomViewProjection.projectLocked()`:
    - Compute `boolean revealEndgame = phase == TurnPhase.GAME_OVER && !(forfeitedByDisconnect && Boolean.TRUE.equals(config.fogOfWar()));`
    - Use `revealEndgame` instead of `phase == TurnPhase.GAME_OVER` for `openObserver` and `revealedPlans`.
  - Add `boolean[] visibleToSeatsAtRecord` to `GameSession.SequencedEvent`, populated inside `recordEventLocked()` when `fogOfWar` is active and `event.positionSensitive() && event.row() != null && event.col() != null`. Update `RoomViewProjection.projectEvent()` to check `sequenced.wasVisibleAtRecord(viewerSeat)` when present.
  - In `GameEngine.executeCollect()`: use `TurnEvent.locatedPrivateEvent(...)` on skipped collect.
  - In `GameSession.resign()`: call `engine.player(callerSeat).markDefeated()`.

- [ ] **Step 4: Re-run targeted tests**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.api.RoomRestControllerTest" --tests "com.hexscript.room.GameSessionTest" --tests "com.hexscript.room.RoomViewProjectionTest"`
  - Expected: PASS.

---

### Task 3: HTTP Filter Path Normalization, STOMP Frame Rate Limit & Presence Hardening

**Files:**
- Create: `apps/server/src/main/java/com/hexscript/config/RequestPathNormalizer.java`
- Modify: `apps/server/src/main/java/com/hexscript/config/RateLimitFilter.java:115-130`
- Modify: `apps/server/src/main/java/com/hexscript/config/SecurityHeadersFilter.java:25-35`
- Modify: `apps/server/src/main/java/com/hexscript/config/SeatTokenChannelInterceptor.java:25-125`
- Modify: `apps/server/src/main/java/com/hexscript/config/WebSocketPresenceListener.java:25-105`
- Test: `apps/server/src/test/java/com/hexscript/config/RateLimitFilterTest.java`
- Test: `apps/server/src/test/java/com/hexscript/config/SecurityHeadersFilterTest.java`
- Test: `apps/server/src/test/java/com/hexscript/config/SeatTokenChannelInterceptorTest.java`
- Test: `apps/server/src/test/java/com/hexscript/config/WebSocketPresenceListenerTest.java`

**Interfaces:**
- Produces:
  - `RequestPathNormalizer.normalizePath(HttpServletRequest request) -> String` (strips RFC 3986 matrix `;...` params per segment via `RequestPath.parse`).
  - `SeatTokenChannelInterceptor` enforces coarse per-token `SEND` rate limit (`60` frames / 10s).
  - `WebSocketPresenceListener` clears `broadcaster.clearPrincipalBaseline(token)` on final disconnect and caps `disconnectedTombstones` at `4_096`.

- [ ] **Step 1: Write failing tests**
  - In `RateLimitFilterTest`: `matrixParametersDoNotBypassRateLimit` — `POST /api/rooms;bypass=1` and `POST /api;a=1/rooms` hit the `create_room` bucket and return `429` after 5 calls.
  - In `SecurityHeadersFilterTest`: `matrixParametersStillReceiveNoStoreCacheControl` — `GET /api;a=1/rooms/ABC123` receives `Cache-Control: no-store`.
  - In `SeatTokenChannelInterceptorTest`: `rapidSendFramesExceedingPreDeserializationLimitAreRejected` — sending >60 STOMP `SEND` frames within 10s throws `RoomAccessDeniedException` (or rate-limit rejection) at the interceptor before payload deserialization.
  - In `WebSocketPresenceListenerTest`:
    - `spectatorDisconnectClearsBroadcasterBaseline` — disconnecting the last WebSocket session of a spectator clears its snapshot baseline in `RoomBroadcaster`.
    - `disconnectedTombstonesStayBoundedAtMaxCapacity` — >4,096 unauthenticated disconnects keep map size `<= 4_096`.

- [ ] **Step 2: Run targeted tests to verify they fail**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.config.RateLimitFilterTest" --tests "com.hexscript.config.SecurityHeadersFilterTest" --tests "com.hexscript.config.SeatTokenChannelInterceptorTest" --tests "com.hexscript.config.WebSocketPresenceListenerTest"`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement path normalizer, STOMP send throttle & presence fixes**
  - Create `RequestPathNormalizer.java` using `org.springframework.http.server.RequestPath.parse(uri, contextPath).pathWithinApplication()` to extract `PathSegment.valueToMatch()` segments joined with `"/"` (falling back safely if parsing fails).
  - Wire `RequestPathNormalizer.normalizePath(request)` into `RateLimitFilter` and `SecurityHeadersFilter`.
  - Add bounded per-token `SEND` window limiter (`MAX_SEND_FRAMES_PER_WINDOW = 60`, `WINDOW_MS = 10_000L`, `MAX_RATE_BUCKETS = 4_096`) to `SeatTokenChannelInterceptor` (injectable `Clock` overload for deterministic unit tests).
  - In `WebSocketPresenceListener.onSessionDisconnect()`: track `boolean lastSessionClosed` inside `presenceLock`, then call `broadcaster.clearPrincipalBaseline(principal.seatToken())` outside `presenceLock` when `lastSessionClosed` is `true`; bound `disconnectedTombstones` to `MAX_TOMBSTONES = 4_096` (evicting expired entries, then oldest entries if still full).

- [ ] **Step 4: Re-run targeted tests**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.config.RateLimitFilterTest" --tests "com.hexscript.config.SecurityHeadersFilterTest" --tests "com.hexscript.config.SeatTokenChannelInterceptorTest" --tests "com.hexscript.config.WebSocketPresenceListenerTest"`
  - Expected: PASS.

---

### Task 4: Bot AI Economy, Atomic Quick Play, Lifecycle & Engine Edge Cases

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/bot/BotPlanLibrary.java:229-312`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameEngine.java:460-480, 588-610`
- Modify: `apps/server/src/main/java/com/hexscript/engine/Territory.java:20-55`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java:140-265`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java:155-270, 1365-1390, 1525-1555`
- Test: `apps/server/src/test/java/com/hexscript/bot/BotPlanLibraryTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/engine/GameEngineTest.java`

**Interfaces:**
- Produces:
  - All 5 `BotPersonality` scripts parse cleanly and include `collect` economy sustainability + guarded `relocate`.
  - `RoomManager.quickPlay()` atomically pairs concurrent callers into a single lobby under `roomCreationLock`.
  - `RoomManager.joinRoom()` evicts expired lobbies immediately instead of admitting a joiner.

- [ ] **Step 1: Write failing tests**
  - In `BotPlanLibraryTest`:
    - `allBotPersonalitiesHarvestBudgetAcross20TurnsAndAvoidNoOpRelocate`: run each personality (`RUSHER`, `ECONOMIST`, `FORTRESS`, `HUNTER`, `BALANCED`) for 20 turns against a passive opponent; verify each contains valid `collect` harvesting, stays economically active (non-zero actions/budget recovery), and never wastes budget relocating onto its own City Center.
  - In `GameEngineTest`:
    - `relocateOnOwnCityCenterSkipsWithoutChargingBudget`: `relocate` while standing on own City Center emits private skip and leaves budget unchanged.
    - `investNearMaxDepositWithFractionalInterestDoesNotOvercharge`: tile at `maxDeposit - 0.1` skips invest without charging 1 budget.
    - `territoryOwnedCountsHandlesMoreThanFourSeats`: calling `countOwned` / `setOwner` for seat index `5` works without `ArrayIndexOutOfBoundsException`.
  - In `RoomManagerTest`:
    - `concurrentQuickPlayRequestsPairIntoSingleRoom`: launch 2 threads hitting `quickPlay()` simultaneously on an empty manager (synchronized with `CountDownLatch`); assert both receive the same `roomId` (seat 0 and seat 1) and `activeSessions().size() == 1`.
    - `joinRoomRejectsAndEvictsExpiredAbandonedLobby`: Seat 0 disconnects in `LOBBY`, advance clock past 60s without running `evictExpiredRooms()`, call `joinRoom()`; assert `RoomNotFoundException` is thrown and room is evicted.
  - In `GameSessionTest`:
    - `unattendedAutoPlayWithMaxTurnsZeroEventuallyStopsRefreshingOwnerActivity`: with `maxTurns = 0` and stalemate `done` + Auto-Play, after `50` unattended turns `ownerLastActivityEpochMs` stops advancing so idle eviction succeeds.
    - `seatOneAutoPlayDoesNotRefreshOwnerLastActivity`: in 2P Online, Seat 1 Auto-Play does not advance Seat 0's `ownerLastActivityEpochMs`.

- [ ] **Step 2: Run targeted tests to verify they fail**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.bot.BotPlanLibraryTest" --tests "com.hexscript.room.RoomManagerTest" --tests "com.hexscript.room.GameSessionTest" --tests "com.hexscript.engine.GameEngineTest"`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement Bot AI, Quick Play atomicity, lifecycle & engine fixes**
  - In `BotPlanLibrary.java`: add `collect` logic to `RUSHER`, `ECONOMIST`, `FORTRESS`, and `HUNTER`, and add `(currow != centerrow || curcol != centercol)` to `RUSHER` and `HUNTER` relocate guards.
  - In `GameEngine.java`:
    - In `executeRelocate()`: if `crew.row() == player.centerRow() && crew.col() == player.centerCol()`, record `locatedPrivateEvent` skip and return without charging 10.
    - In `executeInvest()`: compute `int gap = Math.max(0, (int) Math.floor(config.maxDeposit() - region.deposit()))`.
  - In `Territory.java`: grow `ownedCounts` dynamically when `seat >= ownedCounts.length`.
  - In `RoomManager.java`:
    - Run `quickPlay()` scan-or-create inside `synchronized (roomCreationLock)` and pass `quickPlayLobby = true` into `GameSession` construction before inserting into `sessions`.
    - In `joinRoom()`: inside `sessions.computeIfPresent()`, check `session.isEvictable(nowMs, idleTtlMs, finishedTtlMs)`; if evictable, remove tokens, mark evicted for cleanup/broadcast outside the lambda, return `null`, and throw `RoomNotFoundException`.
  - In `GameSession.java`: track `autoPlayTurnsSinceHumanActivity` (reset on explicit human actions) and only refresh `ownerLastActivityEpochMs` during Auto-Play when Seat 0 (or sole human) is in Auto-Play AND (`config.maxTurns() > 0 || autoPlayTurnsSinceHumanActivity < 50`).

- [ ] **Step 4: Run full Backend verification suite & commit Phase 5A**
  - Run: `.\apps\server\gradlew.bat -p apps\server test`
  - Expected: `BUILD SUCCESSFUL`, 0 failures.
  - Commit Phase 5A on `main`.

---

## Phase 5B — Frontend Replay, Parity, UX, Interactive Walkthrough & App Shell (`apps/web`)

### Task 5: Auto-Save Replay Auth (`seatToken`) & Rematch Key Lifecycle

**Files:**
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx:160-285, 800-835, 1370-1438`
- Test: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`

**Interfaces:**
- Consumes: `fetchRoomReplay(roomId, signal?, seatToken?)` from `apps/web/src/lib/api.ts`.

- [ ] **Step 1: Write failing tests in `PlayWorkspace.test.tsx`**
  - `autoFetchesReplayWithSeatTokenOnGameOver`: transition room to `GAME_OVER` with saved `seatToken` and assert `fetchRoomReplay` was called with `(roomId, undefined, seatToken)`.
  - `rematchEndingOnSameTurnAndWinnerStillSavesReplayAndShowsOverlay`: complete match 1 at `realTurn: 3, winnerSeat: 0`, dismiss Game Over overlay, transition to `INIT_PLANNING` (rematch), then back to `GAME_OVER` at `realTurn: 3, winnerSeat: 0`; assert `fetchRoomReplay` is called a second time and Game Over overlay is visible again.

- [ ] **Step 2: Run targeted Vitest test to verify it fails**
  - Run (from `apps/web`): `npx.cmd vitest run src/components/game/__tests__/PlayWorkspace.test.tsx`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Pass `seatToken` and fix rematch key lifecycle in `PlayWorkspace.tsx`**
  - Pass `seatToken={activeToken}` into `RoomContent`.
  - Call `fetchRoomReplay(room.roomId, undefined, seatToken)` on `GAME_OVER`.
  - Reset `savedReplayKeyRef.current = null` and `setGameOverDismissedKey(null)` when `room.phase !== "GAME_OVER"`, and include `room.stateSeq` (or a monotonic game-over episode counter) in `currentGameOverKey`.

- [ ] **Step 4: Re-run targeted Vitest test**
  - Run (from `apps/web`): `npx.cmd vitest run src/components/game/__tests__/PlayWorkspace.test.tsx`
  - Expected: PASS.

---

### Task 6: Replay Validation Hardening, Compound Interest Reconstruction & Playback Fixes

**Files:**
- Modify: `apps/web/src/lib/replay.ts:1-60, 265-395`
- Modify: `apps/web/src/components/replay/ReplayWorkspace.tsx:55-160, 190-325, 375-435`
- Test: `apps/web/src/lib/__tests__/replay.test.ts`
- Test: `apps/web/src/components/replay/__tests__/ReplayWorkspace.test.tsx`

**Interfaces:**
- Consumes: `GAME_CONFIG_LIMITS` (`apps/web/src/lib/configLimits.ts` or `types/hexscript.ts`), `computeInterestRate` (`apps/web/src/lib/turnSimulator.ts`).
- Produces: hardened `isValidReplay()`, compound-interest-accurate `buildReplayFrameAtCursor()`.

- [ ] **Step 1: Write failing tests**
  - In `replay.test.ts`:
    - `isValidReplayRejectsOversizedNonIntegerAndMalformedPayloads`: rejects `rows: 10000`, `cols: Infinity`, `rows: 4.5`, `events: [null]`, omitted `winnerSeat` (`undefined`), `events.length > 25_000`, and `players.length > 8`.
    - `buildReplayFrameAtCursorAppliesCompoundInterestOnTurnStart`: constructs a replay with an owned tile (including a Gold Vein) and `TURN_START` events across 3 turns without touching that tile; verifies deposit compounds each turn according to `computeInterestRate` and caps at `maxDeposit`.
  - In `ReplayWorkspace.test.tsx`:
    - `scrubbingRangeInputPausesPlaybackAndZeroEventsDisablesPlay`
    - `switchingToSmallerReplayResetsSelectedTile`

- [ ] **Step 2: Run targeted Vitest tests to verify they fail**
  - Run (from `apps/web`): `npx.cmd vitest run src/lib/__tests__/replay.test.ts src/components/replay/__tests__/ReplayWorkspace.test.tsx`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement replay hardening, interest compounding & playback fixes**
  - Tighten `isValidReplay()` in `replay.ts` with integer bounds `1..30`, array length caps (`players <= 8`, `initialTiles <= rows * cols`, `events <= 25_000`), `winnerSeat === null || (Number.isInteger(winnerSeat) && winnerSeat >= 0)`, and non-null object checks for elements of `players`, `initialTiles`, and `events`.
  - Update `buildReplayFrameAtCursor()` to track floating-point deposits and accrue `computeInterestRate` on `TURN_START` (`ev.seatIndex >= 0 && ev.turn >= 1`), syncing exact values on `ev.tileDepositAfter`.
  - In `ReplayWorkspace.tsx`: check `winnerSeat != null`, move stop-at-end check out of `setCursor` updater into the effect body, disable Play when `events.length === 0`, pause playback on range `onChange`, and reset `selectedTile` & `showFinalPlans` on replay switches.

- [ ] **Step 4: Re-run targeted Vitest tests**
  - Run (from `apps/web`): `npx.cmd vitest run src/lib/__tests__/replay.test.ts src/components/replay/__tests__/ReplayWorkspace.test.tsx`
  - Expected: PASS.

---

### Task 7: Language/Config Parity, `stompClient`, Board/Lobby/Puzzle UX & Audio Polish

**Files:**
- Modify: `apps/web/src/lib/hexscriptValidator.ts:340-365`
- Modify: `apps/web/src/lib/turnSimulator.ts:535-720, 840-870`
- Modify: `apps/web/src/lib/stompClient.ts:245-315`
- Modify: `apps/web/src/lib/sound.ts:105-145`
- Modify: `apps/web/src/components/lobby/CreateRoomForm.tsx:190-220, 690-720`
- Modify: `apps/web/src/components/lobby/RoomBrowser.tsx:55-65`
- Modify: `apps/web/src/components/game/HexBoard.tsx:620-635, 795-815, 1090-1102`
- Modify: `apps/web/src/components/game/MatchHeader.tsx:215-275, 495-545`
- Modify: `apps/web/src/components/game/RoomOverlays.tsx:390-405, 600-615`
- Modify: `apps/web/src/components/game/TileInspector.tsx:160-175`
- Modify: `apps/web/src/components/game/HexScriptEditor.tsx:560-580, 940-970`
- Modify: `apps/web/src/components/puzzles/PuzzleWorkspace.tsx:175-245, 270-312`
- Test: `apps/web/src/lib/__tests__/hexscriptValidator.test.ts`, `turnSimulator.test.ts`, `sound.test.ts`
- Test: `apps/web/src/components/lobby/__tests__/RoomBrowser.test.tsx`, `CreateRoomForm.test.tsx`
- Test: `apps/web/src/components/game/__tests__/HexBoard.test.tsx`, `MatchHeader.test.tsx`
- Test: `apps/web/src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`

- [ ] **Step 1: Write failing tests**
  - `hexscriptValidator.test.ts`: accepts exactly `8,192` non-EOF tokens and rejects `8,193`.
  - `turnSimulator.test.ts`: dense expression loop trips `Expression evaluation limit exceeded`; `while (1) {}` with `maxStatementsPerTurn = 10_000` exits cleanly via `MAX_WHILE_ITERATIONS` before `stepLimitReached`; empty blocks are metered.
  - `CreateRoomForm.test.tsx`: rejects `0` seconds when `unlimitedTimers` is `false`.
  - `RoomBrowser.test.tsx`: hides "Close Room" button when saved session is a spectator (`seatIndex: -1`) on a `ONE_PLAYER_BOT` room.
  - `HexBoard.test.tsx`: `pointerDown` -> `pointerLeave` -> `pointerDown` does not trigger phantom pinch-zoom; defeated player's crew marker is hidden.
  - `PuzzleWorkspace.test.tsx`: pressing `Space` while focused on a `<button>` or `[role="button"]` hex tile does not toggle Play/Pause; outcome transition to `WON` triggers victory SFX; `Run Instant` does not flood VFX.
  - `MatchHeader.test.tsx`: `confirmingResign` resets when phase transitions to `GAME_OVER` / `LOBBY`.
  - `sound.test.ts`: volume `0` does not schedule oscillator/gain nodes.

- [ ] **Step 2: Run targeted Vitest tests to verify they fail**
  - Run (from `apps/web`): `npx.cmd vitest run src/lib/__tests__/hexscriptValidator.test.ts src/lib/__tests__/turnSimulator.test.ts src/components/lobby/__tests__/RoomBrowser.test.tsx src/components/game/__tests__/HexBoard.test.tsx src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement parity, transport, board, puzzle, lobby & UI/audio fixes**
  - Apply each targeted fix specified in Spec §3.3 across the listed files.

- [ ] **Step 4: Re-run targeted Vitest tests**
  - Run (from `apps/web`): `npx.cmd vitest run src/lib/__tests__/hexscriptValidator.test.ts src/lib/__tests__/turnSimulator.test.ts src/components/lobby/__tests__/RoomBrowser.test.tsx src/components/lobby/__tests__/CreateRoomForm.test.tsx src/components/game/__tests__/HexBoard.test.tsx src/components/game/__tests__/MatchHeader.test.tsx src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`
  - Expected: PASS.

---

### Task 8: Interactive `/how-to-play` Visual Walkthrough Cards/Diagrams & App Shell Polish

**Files:**
- Create: `apps/web/src/components/how-to-play/WalkthroughGallery.tsx`
- Modify: `apps/web/src/app/how-to-play/page.tsx:1-215, 730-771`
- Delete: `apps/web/public/howToPlay/main.png`, `configuration.png`, `constructionPlanP1.png`, `constructionPlanP2.png`, `editPlan.png`, `territory.png`, `betweenTurn.png`, `finish.png`
- Modify: `apps/web/src/app/how-to-play/__tests__/page.test.tsx`
- Modify: `apps/web/src/app/play/[roomId]/page.tsx:18-26`
- Modify: `apps/web/src/components/lobby/LobbyClient.tsx:525-535`
- Modify: `apps/web/src/app/replay/page.tsx:1-25`
- Modify: `apps/web/src/app/error.tsx`
- Create: `apps/web/src/app/global-error.tsx`
- Create: `apps/web/src/app/loading.tsx`
- Create: `apps/web/src/app/play/[roomId]/loading.tsx`
- Modify: `apps/web/src/app/layout.tsx`
- Modify: `apps/web/src/app/robots.ts`
- Create: `apps/web/src/app/manifest.ts`
- Create: `apps/web/src/app/sitemap.ts`
- Optimize: `apps/web/public/logo.png` (256×256 PNG `<= 35 KB`)

- [ ] **Step 1: Update `how-to-play/__tests__/page.test.tsx` with tests for interactive walkthrough**
  - Assert Section 6 renders the interactive `WalkthroughGallery` with all 6 HexScript steps, zero `/howToPlay/*.png` legacy images, clickable step buttons (`aria-pressed`), and Prev/Next navigation that updates the active visual diagram card.

- [ ] **Step 2: Build `WalkthroughGallery.tsx`, replace Section 6 & delete legacy screenshots**
  - Implement `WalkthroughGallery.tsx` with 6 interactive miniature HexScript UI/SVG preview cards (Lobby, Match Rules, Monaco IDE + Simulator, Tactical Hex Board + Terrain/Fog SVG, Live Execution & Action Feed, Victory + Script Reveal + Replay) matching the real dark HexScript UI.
  - Replace `SCREENSHOTS` grid in `apps/web/src/app/how-to-play/page.tsx` with `<WalkthroughGallery />` and remove unused `Image` import if no longer used.
  - Delete all 8 PNG files under `apps/web/public/howToPlay/`.

- [ ] **Step 3: Implement App Shell, Metadata, Routes & Logo Optimization**
  - Fix duplicate title in `apps/web/src/app/play/[roomId]/page.tsx`.
  - Add SSR hero/skeleton fallback in `LobbyClient.tsx` when `!isClient` and in `replay/page.tsx` `<Suspense fallback={...}>`.
  - Rename `error.tsx` component to `RouteError`; create `global-error.tsx`, `loading.tsx`, and `play/[roomId]/loading.tsx`.
  - Compress/resize `apps/web/public/logo.png` to 256×256 PNG (`<= 35 KB`).
  - Update `layout.tsx` with `metadataBase`, `openGraph.images`, `twitter.images`, `icons`, and `export const viewport: Viewport = { themeColor: "#090d14" }`.
  - Create `manifest.ts` and `sitemap.ts`, and link `sitemap` in `robots.ts`.

- [ ] **Step 4: Run full Frontend verification suite & commit Phase 5B**
  - Run (from `apps/web`):
    - `npx.cmd eslint . --max-warnings=0`
    - `npx.cmd tsc --noEmit`
    - `npx.cmd vitest run --maxWorkers=2`
    - `npm.cmd run build`
  - Expected: All 4 commands exit `0` with 0 errors and 0 warnings.
  - Commit Phase 5B on `main`.

---

## Phase 5C — DevOps, Security Headers, Cloud Ops, Docs & Hygiene

### Task 9: CSP/Security Headers, Docker Compose, Cloud Run, CI & Tooling Hygiene

**Files:**
- Modify: `apps/web/next.config.ts:12-84`
- Modify: `docker-compose.yml:1-35`
- Modify: `deploy/cloudrun-service.yaml:45-70`
- Modify: `.gitignore:40-50`
- Modify: `apps/web/.dockerignore`
- Modify: `apps/web/package.json` & `apps/web/package-lock.json`
- Modify: `.github/workflows/ci.yml:90-145`
- Create: `apps/server/.env.example`
- Create: `.github/dependabot.yml`

- [ ] **Step 1: Update `apps/web/next.config.ts`**
  - Add `poweredByHeader: false` and `object-src 'none'`.
  - Gate `Strict-Transport-Security: max-age=63072000; includeSubDomains` on `process.env.NODE_ENV === "production"` (without `preload`).
  - When `!isDev && !apiOrigin && !wsOrigin`, add `http://localhost:8080` and `ws://localhost:8080` alongside `https:` and `wss:` to `connect-src`.

- [ ] **Step 2: Update `docker-compose.yml`, `cloudrun-service.yaml`, ignore files, `package.json`, `.env.example` & `dependabot.yml`**
  - Add `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS`, `HEXSCRIPT_MAX_ROOMS`, and `HEXSCRIPT_LOG_FORMAT` passthroughs to `docker-compose.yml`.
  - Add `timeoutSeconds: 4` to `startupProbe` and `livenessProbe` in `deploy/cloudrun-service.yaml`.
  - Update `.gitignore` to ignore `.env` and `.env.*` (whitelisting `!.env.example` and `!.env.local.example`) and add `*.tsbuildinfo`, `out/`, `build/`, `.vercel/` to `apps/web/.dockerignore`.
  - Add `"engines": { "node": ">=24" }` and bump `"@types/node": "^24.0.0"` in `apps/web/package.json` (sync lockfile via `npm install --package-lock-only` or `npm install`).
  - Create `apps/server/.env.example` and `.github/dependabot.yml`.

- [ ] **Step 3: Expand `.github/workflows/ci.yml` hygiene & container smoke checks**
  - Tighten env-file hygiene regex to match `.env.*` (excluding `.env.example` / `.env.local.example`).
  - In `docker-ci`, assert backend security/no-store headers on `/api/health`, frontend security headers (`Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, no `X-Powered-By`) on `/`, and HTTP 200 on `/robots.txt`, `/sitemap.xml`, and `/manifest.webmanifest`.

---

### Task 10: Dead Test-Output Cleanup, Docs Synchronization & Parity Corpus Expansion

**Files:**
- Delete: `apps/server/src/tokenizerTestResult.txt` and 14 zero-byte `apps/server/src/test/AllPlanTestFiles/*ParseTestResult*.txt`
- Modify: `docs/deployment.md`
- Modify: `docs/architecture.md`
- Modify: `README.md`
- Modify: `docs/parity/hexscript-corpus.json`
- Modify: `apps/server/src/test/java/com/hexscript/lang/PlanParserParityTest.java`
- Modify: `apps/web/src/lib/__tests__/hexscriptParity.test.ts`

- [ ] **Step 1: Delete the 15 dead `*TestResult*.txt` files**
  - Verify zero references via grep before deletion; keep `ConfigurationFile.txt`, `ConstructionPlan.txt`, and all non-result `AllPlanTestFiles/*.txt` plan fixtures intact.

- [ ] **Step 2: Synchronize docs (`docs/deployment.md`, `docs/architecture.md`, `README.md`)**
  - Update `docs/deployment.md` with `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS=true` for Railway/Fly.io/reverse-proxied Docker Compose, complete Backend Environment Variables table, full `JAVA_OPTS` including `-XX:+ExitOnOutOfMemoryError`, and cloud `NEXT_PUBLIC_*` note.
  - Update `docs/architecture.md` with `isQuickPlayLobby()` isolation and the 4 missing `api.ts` wrappers.
  - Tidy `README.md` doc links to point cleanly to canonical docs.

- [ ] **Step 3: Expand shared DSL parity tests & corpus**
  - Add nested parenthesized binary-chain case to `docs/parity/hexscript-corpus.json`, and add exact `8,192` (pass) / `8,193` (fail) token-count boundary assertions to both `PlanParserParityTest.java` and `hexscriptParity.test.ts`.

- [ ] **Step 4: Final Full-Stack Local Verification & Commit Phase 5C**
  - Backend: `.\apps\server\gradlew.bat -p apps\server test` -> `BUILD SUCCESSFUL` (0 failures).
  - Frontend (from `apps/web`):
    - `npx.cmd eslint . --max-warnings=0`
    - `npx.cmd tsc --noEmit`
    - `npx.cmd vitest run --maxWorkers=2`
    - `npm.cmd run build`
  - Commit Phase 5C on `main`, push to `origin/main`, and verify all 4 GitHub Actions CI jobs pass.
