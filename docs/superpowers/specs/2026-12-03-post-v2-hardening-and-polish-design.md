# HexScript Post-v2 Hardening, Bugfix & Production Polish Specification

**Date:** 2026-12-03  
**Architecture Constraint:** Serverless / Zero-DB (in-memory Spring Boot server + Next.js static/edge frontend + browser `localStorage`)  
**Scope:** Two structured delivery rounds addressing every Critical, High, Medium, and selected Low finding from the post-v2 codebase audit across `apps/server`, `apps/web`, `docs/`, and `.github/workflows/ci.yml`.

---

## 1. Goals & Non-Goals

### Goals
1. **Round 1 — Critical Bugfix, Anti-Cheat & Security Hardening:**
   - Eliminate all gameplay correctness bugs (2P Fog of War flag, Replay Theater board/crew reconstruction, Puzzle Engine Watchtower/Fog/stubs/3-star parity, `turnSimulator` obstacle ray-blocking, mobile sticky bar turn gating, Quick Play error handling).
   - Close all backend stability, DoS, and anti-cheat gaps (RateLimit bypass on `/quick-play` + `/replay` + `/resign` + `DELETE`, Quick Play race condition, HexScript parser `StackOverflowError` DoS, unbounded `PlayerSeat.variables`, Zombie Human Seat eviction, Fog-of-War action-type & `ownedCount` leaks).
   - Fix Bot AI non-`BALANCED` personalities (`RUSHER`, `ECONOMIST`, `FORTRESS`, `HUNTER`), adaptive swap downgrades, `relocate` ownership guard, and `10 ^ digits` integer overflow.
2. **Round 2 — Production Polish, Observability, Docs & Test Coverage:**
   - Fix remaining backend concurrency/state edge cases (CHM nested lock on close/evict, `"IDLE"` eviction reporting, `DISCONNECT_FORFEIT` winReason, `rematch` cleanup, `GameConfig` upper bounds & name sanitization, `FORTRESS`/`INVEST` rounding edge cases, STOMP `SUBSCRIBE` token re-validation, `UnaryMinusExpr`/`MOD` error consistency, `ArrayDeque` event log, remove unused `@EnableScheduling`).
   - Polish frontend UX & Accessibility (`HexBoard` ARIA/legend/pinch-zoom/Fit/roving tabIndex, `[N]` shortcut & mobile tab ARIA, `CreateRoomForm` `enableTerrain` preset reset, `useTickNow` immediate sync, `AbortSignal` on `getRoom`/`validatePlan`, `stompClient` initial retry UX, `replay.ts` strict schema & `QuotaExceededError` retry, cleanup of unused assets/timers/clipboard promises).
   - Bring all documentation and in-app guides (`README.md`, `docs/architecture.md`, `docs/language-spec.md`, `how-to-play/page.tsx`, `HexScriptCheatSheet.tsx`) to 100% parity with HexScript v2.
   - Strengthen production readiness: structured JSON logging, graceful shutdown `/api/health` readiness (`503`), Next.js security headers + route metadata + `error.tsx`/`not-found.tsx`, Docker/Cloud Run hardening, GitHub Actions BuildKit layer caching, `/replay` smoke test, and targeted backend/frontend/E2E test coverage.

### Non-Goals
- Introducing any external database, Redis, or user account/auth system (strictly Zero-DB).
- Rewriting the HexScript v2 grammar or breaking existing `HexScriptReplayV1` saved in `localStorage`.
- Adding multi-language i18n framework support.

---

## 2. Round 1 — Critical Bugfix, Anti-Cheat & Security Hardening

### R1.1 — 2P Online Fog of War Default Fix
- **Root Cause:** `apps/web/src/components/lobby/CreateRoomForm.tsx` sends `fogOfWar: mode === "ONE_PLAYER_BOT" ? fogOfWar : false`, which disables Fog of War on the server for all Lobby-created 2P rooms.
- **Specification:**
  - Change `CreateRoomForm.tsx` to send `fogOfWar: mode === "ONE_PLAYER_BOT" ? fogOfWar : true`.
  - In `CreateRoomForm.tsx` terrain toggle label, update copy to `"Map Terrain (Gold Veins, Obstacles, Fortress, Watchtower & Ruins)"`.
  - Add unit test in `CreateRoomForm` / `LobbyClient` verifying `TWO_PLAYER_ONLINE` submits `fogOfWar: true`.

