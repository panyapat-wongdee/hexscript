# Round 9: Concurrency, Spectator/Simulator Parity, E2E Testing & Security Hardening — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve all Round 9 audit findings (5 High, 15 Medium, 13 Low, 4 Nice-to-have) across backend, frontend, OpenAPI contract, Playwright E2E, CI security scanning, Docker hardening, and documentation with full test coverage and green CI.

**Architecture:** Nine focused, independently testable tasks grouped into four tracks: (1–2) Backend concurrency, fog visibility, security hardening & observability; (3–6) Frontend spectator/replay board, simulator parity, reconnect/STOMP fixes, UX/a11y/audio, and security/PWA/SEO; (7) OpenAPI 3.1 contract & automated DTO parity test; (8–9) Playwright browser E2E suite, Docker image pinning/hardening, CI CVE scanning, and DX/docs hygiene.

**Tech Stack:** Java 25 LTS, Spring Boot 4.2.0, Gradle 9.9.3, JUnit 5, JaCoCo; Node 24 LTS, Next.js 16.4.6, React 19, TypeScript 5.9, Vitest 5.1.2, ESLint 10.16.0, Playwright, OpenAPI 3.1, Trivy.

**Spec:** [2026-12-05-round9-concurrency-parity-e2e-and-security-hardening-design.md](../specs/2026-12-05-round9-concurrency-parity-e2e-and-security-hardening-design.md)

## Global Constraints

- Strictly Serverless / Zero-DB in `apps/server` (no DB, JPA, Redis, or Actuator).
- `GameSession.lock` remains a strict leaf lock — never invoke `RoomManager`, `RoomBroadcaster`, or `SimpMessagingTemplate` while holding `lock`.
- Zero `any`, `@ts-ignore`, `@ts-expect-error`, or `@ts-nocheck` anywhere in `apps/web/src` or `apps/web/e2e`.
- Never log raw `X-Seat-Token` values in any backend logger.
- Node 24 LTS and Java 25 LTS alignment preserved across CI, Dockerfiles, and docs.
- Every task must pass its targeted tests before committing; final verification runs full backend tests, frontend lint/typecheck/tests/build/audit, Playwright E2E, and GitHub `HexScript CI`.

## Review Focus

- `RoomBroadcaster.clearRoomBaselines` on an active room (`rematchRoom` / `continueVsBot`) must reuse the same room lock object and never split locking across threads, while `evictRoom` on close must still remove the lock entry so `roomLocks` never leaks — pinned by Task 1 tests.
- Unconnected or newly-subscribed viewers joining during `EXECUTING` must receive a full `SNAPSHOT` (never an un-baselined `DELTA`), while existing unit tests calling `broadcastRoomState` must remain clean — pinned by Task 1 tests.
- Spectator Mode and Match Replay Theater (`viewerSeat === -1`) must color Seat 0 teal and Seat 1 rose across tiles, City Center crowns, and `TileInspector` without breaking player-perspective (`viewerSeat >= 0`) Fog-of-War or Scouted colors — pinned by Task 3 tests.
- `gameStore` delta-mismatch `/sync` throttling must not permanently suppress recovery if a sync snapshot is lost; after the 1,000ms cooldown, a subsequent gap must retry `/sync` — pinned by Task 4 tests.
- `docker-compose.yml` `read_only: true` + `tmpfs` must still allow Tomcat/JVM AppCDS (`server`) and Next.js standalone (`web`) to boot cleanly and pass both `curl` smoke checks and Playwright E2E in `docker-ci` — pinned by Task 8 & Task 9 CI verification.

---

### Task 1: Backend Concurrency, Subscription-Aware Broadcasting, Fog Visibility & Lifecycle (`apps/server`)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomBroadcaster.java:55-159`
- Modify: `apps/server/src/main/java/com/hexscript/room/TurnScheduler.java:220-235`
- Modify: `apps/server/src/main/java/com/hexscript/config/WebSocketPresenceListener.java:50-100`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java:439-560,743-757,1495-1520,1720-1745`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java:148-156`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameEngine.java:955-968`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomBroadcasterTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomViewProjectionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/config/WebSocketPresenceListenerTest.java`

**Interfaces:**
- Produces:
  - `RoomBroadcaster.clearRoomBaselines(String roomId)` (keeps lock entry in `roomLocks`, clears snapshots under lock).
  - `RoomBroadcaster.evictRoom(String roomId)` (removes lock entry from `roomLocks`, clears snapshots under removed lock; called by `broadcastRoomClosed`).
  - `RoomBroadcaster.retainActiveRooms(Predicate<String> isActiveRoom)` (checks live predicate per key inside `roomLocks.computeIfPresent`).
  - `GameSession.isViewerConnected(SeatPrincipal principal)` (returns true iff seat/spectator has `wsConnected == true`).
  - `WebSocketPresenceListener.onSessionSubscribe(SessionSubscribeEvent event)` clears `/user/queue/state` principal baseline.

