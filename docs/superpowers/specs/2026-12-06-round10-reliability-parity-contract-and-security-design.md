# Round 10: Concurrency, Reconnection, Interactive UX, OpenAPI 3.1 Contract & Security Hardening — Design Spec

**Date:** 2026-12-06  
**Scope:** Full-stack Round 10 audit remediation and engineering polish across `apps/server`, `apps/web`, `docs/openapi.yaml`, `docs/parity`, Playwright E2E, CI/CD, Docker/Cloud Run, and documentation (all 5 High, 18 Medium, 15 Low, and 6 Nice-to-have findings).  
**Base Commit:** `329d118` on `main`.

---

## Global Constraints

- **Serverless / Zero-DB:** `apps/server` must remain strictly in-memory with zero database, Redis, JPA, or Actuator dependencies.
- **Leaf Lock Invariant:** `GameSession.lock` must remain a strict leaf lock — never invoke `RoomManager`, `RoomBroadcaster`, or `SimpMessagingTemplate` while holding `GameSession.lock`.
- **Zero TypeScript Suppressions:** Zero occurrences of `any`, `@ts-ignore`, `@ts-expect-error`, or `@ts-nocheck` anywhere in `apps/web/src` or `apps/web/e2e` (including tests).
- **Runtime Alignment:** Java 25 LTS / Spring Boot 4.2.0 / Gradle 9.9.3 (`apps/server`); Node 24 LTS / Next.js 16.4.6 / React 19 / TypeScript 5.9 / Vitest 5.1.2 / ESLint 10.16.0 / Playwright (`apps/web`).
- **No Token Leakage & Log Hygiene:** Operational logs must never print raw `X-Seat-Token` values, and all client-controlled strings logged at `INFO`/`WARN` must be sanitized against control characters (`\r`, `\n`) and length-capped.
- **Verification Gates:** Backend `./gradlew test jacocoTestReport jacocoTestCoverageVerification bootJar`, Frontend `eslint . --max-warnings=0`, `tsc --noEmit`, `npm run test:coverage`, `npm run build`, `npm audit --omit=dev --audit-level=high`, Playwright E2E (desktop + mobile), Trivy FS & container scans, and GitHub `HexScript CI` must all pass.

---

## 1. Backend Concurrency, Ordered Delivery, Rematch & Eviction Lifecycle (`apps/server`)

### 1.1 Synchronized Baseline Clearing & Closed-Room Liveness Guard (`RoomBroadcaster` + `GameSession`)
- **Problem:**
  1. `RoomBroadcaster.clearPrincipalBaseline(String principalName)` mutates `lastSnapshotsByPrincipal` without acquiring `roomLock`, racing against in-flight `broadcastRoomTick` / `broadcastInternal`. A newly subscribing client can have its baseline re-populated with an old `next` snapshot and receive an un-baselined `DELTA`.
  2. `RoomBroadcaster.evictRoom(String roomId)` removes `roomLocks` for a closed room, but a concurrent `broadcastInternal` / `sendStateToSeat` holding a stale `GameSession` reference can recreate `roomLocks` and `lastSnapshotsByPrincipal` entries afterward.
- **Design:**
  - Add a volatile/synchronized `closed` flag on `GameSession` (`markClosed()` / `isClosed()`), invoked by `RoomManager` when closing or evicting a room before calling `broadcastRoomClosed`.
  - Update `RoomBroadcaster.clearPrincipalBaseline(String roomId, String principalName)` to acquire `roomLocks.get(roomId)` when present before removing `principalName` from `lastSnapshotsByPrincipal`. Update all callers (`WebSocketPresenceListener`, `RoomManager`, `RoomRestController`) to pass `roomId`.
  - Inside `RoomBroadcaster.broadcastInternal` and `sendStateToSeat`, after acquiring `synchronized (roomLock)`, verify `!session.isClosed()` before caching into `lastSnapshotsByPrincipal`; if `session.isClosed()`, remove `roomId` from `roomLocks` (only if mapped to this lock instance) and return without emitting or caching.

### 1.2 Ordered STOMP Outbound Frame Delivery (`WebSocketConfig`)
- **Problem:** Spring's `clientOutboundChannel` dispatches frames across multiple worker threads, allowing `DELTA(baseSeq=N, stateSeq=N+1)` to overtake `SNAPSHOT(stateSeq=N)` during fast `X4`/`INSTANT` ticks or `/sync`.
- **Design:** Call `registry.setPreservePublishOrder(true)` in `WebSocketConfig.configureMessageBroker`.

