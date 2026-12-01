# Phase 5: Rematch, Opponent Script Reveal, Delta WebSocket Sync, Spectator Mode & Social Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the complete Phase 5 multiplayer polish — In-Room Rematch, Post-Match Stats & `GAME_OVER`-only Opponent Script Reveal, monotonic `stateSeq` + `DELTA` WebSocket patches with auto-`/sync` gap recovery, Fog-safe Spectator Mode (`1P vs Bot` open + `2P Online` opt-in), 2P preset Quick Emotes, and visibility/awake-guarded Lobby Auto-Refresh.

**Architecture:** Extend `GameSession`, `RoomManager`, `RoomBroadcaster`, and `SeatTokenChannelInterceptor` so room snapshots and ticks carry monotonic `stateSeq`, `RoomBroadcaster` emits compact `DELTA` patches during `TurnPhase.EXECUTING` while preserving `SNAPSHOT` on connect/phase changes/sync/rematch, and spectators receive an isolated read-only `SeatPrincipal(roomId, -1, token)` enforced at STOMP channel and projection layers. On the frontend, extend `stompClient.ts`, `gameStore.ts`, `storage.ts`, `LobbyClient.tsx`, `RoomBrowser.tsx`, `RoomOverlays.tsx`, `MatchHeader.tsx`, and `PlayWorkspace.tsx` to handle delta merging, rematch/spectate workflows, post-match script inspection, and throttled emotes.

**Tech Stack:** Java 25, Spring Boot 4 (`spring-boot-starter-webmvc`, `spring-boot-starter-websocket`), Gradle 9 / JUnit 5, Next.js 16, React 19, TypeScript, Tailwind CSS v4, Zustand 5, `@stomp/stompjs`, Vitest.

**Spec:** [2026-11-27-phase5-rematch-delta-spectate-design.md](../specs/2026-11-27-phase5-rematch-delta-spectate-design.md)

## Global Constraints

- Preserve existing HexScript grammar in `docs/language-spec.md`; never modify `apps/server/src/test/AllPlanTestFiles/*.txt`.
- Enforce strict privacy & Fog-of-War: opponent/bot `revealedPlans` and `postMatchStats` must remain `null` until `phase == TurnPhase.GAME_OVER` for every viewer including spectators; spectators must have `myPlan == ""`, `myVariables.isEmpty()`, `currentExecutingLine == null`; `TWO_PLAYER_ONLINE` must default `allowSpectators = false`.
- Keep Render Free CPU/sleep friendliness: `RoomBrowser` smart refresh must run ONLY when `hasServerResponded == true` AND `document.visibilityState === "visible"` (no background `executeWithServerWakeup`).
- Credit only **Asst. Prof. Chinawat Isradisaikul** (`261200 OOP Programming`, Chiang Mai University); zero local machine absolute paths in tracked files.
- Work in Windows PowerShell (`;` + `$LASTEXITCODE`, setting `$env:JAVA_HOME` for Gradle) and avoid React ESLint violations (`react-hooks/set-state-in-effect`, `@next/next/no-location-assign-relative-destination`).

## Review Focus

- **Sequence-gap recovery under dropped `DELTA` frames:** When client receives a `DELTA` with `baseSeq !== room.stateSeq`, `gameStore` must discard the patch without partially mutating tiles/events and immediately invoke `syncRoom()` to recover a clean `SNAPSHOT`.
- **Rematch timer eviction race & secret re-isolation:** Calling `POST /api/rooms/{roomId}/rematch` near the 1-minute `GAME_OVER` window must clear `finishedEpochMs`, advance `stateSeq`, reset `revealedPlans`/`postMatchStats` to `null`, preserve human `planSource` drafts while resetting `submittedInitialPlan` to `false` (and `true` for bots), and clear `SeatToken` caches safely without freeing active tokens.
- **Spectator privilege escalation blocking:** Using a `SPECTATOR_SEAT (-1)` token against `/app/rooms/{roomId}/plan`, `/turn/execute`, `/turn/auto-play`, `/playback`, `/emote`, `POST /bot-fill`, `POST /rematch`, or `DELETE /api/rooms/{roomId}` must fail with `403 ACCESS_DENIED`, while joining `/spectate` on a `TWO_PLAYER_ONLINE` room with `allowSpectators = false` must return `403`.
- **Same-message repeated event deduplication in `DELTA`:** Consecutive turns generating identical `TurnEvent` text must be tracked via monotonic event sequence/index (`TurnEventView.seq` / event counter) rather than fragile text-equality matching so no SFX/VFX or log entry is dropped.
- **Background tab Render auto-wake guard:** Idle `/lobby` tabs opened before the server has responded once (`hasServerResponded == false`) or switched to `visibilityState === "hidden"` must never trigger `fetchRooms` polling timers.

---

### Task 1: In-Room Rematch, Per-Match Statistics & `GAME_OVER` Script Reveal (Server)

