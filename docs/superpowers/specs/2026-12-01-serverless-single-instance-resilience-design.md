# Serverless Single-Instance Resilience, Presence Countdowns & Disconnect Handling Design

**Date:** 2026-12-01  
**Status:** Approved  
**Target Architecture:** Split Deployment — Frontend (`apps/web` on Vercel) + Backend (`apps/server` on Single-Instance Serverless Container, `max-instances = 1`, e.g., Google Cloud Run / Render Free / Fly.io)

---

## 1. Intent & Why

HexScript holds authoritative room state (`RoomManager.sessions`, `RoomManager.seatTokens`) and WebSocket delta baselines (`RoomBroadcaster.lastSnapshotsByPrincipal`) in JVM memory. Deploying `apps/server` as a **1-instance Serverless Container** avoids external database/broker costs and preserves low-latency in-memory gameplay, **but** exposes several operational gaps in the current codebase:

1. Direct room entry or page refresh on `/play/[roomId]` bypasses `executeWithServerWakeup` and loops STOMP reconnects indefinitely if the container restarted or evicted the room (`404`/`403`).
2. `TurnScheduler` polls every `100ms` continuously even when `roomManager.isEmpty()`, wasting CPU and interfering with container idle behavior.
3. There is no WebSocket presence tracking (`SessionConnectedEvent` / `SessionDisconnectEvent`):
   - Disconnected **Spectators** leak their token inside `GameSession.spectatorTokens` (capping at `MAX_SPECTATORS_PER_ROOM = 6`) and force `RoomBroadcaster` to keep projecting/sending ticks every `100ms`.
   - Disconnected **Players** leave rooms stuck for `10m` (`idle-ttl-ms`) with no countdown visible to the opponent or Room Browser, and no clear resolution when an opponent abandons a `2P Online` match.
4. No graceful `SIGTERM` shutdown notification, no IP rate limiting on room/validation endpoints, and no explicit Cloud Run single-instance deployment manifest.

This design hardens HexScript specifically for **1-instance Serverless Container** operation while completing the UX for player disconnect countdowns, abandoned room countdowns, immediate/short-grace spectator cleanup, and **Approach 3 (`GAME_OVER` Forfeit Victory + Continue vs Bot)**.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **WebSocket Presence Tracking & Differentiated Cleanup:**
  - **Spectators:** Explicit leave (`DELETE /api/rooms/{roomId}/spectate`) removes immediately (`0s`). Unexpected WebSocket disconnect (`SessionDisconnectEvent`) grants a **silent `10s` backend grace window** (covering page refresh `F5` / brief Wi-Fi drops without showing UI countdown clutter), then purges the spectator token and `RoomBroadcaster` baseline automatically.
  - **Players:** WebSocket disconnect starts a visible **`60s` countdown** on that seat (`PlayerHudCards` + banner). Reconnecting before `0s` cancels the countdown seamlessly.
  - **Abandoned Rooms:** When **all human seats in a room are disconnected** (e.g., `LOBBY` host left, `ONE_PLAYER_BOT` human left, or both humans in `TWO_PLAYER_ONLINE` disconnected), start/maintain a **`60s` abandoned-room countdown** (sharing the `60s` grace clock from the last human disconnect) and evict the room when it hits `0s`. Also expose `evictionDeadlineEpochMs` + `evictionReason` for `GAME_OVER` (`60s`) and `idle-ttl` (`600s`) so `RoomBrowser` and `MatchHeader` can display clear countdowns.
- **Approach 3 Opponent Disconnect Resolution (`TWO_PLAYER_ONLINE`):**
  - If Seat A remains disconnected past the `60s` countdown while Seat B is still connected in an active phase (`INIT_PLANNING`, `REVISION`, `EXECUTING`), Seat A **forfeits**: Seat A's token is revoked, Seat B wins (`phase = GAME_OVER`, `winnerSeat = B`, `postMatchStats` + `revealedPlans` available), and `GameOverOverlay` disables **Rematch** while offering **"Continue vs Bot"** (`POST /api/rooms/{roomId}/continue-bot`) to resume the match from the exact board/economy/turn state against a Bot.
