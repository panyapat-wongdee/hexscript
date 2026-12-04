# HexScript Round 7: Reliability, Privacy, Engine Parity & Infrastructure Hardening — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve all 7 High, 15 Medium, and 7 Low/Polish findings plus test coverage gaps from the Round 7 deep audit across `apps/server`, `apps/web`, Docker/CI/CD, shared parity corpus, and documentation.

**Architecture:** Three sequential, independently verifiable phases committed natively on `main`: Phase 7A hardens `apps/server` (chunked `413 PAYLOAD_TOO_LARGE` handling via `GlobalExceptionHandler`, `ContextClosedEvent` graceful shutdown ordering before WebSocket/STOMP teardown, `server.tomcat.max-connections=128`, full 2P disconnect-forfeit privacy closure including `postMatchStats` & default 2P Online, STOMP `SUBSCRIBE` session cap/rate limit, `rematch()` reset hygiene, bounded WS rate buckets, expired-room spectate check, O(1) `INSTANT` peak stats, and `initBudget == 0` bot guard); Phase 7B hardens `apps/web` (recoverable vs fatal STOMP error classification, 2P Host `LOBBY -> INIT_PLANNING` starter script preload, Replay `HexBoard` overflow fix, cross-room stale snapshot guard, stepped `0..998` client `random` PRNG + `{}` metering + Puzzle Fog/seed parity, string-backed `Territory Win %`, Fit-zoom scrollbar & pinch-zoom fix, neutral Spectator/Replay labels, and UI/a11y cleanups); Phase 7C hardens Dockerfiles & `.dockerignore`, adds CI wrapper validation / `npm audit` / SHA-pinned actions / expanded `docker-ci` smoke checks, extends `docs/parity/hexscript-corpus.json`, and aligns all documentation.

**Tech Stack:** Java 25 LTS, Spring Boot 4, Gradle 9.9.2, JUnit 5, MockMvc; Node 24, Next.js 16 (App Router), React 19, TypeScript, Vitest, ESLint 9; Docker BuildKit, Cloud Run, Render, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-04-round7-reliability-privacy-parity-and-infra-hardening-design.md`

## Global Constraints

- Strictly Serverless / Zero-DB: no database, Redis, or external state store.
- Backend verification: `.\apps\server\gradlew.bat -p apps\server test` (0 failures).
- Frontend verification (from `apps/web`): `npx.cmd eslint . --max-warnings=0`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run --maxWorkers=2`, `npm.cmd run build`.
- Keep `GameSession.lock` strictly a leaf lock (never invoke `RoomManager`, `RoomBroadcaster`, or `WebSocketPresenceListener` while holding `GameSession.lock`).
- Preserve 100% Java ↔ TypeScript parser/validator parity across `docs/parity/hexscript-corpus.json`.
- Zero `any`, `@ts-ignore`, or `@ts-expect-error` in `apps/web/src`.

## Review Focus

1. **Chunked oversized REST request hitting Spring MVC `@RequestBody` (`Content-Length: -1`):** Must return HTTP `413 PAYLOAD_TOO_LARGE` via `GlobalExceptionHandler` with zero `ERROR` stack traces, never `400` or `500`. (Pinned in Task 1 & Task 9.)
2. **Graceful shutdown ordering during `SIGTERM`:** `ServerShutdownNotifier` must flip `isShuttingDown() == true`, stop `TurnScheduler`, and broadcast `503 SERVER_RESTARTING` on `ContextClosedEvent` *before* `SmartLifecycle` tears down WebSocket/STOMP, and remain idempotent if `stop()` runs afterwards. (Pinned in Task 2.)
3. **2P Online disconnect forfeit (both `fogOfWar = true` and `fogOfWar = false`):** Surviving Seat 0 must receive `revealedPlans == null`, `postMatchStats == null`, masked enemy board, and `409 REPLAY_NOT_READY` on `GET /api/rooms/{id}/replay` until **Continue vs Bot** completes naturally. (Pinned in Task 3 & Task 5.)
4. **Recoverable STOMP `ERROR` (e.g. send rate limit) vs fatal auth revocation:** A rate-limited player must keep `fatalSessionError === false`, see the `Reconnect` button, and keep their `seatToken` intact in `localStorage`; only genuine auth/revocation/closed-room errors become fatal. (Pinned in Task 5.)
5. **Client `random` stepping & Replay Theater overflow on large boards (`28×22`):** Repeated `random` reads in one turn must produce distinct deterministic values in `0..998` while preserving the first-read seed contract, and `HexBoard` inside `ReplayWorkspace`'s `h-[460px]` box must stay clipped inside the box without overlapping transport controls. (Pinned in Tasks 6 & 7.)

---

## Phase 7A — Backend Reliability, Privacy, Shutdown Ordering & Resource Caps (`apps/server`)

### Task 1: Chunked `413 PAYLOAD_TOO_LARGE` Handling in Spring MVC

