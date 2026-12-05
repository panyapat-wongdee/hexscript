# Round 8: Anti-Stall, Parity, Accessibility & Infrastructure Polish — Design Spec

**Date:** 2026-12-05  
**Scope:** Full-stack Round 8 audit remediation across `apps/server`, `apps/web`, Docker/CI, and documentation (all 1 High, 6 Medium, 10 Low, and Nice-to-have items).  
**Base Commit:** `2ac9e3a` on `main`.

---

## Global Constraints

- **Serverless / Zero-DB:** `apps/server` must remain strictly in-memory with zero database, Redis, JPA, or Actuator dependencies.
- **Leaf Lock Invariant:** `GameSession.lock` must remain a strict leaf lock — never call `RoomManager`, `RoomBroadcaster`, or `SimpMessagingTemplate` while holding `GameSession.lock`.
- **Zero TypeScript Suppressions:** Zero occurrences of `any`, `@ts-ignore`, `@ts-expect-error`, or `@ts-nocheck` anywhere in `apps/web/src` (including tests).
- **Runtime Alignment:** Java 25 LTS / Spring Boot 4.2.0 / Gradle 9.9.3 (`apps/server`); Node 24 LTS / Next.js 16.4.6 / React 19 / TypeScript 5.9 / Vitest 5.1.2 / ESLint 10.16.0 (`apps/web`).
- **Verification Gates:** Backend `./gradlew test`, Frontend `eslint . --max-warnings=0`, `tsc --noEmit`, `vitest run`, `npm run build`, `npm audit --omit=dev --audit-level=high`, and GitHub `HexScript CI` (4/4 jobs) must all pass.

---

## 1. Backend Anti-Stall, Scheduler Fairness & Concurrency Polish (`apps/server`)

### 1.1 Timed 2P Online Anti-Stall (Pause & Step Restriction)
- **Problem:** In `TWO_PLAYER_ONLINE` timed matches (`!config.unlimitedTimers()`), the active player (or Seat 0 in `LOBBY`/`INIT_PLANNING`) can set `paused = true`. During `EXECUTING`, `phaseDeadlineEpochMs` is `null`, `stepExecutionIfDue` skips paused rooms, and the opponent cannot unpause, allowing indefinite griefing.
- **Design:**
  - In `GameSession.setPlayback(seatIndex, paused, speed, nowMs)`: if `Boolean.TRUE.equals(paused)` and `mode == GameMode.TWO_PLAYER_ONLINE && !config.unlimitedTimers()`, throw `IllegalRoomStateException("Pause is disabled in timed 2-player online matches")`. Speed changes (`X1`/`X2`/`X4`/`INSTANT`) and `paused = false` remain allowed.
  - In `GameSession.stepSinglePlayback(seatIndex, nowMs)`: enforce the same guard — throw `IllegalRoomStateException("Single-step playback is disabled in timed 2-player online matches")` when `mode == GameMode.TWO_PLAYER_ONLINE && !config.unlimitedTimers()`.
  - `ONE_PLAYER_BOT` (timed or untimed) and `TWO_PLAYER_ONLINE` with `unlimitedTimers == true` keep full pause/step debugging.

### 1.2 Scheduler Fairness & Bounded `INSTANT` Execution Slice
- **Problem:** `TurnScheduler` runs sequentially on one thread. Under `PlaybackSpeed.INSTANT`, high `PlanExecutor` ceilings (`50_000`/`250_000` sensor evals, `500_000`/`2_500_000` expr evals) can stall other rooms for >1s under C1 JIT (`-XX:TieredStopAtLevel=1`).
- **Design:**
  - Tighten `PlanExecutor` limits to:
    - `MAX_SENSOR_EVALS_PER_ACTION = 5_000`
    - `MAX_TOTAL_TURN_SENSOR_EVALS = 25_000L`
    - `MAX_EXPR_EVALS_PER_ACTION = 50_000`
    - `MAX_TOTAL_TURN_EXPR_EVALS = 250_000L`
  - Add a per-tick wall-clock budget in `GameSession.stepExecutionLocked` for `PlaybackSpeed.INSTANT`: `MAX_INSTANT_TICK_NANOS = 20_000_000L` (20ms). Always execute at least 1 step per tick, then stop the `INSTANT` batch loop if `System.nanoTime() - startedNanos >= MAX_INSTANT_TICK_NANOS`, yielding cleanly to the next scheduler tick so other rooms stay responsive.

