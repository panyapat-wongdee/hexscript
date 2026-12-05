# Round 8: Anti-Stall, Parity, Accessibility & Infrastructure Polish — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve all Round 8 audit findings (1 High, 6 Medium, 10 Low, and Nice-to-have) across `apps/server`, `apps/web`, Docker/Next.js config, and docs with full unit test coverage and green CI.

**Architecture:** Changes split cleanly into 6 self-contained tasks across 3 independent tracks: (1–2) Backend anti-stall, scheduler fairness, concurrency & terrain BFS; (3–5) Frontend zero-suppression, parity, reconnect UX, and accessibility; (6) Docker hardening, CSP tightening, and documentation sync. Every task is independently testable and commits cleanly to `main`.

**Tech Stack:** Java 25 LTS, Spring Boot 4.2.0, Gradle 9.9.3, JUnit 5; Node 24 LTS, Next.js 16.4.6, React 19, TypeScript 5.9, Vitest 5.1.2, ESLint 10.16.0, Motion 14.14.0.

**Spec:** [2026-12-05-round8-anti-stall-parity-a11y-and-infra-polish-design.md](../specs/2026-12-05-round8-anti-stall-parity-a11y-and-infra-polish-design.md)

## Global Constraints

- Strictly Serverless / Zero-DB in `apps/server` (no DB, JPA, Redis, or Actuator).
- `GameSession.lock` remains a strict leaf lock (never invoke `RoomManager`, `RoomBroadcaster`, or `SimpMessagingTemplate` while holding `lock`).
- Zero `any`, `@ts-ignore`, `@ts-expect-error`, or `@ts-nocheck` anywhere in `apps/web/src`.
- Node 24 LTS and Java 25 LTS alignment preserved across CI, Dockerfiles, and docs.
- Every task must pass its targeted unit tests before committing; final verification runs full backend tests, frontend lint/typecheck/tests/build/audit, and GitHub CI.

## Review Focus

- Timed `TWO_PLAYER_ONLINE` players must still be able to change playback **speed** (`X1`/`X2`/`X4`/`INSTANT`) and send `paused = false`, even though `paused = true` and `stepSinglePlayback` are rejected — pinned by Task 1 tests.
- Casual `TWO_PLAYER_ONLINE` with `unlimitedTimers = true` and all `ONE_PLAYER_BOT` matches must retain pause and single-step debugging — pinned by Task 1 & Task 3 tests.
- `INSTANT` execution with a tight wall-clock budget must always execute at least 1 action per tick so turns never livelock on slow CPUs — pinned by Task 1 tests.
- `ServerWakeupOverlay` must restore focus cleanly when unmounted/closed and not throw if `previousFocus` was removed from the DOM — pinned by Task 5 tests.
- Removing `https:` / `wss:` from `next.config.ts` production fallback must not break `docker-ci` live CSP checks or builds where `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_WS_URL` are explicitly set — pinned by Task 6 tests & CI.

---

### Task 1: Backend Anti-Stall & Scheduler Fairness (`apps/server`)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java:115-125,1013-1072,1417-1443`
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanExecutor.java:24-30`
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/lang/PlanExecutorTest.java`

**Interfaces:**
- Produces:
  - `GameSession.setPlayback(int seatIndex, Boolean paused, PlaybackSpeed speed, long nowMs)` rejects `Boolean.TRUE.equals(paused)` when `mode == GameMode.TWO_PLAYER_ONLINE && !config.unlimitedTimers()`.
  - `GameSession.stepSinglePlayback(int seatIndex, long nowMs)` rejects when `mode == GameMode.TWO_PLAYER_ONLINE && !config.unlimitedTimers()`.
  - `PlanExecutor` tightened caps: `5_000` / `25_000L` sensor evals, `50_000` / `250_000L` expr evals.
  - `GameSession` `INSTANT` slice budget: `MAX_INSTANT_TICK_NANOS = 20_000_000L` (always runs ≥1 step).

