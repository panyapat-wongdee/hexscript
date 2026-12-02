# Post-Phase-3 Hardening, Sync, UX, Simulator Parity & Docs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (or subagent-driven-development) to implement this plan task-by-task cleanly with TDD.

**Goal:** Resolve all security/DoS, multiplayer sync/Fog, client state/telemetry, `/puzzles`/simulator parity, Lobby/A11y, documentation, and CI improvements identified in the post-Phase-3 full-stack audit.

**Architecture:** Preserve single-instance `RoomManager` + STOMP/REST architecture and existing REST smoke-test behavior (`RoomManagerTest` connected default) while tightening `RateLimitFilter`, bounding `PlanExecutor` / `GameConfig`, revealing `GAME_OVER` boards & live `spectatorCount` deltas, preserving `reconnectRoom` drafts, upgrading `/puzzles` UX, and bringing all docs/CI into 100% parity.

**Tech Stack:** Java 25 LTS, Spring Boot 4.2.0, Gradle 9.9.2, JUnit 5; Next.js 16, React 19, TypeScript strict, Zustand, Vitest + Testing Library, ESLint 9.

---

## Task 1: Backend Security, Rate Limiting, DoS Caps & Lazy Room Eviction (TDD)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/config/RateLimitFilter.java`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameConfig.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanExecutor.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `deploy/cloudrun-service.yaml`
- Modify: `apps/server/src/test/java/com/hexscript/config/RateLimitFilterTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/engine/GameEngineTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/lang/PlanExecutorTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java`

- [ ] **Step 1: Write failing server tests for Task 1**
  - `RateLimitFilterTest`:
    - `X-Forwarded-For: "198.51.100.77, 203.0.113.10"` resolves to rightmost client IP `203.0.113.10` (blocks leftmost spoof header rotation), while `"203.0.113.10, 10.0.0.1"` skips private hop and still picks `203.0.113.10`.
    - `trustForwardedHeaders = false` ignores `X-Forwarded-For` and uses `remoteAddr`.
    - Hard `MAX_BUCKETS` cap evicts oldest entries even when all entries are non-stale (`clock` stationary across 2,500 distinct IPs -> `bucketCount() <= MAX_BUCKETS`).
    - Rules enforce caps on `POST /api/rooms/{id}/rematch`, `/bot-fill`, `/continue-bot` (`10/min`), and `GET /api/rooms/{id}` (`120/min`).
  - `GameEngineTest`: `GameConfig` rejects `maxStatementsPerTurn > 50_000`.
  - `PlanExecutorTest`: alternating `assign + move` loop exceeding `5 * maxStepsPerTurn` stops cleanly with `isStepLimitReached() == true` and `PlanAction.done()`, while 10,000-iteration action loop (`capsWhileLoopAt10000Iterations...`) still passes.
  - `RoomManagerTest`: `listRoomSummaries()` evicts expired `GAME_OVER` / idle rooms immediately before returning summaries.

- [ ] **Step 2: Run targeted Gradle tests to observe failures**
  - `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.config.RateLimitFilterTest --tests com.hexscript.lang.PlanExecutorTest --tests com.hexscript.room.RoomManagerTest --tests com.hexscript.engine.GameEngineTest --no-daemon` (`BypassSandbox: true`).

- [ ] **Step 3: Implement Task 1 production changes**
  - Implement right-to-left non-internal IP resolution + `trustForwardedHeaders` option + hard bucket eviction cap + new endpoint rules in `RateLimitFilter.java`.
  - Add `GameConfig.MAX_STATEMENTS_PER_TURN = 50_000` check.
  - Add `totalStatementsThisTurn` turn ceiling (`Math.max(maxStepsPerTurn, Math.min(250_000L, (long) maxStepsPerTurn * 5L))`) in `PlanExecutor.java`.
  - Call `evictExpiredRooms(clock.millis())` in `RoomManager.listRoomSummaries()`.
  - Add clear scaling/throttling comments to `deploy/cloudrun-service.yaml`.

