# HexScript Round 4: Deep Hardening, Parity, Security & Polish — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve all Critical, High, Medium, and Low/Polish findings from the post-Round-3 codebase audit across backend engine/security/Fog-of-War/lifecycle, frontend Puzzle/Replay/parity/CSP/UX, and DevOps/Docs/Contract-Testing.

**Architecture:** Three sequential, self-contained phases committed natively on `main`: Phase 4A hardens `apps/server` (CPU DoS metering, Fog-of-War leak closure, Replay auth, STOMP/HTTP security, presence & lifecycle concurrency); Phase 4B fixes `apps/web` (Puzzle Engine bugs, Replay streaming/bomb/frame accuracy, Java↔TS parity, CSP, React 19 hydration, UX polish); Phase 4C aligns containers/CI/CD, synchronizes all docs, and adds shared DSL parity + integration tests.

**Tech Stack:** Java 25 LTS, Spring Boot 4, Gradle 9.9.2, JUnit 5; Node 24, Next.js 16 (App Router), React 19, TypeScript, Vitest, ESLint 9; Docker, Cloud Run, Render, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-04-round4-deep-hardening-parity-and-polish-design.md`

## Global Constraints

- Strictly Serverless / Zero-DB: no database, Redis, or external state store.
- Backend verification: `.\apps\server\gradlew.bat -p apps\server test` (0 failures).
- Frontend verification (from `apps/web`): `npx.cmd eslint . --max-warnings=0`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run --maxWorkers=2`, `npm.cmd run build`.
- Preserve public replay access for opted-in spectatable finished matches (`allowSpectators && !forfeitedByDisconnect`) while enforcing `X-Seat-Token` on private / mid-forfeit rooms.
- Keep `GameSession.lock` strictly a leaf lock (never invoke `RoomManager`, `RoomBroadcaster`, or `WebSocketPresenceListener` while holding `GameSession.lock`).

## Review Focus

1. **Large `#replay2=` payload (>64 KB) & decompression bomb:** Streaming deflate must never deadlock on large valid replays and must abort cleanly with `null` on >2 MB decompressed bombs. (Pinned in Task 6.)
2. **Fog-of-War `RUIN -> NORMAL` + failed action / `SCRIPT_ERROR` / 1P bot adaptation:** Opponent fog views must emit zero tile delta and zero private budget/distance/line-number/bot-personality leakage. (Pinned in Task 2.)
3. **Concurrent `RateLimitFilter` eviction + `X-Forwarded-For` spoofing from non-proxy IP:** Eviction under concurrent load must never throw `IllegalArgumentException` (`TimSort`), and direct non-proxy clients must not spoof client IP via `X-Forwarded-For` even when `trustForwardedHeaders=true`. (Pinned in Task 3.)
4. **Java ↔ TypeScript validator parity on boundary inputs (`MAX_TOKENS=8192`, `MAX_AST_DEPTH=32`, `MAX_BINARY_CHAIN=128`, `MAX_SCRIPT_CHARS=32768`):** Both JUnit and Vitest must agree on every case in `docs/parity/hexscript-corpus.json`. (Pinned in Task 11.)
5. **Seat 1 Bot in Fog-of-War Puzzle missions & multi-action variable retention:** Bot must never classify its own City Center as an enemy, and user variables modified after step 1 must persist into the next turn and `myVariables`. (Pinned in Task 5.)

---

## Phase 4A — Backend Hardening, Security, Fog-of-War & Lifecycle (`apps/server`)

