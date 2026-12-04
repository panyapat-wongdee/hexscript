# HexScript Round 7: Reliability, Privacy, Engine Parity & Infrastructure Hardening — Design Specification

**Date:** 2026-12-04  
**Baseline Commit:** `e4c1f01`  
**Scope:** Full-stack remediation of every High (7), Medium (15), and Low/Polish (7) finding plus test coverage gaps from the post-Round-6 deep audit across `apps/server`, `apps/web`, Docker/CI/CD, shared parity corpus, and documentation.  
**Architecture Constraint:** Strictly Serverless / Zero-DB (in-memory Java 25 / Spring Boot 4 backend + Next.js 16 / React 19 TypeScript frontend), implemented natively on `main`.

---

## 1. Global Constraints

- **Backend:** Java 25 LTS, Spring Boot 4, Gradle 9.9.2 (`.\apps\server\gradlew.bat -p apps\server test`, 0 failures).
- **Frontend:** Node 24, Next.js 16 (App Router, `output: "standalone"`), React 19, TypeScript, Vitest (`npx.cmd vitest run --maxWorkers=2`), ESLint 9 (`npx.cmd eslint . --max-warnings=0`), `npx.cmd tsc --noEmit`, `npm.cmd run build`.
- **Zero-DB:** No database, Redis, or external state store introduced. All room, presence, subscription, and rate-limit state remains strictly bounded in-memory.
- **Locking Discipline:** `GameSession.lock` remains a strict leaf lock (never invoke `RoomManager`, `RoomBroadcaster`, or `WebSocketPresenceListener` while holding `GameSession.lock`).
- **Language & Engine Parity:** Parser/validator changes maintain 100% agreement between Java (`apps/server`) and TypeScript (`apps/web`) across `docs/parity/hexscript-corpus.json`; runtime simulator changes align `random`, empty block metering, and Fog-of-War projection with `GameEngine` / `PlanExecutor` / `RoomViewProjection`.
- **Browser / Mobile UX:** Zero `any`, `@ts-ignore`, or `@ts-expect-error` in `apps/web/src`; SSR-safe hydration preserved via `useIsClient`.

---

## 2. Phase 7A — Backend Reliability, Privacy, Shutdown Ordering & Resource Caps (`apps/server`)

### 2.1 High: Return HTTP `413 PAYLOAD_TOO_LARGE` for Chunked Oversized REST Requests
- **Root Cause:** In `RequestBodySizeLimitFilter`, requests with `Transfer-Encoding: chunked` (`getContentLengthLong() == -1`) are wrapped in `BoundedRequestWrapper`, which throws a `private static final` `PayloadTooLargeException` when cumulative bytes read exceed `maxRequestBodyBytes` (262,144). During Spring MVC `@RequestBody` deserialization inside `DispatcherServlet`, Jackson wraps or propagates that runtime exception to `GlobalExceptionHandler`—which intercepts it in `handleUnreadableJson` (`400 BAD_REQUEST`) or `handleUnexpected` (`500 INTERNAL_ERROR` with `ERROR` log) and commits the response before control ever returns to `RequestBodySizeLimitFilter`'s `catch` block.
- **Design (`RequestBodySizeLimitFilter.java`, `GlobalExceptionHandler.java`):**
  - Promote the exception to a public class `com.hexscript.config.RequestPayloadTooLargeException` (or `public static final class PayloadTooLargeException` on `RequestBodySizeLimitFilter`, with a static helper `hasPayloadTooLargeCause(Throwable)`).
  - Add `@ExceptionHandler(RequestPayloadTooLargeException.class)` in `GlobalExceptionHandler` returning HTTP `413 PAYLOAD_TOO_LARGE` with `ApiErrorResponse.of(413, "PAYLOAD_TOO_LARGE", "Request body exceeds maximum allowed size")`.
  - In `GlobalExceptionHandler.handleUnreadableJson` and `handleUnexpected`, check `RequestBodySizeLimitFilter.hasPayloadTooLargeCause(ex)` first; if true, return the same `413 PAYLOAD_TOO_LARGE` response without logging an `ERROR` stack trace.
  - Keep the filter-level `catch` fallback for non-MVC filter chain paths.

