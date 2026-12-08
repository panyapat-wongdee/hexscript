# Round 10: Concurrency, Reconnection, Interactive UX, OpenAPI 3.1 Contract & Security Hardening — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve all Round 10 audit findings (5 High, 18 Medium, 15 Low, 6 Nice-to-have) across backend concurrency/engine/security, frontend reconnection/UX/parity, OpenAPI 3.1 contract verification, expanded Playwright E2E (desktop + mobile), CI CVE/coverage gates, Docker/Cloud Run hardening, and documentation.

**Architecture:** Eight independently testable tasks across four tracks: (1–3) Backend concurrency/ordered STOMP/eviction lifecycle, O(1) hex spawn & selective vision cache, and proxy/log/error security + JaCoCo gates; (4–5) Frontend STOMP auto-reconnect, trailing `/sync`, cross-language execution parity corpus, and board/puzzle/play/replay/audio/a11y/HSTS/coverage fixes; (6) Full OpenAPI 3.1 contract + SnakeYAML parity tests; (7–8) Expanded desktop+mobile Playwright E2E suite, Docker loopback & Cloud Run least-privilege hardening, CI SHA-pinning/Trivy/coverage gates, legacy cleanup, and documentation.

**Tech Stack:** Java 25 LTS, Spring Boot 4.2.0, Gradle 9.9.3, JUnit 5, JaCoCo, SnakeYAML; Node 24 LTS, Next.js 16.4.6, React 19, TypeScript 5.9, Vitest 5.1.2 (`@vitest/coverage-v8`), ESLint 10.16.0, Playwright, OpenAPI 3.1, Trivy.

**Spec:** [2026-12-06-round10-reliability-parity-contract-and-security-design.md](../specs/2026-12-06-round10-reliability-parity-contract-and-security-design.md)

## Global Constraints

- Strictly Serverless / Zero-DB in `apps/server` (no DB, JPA, Redis, or Actuator).
- `GameSession.lock` remains a strict leaf lock — never invoke `RoomManager`, `RoomBroadcaster`, or `SimpMessagingTemplate` while holding `GameSession.lock`.
- Zero `any`, `@ts-ignore`, `@ts-expect-error`, or `@ts-nocheck` anywhere in `apps/web/src` or `apps/web/e2e` (including tests).
- Never log raw `X-Seat-Token` values; sanitize and length-cap (`<= 128` chars) all client-controlled strings in backend logs.
- Java 25 LTS / Spring Boot 4.2.0 / Gradle 9.9.3 and Node 24 LTS / Next.js 16.4.6 alignment preserved everywhere.
- Every task must pass its targeted verification commands before committing; final verification runs full backend tests + JaCoCo, frontend lint/typecheck/coverage/build/audit, Playwright E2E, and GitHub `HexScript CI`.

## Review Focus

- `RoomBroadcaster.clearPrincipalBaseline(roomId, principalName)` synchronizing on `roomLock` must never violate the leaf-lock DAG (`RoomBroadcaster.roomLock` -> `GameSession.lock`, never the reverse), and `session.isClosed()` checked inside `roomLock` must prevent closed-room lock leaks — pinned by Task 1 tests.
- `stompClient.ts` auto-reconnecting on `RATE_LIMITED` / `STOMP_TRANSIENT_ERROR` must still halt immediately (never loop) on fatal errors (`ACCESS_DENIED`, `ROOM_NOT_FOUND`, `ROOM_CLOSED`, `ROOM_EXPIRED`, `SERVER_RESTARTING`), and `gameStore.ts` trailing `/sync` timers must never leak across `disconnectRoom()` or double-fire after a snapshot arrives — pinned by Task 4 tests.
- `HexGrid.shortestDistance` O(1) even-q formula must match the previous BFS distance identically for every `(r1, c1, r2, c2)` pair on rectangular boards (both even and odd columns) and `GameEngine.pickSpawn` must succeed under `roomCreationLock` for `30×30` with `minSpawnDistance = maxCornerDistance(30, 30)` — pinned by Task 2 tests.
- `docker-compose.yml` binding `${HEXSCRIPT_BIND_HOST:-127.0.0.1}:8080:8080` and `3000:3000` plus `next.config.ts` omitting HSTS on plain HTTP `http://localhost:3000` must keep `docker-ci` `curl` checks and all desktop+mobile Playwright specs green without exhausting the `HEXSCRIPT_MAX_ROOMS=3` limit — pinned by Task 7 & Task 8 verification.
- `apps/server/gradle.lockfile` and `jacocoTestCoverageVerification` / Vitest coverage thresholds must pass cleanly on both Windows local runs and Linux GitHub Actions (`ubuntu-latest`) without false failures or ignored CVEs — pinned by Task 3, Task 5, and Task 8 verification.

---