- [ ] **Step 1: Write failing tests in `GameSessionTest.java` and `PlanExecutorTest.java`**
  - `timedTwoPlayerOnlineRejectsPauseAndStepButAllowsSpeedChange`: create timed `TWO_PLAYER_ONLINE` room (`unlimitedTimers = false`), join Seat 1, submit both plans, assert `setPlayback(0, true, null, now)` throws `IllegalRoomStateException`, `stepSinglePlayback(0, now)` throws `IllegalRoomStateException`, while `setPlayback(0, null, PlaybackSpeed.X4, now)` and `setPlayback(0, false, PlaybackSpeed.INSTANT, now)` succeed.
  - `unlimitedTwoPlayerOnlineStillAllowsPauseAndStep`: create `TWO_PLAYER_ONLINE` room with `unlimitedTimers = true`, assert `setPlayback(0, true, null, now)` and `stepSinglePlayback(0, now)` succeed during `EXECUTING`.
  - `tightenedSensorEvalCeilingTriggersRuntimeError`: in `PlanExecutorTest.java`, execute a tight loop calling `opponent` > `5_000` times in one action segment and assert `RUNTIME_ERROR` is produced before hitting old `50_000` cap.

- [ ] **Step 2: Run targeted Gradle tests to verify they fail**
  - Run: `.\gradlew.bat test --tests "com.hexscript.room.GameSessionTest" --tests "com.hexscript.lang.PlanExecutorTest"` (in `apps/server`)
  - Expected: FAIL on the new assertions.

- [ ] **Step 3: Implement guards in `GameSession.java` and caps in `PlanExecutor.java`**
  - In `GameSession.java`:
    - Add `private static final long MAX_INSTANT_TICK_NANOS = 20_000_000L;`.
    - Add helper `isPauseDisabledLocked()` returning `mode == GameMode.TWO_PLAYER_ONLINE && !config.unlimitedTimers()`.
    - In `setPlayback`: if `Boolean.TRUE.equals(paused) && isPauseDisabledLocked()`, throw `new IllegalRoomStateException("Pause is disabled in timed 2-player online matches")`.
    - In `stepSinglePlayback`: if `isPauseDisabledLocked()`, throw `new IllegalRoomStateException("Single-step playback is disabled in timed 2-player online matches")`.
    - In `stepExecutionLocked` (`INSTANT` branch): capture `long startedNanos = System.nanoTime();` and add `(steps == 0 || System.nanoTime() - startedNanos < MAX_INSTANT_TICK_NANOS)` to the `while` condition.
  - In `PlanExecutor.java`: update `MAX_SENSOR_EVALS_PER_ACTION = 5_000`, `MAX_TOTAL_TURN_SENSOR_EVALS = 25_000L`, `MAX_EXPR_EVALS_PER_ACTION = 50_000`, `MAX_TOTAL_TURN_EXPR_EVALS = 250_000L`.

- [ ] **Step 4: Run targeted tests to verify pass**
  - Run: `.\gradlew.bat test --tests "com.hexscript.room.GameSessionTest" --tests "com.hexscript.lang.PlanExecutorTest"`
  - Expected: PASS.

- [ ] **Step 5: Commit**
  - Commit message: `fix(server): prevent timed 2P pause stalling and bound INSTANT scheduler ticks`

---

### Task 2: Backend Concurrency, Cleanup, Terrain O(6) & Gradle 9 Polish (`apps/server`)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/config/WebSocketPresenceListener.java:60-66`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomBroadcaster.java:105-114`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java:189-197`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java:1781-1795`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java` (expose package-private `projectLocked(GameSession, int)`)
- Modify: `apps/server/src/main/java/com/hexscript/engine/Territory.java:228-235`
- Modify: `apps/server/build.gradle:20-31`
- Test: `apps/server/src/test/java/com/hexscript/engine/TerritoryTest.java` (or existing terrain test), `apps/server/src/test/java/com/hexscript/room/RoomBroadcasterTest.java`, `apps/server/src/test/java/com/hexscript/config/WebSocketPresenceListenerTest.java`