### 2.2 High: Fix Graceful Shutdown Ordering (`503 SERVER_RESTARTING`) & Cap Tomcat Connections Under Virtual Threads
1. **Shutdown Ordering (`ServerShutdownNotifier.java`):**
   - **Root Cause:** `ServerShutdownNotifier.getPhase()` returns `Integer.MAX_VALUE - 100`, whereas Spring 7 / Spring Boot 4's `SubProtocolWebSocketHandler` and `SimpleBrokerMessageHandler` use `SmartLifecycle.DEFAULT_PHASE = Integer.MAX_VALUE`. Spring stops `SmartLifecycle` beans in descending phase order, so WebSocket sessions and the STOMP broker close *before* `ServerShutdownNotifier.stop()` runs.
   - **Design:**
     - Add an idempotent `private final AtomicBoolean shutdownHandled = new AtomicBoolean(false);` and a shared `triggerShutdown()` method that sets `shuttingDown = true`, stops `turnScheduler`, and calls `broadcaster.broadcastServerRestarting(roomManager.activeSessions())` exactly once.
     - Listen for `@EventListener(ContextClosedEvent.class)` to invoke `triggerShutdown()`. In Spring's `AbstractApplicationContext.doClose()`, `ContextClosedEvent` is published *before* `lifecycleProcessor.onClose()` stops `SmartLifecycle` beans—so `/api/health` immediately flips to `503 SHUTTING_DOWN`, `TurnScheduler` stops, and `503 SERVER_RESTARTING` is delivered while STOMP sessions are still open.
     - Keep `SmartLifecycle.stop()` calling `triggerShutdown()` as an idempotent safety net.
2. **Tomcat Connection Cap (`application.properties`):**
   - **Root Cause:** With `spring.threads.virtual.enabled=true`, Tomcat runs on `VirtualThreadExecutor` and ignores `server.tomcat.threads.max=20`, leaving `server.tomcat.max-connections` at Tomcat's default `8192`.
   - **Design:**
     - Set `server.tomcat.max-connections=128` alongside `server.tomcat.accept-count=32` (matching `deploy/cloudrun-service.yaml` `containerConcurrency: 80` and 3 active rooms with safe burst headroom) and remove the inert `server.tomcat.threads.max=20` property (or document why `max-connections` replaces it).

### 2.3 High: Close Remaining Disconnect Forfeit Privacy Leaks (`postMatchStats` & Default 2P Online)
- **Root Cause:**
  1. `RoomViewProjection.java:97` computes `MatchStatsSummary finalStats = (phase == TurnPhase.GAME_OVER) ? postMatchStats : null;` instead of gating on `revealEndgame`, exposing opponent telemetry (`peakOwnedRegions`, `peakBudget`, `totalInvested`, `totalCollected`, `shotsFired`, `totalDamageDealt`) during a Fog-of-War disconnect forfeit before `Continue vs Bot`.
  2. In `TWO_PLAYER_ONLINE`, player boards and plans are private even when `config.fogOfWar() == false` (`openObserver` is `false` for players and `recordEventLocked` tracks visibility for all 2P Online matches). Yet `RoomViewProjection.java:72-73` (`revealEndgame`) and `GameSession.java:1781` (`replayAtGameOver`) only suppress endgame reveal when `forfeitedByDisconnect && Boolean.TRUE.equals(config.fogOfWar())`, leaking Seat 1's private plan, full unmasked board, and `/replay` in default 2P Online disconnect forfeits.
- **Design (`RoomViewProjection.java`, `GameSession.java`):**
  - In `RoomViewProjection.java:72-73`: set `boolean revealEndgame = phase == TurnPhase.GAME_OVER && !forfeitedByDisconnect;`.
  - In `RoomViewProjection.java:97`: set `MatchStatsSummary finalStats = revealEndgame ? postMatchStats : null;`.
  - In `GameSession.java:1781`: change the guard in `replayAtGameOver()` to `if (forfeitedByDisconnect) { throw new IllegalStateException("Replay is unavailable after a disconnect forfeit"); }`.
  - Once the surviving player clicks **Continue vs Bot** (`forfeitedByDisconnect = false`) and finishes the match normally, full endgame reveal, stats, and replay unlock as expected.