**Files:**
- Create: `apps/server/src/main/java/com/hexscript/api/dto/PlayerMatchStatsView.java`
- Create: `apps/server/src/main/java/com/hexscript/api/dto/MatchStatsSummary.java`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameEngine.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomViewResponse.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/PlayerSeat.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java`
- Test: `apps/server/src/test/java/com/hexscript/engine/GameEngineTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`

**Interfaces:**
- Produces:
  - `PlayerMatchStatsView(int seatIndex, int shotsFired, long totalDamageDealt, long totalInvested, long totalCollected, int peakOwnedRegions, int peakBudget)`
  - `MatchStatsSummary(List<PlayerMatchStatsView> players)`
  - `GameEngine.ActionMetrics(int shotsFiredDelta, long damageDealtDelta, long investedDelta, long collectedDelta)` + `GameEngine.ActionOutcome.metrics()` (backward-compatible 3-arg constructor delegates `ActionMetrics.ZERO`)
  - `RoomViewResponse` gains `String kind` (`"SNAPSHOT"`), `long stateSeq`, `MatchStatsSummary postMatchStats`, `Map<Integer, String> revealedPlans` (keeping backward-compatible constructors)
  - `GameSession.rematch(int callerSeat, long nowMs)`
  - `RoomManager.rematchRoom(String roomId, String seatToken)`
  - `POST /api/rooms/{roomId}/rematch` -> `200 OK` `RoomViewResponse` (`403` for non-joined/invalid token, `409` if `phase != TurnPhase.GAME_OVER`)

- [ ] **Step 1: Write failing server tests for rematch, stats, and `GAME_OVER` script reveal privacy**

Add test cases covering:
- `GameSessionTest`:
  - During `INIT_PLANNING`, `REVISION`, and `EXECUTING`, `viewForSeat(0).postMatchStats() == null` and `viewForSeat(0).revealedPlans() == null`.
  - When a match finishes (`GAME_OVER`), `postMatchStats` records exact `shotsFired`, `totalDamageDealt`, `totalInvested`, `totalCollected`, `peakOwnedRegions`, and `peakBudget` for both seats, and `revealedPlans` contains both seats' `planSource` strings.
  - Calling `session.rematch(0, laterMs)` when `phase == GAME_OVER` resets `phase` to `INIT_PLANNING`, clears `finishedEpochMs`, resets stats to `0`/initial spawn baseline, preserves Seat 0/1 human `planSource` drafts while resetting `submittedInitialPlan = false` for humans and `true` for bots, and clears `revealedPlans`/`postMatchStats` back to `null`.
  - Calling `session.rematch(...)` while `phase != GAME_OVER` throws `IllegalRoomStateException`.
- `RoomRestControllerTest`:
  - `POST /api/rooms/{roomId}/rematch` returns `200 OK` with `RoomViewResponse` (`phase == INIT_PLANNING`) when `GAME_OVER`, `409` before `GAME_OVER`, and `403` for invalid token.

- [ ] **Step 2: Run targeted tests to verify compilation/assertions fail**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.room.GameSessionTest --tests com.hexscript.api.RoomRestControllerTest --no-daemon`
Expected: FAIL on missing `PlayerMatchStatsView`, `MatchStatsSummary`, `rematch`, and new `RoomViewResponse` accessors.

- [ ] **Step 3: Implement match telemetry, `postMatchStats`/`revealedPlans` projection gating, and `rematch`**

- In `GameEngine`: record `ActionMetrics` on `executeInvest` (`investedDelta = (long) actual`), `executeCollect` (`collectedDelta = amount`), and `executeShoot` (`shotsFiredDelta = 1` when shot executes past fee/budget check; `damageDealtDelta = Math.min(amount, previousOwnerDeposit)` when `target` is owned by an active/existing owner).
- In `GameSession`: swap `private GameEngine engine;` to non-final so `rematch` can replace it cleanly with fresh separated `new GameEngine(config, 2)` under `lock`, keep `private final MatchStatsAccumulator[] matchStats = new MatchStatsAccumulator[2]`, update stats after `startTurn()` and `stepSingleActionLocked`, reset `matchStats`, `eventLog`, `paused = false`, `finishedEpochMs = null`, clear `seat.mutableVariables()`, `seat.setActiveExecutor(null)`, `seat.setLastExecutedLine(null)`, set `seat.setSubmittedInitialPlan(seat.isBot())` (keep human `planSource`), set `phase = TurnPhase.INIT_PLANNING` + fresh deadline, touch `lastActivityEpochMs` and `ownerLastActivityEpochMs`. Note: check `PlayerSeat` visibility for resetting `submittedInitialPlan` cleanly without clearing `planSource`.
- In `RoomViewProjection` & `RoomViewResponse`: populate `postMatchStats` and `revealedPlans` ONLY when `phase == TurnPhase.GAME_OVER`; set `kind = "SNAPSHOT"`.
- In `RoomManager` & `RoomRestController`: add `rematchRoom(String roomId, String seatToken)` -> broadcasts updated room state via `broadcaster.broadcastRoomState(session)` and returns `RoomViewProjection.project(session, auth.principal().seatIndex())`.

- [ ] **Step 4: Run full server test suite to verify green**