**Files:**
- Create: `apps/server/src/main/java/com/hexscript/config/RequestPayloadTooLargeException.java`
- Modify: `apps/server/src/main/java/com/hexscript/config/RequestBodySizeLimitFilter.java:60-108`
- Modify: `apps/server/src/main/java/com/hexscript/api/GlobalExceptionHandler.java:75-108`
- Test: `apps/server/src/test/java/com/hexscript/api/SecurityAndRateLimitIntegrationTest.java`

**Interfaces:**
- Produces:
  - `public final class RequestPayloadTooLargeException extends RuntimeException`
  - `public static boolean RequestBodySizeLimitFilter.hasPayloadTooLargeCause(Throwable ex)`
  - `GlobalExceptionHandler` returns `413 PAYLOAD_TOO_LARGE` for direct and cause-wrapped `RequestPayloadTooLargeException`.

- [ ] **Step 1: Write failing Spring MVC integration tests**
  - In `SecurityAndRateLimitIntegrationTest`:
    - `chunkedOversizedValidateRequestReturns413`: send `POST /api/plans/validate` via `MockMvc` with a request post-processor that sets `Content-Length` to `-1` (chunked) and a >262,144-byte JSON body; assert HTTP `413`, JSON `$.error == "PAYLOAD_TOO_LARGE"`.
    - `contentLengthOversizedValidateRequestReturns413`: send `POST /api/plans/validate` with `Content-Length > 262144` and assert HTTP `413`, JSON `$.error == "PAYLOAD_TOO_LARGE"`.

- [ ] **Step 2: Run targeted test to verify it fails**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.api.SecurityAndRateLimitIntegrationTest"`
  - Expected: FAIL (`400` or `500` instead of `413` on chunked request).

- [ ] **Step 3: Implement `RequestPayloadTooLargeException`, update filter & `GlobalExceptionHandler`**
  - Create `RequestPayloadTooLargeException.java` extending `RuntimeException`.
  - In `RequestBodySizeLimitFilter.java`: replace private `PayloadTooLargeException` with `RequestPayloadTooLargeException` and change `hasPayloadTooLargeCause(Throwable)` to `public static`.
  - In `GlobalExceptionHandler.java`:
    - Add `@ExceptionHandler(RequestPayloadTooLargeException.class)` returning `build(HttpStatus.PAYLOAD_TOO_LARGE, "PAYLOAD_TOO_LARGE", "Request body exceeds maximum allowed size")`.
    - In `handleUnreadableJson` and `handleUnexpected`, check `if (RequestBodySizeLimitFilter.hasPayloadTooLargeCause(ex))` first and return the `413 PAYLOAD_TOO_LARGE` response cleanly without error logging.

- [ ] **Step 4: Run tests and verify pass**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.api.SecurityAndRateLimitIntegrationTest" --tests "com.hexscript.config.RequestBodySizeLimitFilterTest"`
  - Expected: PASS.

---

### Task 2: Graceful Shutdown Ordering (`ContextClosedEvent`) & Tomcat Connection Cap

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/ServerShutdownNotifier.java:1-60`
- Modify: `apps/server/src/main/resources/application.properties:12-18`
- Test: `apps/server/src/test/java/com/hexscript/room/ServerShutdownNotifierTest.java`

**Interfaces:**
- Produces:
  - `@EventListener(ContextClosedEvent.class) public void onContextClosed()` on `ServerShutdownNotifier` (idempotent with `SmartLifecycle.stop()`).
  - `server.tomcat.max-connections=128` in `application.properties` (replacing inert `server.tomcat.threads.max=20`).

- [ ] **Step 1: Write failing unit tests in `ServerShutdownNotifierTest`**
  - `contextClosedEventBroadcastsBeforeLifecycleStopAndIsIdempotent`: start notifier, invoke `onContextClosed()`, assert `isShuttingDown() == true`, `isRunning() == false`, `turnScheduler.stop()` called once, and `broadcaster.broadcastServerRestarting(...)` called once; then invoke `stop()` and verify neither `turnScheduler.stop()` nor `broadcastServerRestarting` is called a second time.

- [ ] **Step 2: Run targeted test to verify it fails**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.room.ServerShutdownNotifierTest"`
  - Expected: FAIL (`onContextClosed()` does not exist).

- [ ] **Step 3: Implement `ContextClosedEvent` listener & Tomcat connection cap**
  - In `ServerShutdownNotifier.java`:
    - Add `private final AtomicBoolean shutdownBroadcasted = new AtomicBoolean(false);`.
    - Reset `shutdownBroadcasted.set(false)` in `start()`.
    - Add `@EventListener(ContextClosedEvent.class) public void onContextClosed() { triggerShutdown(); }`.
    - Update `stop()` to delegate to `triggerShutdown()`.
    - Inside `triggerShutdown()`: set `shuttingDown = true; running = false;` and execute `turnScheduler.stop()` + `broadcaster.broadcastServerRestarting(roomManager.activeSessions())` only when `shutdownBroadcasted.compareAndSet(false, true)`.
  - In `application.properties`: replace `server.tomcat.threads.max=20` with `server.tomcat.max-connections=128` (keep `server.tomcat.accept-count=32`).

