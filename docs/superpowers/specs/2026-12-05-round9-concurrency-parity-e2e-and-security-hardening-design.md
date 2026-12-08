# Round 9: Concurrency, Spectator/Simulator Parity, E2E Testing & Security Hardening — Design Spec

**Date:** 2026-12-05  
**Scope:** Full-stack Round 9 audit remediation and quality expansion across `apps/server`, `apps/web`, Playwright E2E, OpenAPI 3.1 contract, CI CVE scanning, Docker hardening, and documentation (all 5 High, 15 Medium, 13 Low, and 4 Nice-to-have items).  
**Base Commit:** `130440d` on `main`.

---

## Global Constraints

- **Serverless / Zero-DB:** `apps/server` must remain strictly in-memory with zero database, Redis, JPA, or Actuator dependencies.
- **Leaf Lock Invariant:** `GameSession.lock` must remain a strict leaf lock — never invoke `RoomManager`, `RoomBroadcaster`, or `SimpMessagingTemplate` while holding `GameSession.lock`.
- **Zero TypeScript Suppressions:** Zero occurrences of `any`, `@ts-ignore`, `@ts-expect-error`, or `@ts-nocheck` anywhere in `apps/web/src` or `apps/web/e2e` (including tests).
- **Runtime Alignment:** Java 25 LTS / Spring Boot 4.2.0 / Gradle 9.9.3 (`apps/server`); Node 24 LTS / Next.js 16.4.6 / React 19 / TypeScript 5.9 / Vitest 5.1.2 / ESLint 10.16.0 (`apps/web`).
- **No Token Leakage:** Operational logs must never print raw `X-Seat-Token` values or full seat principals.
- **Verification Gates:** Backend `./gradlew test jacocoTestReport bootJar`, Frontend `eslint . --max-warnings=0`, `tsc --noEmit`, `vitest run`, `npm run build`, `npm audit --omit=dev --audit-level=high`, Playwright E2E smoke suite (`npm run test:e2e`), Trivy container/dependency scans, and GitHub `HexScript CI` must all pass.

---

## 1. Backend Concurrency, Broadcasting, Fog Visibility & Lifecycle (`apps/server`)

### 1.1 Eliminate `RoomBroadcaster` Active-Room Lock-Splitting & `retainActiveRooms` TOCTOU
- **Problem:**
  1. `RoomBroadcaster.clearRoomBaselines(roomId)` calls `roomLocks.remove(roomId)` even for active rooms (`rematchRoom`, `continueVsBot`), enabling two threads to hold distinct locks (`lock1` vs newly inserted `lock2`) for the same room concurrently and race on `lastSnapshotsByPrincipal` / out-of-order `stateSeq`.
  2. `TurnScheduler.tick()` snapshots `roomManager.activeSessions()` into a `Set<String>` and passes it to `broadcaster.retainActiveRooms(Set)`. A room created concurrently between the snapshot and `retainActiveRooms` has its live lock and baseline wiped.
- **Design:**
  - `clearRoomBaselines(String roomId)` (live-room reset for `rematchRoom` / `continueVsBot`): fetch `Object roomLock = roomLocks.get(roomId);` **without removing** it; if non-null, synchronize on `roomLock` and remove matching `lastSnapshotsByPrincipal` entries.
  - `evictRoom(String roomId)` (closed-room teardown called by `broadcastRoomClosed`): remove `roomId` from `roomLocks` and clear matching `lastSnapshotsByPrincipal` entries under the removed lock.
  - Replace `retainActiveRooms(Set<String>)` with `retainActiveRooms(Predicate<String> isActiveRoom)` backed by `roomId -> roomManager.findSession(roomId).isPresent()` in `TurnScheduler`. Iterate `roomLocks.keySet()` and atomically inspect via `roomLocks.computeIfPresent(roomId, (id, lock) -> ...)`: if `!isActiveRoom.test(id)`, synchronize on `lock` to clear snapshots for `id` and return `null` (removing the entry); otherwise return `lock`. Also sweep any orphan entries in `lastSnapshotsByPrincipal` whose `roomId` fails `isActiveRoom`.