### Task 1: Backend CPU DoS Protection & Engine Correctness

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/engine/Territory.java`
- Modify: `apps/server/src/main/java/com/hexscript/engine/Region.java`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameContext.java`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameEngine.java`
- Modify: `apps/server/src/main/java/com/hexscript/engine/PlayerState.java`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameConfig.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanExecutor.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/ActionStmt.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/BinaryExpr.java`, `CompareExpr.java`, `LogicalExpr.java`, `MathFuncExpr.java`, `UnaryMinusExpr.java`, `UnaryNotExpr.java`, `IdentifierExpr.java`, `SensorExpr.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Test: `apps/server/src/test/java/com/hexscript/lang/PlanExecutorTest.java`, `apps/server/src/test/java/com/hexscript/engine/GameEngineTest.java`, `apps/server/src/test/java/com/hexscript/engine/GameConfigTest.java`

**Interfaces:**
- Produces:
  - `Territory.countOwned(int seatIndex) -> int` (O(1) non-allocating owned count)
  - `GameContext.recordExprEval() -> void` (default no-op; enforced in `PlanExecutor.MeteredGameContext`)
  - `Region.initialTerrain() -> Terrain` and `Region.setInitialTerrain(Terrain)` (consumed by Task 2)

- [ ] **Step 1: Write failing backend unit tests**
  - In `PlanExecutorTest`:
    - `ownedCountIsMeteredBySensorBudget`: loop calling `ownedcount` >50,000 times in one action throws runtime error mentioning `50000`.
    - `totalTurnSensorLimitReports250000`: across multiple actions exceeding 250,000 sensor evals reports `250000` (not `50000`).
    - `deepNestedExpressionsTripExpressionEvalLimit`: loop evaluating massive pure-arithmetic expression tree (no sensors) trips `Expression evaluation limit exceeded`.
    - `shootEvaluatesDirectionBeforeAmount`: `shoot(0, 1 / 0)` returns empty/no-op on invalid direction (or `shoot(1 / 0, 10)` trips division-by-zero on direction first) — verify `directionExpr` evaluates strictly before `valueExpr`.
  - In `GameEngineTest`:
    - `territoryCountOwnedMatchesOwnedCoordsAcrossClaimClearDefeat`: verifies `territory.countOwned(seat)` equals `territory.ownedCoords(seat).size()` after spawn, invest, capture, bankrupt/defeat, and `clearRegionsOwnedBy`.
    - `turnLimitWinnerUsesExactBudgetWithoutIntOverflow`: player with `exactBudget > Integer.MAX_VALUE` beats player with lower budget instead of tying at `Integer.MAX_VALUE`.
  - In `GameConfigTest`:
    - `rejectsZeroPlanTimersWhenTimersEnabled`: `unlimitedTimers=false` with `initPlanSeconds=0` or `planRevSeconds=0` throws `IllegalArgumentException`; `unlimitedTimers=true` with `0` still succeeds.

- [ ] **Step 2: Run targeted Gradle tests to verify they fail**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.lang.PlanExecutorTest" --tests "com.hexscript.engine.GameEngineTest" --tests "com.hexscript.engine.GameConfigTest"`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement O(1) `countOwned`, expression/sensor metering, and engine fixes**
  - In `Region`: add `private Terrain initialTerrain = Terrain.NORMAL;`, `public Terrain initialTerrain()`, `public void setInitialTerrain(Terrain t)` (sets both `initialTerrain` and `terrain`), plus optional owner-change listener `IntBiConsumer` or update hooks called from `Region.setOwner` / `Region.clearOwner` wired by `Territory` to maintain `private final int[] ownedCounts = new int[2]` (or dynamic array) so `Territory.countOwned(int seatIndex)` is strictly O(1).
  - Update `GameEngine.SeatContext.ownedCount()` and `RoomViewProjection.projectPlayers()` to call `territory.countOwned(seatIdx)`.
  - In `GameContext`: add `default void recordExprEval() {}`.
  - In `PlanExecutor`:
    - Add `MAX_EXPR_EVALS_PER_ACTION = 100_000` and `MAX_TOTAL_TURN_EXPR_EVALS = 500_000L`; reset `exprEvalsThisAction = 0` in `nextAction()`.
    - Implement `recordExprEval()` and call `recordSensorEval()` inside `MeteredGameContext.ownedCount()`.
    - Fix `recordSensorEval()` to check `sensorEvalsThisAction > MAX_SENSOR_EVALS_PER_ACTION` (message `max 50000`) separately from `totalSensorEvalsThisTurn > MAX_TOTAL_TURN_SENSOR_EVALS` (message `max 250000`).
  - Call `ctx.recordExprEval()` at the top of `eval(...)` in `BinaryExpr`, `CompareExpr`, `LogicalExpr`, `MathFuncExpr`, `UnaryMinusExpr`, `UnaryNotExpr`, `IdentifierExpr`, `SensorExpr`.
  - In `ActionStmt.java`: in `SHOOT`, evaluate `directionExpr` first; if invalid direction (`< 1 || > 6`), return `Optional.empty()` before evaluating `valueExpr`.
  - In `PlayerState.java`: ensure `budget()` clamps `(int) Math.min(Integer.MAX_VALUE, Math.max(0L, (long) Math.floor(budget)))`; in `GameEngine.resolveTurnLimitWinner()`, initialize `long totalAssets = Math.max(0L, (long) Math.floor(player.exactBudget()))`.
  - In `GameConfig.java`: when `!unlimitedTimers`, enforce `initPlanSeconds >= 1` and `planRevSeconds >= 1`.

- [ ] **Step 4: Re-run targeted Gradle tests**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.lang.PlanExecutorTest" --tests "com.hexscript.engine.GameEngineTest" --tests "com.hexscript.engine.GameConfigTest"`
  - Expected: PASS.

---

### Task 2: Fog-of-War Information Leak Closure & 1P Fog Spectator Hardening

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/engine/TurnEvent.java`
- Modify: `apps/server/src/main/java/com/hexscript/engine/Territory.java` (`generateSymmetricTerrain` uses `setInitialTerrain`)
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameEngine.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomViewProjectionTest.java`, `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`

**Interfaces:**
- Consumes: `Region.initialTerrain()` from Task 1.
- Produces:
  - `TurnEvent(int turn, int seatIndex, EventType type, String message, Integer row, Integer col, boolean positionSensitive, boolean ownerOnly)` + `TurnEvent.privateEvent(...)` / `TurnEvent.locatedPrivateEvent(...)` + backward-compatible 7-arg constructor defaulting `ownerOnly = false`.

- [ ] **Step 1: Write failing Fog-of-War leak tests**
  - In `RoomViewProjectionTest`:
    - `foggedRuinTileDoesNotLeakClaimedNormalTerrain`: opponent claims a `RUIN` outside viewer vision; viewer's fogged tile still projects `terrain = "RUIN"` until viewer scouts it, then projects `"NORMAL"`.
    - `fogHidesOpponentFailedInvestShootRelocateAndInsufficientFee`: opponent fails `invest`, `shoot`, `relocate`, and hits `budget < 1` while inside viewer's vision; viewer receives zero budget/cost messages (`have `, `need `, `budget < 1`), while owning seat still sees them.
    - `fogHidesOpponentScriptErrorAndBotAdaptation`: `SCRIPT_ERROR` and 1P Fog `Bot adapted to ...` events are filtered out for non-owning non-openObserver viewers, and visible to owner / `openObserver`.
  - In `GameSessionTest`:
    - `onePlayerFogMatchDefaultsAllowSpectatorsFalse`: `ONE_PLAYER_BOT` with `fogOfWar=true` and `allowSpectators=false` keeps `allowSpectators == false`; with `fogOfWar=false` still defaults to `true`.

