# HexScript Phase 1 — Stability, Live-Play Reliability & Bot AI Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate all live-play stability bugs (STOMP reconnect hang, timer clock-skew drift, active-match idle eviction, silent room closure, unilateral Turn-0 rematch forfeit, spectator Fog ghosting, zombie spectator slots) and fix Bot AI so all 4 tiers can reach and contest the opponent on `20×15`+ maps.

**Architecture:** Backend changes extend existing DTOs (`RoomViewResponse`, `RoomDeltaMessage`, `RoomBrowserResponse`) with `serverNowEpochMs` and `rematchReady`, add a `/resign` flow, tighten `GameSession` / `RoomManager` / `RoomViewProjection` lifecycle & visibility rules, and upgrade `BotPlanLibrary` scripts. Frontend changes fix `@stomp/stompjs` v7 reconnect deactivation, compute `clockOffsetMs` in `gameStore`, handle terminal `ROOM_CLOSED`/`ROOM_EXPIRED` push frames, and wire Resign/Rematch Ready UI.

**Tech Stack:** Java 25, Spring Boot 4.2.0 (Gradle), Next.js 16, React 19, TypeScript, Zustand, `@stomp/stompjs` v7, Vitest, JUnit 5.

**Spec:** `docs/superpowers/specs/2026-12-03-gameplay-stability-ux-v2-design.md` (Section 4)

## Global Constraints
- Serverless / Zero-DB: all room state remains in-memory in `apps/server`; no database or Redis dependencies.
- Backward-compatible with existing REST-only room smoke tests (`RoomManagerTest.abandonedRoomEvictsAfter60Seconds...`): human REST-created seats retain `connected == true` on creation.
- Windows PowerShell verification commands: `.\apps\server\gradlew.bat -p apps/server clean test bootJar --no-daemon` and `npm.cmd --prefix apps/web run lint|typecheck|test:run`.
- Zero lint warnings, zero TypeScript errors, 100% passing Java and Vitest suites.

## Review Focus
- **Reconnect race on manual disconnect:** User clicks "Leave Room" while a backoff timer is pending — timer must be cleared and never reactivate the socket (tested in Task 1).
- **Negative or large client clock skew (±5 minutes):** Countdown timers must never show negative numbers or prematurely hit `00:00` when client clock is ahead/behind server (tested in Task 2).
- **Room eviction during active 2P auto-play:** Seat 0 enables `autoPlay`, Seat 1 plays manually for > 10 minutes — room must NOT be evicted because `lastActivityEpochMs` advances on each turn (tested in Task 3).
- **Opponent disconnects during `GAME_OVER`, then Seat 0 clicks Rematch:** Must return `409 OPPONENT_DISCONNECTED` instead of starting a Turn-0 forfeit match (tested in Task 4).
- **Spectator joins `2P` + `fogOfWar = true` via incognito:** Must receive zero owned-tile/crew/budget info during play, then receive full unmasked board at `GAME_OVER` (tested in Task 5).

---

### Task 1: Fix STOMP v7 Auto-Reconnect & Manual Reconnect Fallback

**Files:**
- Modify: `apps/web/src/lib/stompClient.ts`
- Modify: `apps/web/src/components/game/MatchHeader.tsx`
- Test: `apps/web/src/lib/__tests__/stompClient.test.ts` (create if absent)

**Interfaces:**
- Consumes: `@stomp/stompjs` `Client` (`active`, `activate()`, `deactivate()`).
- Produces: `createStompTransport(...)` reliably transitions `reconnecting -> connected` across WS drops and transitions to `error` after `maxReconnectAttempts`.

- [ ] **Step 1: Write failing tests in `apps/web/src/lib/__tests__/stompClient.test.ts`**