- [ ] **Step 1: Write failing tests**
  - `RoomBroadcasterTest`:
    - `clearRoomBaselinesPreservesActiveRoomLockWhileEvictRoomRemovesIt`: verify `clearRoomBaselines` keeps `trackedRoomLockCount()` unchanged and prevents concurrent lock splitting across threads, while `evictRoom` / `broadcastRoomClosed` removes the lock entry.
    - `retainActiveRoomsWithLivePredicateDoesNotPruneNewlyCreatedRoom`: simulate a room appearing dynamically in the predicate and assert its lock and baseline survive.
    - `unconnectedViewerDoesNotGetPreSeededForDeltaBeforeSnapshot`: spectator/player with `wsConnected == false` receives no pre-seeded delta baseline during `EXECUTING`, so first delivery after connect/subscribe is a full `SNAPSHOT`.
  - `WebSocketPresenceListenerTest`:
    - `onSessionSubscribeToUserStateQueueClearsBaseline`: assert subscribing to `/user/queue/state` invokes `clearPrincipalBaseline`.
    - `reconnectingSameWsSessionIdWithNewPrincipalCleansOldTokenMapping`.
  - `GameSessionTest` / `RoomViewProjectionTest`:
    - `destroyingIsolatedOpponentTileInFogStillShowsShootEventToVictim`: Seat 0 destroys Seat 1's isolated tile in Fog/2P mode; assert `RoomViewProjection` preserves the `SHOOT` event coordinates for Seat 1 (not redacted).
    - `markSeatDisconnectedClearsRematchReady`.
    - `gameOverEvictionDeadlineUsesEarliestOfFinishedAndIdle`.

- [ ] **Step 2: Run targeted Gradle tests to verify failure**
  - Run: `.\gradlew.bat test --tests "com.hexscript.room.RoomBroadcasterTest" --tests "com.hexscript.room.GameSessionTest" --tests "com.hexscript.room.RoomViewProjectionTest" --tests "com.hexscript.config.WebSocketPresenceListenerTest"` (in `apps/server`)
  - Expected: FAIL on new assertions.

- [ ] **Step 3: Implement backend concurrency, visibility & lifecycle fixes**
  - Update `RoomBroadcaster`: split `clearRoomBaselines` vs `evictRoom`, update `broadcastRoomClosed` to call `evictRoom`, switch `retainActiveRooms` to `Predicate<String>`, and skip baseline caching in `broadcastInternal` for viewers where `!session.isViewerConnected(principal)`.
  - Update `TurnScheduler.tick` to pass `roomId -> roomManager.findSession(roomId).isPresent()` to `broadcaster.retainActiveRooms(...)`.
  - Update `WebSocketPresenceListener`: handle `SessionSubscribeEvent` for `/user/queue/state` (call `broadcaster.clearPrincipalBaseline(principal.getName())`), and clean old `activeSessionsByToken` entry if `principalByWsSessionId.put(...)` overwrites a previous principal.
  - Update `GameSession`: capture `preVision` before `engine.executeAction(action)` in `stepSingleActionLocked` and OR it into `visibleAtRecord` inside `recordEventLocked`; clear `rematchReady[seatIndex] = false` in `markSeatDisconnected`; return earliest applicable deadline/reason in `evictionDeadlineLocked` / `evictionReasonLocked`; expose `isViewerConnected(SeatPrincipal)`.
  - Update `RoomViewProjection.computeVisionSet` to delegate to `engine.cachedVisionSet(viewerSeat)` and `GameEngine.evaluateTerritoryControlAtRoundEnd` to use `territory.countOwned(seat)`.

- [ ] **Step 4: Run full backend test suite**
  - Run: `.\gradlew.bat test` (in `apps/server`)
  - Expected: BUILD SUCCESSFUL.

- [ ] **Step 5: Commit**
  - Commit message: `fix(server): prevent broadcaster lock-splitting, pre-seeded deltas, and fog tile-loss redaction`

---

