# HexScript Round 6: Security Hardening, Scheduler Fairness, Language Parity & UX Polish — Design Specification

**Date:** 2026-12-04  
**Baseline Commit:** `6ce1ff1`  
**Scope:** Full-stack remediation of every High (2), Medium (10), and Low/Polish (6 grouped) finding from the post-Round-5 deep audit across `apps/server`, `apps/web`, Docker/CI/CD, and documentation.  
**Architecture Constraint:** Strictly Serverless / Zero-DB (in-memory Java 25 / Spring Boot 4 backend + Next.js 16 / React 19 TypeScript frontend), implemented natively on `main`.

---

## 1. Global Constraints

- **Backend:** Java 25 LTS, Spring Boot 4, Gradle 9.9.2 (`.\apps\server\gradlew.bat -p apps\server test`, 0 failures).
- **Frontend:** Node 24, Next.js 16 (App Router, `output: "standalone"`), React 19, TypeScript, Vitest (`npx.cmd vitest run --maxWorkers=2`), ESLint 9 (`npx.cmd eslint . --max-warnings=0`), `npx.cmd tsc --noEmit`, `npm.cmd run build`.
- **Zero-DB:** No database, Redis, or external state store introduced. All room, presence, and rate-limit state remains strictly bounded in-memory.
- **Locking Discipline:** `GameSession.lock` remains a strict leaf lock (never invoke `RoomManager`, `RoomBroadcaster`, or `WebSocketPresenceListener` while holding `GameSession.lock`).
- **Language & Corpus Parity:** All parser, tokenizer, and simulator adjustments maintain 100% agreement between Java (`apps/server`) and TypeScript (`apps/web`) across `docs/parity/hexscript-corpus.json`.
- **Browser / Mobile UX:** Zero `any`, `@ts-ignore`, or `@ts-expect-error` in `apps/web/src`; SSR-safe hydration preserved via `useIsClient`.

---

## 2. Phase 6A — Backend Security, Privacy, Scheduler Fairness & Error Hygiene (`apps/server`)

### 2.1 High: Close Fog-of-War Replay Leak After Disconnect Forfeit
- **Root Cause:** On a 2P Fog-of-War disconnect forfeit (`forfeitedByDisconnect == true`), `RoomViewProjection.projectLocked` sets `revealEndgame = false` so Seat 0 cannot inspect Seat 1's hidden board or script before clicking **Continue vs Bot**. However, `RoomManager.getReplay(roomId, seatToken)` bypasses `isPublicReplayAccessible()` whenever a valid `X-Seat-Token` is presented, and `GameSession.replayAtGameOver()` only checks `phase != TurnPhase.GAME_OVER`, returning unmasked `initialTiles`, unredacted `replayEvents`, and both seats' `finalPlans`.
- **Design (`GameSession.java`):**
  - Inside `GameSession.replayAtGameOver(long nowMs)`, right after checking `phase != TurnPhase.GAME_OVER`, check:
    ```java
    if (forfeitedByDisconnect && Boolean.TRUE.equals(config.fogOfWar())) {
        throw new IllegalStateException("Replay is unavailable after a Fog-of-War disconnect forfeit");
    }
    ```
  - `RoomRestController.getReplay()` already maps `IllegalStateException` to `409 Conflict` (`REPLAY_NOT_READY`). Once the player clicks **Continue vs Bot** (`forfeitedByDisconnect = false`) and finishes the match normally, replay becomes available.

### 2.2 Medium: Sticky 2P Historical Event Redaction & Scheduler Fairness
1. **Record-Time Visibility for All `TWO_PLAYER_ONLINE` Matches (`GameSession.java`, `GameEngine.java`)**
   - **Root Cause:** `RoomViewProjection` applies UI Fog-of-War to all `TWO_PLAYER_ONLINE` matches (even when `config.fogOfWar() == false`), but `GameSession.recordEventLocked()` only snapshots `visibleToSeatsAtRecord` when `Boolean.TRUE.equals(config.fogOfWar())`. In default 2P Online matches, historical events retroactively un-redact when a player scouts a tile later, and previously visible enemy events flip to `"HIDDEN"` once the player's crew moves away.
   - **Design:**
     - Expose package/public `GameEngine.cachedVisionSet(int viewerSeat)` (currently `private`) so `GameSession` reuses the invalidated-on-mutation cache instead of recomputing full `HashSet` BFS scans on every event.
     - In `GameSession.recordEventLocked(TurnEvent event)`, compute `visibleAtRecord` when:
       `(Boolean.TRUE.equals(config.fogOfWar()) || mode == GameMode.TWO_PLAYER_ONLINE) && !event.ownerOnly() && event.positionSensitive() && event.row() != null && event.col() != null`
       using `engine.cachedVisionSet(s).contains(coord)`.
     - Skipping `event.ownerOnly()` eliminates wasted vision lookups on private skipped actions (e.g., `invest 0` loops).