- [ ] **Step 2: Run tests to verify failure**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.room.RoomViewProjectionTest" --tests "com.hexscript.room.GameSessionTest"`
  - Expected: FAIL.

- [ ] **Step 3: Implement Fog-of-War fixes**
  - Update `Territory.generateSymmetricTerrain` and any initial terrain setup in `GameEngine` to call `region.setInitialTerrain(...)`; `GameEngine.executeMove` keeps `destRegion.setTerrain(Terrain.NORMAL)` (mutating live terrain only).
  - In `RoomViewProjection.projectTile()`: return `region.initialTerrain().name()` on `"FOG"` / `"HIDDEN"` tiles (lines 181 & 201).
  - Update `TurnEvent` with `boolean ownerOnly` (defaulting `false` in legacy factories/constructor) and add `privateEvent(...)` / `locatedPrivateEvent(...)`.
  - Mark `ownerOnly = true` on:
    - `GameEngine.insufficientFeeOutcome`
    - Failed `executeInvest`, `executeShoot`, `executeRelocate` outcomes (`acted == false`)
    - `GameSession` `SCRIPT_ERROR` events
    - `GameSession.maybeAdaptBotPlanLocked` event when `Boolean.TRUE.equals(config.fogOfWar())`
  - In `RoomViewProjection.projectEvents()`: skip event when `(event.ownerOnly() || event.type() == TurnEvent.EventType.LOG) && !openObserver && event.seatIndex() != viewerSeat`.
  - In `GameSession` constructor line 256: `this.allowSpectators = (mode == GameMode.ONE_PLAYER_BOT && !Boolean.TRUE.equals(config.fogOfWar())) || allowSpectators;`.

- [ ] **Step 4: Run tests to verify pass**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.room.RoomViewProjectionTest" --tests "com.hexscript.room.GameSessionTest"`
  - Expected: PASS.

---

### Task 3: Replay Auth, STOMP Hardening, RateLimitFilter & HTTP Security Headers

**Files:**
- Create: `apps/server/src/main/java/com/hexscript/config/SecurityHeadersFilter.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/config/SeatTokenChannelInterceptor.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomWebSocketController.java`
- Modify: `apps/server/src/main/java/com/hexscript/config/RateLimitFilter.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/GlobalExceptionHandler.java`
- Test: Create `apps/server/src/test/java/com/hexscript/config/SecurityAndRateLimitIntegrationTest.java`, `apps/server/src/test/java/com/hexscript/config/CorsConfigTest.java`; Modify `RoomRestControllerTest.java`, `RoomWebSocketControllerTest.java`, `RateLimitFilterTest.java`, `SeatTokenChannelInterceptorTest.java` (if present, else add tests)

**Interfaces:**
- Produces:
  - `GameSession.isPublicReplayAccessible() -> boolean`
  - `RoomManager.getReplay(String roomId, String seatToken) -> MatchReplayResponse`
  - `GET /api/rooms/{roomId}/replay` accepting optional `X-Seat-Token` header
  - `SecurityHeadersFilter` (`@Order(Ordered.HIGHEST_PRECEDENCE + 5)`)

- [ ] **Step 1: Write failing tests for Replay auth, STOMP 1.2, RateLimitFilter, SecurityHeaders & Error sanitization**
  - `RoomRestControllerTest`:
    - Private room (`allowSpectators=false`) `GET /api/rooms/{id}/replay` returns `403` without token and `200` with valid `X-Seat-Token`.
    - Mid-forfeit `GAME_OVER` room (`forfeitedByDisconnect=true`) rejects unauthenticated replay even if `allowSpectators=true`.
    - Malformed JSON returns `400` without leaking `com.hexscript.` class names; unexpected runtime error returns `500` with `"Internal server error"`.
  - `RoomWebSocketControllerTest`:
    - Rate limit enforced on `/plan` (15/10s), `/playback` (30/10s), `/turn/execute` (20/10s), `/emote` (10/10s), `/resign` (5/10s).
    - STOMP 500 `INTERNAL_ERROR` returns generic `"Internal server error"`.
    - STOMP `/resign` delegates to `session.resign(...)` and broadcasts.
  - `RateLimitFilterTest`:
    - Rejects `X-Forwarded-For` spoofing when `remoteAddr` is a public IP (`203.0.113.5`) even when `trustForwardedHeaders=true`.
    - Recognizes CGNAT `100.64.0.1` and IPv6 `0:0:0:0:0:0:0:1` as internal proxy addresses.
    - Rate-limits `GET /api/rooms`, `DELETE /api/rooms/{id}/spectate`, and `GET /ws`.
    - Concurrent eviction stress test (multiple threads hitting >2,000 unique IPs) completes with zero `IllegalArgumentException`.
  - `SeatTokenChannelInterceptor`: `StompCommand.STOMP` without `X-Seat-Token` throws `RoomAccessDeniedException`; with valid token sets `SeatPrincipal`.
  - `SecurityAndRateLimitIntegrationTest` (`@SpringBootTest` with `hexscript.rate-limit.enabled=true`):
    - Verifies `429 TOO_MANY_REQUESTS` preserves `Access-Control-Allow-Origin` + `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cache-Control: no-store`.
  - `CorsConfigTest`: verifies `normalizeOriginPatterns` on null, blank, comma-separated, whitespace, and wildcard entries.

- [ ] **Step 2: Run tests to verify failure**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.config.*" --tests "com.hexscript.api.RoomRestControllerTest" --tests "com.hexscript.api.RoomWebSocketControllerTest"`
  - Expected: FAIL.