Run: `.\apps\server\gradlew.bat -p apps/server test --no-daemon`
Expected: `BUILD SUCCESSFUL`, all existing and new tests pass.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src
git commit -m "feat(server): add in-room rematch, match telemetry stats, and GAME_OVER script reveal"
```

---

### Task 2: Monotonic `stateSeq`, `RoomDeltaMessage` & Delta Broadcaster (Server)

**Files:**
- Create: `apps/server/src/main/java/com/hexscript/api/dto/RoomDeltaMessage.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/TurnEventView.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomViewResponse.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomBroadcaster.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomWebSocketController.java`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomBroadcasterTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/api/StompMultiRoomIntegrationTest.java`

**Interfaces:**
- Consumes: Task 1 DTOs (`MatchStatsSummary`, `RoomViewResponse.stateSeq()`).
- Produces:
  - `TurnEventView` gains `long seq` (keeping backward-compatible 7-arg constructor delegating `seq = 0L`).
  - `RoomDeltaMessage(String kind, String roomId, long stateSeq, long baseSeq, TurnPhase phase, int realTurn, int totalTurn, int activeSeatIndex, Integer winnerSeat, boolean paused, PlaybackSpeed speed, Long phaseDeadlineEpochMs, List<PlayerSummaryView> players, List<TileView> changedTiles, List<TurnEventView> appendedEvents, Map<String, Integer> myVariables, Integer currentExecutingLine, MatchStatsSummary postMatchStats, Map<Integer, String> revealedPlans)` where `kind` is `"DELTA"`.
  - `RoomBroadcaster.broadcastRoomState(GameSession)` sends `RoomDeltaMessage` when a prior baseline for that `principal.getName()` exists, `prev.roomId().equals(next.roomId())`, `next.phase() == TurnPhase.EXECUTING`, and `next.stateSeq() > prev.stateSeq()`, sending full `RoomViewResponse` (`"SNAPSHOT"`) in all other transitions (first send, `/sync`, `LOBBY`/`INIT_PLANNING`/`REVISION`/`GAME_OVER`, or post-rematch reset).
  - `RoomBroadcaster.sendStateToSeat(GameSession, SeatPrincipal)` always forces full `RoomViewResponse` (`"SNAPSHOT"`) and refreshes that principal's baseline cache.
  - `RoomBroadcaster.clearRoomBaselines(String roomId)` called by `RoomManager` on `closeRoom`, `evictExpiredRooms`, and `rematchRoom`.

- [ ] **Step 1: Write failing tests for monotonic `stateSeq`, repeated-event `seq`, and `DELTA` vs `SNAPSHOT` broadcasting**

Write tests in `GameSessionTest` and `RoomBroadcasterTest` (mocking `SimpMessagingTemplate`) asserting:
- Every mutating `GameSession` call (`joinSecondPlayer`, `convertToBot`, `submitPlan`, `executeTurn`, `setAutoPlay`, `setPlayback`, `checkDeadline`, `stepExecutionIfDue`, `rematch`) strictly increments `stateSeq`.
- When two identical events occur in consecutive turns, each receives a strictly increasing `TurnEventView.seq()`.
- `RoomBroadcaster.broadcastRoomState` sends `RoomViewResponse` (`kind = "SNAPSHOT"`) first, then `RoomDeltaMessage` (`kind = "DELTA"`) on `EXECUTING` steps containing `baseSeq == prevSeq`, ONLY changed `TileView` entries (including `2P Online` Fog-of-War radius reveals/re-fogs when a crew moves!), and ONLY `appendedEvents` with `seq > prevMaxEventSeq`.
- `sendStateToSeat` (`/sync` path) always sends full `RoomViewResponse` (`"SNAPSHOT"`).
- Transition to `GAME_OVER` or `REVISION` sends full `SNAPSHOT` (or transition `GAME_OVER` cleanly delivers `postMatchStats` and `revealedPlans`). Let's send full `SNAPSHOT` on phase transitions out of `EXECUTING` (`REVISION`, `GAME_OVER`) and `rematch`, so clients always reconcile completely at turn boundaries!