### 1.3 WebSocket Subscription Race, Room Close Cleanup & Terrain BFS Optimization
- **Remove async `clearSession` race:** Remove `seatTokenChannelInterceptor.clearSession(wsSessionId)` from `WebSocketPresenceListener.onSessionConnected` (cleanup already occurs reliably on `DISCONNECT` and `onSessionDisconnect`).
- **Eliminate orphan `roomLocks` & duplicate close call:**
  - In `RoomBroadcaster.clearRoomBaselines(roomId)`: use `roomLocks.remove(roomId)` (if non-null, synchronize on it while removing snapshots for `roomId`; if null, still sweep `lastSnapshotsByPrincipal` defensively without inserting a new lock entry).
  - Remove the redundant `broadcaster.clearRoomBaselines(...)` call in `RoomRestController.closeRoom` (already called inside `RoomManager.closeRoom -> broadcaster.broadcastRoomClosed`).
- **Avoid redundant lock re-entry in `GameSession.replayAtGameOver`:** Call `RoomViewProjection.projectLocked(this, 0)` (package-private helper called while holding `this.lock`) instead of `RoomViewProjection.project(this, 0)`.
- **O(6) Adjacency Check in `Territory.generateSymmetricTerrain`:** Replace `HexGrid.shortestDistance(...) <= 1` in `Territory.isAdjacentOrEqualToAny` with `coord.equals(spawn) || HexGrid.neighbors(rows, cols, spawn.row(), spawn.col()).contains(coord)`.
- **Gradle 9 Best Practice:** Add explicit `testRuntimeOnly 'org.junit.platform:junit-platform-launcher'` to `apps/server/build.gradle`.

---

## 2. Frontend Zero-Suppression, Parity, UX & Accessibility (`apps/web`)

### 2.1 Zero TypeScript Suppressions
- Replace `// @ts-expect-error` + `delete globalThis.PointerEvent;` in `apps/web/src/components/game/__tests__/HexBoard.test.tsx:398-399` with `Reflect.deleteProperty(globalThis, "PointerEvent");`.

### 2.2 Frontend/Backend Parity
- **Timed 2P Online Pause UI Parity:**
  - Export `canPausePlayback(mode, phase, viewerSeat, activeSeatIndex, unlimitedTimers)` in `apps/web/src/components/game/PlaybackControls.tsx`.
  - Pass `unlimitedTimers={room.config.unlimitedTimers}` from `PlayWorkspace.tsx` to `PlaybackControls`.
  - Disable Pause & Step buttons and guard `Space`/`N` keyboard shortcuts when `!canPausePlayback(...)`, showing a clear tooltip `"Pause is disabled in timed 2P Online matches"`.
- **Empty Block `{}` Dry-Run Parity:** In `apps/web/src/lib/turnSimulator.ts`, increment `segmentStatements++` and `ctx.executedStatements++` before returning in the empty `case "block"` branch to match `PlanExecutor.java:108-118`.
- **Player Name Max Length Parity:** Export `MAX_PLAYER_NAME_LENGTH = 24` in `apps/web/src/lib/storage.ts` (matching `GameConfig.sanitizeDisplayName()` on the server) and use it in `storage.ts`, `LobbyClient.tsx`, `CreateRoomForm.tsx`, and `RoomOverlays.tsx`.

### 2.3 Reconnect UX, Replay Fetch Cleanup & Dead Code Removal
- **Disconnected State Recovery:**
  - In `PlayWorkspace.tsx` loading/connecting card: show the **Reconnect** button when `(connectionStatus === "error" || connectionStatus === "disconnected") && !fatalSessionError`; when `connectionStatus` is `"error"` or `"disconnected"`, replace the spinning `Loader2` icon and `"Connecting to Room ..."` heading with a non-spinning status icon (`WifiOff` / `AlertCircle`) and `"Disconnected from Room ..."` / `"Connection Error for Room ..."`.
  - In `MatchHeader.tsx`: render the **Reconnect** button for both `connectionStatus === "error"` and `connectionStatus === "disconnected"`.
