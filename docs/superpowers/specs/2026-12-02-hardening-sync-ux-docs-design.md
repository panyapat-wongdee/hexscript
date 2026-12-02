# Post-Phase-3 Hardening, Sync, UX, Simulator Parity & Docs Design Spec

**Date:** 2026-12-02
**Target Branch:** `main`
**Scope:** Full-stack audit remediation across `apps/server` (security/DoS hardening, multiplayer Fog/delta/rematch sync), `apps/web` (store/reconnect/header/telemetry fixes, `/puzzles` parity & VFX/SFX, Lobby/A11y/responsive polish), documentation (`README.md`, `docs/*`, `/how-to-play`, IDE tooltips/presets), and `.github/workflows/ci.yml`.

---

## 1. Goals & Non-Goals

### Goals
1. **Harden backend rate limiting and execution bounds** against header spoofing, unbounded bucket memory growth, and single-threaded `TurnScheduler` starvation.
2. **Eliminate multiplayer state, Fog-of-War, and rematch edge-case bugs** across projection, delta sync, spectator counts, `continueVsBot` metadata, and client store reconciliation.
3. **Close `/puzzles` and `turnSimulator` parity gaps** (working `Check Syntax`, editing while paused, board VFX & Web Audio SFX, step-limit `DONE` behavior, responsive controls, ARIA).
4. **Polish Lobby, Join Gate, `Tabs`, and `MatchHeader` UX & accessibility** (modal focus trap/restoration, stale session pruning, keyboard tab navigation, accurate timer badge states).
5. **Align all docs, in-app guides, Monaco completions, presets, and CI** with Phases 1–3 reality.

### Non-Goals
- Multi-instance Redis/clustered room state (single-instance memory model in `RoomManager` remains intentional).
- Breaking REST-only smoke tests (`RoomManagerTest` contract where `connected == true` on REST join preserves the 10-minute idle TTL without requiring WebSockets).

---

## 2. Detailed Technical Design

### 2.1 Backend Security, DoS Guardrails & Room Eviction Ops

1. **`RateLimitFilter` Proxy-Safe IP Resolution & Hard Bucket Cap (`apps/server/src/main/java/com/hexscript/config/RateLimitFilter.java`)**
   - Add configurable boolean property `hexscript.rate-limit.trust-forwarded-headers` (default `true`, with overload constructors keeping 2-arg `RateLimitFilter(boolean, Clock)` tests working cleanly).
   - Replace leftmost `X-Forwarded-For` split with right-to-left hop resolution: when `trustForwardedHeaders` is enabled and `X-Forwarded-For` is present, iterate comma-separated entries from **right to left**, skipping private/loopback/link-local/unspecified proxy addresses (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `127.0.0.0/8`, `169.254.0.0/16`, `::1`, `fc00::/7`, `fe80::/10`, `unknown`); select the rightmost non-internal client IP (falling back to the rightmost entry or `request.getRemoteAddr()` if none). When `trustForwardedHeaders` is `false`, always use `request.getRemoteAddr()`.
     - Blocks `X-Forwarded-For: spoofed, real-ip` bypass behind reverse proxies while preserving `"203.0.113.10, 10.0.0.1"` internal proxy chains.
   - Enforce hard bucket capacity: when `buckets.size() >= MAX_BUCKETS` (`2_000`) and `!buckets.containsKey(bucketKey)`, first sweep stale buckets (`>= 300_000 ms`). If `buckets.size() >= MAX_BUCKETS` still holds (flood of fresh spoofed keys), evict oldest-`lastRefillMs` entries until below `MAX_BUCKETS`.
   - Expand `matchRule` to cover:
     - `POST /api/rooms/{id}/rematch` -> `10 / min`
     - `POST /api/rooms/{id}/bot-fill` -> `10 / min`
     - `POST /api/rooms/{id}/continue-bot` -> `10 / min`
     - `GET /api/rooms/{id}` -> `120 / min` (generous ceiling for reconnects without breaking legitimate UX).