### 1.2 Subscription-Aware Baseline Caching (Prevent `DELTA` Before `SNAPSHOT`)
- **Problem:** `broadcastRoomState` iterates `session.allViewerPrincipals()` and seeds `lastSnapshotsByPrincipal` even for viewers who have not yet subscribed to `/user/queue/state` (e.g., spectators right after `POST /spectate`, or players during `CONNECTED` before `SUBSCRIBE`). If a `TurnScheduler` tick fires before `/sync`, the server sends a `DELTA` to a client that never received its base `SNAPSHOT`.
- **Design:**
  - Add a `SessionSubscribeEvent` listener in `WebSocketPresenceListener`: when a client subscribes to `/user/queue/state`, call `broadcaster.clearPrincipalBaseline(principal.getName())` so the first frame delivered after subscription is guaranteed to be a full `SNAPSHOT`.
  - In `GameSession`, expose `isViewerConnected(SeatPrincipal principal)` (true iff seat/spectator currently has `wsConnected == true`).
  - In `RoomBroadcaster.broadcastInternal`, skip caching `lastSnapshotsByPrincipal` for viewers where `!session.isViewerConnected(principal)` (or only broadcast/cache to connected viewers), while `sendStateToSeat` (invoked by `/sync`) always projects, caches, and delivers a full `SNAPSHOT`.
  - In `WebSocketPresenceListener.onSessionConnected`, if `principalByWsSessionId.put(wsSessionId, principal)` returns a non-null previous principal, remove `wsSessionId` from the previous principal's `activeSessionsByToken` set to maintain a strict 1:1 mapping invariant.

### 1.3 Fog-of-War Isolated Tile Destruction Visibility
- **Problem:** When Seat 0 shoots and destroys Seat 1's isolated outpost tile, `GameEngine.executeShoot` calls `clearOwner()` and invalidates `cachedVision` before `GameSession.recordEventLocked` computes `visibleAtRecord[1]`. Seat 1's own tile loss is then redacted as `"Opponent performed an action in fog of war"`.
- **Design:**
  - In `GameSession.stepSingleActionLocked`, when fog/2P visibility tracking is active, capture pre-action vision `Set<HexCoord>[] preVision` (referencing `engine.cachedVisionSet(s)` for each seat) **before** calling `engine.executeAction(action)`.
  - Pass `preVision` into `recordEventLocked` so `visibleAtRecord[s] = (preVision != null && preVision[s].contains(coord)) || engine.cachedVisionSet(s).contains(coord)`.

### 1.4 Projection Caching, Disconnect Rematch Cleanup & Eviction Deadline Accuracy
- **Cached Vision & O(1) Territory Count:** Change `RoomViewProjection.computeVisionSet` to delegate to `engine.cachedVisionSet(viewerSeat)` (always called under `GameSession.lock`), and change `GameEngine.evaluateTerritoryControlAtRoundEnd` to use `territory.countOwned(seat)` instead of `territory.ownedCoords(seat).size()`.
- **Disconnect Clears Rematch:** In `GameSession.markSeatDisconnected`, set `rematchReady[seatIndex] = false` for human seats.
- **Accurate `GAME_OVER` Eviction Deadline:** In `evictionDeadlineLocked` and `evictionReasonLocked`, when `phase == GAME_OVER`, compare `finishedEpochMs + finishedTtlMs` against `ownerLastActivityEpochMs + idleTtlMs` (and abandonment deadline when applicable) and return the earliest active deadline and its matching reason.

---

## 2. Backend Security Hardening, Operational Observability & Gradle Polish (`apps/server`)