- [ ] **Step 3: Implement backend security, auth, rate limiting & headers**
  - Create `SecurityHeadersFilter.java` (`@Component`, `@Order(Ordered.HIGHEST_PRECEDENCE + 5)`) setting `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store` for `/api/**`.
  - Add `GameSession.isPublicReplayAccessible()` (`allowSpectators && !forfeitedByDisconnect`), `RoomManager.getReplay(String roomId, String seatToken)`, and `@RequestHeader(value = "X-Seat-Token", required = false) String seatToken` on `RoomRestController.getReplay`.
  - Update `SeatTokenChannelInterceptor.preSend()` to `case CONNECT, STOMP -> authenticateConnect(message, accessor);`.
  - Update `RoomWebSocketController`: add rate limiting to `/turn/execute` (`"turn"`, 20), `/emote` (`"emote"`, 10), `/resign` (`"resign"`, 5); replace `rateBuckets` check with atomic `rateBuckets.compute(...)` + `volatile windowStartMs`; log 500s via SLF4J and return `"Internal server error"`.
  - Update `RateLimitFilter`: snapshot `(key, lastRefillMs)` before sorting in `evictIfAtCapacity`; require `isInternalProxyAddress(remoteAddr)` before reading `X-Forwarded-For`; add CGNAT `100.64.0.0/10`, `172.16.0.0/12`, `0:0:0:0:0:0:0:1`; default `@Value` to `false`; add rules for `GET /api/rooms` (60), `DELETE /api/rooms/{id}/spectate` (20), and `GET /ws` / `/ws/**` (30).
  - Update `GlobalExceptionHandler`: sanitize `handleUnreadableJson` and `handleTypeMismatch`, and add `@ExceptionHandler(Exception.class)` returning generic 500 with SLF4J error logging.

- [ ] **Step 4: Run tests to verify pass**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.config.*" --tests "com.hexscript.api.RoomRestControllerTest" --tests "com.hexscript.api.RoomWebSocketControllerTest"`
  - Expected: PASS.

---

### Task 4: Presence, Broadcaster, Scheduler & Room Lifecycle Concurrency Fixes

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/TurnScheduler.java`
- Modify: `apps/server/src/main/java/com/hexscript/config/WebSocketPresenceListener.java`
- Modify: `apps/server/src/test/java/com/hexscript/api/StompMultiRoomIntegrationTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java`, `GameSessionTest.java`, `TurnSchedulerTest.java`, `WebSocketPresenceListenerTest.java`

**Interfaces:**
- Produces:
  - `GameSession.isQuickPlayLobby() -> boolean`
  - `GameSession.evictionDeadlineEpochMs(long idleTtlMs, long finishedTtlMs, long nowMs) -> Long` and `evictionReason(long idleTtlMs, long finishedTtlMs, long nowMs) -> String`

- [ ] **Step 1: Write failing lifecycle, presence & concurrency tests**
  - `WebSocketPresenceListenerTest`: `disconnectArrivingBeforeConnectedDoesNotLeakOrMarkConnected` — firing `SessionDisconnectEvent` before `SessionConnectedEvent` for the same `wsSessionId` leaves session disconnected and map clean.
  - `RoomManagerTest`:
    - `processRoomPresenceClearsBroadcasterBaselinesForRevokedTokens`
    - `quickPlayDoesNotJoinCustomNonQuickPlayLobby` — creating a custom `TWO_PLAYER_ONLINE` room (`allowSpectators=false`, `fogOfWar=false`) followed by `quickPlay()` creates a new standard Quick Play room rather than joining the custom room; a second `quickPlay()` joins the first Quick Play room.
    - `concurrentQuickPlayAndCreateRoomRespectCapacityAndNoDoubleJoin` — multithreaded `ExecutorService` test with 8 threads calling `quickPlay` / `createRoom` concurrently.
  - `GameSessionTest`:
    - `continueVsBotAfterSeat0DisconnectDoesNotRefreshIdleActivityFromBotAutoPlay`
    - `publicEvictionAccessorsUseCurrentTimeInsteadOfLastActivity`
    - `dualExpiryZombieVsDisconnectedDoesNotAwardWinToNeverConnectedSeat`
  - Fix `StompMultiRoomIntegrationTest`:
    - Update `confirmStateSubscription` to send `/sync` at most 6 times (300ms apart), staying below `SYNC_LIMIT_PER_WINDOW = 10`.
    - Update `mergeDelta` to preserve all 35 `RoomViewResponse` fields.

- [ ] **Step 2: Run tests to verify failure**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.room.*" --tests "com.hexscript.config.WebSocketPresenceListenerTest"`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement presence, broadcaster, scheduler & lifecycle fixes**
  - In `RoomManager.processRoomPresence()`: call `if (broadcaster != null) outcome.revokedTokens().forEach(broadcaster::clearPrincipalBaseline);`.
  - In `WebSocketPresenceListener`: synchronize connect/disconnect transitions on `private final Object presenceLock = new Object();`, maintain a 60s-pruned `disconnectedTombstones` map (`Map<String, Long>`), record tombstone if disconnect arrives for unknown `wsSessionId`, and skip registration in `onSessionConnected` if tombstone matches.
  - In `GameSession`:
    - Add `quickPlayLobby` boolean (default `false`; set `true` via factory/overload used by `RoomManager.quickPlay()`).
    - Add `hasHumanAutoPlayLocked()` (`!seat.isBot() && seat.isJoined() && seat.isAutoPlay()`) and replace `seats[0].isAutoPlay()` at lines 1343 & 1498.
    - Update `evictionDeadlineEpochMs(idleTtlMs, finishedTtlMs)` and `evictionReason(idleTtlMs, finishedTtlMs)` to delegate with `System.currentTimeMillis()`.
    - Fix dual-expiry check at lines 1218–1225 so a never-connected zombie seat cannot win a forfeit over a seat that connected and disconnected in the same tick (zombie seat loses; if both are zombies or both disconnected simultaneously, resolve cleanly without awarding unearned zombie victory).
  - In `RoomManager.quickPlay()`: filter candidate lobbies by `session.isQuickPlayLobby()` and mark newly created Quick Play rooms as `quickPlayLobby = true`.
  - In `TurnScheduler.tick()`: retain active rooms using `activeRoomIds` after `evictExpiredRooms`, and only call `broadcaster.retainActiveRooms(Set.of())` inside `stopIfEmpty()` while holding `lifecycleLock` when `roomManager.isEmpty()` is verified true.

