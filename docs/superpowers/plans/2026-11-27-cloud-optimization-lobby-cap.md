# Cloud Optimization, 3-Room Cap & Lobby Room Browser Plan

> **Status:** Planned and approved (awaiting explicit user go-ahead to begin implementation).
> **For agentic workers:** Execute task-by-task on `main` using `superpowers:subagent-driven-development`.

**Approved Parameters:**
- **Deploy Target:** Render Free (`apps/server` Docker, `512 MB RAM / 0.1 CPU`, 15-min idle sleep) + Vercel Hobby Free (`apps/web`).
- **Cold-Start UX:** **No background keep-alive pinger** (preserves 750 free hours/month). Show an on-demand `"Waking up HexScript Server..."` loading state with `/api/health` polling and auto-retry when a user hits a sleeping Render instance.
- **Room Capacity & Auto-Eviction:**
  - Maximum concurrent rooms: **`3`** (`hexscript.rooms.max-active=3`, counting both `1P vs Bot` and `2P Online` across all active phases).
  - Finished matches (`GAME_OVER`): auto-evict after **`1 minute`** (`hexscript.scheduler.finished-ttl-ms=60000`).
  - Idle rooms (no gameplay actions / manual activity): auto-evict after **`10 minutes`** (`hexscript.scheduler.idle-ttl-ms=600000`).
  - Manual cleanup: `DELETE /api/rooms/{roomId}` (`X-Seat-Token`) so players can immediately close a room and free a slot.
- **Public Room Browser:** Displayed right on `/` alongside Create/Join Match (`Active Rooms: X / 3`) listing waiting, playing, Bot, and finished rooms without leaking tokens, scripts, budgets, or Fog-of-War coordinates.

---

## Task 1: Backend 3-Room Cap, 1m/10m Eviction, Room Browser & Close Endpoints (`apps/server`)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/TurnScheduler.java`
- Create: `apps/server/src/main/java/com/hexscript/room/RoomCapacityException.java`
- Create: `apps/server/src/main/java/com/hexscript/api/dto/RoomSummaryItem.java`
- Create: `apps/server/src/main/java/com/hexscript/api/dto/RoomBrowserResponse.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/GlobalExceptionHandler.java`
- Update Tests: `GameSessionTest.java`, `RoomManagerTest.java`, `TurnSchedulerTest.java`, `RoomRestControllerTest.java`

**Requirements:**
1. **`GameSession.java`:**
   - Track `finishedEpochMs` (`Long`, `null` until `TurnPhase.GAME_OVER`, set once to `nowMs` when entering `GAME_OVER`).
   - Add `summaryView()` returning public `RoomSummaryItem`: `roomId`, `mode`, `phase`, `hostName`, `guestName` (or `null` when pending), `botDifficulty` (for `1P_BOT`), `joinedPlayers`, `maxPlayers`, `rows`, `cols`, `realTurn`, `lastActivityEpochMs`, `finishedEpochMs`. Never includes `seatToken`, `myPlan`, `budget`, or coordinates.
   - Add `isEvictable(long nowMs, long idleTtlMs, long finishedTtlMs)`: returns `true` when `(phase == TurnPhase.GAME_OVER && finishedTtlMs > 0 && finishedEpochMs != null && nowMs - finishedEpochMs >= finishedTtlMs)` OR `(idleTtlMs > 0 && nowMs - lastActivityEpochMs >= idleTtlMs)`.
2. **`RoomManager.java`:**
   - Add configurable `maxActiveRooms` (`DEFAULT_MAX_ACTIVE_ROOMS = 3`), `idleTtlMs` (`600_000L`), `finishedTtlMs` (`60_000L`).
   - Synchronize/serialize `createRoom` against a small creation/eviction lock:
     - First run `evictExpiredRooms(nowMs)` so expired `1m`/`10m` rooms free their slots immediately even between scheduler ticks.
     - If `sessions.size() >= maxActiveRooms`, throw `RoomCapacityException` (`409 Conflict`, `"ROOM_CAPACITY_REACHED"`).
   - Add `listRoomSummaries()` sorting waiting `LOBBY` rooms first, then active matches, then `GAME_OVER` rooms (`RoomBrowserResponse(rooms.size(), maxActiveRooms, rooms)`).
   - Add `closeRoom(String roomId, String seatToken)` authenticating via `getAuthorizedSession`, removing the room from `sessions`, and removing all of that session's tokens from `seatTokens`.