2. **Bound `PlaybackSpeed.INSTANT` Actions Per Scheduler Tick (`GameSession.java`)**
   - **Root Cause:** `TurnScheduler` runs a single sequential loop across all active rooms. `stepExecutionLocked` executes up to `config.maxStatementsPerTurn()` (`50,000`) actions synchronously in one tick when `speed == PlaybackSpeed.INSTANT`, allowing one heavy loop to stall ticks and deadlines for all other rooms.
   - **Design:**
     - Introduce `static final int MAX_INSTANT_STEPS_PER_TICK = 1_000;` in `GameSession`.
     - In `stepExecutionLocked()`, cap the `INSTANT` loop to `int maxSteps = Math.min(config.maxStatementsPerTurn(), MAX_INSTANT_STEPS_PER_TICK);`.
     - Because `PlaybackSpeed.INSTANT.intervalMs() == 0`, any turn exceeding 1,000 actions cleanly resumes on the next 100 ms scheduler tick without starving sibling rooms, while typical turns (< 1,000 actions) still complete in a single tick.

### 2.3 Medium: HTTP Request Body Size Limit, `HEAD` Rate Limiting & Multi-Header `X-Forwarded-For`
1. **Bounded REST Request Body Size (`RequestBodySizeLimitFilter.java`)**
   - **Root Cause:** STOMP caps incoming frames at `256 KB`, but REST endpoints (including unauthenticated `POST /api/plans/validate`) allow Jackson's default 20M-char string length (~40 MB/req), risking heap OOM on 512 MB Render / Cloud Run instances.
   - **Design:**
     - Create `com.hexscript.config.RequestBodySizeLimitFilter` (`OncePerRequestFilter`, registered via `FilterRegistrationBean` right after `RateLimitFilter` so rate limits and security/CORS headers still apply, and before `DispatcherServlet`/Jackson).
     - Configurable via `hexscript.http.max-request-body-bytes` (default `262144` = 256 KiB; matches `MAX_STOMP_MESSAGE_BYTES` and leaves ample headroom over `MAX_SCRIPT_CHARS = 32_768`).
     - Apply to normalized paths starting with `/api/` (using `RequestPathNormalizer.normalizePath(request)`).
     - Reject requests when `request.getContentLengthLong() > maxBytes` immediately with HTTP `413 Payload Too Large` and structured `ApiErrorResponse` JSON (`"PAYLOAD_TOO_LARGE"`).
     - For chunked / unknown `Content-Length` bodies (`POST`/`PUT`/`PATCH`), wrap `HttpServletRequest` with a counting `ServletInputStream` that throws a dedicated `PayloadTooLargeException` if cumulative bytes read exceed `maxBytes`; catch it in `RequestBodySizeLimitFilter` (and `GlobalExceptionHandler` as fallback) to emit HTTP `413` cleanly without stack-trace spam.
2. **Apply `RateLimitFilter` to `HEAD` Requests (`RateLimitFilter.java`)**
   - In `RateLimitFilter.matchRule(String method, String uri)`, treat `"GET".equalsIgnoreCase(method) || "HEAD".equalsIgnoreCase(method)` identically for `ws_handshake`, `list_rooms`, `replay_room`, and `room_get` rules so `HEAD` cannot bypass GET rate limits while executing full `@GetMapping` handlers.
3. **Multi-Header `X-Forwarded-For` Parsing (`RateLimitFilter.java`)**
   - In `RateLimitFilter.resolveClientIp()`, iterate all values from `request.getHeaders("X-Forwarded-For")` (collecting into a list and walking from the last header backwards, then splitting each header on `,` from right to left) to locate the rightmost non-internal client IP. Prevents header-line spoofing when proxies append a second `X-Forwarded-For` header instead of comma-merging.