- [ ] **Step 2: Run targeted tests to verify they fail**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.room.RoomBroadcasterTest --tests com.hexscript.room.GameSessionTest --no-daemon`
Expected: FAIL because `RoomDeltaMessage`, `TurnEventView.seq`, `stateSeq` mutations, and `RoomBroadcaster` diffing are not implemented.

- [ ] **Step 3: Implement `stateSeq`, sequenced events, `RoomDeltaMessage`, and `RoomBroadcaster` diff cache**

- Update `TurnEvent` or wrap events in `GameSession` with monotonic `private long nextEventSeq = 1L;` (`SequencedEvent(long seq, TurnEvent event)`), projecting `TurnEventView(..., seq)` inside `RoomViewProjection`.
- Increment `stateSeq` inside `GameSession` under `lock` on every state-changing operation (and pass `stateSeq` into `RoomViewProjection.projectLocked`).
- Implement `RoomBroadcaster` with `ConcurrentHashMap<String, RoomViewResponse> lastSnapshotsByPrincipal`: compute `RoomDeltaMessage` by diffing `prev.tiles()` vs `next.tiles()` by index (`rows * cols` invariant) and filtering `next.recentEvents()` where `ev.seq() > lastSeenSeq` whenever `next.phase() == TurnPhase.EXECUTING` and `prev != null && prev.stateSeq() < next.stateSeq()` and `next.realTurn() >= prev.realTurn()`. Note: use `@Autowired(required = false)` / null-safe cleanup hook or pass `RoomBroadcaster` / room-cleanup callback cleanly (keep existing `RoomManager` constructors intact with optional listener or `RoomBroadcaster` auto-purging stale entries whose `roomId` isn't in `sessions`!). Auto-evicting stale cache entries when `clearRoomBaselines` is called OR if `prev` has matching `roomId` & `next.phase() == INIT_PLANNING` prevents any memory leak even when `RoomManager` is constructed without Spring!

- [ ] **Step 4: Run full server test suite to verify green**

Run: `.\apps\server\gradlew.bat -p apps/server test --no-daemon`
Expected: `BUILD SUCCESSFUL`, all tests pass including `StompMultiRoomIntegrationTest`.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src
git commit -m "feat(server): add monotonic stateSeq, RoomDeltaMessage diffs, and baseline tracking"
```

---

### Task 3: Fog-Safe Spectator Mode & 2P Quick Emotes (Server)

**Files:**
- Create: `apps/server/src/main/java/com/hexscript/api/dto/SpectateRoomRequest.java`
- Create: `apps/server/src/main/java/com/hexscript/api/dto/SpectateRoomResponse.java`
- Create: `apps/server/src/main/java/com/hexscript/room/EmoteType.java`
- Create: `apps/server/src/main/java/com/hexscript/api/dto/EmoteRequest.java`
- Create: `apps/server/src/main/java/com/hexscript/api/dto/EmoteEvent.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/CreateRoomRequest.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomSummaryItem.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomViewResponse.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/SeatPrincipal.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomBroadcaster.java`
- Modify: `apps/server/src/main/java/com/hexscript/config/SeatTokenChannelInterceptor.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomWebSocketController.java`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomViewProjectionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/config/SeatTokenChannelInterceptorTest.java`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomWebSocketControllerTest.java`
- Test: `apps/server/src/test/java/com/hexscript/api/StompMultiRoomIntegrationTest.java`

**Interfaces:**
- Consumes: Task 1 & Task 2 `RoomViewResponse`, `RoomBroadcaster`, `GameSession`, `RoomManager`.
- Produces:
  - `SeatPrincipal.SPECTATOR_SEAT = -1` and `SeatPrincipal.isSpectator()` helper (`seatIndex == SPECTATOR_SEAT`).
  - `CreateRoomRequest` gains `Boolean allowSpectators` (`resolvedAllowSpectators()` is `true` for `ONE_PLAYER_BOT`, else `Boolean.TRUE.equals(allowSpectators)`).
  - `RoomSummaryItem` & `RoomViewResponse` gain `boolean allowSpectators` and `int spectatorCount`.
  - `POST /api/rooms/{roomId}/spectate` (`SpectateRoomRequest(String viewerName)` -> `200 OK` `SpectateRoomResponse(String roomId, String spectatorToken, int seatIndex, GameMode mode, TurnPhase phase)`)
  - `DELETE /api/rooms/{roomId}/spectate` (`X-Seat-Token` header for clean spectator leave -> `204 No Content`, removes token & updates `spectatorCount`)
  - `EmoteType` enum: `GLHF, NICE_MOVE, GOOD_SHOT, THINKING, GG, CLOSE_CALL`
  - `EmoteRequest(EmoteType emote)` + `EmoteEvent(int seatIndex, String senderName, EmoteType emote, long sentEpochMs)` pushed to `/user/queue/emotes`.
  - `@MessageMapping("/rooms/{roomId}/emote")` with 1,500 ms per-seat cooldown and non-spectator enforcement.

- [ ] **Step 1: Write failing tests for spectator opt-in, token scoping, and emote throttling**

Add tests covering all spectator and emote boundaries:
- `RoomRestControllerTest` & `RoomManagerTest`:
  - `TWO_PLAYER_ONLINE` defaults `allowSpectators == false`; `POST /api/rooms/{roomId}/spectate` returns `403 ACCESS_DENIED`.
  - `TWO_PLAYER_ONLINE` with `allowSpectators: true` or `ONE_PLAYER_BOT` issues a `spectatorToken` (`seatIndex == -1`); capping at 6 active spectators returns `409`; closing or evicting the room removes all spectator tokens from `RoomManager.seatTokenCount()`.
  - `DELETE /api/rooms/{roomId}` with a spectator token returns `403 ACCESS_DENIED`; `POST /api/rooms/{roomId}/rematch` or `/bot-fill` with a spectator token returns `403 ACCESS_DENIED`.