3. **`TurnScheduler.java`:**
   - Update defaults: `DEFAULT_IDLE_TTL_MS = 600_000L` (10 min) and `DEFAULT_FINISHED_TTL_MS = 60_000L` (1 min).
   - Short-circuit `tick(nowMs)` immediately in `O(1)` when `roomManager.isEmpty()`.
   - Run `evictExpiredRooms(nowMs)` at most once every `5_000 ms` instead of every `100 ms` tick.
4. **`RoomRestController.java` & `GlobalExceptionHandler.java`:**
   - Add `GET /api/rooms` returning `RoomBrowserResponse`.
   - Add `DELETE /api/rooms/{roomId}` with `@RequestHeader("X-Seat-Token") String seatToken` calling `roomManager.closeRoom(...)` -> `204 No Content`.
   - Map `RoomCapacityException` -> `409 Conflict` (`"ROOM_CAPACITY_REACHED"`).

**Verification:**
- `.\apps\server\gradlew.bat -p apps/server clean test --no-daemon`

---

## Task 2: Render Free Container, JVM & Spring Boot Optimizations (`apps/server`, `render.yaml`)

**Files:**
- Modify: `apps/server/src/main/resources/application.properties`
- Modify: `apps/server/Dockerfile`
- Modify: `render.yaml`

**Requirements:**
1. **`application.properties`:**
   - `hexscript.rooms.max-active=${HEXSCRIPT_MAX_ROOMS:3}`
   - `hexscript.scheduler.idle-ttl-ms=${HEXSCRIPT_IDLE_TTL_MS:600000}`
   - `hexscript.scheduler.finished-ttl-ms=${HEXSCRIPT_FINISHED_TTL_MS:60000}`
   - `spring.jmx.enabled=false`
   - `server.tomcat.threads.max=20`
   - `server.tomcat.accept-count=32`
   - `server.compression.enabled=true`
   - `server.compression.min-response-size=1024`
2. **`apps/server/Dockerfile`:**
   - Separate Gradle dependency download (`./gradlew dependencies --no-daemon || true`) cleanly before `COPY src src` for fast Docker layer caching.
   - Generate Spring Boot / JVM **AppCDS archive (`/app/app.jsa`)** safely during image build (`java -XX:ArchiveClassesAtExit=/app/app.jsa -Dspring.context.exit=onRefresh -jar /app/app.jar`) and pass `-XX:SharedArchiveFile=/app/app.jsa` cleanly in runtime startup alongside `$JAVA_OPTS` (`-XX:+UseSerialGC -XX:MaxRAMPercentage=65.0 -XX:TieredStopAtLevel=1 -Xss256k` default fallback if `JAVA_OPTS` unset). Verify end-to-end inside GitHub Actions `docker-ci`.
3. **`render.yaml`:**
   - Add default `JAVA_OPTS` (`-XX:+UseSerialGC -XX:MaxRAMPercentage=65.0 -XX:TieredStopAtLevel=1 -Xss256k`) so Render Free (`512 MB RAM / 0.1 CPU`) stays cleanly within RAM budget.

**Verification:**
- `.\apps\server\gradlew.bat -p apps/server clean test bootJar --no-daemon` + GitHub Actions `docker-ci` container boot & smoke tests after push.

---

## Task 3: Frontend Contracts, Wake-Up Loading Flow & Room Browser / Close APIs (`apps/web`)

**Files:**
- Modify: `apps/web/src/types/hexscript.ts`
- Modify: `apps/web/src/lib/api.ts`
- Create: `apps/web/src/lib/wakeup.ts`
- Create: `apps/web/src/components/lobby/ServerWakeupOverlay.tsx`
- Create/Update Tests: `apps/web/src/lib/__tests__/api.test.ts`, `apps/web/src/lib/__tests__/wakeup.test.ts`