- [ ] **Step 4: Re-run targeted Gradle tests and verify PASS.**

---

## Task 2: Backend Multiplayer Sync, `GAME_OVER` Reveal, `spectatorCount` & Rematch (TDD)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomDeltaMessage.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomBroadcaster.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java`
- Modify: `apps/server/src/test/java/com/hexscript/room/RoomViewProjectionTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/room/RoomBroadcasterTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`

- [ ] **Step 1: Write failing tests for Task 2**
  - `RoomViewProjectionTest`: defeated player in Fog-of-War (`TWO_PLAYER_ONLINE` and `1P fogOfWar`) sees full board (`FOG` count == 0) and unredacted `DEFEAT` event once `phase == TurnPhase.GAME_OVER`, while still strictly masked before `GAME_OVER`.
  - `RoomBroadcasterTest`: `buildDelta` emits `spectatorCount` and `allowSpectators`, and `clearRoomBaselines` does not leave orphaned lock split races.
  - `GameSessionTest`:
    - `rematch` resets `speed` back to `PlaybackSpeed.X1`.
    - `summaryView` returns Seat 0's `BotDifficulty` when Seat 0 was replaced via `continueVsBot`.
    - `addSpectator` / `removeSpectator` increment `stateSeq`.
  - `RoomRestControllerTest`: verify `spectateRoom` / `leaveSpectate` trigger `broadcaster.broadcastRoomState`.

- [ ] **Step 2: Run targeted Gradle tests to observe failures.**

- [ ] **Step 3: Implement Task 2 changes**
  - Update `RoomViewProjection.projectLocked` (`openObserver = spectator || phase == TurnPhase.GAME_OVER || ...`).
  - Add `spectatorCount` and `allowSpectators` to `RoomDeltaMessage` (keeping existing overloaded constructor) + `RoomBroadcaster.buildDelta`.
  - Synchronize `RoomBroadcaster.clearRoomBaselines` on `roomLocks.get(roomId)` without dropping live locks; let `retainActiveRooms` remove finished/closed room locks cleanly.
  - Reset `speed = PlaybackSpeed.X1` in `GameSession.rematch`, fix `summaryView()` bot difficulty lookup across all seats, increment `stateSeq` on `addSpectator`/`removeSpectator` (+ spectator disconnect expiry in `processPresenceAndTimeouts`), and broadcast state on `RoomRestController.spectateRoom` & `leaveSpectate`.

- [ ] **Step 4: Run full server suite (`.\apps\server\gradlew.bat -p apps/server test --no-daemon`) to verify zero regressions.**

---

## Task 3: Frontend Store, `PlayWorkspace`, `MatchHeader` & Telemetry (TDD)