Write Vitest unit tests mocking `@stomp/stompjs` `Client` where `client.active` stays `true` after `onWebSocketClose`:
- `deactivatesBeforeReactivatingOnSocketClose`: triggers `onWebSocketClose`, advances fake timers past backoff delay, asserts `client.deactivate()` is awaited **before** `client.activate()` is called.
- `transitionsToErrorAfterMaxReconnectAttempts`: triggers `maxReconnectAttempts + 1` consecutive closes, asserts status callback receives `"error"` with `"Connection lost. Click Reconnect to try again."`.
- `cancelsPendingReconnectOnDisconnect`: triggers `onWebSocketClose`, calls `transport.disconnect()`, advances timers, asserts `client.activate()` is NOT called.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm.cmd --prefix apps/web run test:run -- src/lib/__tests__/stompClient.test.ts`
Expected: FAIL (`client.deactivate` not called before `activate`, status never reaches `"error"`).

- [ ] **Step 3: Fix `createStompTransport` in `apps/web/src/lib/stompClient.ts`**

- Track `disposed = false`, `reconnectTimer`, and `reconnectAttempt = 0`.
- In `onWebSocketClose`, if `disposed` return; increment `reconnectAttempt`. If `reconnectAttempt > maxReconnectAttempts`, call `onStatusChange("error", "Connection lost. Click Reconnect to try again.")` and return.
- Otherwise set `onStatusChange("reconnecting", ...)` and schedule `reconnectTimer` that executes `void client.deactivate().finally(() => { if (!disposed) client.activate(); })`.
- In `onConnect`, reset `reconnectAttempt = 0`. In `disconnect()`, set `disposed = true`, clear `reconnectTimer`, and call `void client.deactivate()`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npm.cmd --prefix apps/web run test:run -- src/lib/__tests__/stompClient.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/stompClient.ts apps/web/src/lib/__tests__/stompClient.test.ts
git commit -m "fix(web): deactivate STOMP v7 client before reactivating on reconnect"
```

---

### Task 2: Add `serverNowEpochMs` & Client Clock-Skew Sync

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomViewResponse.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomDeltaMessage.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomBrowserResponse.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomBroadcaster.java`
- Modify: `apps/web/src/types/hexscript.ts`
- Modify: `apps/web/src/stores/gameStore.ts`
- Modify: `apps/web/src/components/game/MatchHeader.tsx`
- Modify: `apps/web/src/components/game/PlayerHudCards.tsx`
- Modify: `apps/web/src/components/game/RoomOverlays.tsx`
- Modify: `apps/web/src/components/lobby/LobbyClient.tsx`
- Modify: `apps/web/src/components/lobby/RoomBrowser.tsx`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomViewProjectionTest.java`, `apps/web/src/stores/__tests__/gameStore.test.ts`

**Interfaces:**
- Produces: `serverNowEpochMs: number` on `RoomViewResponse`, `RoomDeltaMessage`, `RoomBrowserResponse`; `clockOffsetMs: number` in `gameStore` (`syncedNow = Date.now() + clockOffsetMs`).

- [ ] **Step 1: Write failing backend & frontend tests**

- In `RoomViewProjectionTest.java`: assert `projected.serverNowEpochMs()` equals `clock.millis()`.
- In `gameStore.test.ts`: `computesClockOffsetFromServerNowEpochMs` — apply a snapshot with `serverNowEpochMs = Date.now() + 300_000` (client 5 min behind), assert `clockOffsetMs` is within `±1000ms` of `300_000`, and apply a delta with `serverNowEpochMs = Date.now() - 120_000`, assert `clockOffsetMs` updates.

- [ ] **Step 2: Run tests to verify failure**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.room.RoomViewProjectionTest --no-daemon`
Run: `npm.cmd --prefix apps/web run test:run -- src/stores/__tests__/gameStore.test.ts`
Expected: FAIL (field `serverNowEpochMs` / `clockOffsetMs` missing).

- [ ] **Step 3: Implement `serverNowEpochMs` on backend DTOs and `clockOffsetMs` on frontend**

- Add `long serverNowEpochMs` to `RoomViewResponse`, `RoomDeltaMessage`, and `RoomBrowserResponse`, populated via `clock.millis()` in `RoomViewProjection`, `RoomBroadcaster`, and `RoomManager`.
- Add `serverNowEpochMs?: number` to matching TS interfaces in `hexscript.ts`.
- Add `clockOffsetMs: number` (initial `0`) to `gameStore.ts`, updated in `applySnapshot` and `applyDelta` whenever `typeof msg.serverNowEpochMs === "number"`.
- Update countdown calculations in `MatchHeader.tsx`, `PlayerHudCards.tsx`, `RoomOverlays.tsx`, and `RoomBrowser.tsx` (passing `clockOffsetMs` from `LobbyClient.tsx`) to use `Date.now() + clockOffsetMs` and clamp remaining ms at `>= 0`.

- [ ] **Step 4: Run backend & frontend tests**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.room.RoomViewProjectionTest --no-daemon`
Run: `npm.cmd --prefix apps/web run test:run -- src/stores/__tests__/gameStore.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/server/src apps/web/src
git commit -m "feat: sync countdown timers with serverNowEpochMs clock offset"
```

---

