# HexScript Round 3 — Security, Parity, Replay, Campaign & Production Hardening Specification

**Date:** 2026-12-03  
**Architecture Constraint:** Strictly Serverless / Zero-DB (in-memory Spring Boot server + Next.js frontend + browser `localStorage`)  
**Baseline Commit:** `9d75a59`  
**Scope:** Addresses every High, Medium, and Low finding from the post-Round-2 comprehensive audit across `apps/server`, `apps/web`, `docs/`, `deploy/`, and `.github/workflows/ci.yml`.

---

## 1. Goals & Non-Goals

### Goals
1. **Phase 3A — Backend Security, DoS Prevention & Lifecycle Hardening:**
   - Close Quick Play 2P Fog-of-War bypass and spectator ghosting; make opted-in spectator rooms actually watchable.
   - Eliminate `StackOverflowError` DoS under `-Xss256k` in `PlanParser`.
   - Eliminate CPU starvation / multi-room freeze in `PlanExecutor`, `GameEngine`, `GameSession`, and `TurnScheduler`.
   - Prevent room capacity exhaustion via unconnected zombie rooms and fix the `LOBBY` disconnect-join race.
   - Fix `ruinClaimed` replay detection, enable STOMP heartbeats, add per-seat STOMP command rate limiting, unify `idleTtlMs`/`finishedTtlMs`/`Clock` across broadcaster & REST endpoints, and harden `RateLimitFilter` defaults & IPv4-mapped IPv6 handling.
2. **Phase 3B — Frontend Parity, Replay Theater, Campaign, A11y & Security:**
   - Fix `ReplayWorkspace` mount race & sidebar loop, `DEFEAT` territory clearing, URL compression, tile inspection, metadata/scripts display, single-step controls, and keyboard/HTML accessibility.
   - Enforce true Fog of War in Campaign/Puzzle missions, fix Mission 2's impossible 3-star threshold, fix Mission 5 Bot AI in Fog, and fix Mission 3 & 5 starter stubs.
   - Restore 100% client–server parity in `TileInspector` (Relocate Est. from City Center, Watchtower copy), `hexscriptValidator` (`MAX_BINARY_CHAIN`, `MAX_AST_DEPTH`), `turnSimulator` (`MAX_USER_VARIABLES`, `-INT32_MIN`), `CreateRoomForm` (8 config upper bounds), and `gameStore` (`lintTimer` cancellation, `AbortSignal`, stale delta ignore).
   - Complete `HexBoard` arrow-key roving-focus navigation, mobile `PlaybackControls` & `Simulate` gating, `RoomBrowser` spectator cap gating, Next.js CSP/HSTS headers, and `/play/[roomId]` safe decoding + `noindex` metadata.
3. **Phase 3C — Docs, CI/CD, Docker/Cloud Run & Test Coverage:**
   - Align `docs/language-spec.md`, `how-to-play/page.tsx`, and `docs/architecture.md` with current server behavior.
   - Add least-privilege `permissions` and `concurrency` to `.github/workflows/ci.yml`; pin Docker base image versions and tune Cloud Run `JAVA_OPTS` & proxy header trust.
   - Close Vitest unit test gaps for core interactive UI components.

### Non-Goals
- Introducing any external database, Redis, or persistent user accounts.
- Breaking compatibility with existing `HexScriptReplayV1` JSON payloads stored in `localStorage` or shared via v1 URL hashes.

---

## 2. Phase 3A — Backend Security, DoS Prevention & Lifecycle Hardening