### 1.3 Live Connection Checks for Rematch & Spectator Deltas (`GameSession`)
- **Problem:**
  1. `GameSession.rematch(callerSeat, nowMs)` in `TWO_PLAYER_ONLINE` checks only `seats[otherSeat].isConnected()`, allowing a disconnected `callerSeat` to trigger rematch via REST and invoke `seat.clearDisconnectDeadline()` on itself, permanently disabling disconnect forfeit for the new match.
  2. `GameSession.isViewerConnected(SeatPrincipal)` checks only `wsConnected`, which remains `true` after `markSeatDisconnected` sets `connected = false`. During the 10-second spectator grace period, `RoomBroadcaster` keeps projecting and pre-seeding `lastSnapshotsByPrincipal` for offline spectators.
- **Design:**
  - In `GameSession.rematch`, for `TWO_PLAYER_ONLINE`, reject if `!seats[callerSeat].isConnected()` with `IllegalRoomStateException("CALLER_DISCONNECTED", "Reconnect to the room before requesting a rematch.")`. Only call `seat.clearDisconnectDeadline()` when `seat.isConnected()` is `true` (preserving `abandonedDeadlineEpochMs = null` in `ONE_PLAYER_BOT`).
  - Update `GameSession.isViewerConnected(SeatPrincipal)` to return `entry != null && entry.wsConnected && entry.connected` for spectators and `seat.isJoined() && seat.isWsConnected() && seat.isConnected()` for human seats.

### 1.4 Unified Earliest Eviction Deadline, Shutdown Guard & Token Rebind Cleanup
- **Eviction Deadline Unity (`GameSession`):** Introduce a private record `EvictionCandidate(long deadlineEpochMs, String reason)` and helper `earliestEvictionLocked()` that evaluates all active deadlines (`ABANDONED`, `UNCONNECTED`, `GAME_OVER`, `IDLE`) and returns the candidate with the smallest `deadlineEpochMs`. Both `evictionDeadlineLocked()` and `evictionReasonLocked()` delegate to it so advertised deadlines always match `isEvictable()`.
- **Shutdown Guard (`TurnScheduler` + `ServerShutdownNotifier` + `RoomManager`):**
  - Add `TurnScheduler.stopForShutdown()` setting a `volatile boolean shuttingDown = true` guard under `lifecycleLock` so `ensureRunning()` becomes a no-op once shutdown starts.
  - Call `turnScheduler.stopForShutdown()` from `ServerShutdownNotifier.triggerShutdown()`.
  - Inject/check shutdown state in `RoomManager.createRoom` / `quickPlay` and throw `ServerShuttingDownException` mapped by `GlobalExceptionHandler` to `503 SERVER_RESTARTING` if shutdown has begun.
- **Same-Session Token Rebind (`WebSocketPresenceListener`):** When `principalByWsSessionId.put(wsSessionId, principal)` overwrites a different `previous` principal and removing `wsSessionId` leaves `previous.seatToken()` with zero active sockets, invoke `roomManager.onPrincipalDisconnected(previous, clock.millis())` and `broadcaster.clearPrincipalBaseline(previous.roomId(), previous.getName())`.

---

## 2. Backend Engine Performance, Spawn Guarantees & Test Hygiene (`apps/server`)

### 2.1 O(1) Hex Distance & Distance-Preserving Spawn Fallback (`HexGrid` + `GameEngine`)
- **Problem:** `HexGrid.shortestDistance` runs an O(R×C) BFS allocating arrays/Optionals per cell. On a `30×30` board with `minSpawnDistance = 43` (max corner distance), `GameEngine.pickSpawn` runs up to 964 BFS traversals (~5–6M allocations) synchronously under `RoomManager.roomCreationLock`, and if Seat 0 spawns near center, falls back to uniform random selection that can place Seat 1 adjacent (distance 1).
- **Design:**
  - Replace the BFS body of `HexGrid.shortestDistance(int sRow, int sCol, int eRow, int eCol)` with the exact O(1) even-q cube-coordinate formula after bounds validation:
    ```java
    int q1 = sCol, r1 = sRow - (sCol + (sCol & 1)) / 2;
    int q2 = eCol, r2 = eRow - (eCol + (eCol & 1)) / 2;
    int dq = q1 - q2, dr = r1 - r2;
    return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
    ```
  - In `GameEngine.pickSpawn`:
    - When placing Seat 0 (`existing.isEmpty()`) with `minSpawnDistance > 0`, restrict initial candidates to coordinates whose max distance to at least one board corner is `>= minSpawnDistance` (guarantees a valid Seat 1 exists for every legal `minSpawnDistance <= maxCornerDistance(rows, cols)`).
    - When placing subsequent seats, if `preferred` (`minDist >= minSpawnDistance`) is empty, choose uniformly at random among the `fallback` coordinates that **maximize** `minDist` to `existing`.