### Task 1: Backend Concurrency, Ordered WebSocket Delivery, Rematch & Eviction Lifecycle (`apps/server`)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java:439-575,677-698,780-835`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomBroadcaster.java:50-135`
- Modify: `apps/server/src/main/java/com/hexscript/config/WebSocketConfig.java:44-50`
- Modify: `apps/server/src/main/java/com/hexscript/config/WebSocketPresenceListener.java:65-148`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java:147-215,355-375,500-525`
- Modify: `apps/server/src/main/java/com/hexscript/room/TurnScheduler.java:150-185`
- Modify: `apps/server/src/main/java/com/hexscript/room/ServerShutdownNotifier.java:50-65`
- Create: `apps/server/src/main/java/com/hexscript/room/ServerShuttingDownException.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/GlobalExceptionHandler.java:33-95`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java:165-175`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomBroadcasterTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/config/WebSocketPresenceListenerTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/TurnSchedulerTest.java`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`

**Interfaces:**
- Produces:
  - `GameSession.markClosed()` / `GameSession.isClosed()`
  - `GameSession.isViewerConnected(SeatPrincipal principal)` (checks `wsConnected && connected`)
  - `RoomBroadcaster.clearPrincipalBaseline(String roomId, String principalName)` (synchronized on `roomLock` when present)
  - `TurnScheduler.stopForShutdown()` / `TurnScheduler.isShuttingDown()`
  - `ServerShuttingDownException` mapped to `503 SERVER_RESTARTING` in `GlobalExceptionHandler`

- [ ] **Step 1: Write failing tests**
  - `RoomBroadcasterTest`:
    - `clearPrincipalBaselineSynchronizesWithBroadcastRoomTick`: verifies concurrent `clearPrincipalBaseline(roomId, principalName)` + `broadcastRoomTick` cannot leave a stale delta baseline after clear.
    - `disconnectedSpectatorDuringGracePeriodDoesNotGetPreSeededForDelta`: connect spectator -> disconnect (`markSeatDisconnected`) -> `broadcastRoomTick` -> assert no baseline seeded and no tick pushed for that spectator.
    - `broadcastOnClosedSessionDoesNotRecreateRoomLockOrBaseline`: call `session.markClosed()` + `broadcaster.evictRoom(roomId)` then invoke `broadcastRoomState(session)` / `sendStateToSeat(session, ...)` -> assert `trackedRoomLockCount() == 0`.
  - `GameSessionTest`:
    - `twoPlayerRematchRejectsDisconnectedCallerAndPreservesDisconnectDeadline`: Seat 0 ready, Seat 1 disconnects (`connected=false`), Seat 1 calls `rematch(1, now)` -> assert throws `IllegalRoomStateException` with code `"CALLER_DISCONNECTED"` and Seat 1's `disconnectDeadlineEpochMs` remains set.
    - `evictionDeadlineAndReasonAlwaysPickEarliestOfAbandonedUnconnectedGameOverAndIdle`: test `GAME_OVER` (10s left) + `ABANDONED` (60s left) -> asserts `"GAME_OVER"` and 10s deadline; test `IDLE` (15s left) + `ABANDONED` (60s left) -> asserts `"IDLE"` and 15s deadline.
  - `WebSocketPresenceListenerTest`:
    - `sameWsSessionRebindWithNewTokenTriggersDisconnectAndBaselineClearForPreviousPrincipal`: connect `ws-1` with principal A, connect `ws-1` with principal B -> assert `onPrincipalDisconnected(A)` and `clearPrincipalBaseline(A.roomId(), A.getName())` invoked.
  - `TurnSchedulerTest` / `RoomRestControllerTest`:
    - `ensureRunningIsNoOpAfterStopForShutdown` and `createRoomReturns503WhenServerShuttingDown`.

- [ ] **Step 2: Run targeted Gradle tests to verify failure**
  - Run: `.\gradlew.bat test --tests "com.hexscript.room.RoomBroadcasterTest" --tests "com.hexscript.room.GameSessionTest" --tests "com.hexscript.config.WebSocketPresenceListenerTest" --tests "com.hexscript.room.TurnSchedulerTest"` (in `apps/server`)
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement backend concurrency, ordered WS, rematch & lifecycle fixes**
  - Update `WebSocketConfig.configureMessageBroker` to call `registry.setPreservePublishOrder(true)`.
  - Update `GameSession`: add `volatile boolean closed` + `markClosed()`/`isClosed()`; require `entry.wsConnected && entry.connected` / `seat.isWsConnected() && seat.isConnected()` in `isViewerConnected`; reject disconnected `callerSeat` in 2P `rematch` (`CALLER_DISCONNECTED`) and only clear `disconnectDeadline` on connected seats; unify `evictionDeadlineLocked` / `evictionReasonLocked` via private `earliestEvictionLocked()` comparing all 4 active deadlines.
  - Update `RoomBroadcaster`: change `clearPrincipalBaseline(String roomId, String principalName)` to synchronize on `roomLocks.get(roomId)`; check `session.isClosed()` inside `synchronized (roomLock)` in `broadcastInternal` and `sendStateToSeat` (removing `roomLock` if closed and returning early). Update callers in `WebSocketPresenceListener`, `RoomManager`, and `RoomRestController`.
  - Update `WebSocketPresenceListener.onSessionConnected` to invoke `onPrincipalDisconnected(previous, clock.millis())` and `clearPrincipalBaseline(previous.roomId(), previous.getName())` when same-session rebind empties the previous token's socket set.
  - Add `TurnScheduler.stopForShutdown()` + `shuttingDown` guard, wire `ServerShutdownNotifier.triggerShutdown()`, mark sessions closed in `RoomManager` before `broadcastRoomClosed`, and throw `ServerShuttingDownException` (`503 SERVER_RESTARTING`) from `RoomManager.createRoom`/`quickPlay` when shutting down.