### 2.1 STOMP Destination Validation (Unicode Safety)
- In `SeatTokenChannelInterceptor.authorizeSend`: extract the room ID and trailing suffix strictly from the raw `/` delimiter in `rest = destination.substring(APP_ROOMS_PREFIX.length())`:
  - Require the raw roomId segment to match `^[A-Za-z0-9]{1,16}$` before uppercase normalization (`toUpperCase(Locale.ROOT)`), preventing Unicode case-expanding inputs like `"ß"` (`"SS"`) from causing `StringIndexOutOfBoundsException`.
  - Compute `suffix = slashIdx >= 0 ? rest.substring(slashIdx) : ""`.

### 2.2 HTTP Security, CORS, Tomcat & Validation Error Polish
- **`CorsConfig`:**
  - Narrow `allowedMethods` to `List.of("GET", "POST", "DELETE", "OPTIONS")` (removing unused `PUT`).
  - Narrow `allowedHeaders` to `List.of("Content-Type", "X-Seat-Token", "Accept")` instead of `"*"`.
  - Strip trailing slashes (`replaceAll("/+$", "")`) in `normalizeOriginPatterns` so misconfigured origins like `https://hexscript.vercel.app/` still match cleanly.
- **`SecurityHeadersFilter`:**
  - Add `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`.
  - Conditionally emit `Strict-Transport-Security: max-age=31536000; includeSubDomains` when `request.isSecure()` or (only when `hexscript.rate-limit.trust-forwarded-headers=true`) `X-Forwarded-Proto` equals `"https"` (case-insensitive).
- **`application.properties`:**
  - `server.tomcat.max-swallow-size=262144`
  - `server.error.whitelabel.enabled=false`
  - `server.error.include-message=never`
  - `server.error.include-stacktrace=never`
- **`GlobalExceptionHandler.handleUnreadableJson`:**
  - Traverse exception causes for Jackson's `ValueInstantiationException` whose direct cause is an `IllegalArgumentException` from `GameConfig` validation; if its message is short (`<= 160` chars) and free of class/package names (no `com.` / `java.`), return that specific message in the `400 BAD_REQUEST` `ApiErrorResponse`.

### 2.3 Structured Operational Logging & Gradle Quality Gates
- Add SLF4J `INFO`/`WARN` operational logs (zero raw tokens!) to:
  - `RoomManager`: room created, room closed/evicted (with reason), room capacity saturation (`409`).
  - `RateLimitFilter`: `429` rate limit triggered (method, normalized path, bucket key hashed/redacted or IP only at `WARN`).
  - `RequestBodySizeLimitFilter`: `413` oversized payload rejected (method, path, limit).
  - `SeatTokenChannelInterceptor`: STOMP auth/authorization rejection (command, destination, reason — never token).
  - `ServerShutdownNotifier`: graceful shutdown initiated (active room count notified).
- **`apps/server/build.gradle`:**
  - Add `id 'jacoco'` plugin with `jacocoTestReport` (HTML + XML) finalized after `test` (on-demand via `jacocoTestReport` task).
  - Enable `options.compilerArgs += ['-Xlint:deprecation']` on `tasks.withType(JavaCompile)`.
  - Promote `version` from `'0.0.1-SNAPSHOT'` to `'1.0.0'`.

---

## 3. Frontend Spectator/Replay Board, Simulator Parity, Reconnect & UX (`apps/web`)