- [ ] **Step 4: Run tests and verify pass**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.room.ServerShutdownNotifierTest"`
  - Expected: PASS.

---

### Task 3: Full 2P Disconnect Forfeit Privacy Closure & Session Lifecycle Fixes

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java:70-106`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java:730-802, 912-965, 1423-1435, 1620-1694, 1775-1804`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java:381-400`
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomViewProjectionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java`

**Interfaces:**
- Produces:
  - `RoomViewProjection.projectLocked`: `revealEndgame = phase == TurnPhase.GAME_OVER && !forfeitedByDisconnect`, `finalStats = revealEndgame ? postMatchStats : null`.
  - `GameSession.replayAtGameOver(long)`: throws `IllegalStateException("Replay is unavailable after a disconnect forfeit")` whenever `forfeitedByDisconnect` is true.
  - `GameSession.rematch(int, long)`: clears `abandonedDeadlineEpochMs = null` and resets `autoPlayTurnsSinceHumanInteraction = 0`.
  - `RoomManager.spectateRoom(String, SpectateRoomRequest)`: rejects and evicts already-expired rooms.

- [ ] **Step 1: Write failing tests covering all 6 sub-fixes**
  - In `GameSessionTest` / `RoomViewProjectionTest`:
    - Extend `convertToBotContinueVsBotAndDisconnectForfeitPreserveFogOfWar` to assert `postMatchStats() == null` during Fog disconnect forfeit.
    - Add `defaultTwoPlayerOnlineDisconnectForfeitSuppressesPlansStatsAndReplay`: create 2P Online room with `fogOfWar = false`, trigger Seat 1 disconnect forfeit, assert Seat 0 projection has `revealedPlans() == null`, `postMatchStats() == null`, and `replayAtGameOver(now)` throws `IllegalStateException`.
    - Add `rematchClearsStaleAbandonedDeadlineAndAutoPlayCounter`: disconnect 1P WS at `GAME_OVER` (setting `abandonedDeadlineEpochMs`), trigger `rematch()`, advance past old deadline and assert `isEvictable(...) == false`; also verify `autoPlayTurnsSinceHumanInteraction` resets across rematch.
    - Add `instantPlaybackObservesIntraTurnPeakBudget`: run `collect 500` followed by `invest 400` in a single `INSTANT` turn and assert `postMatchStats` captures the intra-turn peak budget.
    - Add `botDoesNotTriviallyAdaptToHunterWhenInitBudgetIsZero`: create `initBudget = 0`, `revCost = 0` HARD `EXPANDER` bot match, advance past Turn 1 and assert bot does not switch to `HUNTER` with 0 budget.
  - In `RoomRestControllerTest`:
    - Add `getReplayReturns409AfterDefaultTwoPlayerDisconnectForfeit`.
  - In `RoomManagerTest`:
    - Add `spectateRoomRejectsAndEvictsExpiredRoom`.

- [ ] **Step 2: Run targeted tests to verify they fail**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.room.GameSessionTest" --tests "com.hexscript.room.RoomViewProjectionTest" --tests "com.hexscript.api.RoomRestControllerTest" --tests "com.hexscript.room.RoomManagerTest"`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement fixes in `RoomViewProjection.java`, `GameSession.java`, and `RoomManager.java`**
  - `RoomViewProjection.java`:
    - Line 72-73: `boolean revealEndgame = phase == TurnPhase.GAME_OVER && !forfeitedByDisconnect;`
    - Line 97: `MatchStatsSummary finalStats = revealEndgame ? postMatchStats : null;`
  - `GameSession.java`:
    - Line 1781: `if (forfeitedByDisconnect) { throw new IllegalStateException("Replay is unavailable after a disconnect forfeit"); }`
    - In `rematch()`: set `this.abandonedDeadlineEpochMs = null;` and `this.autoPlayTurnsSinceHumanInteraction = 0;`.
    - In `submitPlan()`: reset `this.autoPlayTurnsSinceHumanInteraction = 0;` when the owner submits a plan.
    - In `resetMatchStatsLocked()` and `observePeakStatsLocked()`: replace `engine.territory().ownedCoords(i).size()` with `engine.territory().countOwned(i)`.
    - In `stepExecutionLocked()` (`INSTANT` branch): pass `observePeaks = true` to `stepSingleActionLocked(nowMs, true)` (and keep post-loop `observePeakStatsLocked()` if `steps == 0` or remove redundant call).
    - In `maybeAdaptBotPlanLocked()`: change `else if (botState.budget() >= config.initBudget() * 3)` to `else if (config.initBudget() > 0 && botState.budget() >= config.initBudget() * 3)`.
  - `RoomManager.java`:
    - In `spectateRoom()`: check `session.isEvictable(nowMs, idleTtlMs, finishedTtlMs)` inside `sessions.computeIfPresent`; if expired, mark expired, collect tokens for cleanup, broadcast `ROOM_EXPIRED` outside the map lambda, and throw `RoomNotFoundException`.

- [ ] **Step 4: Run tests and verify pass**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.room.GameSessionTest" --tests "com.hexscript.room.RoomViewProjectionTest" --tests "com.hexscript.api.RoomRestControllerTest" --tests "com.hexscript.room.RoomManagerTest"`
  - Expected: PASS.