- **On-Demand `TurnScheduler`:** Start/keep scheduler ticks active only while `!roomManager.isEmpty()`; stop scheduling immediately when empty so idle containers consume zero background CPU.
- **Cold-Start & Reconnect Resilience on `/play/[roomId]`:** Route `connectRoom()` initial hydration through `executeWithServerWakeup`, immediately stop STOMP retries on fatal `404`/`403`/`SERVER_RESTARTING`, and add exponential backoff + max retry limit in `stompClient.ts`.
- **Graceful Shutdown & Single-Instance Protection:** Enable Spring Boot graceful shutdown (`8s` phase timeout), broadcast `SERVER_RESTARTING` over `/user/queue/errors` on `@PreDestroy`, and add lightweight per-IP token-bucket rate limiting on `POST /api/rooms`, `POST /api/rooms/{roomId}/spectate`, and `POST /api/plans/validate`.

### Non-Goals
- Multi-instance horizontal scaling, sticky-session load balancers, Redis, or persistent SQL storage (matches remain ephemeral across container restarts).
- Changing the HexScript language grammar or `HEXSCRIPT_MAX_ROOMS=3` default capacity.

### Anti-Goals
- **Endless STOMP Reconnect Loops on Dead Rooms:** Client must never keep retrying `/ws` every 2.5s after receiving `ROOM_NOT_FOUND`, `ACCESS_DENIED`, or `SERVER_RESTARTING`.
- **Background Polling Waking Sleeping Containers:** Consistent with Phase 5, passive Lobby polling and background client timers must never wake a sleeping container.
- **Unfair Script Peek via Bot Takeover:** Because `GAME_OVER` reveals the forfeited human's script (`revealedPlans`), clicking "Continue vs Bot" must assign a fresh `BotPlanLibrary` script for the Bot seat and clear `revealedPlans` (`null`), never copying the disconnected human's private plan onto the Bot.

---

## 3. Approaches Considered

### Opponent Disconnect Resolution (`TWO_PLAYER_ONLINE`)
1. **Forfeit Victory Only (`GAME_OVER`):** Simple and fair, but wastes the remaining player's time investment if the opponent dropped mid-match.
2. **Auto-Convert to Bot Takeover Immediately (`ONE_PLAYER_BOT`):** Keeps the match alive automatically, but denies the remaining player a clean recorded victory/stats/script reveal and forces server CPU to run a Bot match even if the remaining player wanted to leave.
3. **Forfeit Victory (`GAME_OVER`) + Optional "Continue vs Bot" (`Chosen`):** Gives immediate closure (`Victory by Forfeit`, stats, revealed opponent script, `60s` room close timer) while letting the remaining player explicitly opt into resuming the exact board state against a Bot via `POST /api/rooms/{roomId}/continue-bot`.

### Spectator Disconnect Cleanup
1. **Immediate `0s` Removal on WS Disconnect:** Frees slots instantly, but breaks normal `F5` browser refreshes and brief mobile handoffs.
2. **Silent `10s` Backend Grace Window + Immediate `0s` on Explicit Leave (`Chosen`):** Survives `F5` refresh using the saved `spectatorToken` in `localStorage` without UI countdown clutter, while still reclaiming leaked tabs within 10s.

---

## 4. Detailed Architecture & Design

### 4.1 WebSocket Presence Tracking (`WebSocketPresenceListener` + `RoomManager` + `GameSession`)
- **Session Registry:**
  - `SeatTokenChannelInterceptor` continues attaching `SeatPrincipal(roomId, seatIndex, seatToken)` as the STOMP `Principal` on `CONNECT`.
  - Add a Spring `@Component` (`WebSocketPresenceListener`) listening to:
    - `SessionConnectedEvent` (or `SessionSubscribeEvent` after user subscribes to `/user/queue/state`): extracts `SeatPrincipal` from `StompHeaderAccessor.getUser()`, tracks active `wsSessionId -> seatToken` (supporting multiple tabs briefly if a refresh overlaps—only mark seat/spectator disconnected when active `wsSessionCount` for that `seatToken` reaches `0`!).
    - `SessionDisconnectEvent`: decrements `wsSessionCount` for that `seatToken`; when `0`, calls `roomManager.onSeatDisconnected(seatToken, nowMs)` (and `roomManager.onSeatConnected(seatToken, nowMs)` on connect).