### 2.4 Low / Polish: Exception Sanitization, CORS & API CSP, Cleanups
1. **Standard 404 / 405 / 415 Mapping (`GlobalExceptionHandler.java`)**
   - Add explicit `@ExceptionHandler` methods for:
     - `NoResourceFoundException` -> `404 NOT_FOUND` (`"NOT_FOUND"`, `"Resource not found"`)
     - `HttpRequestMethodNotSupportedException` -> `405 METHOD_NOT_ALLOWED` (`"METHOD_NOT_ALLOWED"`, `"HTTP method not supported"`)
     - `HttpMediaTypeNotSupportedException` -> `415 UNSUPPORTED_MEDIA_TYPE` (`"UNSUPPORTED_MEDIA_TYPE"`, `"Unsupported content type"`)
   - Avoids spurious `500 INTERNAL_ERROR` responses and `ERROR` stack traces on invalid client routes/methods/content-types.
2. **Sanitize STOMP `MessageConversionException` (`RoomWebSocketController.java`)**
   - Split `MessageConversionException` from `IllegalArgumentException` in `handleRuntimeException`: log details at `DEBUG` and return `ApiErrorResponse.of(400, "BAD_REQUEST", "Malformed STOMP JSON payload")` so internal Java DTO/enum class names are never leaked over `/user/queue/errors`.
3. **CORS Cleanup & API `Content-Security-Policy` (`CorsConfig.java`, `SecurityHeadersFilter.java`)**
   - In `CorsConfig.java`: remove unused `Order` import, remove redundant `WebMvcConfigurer.addCorsMappings` override (keep the `Ordered.HIGHEST_PRECEDENCE` `CorsFilter` bean so 429/413 responses retain CORS headers), and set `config.setAllowCredentials(false)` (all auth uses `X-Seat-Token` headers, never cookies).
   - In `SecurityHeadersFilter.java`: add `response.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");` on API responses.
4. **Backend Code & UX Nits (`RoomRestController.java`, `RoomViewProjection.java`, `SeatTokenChannelInterceptor.java`, `GameSession.java`)**
   - Remove unused imports in `RoomRestController.java` (`MatchReplayResponse`, `RoomViewProjection`), `RoomViewProjection.java` (`PlayerMatchStatsView`, `HashSet`), `SeatTokenChannelInterceptor.java` (`StompCommand`).
   - Fix `RoomRestController.quickPlay()` so empty/omitted `playerName` passes `null` into `roomManager.quickPlay(name)` (allowing Seat 0 creation to default to `"Player 1"` and Seat 1 join to default to `"Player 2"`).
   - Clarify `GameSession.requestRematch()` error message when `forfeitedByDisconnect` is `false` (only mention `"Continue vs Bot"` when `forfeitedByDisconnect` is `true`).

---

## 3. Phase 6B — Frontend Parity, Simulator/Replay Integrity & UX Polish (`apps/web`)

### 3.1 High: Live Dry-Run Seed Update & Fog Disconnect-Forfeit Replay Guard
1. **Live Random Seed Re-Simulation (`PlayWorkspace.tsx`)**
   - **Root Cause:** Changing `simRandomSeed` invalidates `simulationState.seed === simRandomSeed`, setting `activeSimulationPreview = null` and unmounting the Dry-Run Preview panel (along with the focused `Rand:` `<input>`) on the first keystroke.
   - **Design:**
     - Extract `runSimulation(seed: number)` helper in `PlayWorkspace.tsx` used by both `handleSimulate` and a new `handleChangeSimRandomSeed(nextSeed: number)` callback.
     - `handleChangeSimRandomSeed(nextSeed)` calls `setSimRandomSeed(nextSeed)` and, if `activeSimulationPreview !== null` (or `simulationState !== null` while preview is open), immediately calls `runSimulation(nextSeed)` so the preview stays mounted, keeps focus, and updates live.
2. **Suppress Fog Disconnect-Forfeit Replay Auto-Save & Button (`PlayWorkspace.tsx`, `RoomOverlays.tsx`)**
   - In `PlayWorkspace.tsx`: skip auto-fetching/saving `/replay` inside the `GAME_OVER` effect when `room.forfeitedByDisconnect && room.config.fogOfWar`.
   - In `RoomOverlays.tsx` (`GameOverOverlay`): hide the **Watch Replay** action when `room.forfeitedByDisconnect && room.config.fogOfWar` (showing **Continue vs Bot** cleanly instead).