- `RoomViewProjectionTest`:
  - `viewForSeat(-1)` exposes open-observer tiles, both players' `budget`/coordinates, and unredacted events, while guaranteeing `myPlan.isEmpty()`, `myVariables.isEmpty()`, `currentExecutingLine == null`, and `revealedPlans == null` before `GAME_OVER`.
- `SeatTokenChannelInterceptorTest` & `StompMultiRoomIntegrationTest`:
  - Spectator token can `SUBSCRIBE` to `/user/queue/state`, `/user/queue/errors`, `/user/queue/emotes` and `SEND` to `/app/rooms/{roomId}/sync`.
  - Spectator token `SEND` to `/plan`, `/turn/execute`, `/turn/auto-play`, `/playback`, `/emote` throws `RoomAccessDeniedException`.
- `RoomWebSocketControllerTest`:
  - Sending `EmoteType.GLHF` from joined seat in `TWO_PLAYER_ONLINE` broadcasts `EmoteEvent` to both human seats (and spectators); resending within 1500ms throws `IllegalRoomStateException` / rate-limit error.

- [ ] **Step 2: Run targeted tests to verify failures**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.config.SeatTokenChannelInterceptorTest --tests com.hexscript.room.RoomManagerTest --tests com.hexscript.api.RoomRestControllerTest --no-daemon`
Expected: FAIL on missing `SpectateRoomResponse`, `SPECTATOR_SEAT`, `EmoteType`, and authorization checks.

- [ ] **Step 3: Implement Spectator Mode, STOMP firewall rules, and Emotes**

- Add `SpectateRoomRequest`, `SpectateRoomResponse`, `EmoteType`, `EmoteRequest`, `EmoteEvent`.
- Update `GameSession` with `private final boolean allowSpectators`, active spectator registry (`Map<String, String>` token -> viewerName or count/principals cleanly guarded under `lock`), `addSpectator(token, name, nowMs)` (max 6 -> `RoomCapacityException` or `RoomJoinException` mapped cleanly to `409`), `removeSpectator(token, nowMs)`, and per-seat `lastEmoteEpochMs` (1500ms cooldown).
- Update `RoomViewProjection` to handle `viewerSeat == SeatPrincipal.SPECTATOR_SEAT` explicitly (`openObserver = (mode == ONE_PLAYER_BOT) || (viewerSeat == SPECTATOR_SEAT)`). Note: spectators receive open observer view, `myPlan = ""`, `myVariables = Map.of()`, `currentExecutingLine = null`.
- Update `RoomBroadcaster`: `broadcastRoomState(session)` delivers snapshots/deltas to both `session.humanPrincipals()` AND `session.spectatorPrincipals()`; add `broadcastEmote(GameSession, EmoteEvent)` pushing to `humanPrincipals()` and `spectatorPrincipals()` on `"/queue/emotes"`.
- Update `SeatTokenChannelInterceptor`: add `"/user/queue/emotes"` to `authorizeSubscribe`, and in `authorizeSend`: when `principal.isSpectator()`, permit ONLY `destination.equals("/app/rooms/" + principal.roomId() + "/sync")`, throwing `RoomAccessDeniedException` on everything else.
- Update `RoomManager` & `RoomRestController` & `RoomWebSocketController`: expose `spectateRoom`, `leaveSpectate`, and `@MessageMapping("/rooms/{roomId}/emote")`. Note: `rematchRoom` and `convertLobbyToBot` already check `seatIndex` or joined human seat (`if (auth.principal().isSpectator()) throw RoomAccessDeniedException`).

- [ ] **Step 4: Run full server test suite to verify green**

Run: `.\apps\server\gradlew.bat -p apps/server test --no-daemon`
Expected: `BUILD SUCCESSFUL`, all unit + STOMP integration tests pass.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src
git commit -m "feat(server): add Fog-safe Spectator mode, STOMP spectator restrictions, and 2P Quick Emotes"
```

---

### Task 4: Frontend Contracts, `SNAPSHOT`/`DELTA` STOMP Sync, Auto-`/sync` Recovery & API/Storage (Web)

**Files:**
- Modify: `apps/web/src/types/hexscript.ts`
- Modify: `apps/web/src/lib/storage.ts`
- Modify: `apps/web/src/lib/api.ts`
- Modify: `apps/web/src/lib/stompClient.ts`
- Modify: `apps/web/src/stores/gameStore.ts`
- Test: `apps/web/src/lib/__tests__/storage.test.ts`
- Test: `apps/web/src/lib/__tests__/api.test.ts`
- Test: `apps/web/src/stores/__tests__/gameStore.test.ts`