### Task 2: Backend Security Hardening, Operational Observability & Gradle Quality (`apps/server`)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/config/SeatTokenChannelInterceptor.java:160-178,236-242`
- Modify: `apps/server/src/main/java/com/hexscript/config/CorsConfig.java:29-59`
- Modify: `apps/server/src/main/java/com/hexscript/config/SecurityHeadersFilter.java:18-37`
- Modify: `apps/server/src/main/java/com/hexscript/api/GlobalExceptionHandler.java:84-95`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java` (operational INFO/WARN logs)
- Modify: `apps/server/src/main/java/com/hexscript/config/RateLimitFilter.java` (429 WARN log)
- Modify: `apps/server/src/main/java/com/hexscript/config/RequestBodySizeLimitFilter.java` (413 WARN log)
- Modify: `apps/server/src/main/java/com/hexscript/room/ServerShutdownNotifier.java` (shutdown INFO log)
- Modify: `apps/server/src/main/resources/application.properties:16-23`
- Modify: `apps/server/build.gradle:1-32`
- Test: `apps/server/src/test/java/com/hexscript/config/SeatTokenChannelInterceptorTest.java`
- Test: `apps/server/src/test/java/com/hexscript/config/CorsConfigTest.java`
- Test: `apps/server/src/test/java/com/hexscript/config/SecurityHeadersFilterTest.java`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`

**Interfaces:**
- Produces:
  - `CorsConfig`: methods `GET, POST, DELETE, OPTIONS`, headers `Content-Type, X-Seat-Token, Accept`, trailing-slash normalization.
  - `SecurityHeadersFilter`: adds `Permissions-Policy` and conditional `Strict-Transport-Security`.
  - Gradle tasks: `jacocoTestReport`, `-Xlint:deprecation`, `version = '1.0.0'`.

- [ ] **Step 1: Write failing tests**
  - `SeatTokenChannelInterceptorTest`: `spectatorSendWithUnicodeCaseExpandingRoomIdThrowsAccessDeniedNotIndexOutOfBounds` (room `"SSABCD"`, destination `"/app/rooms/ßABCD"`).
  - `CorsConfigTest`: assert trailing slashes are stripped (`"https://app.example///"` → `"https://app.example"`), `PUT` is rejected, and allowed headers are narrowed to `Content-Type`, `X-Seat-Token`, `Accept`.
  - `SecurityHeadersFilterTest`: assert `Permissions-Policy` is present on all responses; assert `Strict-Transport-Security` is emitted on HTTPS requests (`isSecure() == true` or trusted `X-Forwarded-Proto: https`) and omitted on plain HTTP.
  - `RoomRestControllerTest`: `createRoomWithOutOfRangeConfigReturnsSpecificValidationMessage` (`{"mode":"ONE_PLAYER_BOT","config":{"rows":100}}` → `400` with `"rows"` detail instead of `"Malformed JSON request payload"`).

- [ ] **Step 2: Run targeted Gradle tests to verify failure**
  - Run: `.\gradlew.bat test --tests "com.hexscript.config.*" --tests "com.hexscript.api.RoomRestControllerTest"`
  - Expected: FAIL on new assertions.

- [ ] **Step 3: Implement security hardening, logging, properties & Gradle config**
  - Harden `SeatTokenChannelInterceptor.authorizeSend` / `extractRoomIdSegment` (strict `[A-Za-z0-9]+` check + `/` delimiter suffix).
  - Update `CorsConfig` and `SecurityHeadersFilter`.
  - Update `GlobalExceptionHandler.handleUnreadableJson` to safely unwrap `GameConfig` `IllegalArgumentException` inside `ValueInstantiationException`.
  - Add concise SLF4J operational logs (never logging `X-Seat-Token`) in `RoomManager`, `RateLimitFilter`, `RequestBodySizeLimitFilter`, `SeatTokenChannelInterceptor`, and `ServerShutdownNotifier`.
  - Add Tomcat/error hardening properties in `application.properties`.
  - Add `jacoco`, `-Xlint:deprecation`, and `version = '1.0.0'` in `apps/server/build.gradle`.

- [ ] **Step 4: Run backend tests + JaCoCo report + bootJar**
  - Run: `.\gradlew.bat test jacocoTestReport bootJar` (in `apps/server`)
  - Expected: BUILD SUCCESSFUL with zero deprecation warnings.

- [ ] **Step 5: Commit**
  - Commit message: `fix(server): harden STOMP/CORS/security headers, unwrap config errors, add observability and JaCoCo`

---

### Task 3: Frontend Spectator/Replay Board Coloring, Roving Focus, Pinch Zoom & TileInspector (`apps/web`)