- **Important Refresh Overlap Safety:** Track active WebSocket session IDs per `seatToken` (`Set<String>`). When a user refreshes a tab, the new WS `CONNECT` may arrive slightly before or after the old WS `DISCONNECT`; tracking `sessionIds` prevents the delayed `DISCONNECT` of the old socket from falsely marking the refreshed session as disconnected.

### 4.2 Spectator Lifecycle (`0s` Explicit Leave / `10s` Silent Disconnect Grace)
- `GameSession` tracks `Map<String, SpectatorEntry>` where `SpectatorEntry` holds `(String displayName, boolean connected, Long disconnectDeadlineEpochMs)`.
- Explicit `DELETE /api/rooms/{roomId}/spectate`: removes spectator immediately (`0s`), clears `seatTokens` and `RoomBroadcaster.clearPrincipalBaseline(token)`, broadcasts updated `spectatorCount`.
- WS disconnect (last WS session for `spectatorToken` closes): marks `connected = false`, sets `disconnectDeadlineEpochMs = nowMs + spectatorGraceMs` (`hexscript.scheduler.spectator-grace-ms=10000`, default `10_000L`).
- WS reconnect within 10s: resets `connected = true`, `disconnectDeadlineEpochMs = null`.
- `TurnScheduler` sweep (every `1s`–`5s`, or during tick): calls `session.purgeExpiredSpectators(nowMs)` which returns removed `spectatorToken`s; `RoomManager` removes them from `seatTokens`, `RoomBroadcaster.clearPrincipalBaseline(token)` cleans baseline memory, and if any were removed, `broadcaster.broadcastRoomState(session)` updates `spectatorCount`. No countdown badge is rendered in the UI for spectators.

### 4.3 Player Disconnect Countdown (`60s`), Abandoned Room Countdown (`60s`), and Approach 3 (`Continue vs Bot`)
- **Configuration (`application.properties`):**
  - `hexscript.scheduler.player-disconnect-grace-ms=${HEXSCRIPT_PLAYER_DISCONNECT_GRACE_MS:60000}`
  - `hexscript.scheduler.spectator-grace-ms=${HEXSCRIPT_SPECTATOR_GRACE_MS:10000}`
  - `hexscript.scheduler.abandoned-room-grace-ms=${HEXSCRIPT_ABANDONED_ROOM_GRACE_MS:60000}`
  - Keep `hexscript.scheduler.idle-ttl-ms=600000` and `hexscript.scheduler.finished-ttl-ms=60000`.
- **Per-Seat Presence Fields (`PlayerSeat` & `PlayerSummaryView`):**
  - `PlayerSeat` tracks `boolean connected` and `Long disconnectDeadlineEpochMs`:
    - Starts `connected = true`, `disconnectDeadlineEpochMs = null` on `createRoom`/`joinRoom` (REST grace while the browser navigates to `/play/[roomId]` and opens `/ws`). This avoids flashing `"Disconnected · Forfeit in 60s"` during page transitions or cold-start wake-up, and preserves existing `10m` `idle-ttl-ms` behavior for REST-only rooms that never connect over WebSocket.
    - Arming `60s` disconnect/abandoned countdowns happens when an active WebSocket disconnects (`SessionDisconnectEvent`, once `wsSessionCount` for that `seatToken` drops to `0`). When the seat reconnects over `/ws`, `connected` resets to `true` and `disconnectDeadlineEpochMs` clears to `null`.
  - `PlayerSummaryView` adds:
    - `boolean connected` (bots always `true`)
    - `Long disconnectDeadlineEpochMs` (`null` when connected or bot; non-null UTC epoch ms while counting down to forfeit/close)