---

### Task 4: STOMP `SUBSCRIBE` Cap/Rate Limit & Bounded `RoomWebSocketController.rateBuckets`

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/config/SeatTokenChannelInterceptor.java:30-193`
- Modify: `apps/server/src/main/java/com/hexscript/room/WebSocketPresenceListener.java` (call `interceptor.clearSession(sessionId)` on `SessionDisconnectEvent`)
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomWebSocketController.java:208-230`
- Test: `apps/server/src/test/java/com/hexscript/config/SeatTokenChannelInterceptorTest.java`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomWebSocketControllerTest.java`

**Interfaces:**
- Produces:
  - `SeatTokenChannelInterceptor.MAX_SUBSCRIPTIONS_PER_SESSION = 8`
  - `public void SeatTokenChannelInterceptor.clearSession(String sessionId)`
  - `RoomWebSocketController.enforceStompRateLimit(...)` hard-cap eviction fallback when `rateBuckets.size() >= MAX_RATE_BUCKETS`.

- [ ] **Step 1: Write failing tests**
  - In `SeatTokenChannelInterceptorTest`:
    - `rejectsExcessiveSubscriptionsPerSessionAndFreesOnUnsubscribeAndDisconnect`: subscribe 8 distinct IDs on one session (all succeed), 9th throws `RoomAccessDeniedException`; send `UNSUBSCRIBE` for one ID -> new subscribe succeeds; send `DISCONNECT` (or `clearSession`) -> fresh subscriptions succeed.
    - `subscribeRespectsPreDeserializationRateLimit`: burst >60 subscribe/unsubscribe cycles within 10s -> throws `RoomAccessDeniedException` with rate-limit message.
  - In `RoomWebSocketControllerTest`:
    - Verify `rateBuckets` does not exceed `MAX_RATE_BUCKETS` even when all entries are fresh within the 10s window.

- [ ] **Step 2: Run targeted tests to verify they fail**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.config.SeatTokenChannelInterceptorTest" --tests "com.hexscript.api.RoomWebSocketControllerTest"`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement `SUBSCRIBE` tracking/rate-limit and `rateBuckets` hard-cap**
  - In `SeatTokenChannelInterceptor.java`:
    - Add `static final int MAX_SUBSCRIPTIONS_PER_SESSION = 8;` and `private static final int MAX_TRACKED_SESSIONS = 1_024;`.
    - Track `ConcurrentHashMap<String, Set<String>> sessionSubscriptions` keyed by `accessor.getSessionId()`.
    - In `preSend`: route `UNSUBSCRIBE` to `handleUnsubscribe(accessor)` and `DISCONNECT` to `clearSession(accessor.getSessionId())`.
    - In `authorizeSubscribe(accessor)`: enforce the per-token frame rate limit (`enforcePreDeserializationFrameRate(principal.seatToken())`), then register `subscriptionId` (fallback to destination if null) under `sessionId`, rejecting with `RoomAccessDeniedException("Maximum STOMP subscriptions per session exceeded")` if size would exceed `MAX_SUBSCRIPTIONS_PER_SESSION`.
  - In `WebSocketPresenceListener.java`: inject `SeatTokenChannelInterceptor` and invoke `seatTokenChannelInterceptor.clearSession(sessionId)` inside `onSessionDisconnect`.
  - In `RoomWebSocketController.java`: after `rateBuckets.entrySet().removeIf(...)`, add `if (rateBuckets.size() >= MAX_RATE_BUCKETS) { rateBuckets.clear(); }`.

- [ ] **Step 4: Run full backend test suite & commit Phase 7A**
  - Run: `.\apps\server\gradlew.bat -p apps\server test`
  - Expected: `BUILD SUCCESSFUL` (0 failures).
  - Commit: `fix(server): handle chunked 413 in MVC, fix shutdown ordering, close 2P forfeit leaks, cap Tomcat & STOMP subscriptions`

---

## Phase 7B — Frontend Resilience, Engine Parity, Replay/Board Layout & UX Polish (`apps/web`)

### Task 5: Recoverable STOMP Errors, 2P Host Starter Script Preload, Stale Room Guard & 2P Forfeit Replay Alignment