### 3A.1 Quick Play 2P Fog-of-War & Spectator Visibility Policy
- **Files:** `RoomManager.java`, `RoomViewProjection.java`, `CreateRoomForm.tsx`
- **Specification:**
  1. In `RoomManager.quickPlay(String playerName)`:
     - When creating a new `TWO_PLAYER_ONLINE` room, pass an explicit `GameConfig` derived from `GameConfig.defaults(true)` with `fogOfWar = true` and `enableTerrain = true` (matching `CreateRoomForm`'s 2P default), and set `allowSpectators = false` so public Quick Play rooms cannot be ghosted via unauthenticated `/spectate`.
     - Only match open `TWO_PLAYER_ONLINE` lobbies whose `allowSpectators == false` (or standard public lobbies) so Quick Play never silently drops a player into a ghostable room.
  2. In `RoomViewProjection.projectLocked(...)`:
     - Unify `openObserver` policy:
       - `phase == TurnPhase.GAME_OVER`: `openObserver = true` for all viewers.
       - For `spectator == true`: `openObserver = allowSpectators` (when a host explicitly opts into spectators, spectators can watch the full match as documented in `docs/architecture.md:78`; when `allowSpectators == false`, `/spectate` is rejected with 403/409 anyway).
       - For players (`!spectator`): `openObserver = !Boolean.TRUE.equals(config.fogOfWar())`.
     - In `CreateRoomForm.tsx`, annotate the `Allow Spectators` toggle with helper text noting that spectators see the full map even in Fog of War.
  3. Update `StompWebSocketIntegrationTest` and `GameSessionTest` to assert:
     - Quick Play 2P rooms have `fogOfWar = true`, `enableTerrain = true`, `allowSpectators = false`, and reject `/spectate`.
     - Opted-in spectator rooms (`allowSpectators = true`) deliver open-observer telemetry to spectators while keeping players fogged.

### 3A.2 `PlanParser` `StackOverflowError` Protection Under `-Xss256k`
- **Files:** `PlanParser.java`, `hexscriptValidator.ts`
- **Specification:**
  - Reduce `MAX_AST_DEPTH` from `256` to `32` in `PlanParser.java` (each nested parenthesized expression traverses 10 recursive methods; depth 32 caps stack usage at ~320 frames, safely fitting within `-Xss256k` on JVM platform threads).
  - Mirror `MAX_AST_DEPTH = 32` in `apps/web/src/lib/hexscriptValidator.ts`.
  - Add a unit test in `PlanParserTest` verifying `"(".repeat(40) + "1" + ")".repeat(40)` throws `PlanSyntaxException` cleanly (never `StackOverflowError`), even on a thread with a small stack.

### 3A.3 CPU Starvation & Multi-Room Freeze Mitigation
- **Files:** `PlanExecutor.java`, `EvalContext.java`, `GameEngine.java`, `GameSession.java`, `TurnScheduler.java`
- **Specification:**
  1. **Expression Evaluation Budget:** Add an expression evaluation counter (`MAX_EXPR_EVALS_PER_TURN = 50_000`) incremented on binary/unary/sensor evaluations in `PlanExecutor` / `EvalContext`. Exceeding the budget terminates turn execution cleanly with an `EvalError` / turn cap event instead of burning CPU.
  2. **Per-Step Vision Caching in `GameEngine`:** Cache `Set<HexGrid.Coord>[] cachedVision` (per seat) inside `GameEngine`. Compute lazily on first `computeOpponent`/`computeNearby` call in Fog of War, and invalidate the cache whenever any mutation occurs (move, invest, collect, shoot, relocate, defeat, ruin claim, turn advance).
  3. **Avoid Per-Action Full-Board Peak Stats Scan in `INSTANT` Mode:** In `GameSession.executeInstantTurnLocked`, invoke `observePeakStatsLocked()` once after the synchronous action batch completes (and on `DEFEAT`/`GAME_OVER`), rather than scanning `rows * cols * 2` tiles on every single action up to 50,000 times.
  4. **Multi-Threaded `TurnScheduler`:** Increase `createDefaultTaskScheduler()` pool size from `1` to `Math.max(2, Math.min(4, Runtime.getRuntime().availableProcessors()))` so a busy room cannot starve eviction, presence, or other rooms' ticks.

### 3A.4 Unconnected Zombie Room Eviction & `LOBBY` Disconnect Race
- **Files:** `GameSession.java`, `RoomManager.java`
- **Specification:**
  1. **Unconnected Room Grace Period:** Add `UNCONNECTED_JOIN_GRACE_MS = 90_000L`. For *all* newly created rooms (`LOBBY` and `ONE_PLAYER_BOT`), if Seat 0 has never connected via WebSocket (`!seat0.hasEverConnected()`) and `nowMs - createdAtEpochMs >= UNCONNECTED_JOIN_GRACE_MS`, mark the room eligible for eviction with reason `"UNCONNECTED"`. Report `evictionDeadlineEpochMs` accurately in `RoomViewResponse` while unconnected.
  2. **Clear Abandonment on Guest Join:** In `GameSession.joinSecondPlayer(...)`, reset `abandonedDeadlineEpochMs = null` when Seat 1 joins so a guest joining a `LOBBY` whose host briefly disconnected is not immediately evicted before Seat 1's WebSocket connects.
  3. Add unit tests in `GameSessionTest` / `RoomManagerTest` for both scenarios.

### 3A.5 Replay `ruinClaimed` Detection Fix
- **Files:** `GameSession.java`
- **Specification:**
  - In `GameSession.recordEventLocked(...)`, determine `ruinClaimed` reliably by comparing the tile's terrain before vs. after the action (`terrainBefore == TerrainType.RUIN && terrainAfter == TerrainType.NORMAL`) — or matching `event.message().contains("Ruin bounty")` as fallback — instead of the broken `"Ancient Ruin"` substring check.
  - Add unit test in `GameSessionTest` verifying `MatchReplayResponse` emits `ruinClaimed = true` when a crew steps onto a `RUIN` tile.

### 3A.6 STOMP Heartbeats, Per-Seat STOMP Rate Limiting & TTL/Clock Consistency
- **Files:** `WebSocketConfig.java`, `RoomWebSocketController.java`, `RoomBroadcaster.java`, `RoomRestController.java`, `RoomViewProjection.java`
- **Specification:**
  1. **STOMP Heartbeats:** In `WebSocketConfig.configureMessageBroker(...)`, register a dedicated `ThreadPoolTaskScheduler` (`poolSize = 1`, daemon, prefix `"hexscript-ws-heartbeat-"`) and configure `.setHeartbeatValue(new long[]{15_000L, 15_000L}).setTaskScheduler(heartbeatScheduler)` on `enableSimpleBroker`.
  2. **Per-Seat STOMP Rate Limiting:** Add lightweight sliding-window / fixed-window per-seatToken rate limiters in `RoomWebSocketController`:
     - `/plan`: max `15` per `10s`
     - `/sync`: max `10` per `10s`
     - `/playback` & `/playback/step`: max `30` per `10s`
     - Excess frames throw an `IllegalRoomStateException` / rate-limit error handled by `@MessageExceptionHandler` (no disconnect, clean error queue notification).
  3. **TTL & Clock Consistency:** Pass `idleTtlMs`, `finishedTtlMs`, and `Clock` into `RoomBroadcaster` and use `roomManager.viewForSeat(session, viewerSeat)` in `RoomBroadcaster` and `RoomRestController` (`convertLobbyToBot`, `continueVsBot`) so `evictionDeadlineEpochMs` and `evictionReason` always reflect configured TTLs and injected `Clock`.

### 3A.7 `RateLimitFilter` Hardening
- **Files:** `application.properties`, `RateLimitFilter.java`, `deploy/cloudrun-service.yaml`, `docs/deployment.md`
- **Specification:**
  - Change default `hexscript.ratelimit.trust-forwarded-headers` in `application.properties` to `false` (safe by default for direct exposure).
  - Explicitly set `HEXSCRIPT_RATELIMIT_TRUST_FORWARDED_HEADERS=true` in `deploy/cloudrun-service.yaml` and document it for Render / reverse-proxy deployments in `docs/deployment.md`.
  - In `RateLimitFilter.isInternalProxyAddress(String ip)`, strip any leading `::ffff:` (case-insensitive) before checking IPv4 private/loopback prefixes so dual-stack proxies forwarding IPv4-mapped IPv6 addresses are recognized properly.

---

## 3. Phase 3B — Frontend Parity, Replay Theater, Campaign, A11y & Security

### 3B.1 Replay Theater Fixes & Polish
- **Files:** `apps/web/src/components/replay/ReplayWorkspace.tsx`, `apps/web/src/lib/replay.ts`, `apps/web/src/app/error.tsx`
- **Specification:**
  1. **Eliminate Mount Race & Sidebar Loop:** Combine the two initialization `useEffect`s in `ReplayWorkspace.tsx` into one effect keyed strictly on `[initialRoomId]` with an `AbortController`:
     - Synchronously read hash / `localStorage` inside the effect (using `queueMicrotask` only if required by lint, or resolving locally before deciding whether to fetch).
     - Only call `fetchRoomReplay(initialRoomId, { signal })` when `initialRoomId` is set AND not found in hash or local history.
     - Selecting another replay from the Local Match History sidebar updates `activeReplay` without re-triggering the fetch effect.
  2. **Faithful `DEFEAT` Reconstruction (`replay.ts`):** When `ev.actionType === "DEFEAT"` (or `ev.tileTypeAfter === "NEUTRAL"` on a city center defeat), identify the defeated seat (`ev.tileOwnerAfter` / previous owner of `(ev.row, ev.col)`) and clear all tiles owned by that seat to neutral (`ownerSeat: null`, `type: "NEUTRAL"`, `deposit: 0`, `visibility: "NEUTRAL"`).
  3. **URL Hash Compression (`replay.ts`):** Add compact share encoding (`encodeReplayToHashAsync` / deflate via `CompressionStream` with `#replay2=` prefix, falling back to existing `#replay=` base64url v1) and decode both `#replay2=` and `#replay=` seamlessly.
  4. **Rich Replay UI & Controls (`ReplayWorkspace.tsx`):**
     - Display match metadata banner (`winnerSeat`, `winReason`, mode, date).
     - Render `TileInspector` for `selectedTile`.
     - Add collapsible "Final Scripts" panel displaying `activeReplay.finalPlans` per seat.
     - Derive `activeSeatIndex` from the current event (`activeReplay.events[cursor - 1]?.seatIndex ?? 0`) instead of hardcoding `0`.
     - Add `<` (step back 1) and `>` (step forward 1) buttons plus keyboard shortcuts (`Space` = Play/Pause, `ArrowLeft` = step back, `ArrowRight` = step forward when not focused in an input).
  5. **Accessibility Fixes:**
     - Replace `className="hidden"` on the `Import JSON` `<input type="file">` with `sr-only` and `focus-within:ring-2` on its `<label>`.
     - Replace `<Link><Button>...</Button></Link>` with `<Link className={buttonVariants(...)}>...</Link>` in `ReplayWorkspace.tsx` and `apps/web/src/app/error.tsx`.

### 3B.2 Campaign / Puzzle Fog-of-War & Mission Fixes
- **Files:** `apps/web/src/lib/puzzleEngine.ts`, `apps/web/src/lib/turnSimulator.ts`, `apps/web/src/lib/puzzles.ts`
- **Specification:**
  1. **True Fog-of-War Radar Filtering in Puzzles:** In `puzzleEngine.ts`, when `mission.config.fogOfWar` is `true`, compute per-seat vision sets (including owned `WATCHTOWER` radius-3 vision) and mask unseen enemy tiles to `visibility: "FOG"` before passing the board to `simulateTurnPreview` for each seat. In `turnSimulator.ts`, ensure `isEnemyTile` returns `false` for tiles outside the viewer's vision when `ctx.fogOfWar` is `true`.
  2. **Mission 2 3-Star Solvability:** Add explicit `star3MaxTurns` to Missions 1–5 (specifically Mission 2: `parTurns: 5`, `star3MaxTurns: 4` — mathematically achievable with Gold Vein + compound interest, verified by automated `referenceSolution` test).
  3. **Mission 5 Bot & Mission 3/5 Starter Stubs:**
     - Update Mission 5 `botPlan` so when `opp == 0` under Fog of War, the Bot actively scouts/expands toward the player's side instead of idling in `else {} done`.
     - Update Mission 3 and Mission 5 `solutionOutline` starter templates to include a `while` loop / scouting scaffold so players aren't trapped resetting to City Center on every turn.
  4. Update `puzzleEngine.test.ts` to verify Fog blocking in Missions 3/5/9/10 and that all 10 `referenceSolution` scripts earn 3 stars.

### 3B.3 Client–Server Parity & Store Fixes
- **Files:** `TileInspector.tsx`, `HexBoard.tsx`, `hexscriptValidator.ts`, `turnSimulator.ts`, `CreateRoomForm.tsx`, `gameStore.ts`, `api.ts`
- **Specification:**
  1. **`TileInspector.tsx`:** Compute `Relocate Est.` distance from `viewerPlayer.cityCenterRow / cityCenterCol` (matching `GameEngine.java:573-575`) instead of `crewRow / crewCol`. Update Watchtower copy in `TileInspector.tsx` and `HexBoard.tsx` tooltip to `Watchtower (Radius 3 Vision)`.
  2. **`hexscriptValidator.ts`:** Enforce `MAX_BINARY_CHAIN = 128` and `MAX_AST_DEPTH = 32` to match `PlanParser.java`.
  3. **`turnSimulator.ts`:** Enforce `MAX_USER_VARIABLES = 128` before inserting new variables, and throw an overflow error on unary `-INT32_MIN` (matching `UnaryMinusExpr.java`).
  4. **`CreateRoomForm.tsx`:** Validate upper bounds for all 8 numeric config fields against `GAME_CONFIG_LIMITS` (`maxInitPlanSeconds`, `maxPlanRevSeconds`, `maxInitBudget`, `maxInitCenterDeposit`, `maxRevCost`, `maxMaxDeposit`, `maxInterestPct`, `maxMaxTurns`).
  5. **`gameStore.ts` & `api.ts`:**
     - In `validateDraftPlan`: call `clearLintTimer()`, abort any previous in-flight `validatePlan` request via a dedicated `AbortController`, and pass `signal` to `api.validatePlan(targetScript, signal)`.
     - In `applyRoomDelta`: ignore stale deltas where `delta.stateSeq <= (prev.stateSeq ?? 0)` (not just `===`).

### 3B.4 HexBoard Keyboard Navigation, Mobile UX & Lobby Polish
- **Files:** `HexBoard.tsx`, `PlayWorkspace.tsx`, `RoomBrowser.tsx`
- **Specification:**
  1. **`HexBoard.tsx` Arrow-Key Roving Focus:** Track `focusedTile` (defaulting to `selectedTile ?? { row: 0, col: 0 }`). In `handleTileKeyDown`, handle `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`, `Home`, and `End` to move focus across valid grid coordinates (`0..rows-1`, `0..cols-1`), update `focusedTile`, and imperatively `.focus()` the target tile `<g data-tile-key="r,c">`.
  2. **`PlayWorkspace.tsx` Mobile UX:**
     - Render `PlaybackControls` visibly on mobile (`< lg`) when `mobileTab === "board"` and `room.phase === "EXECUTING"` (or `room.paused`), so mobile users watching execution can pause/step/adjust speed without leaving the board.
     - Disable the mobile sticky `Simulate` button when `room.phase === "LOBBY" || room.phase === "EXECUTING"`.
  3. **`RoomBrowser.tsx`:** Disable the `Spectate` button when `(room.spectatorCount ?? 0) >= 3` and display `"Full (3/3)"`.

### 3B.5 Next.js Security Headers & `/play/[roomId]` Route Hardening
- **Files:** `apps/web/next.config.ts`, `apps/web/src/app/play/[roomId]/page.tsx`
- **Specification:**
  1. In `next.config.ts`, add:
     - `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
     - `Content-Security-Policy`: `default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' http: https: ws: wss:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'` (keeps Next.js hydration + configurable backend HTTP/WS URLs working while blocking framing, third-party script injection, and base-URI hijacking).
  2. In `apps/web/src/app/play/[roomId]/page.tsx`:
     - Wrap `decodeURIComponent(roomId)` in `try/catch`; call `notFound()` on `URIError`.
     - Export `generateMetadata` returning a dynamic title (`Match ${safeRoomId} — HexScript`) and `robots: { index: false, follow: false }`.

---

## 4. Phase 3C — Docs, CI/CD, Docker/Cloud Run & Test Coverage

### 4.1 Documentation Parity
- **`docs/language-spec.md` & `apps/web/src/app/how-to-play/page.tsx`:** Document that `opponent` and `nearby` respect Fog of War (`config.fogOfWar == true`) and stop at `OBSTACLE` tiles on both server and client simulator.
- **`docs/architecture.md`:** Add STOMP `/app/rooms/{roomId}/resign`, document `/api/health` (`activeRooms`, `503 SHUTTING_DOWN`), and clarify Quick Play's `fogOfWar=true, enableTerrain=true, allowSpectators=false` defaults + opted-in spectator open-observer policy.
- **`docs/deployment.md`:** Document `HEXSCRIPT_RATELIMIT_TRUST_FORWARDED_HEADERS=true` for reverse-proxy deployments (Render, Cloud Run, Nginx).

### 4.2 CI/CD, Docker & Cloud Run
- **`.github/workflows/ci.yml`:** Add top-level `permissions: { contents: read }` and `concurrency: { group: ${{ github.workflow }}-${{ github.ref }}, cancel-in-progress: true }`.
- **`apps/server/Dockerfile` & `apps/web/Dockerfile`:** Pin concrete patch/minor tags (e.g., `eclipse-temurin:25.0.1_8-jdk-alpine` / `jre-alpine` or verified available tags from Docker Hub, `node:24.11-alpine`) — verify during Docker build in CI.
- **`deploy/cloudrun-service.yaml`:** Override `JAVA_OPTS` to enable full C2 JIT on Cloud Run's 1 vCPU / 1 GiB instance (`-Xms256m -Xmx512m -XX:+UseG1GC -XX:+ExitOnOutOfMemoryError`) and set `HEXSCRIPT_RATELIMIT_TRUST_FORWARDED_HEADERS=true`.

### 4.3 Frontend Vitest Coverage
- Add focused unit test files covering core interactive components:
  - `MatchHeader.test.tsx` (countdown, resign confirm, eviction badge)
  - `PlaybackControls.test.tsx` (`canControlPlayback` permissions, pause/step/speed)
  - `PlayerHudCards.test.tsx` (disconnect countdown, fog redaction, HP/budget)
  - `ActionFeed.test.tsx` (filter tabs, copy log)
  - `RoomOverlays.test.tsx` (`JoinRoomGate`, `GameOverOverlay` rematch & continue-vs-bot)
  - `JoinRoomForm.test.tsx`, `ServerWakeupOverlay.test.tsx`, `HexScriptCheatSheet.test.tsx`

---

## 5. Verification Criteria
1. **Backend:** `.\gradlew.bat test` passes 100% with zero warnings/errors; new tests cover Quick Play Fog/spectator, `PlanParser` deep parens, `PlanExecutor` expression budget, `GameEngine` vision cache, zombie unconnected eviction, `LOBBY` join race, `ruinClaimed`, STOMP rate limit, and IPv4-mapped IPv6 proxy parsing.
2. **Frontend:** `eslint` (0 errors, 0 warnings), `tsc --noEmit` (clean), `vitest run` (all existing + new component/parity/replay/puzzle tests pass), and `next build` succeeds cleanly.
3. **CI:** All 4 GitHub Actions jobs (`Git Hygiene`, `Backend`, `Frontend`, `Docker`) pass on `main`.