- [ ] **Step 4: Run full backend test suite & commit Phase 4A**
  - Run: `.\apps\server\gradlew.bat -p apps\server test`
  - Expected: `BUILD SUCCESSFUL`, 0 failures.
  - Commit: `git add apps/server && git commit -m "fix(server): harden CPU metering, Fog-of-War leaks, replay auth, STOMP/HTTP security and lifecycle concurrency"`

---

## Phase 4B — Frontend Correctness, Parity, Replay, CSP & UX Polish (`apps/web`)

### Task 5: Critical Puzzle Engine Fixes (`puzzleEngine.ts`)

**Files:**
- Modify: `apps/web/src/lib/puzzleEngine.ts:147-155, 319-331`
- Test: `apps/web/src/lib/__tests__/puzzleEngine.test.ts`

- [ ] **Step 1: Write failing Vitest tests in `puzzleEngine.test.ts`**
  - `persistsUserVariablesMutatedAfterFirstActionAcrossStepsAndTurns`: submit a script `move up; counter = counter + 1; done` on Mission 1; step through Turn 1 and verify `myVariables.counter === 1` after the second step and `counter === 2` after Turn 2.
  - `fogOfWarBotDoesNotTreatOwnCityCenterAsEnemy`: run a Fog-of-War mission with a Seat 1 Bot (`Mission 3` or custom mission with `botPlan: "if (opponent > 0) { shoot(opponent % 10, 10) } else { invest 10 }"`), step Seat 1's turn, and verify Seat 1 invests on its own City Center instead of shooting/blocking itself.

- [ ] **Step 2: Run test to verify failure**
  - Run: `Push-Location apps\web; npx.cmd vitest run src/lib/__tests__/puzzleEngine.test.ts; Pop-Location`
  - Expected: FAIL.

- [ ] **Step 3: Fix `puzzleEngine.ts`**
  - Line 149: set `fogSafePreview: false` (keep `fogOfWar: Boolean(session.mission.fogOfWar)`).
  - Line 325: add `activeSeat.variables = new Map(ctx.variables);`.

- [ ] **Step 4: Re-run test to verify pass**
  - Run: `Push-Location apps\web; npx.cmd vitest run src/lib/__tests__/puzzleEngine.test.ts; Pop-Location`
  - Expected: PASS (including all 10 missions solvable within `star3MaxTurns`).

---

### Task 6: Replay Streaming Deadlock, Decompression Bomb, Frame Accuracy & Auth

**Files:**
- Modify: `apps/web/src/lib/replay.ts`
- Modify: `apps/web/src/lib/api.ts`
- Modify: `apps/web/src/components/replay/ReplayWorkspace.tsx`
- Test: `apps/web/src/lib/__tests__/replay.test.ts`, `apps/web/src/components/replay/__tests__/ReplayWorkspace.test.tsx`

**Interfaces:**
- Produces:
  - `fetchRoomReplay(roomId: string, signal?: AbortSignal, seatToken?: string | null) -> Promise<HexScriptReplayV1>`

- [ ] **Step 1: Write failing tests in `replay.test.ts` & `ReplayWorkspace.test.tsx`**
  - `replay.test.ts`:
    - `roundTripsReplay2HashAndDoesNotDeadlockOnLargePayload`: encode & decode a replay with >100 KB JSON (verifies concurrent stream drain never hangs).
    - `rejectsDecompressionBombReplay2Hash`: craft a small raw-deflate `#replay2=` payload expanding to >2.5 MB of zeroes; verify `decodeReplayFromHashAsync` returns `null` quickly without OOM.
    - `buildReplayFrameAtCursorResetsDefeatedAndRecomputesOwnedRegionCount`: at `cursor = 0`, loser has `defeated === false` and `ownedRegionCount === 1`; after `INVEST`, `ownedRegionCount === 2`; after `DEFEAT` (including Resign with `row: null, col: null`), loser has `defeated === true` and `ownedRegionCount === 0`.
    - `deleteMatchReplayAnd2MbEviction`: covers `deleteMatchReplay` and 2 MB cap eviction loop.
  - `ReplayWorkspace.test.tsx`:
    - Pressing `Space` while focused on a `<button>` does NOT toggle playback (triggers button instead).
    - Speed buttons (`X1`/`X2`/`X4`) expose `aria-pressed`.
    - Fetches replay with stored `X-Seat-Token` when available in `sessionStorage`.

- [ ] **Step 2: Run tests to verify failure**
  - Run: `Push-Location apps\web; npx.cmd vitest run src/lib/__tests__/replay.test.ts src/components/replay/__tests__/ReplayWorkspace.test.tsx; Pop-Location`
  - Expected: FAIL.

