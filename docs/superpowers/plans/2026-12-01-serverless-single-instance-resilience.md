# Serverless Single-Instance Resilience, Presence Countdowns & Disconnect Handling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden HexScript (`apps/server` + `apps/web`) for reliable 1-instance Serverless Container deployment with WebSocket presence tracking, differentiated disconnect/abandoned countdowns, Approach 3 (`GAME_OVER` Forfeit + Continue vs Bot), on-demand `TurnScheduler`, graceful shutdown notifications, IP rate limiting, and `/play/[roomId]` wake-up/reconnect resilience.

**Architecture:** Authoritative room state remains in-memory inside a single JVM (`RoomManager` + `RoomBroadcaster`). A Spring WebSocket presence listener tracks active session IDs per `seatToken` so `GameSession` manages `10s` silent spectator grace (and `0s` explicit leave), `60s` player disconnect forfeit countdowns, `60s` abandoned-room eviction, and mid-match resume via `POST /api/rooms/{roomId}/continue-bot`; meanwhile `TurnScheduler` runs on-demand only while rooms exist, `RateLimitFilter` protects single-instance endpoints, and the Next.js/Zustand client handles cold-start wake-up, fatal `404`/`403`/`SERVER_RESTARTING` stop-retry, exponential backoff, and live countdown badges.

**Tech Stack:** Java 25 LTS, Spring Boot 4.2.0 (WebMVC + STOMP WebSocket + `TaskScheduler`), Gradle 9.9.2, JUnit 5, Next.js 16, React 19, TypeScript (strict), Zustand, `@stomp/stompjs`, Vitest, React Testing Library.