2. **`GameConfig` Upper Bound & `PlanExecutor` Turn Statement Budget**
   - **`GameConfig.java` (`apps/server/src/main/java/com/hexscript/engine/GameConfig.java`) & `types/hexscript.ts` / `CreateRoomForm.tsx`:**
     - Add `public static final int MAX_STATEMENTS_PER_TURN = 50_000;` and reject `maxStatementsPerTurn > MAX_STATEMENTS_PER_TURN` in `GameConfig` compact constructor and `CreateRoomForm` validation (`GAME_CONFIG_LIMITS.maxStatementsPerTurn = 50_000`).
   - **`PlanExecutor.java` (`apps/server/src/main/java/com/hexscript/lang/PlanExecutor.java`):**
     - Preserve `maxStepsPerTurn` per `nextAction()` segment so legitimate 10,000-iteration action loops (`PlanExecutorTest.capsWhileLoopAt10000IterationsAndContinuesToSubsequentStatements`, ~40,005 statements) keep working cleanly.
     - Add a cumulative per-turn statement counter (`totalStatementsThisTurn`) bounded by `maxTurnStatements = Math.max((long) maxStepsPerTurn, Math.min(250_000L, (long) maxStepsPerTurn * 5L))` (default `10_000 * 5 = 50_000`). Exceeding either triggers `finishAtStepLimit()`, preventing pathological zero-cost assignment floods (`9,999 assigns + action` × `10,000`) from stalling the single-threaded `TurnScheduler`.

3. **Lazy Room Eviction on Lobby Reads & Cloud Run Documentation (`RoomManager.java`, `deploy/cloudrun-service.yaml`)**
   - **`RoomManager.listRoomSummaries()`:** Call `evictExpiredRooms(clock.millis())` before building sorted room summaries so expired `GAME_OVER` (`1m`) and idle (`10m`) rooms never linger in `GET /api/rooms` if Cloud Run CPU throttling pauses background scheduler ticks between requests.
   - **`deploy/cloudrun-service.yaml`:** Document the single-instance + `cpu-throttling: "true"` scale-to-zero tradeoff in comments and note lazy eviction on Lobby/Create requests.

---

### 2.2 Backend Multiplayer Sync, `GAME_OVER` Fog Reveal & Rematch

1. **`GAME_OVER` Battlefield & Event Reveal (`RoomViewProjection.java`)**
   - Update `openObserver` in `RoomViewProjection.projectLocked` from:
     `spectator || (mode == ONE_PLAYER_BOT && !fogOfWar)`
     to:
     `spectator || phase == TurnPhase.GAME_OVER || (mode == ONE_PLAYER_BOT && !fogOfWar)`.
   - Keeps all tiles, opponent stats, and enemy-fog events strictly masked while a match is active, and reveals the full final board + unredacts `DEFEAT` events on `GAME_OVER` alongside `revealedPlans` and `postMatchStats` so a defeated player does not see an all-`FOG` board or redacted kill event.

2. **Live `spectatorCount` Propagation (`RoomDeltaMessage`, `RoomBroadcaster`, `GameSession`, `RoomRestController`)**
   - Add `int spectatorCount` and `boolean allowSpectators` to `RoomDeltaMessage` (preserving existing convenience constructors) and populate them in `RoomBroadcaster.buildDelta`.
   - Have `GameSession.addSpectator` and `removeSpectator` increment `stateSeq`.
   - Call `roomManager.findSession(roomId).ifPresent(broadcaster::broadcastRoomState)` in `RoomRestController.spectateRoom` and `RoomRestController.leaveSpectate`.

3. **`RoomBroadcaster` Lock Synchronization & REST Serialization**
   - In `RoomBroadcaster.clearRoomBaselines(String roomId)`, acquire `roomLocks.get(roomId)` inside `synchronized (roomLock)` before removing entries for `roomId` from `lastSnapshotsByPrincipal`, leaving lock instance cleanup strictly to `retainActiveRooms` (after room removal) so no concurrent broadcaster tick holds an orphaned lock object.
   - In `RoomRestController.continueVsBot` and `rematchRoom`, invoke `roomManager` mutation and broadcast coherently with lock-safe baseline reset (`broadcastRoomState` always sends full `SNAPSHOT` because `allowDelta == false`, removing any need for racy out-of-lock `roomLocks.remove`).