- **Spectator Dead Error Code:** Replace dead `errorBanner?.code === "STOMP_ERROR"` in `PlayWorkspace.tsx` with `errorBanner?.code === "CONNECTION_ERROR"`.
- **Post-Match Replay Fetch Abort:** Wire an `AbortController` into the `fetchRoomReplay` `useEffect` in `PlayWorkspace.tsx` and abort on cleanup (relying on `fetchRoomReplay(room.roomId, controller.signal, seatToken ?? undefined)`).
- **HexBoard Inner Width Consistency:** Extract a shared `measureInnerWidth(container: HTMLElement): number` helper in `HexBoard.tsx` and use it in `updateWidth`, `handleWheel`, and `syncContainerWidth`.

### 2.4 Accessibility (`ServerWakeupOverlay`, `HexBoard`, `MatchHeader`, `ReplayWorkspace`, `PlayWorkspace`)
- **`ServerWakeupOverlay`:** Add `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `Escape` key handler calling `onCancel`, focus management (focus Cancel button on open, restore previous focus on close, trap Tab within the dialog), and a nested `role="status" aria-live="polite"` region for the elapsed timer.
- **`HexBoard` Reduced Motion:** Use `useReducedMotion()` from `motion/react` and set crew `<motion.g>` `transition={prefersReducedMotion ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 24 }}`.
- **`ReplayWorkspace`:** Change root container to `<main>`, add `role="status" aria-live="polite"` to the `statusMessage` banner, and add `aria-expanded={showFinalPlans}` to the *"Show Final Scripts"* toggle button.
- **`MatchHeader` Emote Toast:** Remove dead `animate-in fade-in slide-in-from-right-2` utility classes and add `role="status" aria-live="polite"`.
- **`PlayWorkspace` Mobile Tabs:** Wire `id`, `aria-controls`, `tabIndex`, `ArrowLeft`/`ArrowRight`/`Home`/`End` keyboard roving focus, and `role="tabpanel"` + `aria-labelledby` on the mobile workspace sections.
- **Vitest Pure-Logic Speedup:** Add `// @vitest-environment node` to pure-logic test files in `apps/web/src/lib/__tests__` that do not touch DOM/window/localStorage (`hexGeometry.test.ts`, `hexscriptValidator.test.ts`, `hexscriptParity.test.ts`, `turnSimulator.test.ts`, `puzzleEngine.test.ts`, `botPresets.test.ts` — verified individually).

---

## 3. DevOps, Security Headers & Documentation Polish

- **`docker-compose.yml`:** Add `mem_limit: 512m` to `server` (ensuring `UseCompressedOops` stays active for `app.jsa` even on >49 GiB RAM dev machines) and add `cap_drop: ["ALL"]` + `security_opt: ["no-new-privileges:true"]` to both `server` and `web`.
- **`apps/web/Dockerfile`:** Add `# syntax=docker/dockerfile:1` and `--mount=type=cache,target=/root/.npm` on `RUN npm ci`.
- **`apps/web/next.config.ts`:** Remove the broad `https:` and `wss:` wildcards from the production `connect-src` fallback when both `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL` are unset (keeping `http://localhost:8080` and `ws://localhost:8080` to match `env.ts`), and log a `console.warn` once when building for production without those env vars.
- **Documentation Sync:**
  - Update `Gradle 9.9.2` -> `Gradle 9.9.3` in `README.md` (`L9, L57, L76`) and `docs/architecture.md` (`L3`).
  - Update `ESLint 9` -> `ESLint 10` in `README.md` (`L80, L99`) and `docs/architecture.md` (`L95`).
  - Document `NEXT_PUBLIC_SITE_URL` (and `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS` in `README.md`) in `README.md:152` and `docs/architecture.md:96,117`.