**Interfaces:**
- Consumes: Task 1–3 REST/STOMP wire schemas.
- Produces:
  - `hexscript.ts`: `PlayerMatchStatsView`, `MatchStatsSummary`, `RoomDeltaMessage`, `RoomStateWireMessage`, `EmoteType`, `EmoteEvent`, `SpectateRoomRequest`, `SpectateRoomResponse`; extended `CreateRoomRequest` (`allowSpectators?: boolean`), `RoomSummaryItem` (`allowSpectators`, `spectatorCount`), `TurnEventView` (`seq?: number`), `RoomViewResponse` (`kind`, `stateSeq`, `allowSpectators`, `spectatorCount`, `postMatchStats`, `revealedPlans`).
  - `storage.ts`: `SeatSession` supports `seatIndex === -1` (`isSpectator?: boolean`), preserving rejection of `seatIndex < -1`.
  - `api.ts`: `rematchRoom(roomId, seatToken)`, `spectateRoom(roomId, viewerName?)`, `leaveSpectate(roomId, seatToken)`.
  - `stompClient.ts`: `StompConnectionOptions.onDelta?: (delta: RoomDeltaMessage) => void`, `StompConnectionOptions.onEmote?: (emote: EmoteEvent) => void`, `isRoomDeltaPayload`, `/user/queue/emotes` subscription.
  - `gameStore.ts`: `applyDelta(delta: RoomDeltaMessage)`, `activeEmote: EmoteEvent | null`, `sendEmote: (emote: EmoteType) => void`, `clearActiveEmote: () => void`, automatic `syncRoom()` when `delta.baseSeq !== room.stateSeq`.

- [ ] **Step 1: Write failing Vitest tests for `DELTA` merging, seq-gap auto-`/sync`, spectator storage, and API helpers**

Add tests covering:
- `gameStore.test.ts`:
  - Applying `RoomDeltaMessage` with matching `baseSeq === room.stateSeq` merges only `changedTiles` by `(row, col)`, appends `appendedEvents` (capped at 100), preserves unchanged tiles, and advances `stateSeq`, `myVariables`, and `currentExecutingLine`.
  - Applying `RoomDeltaMessage` with `baseSeq !== room.stateSeq` drops the patch without corrupting `room` and publishes `/app/rooms/{roomId}/sync` cleanly!
  - Receiving `EmoteEvent` updates `activeEmote`, and calling `sendEmote("GLHF")` publishes to `/app/rooms/{roomId}/emote` (and no-ops when `room.viewerSeat === -1`).
- `storage.test.ts` & `api.test.ts`:
  - `saveSeatSession` / `loadSeatSession` accepts `seatIndex: -1` for spectators while rejecting `seatIndex: -2`.
  - `rematchRoom`, `spectateRoom`, and `leaveSpectate` issue expected HTTP methods, paths, and `X-Seat-Token` headers.

- [ ] **Step 2: Run targeted Vitest suites to verify failure**

Run: `npm.cmd --prefix apps/web exec vitest run src/lib/__tests__/storage.test.ts src/lib/__tests__/api.test.ts src/stores/__tests__/gameStore.test.ts`
Expected: FAIL on missing `applyDelta`, `spectateRoom`, `rematchRoom`, and `seatIndex: -1` validation.

- [ ] **Step 3: Implement TypeScript types, storage/API extensions, `stompClient` routing, and `gameStore` delta reconciliation**

- Ensure `isRoomViewPayload` in `stompClient.ts` checks `candidate.kind !== "DELTA"` so `DELTA` payloads route cleanly to `onDelta` without false-matching `isRoomViewPayload`.
- In `gameStore.ts`: implement `applyDelta` and normalize incoming `RoomViewResponse` defaults (`kind: "SNAPSHOT"`, `stateSeq ?? 0`, `allowSpectators ?? false`, `spectatorCount ?? 0`, `postMatchStats ?? null`, `revealedPlans ?? null`) for backward test fixture safety. Note: in `applySnapshot`, if `snapshot.phase === "INIT_PLANNING"` and `prevRoom?.phase === "GAME_OVER"` (rematch transition!), sync `draftPlan` from `snapshot.myPlan` only when `!isDirty` or keep existing human `isDirty` guard so user edits are safe while fresh server draft loads cleanly.

- [ ] **Step 4: Run Vitest + TypeScript typecheck to verify green**

Run: `npm.cmd --prefix apps/web run typecheck; npm.cmd --prefix apps/web exec vitest run src/lib src/stores`
Expected: `typecheck` passes cleanly and all `src/lib` + `src/stores` tests pass.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src
git commit -m "feat(web): add Phase 5 wire contracts, DELTA STOMP merging, seq-gap sync, and spectate/rematch APIs"
```

---

### Task 5: Spectator UX & Visibility-Guarded Lobby Auto-Refresh (Web)

**Files:**
- Modify: `apps/web/src/components/lobby/CreateRoomForm.tsx`
- Modify: `apps/web/src/components/lobby/RoomBrowser.tsx`
- Modify: `apps/web/src/components/lobby/LobbyClient.tsx`
- Modify: `apps/web/src/components/game/RoomOverlays.tsx`
- Modify: `apps/web/src/components/game/MatchHeader.tsx`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Test: `apps/web/src/components/lobby/__tests__/RoomBrowser.test.tsx`
- Test: `apps/web/src/components/lobby/__tests__/LobbyClient.test.tsx`
- Test: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`