### 3.1 Spectator & Match Replay Board Coloring (`HexBoard`, `TileInspector`)
- **Problem:** When `viewerSeat < 0`, `classifyTile` forces `isOwned = false` and `isEnemy = false`, painting all tiles neutral gray and rendering Seat 0's City Center crown and crew badge in enemy rose.
- **Design:**
  - In `HexBoard.tsx` `classifyTile(tile, viewerSeat)`:
    - Compute `isPrimary = !isFog && (isSpectator ? (tile.ownerSeat === 0 || tile.visibility === "OWNED") : tile.visibility === "OWNED")`.
    - Compute `isSecondary = !isFog && (isSpectator ? ((tile.ownerSeat !== null && tile.ownerSeat !== 0) || tile.visibility === "ENEMY") : (tile.visibility === "ENEMY" || (tile.visibility === "SCOUTED" && tile.ownerSeat !== null && tile.ownerSeat !== viewerSeat)))`.
    - Use `isPrimary` / `isSecondary` for `getTilePalette`, City Center crown fill/stroke, and deposit visibility.
    - Update Board Legend swatches when `viewerSeat < 0` to `"Seat 1"` (teal) and `"Seat 2"` (rose) instead of `"Owned"` / `"Enemy"`.
  - In `TileInspector.tsx`:
    - Filter `stationedCrews` with `!player.defeated`.
    - Align crew badge variant: `crew.seatIndex === viewerSeat || (viewerSeat < 0 && crew.seatIndex === 0) ? "default" : "destructive"`.

### 3.2 `HexBoard` Roving `tabIndex` & 2-Finger Pinch-to-Zoom
- **Roving `tabIndex` Bounds Check:** In `HexTileGrid`, validate `activeTabTile` against `0 <= row < rows && 0 <= col < cols` (falling back to `(0, 0)` if out of bounds). Also pass stable `key` props to `<HexBoard>` in `PuzzleWorkspace` (`mission.id`) and `ReplayWorkspace` (`activeReplay.roomId`).
- **Pinch-to-Zoom:** Change `HexBoard` scroll container `touchAction` at `zoom === 1` from `"pan-y pinch-zoom"` to `"pan-y"` so mobile browsers don't hijack 2-finger pinch gestures via `pointercancel`, and invoke `syncContainerWidth()` when initiating a pinch gesture.

### 3.3 10× Safety-Limit Parity (`turnSimulator.ts` & `docs/language-spec.md`)
- Update `apps/web/src/lib/turnSimulator.ts:758-761` to match `PlanExecutor.java:26-29`:
  - `MAX_SENSOR_EVALS_PER_ACTION = 5_000`
  - `MAX_TOTAL_TURN_SENSOR_EVALS = 25_000`
  - `MAX_EXPR_EVALS_PER_ACTION = 50_000`
  - `MAX_TOTAL_TURN_EXPR_EVALS = 250_000`
- Update `docs/language-spec.md:60` and `apps/web/src/lib/__tests__/turnSimulator.test.ts` to match verbatim.

### 3.4 Store `/sync` Cooldown & STOMP Client Auto-Retry Status
- **`gameStore.ts`:** Add a `DELTA_SYNC_COOLDOWN_MS = 1_000` guard (`lastDeltaSyncEpochMs`) inside `createGameStore`. In `applyRoomDelta`, when sequence mismatch occurs, publish `"sync"` only if `Date.now() - lastDeltaSyncEpochMs >= DELTA_SYNC_COOLDOWN_MS`, then record `lastDeltaSyncEpochMs`. Reset `lastDeltaSyncEpochMs = 0` inside `applyRoomSnapshot`, `connectRoom`, and `disconnectRoom`.
- **`stompClient.ts`:**
  - In `onWebSocketClose`, whenever a retry timer is scheduled (`reconnectAttempts <= maxReconnectAttempts`), emit `options.onStatusChange("reconnecting")` regardless of `hasConnected`.
  - Guard the `client.deactivate()` call inside the retry timer with a `retryDeactivatePending` boolean (checked in `onWebSocketError`, `onWebSocketClose`, and `onDisconnect`, cleared in `.finally()` right before `client.activate()`).

### 3.5 UX, A11y, Audio Wiring & Editor Polish
- **`PuzzleWorkspace.tsx`:**
  - Fix `handleToggleSfx`: compute `const next = !(prev ?? loadSfxMuted())` so first click from a `localStorage`-muted state immediately unmutes.
  - In `handleCheckSyntax`: distinguish `severity === "error"` from warnings; if there are 0 errors and ≥1 warnings, show `ok: true` with a warning summary instead of treating warnings as blocking syntax errors.