- [ ] **Step 3: Implement Replay fixes**
  - In `replay.ts`:
    - Add `MAX_INCOMING_HASH_CHARS = 32_768`.
    - Rewrite `compressDeflateRaw(bytes)` to drain `cs.readable` concurrently with `writer.write(bytes)` + `writer.close()`.
    - Rewrite `decompressDeflateRaw(bytes, maxOutputBytes = MAX_REPLAY_BYTES)` using `ds.readable.getReader()` concurrently with `writer.write`/`close`, aborting and throwing if accumulated output exceeds `maxOutputBytes`.
    - In `buildReplayFrameAtCursor()`: initialize `defeated: false`; on `DEFEAT`, fall back to `ev.seatIndex` when `ev.row === null || ev.col === null`; after the event loop, recompute `ownedRegionCount` for each player from `tileMap`.
  - In `api.ts`: add optional `seatToken?: string | null` parameter to `fetchRoomReplay` sending `X-Seat-Token` header when non-empty.
  - In `ReplayWorkspace.tsx`: pass `loadSeatSession(initialRoomId)?.seatToken` to `fetchRoomReplay`; move `setCursor(0)` out of `setPlaying` updater; skip `Space` when target matches `INPUT, TEXTAREA, SELECT, BUTTON, A, [role="button"]` or `isContentEditable`; add `aria-pressed={speed === sp}` on speed buttons.

- [ ] **Step 4: Run tests to verify pass**
  - Run: `Push-Location apps\web; npx.cmd vitest run src/lib/__tests__/replay.test.ts src/components/replay/__tests__/ReplayWorkspace.test.tsx; Pop-Location`
  - Expected: PASS.

---

### Task 7: Java ↔ TypeScript Engine & Validator Parity + Clean Phantom DTO Types

**Files:**
- Modify: `apps/web/src/lib/hexscriptValidator.ts`
- Modify: `apps/web/src/lib/turnSimulator.ts`
- Modify: `apps/web/src/types/hexscript.ts`
- Test: `apps/web/src/lib/__tests__/hexscriptValidator.test.ts`, `apps/web/src/lib/__tests__/turnSimulator.test.ts`

- [ ] **Step 1: Write failing parity tests**
  - `hexscriptValidator.test.ts`:
    - Rejects scripts exceeding `MAX_TOKENS = 8_192` (e.g., 3,000 repeats of `a=1 ` -> 9,000 tokens < 32 KB).
    - `parseHexScript` directly enforces `MAX_SCRIPT_CHARS = 32_768`.
    - Exact `MAX_AST_DEPTH = 32` boundary: 32 nested levels pass, 33 fail (matching Java `PlanParser`).
  - `turnSimulator.test.ts`:
    - `INVEST` on a tile with fractional `deposit: 999.4` and `maxDeposit: 1000` invests integer `1` (matching Java `depositInt()`), leaving integer budget and never logging `Invest 0`.
    - Loop executing invalid dynamic `move(0)` stops at `maxStatementsPerTurn` (does not reset `segmentStatements`).
    - Sensor metering trips `SimEvalError` when exceeding `50_000` sensor evaluations in a single action.

- [ ] **Step 2: Run tests to verify failure**
  - Run: `Push-Location apps\web; npx.cmd vitest run src/lib/__tests__/hexscriptValidator.test.ts src/lib/__tests__/turnSimulator.test.ts; Pop-Location`
  - Expected: FAIL.

- [ ] **Step 3: Implement validator, simulator & DTO parity fixes**
  - In `hexscriptValidator.ts`: export `MAX_TOKENS = 8_192`; enforce `MAX_SCRIPT_CHARS` and `MAX_TOKENS` inside `tokenizeHexScript()`; start top-level `parseStatement()` at `depth = 0`, reject `depth > MAX_AST_DEPTH`, and pass `depth + 1` into `parseAssign`, `parseLog`, `if`/`while` conditions, and `invest`/`collect`/`shoot` expressions.
  - In `turnSimulator.ts`:
    - Use `const currentDeposit = Math.trunc(tile?.deposit ?? 0);` in `INVEST`.
    - Increment `segmentStatements` on entering `case "action"` and only reset `segmentStatements = 0` once an action actually yields/executes.
    - End turn on City Center kill only when `selfDefeat || remainingAliveSeats <= 1`.
    - Add `MAX_SENSOR_EVALS_PER_ACTION = 50_000` and `MAX_TOTAL_TURN_SENSOR_EVALS = 250_000` metering in sensor evaluators (`opponent`, `nearby`, `canmove`, `random`, `ownedcount`).
  - In `apps/web/src/types/hexscript.ts`: remove phantom fields (`serverNowEpochMs`, `rematchReady`, `winReason`, `territoryControlStreak` from `RoomSummaryItem`; `rematchReady`, `winReason`, `territoryControlStreak` from `RoomBrowserResponse`).

- [ ] **Step 4: Run tests & typecheck**
  - Run: `Push-Location apps\web; npx.cmd vitest run src/lib/__tests__/hexscriptValidator.test.ts src/lib/__tests__/turnSimulator.test.ts; npx.cmd tsc --noEmit; Pop-Location`
  - Expected: PASS, exit 0.

---

### Task 8: `gameStore`, CSP Hardening, React 19 Hydration & UI/UX Polish