- [ ] **Step 4: Run full backend test suite**
  - Run: `.\gradlew.bat test` (in `apps/server`)
  - Expected: `BUILD SUCCESSFUL`.

- [ ] **Step 5: Commit**
  - `git commit -m "fix(server): harden broadcaster locking, WS order, rematch presence, and eviction lifecycle"`

---

### Task 2: Backend Engine O(1) Hex Distance, Spawn Separation, Selective Vision Cache & Test Hygiene (`apps/server`)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/engine/HexGrid.java:79-112`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameEngine.java:131-178,350-400`
- Test: `apps/server/src/test/java/com/hexscript/engine/HexGridTest.java`
- Test: `apps/server/src/test/java/com/hexscript/engine/GameEngineTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java:1395-1408`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java:790-825`
- Test: `apps/server/src/test/java/com/hexscript/bot/BotPlanLibraryTest.java:25-45`

**Interfaces:**
- Preserves existing public signatures `HexGrid.shortestDistance(int, int, int, int)` and `GameEngine.executeAction(...)` with faster/stricter behavior.

- [ ] **Step 1: Write failing tests**
  - `HexGridTest`:
    - `shortestDistanceMatchesReferenceBfsForEveryPairOnRectangularGrid`: compare `HexGrid.shortestDistance` against a local reference BFS over all pairs on a `9×8` grid (covers odd/even columns, corners, diagonals, zero distance) plus out-of-bounds validation.
  - `GameEngineTest`:
    - `pickSpawnOn30x30WithMaxCornerDistanceSatisfiesMinSpawnDistanceQuickly`: create 20 `30×30` `GameEngine` instances with `minSpawnDistance = GameConfig.maxCornerDistance(30, 30)` and assert every pair of spawns has `shortestDistance >= minSpawnDistance` within `< 500ms` total.
    - `nonVisionChangingActionsPreserveCachedVisionSetInstance`: verify `DONE` / `INVEST` on already-owned tile / non-depleting `COLLECT` preserve the cached `Set<HexCoord>` reference (`assertSame`), while `MOVE` / unowned `INVEST` / lethal `SHOOT` invalidate it.

- [ ] **Step 2: Run targeted Gradle tests to verify failure**
  - Run: `.\gradlew.bat test --tests "com.hexscript.engine.HexGridTest" --tests "com.hexscript.engine.GameEngineTest"` (in `apps/server`)
  - Expected: FAIL on new assertions.

- [ ] **Step 3: Implement O(1) distance, spawn separation, selective vision invalidation & test cleanups**
  - Replace BFS in `HexGrid.shortestDistance` with bounds check + even-q cube distance formula.
  - Update `GameEngine.pickSpawn`: for Seat 0 when `minSpawnDistance > 0`, filter candidates to cells whose max distance to the 4 board corners is `>= minSpawnDistance`; for subsequent seats when `preferred` is empty, select randomly among `fallback` cells maximizing minimum distance to `existing`.
  - Update `GameEngine.executeAction` to invalidate `cachedVision` only when a crew moves, tile ownership changes (new claim, cleared owner, relocate), or a seat is defeated.
  - Apply test hygiene cleanups in `GameSessionTest.java` (remove duplicate nested `if`), `RoomRestControllerTest.java` (rename `QuickPlayBlankNameDefaultsToPlayer1` -> `QuickPlayBlankNameDefaultsToQuickPlayer`), and `BotPlanLibraryTest.java` (use deterministic seed).

- [ ] **Step 4: Run full backend test suite**
  - Run: `.\gradlew.bat test` (in `apps/server`)
  - Expected: `BUILD SUCCESSFUL`.

- [ ] **Step 5: Commit**
  - `git commit -m "perf(engine): use O(1) hex distance, guaranteed spawn separation, and selective vision cache"`

---

### Task 3: Backend Security Hardening, Log Sanitization, Proxy-Aware HSTS & JaCoCo Gate (`apps/server`)

**Files:**
- Create: `apps/server/src/main/java/com/hexscript/config/ForwardedHeaderSupport.java`
- Create: `apps/server/src/main/java/com/hexscript/config/LogSanitizer.java`
- Modify: `apps/server/src/main/java/com/hexscript/config/RateLimitFilter.java:135-145,235-320`
- Modify: `apps/server/src/main/java/com/hexscript/config/SecurityHeadersFilter.java:45-67`
- Modify: `apps/server/src/main/java/com/hexscript/config/SeatTokenChannelInterceptor.java:165-190`
- Modify: `apps/server/src/main/java/com/hexscript/config/RequestBodySizeLimitFilter.java:55-75`
- Modify: `apps/server/src/main/java/com/hexscript/api/GlobalExceptionHandler.java:125-145`
- Modify: `apps/server/build.gradle:35-45`
- Create Test: `apps/server/src/test/java/com/hexscript/config/LogSanitizerTest.java`
- Test: `apps/server/src/test/java/com/hexscript/config/SecurityHeadersFilterTest.java`
- Test: `apps/server/src/test/java/com/hexscript/api/GlobalExceptionHandlerTest.java`

**Interfaces:**
- Produces:
  - `ForwardedHeaderSupport.isInternalProxyAddress(String remoteAddr)`
  - `ForwardedHeaderSupport.isForwardedHttps(HttpServletRequest request, boolean trustForwardedHeaders)`
  - `LogSanitizer.sanitize(String value, int maxLength)`
  - Gradle task `jacocoTestCoverageVerification` (wired to `check`)

- [ ] **Step 1: Write failing tests**
  - `LogSanitizerTest`: asserts `\r`, `\n`, `\t`, NUL/ISO controls are replaced and strings `> 128` chars are truncated cleanly without throwing on `null`.
  - `SecurityHeadersFilterTest`:
    - `doesNotEmitHstsWhenForwardedProtoComesFromPublicIpEvenIfTrusted`: `remoteAddr = "203.0.113.5"`, `X-Forwarded-Proto: https`, `trustForwardedHeaders = true` -> no `Strict-Transport-Security`.
    - `emitsHstsForMultiHopForwardedProtoFromInternalProxy`: `remoteAddr = "10.0.0.2"`, `X-Forwarded-Proto: https, http`, `trustForwardedHeaders = true` -> emits `Strict-Transport-Security`.
  - `GlobalExceptionHandlerTest`: asserts validation messages containing `"tools.jackson"`, `"org.springframework"`, or `"jakarta.validation"` are replaced with the generic fallback message.

- [ ] **Step 2: Run targeted Gradle tests to verify failure**
  - Run: `.\gradlew.bat test --tests "com.hexscript.config.LogSanitizerTest" --tests "com.hexscript.config.SecurityHeadersFilterTest" --tests "com.hexscript.api.GlobalExceptionHandlerTest"` (in `apps/server`)
  - Expected: FAIL.

- [ ] **Step 3: Implement shared proxy support, log sanitization, error filter & JaCoCo gate**
  - Extract `ForwardedHeaderSupport.isInternalProxyAddress` from `RateLimitFilter` and implement `isForwardedHttps` (checking `trustForwardedHeaders && isInternalProxyAddress(remoteAddr)` and leftmost comma-separated `X-Forwarded-Proto` token).
  - Implement `LogSanitizer.sanitize(String, int)` and wrap logged `destination` / `normalizedUri` in `SeatTokenChannelInterceptor`, `RateLimitFilter`, and `RequestBodySizeLimitFilter`.
  - Update `GlobalExceptionHandler.sanitizeValidationMessage` to reject `"tools.jackson"`, `"org."`, and `"jakarta."`.
  - Run `./gradlew test jacocoTestReport` to inspect actual bundle line/branch coverage, then add `jacocoTestCoverageVerification` in `apps/server/build.gradle` with calibrated minimum thresholds (`LINE >= 0.70`, `BRANCH >= 0.55`, or nearest safe 5% floor below current baseline) and `tasks.named('check') { dependsOn tasks.named('jacocoTestCoverageVerification') }`.

- [ ] **Step 4: Run backend verification including JaCoCo gate**
  - Run: `.\gradlew.bat test jacocoTestReport jacocoTestCoverageVerification bootJar` (in `apps/server`)
  - Expected: `BUILD SUCCESSFUL`.

- [ ] **Step 5: Commit**
  - `git commit -m "security(server): harden forwarded-proto HSTS, sanitize logs/errors, and enforce JaCoCo gate"`

---

### Task 4: Frontend STOMP Auto-Reconnect, Trailing `/sync`, Simulator Parity & Cross-Language Execution Corpus (`apps/web` + `docs/parity` + `apps/server`)

**Files:**
- Modify: `apps/web/src/lib/stompClient.ts:240-310`
- Modify: `apps/web/src/stores/gameStore.ts:150-165,213-305`
- Modify: `apps/web/src/lib/turnSimulator.ts:815-828,1065-1088`
- Create: `docs/parity/hexscript-exec-corpus.json`
- Create Test: `apps/server/src/test/java/com/hexscript/engine/HexScriptExecutionParityTest.java`
- Create Test: `apps/web/src/lib/__tests__/hexscriptExecParity.test.ts`
- Test: `apps/web/src/lib/__tests__/stompClient.test.ts`
- Test: `apps/web/src/stores/__tests__/gameStore.test.ts`
- Test: `apps/web/src/lib/__tests__/turnSimulator.test.ts`

**Interfaces:**
- Produces:
  - `docs/parity/hexscript-exec-corpus.json`: golden cross-language execution scenarios verified by both Java `GameEngine`/`PlanExecutor` and TypeScript `simulateTurnPreview`.

- [ ] **Step 1: Write failing tests**
  - `stompClient.test.ts`:
    - `rateLimitedStompErrorTriggersDelayedAutoReconnect`: emit STOMP ERROR (`RATE_LIMITED`) followed by `onWebSocketClose` -> assert status transitions to `"reconnecting"` and reconnect fires after `>= 4_000ms` delay.
    - `fatalStompErrorDoesNotAutoReconnect`: emit STOMP ERROR (`ROOM_CLOSED` / `ACCESS_DENIED`) -> assert no reconnect timer is scheduled.
  - `gameStore.test.ts`:
    - `deltaMismatchDuringCooldownSchedulesTrailingSyncAndCancelsOnSnapshot`: fire 2 delta mismatches within 200ms -> assert 1st calls `/sync`, 2nd schedules trailing `/sync` after cooldown; also assert snapshot arrival cancels trailing timer.
    - `rematchClearsStaleServerDiagnosticsEvenWhenDirty` and `gameOverSnapshotDoesNotRestoreSavedLocalDraft`.
  - `turnSimulator.test.ts`:
    - `fogRuinTileDoesNotOptimisticallyCredit500Budget`: step onto `visibility: "FOG", terrain: "RUIN"` -> assert budget does not increase by `+500` and step note flags unconfirmed Fog Ruin.
    - `emptyWhileBlockStatementCountMatchesJavaPlanExecutor`: assert `while (i < 5) { }` counts 1 statement per iteration consistent with `PlanExecutor.java`.

- [ ] **Step 2: Run targeted Vitest tests to verify failure**
  - Run: `npm.cmd run test:run -- src/lib/__tests__/stompClient.test.ts src/stores/__tests__/gameStore.test.ts src/lib/__tests__/turnSimulator.test.ts` (in `apps/web`)
  - Expected: FAIL.

- [ ] **Step 3: Implement STOMP reconnect, trailing `/sync`, store hygiene, simulator fixes & cross-language execution corpus**
  - Update `stompClient.ts`: restrict `stompErrorActive = true` to `FATAL_STOMP_ERROR_CODES`, apply `pendingMinReconnectDelayMs = 4_000` for `RATE_LIMITED`.
  - Update `gameStore.ts`: add trailing `pendingDeltaSyncTimer` (cleared on `applyRoomSnapshot`, contiguous `applyRoomDelta`, `disconnectRoom`), add `serverDiagnostics: []` to `newMatchResetPatch`, and gate local draft restoration on `snapshot.phase !== "GAME_OVER"`.
  - Update `turnSimulator.ts`: skip `+500` Ruin credit when `isFog` is true; align empty-block `while` statement counting with `PlanExecutor.java`.
  - Create `docs/parity/hexscript-exec-corpus.json` (covering movement/tax, compound interest, `FORTRESS` halving, visible `RUIN` +500 once, `WATCHTOWER` radius-3 vision, `RELOCATE` cost/swap, Fog `opponent`/`nearby` visibility, `while` empty-block & eval bounds) and wire both `HexScriptExecutionParityTest.java` and `hexscriptExecParity.test.ts`.

- [ ] **Step 4: Run cross-language parity & unit tests**
  - Run: `.\gradlew.bat test --tests "com.hexscript.engine.HexScriptExecutionParityTest"` (in `apps/server`)
  - Run: `npm.cmd run test:run -- src/lib/__tests__/stompClient.test.ts src/stores/__tests__/gameStore.test.ts src/lib/__tests__/turnSimulator.test.ts src/lib/__tests__/hexscriptExecParity.test.ts` (in `apps/web`)
  - Expected: All PASS.

- [ ] **Step 5: Commit**
  - `git commit -m "fix(web): harden STOMP reconnect, trailing delta sync, and add cross-language execution parity"`

---

### Task 5: Frontend Interactive Board, Workspaces, Replay, Audio, A11y, HSTS Guard & Vitest Coverage (`apps/web`)

**Files:**
- Modify: `apps/web/src/components/game/HexBoard.tsx:776-867,1144-1158`
- Modify: `apps/web/src/components/puzzles/PuzzleWorkspace.tsx:280-320,445-460,815-860`
- Modify: `apps/web/src/components/replay/ReplayWorkspace.tsx:65-165`
- Modify: `apps/web/src/lib/replay.ts:165-210,390-410`
- Modify: `apps/web/src/app/play/[roomId]/page.tsx:25-36`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx:795-875,1170-1205,1220-1395`
- Modify: `apps/web/src/lib/sound.ts:145-195`
- Modify: `apps/web/src/components/lobby/CreateRoomForm.tsx:480-610`
- Modify: `apps/web/next.config.ts:85-100`
- Modify: `apps/web/src/types/hexscript.ts:135-145`
- Modify: `apps/web/vitest.config.ts:16-23`
- Test: `apps/web/src/components/game/__tests__/HexBoard.test.tsx`
- Test: `apps/web/src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`
- Test: `apps/web/src/components/replay/__tests__/ReplayWorkspace.test.tsx`
- Test: `apps/web/src/lib/__tests__/replay.test.ts`
- Test: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`
- Test: `apps/web/src/lib/__tests__/sound.test.ts`
- Test: `apps/web/src/components/lobby/__tests__/CreateRoomForm.test.tsx`

**Interfaces:**
- Produces:
  - `getReplayStorageKey(replay: Pick<HexScriptReplayV1, "roomId" | "recordedAtEpochMs">): string` in `replay.ts`
  - `HealthResponse.activeRooms?: number` in `types/hexscript.ts`
  - Calibrated V8 coverage thresholds in `vitest.config.ts`

- [ ] **Step 1: Write failing tests**
  - `HexBoard.test.tsx`: assert board viewport uses `touchAction: "none"` at 100% zoom, supports two-finger pinch from 100% zoom with midpoint scroll anchoring, and calls `setPointerCapture` on mouse drag.
  - `PuzzleWorkspace.test.tsx`: assert `Simulate` after `GAME_OVER` previews Turn 1 on fresh initial puzzle state (not `GAME_OVER` turn+1), and `Ctrl+Enter` originating inside `.monaco-editor` does not fire window `handleRunInstant`.
  - `ReplayWorkspace.test.tsx` & `replay.test.ts`: assert `ArrowRight`/`Space` focused on an SVG `<g role="button">` hex tile does not scrub/toggle replay; assert `hashchange` loads `#replay2=` hash; assert two same-room rematches with distinct `recordedAtEpochMs` both persist in `localStorage`; assert `buildReplayFrameAtCursor` sets historical player `budget: null`.
  - `PlayWorkspace.test.tsx`: assert mobile `Quick Simulate` with invalid script switches `mobileTab` to `"code"`, dirty `REVISION` sticky submit displays `Revise (-revCost)`, urgent countdown interval does not duplicate beeps when `room` reference updates, and SFX volume slider updates `setSfxVolume`.
  - `sound.test.ts`: assert suspended `AudioContext` schedules tones only after `resume()` resolves to `"running"`.
  - `CreateRoomForm.test.tsx`: assert `role="group"` containers for Bot Difficulty / Bot Personality use `aria-labelledby` pointing to `<span>` (no invalid `<label for>` targeting `<div>`) and Bot Personality buttons include `focus-visible:ring-2`.