### 2.2 Selective Vision Cache Invalidation & Test Hygiene
- **Selective Vision Cache (`GameEngine`):** Track `boolean visionChanged` inside `executeAction` and only call `invalidateVisionCache()` when a crew actually moves (`crew.moveTo`), a tile changes ownership (`claimOrAddDeposit` on an unowned tile, `reduceDeposit` clearing an owner, `relocate` changing center/ownership), or a seat is defeated (`defeatSeat`). Non-vision-changing actions (`DONE`, blocked `MOVE`, `INVEST` on already-owned tile, non-depleting `COLLECT`, non-lethal `SHOOT`) preserve cached vision sets.
- **Test Cleanups:**
  - Remove duplicated nested `if (session.phase() != TurnPhase.GAME_OVER)` in `GameSessionTest.java`.
  - Rename `RoomRestControllerTest.QuickPlayBlankNameDefaultsToPlayer1` -> `QuickPlayBlankNameDefaultsToQuickPlayer`.
  - Pass a deterministic seed/factory in `BotPlanLibraryTest.hardBotUsesRelocateToAdvanceOnDefault20x15Map` so it cannot flake under random spawns.

---

## 3. Backend Security Hardening, Log Sanitization, Proxy-Aware HSTS & JaCoCo Gate (`apps/server`)

### 3.1 Shared Proxy Address Matcher & Multi-Hop `X-Forwarded-Proto`
- Create `com.hexscript.config.ForwardedHeaderSupport` containing:
  - `isInternalProxyAddress(String remoteAddr)` (extracted from `RateLimitFilter` so both `RateLimitFilter` and `SecurityHeadersFilter` share one source of truth).
  - `isForwardedHttps(HttpServletRequest request, boolean trustForwardedHeaders)`: returns `true` only when `trustForwardedHeaders && isInternalProxyAddress(request.getRemoteAddr())` and the leftmost non-blank token of comma-separated `X-Forwarded-Proto` equals `"https"` (case-insensitive).
- Update `RateLimitFilter` and `SecurityHeadersFilter` to delegate to `ForwardedHeaderSupport`.

### 3.2 Log Sanitization & Jackson 3 Error Sanitization
- Create `com.hexscript.config.LogSanitizer.sanitize(String value, int maxLength)` that replaces `\r`, `\n`, and ISO control characters with `' '` (or escaped `_`), trims, and truncates to `maxLength` (default `128` with `"..."` suffix).
- Apply `LogSanitizer.sanitize(..., 128)` to logged `destination` in `SeatTokenChannelInterceptor` and `normalizedUri` in `RateLimitFilter` and `RequestBodySizeLimitFilter`.
- Extend `GlobalExceptionHandler.sanitizeValidationMessage` to also reject messages containing `"tools.jackson"`, `"org."`, or `"jakarta."`.

### 3.3 JaCoCo Coverage Verification Gate (`apps/server/build.gradle`)
- Add `jacocoTestCoverageVerification` task with minimum bundle thresholds (`LINE >= 0.70`, `BRANCH >= 0.55`, calibrated against current coverage so it passes immediately while guarding regressions) and wire `check` / `server-ci` to execute `./gradlew test jacocoTestReport jacocoTestCoverageVerification bootJar --no-daemon`.

---

## 4. Frontend Reconnection, Trailing `/sync`, Simulator Parity & Cross-Language Execution Corpus (`apps/web` + `docs/parity`)