**Files:**
- Modify: `apps/web/src/stores/gameStore.ts`
- Modify: `apps/web/next.config.ts`
- Modify: `apps/web/src/components/puzzles/PuzzleWorkspace.tsx`
- Modify: `apps/web/src/components/game/HexScriptEditor.tsx`
- Modify: `apps/web/src/components/game/HexBoard.tsx`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Modify: `apps/web/src/components/game/ActionFeed.tsx`
- Modify: `apps/web/src/components/lobby/CreateRoomForm.tsx`
- Test: `apps/web/src/stores/__tests__/gameStore.test.ts`, `apps/web/src/components/game/__tests__/HexBoard.test.tsx`, `apps/web/src/components/lobby/__tests__/CreateRoomForm.test.tsx`, `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`, Create `apps/web/src/app/play/[roomId]/__tests__/page.test.tsx`

- [ ] **Step 1: Write failing frontend tests**
  - `gameStore.test.ts`: `reconnectRoomDuringInFlightValidateResetsValidatingFalse` — start `validateDraftPlan` (pending promise), trigger `reconnectRoom()`, verify `validating` becomes `false` and abort signal fires.
  - `CreateRoomForm.test.tsx`: exposes `territoryWinPercent` input, resets `fogOfWar` when switching archetypes, validates `territoryWinPercent` bounds (`50–100`).
  - `HexBoard.test.tsx`: legend swatches match Watchtower cyan `#67e8f9` and Ruin purple `#d8b4fe`; initial render matches SSR defaults before effect hydration.
  - `PlayWorkspace.test.tsx`: spectator in `allowSpectators=true` 2P Fog room sees Open Observer copy (not `"Fog of War Active — Full board reveals at Game Over."`); blocked `MOVE` does not play move SFX; `DEFEAT` plays defeat SFX.
  - `app/play/[roomId]/__tests__/page.test.tsx`: malformed URI `%E0%A4%A` calls `notFound()`.

- [ ] **Step 2: Run tests to verify failure**
  - Run: `Push-Location apps\web; npx.cmd vitest run src/stores/__tests__/gameStore.test.ts src/components/lobby/__tests__/CreateRoomForm.test.tsx src/components/game/__tests__/HexBoard.test.tsx src/components/game/__tests__/PlayWorkspace.test.tsx src/app/play/[roomId]/__tests__/page.test.tsx; Pop-Location`
  - Expected: FAIL.

- [ ] **Step 3: Implement state, CSP, hydration & UX fixes**
  - `gameStore.ts`: abort & clear `validateAbort` in `connectRoom()` and `disconnectRoom()`, and set `validating: false` in `connectRoom()`'s `preserveView` patch.
  - `next.config.ts`: construct CSP via helper adding `worker-src 'self' blob:`, dev-only `'unsafe-eval'`, and origin-scoped `connect-src` derived from `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_WS_URL` (falling back to `https: wss:` in prod when unset, and allowing `localhost` in dev).
  - Fix React 19 hydration mismatches (`useState(false)` / `useState([])` + `useEffect` hydration) in `PuzzleWorkspace.tsx:107`, `HexScriptEditor.tsx:208-210`, and `HexBoard.tsx:513-514`.
  - `PlayWorkspace.tsx`: update spectator banner copy for `isSpectator && roomView.allowSpectators`; guard blocked/failed `MOVE` SFX; add `DEFEAT` SFX cue.
  - `CreateRoomForm.tsx`: add `territoryWinPercent` input + validation, reset `fogOfWar` in `applyArchetype()`, update archetype grid to `sm:grid-cols-2 lg:grid-cols-4`.
  - `HexBoard.tsx`: sync Watchtower (`#67e8f9`) and Ruin (`#d8b4fe`) legend colors with board glyphs.
  - `ActionFeed.tsx:127`: use `filteredEvents.length - 1 - idx`.

- [ ] **Step 4: Run full frontend verification & commit Phase 4B**
  - Run:
    - `Push-Location apps\web; npx.cmd eslint . --max-warnings=0; Pop-Location`
    - `Push-Location apps\web; npx.cmd tsc --noEmit; Pop-Location`
    - `Push-Location apps\web; npx.cmd vitest run --maxWorkers=2; Pop-Location`
    - `Push-Location apps\web; npm.cmd run build; Pop-Location`
  - Expected: 0 errors, 0 warnings, 0 failures.
  - Commit: `git add apps/web && git commit -m "fix(web): fix Puzzle Engine state/Fog, Replay streaming/frames, engine parity, CSP, hydration and UX polish"`

---

## Phase 4C — DevOps, CI/CD, Docs & Shared Parity Contract Tests

### Task 9: Container, Deployment & CI/CD Hardening

**Files:**
- Modify: `render.yaml`
- Modify: `apps/server/Dockerfile`
- Modify: `deploy/cloudrun-service.yaml`
- Modify: `apps/web/.dockerignore`
- Modify: `apps/web/package.json`
- Modify: `.github/workflows/ci.yml`

- [ ] **Step 1: Update deployment configs & Dockerfiles**
  - `render.yaml`: add `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS=true`; append `-XX:+ExitOnOutOfMemoryError` to `JAVA_OPTS`.
  - `apps/server/Dockerfile`: append `-XX:+ExitOnOutOfMemoryError` to default `JAVA_OPTS`; change permissions to `chown -R root:hexscript /app/application && chmod -R a-w,a+rX /app/application` (read-only app artifacts for runtime user).
  - `deploy/cloudrun-service.yaml`: align `JAVA_OPTS` to `"-Xms256m -Xmx512m -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -XX:+ExitOnOutOfMemoryError -Xss256k"` to match AppCDS archive GC cleanly.
  - `apps/web/.dockerignore`: add `.env`.
  - `apps/web/package.json`: change `"lint"` script to `"eslint . --max-warnings=0"`.