- **`PlayWorkspace.tsx`:**
  - Render `<ServerWakeupOverlay open={wakingUp} elapsedMs={wakeElapsedMs} onCancel={cancelWakeup} />` in both `!room` and `<RoomContent>` branches so reconnecting with `preserveState: true` shows the wakeup overlay and Cancel button.
  - Fix Desktop ARIA tabpanel mismatch: track desktop viewport (`>= 1024px`, via `matchMedia("(min-width: 1024px)")`) so `role="tabpanel"` and `aria-labelledby="mobile-tab-*"` are applied only on mobile viewports, while desktop panels expose standard `<section aria-label="...">` landmarks.
  - Wire `playTurnReady()` when the match enters the viewer's `REVISION` turn (transition into active revision) and `playUrgentTick()` during urgent low-time countdown (`<= 5s` remaining, once per second) when unmuted; remove dead unused `setSfxVolume` export (or keep clean minimal API).
- **`JoinRoomForm.tsx` & `RoomBrowser.tsx`:** Replace `maxLength={32}` with `MAX_PLAYER_NAME_LENGTH` (24).
- **`hexscriptLanguage.ts`:** Strip `#.*$` comments per line before scanning variable completions, change regex to `/\b([a-zA-Z][a-zA-Z0-9_]*)\s*=(?!=)/g`, and remove unused `HEXSCRIPT_KEYWORDS` export (or wire it into the tokenizer keyword list).
- **`ReplayWorkspace.tsx`:** Guard `navigator.clipboard?.writeText` in `handleCopyShareLink` (falling back to a friendly status message when clipboard API is unavailable); surface `HexScriptApiError.message` in `fetchRoomReplay` catch block for non-404 errors (`403`, `409`, etc.) instead of assuming expiration.
- **Vitest Coverage:** Add `@vitest/coverage-v8` devDependency and `"test:coverage": "vitest run --coverage"` script in `apps/web/package.json`.

### 3.6 Next.js Security Headers, URL Validation, PWA Icons & SEO
- **`apps/web/next.config.ts`:** In `extractOrigin(raw)`, allow only `http:`, `https:`, `ws:`, `wss:` protocols and reject `"null"` origins; add `Cross-Origin-Opener-Policy: same-origin` to global security headers.
- **`apps/web/src/lib/siteUrl.ts`:** Validate `parsed.protocol === "http:" || parsed.protocol === "https:"`, falling back to `DEFAULT_SITE_URL` otherwise.
- **PWA & OpenGraph:**
  - Generate `apps/web/public/icon-192.png`, `apps/web/public/icon-512.png`, and `apps/web/public/icon-512-maskable.png` (from `logo.png`) and declare them in `apps/web/src/app/manifest.ts`.
  - Add `apps/web/src/app/opengraph-image.tsx` (`1200×630` PNG via `next/og` `ImageResponse`) and update `apps/web/src/app/layout.tsx` (`openGraph.siteName: "HexScript"`, `openGraph.url: "/"`, `twitter.card: "summary_large_image"`).
  - Add `alternates: { canonical: ... }` on public pages (`/`, `/how-to-play`, `/puzzles`, `/replay`) and `lastModified` on `apps/web/src/app/sitemap.ts`.

---

## 4. OpenAPI 3.1 Contract & DTO Parity Verification

- Create static `docs/openapi.yaml` (OpenAPI 3.1.0, zero runtime memory footprint) documenting all 15 REST routes in `RoomRestController`, all request/response DTO schemas, `X-Seat-Token` header auth, and error status codes (`400`, `403`, `404`, `409`, `410`, `413`, `429`, `503`), plus an `x-stomp-endpoints` extension documenting the 8 STOMP destinations.
- Add `apps/server/src/test/java/com/hexscript/api/ApiContractParityTest.java` that verifies:
  1. `docs/openapi.yaml` exists and references every REST endpoint path.
  2. Every Java record component in `com.hexscript.api.dto.*` matches the corresponding TypeScript field names in `apps/web/src/types/hexscript.ts`.