### R1.2 — Replay Theater Faithful Board & Crew Reconstruction
- **Root Cause:** `TurnEventView` lacks post-action tile/crew state deltas; `ReplayWorkspace.tsx` only flips `INVEST` on neutral tiles, passes static `players`, initializes `cursor` to `events.length` without resetting on Play, and reads browser APIs inside `useState` initializers.
- **Specification:**
  1. **Backend (`MatchReplayResponse` / `GameSession` / `TurnEventView`):**
     - Add optional nullable replay-metadata fields (annotated `@JsonInclude(JsonInclude.Include.NON_NULL)`) to `TurnEventView` (populated only on recorded replay events, omitted on live WebSocket ticks to preserve bandwidth):
       - `Integer tileDepositAfter` (deposit of `(row, col)` after event)
       - `Integer tileOwnerAfter` (owner seat of `(row, col)` after event; `-1` indicates cleared to neutral)
       - `String tileTypeAfter` (`"CITY_CENTER" | "TERRITORY" | "NEUTRAL"`)
       - `Integer crewRowAfter`, `Integer crewColAfter` (acting seat's crew position after event)
       - `Integer centerRowAfter`, `Integer centerColAfter` (acting seat's City Center position on `RELOCATE`)
       - `Boolean ruinClaimed` (true when a `RUIN` bounty was claimed, clearing terrain to `NORMAL`)
     - In `GameSession.recordReplayEventLocked(...)`, capture these post-action values directly from `GameEngine` state immediately after each action/event (including `MOVE`, `INVEST`, `COLLECT`, `SHOOT`, `RELOCATE`, `DEFEAT`, `INTEREST`).
  2. **Frontend (`apps/web/src/types/hexscript.ts`, `apps/web/src/lib/replay.ts`, `apps/web/src/components/replay/ReplayWorkspace.tsx`):**
     - Extend `TurnEventView` with the matching optional fields (`tileDepositAfter?`, `tileOwnerAfter?`, `tileTypeAfter?`, `crewRowAfter?`, `crewColAfter?`, `centerRowAfter?`, `centerColAfter?`, `ruinClaimed?`).
     - Update `buildReplayFrameAtCursor(replay, cursor)` to return `{ tiles: TileView[], players: PlayerSummaryView[] }`:
       - Starts from `initialTiles` and initial player crew/center positions derived from `initialTiles` (`CITY_CENTER` tiles per seat).
       - Applies every event `0 .. cursor-1`: updates tile `ownerSeat`, `type`, `deposit`, `visibility`, `terrain` (if `ruinClaimed`), and updates `players[ev.seatIndex].crewRow/crewCol` and `cityCenterRow/cityCenterCol`.
       - Retains graceful fallback for legacy `HexScriptReplayV1` objects in `localStorage` that lack the new optional fields (falls back to `INVEST` ownership flip + `MOVE` crew coordinate update).
     - Fix playback UX in `ReplayWorkspace.tsx`:
       - Initialize `history` and `activeReplay` safely inside `useEffect` (hydration-safe; no `window`/`localStorage` reads in `useState` initializers).
       - Default `cursor` to `0` on newly loaded replays (or when clicking **Play** while `cursor >= events.length`, automatically reset `cursor` to `0` before starting playback).
       - On deleting the active replay, reset `playing = false` and `cursor = 0`.
       - Add playback speed selector (`X1` 350ms, `X2` 175ms, `X4` 80ms) and scrubber slider (`<input type="range">`).

### R1.3 — `turnSimulator.ts` Fog-Gated Obstacle Ray-Blocking Parity
- **Root Cause:** `simulateTurnPreview` hardcodes `fogSafePreview: true` and uses it to block `opponent`/`nearby` rays on `OBSTACLE` even when `room.config.fogOfWar` is `false`.
- **Specification:**
  - Add a separate boolean `fogOfWar: boolean` to `SimulatorContext` (defaulting to `Boolean(room.config.fogOfWar)`).
  - Keep `fogSafePreview` strictly for hiding unrevealed `FOG` tiles from preview cheats, while gating `OBSTACLE` ray-blocking in `computeOpponent` and `computeNearby` on `ctx.fogOfWar` — matching `GameEngine.java:633-685` 1:1.
  - Add unit tests in `turnSimulator.test.ts` verifying obstacle ray behavior for both `fogOfWar: false` (pierces obstacle) and `fogOfWar: true` (stops at obstacle).

### R1.4 — Puzzle Engine & Mission 6–10 Overhaul
- **Root Cause:** Missing `WATCHTOWER` radius-3 vision, `fogSafePreview: false` contradicts multiplayer radar rules, Missions 6–10 pre-load full working solutions in `solutionOutline`, 3-star logic contradicts `star3Criteria`, and warnings disable Run/Step/Submit.
- **Specification:**
  1. **Watchtower Vision (`apps/web/src/lib/puzzleEngine.ts`):**
     - In `computeVisionSet`, iterate all tiles owned by seat 0 with `terrain === "WATCHTOWER"` and mark all hexes within hex distance `<= 3` as visible, matching `GameEngine.java:890-892`.
     - Pass `fogSafePreview: Boolean(mission.config.fogOfWar)` and `fogOfWar: Boolean(mission.config.fogOfWar)` into the puzzle simulator so Fog missions (3, 5, 9, 10) enforce true Fog/Obstacle radar blocking.
  2. **Mission Stubs & Hints (`apps/web/src/lib/puzzles.ts`):**
     - Update Mission 3 hint to accurately teach that `opponent` scans visible tiles up to Fog/Obstacles (no longer claiming it pierces Fog).
     - Replace complete solutions in `solutionOutline` for Missions 6–10 with guided `# TODO:` starter templates (keeping the verified working scripts in `referenceSolution` for automated solvability tests and optional "Show Solution" button).
  3. **3-Star Rating Alignment (`apps/web/src/lib/puzzles.ts`, `PuzzleWorkspace.tsx`):**
     - Add an explicit `star3MaxTurns: number` field on each `PuzzleMission` matching its `star3Criteria` copy (e.g., Mission 6: `star3MaxTurns: 3`, `parTurns: 5`).
     - Update `savePuzzleCompletion(missionId, turnsUsed, parTurns, star3MaxTurns)` to award:
       - 3 stars if `turnsUsed <= star3MaxTurns`
       - 2 stars if `turnsUsed <= parTurns`
       - 1 star otherwise.
  4. **Warning vs Error Gating (`PuzzleWorkspace.tsx`):**
     - Compute `const hasErrors = diagnostics.some((d) => d.severity !== "warning");` and gate Run/Play/Step/Submit on `hasErrors` instead of `diagnostics.length > 0`.
  5. **Tests:** Update `puzzleEngine.test.ts` to verify all 10 `referenceSolution` scripts pass within `star3MaxTurns`, verify starter `solutionOutline` scripts do NOT auto-pass Missions 6–10, verify Watchtower vision expansion in Mission 9, and fix the stale `"5 curated missions"` test labels.

### R1.5 — Mobile Sticky Action Bar & Quick Play Error Feedback
- **Root Cause:** `PlayWorkspace.tsx` enables the mobile submit button during opponent `REVISION` turns; `LobbyClient.tsx` swallows `quickPlay` errors.
- **Specification:**
  - In `PlayWorkspace.tsx:693-709`, set `disabled={!canSubmitPlan}` and only display `"Execute Turn"` when `room.phase === "REVISION" && room.activeSeatIndex === room.viewerSeat && !isDirty`.
  - In `LobbyClient.tsx:134-150`, surface `quickPlay` errors into the lobby error banner (`setError(formatApiError(err))`) and re-enable the button in `finally`.

### R1.6 — Backend Rate Limiting & Quick Play Race Condition
- **Root Cause:** `RateLimitFilter` omits `/quick-play`, `/replay`, `/resign`, and `DELETE /api/rooms/{id}`; `RoomManager.quickPlay()` catches wrong exception type and skips `evictExpiredRooms`.
- **Specification:**
  - In `RateLimitFilter.java`, add rules:
    - `POST /api/rooms/quick-play` → bucket `"quick_play"`, limit `8 / 60s`
    - `POST /api/rooms/{id}/resign` → bucket `"resign"`, limit `10 / 60s`
    - `DELETE /api/rooms/{id}` → bucket `"delete_room"`, limit `10 / 60s`
    - `GET /api/rooms/{id}/replay` → bucket `"replay"`, limit `20 / 60s`
  - In `RoomRestController.java`, return a structured `ApiErrorResponse` (JSON) on `409 Conflict` when `/replay` is requested before `GAME_OVER`.
  - In `RoomManager.quickPlay(String playerName)`:
    - Call `evictExpiredRooms(clock.millis())` before scanning open 2P lobbies.
    - Catch `RoomJoinException | RoomNotFoundException | IllegalRoomStateException | IllegalStateException` inside the join loop and continue to the next candidate room (falling back to creating a new 2P room if none succeed).
  - Add unit tests in `RateLimitFilterTest` and `RoomManagerTest` covering concurrent quick-play fallback and `/quick-play` throttling.

### R1.7 — HexScript Parser/Evaluator DoS & Variable Cap Hardening
- **Root Cause:** Left-deep binary expression chains bypass `MAX_AST_DEPTH`, no script size / token / AST-node limit exists, and `PlayerSeat.variables` is unbounded.
- **Specification:**
  - **Script & AST Limits (`PlanTokenizer.java`, `PlanParser.java`):**
    - `MAX_SCRIPT_CHARS = 32_768` (32 KB) — reject upfront with a syntax error at line 1, col 1.
    - `MAX_TOKENS = 8_192` — reject in `PlanTokenizer`.
    - `MAX_AST_NODES = 4_096` and `MAX_BINARY_CHAIN = 128` — enforce in `PlanParser` across `parseOrExpr`, `parseAndExpr`, `parseEqualityExpr`, `parseRelationalExpr`, `parseAdditiveExpr`, and `parseTerm` so stack depth can never exceed `MAX_AST_DEPTH` even under `-Xss256k`.
    - Mirror `MAX_SCRIPT_CHARS` (32 KB) in `apps/web/src/lib/hexscriptValidator.ts` so users get immediate client-side feedback.
  - **Variable Cap (`AssignStmt.java`):**
    - `MAX_USER_VARIABLES = 128`. Before inserting a *new* variable key into `seat.mutableVariables()`, if `!vars.containsKey(name) && vars.size() >= MAX_USER_VARIABLES`, throw `new EvalError("Variable limit exceeded (max " + MAX_USER_VARIABLES + ")")`.
  - **Tests:** Add unit tests in `PlanParserTest` (chained `1+1+...` 2,000 times, >32 KB script) and `PlanExecutorTest` (129 distinct variables) verifying clean rejection without `StackOverflowError`.

### R1.8 — Zombie Human Seat Eviction
- **Root Cause:** `PlayerSeat.humanJoined()` / `markJoined()` sets `connected = true` without tracking whether a WebSocket session ever connected.
- **Specification:**
  - Track `boolean wsConnected` and `long joinedAtEpochMs` on `PlayerSeat`.
  - When a human creates or joins a room via REST, set `wsConnected = false`, `connected = false`, and set `disconnectDeadlineEpochMs = nowMs + JOIN_WS_GRACE_MS` (default `60_000L`, configurable).
  - When `WebSocketPresenceListener` connects the seat (`markSeatConnected`), set `wsConnected = true`, `connected = true`, and clear `disconnectDeadlineEpochMs`.
  - If the player never completes WS handshake before `disconnectDeadlineEpochMs`, the existing disconnect-forfeit / abandoned-room eviction sweep cleanly reclaims the room slot.
  - Ensure unit tests that test REST-only game progression without WS (if any) either use configurable grace or explicitly call `markSeatConnected`.

### R1.9 — Fog-of-War Anti-Cheat Hardening
- **Root Cause:** Redacted `TurnEventView` exposes `event.type().name()`, and `projectPlayers()` exposes exact `ownedRegionCount` under Fog of War.
- **Specification:**
  - In `RoomViewProjection.java`:
    - When `shouldRedact` is `true`, emit `type = "HIDDEN"` (instead of `MOVE`/`INVEST`/`SHOOT`/etc.) and `message = "Activity detected in Fog of War."`.
    - In `projectPlayers()`, when `fogOfWar && !openObserver` (i.e. 2P player viewing opponent, or 2P spectator viewing either player during an active match before `GAME_OVER`), return `ownedRegionCount = null` (or `-1` if primitive — change `PlayerSummaryView.ownedRegionCount` to nullable `Integer` in Java and `number | null` in TypeScript, rendering `"?"` in `PlayerHudCards.tsx`).
    - On `GAME_OVER`, reveal full `ownedRegionCount` for all seats.
  - Update `RoomViewProjectionTest` to assert redacted events have `type == "HIDDEN"` and fogged opponent/spectator `ownedRegionCount == null`.

### R1.10 — Bot AI Personalities & Adaptive Swap Fixes
- **Root Cause:** `RUSHER`, `ECONOMIST`, `FORTRESS`, and `HUNTER` ignore `BotDifficulty`, lack `while` loops (1 action/turn), call `relocate` without `owner == 1`, and compute `(10 ^ digits) * 3` without clamping `digits`.
- **Specification:**
  - In `BotPlanLibrary.java`:
    - Parameterize all 5 personalities (`BALANCED`, `RUSHER`, `ECONOMIST`, `FORTRESS`, `HUNTER`) by `BotDifficulty` (`EASY`: 2 steps/turn, `NORMAL`: 4 steps/turn, `HARD`: 6 steps/turn, `EXPERT`: 8 steps/turn) inside a bounded `while (steps < maxSteps)` loop.
    - Guard every `relocate` call with `if (owner == 1) { relocate }` so bots never abort a turn by relocating onto a neutral tile.
    - Replace raw `(10 ^ digits) * 3` with a clamped helper expression (`if (digits > 6) { digits = 6 }` before `10 ^ digits`) so combat formulas never overflow 32-bit signed `int`.
    - Ensure `FORTRESS` actively prioritizes nearby `FORTRESS`/`WATCHTOWER` tiles and defends its City Center, while `HUNTER` pursues detected enemy directions with bounded multi-step movement + attack.
  - Add tests in `BotPlanLibraryTest` compiling and executing all `5 personalities × 4 difficulties` against a mock/real `GameEngine` (including high-deposit tiles `>= 1_000_000_000` and neutral tiles) verifying zero `SCRIPT_ERROR`s and `>= 2` actions/turn for `HARD`/`EXPERT`.

---

## 3. Round 2 — Production Polish, Observability, Docs & Testing

### R2.1 — Backend Concurrency, State Integrity & Engine Polish
1. **Eliminate CHM Nested Locking (`RoomManager.java`):**
   - In `closeRoom()`, `evictExpiredRooms()`, and `evictIdleRooms()`, remove the `GameSession` from `sessions` and `seatTokens` first, then invoke `broadcaster.broadcastRoomClosed(...)` and `broadcaster.clearRoom(...)` *outside* `sessions.computeIfPresent` and `synchronized (roomCreationLock)`.
   - Align `evictIdleRooms()` to broadcast `ROOM_CLOSED` (reason `"IDLE_TIMEOUT"`) just like `evictExpiredRooms()`.
2. **Fix `"IDLE"` Eviction Reporting (`GameSession.java`, `RoomManager.java`):**
   - Update `GameSession.summaryView(long idleTtlMs, long finishedTtlMs, long nowMs)` to accept `nowMs` from `RoomManager.listRoomSummaries()` instead of reusing `ownerLastActivityEpochMs`.
3. **Fix `DISCONNECT_FORFEIT` & `rematch()` Cleanup (`RoomViewProjection.java`, `GameSession.java`):**
   - Emit `winReason = forfeitedByDisconnect ? "DISCONNECT_FORFEIT" : "SURRENDER"` when `forfeitWinnerSeat != null`.
   - Clear `seats[i].activeExecutor()` in `markGameOverLocked()` (covers `resign()`).
   - Reset `forfeitedSeat = null`, `preForfeitPhase = null`, `forfeitedByDisconnect = false`, and `lastEmoteEpochMs` on `rematch()`.
4. **`GameConfig` Upper Bounds & Name Sanitization (`GameConfig.java`, `RoomRestController.java`):**
   - Enforce sane upper bounds in `GameConfig`: `initBudget <= 1_000_000`, `initCenterDeposit <= 100_000`, `maxDeposit <= 10_000_000`, `interestPct <= 100`, `revCost <= 100_000`, `initPlanSeconds <= 3600`, `planRevSeconds <= 3600`, `maxTurns <= 500`. Mirror limits in `GAME_CONFIG_LIMITS` (`hexscript.ts`).
   - Sanitize `playerName` / `viewerName`: strip control characters, trim, and cap to 24 characters.
5. **Engine Edge Cases (`GameEngine.java`, `UnaryMinusExpr.java`, `BinaryExpr.java`, `GameSession.java`, `HexScriptApplication.java`):**
   - `executeShoot()`: only append `"(Fortress halved)"` when `effectiveDamage < amount`.
   - `executeInvest()`: compute integer investment against `Math.max(0, config.maxDeposit() - region.depositInt())` so fractional `< 1.0` deductions don't log `"Invested 0"`.
   - `UnaryMinusExpr`: throw `EvalError("Integer overflow...")` on `-Integer.MIN_VALUE` (consistent with `BinaryExpr` and `MathFuncExpr`).
   - `BinaryExpr.MOD`: throw `EvalError("Modulo by zero")` on `% 0`.
   - `SeatTokenChannelInterceptor`: re-validate `roomManager.resolveSeat(principal.seatToken())` on `SUBSCRIBE` and `SEND`.
   - Replace `ArrayList.remove(0)` in `GameSession.eventLog` with `ArrayDeque`.
   - Remove unused `@EnableScheduling` from `HexScriptApplication.java`.

### R2.2 — Frontend UX, Accessibility & State Polish
1. **`HexBoard.tsx` Accessibility, Legend & Camera:**
   - Remove `role="img"` from `<svg>` (use `role="grid"` or `aria-label` on wrapper) so interactive hex `<g role="button">` elements remain accessible; implement roving `tabIndex` (only selected/focused tile has `tabIndex={0}`) and visible `focus-visible` ring.
   - Add `FORTRESS`, `WATCHTOWER`, and `RUIN` to `buildTileAriaLabel` and the Board Legend.
   - Always apply `touch-none` on the board interaction surface so 2-finger pinch-to-zoom works smoothly starting from `zoom === 1`.
   - Reset scroll position on `handleFit` and compute `fitBaseWidth` so boards wider than the container scale down cleanly.
2. **Keyboard Shortcuts & Mobile Tabs (`PlayWorkspace.tsx`):**
   - Bind `[N]` keydown handler to trigger step-forward when paused (matching `PlaybackControls` tooltip).
   - Add `role="tab"` and `aria-selected` to mobile tab buttons inside `role="tablist"`.
3. **State & Networking Hygiene:**
   - `CreateRoomForm.tsx`: reset `enableTerrain` to `Boolean(merged.enableTerrain)` on every archetype switch.
   - `countdown.ts`: call `setNowMs(Date.now())` immediately when `active` flips to `true`.
   - `api.ts` & `gameStore.ts`: accept optional `signal?: AbortSignal` on `getRoom` and `validatePlan` and wire `wakeAbort.signal`; call `clearLintTimer()` when a snapshot overwrites a clean draft.
   - `stompClient.ts`: treat initial transient WebSocket failure during retry #1..#5 as `"reconnecting"` rather than flashing a red `CONNECTION_ERROR` banner immediately.
   - `replay.ts` & `ReplayWorkspace.tsx`: harden `isValidReplay` (validate `config.rows/cols`, `players`, `recordedAtEpochMs`), reset `event.target.value = ""` after JSON file import, and retry `localStorage.setItem` by popping older replays on `QuotaExceededError`.
   - `RoomOverlays.tsx`: show `"Watch Replay"` only when `room.phase === "GAME_OVER"`.
   - `TileInspector.tsx` & `ActionFeed.tsx`: add `.catch(() => {})` on `navigator.clipboard.writeText(...)` and clean up `setTimeout` on unmount.
   - `PlayWorkspace.tsx`: sync VFX cleanup timeout to active `PlaybackSpeed` (skip scheduling VFX timers on `INSTANT`).
   - Delete unused static assets `apps/web/public/logo.png` (915 KB) and `apps/web/public/webmap.png` (134 KB).

### R2.3 — Documentation & In-App Guide Parity
Update all 5 files to reflect HexScript v2 accurately:
- `README.md`: update feature summary (6 terrains, Territory Control & Turn Limit wins, 10 Puzzles with 3-star ratings, `/replay`, Quick Play 2P, Resign, Bot Personalities) and replace stale `"Current Status: Phases 0–5 are complete."`.
- `docs/language-spec.md`: document `FORTRESS`, `WATCHTOWER`, `RUIN` under `### Terrain Types`, document unary `-` in `## 5. Operators`, and note the `realTurn >= 6` gate on Territory Control win and the new 32 KB / 128-variable safety limits.
- `docs/architecture.md`: add `POST /api/rooms/quick-play`, `GET /api/rooms/{roomId}/replay`, `POST /api/rooms/{roomId}/resign`, `/replay` route + `ReplayWorkspace`, 10-mission `hexscript.puzzles.v2`, and `BotPersonality`.
- `apps/web/src/app/how-to-play/page.tsx`: add `TERRITORY_CONTROL` & `TURN_LIMIT` win conditions, `log <expr>`, dynamic `move(d)` / `shoot(d, expr)`, `FORTRESS`/`WATCHTOWER`/`RUIN` terrain rules, and fix the inaccurate radar-through-obstacles note under Fog of War.
- `apps/web/src/components/game/HexScriptCheatSheet.tsx`: add `FORTRESS`/`WATCHTOWER`/`RUIN` terrain codes and unary `-` in operator precedence.

### R2.4 — Production Observability, Next.js Hardening, Docker & CI/CD
1. **Backend Observability & Readiness:**
   - Update `GET /api/health` to return `503 Service Unavailable` (`{"status":"SHUTTING_DOWN"}`) once `ServerShutdownNotifier.stop()` is invoked, and include lightweight `activeRooms` count (Zero-DB, no extra deps).
   - Enable structured JSON console logging in `application.properties` (overridable via `HEXSCRIPT_LOG_FORMAT`, default `ecs` in production profile) and document `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS` in `docs/deployment.md`.
2. **Next.js Metadata, Error Boundaries & Security Headers:**
   - Add per-route `metadata` (`title`, `description`, `openGraph`, `twitter`) across `layout.tsx`, `/how-to-play`, `/puzzles`, `/replay`, and `/play/[roomId]`.
   - Add `apps/web/src/app/error.tsx`, `apps/web/src/app/not-found.tsx`, and `apps/web/src/app/robots.ts`.
   - Add HTTP security headers in `apps/web/next.config.ts` (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`).
3. **Docker, Cloud Run & CI/CD:**
   - `apps/web/Dockerfile`: use `${PORT:-3000}` in `HEALTHCHECK`.
   - `apps/server/Dockerfile`: remove `|| true` from dependency pre-fetch (or replace with `--continue` only if needed, failing fast on real errors).
   - `deploy/cloudrun-service.yaml`: add `livenessProbe` on `/api/health`.
   - `.github/workflows/ci.yml`:
     - Add `/replay` to the Docker container smoke test curl checks.
     - Enable BuildKit / GitHub Actions layer caching (`cache-from: type=gha`, `cache-to: type=gha,mode=max`) in `docker-ci`.

### R2.5 — Test Coverage Expansion
1. **Backend (`apps/server/src/test`):**
   - `StompMultiRoomIntegrationTest`: add live STOMP integration tests for **Spectator Fog redaction** (verifying `HIDDEN` event type & `ownedRegionCount == null`), **Rematch**, and **Resign**.
   - `RateLimitFilterTest`, `RoomManagerTest`, `PlanParserTest`, `PlanExecutorTest`, `BotPlanLibraryTest`: cover all R1.6–R1.10 & R2.1 fixes.
2. **Frontend (`apps/web/src`):**
   - Add unit tests for `quickPlay` and `fetchRoomReplay` in `api.test.ts` and Quick Play error banner in `LobbyClient.test.tsx`.
   - Add component tests for `ReplayWorkspace.tsx` (hydration-safe load, Play from end resets to 0, full event reconstruction, malformed JSON import error).
   - Add tests for `CreateRoomForm` (2P `fogOfWar: true`, archetype switching resets `enableTerrain`) and `turnSimulator.test.ts` (obstacle ray with `fogOfWar: false` vs `true`).
   - Update `puzzleEngine.test.ts` (all 10 missions, Watchtower vision, 3-star criteria, starter stubs).

---

## 4. Verification Criteria

Every change must satisfy:
1. **Backend:** `.\gradlew.bat test` passes with 0 failures and 0 errors.
2. **Frontend:** `npm run lint` (0 errors, 0 warnings), `npx tsc --noEmit` (0 errors), `npm test` (100% passing), and `npm run build` succeed cleanly.
3. **CI:** All 4 GitHub Actions jobs (`Monorepo Structure & Git Hygiene`, `Backend Build, Full Test Suite & Packaging`, `Frontend Lint, Typecheck, Tests & Build`, `Docker Compose Build & Container Smoke Test`) pass on `main` with 0 annotations/warnings.