### 4.1 Recoverable STOMP Error Auto-Reconnect (`stompClient.ts`)
- Define `FATAL_STOMP_ERROR_CODES = new Set(["ACCESS_DENIED", "ROOM_NOT_FOUND", "ROOM_CLOSED", "ROOM_EXPIRED", "SERVER_RESTARTING"])`.
- In `client.onStompError`: parse/classify the error first (`parsedCode`). Only set `stompErrorActive = true` when `FATAL_STOMP_ERROR_CODES.has(parsedCode)`.
- For recoverable errors (`RATE_LIMITED`, `STOMP_TRANSIENT_ERROR`), keep `stompErrorActive = false` and set `pendingMinReconnectDelayMs = parsedCode === "RATE_LIMITED" ? 4_000 : 0` so `onWebSocketClose` transitions to `"reconnecting"` and schedules automatic backoff reconnection.

### 4.2 Trailing `/sync` Recovery & Store Hygiene (`gameStore.ts`)
- Add module-level `pendingDeltaSyncTimer: ReturnType<typeof setTimeout> | null = null` and helper `clearPendingDeltaSyncTimer()`.
- In `applyRoomDelta`, when `baseSeq` mismatches during the `DELTA_SYNC_COOLDOWN_MS` (1,000ms) window and `pendingDeltaSyncTimer === null`, schedule a single trailing timeout for `Math.max(50, DELTA_SYNC_COOLDOWN_MS - elapsed)` that updates `lastDeltaSyncEpochMs = Date.now()` and calls `publishToRoom("sync", {})`.
- Clear `pendingDeltaSyncTimer` in `applyRoomSnapshot`, on any contiguous `applyRoomDelta`, and in `disconnectRoom`.
- Include `serverDiagnostics: []` in `newMatchResetPatch`, and require `snapshot.phase !== "GAME_OVER"` inside `shouldPrefillStarter` so abandoned local drafts are never restored onto read-only finished rooms.

### 4.3 Simulator Fog Ruin Honesty & Cross-Language Execution Parity Corpus
- **Fog Ruin Bounty (`turnSimulator.ts`):** When stepping onto a `RUIN` tile where `isFog === true`, do **not** credit `+500` to `ctx.budget`; append a note explaining the Ruin is unconfirmed under Fog of War so budget estimates remain conservative.
- **Empty-Block `while` Parity (`turnSimulator.ts`):** Align `while (cond) {}` statement counting with `PlanExecutor.java:203-210` (count 1 statement per loop iteration rather than 2 for an empty `{}` body).
- **Cross-Language Execution Parity Corpus (`docs/parity/hexscript-exec-corpus.json`):**
  - Author a shared JSON golden test corpus covering: movement & deposit taxation, compound interest, `FORTRESS` shoot damage halving, `RUIN` +500 bounty (once), `WATCHTOWER` radius-3 vision, `RELOCATE` cost & center swap, Fog-of-War `opponent`/`nearby` obstacle & visibility parity, `while` empty-block & statement/sensor/expr bounds.
  - Verify the identical corpus in both JUnit (`apps/server/src/test/java/com/hexscript/engine/HexScriptExecutionParityTest.java`) and Vitest (`apps/web/src/lib/__tests__/hexscriptExecParity.test.ts`).

---

## 5. Frontend Interactive Board, Workspace, Replay, Audio, A11y & Security Polish (`apps/web`)

### 5.1 Pinch-to-Zoom From 100% & Pointer Capture (`HexBoard.tsx`)
- Set `touchAction: "none"` on the interactive hex-board scroll container so mobile two-finger pinch gestures are never cancelled at `zoom === 1`.
- During two-finger pinch updates, compute the pinch midpoint relative to the container viewport and adjust `scrollLeft` / `scrollTop` proportionally to the zoom ratio so the board stays anchored under the user's fingers.
- On single-pointer mouse drag (`event.pointerType === "mouse"`), call `container.setPointerCapture(event.pointerId)` on pointer down and release on pointer up/cancel (removing the `onPointerLeave` premature drag abort while keeping hover state cleanup).

### 5.2 Puzzle & Replay Workspace Fixes (`PuzzleWorkspace.tsx`, `ReplayWorkspace.tsx`, `replay.ts`)
- **`PuzzleWorkspace.tsx`:**
  - In `handleSimulate` and `onChangeRandomSeed`, compute `const simRoom = session.phase === "GAME_OVER" ? toRoomViewResponse(createPuzzleSession(mission)) : roomView;` before calling `simulateTurnPreview`.
  - In the `window` `keydown` handler, skip `(event.ctrlKey || event.metaKey) && event.key === "Enter"` when `target instanceof Element && Boolean(target.closest(".monaco-editor"))` so Monaco's own shortcut is the sole trigger.