### Task 3: Active-Match Idle Eviction Fix, Configured TTLs & Room-Closed Push

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomBroadcaster.java`
- Modify: `apps/web/src/stores/gameStore.ts`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java`, `apps/server/src/test/java/com/hexscript/room/RoomBroadcasterTest.java`, `apps/web/src/stores/__tests__/gameStore.test.ts`

**Interfaces:**
- Produces: `RoomBroadcaster.broadcastRoomClosed(GameSession session, String code, String message)`; `GameSession.viewForSeat(int viewerSeat, long idleTtlMs, long finishedTtlMs)`; fatal `ROOM_CLOSED` and `ROOM_EXPIRED` error codes handled in `gameStore.ts`.

- [ ] **Step 1: Write failing tests**

- In `RoomManagerTest.java`:
  - `activeAutoPlayMatchNotEvictedWhenSeat1IsActive`: advance clock past `idleTtlMs` while Seat 0 has `autoPlay = true` and `lastActivityEpochMs` advances on execution; assert room is NOT evicted.
  - `closeRoomBroadcastsRoomClosedBeforeRevokingTokens`: assert `broadcaster.broadcastRoomClosed` is called with `"ROOM_CLOSED"` on `closeRoom`.
  - `evictExpiredRoomsBroadcastsRoomExpired`: assert `broadcaster.broadcastRoomClosed` is called with `"ROOM_EXPIRED"` on eviction.
- In `gameStore.test.ts`: `handlesRoomClosedAsFatalAndClearsLocalCredentials` — emit error `{ code: "ROOM_CLOSED", message: "Room closed by host." }`, assert `fatalError` is set and local seat/spectator token is cleared.

- [ ] **Step 2: Run tests to verify failure**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.room.RoomManagerTest --no-daemon`
Run: `npm.cmd --prefix apps/web run test:run -- src/stores/__tests__/gameStore.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement backend eviction/TTL/broadcast fixes and frontend fatal handling**

- In `GameSession.java`: change `isEvictable` to check `nowMs - lastActivityEpochMs >= idleTtlMs` for active matches; add `viewForSeat(int viewerSeat, long idleTtlMs, long finishedTtlMs)` (keeping 1-arg overload delegating to defaults for tests); update `evictionDeadlineLocked` to return the earliest applicable deadline including `lastActivityEpochMs + idleTtlMs`.
- In `RoomViewProjection.java` / `RoomManager.java`: pass configured `idleTtlMs` and `finishedTtlMs` into `viewForSeat`.
- In `RoomBroadcaster.java`: add `broadcastRoomClosed(GameSession session, String code, String message)` sending `ErrorMessage(410, code, message)` to all active seat principals and spectator principals before `clearRoomBaselines`.
- In `RoomManager.java`: invoke `broadcastRoomClosed` in `closeRoom` (`"ROOM_CLOSED"`) and `evictExpiredRooms` (`"ROOM_EXPIRED"`) prior to token revocation.
- In `gameStore.ts` & `PlayWorkspace.tsx`: treat `ROOM_CLOSED` and `ROOM_EXPIRED` as fatal errors, clearing stored seat/spectator session and displaying a clean return-to-lobby prompt.