- **Match & Eviction State Transitions (`GameSession.checkDisconnectsAndTimeouts(nowMs)`):**
  Let's evaluate in order under `session.lock`:
  1. **Active Human Count:** count joined non-bot seats where `seat.connected == true` (plus check if `nowMs` exceeded `seat.disconnectDeadlineEpochMs`).
  2. **All Humans Disconnected (`LOBBY`, `ONE_PLAYER_BOT`, `TWO_PLAYER_ONLINE`, `GAME_OVER`):**
     - `GameSession` tracks `Long abandonedDeadlineEpochMs`.
     - Whenever all joined human seats have `connected == false`, set `abandonedDeadlineEpochMs` (if not already set) to `nowMs + abandonedRoomGraceMs` (or `max` of `60s` from last human disconnect; capped by `finishedEpochMs + finishedTtlMs` if in `GAME_OVER`).
     - If any human reconnects, reset `abandonedDeadlineEpochMs = null`.
     - `isEvictable(...)` returns `true` if `abandonedDeadlineEpochMs != null && nowMs >= abandonedDeadlineEpochMs` (in addition to `GAME_OVER` `finishedTtlMs` and `idleTtlMs`).
  3. **One Human Disconnected, One Human Connected in `TWO_PLAYER_ONLINE` (Active Phases: `INIT_PLANNING`, `REVISION`, `EXECUTING`):**
     - Note: Pause/freeze or let turn timer continue? **Keep existing turn/execution rules running normally**, while Seat A counts down `disconnectDeadlineEpochMs` (`60s`).
     - When `nowMs >= seatA.disconnectDeadlineEpochMs` while Seat B is still `connected`:
       - **Forfeit Transition:**
         - Record `preForfeitPhase = this.phase` and `forfeitedSeat = seatA.seatIndex()`.
         - Clear `seatA` active executor & mark `seatA` forfeited (`forfeitedByDisconnect = true`, `forfeitWinnerSeat = seatB.seatIndex()`).
         - Return revoked `seatA.seatToken()` so `RoomManager` removes it from `seatTokens` and `RoomBroadcaster.clearPrincipalBaseline(token)`.
         - Append `TurnEvent.publicEvent(..., DEFEAT, "<SeatA name> disconnected and forfeited")` + `TurnEvent.publicEvent(..., VICTORY, "<SeatB name> won by forfeit")`.
         - Transition to `phase = TurnPhase.GAME_OVER`, `phaseDeadlineEpochMs = null`, `finishedEpochMs = nowMs`, `stateSeq++`.
  4. **If already in `GAME_OVER` and one human disconnects:**
     - No forfeit change (`winnerSeat` already set). Update `seat.connected = false` (no `disconnectDeadlineEpochMs` needed for forfeit, just show `Disconnected` badge on HUD; room continues its `60s` `finishedTtlMs` countdown unless the second player also leaves/disconnects).
- **Approach 3: `POST /api/rooms/{roomId}/continue-bot`:**
  - Request body (optional): `{ "botDifficulty": "EASY" | "NORMAL" | "HARD" | "EXPERT" }` (defaults to `NORMAL`).
  - Authorization: `X-Seat-Token` must belong to the remaining joined human seat (`seatIndex == forfeitWinnerSeat`).
  - Preconditions (`409 ILLEGAL_ROOM_STATE` otherwise): `mode == TWO_PLAYER_ONLINE`, `phase == GAME_OVER`, `forfeitedByDisconnect == true`.
  - Under `session.lock`:
    - Replace `seats[forfeitedSeat]` with `PlayerSeat.bot(forfeitedSeat, resolvedDifficulty)` (using `BotPlanLibrary`, fresh `variables`, `autoPlay = true`, `submittedInitialPlan = true`).
    - Clear `forfeitedByDisconnect = false`, `forfeitWinnerSeat = null`, `forfeitedSeat = null`, `finishedEpochMs = null`, `abandonedDeadlineEpochMs = null`.
    - Set `mode = GameMode.ONE_PLAYER_BOT`, `allowSpectators = true`.
    - Resume match from `preForfeitPhase`:
      - If `preForfeitPhase == INIT_PLANNING`: if remaining human already submitted initial plan, call `beginFirstTurnLocked(nowMs)`; else remain in `INIT_PLANNING` with fresh deadline (`config.initPlanSeconds()`).
      - Else (`REVISION` or `EXECUTING`): if `engine.activeSeatIndex() == botSeat`, call `startExecutingActiveSeatLocked(nowMs)`; else if `preForfeitPhase == EXECUTING && remainingSeat.activeExecutor() != null`, restore `phase = EXECUTING`; else call `enterActiveSeatPhaseLocked(nowMs)`.
    - Touch `lastActivityEpochMs = nowMs`, `ownerLastActivityEpochMs = nowMs`, increment `stateSeq++`.
  - Controller calls `broadcaster.clearRoomBaselines(roomId)` and `broadcaster.broadcastRoomState(session)` and returns `RoomViewResponse` (`200 OK`).