### 3.2 Medium: Language & Engine Parity (`hexscriptValidator.ts`, `turnSimulator.ts`, `hexscript-corpus.json`)
1. **Exact AST Nesting Depth Parity (`hexscriptValidator.ts`, `docs/parity/hexscript-corpus.json`)**
   - **Root Cause:** `PlanParser.java` calls `checkDepth(tkz, depth)` (`depth > 32`) on entry to `parseStatement`, `parseExpr`, `parseUnaryExpr`, and `parseFactor`, incrementing `depth + 1` on every recursive edge (including statement -> expression transitions like `parseAssign`, `parseLog`, `parseIf`, `parseWhile`, `parseAction`, and `(` in `parsePrimary`, plus unary `-`/`!` and right-associative `^`). `hexscriptValidator.ts` checks `this.depth > 32` *before* incrementing, omits depth tracking on `parseExpression()`, and adds an inconsistent extra `enterDepth()` on `move(...)`/`shoot(...)`.
   - **Design:**
     - Mirror `PlanParser.java` depth passing in `HexParser` (`hexscriptValidator.ts`) using an explicit `depth: number` parameter (starting at `0` in `parseProgram()` for `parseStatement(0)`):
       - `checkDepth(depth)` throws `Maximum nesting depth exceeded (${MAX_AST_DEPTH})` when `depth > MAX_AST_DEPTH`.
       - `parseStatement(depth)` checks `depth`; passes `depth + 1` to nested statements (`parseBlockStatement`, `parseIfStatement`, `parseWhileStatement`) and to `parseExpression(depth + 1)` from `assign`, `log`, `if` condition, `while` condition, `invest`, `collect`, `shoot` amount, and dynamic direction expr in `move`/`shoot`.
       - `parseExpression(depth)` checks `depth`; `parseUnary(depth)` checks `depth` and recurses with `depth + 1`; `parsePower(depth)` checks `depth` and recurses right-associatively with `depth + 1`; `parsePrimary(depth)` passes `depth + 1` into parenthesized `parseExpression(depth + 1)`, `min`/`max`/`abs` arguments, and `nearby`/`canmove` direction expression.
       - Remove the mismatched `enterDepth()` on `move`/`shoot` direction parsing outside `parseExpression(depth + 1)`.
     - Add boundary test cases to `docs/parity/hexscript-corpus.json`:
       - 32 nested blocks around `x = 1` (invalid, depth 33 at `parseExpr`), 31 nested blocks around `x = 1` (valid, depth 32 at `parseExpr`)
       - 32 nested parens `"x = " + "(".repeat(32) + "1" + ")".repeat(32)` (invalid) vs 31 nested parens (valid)
       - 32 chained unary `"-".repeat(32) + "1"` (invalid) and 32 chained power `"2 ^ ".repeat(32) + "1"` (invalid)
2. **Exact Fractional `INVEST` Cap Parity (`turnSimulator.ts`)**
   - Update `turnSimulator.ts` `INVEST` gap computation to `const gap = Math.max(0, Math.floor(ctx.maxDeposit - (tile?.deposit ?? 0)));` matching `GameEngine.java:465`.

### 3.3 Medium: Room Browser Fog-Spectate, Strict Replay Validation & Walkthrough Accuracy
1. **Respect `allowSpectators` on `ONE_PLAYER_BOT` Rooms (`RoomBrowser.tsx`)**
   - Compute:
     ```ts
     const spectatorsAllowed = room.allowSpectators ?? (room.mode === "ONE_PLAYER_BOT");
     const canSpectate =
       Boolean(onSpectateRoom) &&
       spectatorsAllowed &&
       (room.mode === "ONE_PLAYER_BOT" || room.phase !== "LOBBY");
     ```