**Files:**
- Modify: `apps/web/src/components/game/HexBoard.tsx:160-220,340-445,765-815,1070-1145`
- Modify: `apps/web/src/components/game/TileInspector.tsx:130-142,290-305`
- Modify: `apps/web/src/components/puzzles/PuzzleWorkspace.tsx:675-690`
- Modify: `apps/web/src/components/replay/ReplayWorkspace.tsx:388-402`
- Test: `apps/web/src/components/game/__tests__/HexBoard.test.tsx`
- Test: `apps/web/src/components/game/__tests__/TileInspector.test.tsx`

**Interfaces:**
- Produces:
  - `HexBoard`: spectator/replay mode (`viewerSeat < 0`) renders Seat 0 tiles/crown in teal (`#2dd4bf` palette), Seat 1 tiles/crown in rose (`#fb7185` palette), Legend labels `"Seat 1"` / `"Seat 2"`, bounds-checked roving `tabIndex`, and `touchAction: "pan-y"` at 100% zoom.
  - `TileInspector`: filters `!player.defeated` for `stationedCrews` and renders Seat 0 crew badge as `"default"` in spectator/replay mode.

- [ ] **Step 1: Write failing tests**
  - `HexBoard.test.tsx`:
    - `renders distinct Seat 1 (teal) and Seat 2 (rose) territory and crown colors in spectator/replay mode (viewerSeat=-1)` + Legend shows `Seat 1` and `Seat 2`.
    - `recovers roving tabIndex to (0,0) when grid dimensions shrink below previously focused tile`.
    - `sets touchAction pan-y at zoom 1 so browser does not hijack 2-finger pinch zoom`.
  - `TileInspector.test.tsx`:
    - `omits defeated players from stationed City Crew list`.
    - `renders Seat 0 crew badge as default variant when viewerSeat is -1`.

- [ ] **Step 2: Run targeted Vitest tests to verify failure**
  - Run: `npx vitest run src/components/game/__tests__/HexBoard.test.tsx src/components/game/__tests__/TileInspector.test.tsx` (in `apps/web`)
  - Expected: FAIL on new assertions.

- [ ] **Step 3: Implement `HexBoard`, `TileInspector`, `PuzzleWorkspace` & `ReplayWorkspace` updates**
  - Refactor `classifyTile` in `HexBoard.tsx` to derive `isPrimary` / `isSecondary` cleanly for both player and spectator (`viewerSeat < 0`) modes; update `getTilePalette`, City Center crown, deposit display, and Legend.
  - Bounds-check `activeTabTile` in `HexTileGrid`; pass `key={mission.id}` in `PuzzleWorkspace` and `key={activeReplay.roomId}` in `ReplayWorkspace`.
  - Change `touchAction` to `zoom > 1 ? "none" : "pan-y"` and call `syncContainerWidth()` on pinch start.
  - Filter `!player.defeated` and align spectator crew badge variant in `TileInspector.tsx`.

- [ ] **Step 4: Run targeted tests, lint & typecheck**
  - Run: `npx vitest run src/components/game/__tests__/HexBoard.test.tsx src/components/game/__tests__/TileInspector.test.tsx && npm run lint && npm run typecheck`
  - Expected: PASS with 0 warnings/errors.

- [ ] **Step 5: Commit**
  - Commit message: `fix(web): restore spectator/replay territory colors, roving focus bounds, pinch zoom, and defeated crew filter`

---

### Task 4: Frontend Simulator Limit Parity, `/sync` Throttling & STOMP Retry Status (`apps/web` + `docs`)

**Files:**
- Modify: `apps/web/src/lib/turnSimulator.ts:754-765`
- Modify: `docs/language-spec.md:55-65`
- Modify: `apps/web/src/stores/gameStore.ts:275-298,480-545,620-660`
- Modify: `apps/web/src/lib/stompClient.ts:265-345`
- Test: `apps/web/src/lib/__tests__/turnSimulator.test.ts`
- Test: `apps/web/src/stores/__tests__/gameStore.test.ts`
- Test: `apps/web/src/lib/__tests__/stompClient.test.ts`

**Interfaces:**
- Produces:
  - `turnSimulator.ts`: exact parity caps (`5_000` / `25_000` sensor evals, `50_000` / `250_000` expr evals).
  - `gameStore.ts`: `DELTA_SYNC_COOLDOWN_MS = 1_000` guard preventing `/sync` storms during delta gaps.
  - `stompClient.ts`: emits `"reconnecting"` on initial-connect retry backoff and guards retry `client.deactivate()` against spurious close callbacks.