- [ ] **Step 4: Run tests to verify pass**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.room.RoomManagerTest --tests com.hexscript.room.RoomBroadcasterTest --no-daemon`
Run: `npm.cmd --prefix apps/web run test:run -- src/stores/__tests__/gameStore.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/server/src apps/web/src
git commit -m "fix: prevent active auto-play idle eviction and push ROOM_CLOSED notifications"
```

---

### Task 4: Resign Endpoint, 2P Rematch Consent & AFK Auto-Play

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomWebSocketController.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomViewResponse.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomDeltaMessage.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomBroadcaster.java`
- Modify: `apps/web/src/types/hexscript.ts`
- Modify: `apps/web/src/lib/api.ts`
- Modify: `apps/web/src/stores/gameStore.ts`
- Modify: `apps/web/src/components/game/MatchHeader.tsx`
- Modify: `apps/web/src/components/game/RoomOverlays.tsx`
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`, `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`, `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`

**Interfaces:**
- Produces:
  - `POST /api/rooms/{roomId}/resign` & STOMP `/app/rooms/{roomId}/resign`
  - `rematchReady: [boolean, boolean]` on `RoomViewResponse` and `RoomDeltaMessage`
  - `409 OPPONENT_DISCONNECTED` when requesting 2P rematch with disconnected opponent
  - `gameStore.resignMatch()`

- [ ] **Step 1: Write failing tests**

- In `GameSessionTest.java`:
  - `resignEndsMatchImmediatelyWithOpponentAsWinner`: Seat 1 resigns during `EXECUTING`, assert `phase == GAME_OVER`, `winnerSeat == 0`, and `DEFEAT` event detail contains `"Resigned"`.
  - `twoPlayerRematchRequiresBothSeatsReadyAndRejectsDisconnectedOpponent`: Seat 0 calls `rematch()` while Seat 1 is connected -> `phase` stays `GAME_OVER` and `rematchReady == [true, false]`; Seat 1 calls `rematch()` -> resets to `INIT_PLANNING`, `rematchReady == [false, false]`, and `disconnectDeadlineEpochMs` is `null` for both seats. Also verify calling `rematch()` when opponent is disconnected throws `409 OPPONENT_DISCONNECTED`.
  - `twoConsecutiveRevisionTimeoutsEnableAutoPlay`: Seat 0 misses 2 consecutive `REVISION_PLANNING` deadlines -> `autoPlay` flips to `true`.
- In `PlayWorkspace.test.tsx`: verify Resign button with confirmation calls `resignMatch`, and `GameOverOverlay` shows `"Waiting for opponent..."` / `"Accept Rematch"` states from `rematchReady`.

- [ ] **Step 2: Run tests to verify failure**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.room.GameSessionTest --no-daemon`
Run: `npm.cmd --prefix apps/web run test:run -- src/components/game/__tests__/PlayWorkspace.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement Resign, Rematch Consent, and AFK Auto-Play**

- Backend: add `resign(int seatIndex)`, `rematchReady` array + consent check in `rematch(int seatIndex)` (immediate in `1P`/bot-filled; two-seat consent in `2P`; clear `disconnectDeadlineEpochMs` on reset), and `consecutiveRevisionTimeouts` counter enabling `autoPlay` at `2` consecutive timeouts when `!unlimitedTimers`. Wire REST `/resign` and STOMP `/resign`, and add `rematchReady` to DTOs/broadcaster.
- Frontend: add `resignRoom` in `api.ts`, `resignMatch` in `gameStore.ts`, inline-confirmed Resign button in `MatchHeader.tsx`, and 2P Rematch Ready state labels in `RoomOverlays.tsx`.

- [ ] **Step 4: Run tests to verify pass**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.room.GameSessionTest --tests com.hexscript.api.RoomRestControllerTest --no-daemon`
Run: `npm.cmd --prefix apps/web run test:run -- src/components/game/__tests__/PlayWorkspace.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/server/src apps/web/src
git commit -m "feat: add resign endpoint, 2P rematch ready check, and AFK auto-play"
```

---

### Task 5: Spectator Fog Anti-Ghosting, Zombie Spectator Cleanup & Live-UI Fixes

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/web/src/components/game/RoomOverlays.tsx`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Modify: `apps/web/src/components/lobby/RoomBrowser.tsx`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomViewProjectionTest.java`, `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`, `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`, `apps/web/src/components/lobby/__tests__/RoomBrowser.test.tsx`

**Interfaces:**
- Produces: Strict zero-info spectator projection in `2P` + `fogOfWar = true` before `GAME_OVER`; automatic eviction of never-connected spectators after `spectatorGraceMs`; pre-validated `JoinRoomGate`.

- [ ] **Step 1: Write failing tests**

- In `RoomViewProjectionTest.java`: `twoPlayerFogSpectatorMasksAllPlayerInfoUntilGameOver` — project for `viewerSeat = -1` in `TWO_PLAYER` with `fogOfWar = true` during `EXECUTING` -> assert tiles have `owner == null`, `deposit == 0`, `fogHidden == true`, seat budgets & crew coords are null/hidden; then project at `GAME_OVER` -> assert full unmasked reveal.
- In `GameSessionTest.java`: `zombieSpectatorWithoutWebSocketIsEvictedAfterGracePeriod` — call `spectateRoom`, never call `markSpectatorConnected`, advance clock past `spectatorGraceMs` (10s), run sweep -> assert `spectatorCount == 0`.
- In `PlayWorkspace.test.tsx`: `gameOverDismissedPersistsAcrossStateSeqIncrements` — dismiss `GameOverOverlay`, increment `stateSeq` (simulating spectator join), assert overlay stays dismissed.
- In `RoomBrowser.test.tsx`: `allowsSeat1ToCloseSinglePlayerContinuedRoom`.

- [ ] **Step 2: Run tests to verify failure**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.room.RoomViewProjectionTest --tests com.hexscript.room.GameSessionTest --no-daemon`
Run: `npm.cmd --prefix apps/web run test:run -- src/components/game/__tests__/PlayWorkspace.test.tsx src/components/lobby/__tests__/RoomBrowser.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement fixes**