**Files:**
- Modify: `apps/web/src/types/hexscript.ts`
- Modify: `apps/web/src/stores/gameStore.ts`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Modify: `apps/web/src/components/game/HexScriptEditor.tsx`
- Modify: `apps/web/src/components/game/MatchHeader.tsx`
- Modify: `apps/web/src/stores/__tests__/gameStore.test.ts`
- Modify: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`
- Modify: `apps/web/src/components/game/__tests__/HexScriptEditor.test.tsx`

- [ ] **Step 1: Write failing Vitest tests for Task 3**
  - `gameStore.test.ts`:
    - Rematch transition (`GAME_OVER -> INIT_PLANNING`) resets `selectedTile`, `highlightedTile`, `activeEmote`, and `errorBanner`.
    - Duplicate/stale delta (`delta.stateSeq <= prev.stateSeq`) is ignored without publishing `/sync`.
    - Delta updates `spectatorCount` and `allowSpectators`.
    - `reconnectRoom()` keeps existing `room`, `draftPlan`, `isDirty`, and `selectedTile` intact while fetching/reconnecting.
  - `PlayWorkspace.test.tsx` & `HexScriptEditor.test.tsx`:
    - `PlayWorkspace` passes accurate `crewDeposit` (`crewTile?.deposit`) and `centerDeposit` (`centerTile?.deposit`) to `HexScriptEditor`.
    - `MatchHeader` renders `"Unlimited"` ONLY when `unlimitedTimers={true}`; shows neutral `"Timed · Standby"` / `"Match Ended"` (`data-testid="header-timer-status"`) when `unlimitedTimers={false}` and `phaseDeadlineEpochMs === null`.
    - Dead spectator token cleans up on `ROOM_NOT_FOUND` / initial `STOMP_ERROR`; fatal error banner when `room !== null` includes `"Clear Local Seat & Rejoin"`.
    - Local `rematchError` / `botFillError` clears cleanly when `rematch` succeeds or `stateSeq` advances out of `GAME_OVER`.

- [ ] **Step 2: Run targeted Vitest tests to verify failures.**

- [ ] **Step 3: Implement Task 3 changes in `hexscript.ts`, `gameStore.ts`, `PlayWorkspace.tsx`, `HexScriptEditor.tsx`, `MatchHeader.tsx`.**

- [ ] **Step 4: Re-run targeted Vitest tests and verify PASS.**

---

## Task 4: `/puzzles` UX, Simulator Parity & Board VFX/SFX (TDD)

**Files:**
- Modify: `apps/web/src/lib/turnSimulator.ts`
- Modify: `apps/web/src/components/puzzles/PuzzleWorkspace.tsx`
- Modify: `apps/web/src/lib/__tests__/turnSimulator.test.ts`
- Modify: `apps/web/src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`

- [ ] **Step 1: Write failing tests for Task 4**
  - `turnSimulator.test.ts`: hitting step limit emits a `DONE` action step in `steps` with `stepLimitReached === true`, while 10,000-iteration/segment loops respect per-action segment + turn budget parity.
  - `PuzzleWorkspace.test.tsx`:
    - Clicking `"Check Syntax"` renders immediate validation feedback (valid confirmation or error summary).
    - Editing `draftPlan` while paused mid-`EXECUTING` and clicking `Play` or `Step` recompiles and runs the updated script cleanly.
    - Renders sound mute toggle button (`Play` cues SFX on actions unless muted) and `HexBoard` receives `vfxEffects` + `followAction`.
    - ARIA checks (`aria-pressed` on mission buttons & speed buttons, `aria-expanded` on `Show Hint`, `role="status"` on outcome banner, `role="group"` on speed selector) and `flex-wrap` on telemetry header.

- [ ] **Step 2: Run targeted Vitest tests to verify failures.**

- [ ] **Step 3: Implement Task 4 changes in `turnSimulator.ts` and `PuzzleWorkspace.tsx`.**

- [ ] **Step 4: Re-run targeted Vitest tests and verify PASS.**

---

## Task 5: Lobby, Join Gate, `CreateRoomForm`, `RoomBrowser` & WAI-ARIA `Tabs` (TDD)

**Files:**
- Modify: `apps/web/src/components/ui/tabs.tsx`
- Modify: `apps/web/src/components/lobby/LobbyClient.tsx`
- Modify: `apps/web/src/components/lobby/CreateRoomForm.tsx`
- Modify: `apps/web/src/components/lobby/RoomBrowser.tsx`
- Modify: `apps/web/src/components/game/RoomOverlays.tsx`
- Modify: `apps/web/src/components/lobby/__tests__/LobbyClient.test.tsx`
- Modify: `apps/web/src/components/lobby/__tests__/CreateRoomForm.test.tsx`
- Modify: `apps/web/src/components/lobby/__tests__/RoomBrowser.test.tsx`

- [ ] **Step 1: Write failing Vitest tests for Task 5**
  - `LobbyClient.test.tsx`:
    - Change Name modal traps `Tab` / `Shift+Tab` focus and restores focus to `Change Name` button on close.
    - Stale `recentSession` missing from live `fetchRooms()` response is automatically pruned and hidden.
    - `TabsTrigger` supports `ArrowLeft` / `ArrowRight` / `Home` / `End` keyboard switching with roving `tabIndex`.
  - `CreateRoomForm.test.tsx`: `maxStatementsPerTurn` enforces max `50_000`; `enableTerrain`/`fogOfWar` sync cleanly with `custom` archetype badge; responsive `grid-cols-1 sm:...` classes present.
  - `RoomBrowser.test.tsx`: callsign label clarifies player/spectator naming and expired deadline renders `"Closing..."` rather than `"Closes in 0s"`.
  - `PlayWorkspace.test.tsx`: `JoinRoomGate` initializes callsign from `loadPlayerName()` when saved.

- [ ] **Step 2: Run targeted Vitest tests to verify failures.**

- [ ] **Step 3: Implement Task 5 UI/A11y updates.**

- [ ] **Step 4: Re-run targeted Vitest tests and verify PASS.**

---

## Task 6: Documentation, In-App Guide, Language Tooling, Presets & CI (TDD where applicable)

**Files:**
- Modify: `docs/language-spec.md`
- Modify: `docs/deployment.md`
- Modify: `docs/architecture.md`
- Modify: `README.md`
- Modify: `apps/web/src/app/how-to-play/page.tsx`
- Modify: `apps/web/src/components/game/HexScriptCheatSheet.tsx`
- Modify: `apps/web/src/lib/hexscriptLanguage.ts`
- Modify: `apps/web/src/lib/presets.ts`
- Modify: `.github/workflows/ci.yml`
- Modify: `apps/web/src/app/how-to-play/__tests__/page.test.tsx`
- Modify: `apps/web/src/lib/__tests__/presets.test.ts`
- Modify: `apps/web/src/lib/__tests__/hexscriptLanguage.test.ts`

- [ ] **Step 1: Write/update frontend tests**
  - `how-to-play/__tests__/page.test.tsx`: assert `GOLD_VEIN`, `OBSTACLE`, `canmove`, `Fog Practice`, `min`/`max`/`abs`, and `int` info are rendered.
  - `presets.test.ts`: validate all presets including new `"terrain-safe-scout"` preset with `canmove`, `>=`, `&&`, and `min`.
  - `hexscriptLanguage.test.ts`: verify accurate `canmove`/`move`/`int` completion docs and Monarch operator splitting on `!(x==1)` / `10+-5`.

- [ ] **Step 2: Update code & docs**
  - Fix `docs/language-spec.md` direction example (`1..6`), Terrain (`GOLD_VEIN`/`OBSTACLE`), `canmove`, radar formulas, action costs, Fog independence, and `int`.
  - Update `how-to-play/page.tsx`, `HexScriptCheatSheet.tsx`, `hexscriptLanguage.ts`, `presets.ts`.
  - Fix `docs/deployment.md` numbering & relative `../deploy/cloudrun-service.yaml` link; bring `docs/architecture.md` & `README.md` up to date.
  - Update `.github/workflows/ci.yml` (`build` before `typecheck` or `next typegen`, `/puzzles` Docker smoke test, `deploy/cloudrun-service.yaml` check).

- [ ] **Step 3: Full verification gates across backend and frontend:**
  - `.\apps\server\gradlew.bat -p apps/server clean test bootJar --no-daemon` (`BypassSandbox: true`)
  - `npm.cmd --prefix apps/web run lint`
  - `npm.cmd --prefix apps/web run typecheck`
  - `npm.cmd --prefix apps/web run test:run`
  - `.\node_modules\.bin\next.cmd build --webpack` (inside `apps/web`, `BypassSandbox: true`)
  - `git status` & clean task commits on `main`.