- **`ReplayWorkspace.tsx` & `replay.ts`:**
  - Change the keyboard shortcut guard in `ReplayWorkspace.tsx` from `target instanceof HTMLElement` to `target instanceof Element` (checking `target instanceof HTMLElement && target.isContentEditable` separately) so SVG `<g role="button">` hex tiles do not double-trigger `ArrowLeft`/`ArrowRight`/`Space` replay controls.
  - Add a `window.addEventListener("hashchange", ...)` effect in `ReplayWorkspace.tsx` to decode and activate `#replay2=` URLs without requiring a page reload.
  - In `replay.ts`: add `getReplayStorageKey(replay)` returning `${replay.roomId}:${replay.recordedAtEpochMs}`. Deduplicate `saveMatchReplay` and delete in `deleteMatchReplay` by composite key (falling back to `roomId` when callers pass a bare roomId for backwards compatibility), and set `budget: null` on historical player summaries inside `buildReplayFrameAtCursor`.

### 5.3 `PlayWorkspace` Isolation, Mobile Sticky Bar, Countdown Stability & Audio Controls
- **Room Transition Isolation:** Render `<PlayWorkspace key={normalizedRoomId} roomId={normalizedRoomId} />` in `apps/web/src/app/play/[roomId]/page.tsx`, and guard every post-`await` state mutation, `disconnectRoom()`, and `router.push("/")` in `PlayWorkspace.tsx` with `if (activeRoomIdRef.current !== normalizedRoomId) return;`.
- **Mobile Sticky Action Bar:** On `< 1024px`, when `Quick Simulate` returns `!valid || runtimeError || revCostInsufficient`, automatically switch `mobileTab` to `"code"` so the user immediately sees diagnostics; display `Revise (-${room.config.revCost})` on the sticky submit button when `phase === "REVISION" && isDirty`.
- **Countdown Effect Stability:** Depend `PlayWorkspace`'s urgent countdown `useEffect` only on primitive fields (`room?.phase`, `room?.activeSeatIndex`, `room?.viewerSeat`, `room?.phaseDeadlineEpochMs`, `room?.config.unlimitedTimers`, `sfxMuted`) and read `clockOffsetMs` via a ref.
- **Audio Resume & Volume UI (`sound.ts`, `PlayWorkspace.tsx`, `PuzzleWorkspace.tsx`):**
  - In `sound.ts`, when `ctx.state === "suspended"`, call `ctx.resume().then(() => { if (ctx.state === "running") schedule(...) }).catch(() => {})` instead of scheduling tones on a suspended context.
  - Add a compact SFX volume range control next to the mute toggle (wired to `getSfxVolume`/`setSfxVolume`) in `PlayWorkspace` and `PuzzleWorkspace`.

### 5.4 Accessibility, HSTS Guard, `HealthResponse` Type & Vitest Coverage Gate
- **`CreateRoomForm.tsx`:** Replace `<Label htmlFor="bot-difficulty">` and `<Label htmlFor="bot-personality">` (plus group labels at lines 482 & 516) with `<span id="...-label" className="text-sm font-medium ...">` referenced by `aria-labelledby` on each `role="group"` container. Add `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring` to Bot Personality buttons.
- **`next.config.ts`:** Emit `Strict-Transport-Security` only when `process.env.NODE_ENV === "production"` AND `resolveSiteOrigin().startsWith("https://")` (never on plain-HTTP `http://localhost:3000`).
- **`apps/web/src/types/hexscript.ts`:** Add `activeRooms?: number;` to `HealthResponse`.
- **`apps/web/vitest.config.ts`:** Add V8 `coverage` configuration (`provider: "v8"`, `reporter: ["text", "lcov"]`, include `src/**/*.{ts,tsx}`, exclude tests/types) with calibrated baseline thresholds (`lines`, `statements`, `functions`, `branches`) enforced in `web-ci`.

---

## 6. OpenAPI 3.1 Full Specification & Deep Contract Parity (`docs/openapi.yaml` + `apps/server`)