- [ ] **Step 2: Run targeted Vitest tests to verify failure**
  - Run: `npm.cmd run test:run -- src/components/game/__tests__/HexBoard.test.tsx src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx src/components/replay/__tests__/ReplayWorkspace.test.tsx src/lib/__tests__/replay.test.ts src/components/game/__tests__/PlayWorkspace.test.tsx src/lib/__tests__/sound.test.ts src/components/lobby/__tests__/CreateRoomForm.test.tsx` (in `apps/web`)
  - Expected: FAIL.

- [ ] **Step 3: Implement UI, UX, audio, a11y, HSTS guard & Vitest coverage configuration**
  - Apply all edits to `HexBoard.tsx`, `PuzzleWorkspace.tsx`, `ReplayWorkspace.tsx`, `replay.ts`, `play/[roomId]/page.tsx`, `PlayWorkspace.tsx`, `sound.ts`, `CreateRoomForm.tsx`, `next.config.ts` (HSTS guarded on `https://` site origin), and `types/hexscript.ts` (`activeRooms?: number`).
  - Run `npm.cmd run test:coverage` to measure exact V8 coverage percentages, then add calibrated `coverage` thresholds to `apps/web/vitest.config.ts`.

- [ ] **Step 4: Run full frontend gates**
  - Run: `npm.cmd run lint`, `npx.cmd tsc --noEmit`, `npm.cmd run test:coverage`, `npm.cmd run build` (in `apps/web`)
  - Expected: 0 lint warnings, 0 TS errors, all tests + coverage thresholds PASS, Next.js build succeeds.