**Files:**
- Modify: `apps/web/src/lib/stompClient.ts:213-240`
- Modify: `apps/web/src/stores/gameStore.ts:35-45, 180-263, 370-395, 665-678`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx:274-294, 1165-1265`
- Modify: `apps/web/src/components/game/RoomOverlays.tsx:830-860`
- Test: `apps/web/src/lib/__tests__/stompClient.test.ts`
- Test: `apps/web/src/stores/__tests__/gameStore.test.ts`
- Test: `apps/web/src/components/game/__tests__/RoomOverlays.test.tsx`

**Interfaces:**
- Produces:
  - `export function classifyStompFallbackError(message: string): ApiErrorResponse` in `stompClient.ts`.
  - `FATAL_ROOM_ERROR_CODES` in `gameStore.ts` excludes recoverable `RATE_LIMITED` and `STOMP_TRANSIENT_ERROR`.
  - `gameStore.applySnapshot` ignores snapshots whose `roomId !== state.roomId` (or when disconnected).

- [ ] **Step 1: Write failing frontend tests**
  - In `stompClient.test.ts`:
    - Test `onStompError` with `"STOMP send rate limit exceeded; please slow down."` emits `error: "RATE_LIMITED"` (`status: 429`).
    - Test `onStompError` with `"Missing or invalid X-Seat-Token"` emits `error: "ROOM_ACCESS_DENIED"` (`status: 403`).
    - Test `onStompError` with generic broker error emits `error: "STOMP_TRANSIENT_ERROR"` (`status: 503`).
  - In `gameStore.test.ts`:
    - Test `RATE_LIMITED` / `STOMP_TRANSIENT_ERROR` keeps `fatalSessionError === false` while showing `errorBanner`.
    - Test 2P Host flow: initial snapshot in `LOBBY` with `myPlan: ""` -> second snapshot in `INIT_PLANNING` with `myPlan: ""` preloads `DEFAULT_STARTER_SCRIPT` (`isDirty: true`).
    - Test `applySnapshot` ignores a snapshot belonging to a different `roomId` (or after `disconnectRoom()`).
  - In `RoomOverlays.test.tsx`:
    - Test `GameOverOverlay` hides `Watch Replay` when `forfeitedByDisconnect` is true even if `fogOfWar` is false.

- [ ] **Step 2: Run targeted tests to verify they fail**
  - Run (in `apps/web`): `npx.cmd vitest run src/lib/__tests__/stompClient.test.ts src/stores/__tests__/gameStore.test.ts src/components/game/__tests__/RoomOverlays.test.tsx`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement fixes in `stompClient.ts`, `gameStore.ts`, `PlayWorkspace.tsx`, `RoomOverlays.tsx`**
  - `stompClient.ts`: implement `classifyStompFallbackError(fallbackMessage)` and use it in `client.onStompError`.
  - `gameStore.ts`:
    - Remove `"STOMP_ERROR"` from `FATAL_ROOM_ERROR_CODES` (retain auth/room-gone fatal codes).
    - In `applyRoomSnapshot`: guard `if (!state.roomId || state.roomId !== snapshot.roomId) return;` (ensure `connectRoom` sets `roomId` before initial snapshot — check existing `connectRoom` / test usage so unit tests calling `applySnapshot` after `connectRoom` work seamlessly).
    - Expand starter-script / saved-draft prefill condition to run on `isInitial` OR `(snapshot.phase === "INIT_PLANNING" && incomingPlan === "" && !state.isDirty && state.draftPlan === "")`.
  - `PlayWorkspace.tsx`:
    - Guard replay auto-save with `if (room.forfeitedByDisconnect) return;` (all 2P disconnect forfeits).
    - Add `activeRoomIdRef` checked before calling `applySnapshot(updated)` in `handleResign`, `handleRematch`, `handleConvertToBot`, `handleContinueVsBot`.
  - `RoomOverlays.tsx`:
    - Hide `Watch Replay` whenever `forfeitedByDisconnect` is true.

- [ ] **Step 4: Run targeted tests and verify pass**
  - Run (in `apps/web`): `npx.cmd vitest run src/lib/__tests__/stompClient.test.ts src/stores/__tests__/gameStore.test.ts src/components/game/__tests__/RoomOverlays.test.tsx`
  - Expected: PASS.

---

### Task 6: Client `random` PRNG Parity, Empty Block Metering, Puzzle Fog-of-War & Live `Rand` Seed

**Files:**
- Modify: `apps/web/src/lib/turnSimulator.ts:410-425, 575-580, 795-810`
- Modify: `apps/web/src/lib/puzzleEngine.ts:20-55, 135-158, 545-592`
- Modify: `apps/web/src/components/puzzles/PuzzleWorkspace.tsx:815-838`
- Test: `apps/web/src/lib/__tests__/turnSimulator.test.ts`
- Test: `apps/web/src/lib/__tests__/puzzleEngine.test.ts`
- Test: `apps/web/src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`

**Interfaces:**
- Produces:
  - `export const RANDOM_BOUND = 999` and stepped deterministic `random` evaluation (`0..998`, first read returns normalized `randomSeed`, subsequent reads step via Mulberry32/LCG) in `turnSimulator.ts`.
  - `SimTile.initialTerrain` preserved on `RUIN` consumption; `FOG` tiles project `initialTerrain`; enemy `ownedRegionCount` masked to `null` under Fog in `puzzleEngine.ts`.
  - `PuzzleWorkspace` re-simulates live when `Rand:` changes while preview is open.

- [ ] **Step 1: Write failing tests**
  - In `turnSimulator.test.ts`:
    - `randomStepsDeterministicallyWithinBoundAcrossRepeatedReads`: run a script reading `a = random`, `b = random`, `c = random` with `randomSeedValue: 42`; assert `a === 42`, `b !== a`, `c !== b`, and all values are integers in `[0, 998]`; also test `randomSeedValue: 1500` produces values in `[0, 998]`.
    - `emptyBlockDoesNotConsumeExtraStatement`: run `while (i < 5) { } i = i + 1` or bounded loop with empty `{}` and verify exact `executedStatements` matches Java `PlanExecutor` (`0` extra steps for `{}`).
  - In `puzzleEngine.test.ts`:
    - Test Fog-of-War mission (Mission 10): enemy `ownedRegionCount` is `null` in Fog, and a `RUIN` claimed by the enemy inside Fog continues projecting `terrain: "RUIN"` to the player while hidden.
    - Test `random` in multi-turn puzzle stays within `0..998` even past Turn 8.
  - In `PuzzleWorkspace.test.tsx`:
    - Click `Simulate`, change `Rand:` input, and assert simulation preview stays mounted and recomputes with the new seed.

- [ ] **Step 2: Run targeted tests to verify they fail**
  - Run (in `apps/web`): `npx.cmd vitest run src/lib/__tests__/turnSimulator.test.ts src/lib/__tests__/puzzleEngine.test.ts src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement parity fixes in `turnSimulator.ts`, `puzzleEngine.ts`, and `PuzzleWorkspace.tsx`**
  - In `turnSimulator.ts`:
    - Add `export const RANDOM_BOUND = 999;`, optional `randomCalls?: number` / `randomState?: number` on `TurnExecutionContext`.
    - Implement `nextSimRandom(ctx)`: on the first read (`calls === 0`), return `((Math.trunc(ctx.randomSeed) % RANDOM_BOUND) + RANDOM_BOUND) % RANDOM_BOUND` and initialize `ctx.randomState`; on subsequent reads, step a deterministic 32-bit LCG/Mulberry32 state and return `(val >>> 0) % RANDOM_BOUND`.
    - In `executeStatement` for `BlockStmt`: if `stmt.statements.length === 0`, return immediately without incrementing `ctx.executedStatements`.
  - In `puzzleEngine.ts`:
    - Store `initialTerrain` on `SimTile` during board initialization; project `terrain: tile.initialTerrain` in the `FOG` branch.
    - Change line 584 to `ownedRegionCount: unrestricted ? ownedCount : null`.
  - In `PuzzleWorkspace.tsx`:
    - Add `handleChangeSimSeed(nextSeed: number)` that calls `setSimSeed(nextSeed)` and recomputes `simulationPreview` when `simulationPreview !== null`, passing it to `HexScriptEditor`'s `onChangeRandomSeed`.

