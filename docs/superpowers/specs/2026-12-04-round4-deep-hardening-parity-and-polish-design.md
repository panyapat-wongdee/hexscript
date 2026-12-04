# HexScript Round 4: Deep Hardening, Parity, Security & Polish — Design Specification

**Date:** 2026-12-04  
**Scope:** Full-stack remediation of every Critical, High, Medium, and Low/Polish finding from the post-Round-3 audit (`282686e`).  
**Architecture Constraint:** Strictly Serverless / Zero-DB (in-memory Java 25 / Spring Boot 4 backend + Next.js 16 / React 19 TypeScript frontend), implemented natively on `main`.

---

## 1. Global Constraints

- **Backend:** Java 25 LTS, Spring Boot 4, Gradle 9.9.2 (`.\apps\server\gradlew.bat -p apps\server test`).
- **Frontend:** Node 24, Next.js 16 (App Router, `output: "standalone"`), React 19, TypeScript, Vitest (`npx.cmd vitest run --maxWorkers=2`), ESLint 9 (`--max-warnings=0`).
- **Zero-DB:** No database, Redis, or external state store introduced. All room state remains bounded in-memory with strict eviction and memory caps.
- **Backward Compatibility:** Existing REST/STOMP contracts remain compatible for active clients; any newly required auth (e.g. `GET /api/rooms/{roomId}/replay`) cleanly preserves public replay access for opted-in spectatable finished rooms while sending `X-Seat-Token` automatically from the frontend.

---

## 2. Phase 4A — Backend Engine, Security, Fog-of-War & Lifecycle Hardening

### 2.1 CPU DoS Protection & Engine Correctness (`apps/server`)

1. **O(1) `ownedCount` + Sensor & Expression Metering**
   - **`Territory.java`:** Add `int countOwned(int seatIndex)` backed by a maintained `int[] ownedCounts` (or non-allocating counter updated whenever `Region.setOwner`/`clearOwner` changes via `Territory` helpers, or synchronized with `Region` mutation callback so `countOwned(seatIndex)` is strictly O(1) with zero list allocation). Keep `ownedCoords(int seatIndex)` for callers needing the coordinate list, and switch `GameEngine.SeatContext.ownedCount()` and `RoomViewProjection.projectPlayers()` to `territory.countOwned(seatIdx)`.
   - **`PlanExecutor.java`:**
     - Call `recordSensorEval()` inside `MeteredGameContext.ownedCount()`.
     - Fix `recordSensorEval()` error message: report `MAX_SENSOR_EVALS_PER_ACTION` (`50_000`) when per-action limit trips and `MAX_TOTAL_TURN_SENSOR_EVALS` (`250_000`) when per-turn limit trips.
     - Add an AST expression evaluation counter (`MAX_EXPR_EVALS_PER_ACTION = 100_000`, `MAX_TOTAL_TURN_EXPR_EVALS = 500_000L`) passed via `GameContext` (default no-op `default void recordExprEval() {}` on `GameContext`, implemented by `MeteredGameContext` and invoked at the entry of `Expr.eval(...)` or via `BinaryExpr`, `CompareExpr`, `LogicalExpr`, `MathFuncExpr`, `UnaryMinusExpr`, `UnaryNotExpr`, `IdentifierExpr`, `SensorExpr`). Exceeding either bound throws `EvalError("Expression evaluation limit exceeded (max ...)")`.
2. **Engine Low/Polish Fixes**
   - **`PlayerState.java` & `GameEngine.java`:** Cap `exactBudget` or avoid `int` overflow distortion in `resolveTurnLimitWinner()` by computing `long totalAssets = (long) Math.floor(player.exactBudget())` (using `Math.addExact` / clamping safely against `Long.MAX_VALUE`) instead of truncating via `(int) player.budget()`. Keep `budget()` returning `(int) Math.min(Integer.MAX_VALUE, Math.max(0L, (long) Math.floor(budget)))`.
   - **`GameConfig.java`:** Reject `initPlanSeconds <= 0` or `planRevSeconds <= 0` when `unlimitedTimers` is `false` (allow `0` only when `unlimitedTimers == true`, or enforce `>= 1` when timers are enabled).
   - **`ActionStmt.java`:** Evaluate `directionExpr` *before* `valueExpr` in `SHOOT` (`shoot(dirExpr, amountExpr)`) so left-to-right argument evaluation matches syntax order and TypeScript `turnSimulator`.