- [ ] **Step 5: Commit**
  - `git commit -m "fix(web): polish pinch zoom, workspace isolation, replay/audio/a11y, HSTS guard, and coverage gate"`

---

### Task 6: Complete OpenAPI 3.1 Specification & Deep SnakeYAML Parity Test (`docs/openapi.yaml` + `apps/server`)

**Files:**
- Modify: `docs/openapi.yaml` (full update of paths, responses, schemas, enums, `x-stomp-endpoints`)
- Modify: `apps/server/src/test/java/com/hexscript/api/ApiContractParityTest.java`

**Interfaces:**
- Consumes: `HealthResponse.activeRooms?: number` from Task 5.
- Produces: Machine-verified OpenAPI 3.1 spec + bidirectional/deep `ApiContractParityTest`.

- [ ] **Step 1: Upgrade `ApiContractParityTest` with failing SnakeYAML assertions**
  - Parse `docs/openapi.yaml` via `org.yaml.snakeyaml.Yaml`.
  - Add tests asserting:
    1. Every `(HTTP method, path)` on `RoomRestController` exists in `paths[fullPath][method]`.
    2. Every `@MessageMapping` on `RoomWebSocketController` exists in `x-stomp-endpoints.appDestinations`.
    3. Every Java Request & Response DTO record component (including `SyntaxDiagnostic`, `CreateRoomRequest`, `JoinRoomRequest`, `SpectateRoomRequest`, `BotFillRequest`, `SyntaxCheckRequest`, `PlanSubmitRequest`, `AutoPlayRequest`, `PlaybackRequest`, `EmoteRequest`, plus `HealthResponse`) matches `docs/openapi.yaml` `components.schemas[Name].properties`.
    4. Every Java DTO record component matches TypeScript interfaces in `apps/web/src/types/hexscript.ts` / `replay.ts` (including `SyntaxDiagnostic`, `HealthResponse`, and Request DTOs).
    5. `POST /api/rooms/{roomId}/join` does NOT declare `"410"`, all 14 rate-limited REST operations declare `"429"`, `POST /api/rooms/{roomId}/spectate` declares `"409"`, `DELETE /api/rooms/{roomId}/spectate` declares `"403"` and `"404"`, and `/api/health` documents a schema for `200` and `503`.

