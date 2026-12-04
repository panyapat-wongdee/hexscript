# HexScript Round 3 — Security, Parity, Replay, Campaign & Production Hardening Implementation Plan

> **For agentic workers:** Implement sequentially on `main` (or task-by-task with verification after each task). Follow the specification in [2026-12-03-round3-security-parity-and-ux-design.md](file:///d:/my%20resume%20profile/Game/docs/superpowers/specs/2026-12-03-round3-security-parity-and-ux-design.md).

**Goal:** Resolve all High, Medium, and Low findings from the post-Round-2 audit across backend security/DoS/lifecycle, frontend parity/Replay Theater/Campaign/A11y, docs, CI/CD, Docker/Cloud Run, and Vitest coverage.

**Tech Stack:** Java 25 / Spring Boot 4 / Gradle 9.9.2 (`apps/server`), Next.js 16 / React 19 / TypeScript / Vitest (`apps/web`), GitHub Actions, Docker, Cloud Run.

---

## Phase 3A — Backend Security, DoS Prevention & Lifecycle Hardening

### Task 1: Quick Play 2P Fog-of-War & Spectator Open-Observer Policy
**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Modify: `apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/api/StompWebSocketIntegrationTest.java`

**Steps:**
1. In `RoomManager.quickPlay(String playerName)`:
   - Build a 2P Quick-Play `GameConfig` from `GameConfig.defaults(true)` with `fogOfWar = true` and `enableTerrain = true`.
   - Pass `allowSpectators = false` when creating the Quick-Play room, and skip lobbies with `allowSpectators == true` when matching existing 2P lobbies.
2. In `RoomViewProjection.projectLocked(...)`:
   - Set `openObserver = phase == TurnPhase.GAME_OVER || (spectator ? allowSpectators : !Boolean.TRUE.equals(config.fogOfWar()));`.
   - Ensure `vision = (openObserver || spectator) ? Set.of() : computeVisionSet(engine, viewerSeat);`.
3. Update `StompWebSocketIntegrationTest` and `GameSessionTest` to verify:
   - Quick Play creates a 2P Fog+Terrain room with `allowSpectators = false` and rejects `/spectate`.
   - Opted-in spectator rooms (`allowSpectators = true`) give spectators full open-observer state while keeping 2P human players under Fog of War.
4. Run `.\gradlew.bat test` and commit.

---

### Task 2: `PlanParser` `StackOverflowError` Fix + CPU Starvation & `TurnScheduler` Hardening
**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanParser.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanExecutor.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/EvalContext.java`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameEngine.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/TurnScheduler.java`
- Modify: `apps/server/src/test/java/com/hexscript/lang/PlanParserTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/lang/PlanExecutorTest.java`

**Steps:**
1. Lower `PlanParser.MAX_AST_DEPTH` from `256` to `32`.
2. Add expression evaluation metering (`MAX_EXPR_EVALS_PER_TURN = 50_000`) in `EvalContext` / `PlanExecutor` so nested/chained expressions and sensor calls inside loops cannot bypass the turn budget.
3. Add per-seat lazy vision cache (`cachedVision`) in `GameEngine`, invalidated on every state-mutating action (move, invest, collect, shoot, relocate, defeat, ruin claim, turn advance).
4. In `GameSession.executeInstantTurnLocked`, call `observePeakStatsLocked()` once after the synchronous action loop (and on `DEFEAT`/`GAME_OVER`) instead of per action.
5. In `TurnScheduler.createDefaultTaskScheduler()`, set `poolSize = Math.max(2, Math.min(4, Runtime.getRuntime().availableProcessors()))`.
6. Add tests in `PlanParserTest` (deeply nested `((...))` throws `PlanSyntaxException`, not `StackOverflowError`) and `PlanExecutorTest` (expression budget enforcement).
7. Run `.\gradlew.bat test` and commit.

---

### Task 3: Zombie Unconnected Room Eviction, `LOBBY` Disconnect Race & Replay `ruinClaimed` Fix
**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java`

**Steps:**
1. Track `seat0EverConnected` (or `seat.hasEverConnected()`) in `GameSession` / `PlayerSeat`. If `!seat0EverConnected && nowMs - createdAtEpochMs >= UNCONNECTED_JOIN_GRACE_MS` (90,000 ms), treat the room as expired with eviction reason `"UNCONNECTED"` and expose `evictionDeadlineEpochMs` in `RoomViewResponse`.
2. In `GameSession.joinSecondPlayer(...)`, clear `abandonedDeadlineEpochMs = null` so a guest joining a lobby whose host briefly disconnected is not immediately evicted.
3. In `GameSession.recordEventLocked(...)`, detect `ruinClaimed` by checking whether the target tile's terrain transitioned from `TerrainType.RUIN` to `TerrainType.NORMAL` (or `event.message().contains("Ruin bounty")` as fallback), fixing the broken `"Ancient Ruin"` check.
4. Add unit tests verifying unconnected `LOBBY`/`ONE_PLAYER_BOT` eviction at 90s, `joinSecondPlayer` clearing `abandonedDeadlineEpochMs`, and `ruinClaimed == true` in `MatchReplayResponse`.
5. Run `.\gradlew.bat test` and commit.

---

### Task 4: STOMP Heartbeats, Per-Seat STOMP Rate Limiting, TTL/Clock Consistency & `RateLimitFilter` Hardening
**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/config/WebSocketConfig.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomWebSocketController.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomBroadcaster.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java`
- Modify: `apps/server/src/main/java/com/hexscript/config/RateLimitFilter.java`
- Modify: `apps/server/src/main/resources/application.properties`
- Modify: `apps/server/src/test/java/com/hexscript/config/RateLimitFilterTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/api/StompWebSocketIntegrationTest.java`

**Steps:**
1. In `WebSocketConfig`, configure a daemon `ThreadPoolTaskScheduler` bean for broker heartbeats (`15_000ms` in/out).
2. In `RoomWebSocketController`, add a lightweight per-seatToken fixed-window rate limiter for `/plan` (15/10s), `/sync` (10/10s), and `/playback` + `/playback/step` (30/10s), cleaning up stale entries periodically.
3. Pass `idleTtlMs`, `finishedTtlMs`, and `clock` through `RoomManager.viewForSeat(session, viewerSeat)` and use it in `RoomBroadcaster` and `RoomRestController.convertLobbyToBot` / `continueVsBot`.
4. Set `hexscript.ratelimit.trust-forwarded-headers=false` in `application.properties`, and update `RateLimitFilter.isInternalProxyAddress` to handle IPv4-mapped IPv6 addresses (`::ffff:...`).
5. Add unit tests in `RateLimitFilterTest` (IPv4-mapped IPv6 proxy + default `trustForwardedHeaders=false`) and `StompWebSocketIntegrationTest` (STOMP `/sync` rate limit).
6. Run `.\gradlew.bat test` and commit.

---

## Phase 3B — Frontend Parity, Replay Theater, Campaign, A11y & Security

### Task 5: Replay Theater Fixes, Compression, Tile Inspection & Accessibility
**Files:**
- Modify: `apps/web/src/lib/replay.ts`
- Modify: `apps/web/src/components/replay/ReplayWorkspace.tsx`
- Modify: `apps/web/src/app/error.tsx`
- Modify: `apps/web/src/lib/replay.test.ts`
- Modify: `apps/web/src/components/replay/ReplayWorkspace.test.tsx`

**Steps:**
1. In `replay.ts`:
   - In `buildReplayFrameAtCursor`: when `ev.actionType === "DEFEAT"`, clear all remaining tiles owned by the defeated seat to neutral (`ownerSeat: null`, `type: "NEUTRAL"`, `deposit: 0`, `visibility: "NEUTRAL"`).
   - Add async deflate compression helper (`encodeReplayToHashAsync` / `decodeReplayFromHashAsync` with `#replay2=` prefix) while retaining synchronous `#replay=` v1 compatibility.
2. In `ReplayWorkspace.tsx`:
   - Merge the two mount `useEffect`s into one `[initialRoomId]` effect with `AbortController` so cached local replays never trigger redundant fetches and clicking another sidebar replay never gets overwritten.
   - Display match winner/reason badge, `TileInspector` for `selectedTile`, collapsible `finalPlans` viewer, dynamic `activeSeatIndex` from the current event, `<` / `>` step buttons, and keyboard shortcuts (`Space`, `ArrowLeft`, `ArrowRight`).
   - Replace `className="hidden"` on file `<input>` with `sr-only` + focus-within ring on `<label>`, and replace `<Link><Button>` with `<Link className={buttonVariants(...)}>` (also in `apps/web/src/app/error.tsx`).
3. Update `replay.test.ts` and `ReplayWorkspace.test.tsx` to cover `DEFEAT` territory clearing, sidebar selection without re-fetch, step buttons, and `TileInspector` rendering.
4. Run `npx.cmd vitest run`, `npx.cmd eslint`, `npx.cmd tsc --noEmit`, and commit.

---

### Task 6: Campaign / Puzzle Fog-of-War Enforcement & Mission 2/3/5 Fixes
**Files:**
- Modify: `apps/web/src/lib/puzzleEngine.ts`
- Modify: `apps/web/src/lib/turnSimulator.ts`
- Modify: `apps/web/src/lib/puzzles.ts`
- Modify: `apps/web/src/lib/puzzleEngine.test.ts`

**Steps:**
1. In `puzzleEngine.ts`, when `mission.config.fogOfWar` is `true`, compute per-seat vision (owned tiles + neighbors + owned `WATCHTOWER` radius-3) and mask unseen enemy tiles as `visibility: "FOG"` before executing each seat's turn in `turnSimulator.ts`.
2. In `puzzles.ts`:
   - Add explicit `star3MaxTurns` to Missions 1–5 (Mission 2: `parTurns: 5, star3MaxTurns: 4`).
   - Update Mission 5 `botPlan` so when `opp == 0` under Fog of War, the Bot scouts/expands instead of doing nothing.
   - Update Mission 3 and Mission 5 `solutionOutline` starter templates to include a loop/scouting scaffold.
3. Update `puzzleEngine.test.ts` to verify Fog radar blocking in Missions 3/5/9/10 and confirm all 10 `referenceSolution` scripts pass within `star3MaxTurns`.
4. Run `npx.cmd vitest run` and commit.

---

### Task 7: Client–Server Parity (`TileInspector`, Validator, Simulator, `CreateRoomForm`, `gameStore`)
**Files:**
- Modify: `apps/web/src/components/game/TileInspector.tsx`
- Modify: `apps/web/src/components/game/HexBoard.tsx`
- Modify: `apps/web/src/lib/hexscriptValidator.ts`
- Modify: `apps/web/src/lib/turnSimulator.ts`
- Modify: `apps/web/src/components/lobby/CreateRoomForm.tsx`
- Modify: `apps/web/src/lib/api.ts`
- Modify: `apps/web/src/stores/gameStore.ts`
- Modify: `apps/web/src/lib/hexscriptValidator.test.ts`
- Modify: `apps/web/src/lib/turnSimulator.test.ts`
- Modify: `apps/web/src/components/lobby/CreateRoomForm.test.tsx`
- Modify: `apps/web/src/stores/gameStore.test.ts`

**Steps:**
1. `TileInspector.tsx`: compute `Relocate Est.` distance from `cityCenterRow/cityCenterCol` (not `crewRow/crewCol`), and unify Watchtower copy to `Watchtower (Radius 3 Vision)` in both `TileInspector.tsx` and `HexBoard.tsx`.
2. `hexscriptValidator.ts`: enforce `MAX_BINARY_CHAIN = 128` and `MAX_AST_DEPTH = 32`.
3. `turnSimulator.ts`: enforce `MAX_USER_VARIABLES = 128` and throw overflow error on `-INT32_MIN`.
4. `CreateRoomForm.tsx`: validate upper bounds for all 8 config fields using `GAME_CONFIG_LIMITS`, and add helper note on `Allow Spectators` explaining spectators see the full map.
5. `gameStore.ts` & `api.ts`: cancel `lintTimer` in `validateDraftPlan`, pass `AbortSignal` to `api.validatePlan`, and ignore stale deltas where `delta.stateSeq <= (prev.stateSeq ?? 0)`.
6. Add/update unit tests for each parity fix, run Vitest + tsc + eslint, and commit.

---

### Task 8: `HexBoard` Arrow-Key Navigation, Mobile UX, `RoomBrowser` & Next.js Security/Routing
**Files:**
- Modify: `apps/web/src/components/game/HexBoard.tsx`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Modify: `apps/web/src/components/lobby/RoomBrowser.tsx`
- Modify: `apps/web/next.config.ts`
- Modify: `apps/web/src/app/play/[roomId]/page.tsx`
- Modify: `apps/web/src/components/game/HexBoard.test.tsx`
- Modify: `apps/web/src/components/game/PlayWorkspace.test.tsx`

**Steps:**
1. `HexBoard.tsx`: add `focusedTile` state and `ArrowUp`/`ArrowDown`/`ArrowLeft`/`ArrowRight`/`Home`/`End` handling in `handleTileKeyDown`, moving roving `tabIndex={0}` and calling `.focus()` on the destination tile `<g>`.
2. `PlayWorkspace.tsx`: render `PlaybackControls` on mobile when on the `Board` tab during `EXECUTING`/`paused`, and disable mobile `Simulate` button during `EXECUTING`.
3. `RoomBrowser.tsx`: disable `Spectate` when `(room.spectatorCount ?? 0) >= 3`.
4. `next.config.ts`: add `Strict-Transport-Security` and `Content-Security-Policy` headers.
5. `apps/web/src/app/play/[roomId]/page.tsx`: wrap `decodeURIComponent(roomId)` in `try/catch` (calling `notFound()` on error) and export `generateMetadata` with `robots: { index: false, follow: false }`.
6. Update `HexBoard.test.tsx` (arrow-key navigation) and `PlayWorkspace.test.tsx` (mobile playback controls & simulate disabled during executing). Run tests + `next build` and commit.

---

## Phase 3C — Docs, CI/CD, Docker/Cloud Run & Test Coverage

### Task 9: Documentation, CI/CD, Docker & Cloud Run Hardening
**Files:**
- Modify: `docs/language-spec.md`
- Modify: `docs/architecture.md`
- Modify: `docs/deployment.md`
- Modify: `apps/web/src/app/how-to-play/page.tsx`
- Modify: `.github/workflows/ci.yml`
- Modify: `apps/server/Dockerfile`
- Modify: `apps/web/Dockerfile`
- Modify: `deploy/cloudrun-service.yaml`

**Steps:**
1. Update `docs/language-spec.md` and `how-to-play/page.tsx` to document Fog-of-War & `OBSTACLE` scoping on `opponent` and `nearby`.
2. Update `docs/architecture.md` with `/app/rooms/{roomId}/resign`, `/api/health` (`activeRooms`, `503 SHUTTING_DOWN`), Quick Play defaults, and spectator open-observer policy.
3. Update `docs/deployment.md` with `HEXSCRIPT_RATELIMIT_TRUST_FORWARDED_HEADERS=true` for reverse proxies.
4. Add `permissions: { contents: read }` and `concurrency` (`cancel-in-progress: true`) to `.github/workflows/ci.yml`.
5. Pin concrete base image tags in `apps/server/Dockerfile` and `apps/web/Dockerfile`, and set Cloud Run `JAVA_OPTS` (`-Xms256m -Xmx512m -XX:+UseG1GC -XX:+ExitOnOutOfMemoryError`) + `HEXSCRIPT_RATELIMIT_TRUST_FORWARDED_HEADERS=true` in `deploy/cloudrun-service.yaml`.
6. Commit.

---

### Task 10: Frontend Component Vitest Coverage
**Files:**
- Create: `apps/web/src/components/game/MatchHeader.test.tsx`
- Create: `apps/web/src/components/game/PlaybackControls.test.tsx`
- Create: `apps/web/src/components/game/PlayerHudCards.test.tsx`
- Create: `apps/web/src/components/game/ActionFeed.test.tsx`
- Create: `apps/web/src/components/game/RoomOverlays.test.tsx`
- Create: `apps/web/src/components/lobby/JoinRoomForm.test.tsx`
- Create: `apps/web/src/components/lobby/ServerWakeupOverlay.test.tsx`
- Create: `apps/web/src/components/game/HexScriptCheatSheet.test.tsx`

**Steps:**
1. Write concise, behavior-focused unit tests for each of the 8 components covering key interactive flows, permissions, error/fog states, and accessibility roles.
2. Run full verification suite:
   - Backend: `.\gradlew.bat test`
   - Frontend: `npx.cmd eslint .`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, `npm.cmd run build`
3. Commit.