**Interfaces:**
- Produces:
  - `RoomViewProjection.projectLocked(GameSession session, int viewerSeat)` (package-private, caller must hold `session.lock`).
  - `RoomBroadcaster.clearRoomBaselines(String roomId)` removes the lock entry cleanly without allocating a new lock for closed rooms.

- [ ] **Step 1: Write failing tests**
  - In `WebSocketPresenceListenerTest`: verify `onSessionConnected` does NOT invoke `seatTokenChannelInterceptor.clearSession(wsSessionId)`, while `onSessionDisconnect` DOES.
  - In `RoomBroadcasterTest`: verify `clearRoomBaselines("CLOSED")` does not leave an entry in `roomLocks` (or repeated clear calls for unknown rooms do not grow `roomLocks`).
  - In `TerritoryTest`: verify 30×30 `enableTerrain = true` symmetric terrain generation completes cleanly with no obstacle on/adjacent to spawns and all non-obstacle tiles reachable.

- [ ] **Step 2: Run targeted tests to verify failure**
  - Run: `.\gradlew.bat test --tests "com.hexscript.config.WebSocketPresenceListenerTest" --tests "com.hexscript.room.RoomBroadcasterTest"`

- [ ] **Step 3: Implement backend fixes & Gradle 9 launcher declaration**
  - Remove `seatTokenChannelInterceptor.clearSession(wsSessionId)` from `WebSocketPresenceListener.onSessionConnected`.
  - In `RoomBroadcaster.clearRoomBaselines`: use `Object roomLock = roomLocks.remove(roomId);` — if non-null, synchronize on `roomLock` while removing snapshots; if null, remove matching entries directly from `lastSnapshotsByPrincipal`.
  - Remove duplicate `broadcaster.clearRoomBaselines(...)` from `RoomRestController.closeRoom`.
  - In `RoomViewProjection`: ensure `projectLocked(GameSession, int)` is package-private and call it from `GameSession.replayAtGameOver` (already holding `this.lock`).
  - In `Territory.isAdjacentOrEqualToAny`: replace `HexGrid.shortestDistance(...) <= 1` with `coord.equals(spawn) || HexGrid.neighbors(rows, cols, spawn.row(), spawn.col()).contains(coord)`.
  - In `apps/server/build.gradle`: add `testRuntimeOnly 'org.junit.platform:junit-platform-launcher'`.

- [ ] **Step 4: Run full backend test suite**
  - Run: `.\gradlew.bat test` (in `apps/server`)
  - Expected: All backend tests PASS.

- [ ] **Step 5: Commit**
  - Commit message: `fix(server): remove WS connect clear race, orphan room locks, and BFS adjacency overhead`

---

### Task 3: Frontend Zero-Suppression & Backend Parity (`apps/web`)