- `RoomViewProjection.java`: set `openObserver = (phase == TurnPhase.GAME_OVER) || (mode != RoomMode.TWO_PLAYER) || !config.fogOfWar()` for spectators; when `viewerSeat < 0 && !openObserver`, emit terrain-only fog-masked tiles and hide budgets/crew coords/private events.
- `GameSession.java`: record `joinedAtEpochMs` and `wsConnected` on `SpectatorEntry`; in `evictExpiredSpectators(nowMs)`, evict entries where `!wsConnected && nowMs - joinedAtEpochMs >= spectatorGraceMs`.
- `PlayWorkspace.tsx`: show `"Fog of War Active — Full board reveals at Game Over"` banner for spectators when `room.mode === "TWO_PLAYER" && room.config.fogOfWar && room.phase !== "GAME_OVER"`; key `gameOverDismissed` to `${room.roomId}:${room.turnNumber}:${room.winnerSeat ?? "draw"}`.
- `RoomOverlays.tsx` (`JoinRoomGate`): fetch `GET /api/rooms/{roomId}` on mount to disable full/closed/no-spectator buttons before submit.
- `RoomBrowser.tsx`: allow closing when `savedSession.seatIndex === 0 || room.mode === "SINGLE_PLAYER"`.

- [ ] **Step 4: Run tests to verify pass**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.room.RoomViewProjectionTest --tests com.hexscript.room.GameSessionTest --no-daemon`
Run: `npm.cmd --prefix apps/web run test:run -- src/components/game/__tests__/PlayWorkspace.test.tsx src/components/lobby/__tests__/RoomBrowser.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/server/src apps/web/src
git commit -m "fix: enforce spectator fog anti-ghosting, zombie spectator cleanup, and live UI edge cases"
```

---

### Task 6: Fix Bot AI `20×15` Reachability (`relocate`) & Combat Overspending

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/bot/BotPlanLibrary.java`
- Test: `apps/server/src/test/java/com/hexscript/bot/BotPlanLibraryTest.java` (create or extend)

**Interfaces:**
- Produces: Validated `BotPlanLibrary.planFor(BotDifficulty)` scripts that relocate across `20×15` maps and cap shoot damage to avoid 10× budget waste.

- [ ] **Step 1: Write failing tests in `BotPlanLibraryTest.java`**

- `allDifficultiesParseCleanly`: parse `EASY`, `NORMAL`, `HARD`, `EXPERT` with `PlanParser`.
- `normalHardExpertBotsUseRelocateAndAdvanceOn20x15Map`: simulate 15 turns of `HARD` bot on default `20×15` map against a passive opponent; assert the bot's City Center moves closer to the opponent (relocates at least once) and deals damage or captures enemy territory.
- `botShootDoesNotOverspendBudgetBy10x`: place an adjacent enemy tile with deposit `100` next to a `NORMAL` bot with budget `5_000`; run 1 turn and assert total `shoot` spend on that tile is `<= 400` (not `1_000`).

- [ ] **Step 2: Run tests to verify failure**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.bot.BotPlanLibraryTest --no-daemon`
Expected: FAIL.

- [ ] **Step 3: Update `BotPlanLibrary.java`**

- Remove unused `t = t + 1` counter.
- Fix `EASY` chase branch to step toward `opp % 10` instead of `RANDOM_MOVE_BLOCK`.
- Add controlled forward `relocate` milestones for `NORMAL`, `HARD`, and `EXPERT` when expanding toward the opponent/center with sufficient budget reserve.
- Replace `dmg = 10 ^ (nearby dir % 100 + 1)` with bounded damage (`min(budget - 100, 10 ^ (nearby dir % 100) * 3)`) in `shootAdjacentBlock`.

- [ ] **Step 4: Run full Phase 1 verification suite**

Run: `.\apps\server\gradlew.bat -p apps/server clean test bootJar --no-daemon`
Run: `npm.cmd --prefix apps/web run lint`
Run: `npm.cmd --prefix apps/web run typecheck`
Run: `npm.cmd --prefix apps/web run test:run`
Expected: All PASS, 0 errors, 0 warnings.

- [ ] **Step 5: Commit**

```powershell
git add apps/server/src/main/java/com/hexscript/bot/BotPlanLibrary.java apps/server/src/test/java/com/hexscript/bot/BotPlanLibraryTest.java
git commit -m "fix(bot): enable relocate reach on 20x15 maps and bound combat spend"
```