**Interfaces:**
- Consumes: Task 4 `spectateRoom`, `leaveSpectate`, `SeatSession` (`seatIndex: -1`), `allowSpectators`, `spectatorCount`.
- Produces:
  - `CreateRoomForm`: `allowSpectators` switch (visible/enabled in `TWO_PLAYER_ONLINE`, default `false`).
  - `RoomBrowserProps.onSpectateRoom?: (roomId: string, viewerName: string) => void`
  - `JoinRoomGateProps.defaultSpectate?: boolean` (reads `?spectate=1` on `/play/[roomId]`) and **"Watch as Spectator"** button calling `spectateRoom(roomId, playerName)`.
  - `PlayWorkspace`: spectator read-only toolbar (`"Spectator Mode"` badge + **"Leave Spectate"** button clearing local token & returning to `/`) and hiding script editor submit/edit & playback controls when `viewerSeat === -1`.
  - `LobbyClient`: smart 12s auto-refresh timer active ONLY when `hasServerResponded && document.visibilityState === "visible" && (browser?.activeCount ?? 0) > 0`, stopping after 5 minutes of lobby inactivity or when tab becomes hidden.

- [ ] **Step 1: Write failing tests for Spectator UI flow and Lobby smart auto-refresh**

Add tests covering:
- `RoomBrowser.test.tsx`: renders **"Spectate"** button for an active `ONE_PLAYER_BOT` room and for `TWO_PLAYER_ONLINE` when `allowSpectators: true` and `phase !== "LOBBY"`, omits **"Spectate"** when `allowSpectators: false`, and invokes `onSpectateRoom`.
- `LobbyClient.test.tsx`: enables smart auto-refresh timer ONLY after an initial successful `fetchRooms` response while `document.visibilityState === "visible"` and `activeCount > 0`; clears/skips polling when `visibilityState === "hidden"` or initial wake hasn't succeeded yet.
- `PlayWorkspace.test.tsx`:
  - `JoinRoomGate` renders **"Watch as Spectator"** button calling `spectateRoom`, saving spectator `SeatSession`, and surfacing `403` error if room rejects spectators.
  - When connected as spectator (`viewerSeat === -1`), `PlayWorkspace` hides Submit/Execute/Auto-play/Playback controls, displays `"Spectator Mode"`, and clicking **"Leave Spectate"** clears `localStorage` without calling `DELETE /api/rooms/{roomId}`.

- [ ] **Step 2: Run targeted UI Vitest tests to verify failures**

Run: `npm.cmd --prefix apps/web exec vitest run src/components/lobby/__tests__/RoomBrowser.test.tsx src/components/lobby/__tests__/LobbyClient.test.tsx src/components/game/__tests__/PlayWorkspace.test.tsx`
Expected: FAIL on missing Spectator controls and smart auto-refresh logic.

- [ ] **Step 3: Implement Spectator controls across Lobby & Workspace + Smart Auto-Refresh**

- Use `vi.useFakeTimers()` cleanly in `LobbyClient.test.tsx` (restore real timers in `afterEach`).
- Keep JSX clean of `react-hooks/set-state-in-effect`: drive `hasServerResponded` inside async `loadRooms`/`create`/`join`/`spectate` handlers (never unconditionally inside `useEffect` body!) and use `document.addEventListener("visibilitychange", ...)` + `clearInterval` cleanup cleanly.
- In `PlayWorkspace`: read `searchParams.get("spectate") === "1"` if available via `window.location.search` client check or `useSearchParams` (note: wrap in Suspense or inspect client state safely if static export/build checks `useSearchParams()` — checking `typeof window !== "undefined" && new URLSearchParams(window.location.search).get("spectate") === "1"` in `useState` initializer avoids Next.js static prerender warnings cleanly!).

- [ ] **Step 4: Run ESLint, Typecheck & targeted Vitest suites**

Run: `npm.cmd --prefix apps/web run lint; npm.cmd --prefix apps/web run typecheck; npm.cmd --prefix apps/web exec vitest run src/components/lobby src/components/game/__tests__/PlayWorkspace.test.tsx`
Expected: 0 lint errors/warnings, clean typecheck, all tests pass.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src
git commit -m "feat(web): add Spectator Mode UI flow and visibility-guarded Lobby auto-refresh"
```

---

### Task 6: In-Room Rematch UI, Post-Match Stats & Script Reveal, and 2P Quick Emotes (Web)

**Files:**
- Modify: `apps/web/src/components/game/RoomOverlays.tsx`
- Modify: `apps/web/src/components/game/MatchHeader.tsx`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Test: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`

**Interfaces:**
- Consumes: Task 4 `rematchRoom`, `sendEmote`, `activeEmote`, `postMatchStats`, `revealedPlans`; Task 5 spectator flag (`viewerSeat === -1`).
- Produces:
  - `GameOverOverlayProps`: `viewerSeat: number`, `postMatchStats: MatchStatsSummary | null`, `revealedPlans: Record<string, string> | null`, `onRematch?: () => void`, `rematching?: boolean`.
  - `MatchHeaderProps`: `viewerSeat: number`, `activeEmote?: EmoteEvent | null`, `onSendEmote?: (emote: EmoteType) => void`, `emoteCooldownUntilMs?: number`, `spectatorCount?: number`.