4. **Rematch Speed Reset & Any-Seat Bot Summary (`GameSession.java`)**
   - In `GameSession.rematch(int callerSeat, long nowMs)`, reset `this.speed = PlaybackSpeed.X1;` (while continuing to preserve human `planSource` drafts and `config` Phase 3 flags).
   - In `GameSession.summaryView(...)`, compute `BotDifficulty` by scanning all seats (`for (PlayerSeat s : seats) if (s.isBot() && s.botDifficulty() != null)`) instead of reading only `seats[1]`, fixing `botDifficulty == null` when Seat 0 was converted via `continueVsBot`.

---

### 2.3 Frontend Store, `PlayWorkspace`, `MatchHeader` & Telemetry

1. **`gameStore.ts` Reconciliation Fixes (`apps/web/src/stores/gameStore.ts`)**
   - **Rematch transition reset:** In `applyRoomSnapshot`, when `state.room` existed for the same `roomId` and transitioned out of `GAME_OVER` (`state.room.phase === "GAME_OVER" && snapshot.phase !== "GAME_OVER"`) or started an earlier turn (`snapshot.realTurn < state.room.realTurn`), reset `selectedTile: null`, `highlightedTile: null`, `activeEmote: null`, and `errorBanner: null`.
   - **Duplicate/stale delta suppression:** In `applyRoomDelta`, if `prev && prev.roomId === delta.roomId && delta.stateSeq <= (prev.stateSeq ?? 0)`, ignore cleanly and return `false` without publishing `/sync`. Only trigger `/sync` on a genuine forward sequence gap (`delta.baseSeq !== (prev.stateSeq ?? 0)`). Merge `spectatorCount` and `allowSpectators` from delta.
   - **Non-destructive reconnect:** Update `connectRoom` to accept internal/optional options `{ preserveState?: boolean }`. `reconnectRoom()` calls `connectRoom(roomId, seatToken, { preserveState: true })`, preserving `room`, `draftPlan`, `isDirty`, `selectedTile`, and `highlightedTile` until fresh snapshot arrives (avoiding full-screen unmount flicker or draft loss).

2. **`PlayWorkspace.tsx` Error Cleanup, Spectator Token Cleanup & Telemetry (`apps/web/src/components/game/PlayWorkspace.tsx`)**
   - Clear local `closeError`, `botFillError`, and `rematchError` when `rematch`/`convertToBot`/`continueVsBot` succeed or when `room.phase` leaves `GAME_OVER` (`stateSeq` reset).
   - Expand dead-spectator auto-cleanup in `PlayWorkspace` (`activeSession.seatIndex < 0 && fatalSessionError`) to cover `"ACCESS_DENIED"`, `"ROOM_NOT_FOUND"`, and (when `!room`) `"STOMP_ERROR"`.
   - When `room !== null && fatalSessionError` (e.g. `ACCESS_DENIED` forfeit or `SERVER_RESTARTING`), show a `"Clear Local Seat & Rejoin"` action button inside `workspace-error-banner` so players aren't stranded with a dead session in `localStorage`.
   - Compute `centerTile` (`viewerPlayer.cityCenterRow`, `viewerPlayer.cityCenterCol`) separately from `crewTile`, and pass both accurate City Center deposit (`centerDeposit: centerTile?.deposit ?? null`) and crew tile deposit (`crewDeposit: crewTile?.deposit ?? null`) to `HexScriptEditor` (`ViewerTelemetry`), displaying crew tile deposit as `deposit` and (when different/available) `center deposit` in `HexScriptEditor.tsx` while keeping existing `HexScriptEditor.test.tsx` `centerDeposit` prop tests passing.

3. **`MatchHeader.tsx` Timer Status Badge (`apps/web/src/components/game/MatchHeader.tsx`)**
   - Render `header-timer-unlimited` (`"Unlimited"`) **only** when `unlimitedTimers === true`.
   - Render `PhaseCountdown` when `!unlimitedTimers && phase !== "GAME_OVER" && phaseDeadlineEpochMs !== null`.
   - Otherwise (`!unlimitedTimers && (phaseDeadlineEpochMs === null || phase === "GAME_OVER")`), render `header-timer-status` with `"Match Ended"` (for `GAME_OVER`) or `"Timed · Standby"` (for `LOBBY` / `EXECUTING`). Update `PlayWorkspace.test.tsx` accordingly.

---

### 2.4 `/puzzles` Parity, Controls, VFX/SFX & Simulator Alignment