- [ ] **Step 4: Run targeted tests and verify pass**
  - Run (in `apps/web`): `npx.cmd vitest run src/lib/__tests__/turnSimulator.test.ts src/lib/__tests__/puzzleEngine.test.ts src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`
  - Expected: PASS.

---

### Task 7: Replay Theater Overflow, `HexBoard` Fit-Zoom/Pinch/Labels, `CreateRoomForm` & UI Cleanups

**Files:**
- Modify: `apps/web/src/components/replay/ReplayWorkspace.tsx:385-399, 480-496`
- Modify: `apps/web/src/components/game/HexBoard.tsx:340-355, 475-492, 548-560, 905-920, 1094-1112, 1584-1594`
- Modify: `apps/web/src/components/lobby/CreateRoomForm.tsx:45-120, 330-420, 860-885`
- Modify: `apps/web/src/components/game/ActionFeed.tsx:55-98`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx:750-766`
- Modify: `apps/web/src/lib/hexscriptLanguage.ts:298-306`
- Test: `apps/web/src/components/replay/__tests__/ReplayWorkspace.test.tsx`
- Test: `apps/web/src/components/game/__tests__/HexBoard.test.tsx`
- Test: `apps/web/src/components/lobby/__tests__/CreateRoomForm.test.tsx`
- Test: `apps/web/src/components/game/__tests__/ActionFeed.test.tsx`

- [ ] **Step 1: Write failing unit tests**
  - In `ReplayWorkspace.test.tsx`:
    - Verify the replay board wrapper has `overflow-hidden` and passes neutral spectator perspective (`viewerSeat={-1}`) so Seat 0 tiles/events are not labeled `"You"`.
  - In `HexBoard.test.tsx`:
    - Verify `viewerSeat={-1}` renders Seat 0 player name / `"Seat 1"` in tile `aria-label` instead of `"Owned"`.
    - Verify at `zoom === 1`, the SVG uses `width: "100%"` (no horizontal padding overflow) and the scroll wrapper has `min-h-0 flex-1 overflow-hidden` + `h-full`.
  - In `CreateRoomForm.test.tsx`:
    - Verify clearing `Territory Win %` keeps the input empty (`""`) so typing `"65"` produces `"65"` (not `"065"`), and submitting `"65"` sends `territoryWinPercent: 65` while `"30"` shows a validation error.
  - In `ActionFeed.test.tsx`:
    - Verify unmounting while copy feedback timer is active clears the timeout without throwing or warning.

- [ ] **Step 2: Run targeted tests to verify they fail**
  - Run (in `apps/web`): `npx.cmd vitest run src/components/replay/__tests__/ReplayWorkspace.test.tsx src/components/game/__tests__/HexBoard.test.tsx src/components/lobby/__tests__/CreateRoomForm.test.tsx src/components/game/__tests__/ActionFeed.test.tsx`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement layout, UX, and polish fixes**
  - `ReplayWorkspace.tsx`: add `overflow-hidden` to the `h-[460px]` board wrapper; pass `viewerSeat={-1}` to `HexBoard`, `TileInspector`, and `ActionFeed`.
  - `HexBoard.tsx`:
    - Add `min-h-0 flex-1 overflow-hidden` to `<div className="relative">` at line 1094 and `h-full` to `scrollContainerRef` at line 1107.
    - At `zoom === 1`, return `{ width: "100%", height: "auto" }` in `svgStyle` (and subtract horizontal padding from `containerWidth` when computing `fitBaseWidth` for zoomed scaling).
    - Replace `"touch-pan-y"` at `zoom <= 1` with `style={{ touchAction: zoom > 1 ? "none" : "pan-y pinch-zoom" }}` so 2-finger pinch-zoom works from 100% Fit on mobile.
    - When `viewerSeat < 0`, label Seat 0 / Seat 1 tiles with player display name or `Seat 1` / `Seat 2` instead of `"Owned"` / `"You"` / `"Enemy"`.
  - `CreateRoomForm.tsx`: move `territoryWinPercent` into `FormNumericConfig` as a `string`, parse and validate (`0` or `50..90`) in `validateAndBuildConfig`, and bind the input directly to `numericConfig.territoryWinPercent`.
  - `ActionFeed.tsx`: clear `copyTimerRef.current` in an unmount `useEffect`.
  - `PlayWorkspace.tsx:753`: remove hardcoded `aria-label="Quick Submit"` (the visible button text `"Execute Turn"` / `"Submit Plan"` provides the accessible name).
  - `hexscriptLanguage.ts:304`: update `log` documentation to `"Logs an integer value to your Action Feed for debugging (private from opponents during play; visible to opted-in spectators and post-game observers)."`.

- [ ] **Step 4: Run full frontend checks & commit Phase 7B**
  - Run (in `apps/web`):
    - `npx.cmd eslint . --max-warnings=0`
    - `npx.cmd tsc --noEmit`
    - `npx.cmd vitest run --maxWorkers=2`
    - `npm.cmd run build`
  - Expected: All 4 pass with 0 errors and 0 warnings.
  - Commit: `fix(web): classify recoverable STOMP errors, preload 2P host starter plan, fix replay overflow & random/puzzle parity`

---

## Phase 7C — Docker Hardening, CI Supply-Chain & Smoke Expansion, Parity Corpus & Docs

### Task 8: Harden Dockerfiles & `.dockerignore`

**Files:**
- Modify: `apps/server/Dockerfile:1-39`
- Modify: `apps/server/.dockerignore:1-12`
- Modify: `apps/web/Dockerfile:10-36`
- Modify: `apps/web/.dockerignore:1-12`

- [ ] **Step 1: Update `apps/server/Dockerfile` and `apps/server/.dockerignore`**
  - Add `# syntax=docker/dockerfile:1` header.
  - Replace `./gradlew dependencies --no-daemon` layer with BuildKit cache mount `--mount=type=cache,target=/root/.gradle` on `./gradlew bootJar --no-daemon`.
  - Pin `-Xmx512m -XX:+UseCompressedOops` on the AppCDS training run (`-XX:ArchiveClassesAtExit=/tmp/app.jsa`).
  - Pass runtime CLI arguments through `ENTRYPOINT`: `ENTRYPOINT ["sh", "-c", "exec java ${JAVA_OPTS:--XX:+UseSerialGC -XX:MaxRAMPercentage=65.0 -XX:TieredStopAtLevel=1 -XX:+ExitOnOutOfMemoryError -Xss256k} -XX:SharedArchiveFile=/app/application/app.jsa -jar /app/application/app.jar \"$@\"", "--"]`.
  - Add `src/test/`, `gradlew.bat`, `Dockerfile`, `.dockerignore` to `apps/server/.dockerignore`.