**Files:**
- Modify: `apps/web/src/components/game/__tests__/HexBoard.test.tsx:396-402`
- Modify: `apps/web/src/components/game/PlaybackControls.tsx:11-84,121-159`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx:410-436,650-665`
- Modify: `apps/web/src/lib/turnSimulator.ts:816-825`
- Modify: `apps/web/src/lib/storage.ts:240-265`
- Modify: `apps/web/src/components/lobby/LobbyClient.tsx:588-596,715-723`
- Modify: `apps/web/src/components/lobby/CreateRoomForm.tsx:470-478`
- Modify: `apps/web/src/components/game/RoomOverlays.tsx:291-299`
- Test: `apps/web/src/components/game/__tests__/PlaybackControls.test.tsx`, `apps/web/src/lib/__tests__/turnSimulator.test.ts`, `apps/web/src/lib/__tests__/storage.test.ts`

**Interfaces:**
- Produces:
  - `MAX_PLAYER_NAME_LENGTH = 24` exported from `apps/web/src/lib/storage.ts`.
  - `canPausePlayback(mode: GameMode, phase: TurnPhase, viewerSeat: number, activeSeatIndex: number, unlimitedTimers?: boolean): boolean` exported from `PlaybackControls.tsx`.

- [ ] **Step 1: Write failing tests**
  - `PlaybackControls.test.tsx`: assert Pause & Step are disabled in `TWO_PLAYER_ONLINE` when `unlimitedTimers` is `false` (while speed buttons stay enabled), and enabled when `unlimitedTimers` is `true` or in `ONE_PLAYER_BOT`.
  - `turnSimulator.test.ts`: assert an empty block `{}` consumes 1 statement in `executedStatements` (matching Java `PlanExecutor`).
  - `storage.test.ts`: assert `savePlayerName("A".repeat(32))` truncates to 24 chars (`MAX_PLAYER_NAME_LENGTH`).

- [ ] **Step 2: Run targeted Vitest tests to verify failure**
  - Run: `npx.cmd vitest run src/components/game/__tests__/PlaybackControls.test.tsx src/lib/__tests__/turnSimulator.test.ts src/lib/__tests__/storage.test.ts` (in `apps/web`)

- [ ] **Step 3: Implement changes**
  - Replace lines 398–399 of `HexBoard.test.tsx` with `Reflect.deleteProperty(globalThis, "PointerEvent");`.
  - Export `canPausePlayback` in `PlaybackControls.tsx`, add optional `unlimitedTimers?: boolean` prop (default `false`), disable Pause/Step buttons when `!canPausePlayback(...)` with tooltip `"Pause is disabled in timed 2P Online matches"`, and pass `unlimitedTimers={room.config.unlimitedTimers}` + guard keyboard shortcuts in `PlayWorkspace.tsx`.
  - Increment `segmentStatements++` and `ctx.executedStatements++` in empty `case "block"` in `turnSimulator.ts`.
  - Export `MAX_PLAYER_NAME_LENGTH = 24` in `storage.ts` and apply `maxLength={MAX_PLAYER_NAME_LENGTH}` across `LobbyClient.tsx`, `CreateRoomForm.tsx`, and `RoomOverlays.tsx`.

- [ ] **Step 4: Run targeted tests + grep suppression check**
  - Run targeted tests + verify zero matches for `@ts-expect-error|@ts-ignore|@ts-nocheck` in `apps/web/src`.

- [ ] **Step 5: Commit**
  - Commit message: `fix(web): remove ts-expect-error and align pause, empty-block, and name-length parity`

---

### Task 4: Frontend Reconnect UX, Abort Cleanup & HexBoard Width Consistency (`apps/web`)

**Files:**
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx:274-294,885-895,1356-1385`
- Modify: `apps/web/src/components/game/MatchHeader.tsx:438-450,597-606`
- Modify: `apps/web/src/components/game/HexBoard.tsx:555-586,665-676`
- Test: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`, `apps/web/src/components/game/__tests__/MatchHeader.test.tsx`

**Interfaces:**
- Consumes: `fetchRoomReplay(roomId, signal, seatToken)` in `apps/web/src/lib/api.ts`.

- [ ] **Step 1: Write failing tests**
  - `PlayWorkspace.test.tsx`: when `!room` and `connectionStatus === "disconnected"` (e.g., after cancelling wakeup), assert the Reconnect button is rendered and the spinning loader / `"Connecting to Room"` copy is NOT rendered.
  - `MatchHeader.test.tsx`: assert the Reconnect button renders when `connectionStatus === "disconnected"` (as well as `"error"`), and emote toast has `role="status"` and `aria-live="polite"`.

- [ ] **Step 2: Run targeted tests to verify failure**
  - Run: `npx.cmd vitest run src/components/game/__tests__/PlayWorkspace.test.tsx src/components/game/__tests__/MatchHeader.test.tsx`

- [ ] **Step 3: Implement fixes**
  - In `PlayWorkspace.tsx`:
    - Wire `AbortController` in the `GAME_OVER` `fetchRoomReplay` effect and `controller.abort()` in the cleanup return.
    - Replace `errorBanner?.code === "STOMP_ERROR"` with `errorBanner?.code === "CONNECTION_ERROR"`.
    - In the `!room` connecting card (`L1356-1385`): show `WifiOff` (non-spinning) + `"Disconnected from Room ..."` / `"Connection Error"` when `connectionStatus === "disconnected" || connectionStatus === "error"`, and render the Reconnect button when `(connectionStatus === "error" || connectionStatus === "disconnected") && !fatalSessionError`.
  - In `MatchHeader.tsx`:
    - Gate Reconnect button on `(connectionStatus === "error" || connectionStatus === "disconnected") && onReconnect`.
    - Remove dead `animate-in fade-in slide-in-from-right-2` classes from `emote-toast` and add `role="status" aria-live="polite"`.
  - In `HexBoard.tsx`: extract `measureInnerWidth(container: HTMLElement): number` and call it from `updateWidth`, `handleWheel`, and `syncContainerWidth`.

- [ ] **Step 4: Run targeted tests to verify pass**
  - Run: `npx.cmd vitest run src/components/game/__tests__/PlayWorkspace.test.tsx src/components/game/__tests__/MatchHeader.test.tsx src/components/game/__tests__/HexBoard.test.tsx`

- [ ] **Step 5: Commit**
  - Commit message: `fix(web): fix disconnected reconnect UX, replay fetch abort, and HexBoard zoom width`

---

### Task 5: Frontend Accessibility & Vitest Node Environment Speedup (`apps/web`)

**Files:**
- Modify: `apps/web/src/components/lobby/ServerWakeupOverlay.tsx`
- Modify: `apps/web/src/components/game/HexBoard.tsx:1218-1226`
- Modify: `apps/web/src/components/replay/ReplayWorkspace.tsx:246-282,358-371`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx:553-595`
- Modify: pure-logic test files in `apps/web/src/lib/__tests__/` (add `// @vitest-environment node` header where DOM-free)
- Test: `apps/web/src/components/lobby/__tests__/ServerWakeupOverlay.test.tsx`, `apps/web/src/components/replay/__tests__/ReplayWorkspace.test.tsx`, `apps/web/src/components/game/__tests__/HexBoard.test.tsx`