- [ ] **Step 1: Write failing tests**
  - `turnSimulator.test.ts`: assert per-action sensor cap `5_000`, per-turn sensor cap `25_000`, per-action expr cap `50_000`, and per-turn expr cap `250_000` (matching `PlanExecutor.java`).
  - `gameStore.test.ts`: fire 15 consecutive mismatched deltas within 500ms → assert `publishToRoom("sync", {})` is called only once; after advancing clock >1,000ms (or receiving a snapshot), another gap triggers a fresh `/sync`.
  - `stompClient.test.ts`: initial WebSocket close before first `onConnect` emits `"reconnecting"` (not `"disconnected"`) while backoff retries remain, and retry timer's `deactivate()` does not increment `reconnectAttempts` twice.

- [ ] **Step 2: Run targeted Vitest tests to verify failure**
  - Run: `npx vitest run src/lib/__tests__/turnSimulator.test.ts src/stores/__tests__/gameStore.test.ts src/lib/__tests__/stompClient.test.ts`
  - Expected: FAIL on new assertions.

- [ ] **Step 3: Implement parity limits, `/sync` cooldown, STOMP retry fix & spec doc sync**
  - Update constants in `turnSimulator.ts` and `docs/language-spec.md:60`.
  - Add `lastDeltaSyncEpochMs` cooldown in `gameStore.ts` (reset in `applyRoomSnapshot`, `connectRoom`, `disconnectRoom`).
  - Update `stompClient.ts` `onWebSocketClose` / `retryDeactivatePending` guard.

- [ ] **Step 4: Run targeted tests, lint & typecheck**
  - Run: `npx vitest run src/lib/__tests__/turnSimulator.test.ts src/stores/__tests__/gameStore.test.ts src/lib/__tests__/stompClient.test.ts && npm run lint && npm run typecheck`
  - Expected: PASS.

- [ ] **Step 5: Commit**
  - Commit message: `fix(web): sync simulator limits to server, throttle delta /sync storms, and fix STOMP initial retry status`

---

### Task 5: Frontend UX, A11y, Audio Wiring, Autocomplete & Coverage (`apps/web`)

**Files:**
- Modify: `apps/web/src/components/puzzles/PuzzleWorkspace.tsx:413-439`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx:555-715,1345-1535`
- Modify: `apps/web/src/components/lobby/JoinRoomForm.tsx:105-115`
- Modify: `apps/web/src/components/lobby/RoomBrowser.tsx:245-256`
- Modify: `apps/web/src/lib/hexscriptLanguage.ts:1-20,75-85,580-610`
- Modify: `apps/web/src/lib/sound.ts:30-45,190-210`
- Modify: `apps/web/src/components/replay/ReplayWorkspace.tsx:95-110,195-215`
- Modify: `apps/web/package.json` (add `@vitest/coverage-v8` & `test:coverage` script)
- Test: `apps/web/src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`
- Test: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`
- Test: `apps/web/src/components/replay/__tests__/ReplayWorkspace.test.tsx`
- Test: `apps/web/src/lib/__tests__/hexscriptLanguage.test.ts` (create or extend)
- Test: `apps/web/src/components/lobby/__tests__/JoinRoomForm.test.tsx` / `RoomBrowser.test.tsx`

**Interfaces:**
- Produces:
  - `PlayWorkspace`: mounts `<ServerWakeupOverlay>` in both `!room` and `<RoomContent>` branches; exposes `role="tabpanel"` only on mobile viewports (`< lg`); triggers `playTurnReady` & `playUrgentTick` audio cues.
  - `PuzzleWorkspace`: first-click SFX unmute works when initially muted in `localStorage`; warning-only diagnostics don't report as syntax errors.
  - `npm run test:coverage` script powered by `@vitest/coverage-v8`.

- [ ] **Step 1: Write failing tests**
  - `PuzzleWorkspace.test.tsx`: pre-seed `localStorage["hexscript.sfxMuted.v1"] = "true"`, render, click Unmute once → assert button immediately switches to `"Mute sound effects"` and `localStorage` becomes `"false"`; also assert warning-only script (`budget = 10; done`) shows `ok` notice rather than blocking syntax error.
  - `PlayWorkspace.test.tsx`: assert `<ServerWakeupOverlay>` renders when `room !== null && wakingUp === true`; assert desktop viewport (`matchMedia` matching `(min-width: 1024px)`) does not attach `role="tabpanel"` to visible desktop columns; assert `playTurnReady` fires on transition into viewer's `REVISION` phase.
  - `ReplayWorkspace.test.tsx`: assert missing `navigator.clipboard` shows friendly fallback notice without throwing; assert `403 ACCESS_DENIED` surfaces the API error message instead of `"has expired from server memory"`.
  - `hexscriptLanguage.test.ts`: assert `if (typo == 1)` and `# note = 1` do not produce user-variable completions for `typo` or `note`, while `x = 1` does.
  - Lobby tests: assert `JoinRoomForm` and `RoomBrowser` callsign inputs enforce `maxLength={24}`.