- [ ] **Step 1: Write failing tests for Rematch button, Post-Match Stats & Script Reveal, and 2P Quick Emotes**

Add tests in `PlayWorkspace.test.tsx` asserting:
- In `GAME_OVER`, joined player sees **"Rematch (Keep Room)"** button, Post-Match Stats metrics (`Shots`, `Damage`, `Invested`, `Collected`, `Peak Territory`, `Peak Budget`), and collapsible **Script Reveal** panel rendering opponent/bot code; clicking **"Rematch (Keep Room)"** invokes `rematchRoom(roomId, seatToken)`.
- Spectator (`viewerSeat === -1`) in `GAME_OVER` sees stats and Script Reveal (once `revealedPlans` is provided) but does NOT see **"Rematch (Keep Room)"** or **"Close Room"**.
- In `TWO_PLAYER_ONLINE`, joined player sees quick emote buttons (`GLHF`, `Nice!`, `Good Shot`, `Thinking`, `GG`, `Close Call`), clicking one calls `sendEmote`, and incoming `activeEmote` renders an ephemeral toast banner in `MatchHeader` / HUD (auto-cleared after ~3s).

- [ ] **Step 2: Run `PlayWorkspace.test.tsx` to verify failure**

Run: `npm.cmd --prefix apps/web exec vitest run src/components/game/__tests__/PlayWorkspace.test.tsx`
Expected: FAIL on missing rematch button, stats breakdown, script reveal panel, and emote controls.

- [ ] **Step 3: Implement `GameOverOverlay` rematch/stats/reveal and `MatchHeader` emote bar + toast**

- Render opponent & self script preview in read-only `<pre><code>` blocks with Copy buttons inside `GameOverOverlay` (guarded so nothing renders unless `revealedPlans` exists).
- Render floating ~3s emote toast cleanly using `setTimeout(..., 3000)` cleared on unmount/replacement, plus `EmoteType` picker popover/strip in `MatchHeader` for `mode === "TWO_PLAYER_ONLINE" && viewerSeat >= 0`.

- [ ] **Step 4: Run ESLint, Typecheck & full Web Vitest suite**

Run: `npm.cmd --prefix apps/web run lint; npm.cmd --prefix apps/web run typecheck; npm.cmd --prefix apps/web exec vitest run`
Expected: 0 ESLint issues, clean typecheck, all Vitest files pass.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src
git commit -m "feat(web): add in-room rematch UI, post-match stats & script reveal, and 2P quick emotes"
```

---

### Task 7: Documentation Sync, Local-Path Audit & Full End-to-End Verification

**Files:**
- Modify: `README.md`
- Modify: `docs/architecture.md`

- [ ] **Step 1: Update `README.md` and `docs/architecture.md`**

Document Phase 5 additions concisely and accurately (observed features only):
- `POST /api/rooms/{roomId}/rematch`, `POST /api/rooms/{roomId}/spectate`, `DELETE /api/rooms/{roomId}/spectate`, `/app/rooms/{roomId}/emote` + `/user/queue/emotes`
- `RoomViewResponse` (`SNAPSHOT`) vs `RoomDeltaMessage` (`DELTA`) with `stateSeq` & `/sync` fallback
- Spectator Mode (`1P vs Bot` open + `2P Online` `allowSpectators` opt-in), Post-Match Stats & `GAME_OVER`-only Script Reveal, 2P Quick Emotes, and visibility-guarded Lobby Auto-Refresh.
- Keep **Asst. Prof. Chinawat Isradisaikul** (`261200 OOP Programming`) credit clean and verify zero local machine paths exist in tracked files.

- [ ] **Step 2: Run full backend build + test + bootJar verification**

Run:
```powershell
$env:JAVA_HOME = 'C:\Program Files\Eclipse Adoptium\jdk-25.0.5.10002-hotspot'
.\apps\server\gradlew.bat -p apps/server clean test bootJar --no-daemon
```
Expected: `BUILD SUCCESSFUL`.

- [ ] **Step 3: Run full frontend lint, typecheck, Vitest suite & production Webpack build**

Run:
```powershell
npm.cmd --prefix apps/web run lint
npm.cmd --prefix apps/web run typecheck
npm.cmd --prefix apps/web exec vitest run
npm.cmd --prefix apps/web run build -- --webpack
```
Expected: 0 lint issues, clean TypeScript, all Vitest suites pass, production Webpack build exits `0`.

- [ ] **Step 4: Run local-path & credit compliance grep check across repo**

Run:
```powershell
git grep -n -E "C:\\\\Users|D:\\\\my resume|/Users/|panya" -- ":(exclude)docs/superpowers/**" || echo "Clean"
```
Expected: No matches in source/docs outside design/plan specs (note: fix any match in `README.md` / `docs/architecture.md` / code immediately!).

- [ ] **Step 5: Commit docs**

```bash
git add README.md docs/architecture.md
git commit -m "docs: document Phase 5 rematch, delta WS sync, spectator mode, and emotes"
```