1. **`turnSimulator.ts` Step Limit & `DONE` Alignment (`apps/web/src/lib/turnSimulator.ts`)**
   - Track `segmentStatements` (reset per emitted action against `maxStatementsPerTurn`) plus cumulative `totalTurnStatements` capped at `Math.max(maxStatementsPerTurn, Math.min(250_000, maxStatementsPerTurn * 5))`.
   - When the step limit is reached, emit `{ action: "DONE", ok: true, line, to, message: "Step limit reached — turn ended (DONE)" }` into `ctx.steps` and mark `stepLimitReached = true; turnEnded = true;`, matching `PlanExecutor.finishAtStepLimit()`.

2. **`PuzzleWorkspace.tsx` Functional Check Syntax, Edit-While-Paused, VFX/SFX & A11y (`apps/web/src/components/puzzles/PuzzleWorkspace.tsx`)**
   - Wire `onValidate` to run `validateHexScript(draftPlan)` synchronously and show clear inline status feedback (`validationMessage`: `"Syntax valid — ready to run or simulate"` when 0 diagnostics, or diagnostic summary + focus).
   - Track `submittedPlan` in component state when compiling/starting execution. When paused (`phase === "EXECUTING" && !autoRunning && draftPlan !== submittedPlan`):
     - `Play` and `Step` recompile fresh from `draftPlan` (resetting the mission cleanly and starting/stepping the revised script).
     - Pass effective phase / `canSubmit` or label cleanly so the player can either hit `Play` / `Step` or submit a restart cleanly.
   - Add `vfxEffects`, `followAction` toggle (`<HexBoard>`), and Web Audio `playSfxCue` + header sound mute button (`loadSfxMuted` / `saveSfxMuted`) mirroring `PlayWorkspace`.
   - Mobile & A11y fixes: add `flex-wrap` to the mission header controls row; add `aria-pressed={active}` on mission cards, `aria-expanded={showHints}` on `Show Hint`, `role="status" aria-live="polite"` on victory/failure outcome banner, and `role="group" aria-label="Playback Speed"` + `aria-pressed` on speed buttons.

---

### 2.5 Lobby, Join Gate, Responsive Grids & WAI-ARIA Tabs

1. **`LobbyClient.tsx` Modal Focus Trap & Stale Session Pruning (`apps/web/src/components/lobby/LobbyClient.tsx`)**
   - Store a `ref` to the `"Change Name"` trigger button and modal container. When `nameModalOpen` closes, return focus to the trigger button; while open, trap `Tab` and `Shift+Tab` inside focusable modal elements.
   - When `hasServerResponded && browser` confirms the server's active rooms list (`browser.rooms`), check whether `recentSession.roomId` still exists in `browser.rooms` — if not, automatically prune it from `localStorage` (`clearSeatSession`) and bump `storageVersion` so the stale `"Resume Recent Match"` banner disappears instead of leading to a 404 screen.
   - Adjust the 3-button hero bar (`max-w-md` -> `max-w-lg` or responsive wrap) so `"Enter Lobby"`, `"Puzzles"`, `"How to Play"` fit cleanly on `sm:`.
2. **`JoinRoomGate` Saved Callsign (`apps/web/src/components/game/RoomOverlays.tsx`)**
   - Initialize `playerName` from `loadPlayerName() || "Commander 2"`.
3. **`CreateRoomForm.tsx` Responsive Grids & Archetype Sync (`apps/web/src/components/lobby/CreateRoomForm.tsx`)**
   - Use `grid-cols-1 sm:grid-cols-3` for Archetype selector and `grid-cols-1 sm:grid-cols-2` for Game Mode cards so 320px viewports don't cramp.
   - Switch `archetype` to `"custom"` when toggling `enableTerrain` or `fogOfWar` consistently with `unlimitedTimers` (verified against `CreateRoomForm.test.tsx`).
4. **`RoomBrowser.tsx` Clarity & Expired Timer Label (`apps/web/src/components/lobby/RoomBrowser.tsx`)**
   - Relabel `"Join Callsign"` -> `"Player / Spectator Name"` and render `"Closing..."` when `evictionRemainingMs <= 0`.