- [ ] **Step 2: Run `ApiContractParityTest` to verify failure**
  - Run: `.\gradlew.bat test --tests "com.hexscript.api.ApiContractParityTest"` (in `apps/server`)
  - Expected: FAIL against current `docs/openapi.yaml`.

- [ ] **Step 3: Complete `docs/openapi.yaml`**
  - Fix all response status codes, `Retry-After` header, `/api/health` `HealthResponse` schema, full nested component schemas (zero remaining opaque `{ type: object }` placeholders), enums, `GameConfig` nullability & `territoryWinPercent` `oneOf`, `required` lists, `RoomId` pattern `^[A-Za-z0-9]{1,16}$`, and STOMP payload/error schemas in `x-stomp-endpoints`.

- [ ] **Step 4: Run `ApiContractParityTest` and full backend suite**
  - Run: `.\gradlew.bat test --tests "com.hexscript.api.ApiContractParityTest"` (in `apps/server`)
  - Expected: `BUILD SUCCESSFUL`.

- [ ] **Step 5: Commit**
  - `git commit -m "docs(openapi): complete OpenAPI 3.1 schemas/status codes and deepen SnakeYAML parity tests"`

---

### Task 7: Expanded Playwright E2E Suite & Mobile Viewport Coverage (`apps/web/e2e`)