**Interfaces:**
- Consumes: `useReducedMotion` from `motion/react`.

- [ ] **Step 1: Write failing tests**
  - `ServerWakeupOverlay.test.tsx`: assert `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, pressing `Escape` calls `onCancel`, Cancel button receives focus on open, and focus is restored on close.
  - `ReplayWorkspace.test.tsx`: assert `<main>` landmark exists, `statusMessage` has `role="status"` and `aria-live="polite"`, and *"Show Final Scripts"* button has `aria-expanded`.
  - `PlayWorkspace.test.tsx`: assert mobile tabs have `aria-controls`, corresponding `role="tabpanel"`, and `ArrowRight`/`ArrowLeft` keyboard switching.

- [ ] **Step 2: Run targeted tests to verify failure**
  - Run: `npx.cmd vitest run src/components/lobby/__tests__/ServerWakeupOverlay.test.tsx src/components/replay/__tests__/ReplayWorkspace.test.tsx src/components/game/__tests__/PlayWorkspace.test.tsx`

- [ ] **Step 3: Implement A11y improvements & Vitest pure-logic env annotations**
  - `ServerWakeupOverlay.tsx`: add `role="dialog"`, `aria-modal="true"`, `aria-labelledby={titleId}`, `useEffect` for `Escape` + Tab trap + focus save/restore (guarded by `isConnected`), and nested `role="status" aria-live="polite"` around elapsed seconds.
  - `HexBoard.tsx`: call `const prefersReducedMotion = useReducedMotion();` and pass `transition={prefersReducedMotion ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 24 }}`.
  - `ReplayWorkspace.tsx`: root `<main>`, `role="status" aria-live="polite"` on `statusMessage`, `aria-expanded={showFinalPlans}` on script toggle.
  - `PlayWorkspace.tsx`: add `id="mobile-tab-..."`, `aria-controls="mobile-panel-..."`, `tabIndex`, `onKeyDown` (`ArrowLeft`/`ArrowRight`/`Home`/`End`), and `role="tabpanel"` + `aria-labelledby` on the mobile containers.
  - Add `// @vitest-environment node` to DOM-free tests in `src/lib/__tests__/` (`hexGeometry`, `hexscriptValidator`, `hexscriptParity`, `turnSimulator`, `puzzleEngine`, `botPresets`).