5. **`tabs.tsx` WAI-ARIA Keyboard Navigation (`apps/web/src/components/ui/tabs.tsx`)**
   - Add roving `tabIndex={isSelected ? 0 : -1}` and `ArrowLeft`/`ArrowRight`/`Home`/`End` navigation moving selection and DOM focus across sibling `[role="tab"]` triggers.

---

### 2.6 Documentation, In-App Guide, Language Tooling, Presets & CI

1. **`docs/language-spec.md`:**
   - Fix scrambled example direction branches (`5 -> upleft`, `4 -> downleft`, `3 -> down`, `2 -> downright`, `1 -> upright`, `else move up` matching `Direction.java`).
   - Add sections/rows for `GOLD_VEIN` (2× interest), `OBSTACLE` (blocks `move` after 1-budget fee, `canmove <dir> == 0`, absorbs `shoot`, transparent to `opponent`/`nearby`), radar encoding formulas (`10 * dist + dir`, `100 * dist + floor(log10(max(1, deposit)))`), action fees (`1` for `move`/`invest`/`collect`/`shoot`, `5 * dist + 10` for `relocate`, `0` for `done`), Fog independence of `opponent`/`nearby`, and accurate `int` formula/meaning.
2. **`apps/web/src/app/how-to-play/page.tsx`, `HexScriptCheatSheet.tsx`, `hexscriptLanguage.ts`, `presets.ts`:**
   - Update `how-to-play/page.tsx` with Terrain (`GOLD_VEIN`, `OBSTACLE`), `1P vs Bot (Open Map or Fog Practice)`, `relocate` on unowned tile ending turn, `min`/`max`/`abs` descriptions, and accurate `int` wording.
   - Update `HexScriptCheatSheet.tsx` with concise `GOLD_VEIN` & `OBSTACLE` rules.
   - Update `hexscriptLanguage.ts` Monarch `@symbols` regex (`/(?:==|!=|<=|>=|&&|\|\||[+\-*/%^=!<>])/`) + fix `canmove`, `move`, and `int` autocomplete documentation.
   - Add a new 5th preset (`"terrain-safe-scout"`, *"Terrain & Guard"*) in `apps/web/src/lib/presets.ts` demonstrating `canmove`, `>=`, `&&`, and `min` without breaking existing 4 preset IDs tested in `presets.test.ts`.
3. **`docs/deployment.md`, `docs/architecture.md`, `README.md`:**
   - Fix `docs/deployment.md` section numbering (`1 -> 2 -> 3 -> 4 (Cloud Run) -> 5 (Docker Compose)`) and replace the Windows `file:///` link with `[cloudrun-service.yaml](../deploy/cloudrun-service.yaml)`.
   - Update `docs/architecture.md` and `README.md` to cover `/puzzles`, `turnSimulator.ts`, Terrain (`GOLD_VEIN`, `OBSTACLE`), `canmove`, `1P vs Bot` `fogOfWar`, `continue-bot`, `RateLimitFilter`, `ServerShutdownNotifier`, and `deploy/cloudrun-service.yaml`.
4. **`.github/workflows/ci.yml`:**
   - Run `npm run build` before `npm run typecheck` (or `npx next typegen && npm run typecheck`) so `.next/types` exist during `typecheck`.
   - Add `/puzzles` smoke check in `docker-ci`.
   - Add `test -f deploy/cloudrun-service.yaml` in `repo-hygiene`.

---

## 3. Verification Strategy
- **Backend:** Targeted TDD unit/integration tests for `RateLimitFilterTest`, `GameEngineTest`, `PlanExecutorTest`, `RoomViewProjectionTest`, `RoomBroadcasterTest`, `RoomManagerTest`, `GameSessionTest`, `RoomRestControllerTest`, followed by `.\apps\server\gradlew.bat -p apps/server clean test bootJar --no-daemon`.
- **Frontend:** Unit/component tests across `gameStore.test.ts`, `PlayWorkspace.test.tsx`, `HexScriptEditor.test.tsx`, `PuzzleWorkspace.test.tsx`, `turnSimulator.test.ts`, `presets.test.ts`, `CreateRoomForm.test.tsx`, `LobbyClient.test.tsx`, `RoomBrowser.test.tsx`, `how-to-play/__tests__/page.test.tsx`, followed by `npm run lint`, `npm run typecheck`, `npm run test:run`, and `.\node_modules\.bin\next.cmd build --webpack`.