**Spec:** [2026-12-01-serverless-single-instance-resilience-design.md](file:///d:/my%20resume%20profile/Game/docs/superpowers/specs/2026-12-01-serverless-single-instance-resilience-design.md)

## Global Constraints

- Single backend instance (`max-instances = 1`) with no external Redis/SQL database.
- Java 25 LTS / Spring Boot 4.2.0 (`spring.threads.virtual.enabled=true`) and `HEXSCRIPT_MAX_ROOMS=3` default capacity preserved.
- Spectator explicit leave (`DELETE /api/rooms/{roomId}/spectate`): `0s` immediate removal; unexpected WS disconnect: `10s` silent backend grace (`hexscript.scheduler.spectator-grace-ms=10000`) with **no** UI countdown badge.
- Player disconnect grace: `60s` (`hexscript.scheduler.player-disconnect-grace-ms=60000`) armed upon WS disconnect (never pre-WS on `createRoom`/`joinRoom`); abandoned-room grace: `60s` (`hexscript.scheduler.abandoned-room-grace-ms=60000`) when all human seats are disconnected.
- `Continue vs Bot` (`POST /api/rooms/{roomId}/continue-bot`) must use a fresh `BotPlanLibrary` script and clear `revealedPlans` (`null`), never copying the forfeited human's script onto the Bot.
- Client must immediately stop STOMP reconnect retries on `ROOM_NOT_FOUND`, `ACCESS_DENIED`, or `SERVER_RESTARTING`, and passive Lobby polling must never wake a sleeping container.

## Review Focus

1. **Tab Refresh Overlap (WS `CONNECT` vs old WS `DISCONNECT` race):** Tracking `Set<String> wsSessionIds` per `seatToken` ensures an old socket closing right after a refreshed tab reconnects never triggers a false `60s` forfeit or `10s` spectator expiry. *(Pinned to Task 2)*
2. **Pre-WS REST Grace & Existing `10m` Idle-TTL Invariants:** `PlayerSeat.connected` starts `true` on `createRoom`/`joinRoom` so navigating `/` → `/play/[roomId]` or waiting through cold-start wake-up never flashes `"Disconnected"`, and existing `TurnSchedulerTest`/`RoomManagerTest` REST-only idle tests remain green. *(Pinned to Task 1)*
3. **Stale Spectator Token Past `10s` Grace on `/play/[roomId]`:** When `getRoom()` returns `403`/`404` for a stored spectator session (`seatIndex === -1`), `PlayWorkspace` must clear the stale local session and render `JoinRoomGate` instead of looping `Connecting...`. *(Pinned to Task 5 & Task 6)*
4. **Bot Takeover Privacy After `GAME_OVER` Forfeit:** After `GAME_OVER` exposes `revealedPlans`, calling `continueVsBot` must clear `revealedPlans` (`null`) and assign `BotPlanLibrary` rather than reusing the disconnected opponent's plan. *(Pinned to Task 1 & Task 2)*
5. **`429` Rate-Limit Responses Under Cross-Origin CORS:** `RateLimitFilter` must run after Spring's `CorsFilter` (or order low enough that `CorsFilter` attaches `Access-Control-Allow-Origin` before `429` short-circuits), exempt `/api/health`, and handle missing/multi-hop `X-Forwarded-For` safely. *(Pinned to Task 4)*

---

### Task 1: Presence State, Countdowns, Eviction & Approach 3 `continueVsBot` in Domain Model & DTOs

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/PlayerSeat.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomBroadcaster.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/PlayerSummaryView.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomSummaryItem.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomViewResponse.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomDeltaMessage.java`
- Modify: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/room/RoomViewProjectionTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/room/RoomBroadcasterTest.java`

**Interfaces:**
- Produces:
  - `PlayerSeat.isConnected() -> boolean`, `PlayerSeat.disconnectDeadlineEpochMs() -> Long`, `PlayerSeat.markConnected() -> void`, `PlayerSeat.markDisconnected(long deadlineEpochMs) -> void`
  - `GameSession.markSeatConnected(int seatIndex, String seatToken, long nowMs) -> boolean`
  - `GameSession.markSeatDisconnected(int seatIndex, String seatToken, long nowMs, long playerGraceMs, long spectatorGraceMs, long abandonedGraceMs) -> boolean`
  - `GameSession.processPresenceAndTimeouts(long nowMs, long finishedTtlMs) -> PresenceOutcome` (`record PresenceOutcome(boolean stateChanged, List<String> revokedTokens)`)
  - `GameSession.continueVsBot(int callerSeat, BotDifficulty difficulty, long nowMs) -> void`
  - `GameSession.evictionDeadlineEpochMs(long idleTtlMs, long finishedTtlMs) -> Long` and `evictionReason(long idleTtlMs, long finishedTtlMs) -> String`
  - `RoomManager.onPrincipalConnected(SeatPrincipal principal, long nowMs) -> void`
  - `RoomManager.onPrincipalDisconnected(SeatPrincipal principal, long nowMs) -> void`
  - `RoomManager.processRoomPresence(GameSession session, long nowMs) -> boolean`
  - `RoomManager.continueVsBot(String roomId, String seatToken, BotDifficulty difficulty) -> GameSession`
  - `PlayerSummaryView` adds `boolean connected`, `Long disconnectDeadlineEpochMs` (with backwards-compatible 14-arg constructor).
  - `RoomSummaryItem` adds `Long evictionDeadlineEpochMs`, `String evictionReason` (with backwards-compatible 15-arg constructor).
  - `RoomViewResponse` & `RoomDeltaMessage` add `boolean forfeitedByDisconnect`, `boolean canContinueVsBot`, `Long evictionDeadlineEpochMs`, `String evictionReason` (with backwards-compatible constructors).

- [ ] **Step 1: Write failing unit tests for presence, `10s` spectator expiry, `60s` forfeit + `continueVsBot`, and abandoned eviction**

Add tests in `GameSessionTest.java` and `RoomManagerTest.java` covering:
1. `playerDisconnectTriggersForfeitVictoryAndRevokesTokenAfterGrace`: in `TWO_PLAYER_ONLINE` (`REVISION`), disconnect Seat 1 at `t=1_000` with `playerGraceMs=60_000`; assert `disconnectDeadlineEpochMs == 61_000`, Seat 1 `connected == false`; at `t=60_999` still `REVISION`; at `t=61_000` `processPresenceAndTimeouts` transitions to `GAME_OVER`, `winnerSeat == 0`, `forfeitedByDisconnect == true`, returns Seat 1 token in `revokedTokens`, and `RoomViewProjection` sets `canContinueVsBot == true` for Seat 0 and `false` for spectators.
2. `playerReconnectBeforeGraceCancelsForfeitAndAbandonedDeadlines`: disconnect Seat 1 at `t=1_000`, reconnect at `t=30_000`, assert `connected == true`, `disconnectDeadlineEpochMs == null`, and advancing to `t=70_000` does not forfeit.
3. `continueVsBotResumesFromPreForfeitPhaseWithFreshBotScript`: forfeit Seat 1 during `REVISION` (or `INIT_PLANNING`/`EXECUTING`), call `session.continueVsBot(0, BotDifficulty.HARD, t=65_000)`: assert `mode == ONE_PLAYER_BOT`, `seats[1].isBot()`, `seats[1].planSource()` equals `BotPlanLibrary.planSource(BotDifficulty.HARD)` (not Seat 1's old plan), `revealedPlans == null` in `RoomViewProjection`, `forfeitedByDisconnect == false`, `finishedEpochMs == null`, and board territory/budgets are preserved.
4. `spectatorDisconnectGraceIs10SecondsAndExplicitLeaveIsImmediate`: disconnect spectator at `t=1_000` with `spectatorGraceMs=10_000`; still present at `t=10_999`; purged at `t=11_000` and token removed from `RoomManager.resolveSeat`; explicit `leaveSpectate` removes immediately (`0s`).
5. `abandonedRoomEvictsAfter60SecondsWhenAllHumansDisconnectAndPreservesRestOnlyIdleTtl`: verify (a) freshly created REST room starts `connected == true` (so existing `10m` `idleTtlMs` tests pass untouched), (b) when all connected humans disconnect at `t=1_000`, `abandonedDeadlineEpochMs == 61_000`, `evictionReason == "ABANDONED"`, and `isEvictable(61_000, 600_000, 60_000)` is `true`!

- [ ] **Step 2: Run backend tests to verify failures**

Run: `.\gradlew.bat test --tests "com.hexscript.room.GameSessionTest" --tests "com.hexscript.room.RoomManagerTest" --no-daemon` (in `apps/server`)
Expected: FAIL compilation due to missing methods/fields on `PlayerSeat`, `GameSession`, `RoomManager`, and DTOs.

- [ ] **Step 3: Implement presence fields and DTO extensions**

- Update `PlayerSeat.java`: add `connected` (default `true` in `humanJoined` and `bot`, `false` in `humanPending`, set `true` in `markJoined`) and `disconnectDeadlineEpochMs` (`null` initially), plus `markConnected()` / `markDisconnected(long deadlineEpochMs)`.
- Update `PlayerSummaryView.java`, `RoomSummaryItem.java`, `RoomViewResponse.java`, `RoomDeltaMessage.java` (preserve existing constructor overloads delegating with `connected=true, disconnectDeadlineEpochMs=null` / `false, false, null, null` defaults).
- Update `RoomBroadcaster.java`: in `buildDelta(...)` propagate `forfeitedByDisconnect`, `canContinueVsBot`, `evictionDeadlineEpochMs`, `evictionReason` onto `RoomDeltaMessage`, and in `canSendDelta(...)` return `false` if `forfeitedByDisconnect` or `evictionReason` changed or `prev.phase() != next.phase()` (already enforced for non-`EXECUTING`!).

- [ ] **Step 4: Implement `GameSession` presence transitions, `continueVsBot`, and `RoomManager` hooks**

- Update `GameSession.java`:
  - Replace `Map<String, String> spectatorTokens` with `Map<String, SpectatorEntry>` holding `displayName`, `connected`, `disconnectDeadlineEpochMs`.
  - Track `forfeitedByDisconnect`, `forfeitWinnerSeat`, `forfeitedSeat`, `preForfeitPhase`, and `abandonedDeadlineEpochMs`.
  - Implement `markSeatConnected`, `markSeatDisconnected`, `processPresenceAndTimeouts(nowMs, finishedTtlMs)` (including forfeiting disconnected seat in `TWO_PLAYER_ONLINE` active phases, purging expired spectators, setting/clearing `abandonedDeadlineEpochMs`, and enforcing `isEvictable`), `continueVsBot(callerSeat, difficulty, nowMs)`, and `evictionDeadlineEpochMs` / `evictionReason`.
  - Note: in `GameSession.winnerSeat()` and `RoomViewProjection.projectLocked(...)`, return `Optional.ofNullable(forfeitWinnerSeat).or(engine::winnerSeat)` so `winnerSeat` is populated on forfeit `GAME_OVER` without corrupting `GameEngine` state for `continueVsBot`.
- Update `RoomViewProjection.java`: populate `connected`, `disconnectDeadlineEpochMs`, `forfeitedByDisconnect`, `canContinueVsBot`, `evictionDeadlineEpochMs`, `evictionReason` (passing `idleTtlMs`/`finishedTtlMs` from `GameSession` snapshot call).
- Update `RoomManager.java`: wire `playerDisconnectGraceMs`, `spectatorGraceMs`, `abandonedRoomGraceMs` (injected via `@Value` with defaults `60_000L`, `10_000L`, `60_000L` and backwards-compatible constructors), implement `onPrincipalConnected`, `onPrincipalDisconnected`, `processRoomPresence`, and `continueVsBot`.

- [ ] **Step 5: Run backend room & DTO tests to verify pass**

Run: `.\gradlew.bat test --tests "com.hexscript.room.*" --no-daemon` (in `apps/server`)
Expected: PASS (all new and existing tests in `com.hexscript.room.*` green).

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/main/java/com/hexscript/room/ apps/server/src/main/java/com/hexscript/api/dto/ apps/server/src/test/java/com/hexscript/room/
git commit -m "feat(server): add presence countdowns, 10s spectator grace, abandoned eviction, and continue-vs-bot"
```

---

### Task 2: WebSocket Presence Listener & `POST /api/rooms/{roomId}/continue-bot` Endpoint

**Files:**
- Create: `apps/server/src/main/java/com/hexscript/config/WebSocketPresenceListener.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/BotFillRequest.java` (reuse or keep clean; `BotFillRequest` already has `botDifficulty` and `resolvedBotDifficulty()`)
- Create: `apps/server/src/test/java/com/hexscript/config/WebSocketPresenceListenerTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`

**Interfaces:**
- Consumes:
  - `RoomManager.onPrincipalConnected(SeatPrincipal, long)`, `RoomManager.onPrincipalDisconnected(SeatPrincipal, long)`, `RoomManager.continueVsBot(String, String, BotDifficulty)`
  - `RoomBroadcaster.broadcastRoomState(GameSession)`, `RoomBroadcaster.clearRoomBaselines(String)`
- Produces:
  - `WebSocketPresenceListener` tracking `ConcurrentHashMap<String, Set<String>> activeSessionsByToken` and `ConcurrentHashMap<String, SeatPrincipal> principalByWsSessionId` on `SessionConnectedEvent` / `SessionDisconnectEvent`.
  - `POST /api/rooms/{roomId}/continue-bot` (`@RequestHeader("X-Seat-Token") String seatToken`, optional `BotFillRequest`) returning `200 OK` `RoomViewResponse`.

- [ ] **Step 1: Write failing tests for WS refresh overlap & `POST /api/rooms/{roomId}/continue-bot`**

- In `WebSocketPresenceListenerTest.java`:
  1. `tabRefreshOverlapDoesNotMarkDisconnected`: fire `SessionConnectedEvent(ws1, principal)`, then `SessionConnectedEvent(ws2, principal)`, then `SessionDisconnectEvent(ws1, principal)` → verify `onPrincipalDisconnected` is NOT called; then `SessionDisconnectEvent(ws2, principal)` → verify `onPrincipalDisconnected` IS called and room state broadcast runs.
  2. `disconnectBroadcastsUpdatedPresenceToRoom`: verify disconnecting one human triggers `broadcaster.broadcastRoomState(session)` when room still exists.
- In `RoomRestControllerTest.java`:
  1. `continueBotReturnsResumedMatchAndRejectsUnauthorizedCaller`: simulate forfeit `GAME_OVER`, `POST /api/rooms/{id}/continue-bot` with winner's `X-Seat-Token` and `{"botDifficulty":"EXPERT"}` → `200`, `mode == ONE_PLAYER_BOT`, `forfeitedByDisconnect == false`; calling with wrong token or non-forfeited `GAME_OVER` returns `403` / `409`.

- [ ] **Step 2: Run tests to verify failure**

Run: `.\gradlew.bat test --tests "com.hexscript.config.WebSocketPresenceListenerTest" --tests "com.hexscript.api.RoomRestControllerTest" --no-daemon`
Expected: FAIL (`WebSocketPresenceListener` missing, `404` on `/continue-bot`).

- [ ] **Step 3: Implement `WebSocketPresenceListener` and `/continue-bot` controller endpoint**

- Create `WebSocketPresenceListener.java`: listen to `@EventListener SessionConnectedEvent` and `@EventListener SessionDisconnectEvent` (extracting `StompHeaderAccessor.wrap(event.getMessage()).getSessionId()` and `Principal` as `SeatPrincipal`). Guard per-token session sets atomically so `onPrincipalConnected` fires on `0 -> 1` transition and `onPrincipalDisconnected` fires on `1 -> 0` transition, then calls `roomManager.findSession(principal.roomId()).ifPresent(broadcaster::broadcastRoomState)`.
- Update `RoomRestController.java`: add `@PostMapping("/rooms/{roomId}/continue-bot")` delegating to `roomManager.continueVsBot(...)`, calling `broadcaster.clearRoomBaselines(...)` + `broadcaster.broadcastRoomState(session)`, and returning `RoomViewProjection.project(session, authSeatIndex)`.

- [ ] **Step 4: Run tests to verify pass**

Run: `.\gradlew.bat test --tests "com.hexscript.config.*" --tests "com.hexscript.api.*" --no-daemon`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/main/java/com/hexscript/config/WebSocketPresenceListener.java apps/server/src/main/java/com/hexscript/api/RoomRestController.java apps/server/src/test/java/com/hexscript/config/ apps/server/src/test/java/com/hexscript/api/
git commit -m "feat(server): track STOMP session presence and add /continue-bot endpoint"
```

---

### Task 3: On-Demand `TurnScheduler`, Presence Sweep Integration & Graceful Shutdown

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/TurnScheduler.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomBroadcaster.java`
- Create: `apps/server/src/main/java/com/hexscript/room/ServerShutdownNotifier.java`
- Modify: `apps/server/src/main/resources/application.properties`
- Modify: `apps/server/src/test/java/com/hexscript/room/TurnSchedulerTest.java`
- Create: `apps/server/src/test/java/com/hexscript/room/ServerShutdownNotifierTest.java`

**Interfaces:**
- Consumes:
  - `RoomManager.processRoomPresence(GameSession, long)`, `RoomManager.setOnRoomCreatedListener(Runnable)`
- Produces:
  - `TurnScheduler.ensureRunning() -> void`, `TurnScheduler.stop() -> void`, `TurnScheduler.isRunning() -> boolean`
  - `RoomBroadcaster.broadcastServerRestarting(Collection<GameSession>) -> void`
  - `ServerShutdownNotifier` implementing `SmartLifecycle` (phase `Integer.MAX_VALUE - 100` so it stops *before* Tomcat/broker shutdown) calling `turnScheduler.stop()` and `broadcaster.broadcastServerRestarting(roomManager.activeSessions())`.

- [ ] **Step 1: Write failing tests for on-demand `TurnScheduler`, presence sweep, and graceful shutdown broadcast**

- In `TurnSchedulerTest.java`:
  1. `schedulerStartsOnlyWhenRoomCreatedAndStopsWhenEmpty`: construct `TurnScheduler` with a fake/spy `TaskScheduler`, assert `isRunning() == false` initially; create a room via `roomManager.createRoom(...)` → `ensureRunning()` schedules task (`isRunning() == true`); close/evict room and call `tick(...)` → `ScheduledFuture.cancel(false)` called and `isRunning() == false`.
  2. `tickProcessesPresenceForfeitsAndSpectatorExpiry`: verify `tick(nowMs)` invokes `processRoomPresence` (broadcasting state when forfeit/spectator purge changes state) at `1_000ms` cadence (`evictionIntervalMs` defaults to `1_000ms` or uses dedicated `presenceIntervalMs = 1_000ms` while keeping existing 5s test constructor compatible!).
- In `ServerShutdownNotifierTest.java`:
  1. `stopBroadcastsServerRestartingToAllHumanAndSpectatorViewersAndStopsScheduler`: register 1 active room with 1 player + 1 spectator, call `notifier.stop()`, verify `turnScheduler.isRunning() == false` and `SimpMessagingTemplate.convertAndSendToUser` sent `ApiErrorResponse(503, "SERVER_RESTARTING", ...)` to `/queue/errors` for both principals.

- [ ] **Step 2: Run tests to verify failure**

Run: `.\gradlew.bat test --tests "com.hexscript.room.TurnSchedulerTest" --tests "com.hexscript.room.ServerShutdownNotifierTest" --no-daemon`
Expected: FAIL.

- [ ] **Step 3: Implement on-demand `TurnScheduler`, `ServerShutdownNotifier`, and `application.properties` settings**

- In `application.properties`:
  - Add:
    ```properties
    hexscript.scheduler.presence-interval-ms=1000
    hexscript.scheduler.player-disconnect-grace-ms=${HEXSCRIPT_PLAYER_DISCONNECT_GRACE_MS:60000}
    hexscript.scheduler.spectator-grace-ms=${HEXSCRIPT_SPECTATOR_GRACE_MS:10000}
    hexscript.scheduler.abandoned-room-grace-ms=${HEXSCRIPT_ABANDONED_ROOM_GRACE_MS:60000}
    server.shutdown=graceful
    spring.lifecycle.timeout-per-shutdown-phase=8s
    ```
- In `RoomManager.java`: add `setOnRoomCreatedListener(Runnable listener)` called at the end of `createRoom(...)`.
- In `TurnScheduler.java`:
  - Remove `@Scheduled(fixedDelayString = ...)` and instead wire a `TaskScheduler` (default `ThreadPoolTaskScheduler` created internally or injected) + `@PostConstruct` calling `roomManager.setOnRoomCreatedListener(this::ensureRunning)`.
  - Inside `tick(nowMs)`: run `processRoomPresence` on `presenceIntervalMs` (`1_000ms`) cadence alongside `evictExpiredRooms`, broadcast on state change, run deadline/step checks, and if `roomManager.isEmpty()` after sweep, call `stop()`.
- In `RoomBroadcaster.java`: add `USER_ERROR_QUEUE = "/queue/errors"` and `broadcastServerRestarting(Collection<GameSession>)` sending `ApiErrorResponse.of(503, "SERVER_RESTARTING", ...)` to `session.allViewerPrincipals()`.
- Create `ServerShutdownNotifier.java` implementing `SmartLifecycle`.

- [ ] **Step 4: Run backend suite including `StompMultiRoomIntegrationTest`**

Run: `.\gradlew.bat test --tests "com.hexscript.room.*" --tests "com.hexscript.api.StompMultiRoomIntegrationTest" --no-daemon`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/main/java/com/hexscript/room/ apps/server/src/main/resources/application.properties apps/server/src/test/java/com/hexscript/room/
git commit -m "feat(server): make TurnScheduler on-demand and add graceful shutdown notification"
```

---

### Task 4: Per-IP Token-Bucket Rate Limiting (`RateLimitFilter`)

**Files:**
- Create: `apps/server/src/main/java/com/hexscript/config/RateLimitFilter.java`
- Modify: `apps/server/src/main/resources/application.properties`
- Create: `apps/server/src/test/java/com/hexscript/config/RateLimitFilterTest.java`

**Interfaces:**
- Produces: `RateLimitFilter extends OncePerRequestFilter` ordered at `Ordered.LOWEST_PRECEDENCE - 10` (runs *after* Spring `CorsFilter` so `429` replies include CORS headers), configurable via `hexscript.rate-limit.enabled=${HEXSCRIPT_RATE_LIMIT_ENABLED:true}`.

- [ ] **Step 1: Write failing unit tests for `RateLimitFilter`**

In `RateLimitFilterTest.java`:
1. `allowsUpToLimitThenReturns429JsonForPostRooms`: send 5 `POST /api/rooms` from `X-Forwarded-For: 203.0.113.10, 10.0.0.1` → `200/201` (pass filter); 6th request → `429`, JSON body has `status == 429`, `error == "TOO_MANY_REQUESTS"`.
2. `isolatesClientsByForwardedIpAndExemptsHealth`: 6th request from `198.51.100.2` passes; `GET /api/health` is never blocked even after 100 calls.
3. `validatesPerIpLimitsForJoinSpectateAndValidate`: test `12/min` cap on `/api/rooms/ABC123/join` and `/api/rooms/ABC123/spectate`, `60/min` cap on `/api/plans/validate`.
4. `disabledFilterPassesAllRequests`: when `enabled = false`, filter allows requests through.

- [ ] **Step 2: Run test to verify failure**

Run: `.\gradlew.bat test --tests "com.hexscript.config.RateLimitFilterTest" --no-daemon`
Expected: FAIL.

- [ ] **Step 3: Implement `RateLimitFilter` and `application.properties` toggle**

- Implement `RateLimitFilter` with `ConcurrentHashMap<String, Bucket>` keyed by `clientIp + ":" + bucketKey`, capped at `2_000` entries with stale eviction, using injected `Clock` for deterministic testing and `ObjectMapper` (or explicit JSON serialization matching `ApiErrorResponse`).
- Add `hexscript.rate-limit.enabled=${HEXSCRIPT_RATE_LIMIT_ENABLED:true}` to `application.properties`.

- [ ] **Step 4: Run tests to verify pass**

Run: `.\gradlew.bat test --no-daemon` (in `apps/server`)
Expected: Full backend suite PASSES.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/main/java/com/hexscript/config/RateLimitFilter.java apps/server/src/main/resources/application.properties apps/server/src/test/java/com/hexscript/config/RateLimitFilterTest.java
git commit -m "feat(server): add per-IP token-bucket RateLimitFilter for single-instance protection"
```

---

### Task 5: Frontend Wire Contracts, Wake-up in `connectRoom`, Fatal Error Stop-Retry & STOMP Backoff

**Files:**
- Modify: `apps/web/src/types/hexscript.ts`
- Modify: `apps/web/src/lib/api.ts`
- Modify: `apps/web/src/lib/stompClient.ts`
- Modify: `apps/web/src/stores/gameStore.ts`
- Modify: `apps/web/src/lib/__tests__/api.test.ts`
- Create: `apps/web/src/lib/__tests__/stompClient.test.ts`
- Modify: `apps/web/src/stores/__tests__/gameStore.test.ts`

**Interfaces:**
- Consumes:
  - Backend DTO fields `connected`, `disconnectDeadlineEpochMs`, `forfeitedByDisconnect`, `canContinueVsBot`, `evictionDeadlineEpochMs`, `evictionReason`, and `POST /api/rooms/{roomId}/continue-bot`.
  - `executeWithServerWakeup` from `apps/web/src/lib/wakeup.ts`.
- Produces:
  - `api.continueVsBot(roomId: string, seatToken: string, request?: BotFillRequest, signal?: AbortSignal) -> Promise<RoomViewResponse>`
  - `StompConnectionOptions.maxReconnectAttempts?: number` (default `5`), `StompTransport.reconnect() -> void`
  - `GameStoreState`: `wakingUp: boolean`, `wakeElapsedMs: number`, `fatalSessionError: boolean`; `GameStoreActions`: `reconnectRoom() -> void`, `cancelWakeup() -> void`
  - `isFatalRoomErrorCode(code?: string) -> boolean` (`ROOM_NOT_FOUND`, `ACCESS_DENIED`, `SERVER_RESTARTING`)

- [ ] **Step 1: Write failing tests for `api.continueVsBot`, STOMP backoff/max-retries, and `gameStore` wake-up + stop-retry**

- In `api.test.ts`: test `continueVsBot` sends `POST /api/rooms/{roomId}/continue-bot` with `X-Seat-Token` and `{ botDifficulty }`.
- In `stompClient.test.ts`: mock `@stomp/stompjs` `Client` and fake timers; verify `reconnectDelay` escalates `2000 -> 4000 -> 8000 -> 15000 -> 15000` and after 5 failed reconnect attempts stops reconnecting (`client.deactivate()`) and emits `status === "error"`.
- In `gameStore.test.ts`:
  1. `connectRoomWakesSleepingServerBeforeActivatingStomp`: verify `getRoom` runs through `executeWithServerWakeup` (triggering `wakingUp = true` on slow/wakeable error), and `transport.activate()` is ONLY called after `getRoom` resolves.
  2. `connectRoomDoesNotActivateStompOn404Or403`: mock `getRoom` rejecting with `HexScriptApiError(..., 404, "ROOM_NOT_FOUND")` → assert `transport.activate()` is NEVER called, `connectionStatus === "error"`, `fatalSessionError === true`.
  3. `activeStompDeactivatesImmediatelyOnFatalErrorPayload`: receive `SERVER_RESTARTING` or `ROOM_NOT_FOUND` in `onErrorPayload` or `onStompError` → assert `transport.deactivate()` is called immediately and `connectionStatus === "error"`.
  4. `applyRoomDeltaPreservesAndUpdatesEvictionAndContinueBotFlags`: verify `DELTA` merges `forfeitedByDisconnect`, `canContinueVsBot`, `evictionDeadlineEpochMs`, `evictionReason`.

- [ ] **Step 2: Run frontend tests to verify failure**

Run: `npm run test:run -- src/lib/__tests__/api.test.ts src/lib/__tests__/stompClient.test.ts src/stores/__tests__/gameStore.test.ts` (in `apps/web`)
Expected: FAIL.

- [ ] **Step 3: Implement TypeScript types, `api.continueVsBot`, `stompClient` backoff/max-retries, and `gameStore` resilience**

- Update `hexscript.ts`: add optional/required fields on `PlayerSummaryView`, `RoomSummaryItem`, `RoomViewResponse`, `RoomDeltaMessage`.
- Update `api.ts`: add `continueVsBot`.
- Update `stompClient.ts`: implement progressive reconnect delay (`[2000, 4000, 8000, 15000, 15000]`) in `beforeConnect` / `onWebSocketClose` up to `maxReconnectAttempts` (default `5`), then deactivate & emit `"error"` (`"Disconnected after multiple retries"`). Expose `reconnect()` to reset attempt counter and reactivate.
- Update `gameStore.ts`:
  - Inject `wakeup` dependency in `GameStoreDeps` (defaulting to `executeWithServerWakeup`) for clean deterministic testing.
  - Run `wakeup(() => api.getRoom(...))` in `connectRoom()` before `transport.activate()`; expose `wakingUp`, `wakeElapsedMs`, `fatalSessionError`, `cancelWakeup`, `reconnectRoom`.
  - Deactivate active transport immediately when receiving `ROOM_NOT_FOUND`, `ACCESS_DENIED`, or `SERVER_RESTARTING`.

- [ ] **Step 4: Run frontend unit tests to verify pass**

Run: `npm run test:run -- src/lib/__tests__/api.test.ts src/lib/__tests__/stompClient.test.ts src/stores/__tests__/gameStore.test.ts` (in `apps/web`)
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/types/hexscript.ts apps/web/src/lib/api.ts apps/web/src/lib/stompClient.ts apps/web/src/stores/gameStore.ts apps/web/src/lib/__tests__/ apps/web/src/stores/__tests__/
git commit -m "feat(web): add /play wake-up hydration, fatal stop-retry, STOMP backoff, and Phase 6 types"
```

---

### Task 6: Frontend Countdown UI (`PlayerHudCards`, `MatchHeader`, `RoomBrowser`), Approach 3 `GameOverOverlay`, & `PlayWorkspace` Recovery

**Files:**
- Modify: `apps/web/src/components/game/PlayerHudCards.tsx`
- Modify: `apps/web/src/components/game/MatchHeader.tsx`
- Modify: `apps/web/src/components/lobby/RoomBrowser.tsx`
- Modify: `apps/web/src/components/game/RoomOverlays.tsx`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Modify: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`
- Modify: `apps/web/src/components/lobby/__tests__/RoomBrowser.test.tsx`

**Interfaces:**
- Consumes:
  - `useGameStore` (`wakingUp`, `wakeElapsedMs`, `fatalSessionError`, `cancelWakeup`, `reconnectRoom`), `api.continueVsBot`
  - `ServerWakeupOverlay` from `apps/web/src/components/lobby/ServerWakeupOverlay.tsx`
- Produces:
  - Client-ticked (`1000ms`) countdown helpers formatting remaining seconds (`"45s"`, `"1m 20s"`) without re-rendering when `deadline == null`.
  - `GameOverOverlay` props: `forfeitedByDisconnect?: boolean`, `canContinueVsBot?: boolean`, `continuingVsBot?: boolean`, `onContinueVsBot?: (difficulty: BotDifficulty) => void`, `evictionDeadlineEpochMs?: number | null`.

- [ ] **Step 1: Write failing component tests for countdown badges, Approach 3 UI, and stale spectator recovery**

- In `RoomBrowser.test.tsx`: render room items with `evictionDeadlineEpochMs` (`GAME_OVER`, `ABANDONED`, and `IDLE`) → assert countdown badge (`Closes in ...`) is displayed.
- In `PlayWorkspace.test.tsx`:
  1. `rendersOpponentDisconnectForfeitCountdownInHudAndClosingCountdownInHeader`: render active room where Seat 1 has `connected: false, disconnectDeadlineEpochMs: now + 45_000` and `evictionDeadlineEpochMs: now + 50_000, evictionReason: "ABANDONED"` → assert HUD shows `"Disconnected · Forfeit in"` and header shows `"Closes in"`.
  2. `rendersForfeitVictoryWithContinueVsBotAndHidesRematch`: render `GAME_OVER` room with `forfeitedByDisconnect: true, canContinueVsBot: true, winnerSeat: 0` → assert `"Victory by Forfeit"` heading, **no** `Rematch` button, **"Continue vs Bot"** button visible and clicking it calls `continueVsBot(roomId, token, { botDifficulty })` and updates store snapshot.
  3. `clearsStaleSpectatorSessionAndShowsJoinGateOn403`: seed `localStorage` with spectator session (`seatIndex: -1`), have store enter `fatalSessionError: true` with `ROOM_NOT_FOUND` or `ACCESS_DENIED` (`ROOM_NOT_FOUND` on closed room vs `ACCESS_DENIED` on expired spectator token) → assert stale spectator session is cleared cleanly on `ACCESS_DENIED` so `JoinRoomGate` renders.
  4. `rendersWakeupOverlayWhileConnectingOnColdStart`: store state `wakingUp: true, wakeElapsedMs: 5000` → assert `ServerWakeupOverlay` renders with cancel button wired to `cancelWakeup`.

- [ ] **Step 2: Run component tests to verify failure**

Run: `npm run test:run -- src/components/game/__tests__/PlayWorkspace.test.tsx src/components/lobby/__tests__/RoomBrowser.test.tsx` (in `apps/web`)
Expected: FAIL.

- [ ] **Step 3: Implement countdown UIs, `GameOverOverlay` Continue-vs-Bot, and `PlayWorkspace` wake-up/recovery**

- Update `PlayerHudCards.tsx`: add 1s timer when any joined human seat has `!player.connected && player.disconnectDeadlineEpochMs !== null`; render `Disconnected · Forfeit in Xs` (or `Disconnected` in `GAME_OVER`).
- Update `MatchHeader.tsx`: accept `evictionDeadlineEpochMs`, `evictionReason`, and `onReconnect`; render compact `"Closes in Xs"` badge when `ABANDONED`, `GAME_OVER`, or `IDLE` with `< 120s` remaining; show `"Reconnect"` button when `connectionStatus === "error"` (and not fatal).
- Update `RoomBrowser.tsx`: render room eviction countdown pill (`Closes in Xs` / `Idle Xm`) with 1s client tick when rooms are shown.
- Update `RoomOverlays.tsx` (`GameOverOverlay`): show `"Victory by Forfeit — Opponent Disconnected"` when `forfeitedByDisconnect`, hide `Rematch`, show `"Continue vs Bot"` + `BotDifficulty` select when `canContinueVsBot`, and show `Closes in Xs` timer.
- Update `PlayWorkspace.tsx`: render `ServerWakeupOverlay` when `wakingUp`, wire `handleContinueVsBot`, auto-clear expired spectator session (`seatIndex === -1` + `ACCESS_DENIED`) to return cleanly to `JoinRoomGate`, and provide `"Reconnect"` / `"Back to Lobby"` / `"Clear Local Seat & Rejoin"` controls when `connectionStatus === "error"`.

- [ ] **Step 4: Run component tests to verify pass**

Run: `npm run test:run -- src/components/game/__tests__/PlayWorkspace.test.tsx src/components/lobby/__tests__/RoomBrowser.test.tsx` (in `apps/web`)
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/
git commit -m "feat(web): add disconnect/room countdown UI, Continue-vs-Bot overlay, and /play wake-up recovery"
```

---

### Task 7: Cloud Run Single-Instance Manifest, Documentation & Full Verification Gates

**Files:**
- Create: `deploy/cloudrun-service.yaml`
- Modify: `docs/deployment.md`

**Interfaces:**
- Produces: Ready-to-apply Knative/Cloud Run service template (`maxScale: "1"`, `minScale: "0"`, `timeoutSeconds: 3600`, `memory: "1Gi"`, `cpu: "1"`, `startupProbe` on `/api/health`) and updated environment variable reference in `docs/deployment.md`.

- [ ] **Step 1: Create `deploy/cloudrun-service.yaml` and update `docs/deployment.md`**

- Write `deploy/cloudrun-service.yaml` with `autoscaling.knative.dev/maxScale: "1"`, `autoscaling.knative.dev/minScale: "0"`, `timeoutSeconds: 3600`, `containerPort: 8080`, `memory: 1Gi`, `cpu: 1`, `startupProbe` HTTP GET `/api/health`, and placeholders for `IMAGE_URL` and `CORS_ALLOWED_ORIGINS`.
- Update `docs/deployment.md` adding **Option D: Google Cloud Run (Single-Instance Serverless Container)** and documenting `HEXSCRIPT_PLAYER_DISCONNECT_GRACE_MS`, `HEXSCRIPT_SPECTATOR_GRACE_MS`, `HEXSCRIPT_ABANDONED_ROOM_GRACE_MS`, `HEXSCRIPT_RATE_LIMIT_ENABLED`.

- [ ] **Step 2: Run full Backend quality gate**

Run (in `apps/server`): `.\gradlew.bat clean test bootJar --no-daemon`
Expected: `BUILD SUCCESSFUL` with all JUnit 5 + STOMP tests passing and executable JAR built.

- [ ] **Step 3: Run full Frontend quality gates**

Run (in `apps/web`):
- `npm run lint`
- `npm run typecheck`
- `npm run test:run`
- `npm run build`
Expected: Zero ESLint/TypeScript errors, all Vitest suites pass, Next.js standalone build succeeds.

- [ ] **Step 4: Commit**

```bash
git add deploy/cloudrun-service.yaml docs/deployment.md
git commit -m "docs(deploy): add single-instance Cloud Run manifest and resilience configuration guide"
```