### 2.2 Fog-of-War Information Leak Closure

1. **Mask Dynamic `RUIN -> NORMAL` Terrain Mutations in Fog (`Region.java`, `RoomViewProjection.java`)**
   - Add `private Terrain initialTerrain = Terrain.NORMAL;` to `Region` (set in `setInitialTerrain(Terrain)` / updated by `Territory.generateSymmetricTerrain` and `GameEngine` map setup, while `consumeRuin()` / `setTerrain(Terrain.NORMAL)` during gameplay only updates live `terrain`, never `initialTerrain`).
   - In `RoomViewProjection.projectTile()`, whenever emitting a `"FOG"` / `"HIDDEN"` tile, emit `region.initialTerrain().name()` instead of `region.terrain().name()`. Once the tile enters `vision`, `visibleTile()` emits the live `region.terrain().name()`.
2. **Eliminate Fog Leaks in Event Feed (`GameEngine.java`, `TurnEvent.java`, `GameSession.java`, `RoomViewProjection.java`)**
   - Add a `boolean ownerOnly` flag (with overloaded factory `TurnEvent.privateEvent(...)` / `TurnEvent.locatedPrivateEvent(...)`, keeping existing factories defaulting `ownerOnly = false`) OR mark sensitive diagnostic events private/sanitized:
     - **Private to owning seat (or `openObserver`, same visibility rule as `EventType.LOG`):**
       - `EventType.SCRIPT_ERROR` (hides opponent line numbers and internal runtime error causes).
       - `insufficientFeeOutcome(...)` events (`budget < 1 for ...`).
       - `maybeAdaptBotPlanLocked(...)` events when `Boolean.TRUE.equals(config.fogOfWar())` (in 1P Fog of War, bot switching to `FORTRESS`/`HUNTER` must NOT be shown to the human player).
     - **Sanitized opponent-facing failure messages (`executeInvest`, `executeShoot`, `executeRelocate`):**
       - Never include opponent exact `have <budget>` or `relocate` `need <cost>` in non-private messages visible to an opponent. Emit either a private event for the owner with exact numbers (or omit exact `have`/`need` figures from opponent-visible events: e.g., record failed `invest`/`shoot`/`relocate` with `ownerOnly = true` when Fog is active, or sanitize in `RoomViewProjection.projectEvent()` when `!openObserver && event.seatIndex() != viewerSeat` by redacting messages containing `(need ` / `have ` to `"Opponent action failed at (r, c)"` when in vision and `"Opponent performed an action in fog of war"` when out of vision).
       - **Exact design decision:** Add `boolean ownerOnly` to `TurnEvent` (default `false` in legacy constructors/factories). Mark `SCRIPT_ERROR`, `insufficientFeeOutcome`, and fog-active `maybeAdaptBotPlanLocked` as `ownerOnly = true`. For failed `invest`, `shoot`, and `relocate` actions (where `acted == false`), mark them `ownerOnly = true` as well (a failed spend/relocate does not mutate board state and reveals only private budget/center distance). In `RoomViewProjection.projectEvents()`, filter out any event where `event.ownerOnly() && !openObserver && event.seatIndex() != viewerSeat` (unifying `LOG` and `ownerOnly` checks).
3. **1P Fog-of-War Spectator Opt-In (`GameSession.java`)**
   - Change line 256 from `this.allowSpectators = (mode == GameMode.ONE_PLAYER_BOT) || allowSpectators;` to:
     `this.allowSpectators = (mode == GameMode.ONE_PLAYER_BOT && !Boolean.TRUE.equals(config.fogOfWar())) || allowSpectators;`
   - Non-fog 1P Bot rooms remain spectatable by default; 1P Fog-of-War rooms respect explicit `allowSpectators` opt-in (default `false`), preventing trivial second-tab Fog bypass.