- [ ] **Step 2: Update `apps/web/Dockerfile` and `apps/web/.dockerignore`**
  - Change `ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000`.
  - Change runtime `COPY` lines to `--chown=root:nodejs --chmod=a-w,a+rX`.
  - Add `**/__tests__/**`, `**/*.test.ts`, `**/*.test.tsx`, `vitest.config.ts`, `vitest.setup.ts`, `eslint.config.mjs`, `AGENTS.md`, `Dockerfile`, `.dockerignore` to `apps/web/.dockerignore`.

---

### Task 9: CI Workflow Hardening, Smoke Checks & Shared Parity Corpus Expansion

**Files:**
- Modify: `.github/workflows/ci.yml:1-163`
- Modify: `docs/parity/hexscript-corpus.json:1-175`
- Verify: `apps/server/src/test/java/com/hexscript/lang/PlanParserParityTest.java`
- Verify: `apps/web/src/lib/__tests__/hexscriptParity.test.ts`

- [ ] **Step 1: Expand `docs/parity/hexscript-corpus.json` and run both parity test suites**
  - Add cases for:
    - `int32-max-valid` (`x = 2147483647  done`, valid: true)
    - `int32-overflow-invalid` (`x = 2147483648  done`, valid: false)
    - `nested-dangling-else` (`if (1) then if (1) then done else done`, valid: true)
    - `malformed-v2-move-empty` (`move()`, valid: false)
    - `malformed-v2-shoot-missing-power` (`shoot(1)`, valid: false)
    - `malformed-v2-nearby-empty` (`x = nearby()`, valid: false)
    - `malformed-v2-canmove-empty` (`x = canmove()`, valid: false)
    - `bare-log-invalid` (`log`, valid: false)
    - `unary-and-power-associativity` (`x = -2 ^ 2  y = 2 ^ -1  z = 2 ^ 3 ^ 2  done`, valid: true)
    - `mixed-relational-logical-chain` (`if (1 + 2 == 3 && !0 || 4 < 5) then done`, valid: true)
  - Verify both Java & TS parsers agree 100%:
    - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.lang.PlanParserParityTest"`
    - Run (in `apps/web`): `npx.cmd vitest run src/lib/__tests__/hexscriptParity.test.ts`
  - Expected: 100% PASS on both engines (fix any discovered parser mismatch before proceeding).