---

## 5. Browser E2E Smoke Suite (Playwright)

- Install `@playwright/test` as a devDependency in `apps/web` with `apps/web/playwright.config.ts` (Chromium headless, `PLAYWRIGHT_BASE_URL` default `http://localhost:3000`, `trace: "on-first-retry"`).
- Add `apps/web/e2e/smoke.spec.ts` validating real-browser execution against the running stack:
  1. Lobby (`/`) loads with zero `console.error`, zero `pageerror`, and zero `securitypolicyviolation` (CSP) events.
  2. Create a 1P Bot room → verify Monaco editor loads cleanly without CSP worker blocks → submit plan & execute turn → verify live board / turn progression over real STOMP WebSocket.
  3. Visit `/puzzles` (run Mission 1 Dry-Run / Step), `/replay`, and `/how-to-play` with zero console/hydration/CSP errors.
- Exclude `e2e/**` from Vitest (`vitest.config.ts`) and ensure ESLint + TypeScript check `e2e/` cleanly.

---

## 6. Docker Hardening, CI Security Scanning & Repository DX/Docs

- **Pin Docker Base Images:** Pin concrete minor/patch versions with immutable `@sha256:` digests in `apps/server/Dockerfile` (`eclipse-temurin:25.0.x_y-jdk/jre-alpine@sha256:...`) and `apps/web/Dockerfile` (`node:24.x.y-alpine@sha256:...`) so builds are reproducible and Dependabot Docker rules trigger weekly patch/digest PRs.
- **Harden `docker-compose.yml`:** Add `read_only: true`, `tmpfs` (`/tmp:noexec,nosuid,size=64m` for `server`; `/tmp:noexec,nosuid,size=32m` for `web`), `pids_limit: 128` to both services, and `mem_limit: 384m` to `web`.
- **Upgrade `.github/workflows/ci.yml`:**
  - Add weekly `schedule` (`cron: "0 3 * * 1"`) and `workflow_dispatch`.
  - Change concurrency `cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}`.
  - In `server-ci`: upload JUnit HTML test report (`apps/server/build/reports/tests/test`) with `if: failure()`, and run Trivy filesystem scan (`aquasecurity/trivy-action`, `scan-type: fs`, `severity: HIGH,CRITICAL`, `ignore-unfixed: true`) on `apps/server` (or `gradle/actions/dependency-submission`).
  - In `docker-ci`: enable Docker Buildx GHA cache (`cache-from`/`cache-to: type=gha`), run Trivy container image scans on the built `server` and `web` images (`HIGH,CRITICAL`, `ignore-unfixed: true`), verify `Permissions-Policy` and `Cross-Origin-Opener-Policy: same-origin` headers in smoke tests, and run Playwright E2E (`npx playwright install --with-deps chromium && npm run test:e2e`) against the live Compose stack.
  - In `repo-hygiene`: verify `docs/openapi.yaml`, `.gitattributes`, and `.editorconfig` exist.
- **Line-Ending & Editor Hygiene:** Add root `.gitattributes` (`* text=auto eol=lf`, `gradlew text eol=lf`, `*.sh text eol=lf`, `*.bat text eol=crlf`) and `.editorconfig`.
- **Cloud Run, Dependabot & Docs Sync:**
  - Add least-privilege `serviceAccountName` placeholder/comment in `deploy/cloudrun-service.yaml` and a note in `docs/deployment.md`.
  - Add inline rationale comments for all 5 npm ignore rules in `.github/dependabot.yml`.
  - Fix `docs/architecture.md:96` to document `resolveSiteUrl()` / `resolveSiteOrigin()` with default `"https://hexscript.vercel.app"` (noting `http://localhost:3000` is the `.env.example` / Compose default).