### 2.3 Replay Auth, STOMP Hardening, Rate Limiting & HTTP Security Headers

1. **Authenticated Replay Access (`RoomRestController.java`, `RoomManager.java`, `GameSession.java`)**
   - `GET /api/rooms/{roomId}/replay` accepts `@RequestHeader(value = "X-Seat-Token", required = false) String seatToken`.
   - `RoomManager.getReplay(String roomId, String seatToken)`:
     - Look up session (throw `RoomNotFoundException` if missing).
     - If `seatToken != null && !seatToken.isBlank()`: validate token belongs to `roomId` via `resolveSeat(seatToken)` (player or active spectator of that room). If valid, return `session.replayAtGameOver(clock.millis())`. If invalid token is supplied, throw `RoomAccessDeniedException`.
     - If no token is supplied: allow ONLY if `session.isPublicReplayAccessible()` (`allowSpectators && !forfeitedByDisconnect`). Otherwise throw `RoomAccessDeniedException("Replay requires a valid seat token for this room")`.
   - Keep `getReplay(String roomId)` overload delegating to `getReplay(roomId, null)` for backwards compatibility in tests that test public spectatable rooms.
2. **STOMP 1.2 `STOMP` Frame Auth & Complete STOMP Rate Limiting**
   - **`SeatTokenChannelInterceptor.java`:** Handle `case CONNECT, STOMP -> authenticateConnect(message, accessor);` so STOMP 1.2 `STOMP` frames cannot bypass `X-Seat-Token` authentication.
   - **`RoomWebSocketController.java`:**
     - Apply `enforceStompRateLimit(...)` to all remaining `@MessageMapping` handlers:
       - `/turn/execute` -> bucket `"turn"`, limit `20` / 10s
       - `/emote` -> bucket `"emote"`, limit `10` / 10s
       - `/resign` -> bucket `"resign"`, limit `5` / 10s
     - Fix `rateBuckets` concurrency race: replace `computeIfAbsent` + `removeIf` + non-volatile field with `AtomicLong`/`synchronized` or atomic `rateBuckets.compute(key, (k, existing) -> ...)` storing an immutable/confined `StompWindowCounter` whose `windowStartMs` is `volatile` and updated strictly inside `rateBuckets.compute(...)`, eliminating both the JMM data race and the window-split race.
     - Log unexpected `500 INTERNAL_ERROR` exceptions via SLF4J (`log.error(...)`) and return generic `"Internal server error"` instead of raw `ex.getMessage()`.
3. **`RateLimitFilter.java` Crash Fix, Proxy Hardening & Additional Endpoints**
   - **Fix `TimSort` contract violation:** In `evictIfAtCapacity(long nowMs)`, snapshot `record BucketAge(String key, long lastRefillMs)` before sorting (`buckets.entrySet().stream().map(e -> new BucketAge(e.getKey(), e.getValue().lastRefillMs())).sorted(Comparator.comparingLong(BucketAge::lastRefillMs))...`).
   - **Harden `resolveClientIp` & `isInternalProxyAddress`:**
     - Only inspect `X-Forwarded-For` when `trustForwardedHeaders == true` **AND** `isInternalProxyAddress(request.getRemoteAddr())` is `true` (so direct clients cannot spoof `X-Forwarded-For` even when `trustForwardedHeaders=true` behind a proxy).
     - Expand `isInternalProxyAddress` to cover RFC 6598 CGNAT (`100.64.0.0/10`, i.e., `100.64.*` through `100.127.*`), `172.16.0.0/12`, IPv6 loopback (`::1` and `0:0:0:0:0:0:0:1`), and IPv4-mapped IPv6 (`::ffff:...`).
     - Align `@Value("${hexscript.rate-limit.trust-forwarded-headers:false}")` default in `RateLimitFilter.java` with `application.properties` (`false`).
   - **Add missing HTTP rate-limit rules:**
     - `GET /api/rooms` -> `"list_rooms"`, `60`/min
     - `DELETE /api/rooms/{roomId}/spectate` -> `"leave_spectate"`, `20`/min
     - `GET /ws` (and `/ws/**`) -> `"ws_handshake"`, `30`/min