- [ ] **Step 2: Resolve real GitHub Actions commit SHAs & harden `.github/workflows/ci.yml`**
  - Resolve live commit SHAs via `gh api` / `git ls-remote` for `actions/checkout`, `actions/setup-java`, `actions/setup-node`, `docker/setup-buildx-action`, and `gradle/actions/wrapper-validation` (never hardcode unverified SHAs).
  - Run `npm audit --audit-level=high` locally in `apps/web` to confirm clean status before enabling it in `web-ci`.
  - In `server-ci`: add `gradle/actions/wrapper-validation` step.
  - In `web-ci`: add `npm audit --audit-level=high` step.
  - In `docker-ci`:
    - Drop deprecated `COMPOSE_DOCKER_CLI_BUILD`.
    - Add `actions/setup-node` (or pure `python3` / `printf`) for reliable payload generation.
    - Add exact `Access-Control-Allow-Origin: http://localhost:3000` check + untrusted `Origin: https://evil.example` absence check.
    - Add chunked oversized body `413` check (`-H 'Transfer-Encoding: chunked'`).
    - Add live `/ws` WebSocket upgrade handshake check (`101`).
    - Assert `ws://localhost:8080` in frontend `Content-Security-Policy`.
    - Assert `docker compose logs server` contains no `CDS will be disabled` / `UseCompressedOops` warning.
  - In `repo-hygiene`: add `docs/parity/hexscript-corpus.json`, `LICENSE`, and `.vscode/|out/|\.vercel/|next-env\.d\.ts|\.class$|\.DS_Store$` checks.

---

### Task 10: Documentation Alignment & Final Verification

**Files:**
- Modify: `docs/deployment.md`
- Modify: `docs/architecture.md`
- Modify: `README.md`

- [ ] **Step 1: Update documentation to match Round 6–7 code**
  - `docs/deployment.md`:
    - Add `HEXSCRIPT_MAX_REQUEST_BODY_BYTES` (`262144`) to Section 6 env reference.
    - Replace `server.tomcat.threads.max=20` reference with `server.tomcat.max-connections=128` (explaining Virtual Threads).
    - Complete `RateLimitFilter` endpoint list (`GET /api/rooms/{roomId}`, `quick-play`, `bot-fill`, `continue-bot`, `DELETE /spectate`).
  - `docs/architecture.md` & `README.md`:
    - Document `SecurityHeadersFilter` CSP (`default-src 'none'; frame-ancestors 'none'`).
    - Document `SeatTokenChannelInterceptor` SEND rate limit (60/10s) and SUBSCRIBE cap (8/session).
    - Update `allowSpectators` description (defaults `false` when `fogOfWar=true`; honors explicit `false` in `1P vs Bot`).
    - Update disconnect-forfeit privacy & replay section (all 2P disconnect forfeits suppress `revealedPlans`, `postMatchStats`, and `/replay` until `Continue vs Bot` completes).

- [ ] **Step 2: Commit Phase 7C, push to `origin/main`, and verify CI**
  - Run final local checks:
    - `.\apps\server\gradlew.bat -p apps\server test`
    - `npx.cmd eslint . --max-warnings=0 && npx.cmd tsc --noEmit && npx.cmd vitest run --maxWorkers=2 && npm.cmd run build` (split in PowerShell with `;`)
  - Commit: `chore(ops,parity,docs): harden Docker/AppCDS/CI smoke checks, expand parity corpus, and sync docs`
  - Push `main` and monitor GitHub Actions CI (`gh run watch`) until all 4 jobs (`repo-hygiene`, `server-ci`, `web-ci`, `docker-ci`) pass cleanly.