- **DTO & Frontend Countdown Display:**
  - `RoomViewResponse` and `RoomDeltaMessage` add:
    - `boolean forfeitedByDisconnect`
    - `boolean canContinueVsBot` (true only when `phase == GAME_OVER && forfeitedByDisconnect && viewerSeat == winnerSeat`)
    - `Long evictionDeadlineEpochMs` (earliest active room eviction timestamp: `abandonedDeadlineEpochMs`, `finishedEpochMs + finishedTtlMs`, or `ownerLastActivityEpochMs + idleTtlMs`)
    - `String evictionReason` (`"ABANDONED"` | `"GAME_OVER"` | `"IDLE"` | `null`)
  - `RoomSummaryItem` adds:
    - `Long evictionDeadlineEpochMs`
    - `String evictionReason`
  - **UI Additions:**
    - `PlayerHudCards`: When `!player.bot && player.joined && !player.connected`: show amber/rose badge (`Disconnected · Forfeit in 45s` if `disconnectDeadlineEpochMs != null`, or `Disconnected` if in `GAME_OVER`), ticking smoothly every second on the client using `Date.now()`.
    - `MatchHeader` / Banner: When `evictionDeadlineEpochMs != null` and (`evictionReason == "ABANDONED"` or `evictionReason == "GAME_OVER"` or remaining `< 120s` for `"IDLE"`), show a compact countdown badge (e.g., `Room closes in 54s`).
    - `RoomBrowser` (Lobby): Show each room's remaining countdown (`Closes in 42s` for `GAME_OVER`/`ABANDONED` or `Idle 8m` / `Closes in 1m 20s` when near `IDLE` expiry).
    - `GameOverOverlay`: When `forfeitedByDisconnect`:
      - Header/subtitle explicitly says `"Victory by Forfeit — Opponent Disconnected"`.
      - Hide/disable **"Rematch"** button (cannot rematch a disconnected opponent).
      - When `canContinueVsBot`: show **"Continue vs Bot"** action with difficulty selector (`EASY`/`NORMAL`/`HARD`/`EXPERT`), alongside **"Back to Lobby"** and **"Close Room"** plus the room-closing countdown.

### 4.4 On-Demand `TurnScheduler`
- Replace `@Scheduled(fixedDelayString = "100")` in `TurnScheduler` with Spring `TaskScheduler` (`ConcurrentTaskScheduler` or `ThreadPoolTaskScheduler` pool size `1` with virtual/daemon thread).
- Expose `turnScheduler.ensureRunning()` (called by `RoomManager` whenever `createRoom` succeeds) and keep a `ScheduledFuture<?>` guarded by a lock/atomic reference.
- Inside `tick(nowMs)`:
  - Run eviction/disconnect/execution checks for active sessions.
  - When `roomManager.isEmpty()` becomes `true` after eviction/close (`closeRoom` also triggers check or scheduler stops on next tick): cancel the `ScheduledFuture<?>` and set it to `null` (`broadcaster.retainActiveRooms(Set.of())`).
  - Keep unit-testability: retain package-private/public `tick(long nowMs)` method so existing `TurnSchedulerTest` tests run synchronously without timers!
- Separate `evictionIntervalMs` (`1_000ms` when disconnect/abandoned countdowns are active or `5_000ms` standard) from execution step intervals inside `tick(nowMs)`—actually `1_000ms` eviction/disconnect check is ultra-cheap for `<= 3` rooms (`sessions.size() <= 3`) and ensures `10s`/`60s` countdowns trigger within 1 second of deadline!

### 4.5 Graceful Shutdown (`SIGTERM`) & Client Notification
- In `application.properties`:
  ```properties
  server.shutdown=graceful
  spring.lifecycle.timeout-per-shutdown-phase=8s
  ```
- Add `@PreDestroy` (or `SmartLifecycle` stopping before Tomcat shutdown) on a coordinator component:
  - Stops `TurnScheduler` cleanly.
  - Broadcasts `ApiErrorResponse.of(503, "SERVER_RESTARTING", "Server is restarting or scaling down. Please return to Lobby and start a new match.")` to every connected viewer on `/user/queue/errors` so clients immediately know not to reconnect to a wiped instance.