### 6.1 Complete Response Status Codes, Headers & Component Schemas
- **Status Codes & Headers:**
  - Remove phantom `"410"` from `POST /api/rooms/{roomId}/join`.
  - Add reusable `components/responses`: `RateLimited` (`429` with `Retry-After` integer header + `ApiErrorResponse`), `PayloadTooLarge` (`413` `ApiErrorResponse`), `BadRequest` (`400`), `Forbidden` (`403`), `NotFound` (`404`), `Conflict` (`409`).
  - Attach `429` to all 14 rate-limited endpoints (`GET /api/rooms`, `POST /api/rooms`, `POST /api/rooms/quick-play`, `GET /api/rooms/{roomId}`, `DELETE /api/rooms/{roomId}`, `POST /api/rooms/{roomId}/join`, `POST /api/rooms/{roomId}/spectate`, `DELETE /api/rooms/{roomId}/spectate`, `POST /api/rooms/{roomId}/bot-fill`, `POST /api/rooms/{roomId}/continue-bot`, `POST /api/rooms/{roomId}/rematch`, `POST /api/rooms/{roomId}/resign`, `GET /api/rooms/{roomId}/replay`, `POST /api/plans/validate`).
  - Add `"409"` to `POST /api/rooms/{roomId}/spectate`; add `"403"` and `"404"` to `DELETE /api/rooms/{roomId}/spectate`; add `"404"` to `/bot-fill`, `/continue-bot`, `/rematch`, `/resign`; add `"400"` and `"413"` to all JSON `POST` routes; add `HealthResponse` schema (`status`, `service`, optional `activeRooms`) to `GET /api/health` (`200` and `503`).
- **Typed Schemas, Enums & Constraints:**
  - Define full component schemas for `GameMode`, `TurnPhase`, `PlaybackSpeed`, `BotDifficulty`, `BotPersonality`, `SyntaxDiagnostic`, `RoomSummaryItem`, `PlayerSummaryView`, `TileView`, `TurnEventView`, `MatchStatsSummary`, `PlayerMatchStatsView`, `RoomDeltaMessage`, `EmoteEvent`, `HealthResponse`, and STOMP request DTOs (`PlanSubmitRequest`, `AutoPlayRequest`, `PlaybackRequest`, `EmoteRequest`).
  - Fix `GameConfig` nullability (`["integer", "null"]` for `minSpawnDistance` with `minimum: 1`, `maxTurns` with `0..500`; `["boolean", "null"]` for `enableTerrain`, `fogOfWar`; `oneOf` for `territoryWinPercent`: `0` | `50..90` | `null`), add `BotDifficulty` enum to `BotFillRequest.botDifficulty`, add `const: HexScriptReplayV1` on `MatchReplayResponse.version`, complete `required` arrays on response schemas, widen `RoomId` pattern to `^[A-Za-z0-9]{1,16}$`, and reference STOMP payloads/error unions in `x-stomp-endpoints`.

### 6.2 Deep `ApiContractParityTest` (SnakeYAML)
- Parse `docs/openapi.yaml` via `org.yaml.snakeyaml.Yaml` (already provided by Spring Boot).
- Assert:
  1. Every `(HTTP method, path)` on `RoomRestController` exists as `paths[fullPath][httpMethod]`.
  2. Every `@MessageMapping` destination on `RoomWebSocketController` exists in `x-stomp-endpoints.appDestinations`.
  3. Every Java Request & Response DTO record component (including `SyntaxDiagnostic`, `CreateRoomRequest`, `JoinRoomRequest`, `SpectateRoomRequest`, `BotFillRequest`, `SyntaxCheckRequest`, `PlanSubmitRequest`, `AutoPlayRequest`, `PlaybackRequest`, `EmoteRequest`, and `HealthResponse`) exists in `docs/openapi.yaml` `components.schemas[Name].properties`.
  4. Every Java DTO record component matches its corresponding TypeScript interface in `apps/web/src/types/hexscript.ts` or `apps/web/src/lib/replay.ts` (including `SyntaxDiagnostic`, Request DTOs, and `HealthResponse.activeRooms`).

---

## 7. Expanded Playwright E2E Suite & Mobile Viewport (`apps/web/e2e`)