- [ ] **Step 2: Run targeted tests to verify failure**
  - Run: `npx vitest run src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx src/components/game/__tests__/PlayWorkspace.test.tsx src/components/replay/__tests__/ReplayWorkspace.test.tsx src/lib/__tests__/hexscriptLanguage.test.ts`
  - Expected: FAIL on new assertions.

- [ ] **Step 3: Implement UX, A11y, Audio, Autocomplete & Coverage updates**
  - Fix `PuzzleWorkspace` `handleToggleSfx` & `handleCheckSyntax`.
  - Mount `<ServerWakeupOverlay>` in both branches of `PlayWorkspace`, fix desktop vs mobile tabpanel ARIA roles, and wire `playTurnReady` + `playUrgentTick`.
  - Clean unused exports (`setSfxVolume` if unwired, wire or remove `HEXSCRIPT_KEYWORDS`).
  - Apply `MAX_PLAYER_NAME_LENGTH` to `JoinRoomForm` and `RoomBrowser`.
  - Fix `hexscriptLanguage.ts` variable completion regex (strip `#.*$` comments, use `=(?!=)`).
  - Fix `ReplayWorkspace` clipboard guard and `HexScriptApiError` message preservation.
  - Add `@vitest/coverage-v8` and `test:coverage` script in `apps/web/package.json`.

- [ ] **Step 4: Run tests, coverage smoke check, lint & typecheck**
  - Run: `npm run lint && npm run typecheck && npm run test:run -- --maxWorkers=2`
  - Expected: PASS with 0 warnings/errors.

- [ ] **Step 5: Commit**
  - Commit message: `fix(web): polish wakeup reconnect overlay, puzzle audio toggle, desktop ARIA, replay errors, and coverage`

---

### Task 6: Frontend Security Headers, URL Validation, PWA Icons & SEO (`apps/web`)

**Files:**
- Modify: `apps/web/next.config.ts:1-90`
- Modify: `apps/web/src/lib/siteUrl.ts:1-17`
- Create: `apps/web/public/icon-192.png`, `apps/web/public/icon-512.png`, `apps/web/public/icon-512-maskable.png`
- Create: `apps/web/src/app/opengraph-image.tsx`
- Modify: `apps/web/src/app/manifest.ts`
- Modify: `apps/web/src/app/layout.tsx:10-37`
- Modify: `apps/web/src/app/page.tsx`, `apps/web/src/app/how-to-play/page.tsx`, `apps/web/src/app/puzzles/page.tsx`, `apps/web/src/app/replay/page.tsx` (add `alternates: { canonical: ... }`)
- Modify: `apps/web/src/app/sitemap.ts` (add `lastModified`)
- Test: `apps/web/src/lib/__tests__/siteUrl.test.ts` (create or extend)

**Interfaces:**
- Produces:
  - `resolveSiteUrl`: rejects non-`http:`/`https:` protocols, falling back to `"https://hexscript.vercel.app"`.
  - `next.config.ts`: strict protocol allowlist in `extractOrigin` + `Cross-Origin-Opener-Policy: same-origin` response header.
  - PWA manifest with `192×192`, `512×512`, and `512×512` `maskable` PNG icons + `1200×630` OpenGraph banner.

- [ ] **Step 1: Write failing unit tests for `siteUrl.ts`**
  - Assert `resolveSiteUrl("javascript:alert(1)")`, `resolveSiteUrl("data:text/html,hi")`, and `resolveSiteUrl("ftp://example.com")` all fall back to `"https://hexscript.vercel.app"`.
  - Assert `resolveSiteUrl("https://play.hexscript.dev/")` returns `https://play.hexscript.dev/`.

- [ ] **Step 2: Run targeted test to verify failure**
  - Run: `npx vitest run src/lib/__tests__/siteUrl.test.ts`
  - Expected: FAIL on non-http protocol cases.

- [ ] **Step 3: Implement security header, URL validation, PWA icons & SEO updates**
  - Harden `extractOrigin` and add `Cross-Origin-Opener-Policy: same-origin` in `apps/web/next.config.ts`.
  - Enforce `http:` / `https:` allowlist in `apps/web/src/lib/siteUrl.ts`.
  - Generate crisp `icon-192.png`, `icon-512.png`, and `icon-512-maskable.png` from `apps/web/public/logo.png` and register them in `manifest.ts`.
  - Create `apps/web/src/app/opengraph-image.tsx` (`1200×630`) and update `layout.tsx`, page canonicals, and `sitemap.ts`.