### 4.6 Per-IP Rate Limiting (`RateLimitFilter`)
- Add a lightweight Servlet `OncePerRequestFilter` (in-memory `ConcurrentHashMap<String, TokenBucket>` with periodic stale-entry pruning, e.g., max 2,000 tracked IPs) reading `X-Forwarded-For` (first IP when behind Vercel/Cloud Run proxy, falling back to `request.getRemoteAddr()`):
  - `POST /api/rooms`: e.g. 5 requests / minute / IP (`429 TOO_MANY_REQUESTS` with `ApiErrorResponse`).
  - `POST /api/rooms/*/join` & `POST /api/rooms/*/spectate`: e.g. 12 requests / minute / IP.
  - `POST /api/plans/validate`: e.g. 60 requests / minute / IP.
  - Exempt `GET /api/health` and `GET /api/rooms` (or generous limit on `GET /api/rooms`, e.g., 60/min) and allow disabling via property `hexscript.rate-limit.enabled=true` (default `true`, can be toggled off in specific integration stress tests if needed).

### 4.7 Frontend Resilience (`gameStore.ts`, `stompClient.ts`, `PlayWorkspace.tsx`)
- **`connectRoom()` in `gameStore.ts`:**
  - Before calling `transport.activate()`, call `executeWithServerWakeup(() => api.getRoom(normalizedRoomId, trimmedToken), { onWakeStart, onWakeProgress, onWakeFinish })` (expose wakeup progress state `wakingUp`, `wakeElapsedMs` in `gameStore` so `PlayWorkspace` renders `ServerWakeupOverlay` when opening `/play/[roomId]` directly on a sleeping container!).
  - Only activate WebSocket `transport.activate()` once `getRoom()` succeeds (or if `getRoom()` fails with a **non-wakeable** error like `404 ROOM_NOT_FOUND` or `403 ACCESS_DENIED`, do **not** call `transport.activate()` at all!).
  - If an active STOMP connection later receives `ROOM_NOT_FOUND`, `ACCESS_DENIED`, or `SERVER_RESTARTING` in `onErrorPayload` or `onStompError`: immediately call `deactivateActiveTransport()`, set `connectionStatus = "error"`, and surface a clear recovery banner/action (`Clear Local Seat & Rejoin` / `Back to Lobby`).
  - For spectators (`activeSession.seatIndex === -1`) whose `10s` disconnect grace expired while refreshing or returning late (`403`/`404` on `getRoom`): `PlayWorkspace` clears the stale spectator session cleanly and shows `JoinRoomGate` (with `Watch as Spectator` pre-focused) or clear `"Room closed"` state.
- **`stompClient.ts` Backoff & Max Retries:**
  - Replace fixed `reconnectDelay: 2500` with progressive backoff using `beforeConnect` / reconnect scheduling (e.g., `2s → 4s → 8s → 15s`, max `5` consecutive failed reconnect attempts after disconnect, then transition to `error` with manual `"Reconnect"` button so closed laptops/idle browsers never spam a dead server).

### 4.8 Deployment Manifest & Documentation
- Add `docs/cloudrun-service.yaml` (or `deploy/cloudrun-service.yaml`) template documenting `maxScale: "1"`, `minScale: "0"`, `timeoutSeconds: 3600`, `memory: "1Gi"`, `cpu: "1"`, and `/api/health` startup probe.
- Update `docs/deployment.md` with Google Cloud Run single-instance instructions and the new env variables (`HEXSCRIPT_PLAYER_DISCONNECT_GRACE_MS`, `HEXSCRIPT_SPECTATOR_GRACE_MS`, `HEXSCRIPT_ABANDONED_ROOM_GRACE_MS`).

---

## 5. What's Left to the Builder

- Exact placement of `RateLimitFilter` unit tests vs integration toggle (`hexscript.rate-limit.enabled`).
- Exact `useEffect` timer interval (`1000ms`) in `PlayerHudCards` / `MatchHeader` / `RoomBrowser` for rendering client-side countdown labels from `disconnectDeadlineEpochMs` and `evictionDeadlineEpochMs`.
- Exact STOMP `onDisconnect` / `beforeConnect` retry counter wiring inside `@stomp/stompjs` `Client` while preserving all existing `stompClient` / `gameStore` unit test mocks.