4. **Backend HTTP Security Headers & Exception Sanitization**
   - **Create `apps/server/src/main/java/com/hexscript/config/SecurityHeadersFilter.java`:**
     - `@Component`, `@Order(Ordered.HIGHEST_PRECEDENCE + 5)` (after `CorsFilter`, before `RateLimitFilter`) extending `OncePerRequestFilter`.
     - Adds `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and for `/api/**` adds `Cache-Control: no-store`.
   - **`GlobalExceptionHandler.java`:**
     - Sanitize `handleUnreadableJson`: return `"Malformed JSON request payload"` (log the root cause at DEBUG/WARN) without exposing `com.hexscript.*` class names.
     - Sanitize `handleTypeMismatch`: return `"Invalid request parameter: " + ex.getName()`.
     - Add catch-all `@ExceptionHandler(Exception.class)` logging at ERROR and returning `500 INTERNAL_ERROR` with `"Internal server error"`.

### 2.4 Presence, Broadcaster, Scheduler & Room Lifecycle Fixes

1. **`RoomBroadcaster` Baseline Leak (`RoomManager.java`):** In `processRoomPresence()`, for every token in `outcome.revokedTokens()`, call `broadcaster.clearPrincipalBaseline(revokedToken)` (when `broadcaster != null`).
2. **`WebSocketPresenceListener` Connect/Disconnect Ordering Race (`WebSocketPresenceListener.java`):**
   - Maintain a bounded `ConcurrentHashMap<String, Long> disconnectedSessionTombstones` (capped / pruned after 60s) keyed by `wsSessionId`.
   - Synchronize per-`wsSessionId` state transitions (`wsSessionId.intern()` avoided — use a small striped lock or `synchronized` on a dedicated `presenceLock` since connect/disconnect events are low-frequency):
     - In `onSessionDisconnect`: if `wsSessionId` was never seen in `principalByWsSessionId`, record a tombstone `(wsSessionId, nowMs)` and return.
     - In `onSessionConnected`: if `disconnectedSessionTombstones.remove(wsSessionId) != null`, immediately skip registering the already-closed session.
3. **`TurnScheduler.tick()` Empty-Room Clear Race (`TurnScheduler.java`):**
   - Instead of calling `broadcaster.retainActiveRooms(Set.of())` unconditionally when `isEmpty()`, pass the snapshot of currently active room IDs collected under `activeRoomIds` after `evictExpiredRooms`, and inside `stopIfEmpty()` avoid wiping newly-created rooms if `roomManager.isEmpty()` became false.
4. **Room Lifecycle & Matchmaking Bugs (`GameSession.java`, `RoomManager.java`):**
   - **`continueVsBot` idle eviction:** Replace `if (seats[0].isAutoPlay()) ownerLastActivityEpochMs = nowMs;` (lines 1343 & 1498) with a helper `hasHumanAutoPlayLocked()` returning `true` only if any seat has `!seat.isBot() && seat.isJoined() && seat.isAutoPlay()`.
   - **Public eviction accessors:** Update `evictionDeadlineEpochMs(idleTtlMs, finishedTtlMs)` and `evictionReason(idleTtlMs, finishedTtlMs)` to pass `System.currentTimeMillis()` (and add package-private/public overloads accepting `nowMs`) instead of `ownerLastActivityEpochMs`.
   - **Dual-expiry forfeit tie-break (`GameSession.java:1218-1225`):** If both Seat 0 and Seat 1 expire in the same tick, prefer penalizing a never-connected zombie seat over a seat that connected; if both are equally expired, resolve as draw / both-forfeit rather than awarding victory to a never-connected seat.
   - **Quick Play Isolation (`GameSession.java`, `RoomManager.java`):** Add `private final boolean quickPlayLobby;` flag to `GameSession` (set `true` only by `RoomManager.quickPlay()`). `RoomManager.quickPlay()` only joins open `LOBBY` rooms where `session.isQuickPlayLobby() == true`, preventing custom-configured rooms from hijacking Quick Play matchmaking.

---

## 3. Phase 4B — Frontend Correctness, Engine Parity, Replay, CSP & UX Polish

### 3.1 Critical Puzzle Engine & Fog Fixes (`apps/web/src/lib/puzzleEngine.ts`)

1. **Preserve User Variable Mutations:** In `stepPuzzleExecution()`, copy `activeSeat.variables = new Map(ctx.variables);` alongside `budget`, `crewCoord`, `centerCoord`.
2. **Disable `fogSafePreview` on Authoritative Puzzle State:** In `beginTurn()`, set `fogSafePreview: false` (keeping `fogOfWar: Boolean(session.mission.fogOfWar)`). `turnSimulator` already uses `ctx.fogOfWar` + `computeSimVisionSet` for Fog vision, while `fogSafePreview: false` ensures Seat 1 Bot classifies tiles by true `ownerSeat !== viewerSeat` instead of Seat-0-relative `visibility === "ENEMY"`.

### 3.2 Replay Security, Streaming & Frame Accuracy (`apps/web/src/lib/replay.ts`, `ReplayWorkspace.tsx`, `api.ts`)

1. **Fix `#replay2=` Deadlock & Decompression Bomb DoS (`replay.ts`):**
   - Cap incoming hash string length before decoding (`MAX_INCOMING_HASH_CHARS = 32_768`, well above `MAX_SHARE_HASH_CHARS = 8_192` while blocking multi-MB hashes).
   - Rewrite `compressDeflateRaw(bytes)` to drain `cs.readable` concurrently with `writer.write(bytes)` + `writer.close()` (`Promise.all`), avoiding TransformStream backpressure deadlocks.
   - Rewrite `decompressDeflateRaw(bytes, maxOutputBytes = MAX_REPLAY_BYTES)` to drain `ds.readable.getReader()` concurrently while counting total bytes; if total decompressed bytes exceed `maxOutputBytes` (`2 * 1024 * 1024`), cancel reader, abort writer, and throw an error caught as `null`.
2. **Accurate Replay Frame Reconstruction (`replay.ts`):**
   - In `buildReplayFrameAtCursor()`:
     - Reset `defeated: false` for every player at cursor 0.
     - On `DEFEAT` events, if `ev.row === null || ev.col === null` (e.g., Resign / Disconnect Forfeit), resolve `defeatedSeat` via `ev.seatIndex` (when `ev.seatIndex >= 0`) and clear that seat's territories + set `defeated = true`.
     - After replaying events `0..limit-1`, recompute `ownedRegionCount` for every player directly from `tileMap`.
3. **Send `X-Seat-Token` on Replay Fetch (`api.ts`, `ReplayWorkspace.tsx`):**
   - Update `fetchRoomReplay(roomId: string, signal?: AbortSignal, seatToken?: string | null)` to attach `X-Seat-Token` header when `seatToken` is provided.
   - In `ReplayWorkspace.tsx`, read `loadSeatSession(initialRoomId)?.seatToken` (from `@/lib/storage`) and pass it to `fetchRoomReplay`.
4. **`ReplayWorkspace.tsx` Keyboard & A11y Fixes:**
   - Remove nested `setCursor(0)` side-effect from inside `setPlaying(...)` updater; read current `cursor`/`events.length` cleanly (or via ref/state outside the updater).
   - Ignore `Space` shortcut when `event.target` is inside `INPUT`, `TEXTAREA`, `SELECT`, `BUTTON`, `A`, `[role="button"]`, or `isContentEditable` (matching `PlayWorkspace.tsx`).
   - Add `aria-pressed={speed === sp}` to `X1`/`X2`/`X4` speed toggle buttons.

### 3.3 Java ↔ TypeScript Engine & Validator Parity

1. **`apps/web/src/lib/hexscriptValidator.ts`:**
   - Add `export const MAX_TOKENS = 8_192;` and enforce it in `tokenizeHexScript()` (matching `PlanTokenizer.java:15`).
   - Enforce `MAX_SCRIPT_CHARS = 32_768` at the top of `tokenizeHexScript()` so `parseHexScript()` / `turnSimulator` / `puzzleEngine` are also protected.
   - Align `MAX_AST_DEPTH = 32` counting with `PlanParser.java`: start top-level `parseStatement()` at `depth = 0`, reject `depth > MAX_AST_DEPTH`, and pass `depth + 1` into `parseAssign`, `parseLog`, `if`/`while` condition, and `invest`/`collect`/`shoot` expression parsing.
2. **`apps/web/src/lib/turnSimulator.ts`:**
   - **Integer `INVEST` gap:** Use `const currentDeposit = Math.trunc(tile?.deposit ?? 0);` before computing `gap = Math.max(0, ctx.maxDeposit - currentDeposit)` so budget stays integer and never logs `Invest 0`.
   - **Statement counter & `SHOOT` evaluation order:** Increment `segmentStatements` upon entering `case "action"`, only reset `segmentStatements = 0` after an action actually resolves/executes (not on invalid dynamic direction). Keep `directionExpr` evaluated before `valueExpr` (now matching Java `ActionStmt.java` after Phase 4A).
   - **City Center Kill Turn End & Sensor Metering:** End turn on City Center kill only when `selfDefeat || aliveSeats <= 1` (matching `GameEngine.java:612`). Mirror Java sensor metering (`MAX_SENSOR_EVALS_PER_ACTION = 50_000`, `MAX_TOTAL_TURN_SENSOR_EVALS = 250_000`) and reset per-action counter when an action yields.
3. **Clean Phantom DTO Fields (`apps/web/src/types/hexscript.ts`):**
   - Remove phantom fields not returned by Java (`serverNowEpochMs`, `rematchReady`, `winReason`, `territoryControlStreak` on `RoomSummaryItem`; `rematchReady`, `winReason`, `territoryControlStreak` on `RoomBrowserResponse`) so TS types match Java records 1:1.

### 3.4 Frontend State, CSP, React 19 Hydration & UX Polish

1. **`apps/web/src/stores/gameStore.ts`:**
   - Abort and clear `validateAbort` in both `connectRoom()` and `disconnectRoom()`.
   - Reset `validating: false` in `connectRoom()` when `preserveView` is true so `reconnectRoom()` never leaves `"Checking..."` stuck.
2. **`apps/web/next.config.ts` CSP Hardening:**
   - Build CSP dynamically from `process.env.NODE_ENV` and configured `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_WS_URL`:
     - Add `worker-src 'self' blob:` (fixes Monaco Editor web worker loading).
     - Restrict `'unsafe-eval'` to development only (`NODE_ENV !== "production"`).
     - Scope `connect-src`: always include `'self'`, configured `NEXT_PUBLIC_API_URL` origin, configured `NEXT_PUBLIC_WS_URL` origin (and its `ws:`/`wss:`/`http:`/`https:` counterpart); in development allow `http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:*`; if no `NEXT_PUBLIC_*` env vars are set at build time, fall back to `https: wss:` (never insecure `http:`/`ws:` in production).
3. **Fix React 19 SSR/Client Hydration Mismatches:**
   - `PuzzleWorkspace.tsx:107`: initialize `sfxMuted` to `false` and load from `localStorage` inside `useEffect`.
   - `HexScriptEditor.tsx:208-210`: initialize `savedScripts` to `[]` and load from `localStorage` inside `useEffect`.
   - `HexBoard.tsx:513-514`: initialize `showCoords` / `showCompass` to `false` and load from `localStorage` inside `useEffect`.
4. **UX & Polish Fixes:**
   - **`PlayWorkspace.tsx`:**
     - Fix Spectator Fog banner (`lines 651-655`): do not show `"Fog of War Active — Full board reveals at Game Over."` when `isSpectator && roomView.allowSpectators` (show `"Open Observer — Viewing full un-fogged board."` instead).
     - Sound effects: do not play `MOVE` SFX when `event.message` indicates blocked/failed move (`/blocked|failed|insufficient/i`); play defeat/explosion SFX cue on `DEFEAT` events (matching `PuzzleWorkspace.tsx`).
   - **`CreateRoomForm.tsx`:**
     - Expose `territoryWinPercent` in the form (using `GAME_CONFIG_LIMITS.territoryWinPercent`, `50–100`, with validation).
     - Reset `fogOfWar` inside `applyArchetype()` to the archetype's intended value.
     - Change archetype grid from `sm:grid-cols-3` to `sm:grid-cols-2 lg:grid-cols-4` so 4 archetypes align cleanly with no orphan row.
   - **`HexBoard.tsx`:**
     - Match legend dot colors to board glyphs: `WATCHTOWER` -> cyan (`#67e8f9`), `RUIN` -> purple (`#d8b4fe`).
   - **`ActionFeed.tsx:127`:**
     - Fix fallback key index to `filteredEvents.length - 1 - idx`.

---

## 4. Phase 4C — DevOps, CI/CD, Documentation & Test Coverage

### 4.1 Deployment, Containers & CI/CD

1. **`render.yaml`:**
   - Add `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS=true`.
   - Append `-XX:+ExitOnOutOfMemoryError` to `JAVA_OPTS`.
2. **`apps/server/Dockerfile` & `deploy/cloudrun-service.yaml`:**
   - Align GC flag so AppCDS (`app.jsa`) works cleanly on both Render and Cloud Run: use `-XX:+UseSerialGC -XX:TieredStopAtLevel=1 -XX:+ExitOnOutOfMemoryError -Xss256k` consistently across `Dockerfile`, `render.yaml`, and `cloudrun-service.yaml` (ideal for single-vCPU 512 MB–1 GiB containers and ensures zero AppCDS GC mismatch warnings).
   - In `apps/server/Dockerfile`, keep `/app/application` owned by `root:hexscript` with `chmod -R a-w,a+rX /app/application` so the non-root `hexscript` runtime user has read/execute only on `app.jar` and `app.jsa`.
3. **`apps/web/.dockerignore`:** Add `.env` alongside `.env*.local` so local `.env` files are never copied into Docker builds.
4. **`apps/web/package.json`:** Update `"lint": "eslint . --max-warnings=0"`.
5. **`.github/workflows/ci.yml`:**
   - Add `timeout-minutes` to all 4 jobs (`server-ci: 15`, `web-ci: 15`, `docker-ci: 20`, `repo-hygiene: 5`).
   - Reorder `web-ci` to run `lint` -> `typecheck` -> `test:run` -> `build` (fast feedback).
   - Enable Buildx GHA cache (`cache-from`/`cache-to` or bake/compose cache) in `docker-ci` and expand Docker smoke checks to test `POST /api/plans/validate` (valid + invalid), `GET /api/rooms`, and CORS preflight/header check.
   - Expand `repo-hygiene` regex to also flag tracked `apps/server/bin/`, `coverage/`, and `*.tsbuildinfo`.

### 4.2 Documentation Synchronization

- **`docs/language-spec.md`:** Update `MAX_AST_DEPTH` from `256` to `32`; fix line 85 so `nearby` vs `OBSTACLE` blocking accurately states it applies when Fog of War is enabled (consistent with line 53); note that `log` is visible to script owner and `openObserver` (opted-in spectators & `GAME_OVER`); note `MAX_EXPR_EVALS_PER_ACTION` / `ownedcount` metering.
- **`docs/deployment.md`:** Fix line 111 default for `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS` from `true` to `false`; update `/api/health` example to include `"activeRooms"`; document HTTP & STOMP rate limits and backend security headers.
- **`docs/architecture.md` & `README.md`:** Update `TurnScheduler` description (`ThreadPoolTaskScheduler` on-demand scheduling instead of `@EnableScheduling`/`@Scheduled`), 2P mutual rematch handshake, complete HTTP + STOMP rate limits, Seat 1 `DELETE` permission after `continue-bot`, v2 AST nodes, all 5 terrain types (`GOLD_VEIN`, `OBSTACLE`, `FORTRESS`, `WATCHTOWER`, `RUIN`), and `#replay2=` deflate-compressed share links.
- **`apps/web/src/app/how-to-play/page.tsx`:** Update Section 1 win conditions (City Center + Territory Control + Turn Limit), Section 2 vision (add Watchtower radius-3 + Spectator Mode), Radar cards (`canmove(d)` and `nearby(d)` syntax, `nearby` obstacle blocking under Fog of War), and `log` visibility note.

### 4.3 Test Suite Hardening & Parity Contract Tests

- **Backend tests (`apps/server/src/test`):**
  - Fix `StompMultiRoomIntegrationTest`: adjust `confirmStateSubscription` retry interval/count to stay safely below `SYNC_LIMIT_PER_WINDOW = 10` (e.g., max 6 retries every 300ms) and update `mergeDelta` to preserve all 35 `RoomViewResponse` fields.
  - Add Spring Boot live filter-chain integration test verifying `CorsFilter` + `SecurityHeadersFilter` + `RateLimitFilter` (`429` retains CORS headers + `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`).
  - Add unit/integration tests for: `Territory.countOwned` O(1) parity, `PlanExecutor` `ownedcount` + expression metering & distinct error messages, `Region.initialTerrain` Fog `RUIN` non-leak, `RoomViewProjection` private event filtering (`SCRIPT_ERROR`, failed invest/shoot/relocate, 1P Fog bot adaptation), `GET /api/rooms/{roomId}/replay` auth matrix, 1P Fog `allowSpectators` default `false`, `SeatTokenChannelInterceptor` `STOMP` frame auth, `RoomWebSocketController` `/plan`, `/playback`, `/turn/execute`, `/emote`, `/resign` rate limits + generic 500, `RateLimitFilter` CGNAT/proxy trust & concurrent `evictIfAtCapacity`, `WebSocketPresenceListener` disconnect-before-connect race, `RoomManager.quickPlay` isolation, `GameSession` `continueVsBot` idle eviction & dual-expiry forfeit, `CorsConfig.normalizeOriginPatterns`, `GlobalExceptionHandler` sanitization, and multithreaded `RoomManager` concurrency test.
- **Shared DSL Parity Corpus (`docs/parity/hexscript-corpus.json` or test fixture):**
  - Create a shared JSON corpus of HexScript programs (valid, syntax-invalid, depth=32 vs depth=33, token limit, binary chain, arithmetic/operator precedence, dynamic `shoot`/`move`) read and asserted identically by both JUnit (`PlanParserParityTest.java`) and Vitest (`hexscriptParity.test.ts`).
- **Frontend tests (`apps/web`):**
  - Add Vitest coverage for: `puzzleEngine` variable persistence across multi-action turns + Seat 1 Bot self-center Fog test; `replay.ts` `#replay2=` roundtrip + large payload (no deadlock) + decompression bomb rejection + `defeated`/`ownedRegionCount`/Resign cursor reconstruction + `deleteMatchReplay` + 2 MB eviction; `turnSimulator` fractional deposit `INVEST` + invalid dynamic direction step count + sensor metering; `hexscriptValidator` `MAX_TOKENS` & depth=32 parity; `gameStore` `reconnectRoom` resetting `validating`; `ReplayWorkspace` Space on focused button & `aria-pressed`; `PlayWorkspace` spectator banner & SFX; `CreateRoomForm` `territoryWinPercent` & `fogOfWar` reset; `HexBoard` legend colors & SSR hydration safety; `safeDecodeRoomId` (`notFound()` on malformed URI).

---

## 5. Verification Gate

Before marking Round 4 complete:
1. `.\apps\server\gradlew.bat -p apps\server test` -> 0 failures.
2. `Push-Location apps\web; npx.cmd eslint . --max-warnings=0; Pop-Location` -> 0 errors, 0 warnings.
3. `Push-Location apps\web; npx.cmd tsc --noEmit; Pop-Location` -> exit 0.
4. `Push-Location apps\web; npx.cmd vitest run --maxWorkers=2; Pop-Location` -> 0 failures.
5. `Push-Location apps\web; npm.cmd run build; Pop-Location` -> exit 0.