### 2.4 Medium: STOMP `SUBSCRIBE` Cap/Rate Limit, `rematch()` Reset Hygiene & Bounded WS Rate Buckets
1. **Per-Session STOMP `SUBSCRIBE` Cap & Rate Limit (`SeatTokenChannelInterceptor.java`, `WebSocketPresenceListener.java`):**
   - **Root Cause:** `authorizeSubscribe()` has no per-session subscription cap or rate limit; any authenticated client (including a spectator) can send thousands of `SUBSCRIBE` frames with distinct `id` headers to trigger `N`× broadcast amplification on every tick.
   - **Design:**
     - Maintain a bounded `ConcurrentHashMap<String, Set<String>> sessionSubscriptions` keyed by STOMP `sessionId` (with max `MAX_TRACKED_SESSIONS = 1_024` safety bound) inside `SeatTokenChannelInterceptor`.
     - Enforce `MAX_SUBSCRIPTIONS_PER_SESSION = 8` (legitimate clients subscribe to at most 4 destinations: `/user/queue/state`, `/user/queue/errors`, `/user/queue/emotes`, `/topic/rooms/{id}/presence`) and apply the pre-deserialization per-token frame rate limit to `SUBSCRIBE` frames as well.
     - Handle `StompCommand.UNSUBSCRIBE` (remove the subscription ID from the session's set) and `StompCommand.DISCONNECT` (remove the entire session entry) inside `preSend`, plus add a `clearSession(String sessionId)` method called from `WebSocketPresenceListener.onSessionDisconnect` so abrupt TCP drops never leak session subscription state.
2. **Reset `abandonedDeadlineEpochMs` and `autoPlayTurnsSinceHumanInteraction` (`GameSession.java`):**
   - In `rematch(int callerSeat, long nowMs)`: clear `this.abandonedDeadlineEpochMs = null;` and reset `this.autoPlayTurnsSinceHumanInteraction = 0;`.
   - In `submitPlan(...)`: reset `this.autoPlayTurnsSinceHumanInteraction = 0;` when a human owner submits or revises a plan.
3. **Hard-Cap Eviction Fallback in `RoomWebSocketController.rateBuckets` (`RoomWebSocketController.java`):**
   - After purging expired entries when `rateBuckets.size() >= MAX_RATE_BUCKETS`, if `rateBuckets.size() >= MAX_RATE_BUCKETS`, clear `rateBuckets` (matching `SeatTokenChannelInterceptor.java:133-138`) so memory stays strictly bounded and repeated O(N) scans cannot occur under burst traffic.

### 2.5 Low: Expired Room Spectate Rejection, O(1) Intra-Turn `INSTANT` Peak Stats & `initBudget == 0` Bot Guard
1. **`RoomManager.spectateRoom()` Expiration Check (`RoomManager.java`):**
   - Inside `sessions.computeIfPresent(...)`, check `session.isEvictable(nowMs, idleTtlMs, finishedTtlMs)` (matching `joinRoom`'s eviction path); if expired, revoke tokens, mark expired, broadcast `ROOM_EXPIRED`, and return `null` to remove the session before throwing `RoomNotFoundException`.
2. **O(1) Peak Stats & Accurate `INSTANT` Intra-Turn Peaks (`GameSession.java`):**
   - Replace `engine.territory().ownedCoords(i).size()` with O(1) `engine.territory().countOwned(i)` in `resetMatchStatsLocked()` and `observePeakStatsLocked()`.
   - In `stepExecutionLocked()` for `PlaybackSpeed.INSTANT`, pass `observePeaks = true` to `stepSingleActionLocked(nowMs, true)` so intra-turn `collect` -> `invest`/`shoot` peaks are captured identically to `X1`/`X2`/`X4`.
3. **Bot Adaptation Guard When `initBudget == 0` (`GameSession.java`):**
   - In `maybeAdaptBotPlanLocked()`, guard the `HUNTER` threshold with `config.initBudget() > 0 && botState.budget() >= config.initBudget() * 3`.

---

## 3. Phase 7B — Frontend Resilience, Engine Parity, Replay/Board Layout & UX Polish (`apps/web`)

### 3.1 High: Recoverable STOMP Error Classification, 2P Host Starter Script Preload & Replay Board Overflow
1. **Classify Recoverable vs Fatal STOMP `ERROR` Frames (`stompClient.ts`, `gameStore.ts`, `PlayWorkspace.tsx`):**
   - **Root Cause:** `stompClient.ts:233-238` maps every non-JSON STOMP `ERROR` frame (including `STOMP send rate limit exceeded; please slow down.`) to `error: "STOMP_ERROR"`, which is in `FATAL_ROOM_ERROR_CODES`. That disables `Reconnect` and leaves only `"Clear Local Seat & Rejoin"`, tricking users into deleting a still-valid `seatToken`.
   - **Design:**
     - In `stompClient.ts`, add a helper `classifyStompFallbackError(message: string): ApiErrorResponse`:
       - If the message matches rate limiting (`/rate limit|too many|slow down/i`), emit `{ status: 429, error: "RATE_LIMITED", message, diagnostics: [] }`.
       - If the message matches fatal auth/room termination (`/missing or invalid x-seat-token|revoked|expired|not found|closed|unauthorized|not authorized/i`), emit `{ status: 403, error: "ROOM_ACCESS_DENIED", message, diagnostics: [] }`.
       - Otherwise emit `{ status: 503, error: "STOMP_TRANSIENT_ERROR", message, diagnostics: [] }` (non-fatal, recoverable via `Reconnect`).
     - In `gameStore.ts`, remove generic `"STOMP_ERROR"` from `FATAL_ROOM_ERROR_CODES` (keep explicit fatal codes `ROOM_NOT_FOUND`, `ROOM_EXPIRED`, `ROOM_CLOSED`, `ROOM_ACCESS_DENIED`, `INVALID_SEAT_TOKEN`, `UNAUTHORIZED`). When a recoverable STOMP error arrives, display the error banner and leave `fatalSessionError: false` so `Reconnect` remains clickable without wiping `localStorage` seat credentials.
2. **Preload `DEFAULT_STARTER_SCRIPT` on `LOBBY -> INIT_PLANNING` Transition (`gameStore.ts`):**
   - **Root Cause:** `applyRoomSnapshot` only runs saved-draft / starter-script prefill inside `if (isInitial && snapshot.viewerSeat >= 0)`. Seat 0 in a 2P Online room receives its first snapshot in `LOBBY`, setting `hasReceivedSnapshot = true`, and therefore enters `INIT_PLANNING` with an empty editor.
   - **Design:**
     - Run the `savedDraft` / `DEFAULT_STARTER_SCRIPT` prefill check when `snapshot.viewerSeat >= 0` and either:
       - `isInitial` (first snapshot after mount/join), OR
       - `snapshot.phase === "INIT_PLANNING" && incomingPlan === "" && !state.isDirty && state.draftPlan === ""` (transition from `LOBBY` into `INIT_PLANNING`, or clean rematch reset with blank draft).
3. **Fix Replay Theater `HexBoard` Overflow (`ReplayWorkspace.tsx`, `HexBoard.tsx`):**
   - In `ReplayWorkspace.tsx:385`: add `overflow-hidden` to the `<div className="h-[460px] overflow-hidden rounded-lg border border-border/70 bg-card/40 p-2">` container.
   - In `HexBoard.tsx:1094`: change `<div className="relative">` to `<div className="relative min-h-0 flex-1 overflow-hidden">`.
   - In `HexBoard.tsx:1107`: add `h-full` alongside `max-h-[68vh]` on `scrollContainerRef` so when `HexBoard` is constrained by a fixed-height parent (`className="h-full"`), the inner scroll container respects the parent height and never overflows over sibling controls.
4. **Align Disconnect Forfeit Replay Suppression with Phase 7A (`PlayWorkspace.tsx`, `RoomOverlays.tsx`):**
   - In `PlayWorkspace.tsx:279`: change `if (room.forfeitedByDisconnect && room.config.fogOfWar)` to `if (room.forfeitedByDisconnect)` so default 2P Online disconnect forfeits don't fire expected-409 replay fetches.
   - In `RoomOverlays.tsx`: hide `Watch Replay` whenever `forfeitedByDisconnect` is true (not only when `fogOfWar` is true).

### 3.2 Medium: Stale Snapshot Room Guard, Client `random` PRNG Parity, Puzzle Fog/Seed Parity, `CreateRoomForm` & Fit-Zoom Scrollbar
1. **Reject Stale Cross-Room Snapshots (`gameStore.ts`, `PlayWorkspace.tsx`):**
   - In `gameStore.ts`: inside `applyRoomSnapshot(snapshot)`, if `state.roomId !== null && state.roomId !== snapshot.roomId`, ignore the snapshot; in `applySnapshot`, also ignore if `get().roomId === null` (disconnected).
   - In `PlayWorkspace.tsx`: track active `roomId` via a ref (`activeRoomIdRef`) and skip calling `applySnapshot(updated)` in `handleResign`, `handleRematch`, `handleConvertToBot`, and `handleContinueVsBot` if the user navigated away or disconnected while the REST request was in flight.
2. **Client `random` PRNG Parity (`turnSimulator.ts`, `puzzleEngine.ts`, `HexScriptEditor.tsx`):**
   - **Root Cause:** Java `GameEngine.random()` returns a fresh `0..998` integer (`RANDOM_BOUND = 999`) on every read. TS `turnSimulator.ts` returned a constant `ctx.randomSeed` across the entire turn, and `puzzleEngine.ts` passed `nextTotalTurn * 131 + seatIndex` which exceeded `998` on Turn 4+.
   - **Design:**
     - Add `RANDOM_BOUND = 999` and a deterministic PRNG step function (`nextSimRandom(ctx)`) using a 32-bit LCG/Mulberry32 state (`randomState`) initialized from `ctx.randomSeed`.
     - Ensure that for deterministic preview predictability, the **first** `random` read in a turn returns `((Math.trunc(ctx.randomSeed) % 999) + 999) % 999` (preserving existing tests that seed e.g. `randomSeedValue: 42` expecting `42` on the first read), and every subsequent `random` read in the same turn advances `randomState` deterministically within `0..998`.
     - Bound `HexScriptEditor.tsx` `Rand:` input tooltip/value consistently (0..998 or any seed normalized into `0..998` on first read).
3. **Puzzle Dry-Run Live Seed Update & Fog-of-War Projection Parity (`PuzzleWorkspace.tsx`, `puzzleEngine.ts`):**
   - In `PuzzleWorkspace.tsx`: add `handleChangeSimSeed(nextSeed: number)` that updates `simSeed` and immediately re-runs `simulateTurnPreview` when `simulationPreview !== null` (matching `PlayWorkspace.tsx:344-349`).
   - In `puzzleEngine.ts`:
     - Add `initialTerrain: TerrainType` on `SimTile` (preserved across `RUIN` consumption) and project `terrain: tile.initialTerrain` for `FOG` tiles at line 558.
     - Set `ownedRegionCount: unrestricted ? ownedCount : null` at line 584 (matching `RoomViewProjection.java:201, 269`).
4. **String-Backed `territoryWinPercent` in `CreateRoomForm` (`CreateRoomForm.tsx`):**
   - Move `territoryWinPercent` into `FormNumericConfig` as a `string` (default `"0"`), validate in `validateAndBuildConfig` (`0` or integer `50..90`), and update `applyArchetype` so clearing the input no longer snaps back to `0` mid-keystroke.
5. **Fix `HexBoard` Permanent Horizontal Scrollbar at 100% Fit (`HexBoard.tsx`):**
   - When `zoom === 1`, set `svgStyle` to `{ width: "100%", height: "auto" }` (or subtract horizontal padding from `container.clientWidth` when computing `fitBaseWidth`), eliminating the 16px (`p-2`) horizontal overflow at Fit zoom.

### 3.3 Low / Polish: Spectator/Replay Labels, Empty Block Metering, Mobile Pinch-Zoom & A11y Cleanups
1. **Spectator & Replay Neutral Labels (`HexBoard.tsx`, `ReplayWorkspace.tsx`):**
   - In `HexBoard.tsx`: when `viewerSeat < 0`, display Seat 0 / Seat 1 player names (or `"Seat 1"` / `"Seat 2"`) instead of `"You"` / `"Owned"` / `"Enemy"` in hover tooltips and tile `aria-label`s.
   - In `ReplayWorkspace.tsx`: pass `viewerSeat={-1}` to `HexBoard`, `TileInspector`, and `ActionFeed` so replays never mislabel Seat 0 as `"You"` when reviewed by Seat 1 or shared spectators.
2. **Empty Block `{}` Metering Parity (`turnSimulator.ts`):**
   - In `executeBlock` / `executeStatement`, match `PlanExecutor.java:203-210`: do not charge `+1` statement count for entering an empty `BlockStmt` (`stmt.statements.length === 0`).
3. **Cleanup & Mobile Polish (`ActionFeed.tsx`, `PlayWorkspace.tsx`, `HexBoard.tsx`, `hexscriptLanguage.ts`):**
   - Clear `copyTimerRef` in an unmount `useEffect` in `ActionFeed.tsx`.
   - Remove the stale hardcoded `aria-label="Quick Submit"` on the mobile action button in `PlayWorkspace.tsx:753` (or bind it dynamically to match `"Execute Turn"` / `"Submit Plan"`).
   - Use `touch-pinch-zoom` + `touch-pan-y` (`style={{ touchAction: zoom > 1 ? "none" : "pan-y pinch-zoom" }}` or handle 2-pointer gestures cleanly) on `scrollContainerRef` in `HexBoard.tsx:1108` so mobile users can pinch-zoom from 100% Fit without tapping `+` first.
   - Update `log` hover documentation in `hexscriptLanguage.ts:304` to note that opted-in spectators and post-`GAME_OVER` observers can see `LOG` entries (matching `docs/language-spec.md:47`).

---

## 4. Phase 7C — Docker Hardening, CI Supply-Chain & Smoke Expansion, Parity Corpus & Docs

### 4.1 Docker & `.dockerignore` Hardening
- **`apps/server/Dockerfile`:**
  - Add `# syntax=docker/dockerfile:1` and use `--mount=type=cache,target=/root/.gradle` on the Gradle `bootJar` step (removing the ineffective `./gradlew dependencies` layer that didn't cache JARs).
  - Pin `-Xmx512m -XX:+UseCompressedOops` on the AppCDS training run (`-XX:ArchiveClassesAtExit=/tmp/app.jsa`) so build hosts with >128 GB RAM never generate a compressed-oops-mismatched archive.
  - Pass runtime CLI arguments through `ENTRYPOINT` (`ENTRYPOINT ["sh", "-c", "exec java ${JAVA_OPTS:-...} -XX:SharedArchiveFile=/app/application/app.jsa -jar /app/application/app.jar \"$@\"", "--"]`).
- **`apps/web/Dockerfile`:**
  - Change default `ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000` (consistent with `NEXT_PUBLIC_API_URL=http://localhost:8080`, `NEXT_PUBLIC_WS_URL=ws://localhost:8080/ws`, `apps/web/.env.example`, and `docker-compose.yml`).
  - Harden runtime file ownership/permissions to `--chown=root:nodejs --chmod=a-w,a+rX` for `public`, `.next/standalone`, and `.next/static`.
- **`.dockerignore` Hygiene:**
  - `apps/server/.dockerignore`: add `src/test/`, `gradlew.bat`, `Dockerfile`, `.dockerignore`.
  - `apps/web/.dockerignore`: add `**/__tests__/**`, `**/*.test.ts`, `**/*.test.tsx`, `vitest.config.ts`, `vitest.setup.ts`, `eslint.config.mjs`, `AGENTS.md`, `Dockerfile`, `.dockerignore`.

### 4.2 CI Workflow Hardening & Live Smoke Test Expansion (`.github/workflows/ci.yml`)
- **`server-ci`:** Add `gradle/actions/wrapper-validation` before running `./gradlew test bootJar --no-daemon`.
- **`web-ci`:** Add `npm audit --audit-level=high` (using `--omit=dev` or full audit; fail only if high/critical runtime vulnerabilities exist, verified locally before committing).
- **Action SHA Pinning:** Pin `actions/checkout`, `actions/setup-java`, `actions/setup-node`, `docker/setup-buildx-action`, and `gradle/actions/wrapper-validation` to their real verified 40-char commit SHAs (resolved live via `git ls-remote` / `gh api` during implementation — never guessed), with version comments for Dependabot auto-updates.
- **`docker-ci`:**
  - Remove deprecated `COMPOSE_DOCKER_CLI_BUILD: "1"`.
  - Enable BuildKit GHA cache (e.g., `docker/build-push-action` / Compose BuildKit cache flags or `BUILDX_CACHE`) or clean `docker compose build` with BuildKit cache mounts.
  - Expand live container smoke tests:
    1. Assert exact `Access-Control-Allow-Origin: http://localhost:3000` for trusted origin AND assert `Access-Control-Allow-Origin` is absent for `Origin: https://evil.example`.
    2. Assert chunked oversized payload (`-H 'Transfer-Encoding: chunked'`) returns `413` alongside `Content-Length` oversized payload `413` (using `actions/setup-node` or `python3` rather than assuming preinstalled `node`).
    3. Assert live WebSocket `/ws` upgrade returns `101 Switching Protocols` (or valid WebSocket handshake).
    4. Assert `ws://localhost:8080` is present in frontend `Content-Security-Policy`.
    5. Assert `docker compose logs server` contains no AppCDS mismatch warning (`CDS will be disabled` / `UseCompressedOops`).
- **`repo-hygiene`:**
  - Add `test -f docs/parity/hexscript-corpus.json` and `test -f LICENSE`.
  - Extend forbidden-tracked regex with `.vscode/`, `out/`, `.vercel/`, `next-env.d.ts`, `*.class`, and `.DS_Store`.

### 4.3 Shared Parity Corpus & Documentation Alignment
- **`docs/parity/hexscript-corpus.json`:** Add boundary & v2 grammar parity cases (verified identically in `PlanParserParityTest.java` and `hexscriptParity.test.ts`):
  - Int32 literal max valid (`2147483647`) vs overflow invalid (`2147483648`).
  - Nested dangling `else` (`if (1) then if (1) then done else done`).
  - Malformed v2 dynamic-direction calls (`move()`, `shoot(1)`, `nearby()`, `canmove()`).
  - Bare `log` without expression (invalid).
  - Unary/power associativity (`x = -2 ^ 2`, `x = 2 ^ -1`, `x = 2 ^ 3 ^ 2`).
  - Mixed relational/logical precedence chains (`if (1 + 2 == 3 && !0 || 4 < 5) then done`).
- **Documentation Sync:**
  - `docs/deployment.md`: Document `HEXSCRIPT_MAX_REQUEST_BODY_BYTES` (`262144`) in Section 6, replace `server.tomcat.threads.max=20` note with `server.tomcat.max-connections=128`, and complete the `RateLimitFilter` endpoint list.
  - `docs/architecture.md` & `README.md`: Sync `SecurityHeadersFilter` CSP (`default-src 'none'; frame-ancestors 'none'`), full `RateLimitFilter` routes (`quick-play`, `GET /api/rooms/{roomId}`, `DELETE /spectate`, `bot-fill`, `continue-bot`), `SeatTokenChannelInterceptor` SEND & SUBSCRIBE caps, `allowSpectators` defaults (honors explicit `false` in 1P vs Bot & defaults `false` when `fogOfWar=true`), and disconnect-forfeit privacy/replay invariants (suppressed for all 2P disconnect forfeits until `Continue vs Bot` completes).

---

## 5. Verification Plan

1. **Backend (`apps/server`):**
   - `.\apps\server\gradlew.bat -p apps\server test` — all existing + new Round 7 tests pass (`0` failures).
2. **Frontend (`apps/web`):**
   - `npx.cmd eslint . --max-warnings=0`
   - `npx.cmd tsc --noEmit`
   - `npx.cmd vitest run --maxWorkers=2` — all existing + new Round 7 tests pass (`0` failures).
   - `npm.cmd run build` — all routes build cleanly.
3. **CI / Container Verification:**
   - Push commits to `origin/main` and verify GitHub Actions CI passes 100% (`repo-hygiene`, `server-ci`, `web-ci`, `docker-ci` including chunked `413`, `/ws` handshake, strict CORS, CSP `ws://`, and AppCDS checks).