**Files:**
- Modify: `apps/web/playwright.config.ts`
- Modify: `apps/web/e2e/smoke.spec.ts`
- Create: `apps/web/e2e/multiplayer.spec.ts`
- Create: `apps/web/e2e/puzzles-replay.spec.ts`
- Create: `apps/web/e2e/mobile.spec.ts`

**Interfaces:**
- Consumes: Mobile sticky bar auto-tab-switch & replay `hashchange` from Task 5.
- Produces: Multi-spec desktop + mobile (`390×844`) Playwright suite with deterministic room cleanup.

- [ ] **Step 1: Expand Playwright config & specs**
  - In `playwright.config.ts`, keep `chromium` (`Desktop Chrome`, `testIgnore: /mobile\.spec\.ts/`) and add `mobile-chromium` (`{ ...devices["Pixel 7"], browserName: "chromium" }`, `testMatch: /mobile\.spec\.ts/`).
  - In `smoke.spec.ts`: update Test 1 to click `Run Turn`, assert live turn progression/completion over STOMP, and close the room in `finally` (via Leave/Close Room or REST cleanup) so `HEXSCRIPT_MAX_ROOMS=3` is never leaked.
  - Create `e2e/multiplayer.spec.ts`: 2-context 2P Online match (Host creates -> Guest joins -> Fog-of-War isolation -> both submit plan & run turn -> 3rd context joins/leaves as spectator -> resign & mutual rematch -> close room in `finally`).
  - Create `e2e/puzzles-replay.spec.ts`: solve Puzzle Mission 1 + verify reload persistence, scrub replay timeline + live `#replay2=` `hashchange` import, and visit nonexistent `/play/NOPE99` to verify error recovery back to Lobby.
  - Create `e2e/mobile.spec.ts`: verify Lobby, mobile Board/Code tab toggle, sticky action bar `Quick Simulate` auto-switching to Code tab on syntax error, and room cleanup in `finally`.

- [ ] **Step 2: Verify lint, typecheck & zero `any` across `apps/web/e2e`**
  - Run: `npm.cmd run lint`, `npx.cmd tsc --noEmit` (in `apps/web`)
  - Expected: 0 warnings, 0 errors.

- [ ] **Step 3: Run Playwright E2E against live local server + web (or in `docker-ci`)**
  - Run: `npm.cmd run test:e2e` against running local backend (`:8080`) + web (`:3000`).
  - Expected: All desktop + mobile E2E tests PASS with zero CSP/console/page errors and `activeRooms === 0` after completion.