- [ ] **Step 4: Run lint, typecheck, unit tests & production build**
  - Run: `npm run lint && npm run typecheck && npm run test:run -- --maxWorkers=2 && npm run build`
  - Expected: PASS; all routes including `/opengraph-image` and `/manifest.webmanifest` build cleanly.

- [ ] **Step 5: Commit**
  - Commit message: `feat(web): harden CSP/COOP/URL validation and add PWA icons, OpenGraph banner, and canonical metadata`

---

### Task 7: OpenAPI 3.1 Specification & Backend↔Frontend DTO Contract Parity (`docs` + `apps/server`)

**Files:**
- Create: `docs/openapi.yaml`
- Create: `apps/server/src/test/java/com/hexscript/api/ApiContractParityTest.java`

**Interfaces:**
- Consumes: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java`, `apps/server/src/main/java/com/hexscript/api/dto/*`, `apps/web/src/types/hexscript.ts`.
- Produces:
  - Machine-readable `docs/openapi.yaml` (OpenAPI 3.1.0, zero runtime dependency/RAM overhead).
  - `ApiContractParityTest` verifying REST route paths in `docs/openapi.yaml` and Java record field parity against `apps/web/src/types/hexscript.ts`.

- [ ] **Step 1: Write `docs/openapi.yaml`**
  - Document all 15 REST endpoints in `RoomRestController`, `X-Seat-Token` security scheme, all request/response DTO schemas, error response schema (`ApiErrorResponse`), status codes (`400`, `403`, `404`, `409`, `410`, `413`, `429`, `503`), and `x-stomp-endpoints` documenting the 8 STOMP destinations.

- [ ] **Step 2: Write `ApiContractParityTest.java`**
  - Inspect `@GetMapping`/`@PostMapping`/`@DeleteMapping` annotations on `RoomRestController` via reflection and verify every route path appears in `docs/openapi.yaml`.
  - Inspect Java record component names across `com.hexscript.api.dto.*` response DTOs and verify each corresponding TypeScript interface in `apps/web/src/types/hexscript.ts` declares matching field names.

- [ ] **Step 3: Run `ApiContractParityTest`**
  - Run: `.\gradlew.bat test --tests "com.hexscript.api.ApiContractParityTest"` (in `apps/server`)
  - Expected: PASS.

- [ ] **Step 4: Commit**
  - Commit message: `docs(api): add OpenAPI 3.1 spec and automated Java-to-TypeScript DTO contract parity test`

---

### Task 8: Playwright Browser E2E Smoke Suite (`apps/web/e2e`)

**Files:**
- Modify: `apps/web/package.json` (add `@playwright/test` devDependency & `test:e2e` script)
- Modify: `apps/web/vitest.config.ts` (exclude `e2e/**`)
- Create: `apps/web/playwright.config.ts`
- Create: `apps/web/e2e/smoke.spec.ts`

**Interfaces:**
- Produces:
  - `npm run test:e2e` running Chromium headless tests against `PLAYWRIGHT_BASE_URL` (default `http://localhost:3000`).
  - Zero-suppression TypeScript & ESLint clean E2E tests covering CSP, Monaco initialization, live 1P Bot STOMP turn execution, `/puzzles`, `/replay`, and `/how-to-play`.

- [ ] **Step 1: Install `@playwright/test` and configure `playwright.config.ts` + `vitest.config.ts`**
  - Install `@playwright/test` in `apps/web`.
  - Add `playwright.config.ts` (Chromium only, headless, `timeout: 60_000`, `retries: process.env.CI ? 1 : 0`, `trace: "on-first-retry"`).
  - Exclude `e2e/**` in `vitest.config.ts` so `vitest run` does not attempt to load Playwright specs.

- [ ] **Step 2: Author `apps/web/e2e/smoke.spec.ts`**
  - Attach `page.on("console")`, `page.on("pageerror")`, and `securitypolicyviolation` listeners to fail immediately on any runtime error, hydration error, or CSP violation.
  - Test 1 (`lobby, create 1P bot match, Monaco boot & live STOMP turn execution`): open `/`, create a 1P Bot match, verify Monaco editor renders cleanly (`.monaco-editor` visible), submit plan and confirm board/turn advances via WebSocket.
  - Test 2 (`puzzles, replay & how-to-play routes render cleanly`): visit `/puzzles` (run Mission 1 Dry-Run), `/replay`, and `/how-to-play`, asserting zero console/CSP errors.

- [ ] **Step 3: Verify ESLint, TypeScript, Vitest & local E2E run**
  - Run `npm run lint && npm run typecheck && npm run test:run -- --maxWorkers=2` in `apps/web`.
  - Run `npm run test:e2e` against a live local backend + frontend (or Docker Compose stack) and confirm all specs pass.

- [ ] **Step 4: Commit**
  - Commit message: `test(e2e): add Playwright browser smoke suite for Monaco, CSP, live STOMP, puzzles, and replay`

---

### Task 9: Docker Pinning & Hardening, CI CVE Scanning & Repo DX/Docs Sync

**Files:**
- Modify: `apps/server/Dockerfile:2,16` (pin concrete minor/patch tag + `@sha256:` digest)
- Modify: `apps/web/Dockerfile:2,8,23` (pin concrete minor/patch tag + `@sha256:` digest)
- Modify: `docker-compose.yml:1-46` (`read_only: true`, `tmpfs`, `pids_limit: 128`, `web` `mem_limit: 384m`)
- Modify: `.github/workflows/ci.yml` (schedule + `workflow_dispatch`, main concurrency guard, JUnit upload on failure, Trivy FS/image CVE scans, Buildx GHA cache, Playwright E2E in `docker-ci`, header assertions, `repo-hygiene` checks)
- Modify: `.github/dependabot.yml` (inline ignore rationale comments)
- Create: `.gitattributes`
- Create: `.editorconfig`
- Modify: `deploy/cloudrun-service.yaml` (least-privilege `serviceAccountName` guidance)
- Modify: `docs/deployment.md` (Cloud Run service account note)
- Modify: `docs/architecture.md:96` (`resolveSiteUrl()` / `resolveSiteOrigin()` & default URL sync)

**Interfaces:**
- Consumes: Task 7 (`docs/openapi.yaml`), Task 8 (`apps/web/e2e/smoke.spec.ts`), Task 2 (`Permissions-Policy`), Task 6 (`Cross-Origin-Opener-Policy`).
- Produces: Hardened, reproducible Docker Compose stack and upgraded `HexScript CI` pipeline with scheduled CVE scanning and live Playwright E2E.

- [ ] **Step 1: Resolve current immutable multi-arch digests for `eclipse-temurin:25-*-alpine` and `node:24-alpine` and pin both Dockerfiles**
  - Verify exact minor/patch tags and `@sha256:` manifest digests so `docker compose build` succeeds cleanly on both Linux CI and local machines.

- [ ] **Step 2: Harden `docker-compose.yml` & add `.gitattributes` / `.editorconfig`**
  - Add `read_only: true`, `tmpfs`, `pids_limit: 128` to both `server` and `web`, plus `mem_limit: 384m` to `web`.
  - Add root `.gitattributes` (`* text=auto eol=lf`, `gradlew text eol=lf`, `*.sh text eol=lf`, `*.bat text eol=crlf`) and `.editorconfig`.

- [ ] **Step 3: Update `.github/workflows/ci.yml`, `.github/dependabot.yml`, `deploy/cloudrun-service.yaml`, `docs/deployment.md` & `docs/architecture.md`**
  - Configure weekly `schedule` + `workflow_dispatch` and `cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}`.
  - Add Trivy filesystem scan in `server-ci`, JUnit report artifact upload on failure, Buildx GHA cache + Trivy image scans + Playwright E2E + `Permissions-Policy`/`COOP` checks in `docker-ci`, and `docs/openapi.yaml`/`.gitattributes`/`.editorconfig` checks in `repo-hygiene`.
  - Add rationale comments in `.github/dependabot.yml`, least-privilege `serviceAccountName` guidance in `deploy/cloudrun-service.yaml` & `docs/deployment.md`, and fix `docs/architecture.md:96`.

- [ ] **Step 4: Local full verification & Push to GitHub CI**
  - Run full backend tests (`.\gradlew.bat test jacocoTestReport bootJar`), full frontend checks (`npm run lint`, `npm run typecheck`, `npm run test:run -- --maxWorkers=2`, `npm run build`, `npm audit --omit=dev --audit-level=high`), validate `docker compose config --quiet`, commit, push to `main`, and verify `HexScript CI` finishes 100% green across all jobs (including Trivy scans and Playwright E2E).

- [ ] **Step 5: Commit**
  - Commit message: `chore(infra): pin Docker images, harden compose, add CI Trivy/Playwright E2E, and sync DX/docs`