- [ ] **Step 2: Harden `.github/workflows/ci.yml`**
  - Add `timeout-minutes` to all 4 jobs (`server-ci: 15`, `web-ci: 15`, `docker-ci: 20`, `repo-hygiene: 5`).
  - Reorder `web-ci` steps to: `lint` -> `typecheck` -> `test:run` -> `build`.
  - Configure Docker Buildx cache (`DOCKER_BUILDKIT=1`, `COMPOSE_DOCKER_CLI_BUILD=1`) and expand `docker-ci` smoke test to verify `POST /api/plans/validate` (valid + invalid script), `GET /api/rooms`, and CORS header presence.
  - Update `repo-hygiene` regex to also reject tracked `apps/server/bin/`, `coverage/`, and `*.tsbuildinfo`.

- [ ] **Step 3: Verify `npm.cmd run lint` passes with `--max-warnings=0`**
  - Run: `Push-Location apps\web; npm.cmd run lint; Pop-Location`
  - Expected: exit 0, 0 warnings.

---

### Task 10: Documentation & How-to-Play Synchronization

**Files:**
- Modify: `docs/language-spec.md`
- Modify: `docs/deployment.md`
- Modify: `docs/architecture.md`
- Modify: `README.md`
- Modify: `apps/web/src/app/how-to-play/page.tsx`

- [ ] **Step 1: Synchronize Markdown docs with verified codebase state**
  - `docs/language-spec.md`: `MAX_AST_DEPTH = 32` (line 60); fix `nearby` vs `OBSTACLE` (line 85) to note Fog-of-War condition; document `log` visibility to script owner & `openObserver`; document `ownedcount` metering & `MAX_EXPR_EVALS_PER_ACTION`.
  - `docs/deployment.md`: fix line 111 default (`false`); add `"activeRooms"` to `/api/health` example; document HTTP & STOMP rate limits and backend `SecurityHeadersFilter`.
  - `docs/architecture.md` & `README.md`: update `TurnScheduler` (on-demand `ThreadPoolTaskScheduler`), 2P mutual rematch handshake, complete HTTP + STOMP rate limits, Seat 1 `DELETE` permission after `continue-bot`, v2 AST nodes, all 5 terrain types, and `#replay2=` compressed replay hashes.

- [ ] **Step 2: Synchronize `apps/web/src/app/how-to-play/page.tsx`**
  - Update Section 1 Win Conditions (City Center destruction, Territory Control, Turn Limit).
  - Update Section 2 Vision (include Watchtower radius-3 and Spectator Mode / `allowSpectators`).
  - Update Radar cards with `canmove(d)` and `nearby(d)` forms and Fog-only `OBSTACLE` ray blocking.
  - Clarify `log` visibility (`openObserver` spectators & `GAME_OVER`).

- [ ] **Step 3: Verify web lint, typecheck & build**
  - Run: `Push-Location apps\web; npx.cmd eslint . --max-warnings=0; npx.cmd tsc --noEmit; Pop-Location`
  - Expected: exit 0.

---

### Task 11: Shared Java ↔ TypeScript DSL Parity Corpus & Expanded Coverage

**Files:**
- Create: `docs/parity/hexscript-corpus.json`
- Create: `apps/server/src/test/java/com/hexscript/lang/PlanParserParityTest.java`
- Create: `apps/web/src/lib/__tests__/hexscriptParity.test.ts`
- Modify: `apps/web/src/components/lobby/__tests__/JoinRoomForm.test.tsx`, `apps/web/src/components/game/__tests__/MatchHeader.test.tsx`, `apps/web/src/components/game/__tests__/RoomOverlays.test.tsx`

- [ ] **Step 1: Create `docs/parity/hexscript-corpus.json`**
  - Include >= 15 shared cases covering: valid v1/v2 programs (`canmove(d)`, `nearby(d)`, `log`, `abs`/`min`/`max`, `^` right-associativity, `&&`/`||`/`!`, `ownedcount`, `terrain`, `owner`), syntax errors, `depth=32` valid vs `depth=33` invalid, `binaryChain=128` valid vs `129` invalid, `tokens=8192` valid vs `8193` invalid (generated or explicit case descriptors).

- [ ] **Step 2: Implement both parity test runners + expand thin UI suites**
  - `PlanParserParityTest.java`: loads `../../docs/parity/hexscript-corpus.json` and asserts `PlanParser.validate(script).isEmpty() == expectedValid` for every entry.
  - `hexscriptParity.test.ts`: loads `../../../../docs/parity/hexscript-corpus.json` and asserts `validateHexScript(script).valid === expectedValid` for every entry.
  - Add error/edge-case tests to `JoinRoomForm.test.tsx` (API 404/409 error display), `MatchHeader.test.tsx` (spectator badge/controls), and `RoomOverlays.test.tsx` (draw/turn-limit/surrender/disconnect-forfeit variants).

- [ ] **Step 3: Run full verification gate across both apps & commit Phase 4C**
  - Run:
    - `.\apps\server\gradlew.bat -p apps\server test`
    - `Push-Location apps\web; npx.cmd eslint . --max-warnings=0; Pop-Location`
    - `Push-Location apps\web; npx.cmd tsc --noEmit; Pop-Location`
    - `Push-Location apps\web; npx.cmd vitest run --maxWorkers=2; Pop-Location`
    - `Push-Location apps\web; npm.cmd run build; Pop-Location`
  - Expected: All 5 commands exit 0 with 0 warnings and 0 failures.
  - Commit: `git add . && git commit -m "chore: harden containers/CI, sync docs, add Round 4 spec/plan and Java-TS DSL parity tests"`