2. **Harden `isValidReplay` & File Import Limits (`replay.ts`, `ReplayWorkspace.tsx`)**
   - In `isValidReplay(value)` (`replay.ts`):
     - Require `r.mode === "ONE_PLAYER_BOT" || r.mode === "TWO_PLAYER_ONLINE"`.
     - Validate every `initialTiles` item has integer `0 <= row < rows`, `0 <= col < cols`, and `deposit === null || (typeof deposit === "number" && Number.isFinite(deposit))`.
     - Validate every `players` item has `displayName === null || typeof displayName === "string"`.
     - Validate every `events` item has `typeof ev.message === "string"`, `ev.row === null || (typeof ev.row === "number" && Number.isInteger(ev.row))`, `ev.col === null || (typeof ev.col === "number" && Number.isInteger(ev.col))`.
     - Validate `finalPlans` is a plain non-array object where every own value is `typeof v === "string"`.
   - In `ReplayWorkspace.tsx` (`handleImportFile`):
     - Reject files larger than `2 * 1024 * 1024` bytes (2 MB) before reading, displaying a clear status error.
     - Attach `reader.onerror` to set a user-facing read-error status message.
3. **Fix `/how-to-play` Walkthrough Syntax & Game Rules (`WalkthroughGallery.tsx`)**
   - Line 258: Replace invalid `;` syntax (`else { move upright; invest 50 }`) with valid multi-line / space-separated HexScript (`else { move upright\n  invest 50 }` or `else { move upright  invest 50 }`) matching `PlanTokenizer`.
   - Step 02 (`CreateRoomForm` parity): Replace fictional presets with the actual 4 presets from `CreateRoomForm.tsx`:
     - `Quick Duel` (`8×8 · 60t`)
     - `Standard` (`20×15 · 100t`)
     - `Gold Rush Frontier` (`14×14 · 80t · 65% Dom`)
     - `Mega Map` (`28×22 · 150t`)
   - Update Territory Control label from `60% (3t)` to `65% · 2 rounds` (from Turn 6+).
   - Update Watchtower vision labels (lines 81, 287, 348) from `+1 vision` / `+1 VIS` to `Radius 3` / `R3 VIS`.

### 3.4 Medium & Low: Site URL Helper, HUD/Replay/Board/Puzzle/App-Shell Polish
1. **Safe `resolveSiteUrl()` Helper (`apps/web/src/lib/siteUrl.ts`, `layout.tsx`, `robots.ts`, `sitemap.ts`)**
   - Create `resolveSiteUrl(): URL` and `resolveSiteOrigin(): string` with `trim()`, `try { new URL(...) } catch` fallback to `https://hexscript.vercel.app` so invalid/whitespace `NEXT_PUBLIC_SITE_URL` never crashes `next build` or SSR. Use it in `layout.tsx`, `robots.ts`, and `sitemap.ts`.
2. **Territory Control Streak Indicator (`PlayerHudCards.tsx`, `PlayWorkspace.tsx`)**
   - Pass `territoryControlStreak?: number[]` and `territoryControlPercent?: number` from `PlayWorkspace.tsx` into `PlayerHudCards.tsx`.
   - When `territoryControlPercent > 0` and a seat has `(territoryControlStreak[seatIndex] ?? 0) > 0`, render a highlighted warning badge (e.g. `Control 1/2`) on that player's HUD card so players are visibly warned one round before Territory Control victory.
3. **UI & Accessibility Polish**
   - `RoomOverlays.tsx:735-737`: Render `{player.ownedRegionCount !== null ? player.ownedRegionCount : "?"} regions` instead of blank `" regions"` when fog-masked.
   - `ReplayWorkspace.tsx`: Guard Spacebar play/pause when `activeReplay.events.length === 0`; map `winReason` enum (`CITY_CENTER_DESTROYED`, `TERRITORY_CONTROL`, `TURN_LIMIT`, `SURRENDER`, `DISCONNECT_FORFEIT`) to human-readable labels.
   - `PuzzleWorkspace.tsx:821-830`: Pass both `crewDeposit: crewTile?.deposit ?? null` and `centerDeposit: centerTile?.deposit ?? null` (computing `centerTile` from `player.cityCenterRow`/`cityCenterCol`) to `viewerTelemetry`.
   - `ActionFeed.tsx`: Make **Copy log** copy `filteredEvents`, show transient `"Copied"` feedback (2s), and add `"LOG"` styling in `EVENT_TYPE_STYLES`.
   - `HexScriptCheatSheet.tsx`: Update `"Shoot Adjacent"` snippet to check `(nearby up / 100) == 1` before firing so it doesn't waste budget on empty tiles.
   - `HexBoard.tsx`: Apply `style={{ animationDuration: `${vfxDurationMs}ms` }}` to inner `RELOCATE` polygon; use `touch-pan-y` when `zoom <= 1` and `touch-none` when `zoom > 1` (or during active drag) so mobile users can vertically scroll past the board at 100% zoom.
   - `global-error.tsx`: Import `./globals.css` and replace `<Link href="/">` with a resilient `<a href="/">` anchor (with inline fallback styling on `<html>`/`<body>` in case CSS fails to load).
   - `apps/web/public/favicon.ico`: Regenerate from the updated 256×256 `apps/web/public/logo.png` (multi-size 16×16 / 32×32 ICO) replacing the stale 2023 icon.
   - Clean up genuinely dead internal exports/order nits where safe: move `ROOM_DRAFT_PREFIX` above its usage in `storage.ts` (keep public APIs tested by unit tests intact so no external/test callers break).