**Requirements:**
1. **`hexscript.ts` & `api.ts`:**
   - Add `RoomSummaryItem`, `RoomBrowserResponse`, `HealthResponse`.
   - Add `checkServerHealth(signal?)` (`GET /api/health`), `fetchRooms(signal?)` (`GET /api/rooms`), and `closeRoom(roomId, seatToken)` (`DELETE /api/rooms/${roomId}`).
   - Helper `isWakeableColdStartError(err)`: returns `true` for network `TypeError` (e.g. Render 502 without CORS headers during spin-up), timeout `AbortError` from initial probe, or `HexScriptApiError` with status `502`, `503`, `504`.
2. **`wakeup.ts` & `ServerWakeupOverlay.tsx`:**
   - `executeWithServerWakeup(action, { onWakeStart, onWakeProgress, onWakeFinish, signal, maxWaitMs = 90000 })`:
     - Runs `action()`.
     - Only if `action()` fails with `isWakeableColdStartError(err)` OR exceeds `2200 ms` without response (optional race for UI indicator), triggers `onWakeStart()`, polls `checkServerHealth()` every `2500 ms` while updating elapsed seconds until `200 UP`, then re-executes `action()` seamlessly.
     - Abortable immediately via user clicking **Cancel**. Never fires background keep-alive pings when user isn't interacting.

**Verification:**
- `npm.cmd run lint; npm.cmd run typecheck; npm.cmd run test:run`

---

## Task 4: Lobby Room Browser (`/`), Close Room UI & Documentation Sync (`apps/web`, `docs/`)

**Files:**
- Create: `apps/web/src/components/lobby/RoomBrowser.tsx`
- Modify: `apps/web/src/components/lobby/LobbyClient.tsx`
- Modify: `apps/web/src/components/lobby/CreateRoomForm.tsx`
- Modify: `apps/web/src/components/lobby/JoinRoomForm.tsx`
- Modify: `apps/web/src/components/game/{MatchHeader,RoomOverlays,PlayWorkspace}.tsx`
- Modify: Tests (`LobbyClient.test.tsx`, `PlayWorkspace.test.tsx`, `RoomBrowser.test.tsx`)
- Modify: `README.md`, `docs/architecture.md`, `docs/deployment.md`

**Requirements:**
1. **Room Browser (`RoomBrowser.tsx` & `LobbyClient.tsx`):**
   - Renders right on `/` alongside the Create/Join card, showing **`Active Rooms: X / 3`**, manual Refresh button, and silent initial `fetchRooms()` on mount (wrapped in wake-up indicator only if cold-starting cleanly).
   - Displays all rooms (`LOBBY`, `INIT_PLANNING`, `REVISION`, `EXECUTING`, `GAME_OVER`) with mode badge (`1P vs Bot` / `2P Online`), seat names (`1/2` vs `2/2`), grid size, turn `#`, and action buttons:
     - Open `2P Online` `LOBBY` room (no local token): **`Join Match`** (lets user enter/use player name and calls `joinRoom` via wake-up wrapper).
     - Saved local `SeatSession`: **`Resume`** (`/play/${roomId}`) + **`Close Room`** (`DELETE /api/rooms/${roomId}` + clears local session).
     - Full / Bot / active room without viewer seat: status badge (`In Progress`, `Bot Match (Full)`, `Finished — closing soon`).
   - Disables or warns clearly on Create Room when `activeCount >= maxRooms` (handling `ROOM_CAPACITY_REACHED` gracefully too).
2. **In-Game Close & Eviction Notice (`PlayWorkspace.tsx`, `MatchHeader.tsx`, `RoomOverlays.tsx`):**
   - Show subtle lifecycle note (`10m idle / 1m after Game Over`) and a **`Close Room`** button for joined seats (`DELETE /api/rooms/{roomId}` -> clear local session -> navigate back to `/`).
3. **Docs Sync:**
   - Update `README.md`, `docs/architecture.md`, and `docs/deployment.md` with the 3-room cap, 1m/10m eviction policy, Room Browser, cold-start wake-up UX, and Render Free `JAVA_OPTS` + AppCDS notes.

**Verification:**
- `apps/server`: `.\apps\server\gradlew.bat -p apps/server clean test bootJar --no-daemon`
- `apps/web`: `npm.cmd run lint; npm.cmd run typecheck; npm.cmd run test:run; npx.cmd next build --webpack`