- **Live Turn + Cleanup (`e2e/smoke.spec.ts`):** Update Test 1 to click `Run Turn`, assert live turn progression/state update over STOMP, and close the room inside `try ... finally` so active room capacity (max 3) is always reclaimed.
- **Multiplayer, Spectator & Rematch (`e2e/multiplayer.spec.ts`):** Launch two isolated browser contexts (Host + Guest) to verify 2P Online create/join, Fog-of-War opponent redaction, mutual plan submit + turn execution, a third spectator context joining and leaving, resign + mutual rematch, and room teardown in `finally`.
- **Puzzles, Replay & Error Recovery (`e2e/puzzles-replay.spec.ts`):** Verify puzzle mission execution + win persistence across reload, replay scrubber + `#replay2=` hash import (including live `hashchange`), and invalid room `404` recovery back to Lobby.
- **Mobile Viewport Project (`playwright.config.ts` + `e2e/mobile.spec.ts`):** Add a `mobile-chromium` project (`390×844`, `hasTouch: true`) verifying Lobby, mobile Board/Code tab switching, sticky action bar `Quick Simulate` auto-switch on error, and zero CSP/console errors.

---

## 8. Docker/Cloud Run Hardening, CI Supply Chain, Coverage Gates, Legacy Cleanup & Docs

- **Docker Compose Loopback Binding (`docker-compose.yml` + `docs/deployment.md`):**
  - Bind ports via `"${HEXSCRIPT_BIND_HOST:-127.0.0.1}:8080:8080"` and `"${HEXSCRIPT_BIND_HOST:-127.0.0.1}:3000:3000"`.
  - Add an explicit security warning in `docs/deployment.md` Section 5 explaining why `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS=true` must never be combined with `0.0.0.0:8080` host exposure.
- **Cloud Run Least-Privilege & Digest Pinning (`deploy/cloudrun-service.yaml` + `docs/deployment.md`):**
  - Uncomment `serviceAccountName: hexscript-runner@PROJECT_ID.iam.gserviceaccount.com` and change image reference from `:latest` to `@sha256:DIGEST`, updating deployment instructions in `docs/deployment.md`.
- **CI Supply Chain, Coverage & Playwright Artifacts (`.github/workflows/ci.yml` + `apps/server/build.gradle`):**
  - Pin `actions/upload-artifact` to `actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02 # v4.6.2`.
  - Add `trivy-action` (`scan-type: fs`, `scan-ref: apps/web`) in `web-ci` to scan `package-lock.json` including `devDependencies`.
  - Enable Gradle dependency locking (`dependencyLocking { lockAllConfigurations() }`) and commit `apps/server/gradle.lockfile` so `trivy fs apps/server` deterministically scans all resolved Gradle configurations.
  - Enforce `jacocoTestReport jacocoTestCoverageVerification` in `server-ci` and `npm run test:coverage -- --maxWorkers=2` in `web-ci`.
  - In `docker-ci`: cache `~/.cache/ms-playwright` via `actions/cache@5a3ec84eff668545956fd18022155c47e93e2684 # v4.2.3`, assert `Strict-Transport-Security` is absent on plain-HTTP `http://localhost:3000/`, and upload `apps/web/playwright-report` + `apps/web/test-results` on failure.
  - Exclude `e2e/`, `playwright.config.ts`, `playwright-report/`, `test-results/` in `apps/web/.dockerignore`, and add `test-results|playwright-report` to `repo-hygiene` forbidden tracked paths.
- **Documentation & Legacy Cleanup:**
  - Update `README.md`: list `docs/openapi.yaml`, `docs/parity/hexscript-corpus.json`, `docs/parity/hexscript-exec-corpus.json`, Playwright E2E, coverage commands, Trivy scanning, and fix `Gradle 9.9.2` -> `Gradle 9.9.3`.
  - Update `docs/architecture.md`: document `Permissions-Policy`/proxy-aware HSTS in `SecurityHeadersFilter`, `413` in `GlobalExceptionHandler`, and Fog of War in `ONE_PLAYER_BOT`.
  - Remove unreferenced legacy UPBEAT `.txt` fixtures (`apps/server/src/ConfigurationFile.txt`, `apps/server/src/ConstructionPlan.txt`, `apps/server/src/test/AllPlanTestFiles/**`) and replace the stale file reference in `docs/language-spec.md:108` with a self-contained example.