---

## 4. Phase 6C — Docker, CI/CD, Dependabot, Deployment Docs & Repo Hygiene

### 4.1 Medium: `NEXT_PUBLIC_SITE_URL` Wiring & Cloud Run IAM
- Add `NEXT_PUBLIC_SITE_URL=http://localhost:3000` (commented prod example) to `apps/web/.env.example`.
- Pass `ARG NEXT_PUBLIC_SITE_URL=https://hexscript.vercel.app` and `ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL` in `apps/web/Dockerfile` (`builder` stage).
- Wire `NEXT_PUBLIC_SITE_URL: ${NEXT_PUBLIC_SITE_URL:-http://localhost:3000}` into `web.build.args` in `docker-compose.yml`.
- Update `docs/deployment.md`:
  - Document `NEXT_PUBLIC_SITE_URL` in Vercel & Docker Compose sections.
  - Add `gcloud run services add-iam-policy-binding hexscript-server --region=asia-southeast1 --member="allUsers" --role="roles/run.invoker"` to Step 3 of the Cloud Run guide so public browser traffic is not blocked by default IAM `403 Forbidden`.

### 4.2 Low / Polish: Backend Dockerfile, CI/CD, Dependabot, Docs & `LICENSE`
- **`apps/server/Dockerfile` & `apps/server/.dockerignore`:**
  - Copy only `COPY src/main src/main` in the builder stage so edits to `src/test` never bust Docker image build cache.
  - Use `COPY --from=builder --chown=root:hexscript --chmod=a-w,a+rX /app/application /app/application` and only `chown`/`chmod` the generated `app.jsa` (avoiding duplicating the entire `lib/` directory into a second overlayfs layer).
  - Add `.env`, `.env.*`, `!.env.example`, `.vscode/` to `apps/server/.dockerignore` for parity with `apps/web/.dockerignore`.
- **`.github/dependabot.yml`:**
  - Add `package-ecosystem: "docker"` entries for `/apps/server` and `/apps/web` (weekly schedule).
- **`.github/workflows/ci.yml`:**
  - Verify `Content-Security-Policy` in `docker-ci` includes `connect-src` with `http://localhost:8080` and verify backend API responses include `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`.
  - Enable Buildx GHA cache (`cache-from`/`cache-to` or `COMPOSE_BAKE=true` / standard docker compose build args where supported without flakiness) — keep `docker-ci` reliable and fast.
- **Docs & Repo Hygiene:**
  - Add root `LICENSE` (MIT License).
  - Update `docs/language-spec.md` (`collect <expr>`) to document that draining a tile to `0` forfeits ownership and draining your own City Center to `0` triggers immediate self-defeat.
  - Update `docs/architecture.md` to document `GlobalExceptionHandler` `404`/`405`/`413`/`415`/`500` mappings, `RequestBodySizeLimitFilter`, and the iterative chain AST nodes (`BinaryChainExpr`, `CompareChainExpr`, `LogicalChainExpr`).

---

## 5. Verification Strategy

- **Backend:** `.\apps\server\gradlew.bat -p apps\server test --rerun-tasks` (all unit, parity, security filter, WebSocket, and engine tests pass with 0 failures).
- **Frontend:**
  - `npx.cmd eslint . --max-warnings=0`
  - `npx.cmd tsc --noEmit`
  - `npx.cmd vitest run --maxWorkers=2`
  - `npm.cmd run build`
- **CI (after push):** Confirm all 4 GitHub Actions jobs (`web-ci`, `server-ci`, `repo-hygiene`, `docker-ci`) pass green.