- [ ] **Step 4: Run full frontend checks (`eslint`, `tsc`, `vitest`)**
  - Run: `npx.cmd eslint . --max-warnings=0`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run --maxWorkers=2` (in `apps/web`)
  - Expected: 0 lint warnings/errors, 0 TS errors, all test files PASS.

- [ ] **Step 5: Commit**
  - Commit message: `fix(web): harden overlay/replay/mobile a11y, reduced-motion, and vitest node env`

---

### Task 6: DevOps Hardening, Production CSP Fallback & Documentation Sync

**Files:**
- Modify: `docker-compose.yml`
- Modify: `apps/web/Dockerfile:1-6`
- Modify: `apps/web/next.config.ts:39-45`
- Modify: `README.md:9,57,76,80,99,152`
- Modify: `docs/architecture.md:3,95-96,117`
- Test: `apps/web/src/lib/__tests__/nextConfig.test.ts` (or existing config test if present; otherwise verify CSP string directly)

- [ ] **Step 1: Update `docker-compose.yml`, `apps/web/Dockerfile`, and `apps/web/next.config.ts`**
  - `docker-compose.yml`: add `mem_limit: 512m` to `server`, and `cap_drop: ["ALL"]` + `security_opt: ["no-new-privileges:true"]` to both `server` and `web`.
  - `apps/web/Dockerfile`: prepend `# syntax=docker/dockerfile:1` and update `RUN npm ci` to `RUN --mount=type=cache,target=/root/.npm npm ci`.
  - `apps/web/next.config.ts`: remove `connectOrigins.add("https:");` and `connectOrigins.add("wss:");` from the production fallback when `!apiOrigin && !wsOrigin`, and emit a `console.warn(...)` noting that `NEXT_PUBLIC_API_URL`/`NEXT_PUBLIC_WS_URL` are unset and CSP `connect-src` defaults to localhost.

- [ ] **Step 2: Update documentation (`README.md` & `docs/architecture.md`)**
  - Replace stale `Gradle 9.9.2` -> `Gradle 9.9.3` (`README.md:9,57,76`, `docs/architecture.md:3`).
  - Replace stale `ESLint 9` -> `ESLint 10` (`README.md:80,99`, `docs/architecture.md:95`).
  - Add `NEXT_PUBLIC_SITE_URL` to `docs/architecture.md:96,117` and `README.md:152` (along with `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS`).

- [ ] **Step 3: Full Verification Suite & Push to `main`**
  - Backend: `.\gradlew.bat test` (in `apps/server`) -> PASS.
  - Frontend: `npx.cmd eslint . --max-warnings=0`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run --maxWorkers=2`, `npm.cmd --prefix apps/web run build`, `npm.cmd --prefix apps/web audit --omit=dev --audit-level=high` -> ALL PASS.
  - Commit: `chore(infra): harden compose/CSP defaults and sync Gradle 9.9.3 and ESLint 10 docs`
  - Push `main` and watch GitHub `HexScript CI` (`gh run watch` / `gh run list`) until 4/4 jobs are `success`.