- [ ] **Step 4: Commit**
  - `git commit -m "test(e2e): execute live turns, add 2P/spectator/rematch/puzzle/replay/mobile Playwright specs"`

---

### Task 8: Docker/Cloud Run Hardening, CI Supply Chain, Coverage Gates, Legacy Cleanup & Docs

**Files:**
- Modify: `docker-compose.yml`
- Modify: `deploy/cloudrun-service.yaml`
- Modify: `.github/workflows/ci.yml`
- Modify: `apps/server/build.gradle`
- Create: `apps/server/gradle.lockfile`
- Modify: `apps/web/.dockerignore`
- Modify: `README.md`
- Modify: `docs/architecture.md`
- Modify: `docs/deployment.md`
- Modify: `docs/language-spec.md`
- Delete: `apps/server/src/ConfigurationFile.txt`
- Delete: `apps/server/src/ConstructionPlan.txt`
- Delete: `apps/server/src/test/AllPlanTestFiles/` (25 legacy UPBEAT `.txt` files)

**Interfaces:**
- Consumes: `jacocoTestCoverageVerification` (Task 3), Vitest `coverage` thresholds (Task 5), OpenAPI/parity corpus (Tasks 4 & 6), expanded Playwright suite (Task 7).

- [ ] **Step 1: Harden Docker Compose, Cloud Run & `.dockerignore`**
  - `docker-compose.yml`: change ports to `"${HEXSCRIPT_BIND_HOST:-127.0.0.1}:8080:8080"` and `"${HEXSCRIPT_BIND_HOST:-127.0.0.1}:3000:3000"`.
  - `deploy/cloudrun-service.yaml`: uncomment `serviceAccountName: hexscript-runner@PROJECT_ID.iam.gserviceaccount.com` and replace `:latest` with `@sha256:DIGEST`.
  - `apps/web/.dockerignore`: append `e2e/`, `playwright.config.ts`, `playwright-report/`, `test-results/`.

- [ ] **Step 2: Enable Gradle dependency locking & upgrade `.github/workflows/ci.yml`**
  - Add `dependencyLocking { lockAllConfigurations() }` to `apps/server/build.gradle` and generate `apps/server/gradle.lockfile` via `./gradlew dependencies --write-locks`.
  - In `.github/workflows/ci.yml`:
    - Pin `actions/upload-artifact` to `actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02 # v4.6.2`.
    - Run `./gradlew test jacocoTestReport jacocoTestCoverageVerification bootJar --no-daemon` in `server-ci`.
    - Run `npm run test:coverage -- --maxWorkers=2` and add `trivy-action` (`scan-type: fs`, `scan-ref: apps/web`) in `web-ci`.
    - In `docker-ci`: cache `~/.cache/ms-playwright` (`actions/cache@5a3ec84eff668545956fd18022155c47e93e2684 # v4.2.3`), assert `Strict-Transport-Security` is NOT emitted on plain-HTTP `http://localhost:3000/`, and upload `apps/web/playwright-report` + `apps/web/test-results` on failure using SHA-pinned `actions/upload-artifact`.
    - In `repo-hygiene`: require `docs/parity/hexscript-exec-corpus.json` and `apps/server/gradle.lockfile`, and add `test-results|playwright-report` to the forbidden tracked-path regex.

- [ ] **Step 3: Remove legacy UPBEAT `.txt` fixtures & update docs**
  - Delete `apps/server/src/ConfigurationFile.txt`, `apps/server/src/ConstructionPlan.txt`, and `apps/server/src/test/AllPlanTestFiles/`.
  - Update `docs/language-spec.md:108` to a self-contained example (removing reference to deleted `ConstructionPlan.txt`).
  - Update `docs/deployment.md` (Section 5 loopback binding warning + Cloud Run least-privilege SA & `@sha256:DIGEST` guidance).
  - Update `README.md` (`docs/openapi.yaml`, `docs/parity/hexscript-corpus.json`, `docs/parity/hexscript-exec-corpus.json`, Playwright E2E, coverage commands, Trivy scanning, Gradle `9.9.3`).
  - Update `docs/architecture.md` (`Permissions-Policy` + proxy-aware HSTS, `413` in `GlobalExceptionHandler`, Fog of War in `ONE_PLAYER_BOT`).

- [ ] **Step 4: Run full local verification & push to verify GitHub `HexScript CI`**
  - Run backend: `.\gradlew.bat test jacocoTestReport jacocoTestCoverageVerification bootJar` (in `apps/server`)
  - Run frontend: `npm.cmd audit --omit=dev --audit-level=high`, `npm.cmd run lint`, `npx.cmd tsc --noEmit`, `npm.cmd run test:coverage`, `npm.cmd run build` (in `apps/web`)
  - Commit and push to `main`, then verify `HexScript CI` passes 4/4 jobs (`server-ci`, `web-ci`, `docker-ci`, `repo-hygiene`).

- [ ] **Step 5: Commit**
  - `git commit -m "chore(infra): harden compose/Cloud Run, enforce CI CVE/coverage gates, and sync docs"`
