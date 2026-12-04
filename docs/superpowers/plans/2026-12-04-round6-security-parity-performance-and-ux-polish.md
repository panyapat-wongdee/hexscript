# HexScript Round 6: Security Hardening, Scheduler Fairness, Language Parity & UX Polish — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve all 2 High, 10 Medium, and 6 grouped Low/Polish findings from the Round 6 codebase audit across `apps/server`, `apps/web`, Docker/CI/CD, and documentation.

**Architecture:** Three sequential, independently verifiable phases committed natively on `main`: Phase 6A hardens `apps/server` (Fog disconnect-forfeit replay closure, sticky 2P historical event redaction, `INSTANT` scheduler fairness + cached vision, 256 KB REST body-size limit, `HEAD` & multi-header `X-Forwarded-For` rate limiting, clean 404/405/415 & STOMP error sanitization, CORS/API-CSP hardening); Phase 6B hardens `apps/web` (exact Java↔TS AST nesting depth & `INVEST` fractional cap parity, live Dry-Run seed re-simulation, Fog replay suppression, strict `isValidReplay` & 2 MB import guard, accurate `/how-to-play` walkthrough, RoomBrowser Fog-spectate fix, `resolveSiteUrl()`, HUD streak badge, board/puzzle/replay/shell polish, updated `favicon.ico`); Phase 6C aligns `NEXT_PUBLIC_SITE_URL` across Docker/Compose/env, optimizes backend Dockerfile layers/cache, expands Dependabot & CI header checks, and completes docs + `LICENSE`.

**Tech Stack:** Java 25 LTS, Spring Boot 4, Gradle 9.9.2, JUnit 5; Node 24, Next.js 16 (App Router), React 19, TypeScript, Vitest, ESLint 9; Docker, Cloud Run, Render, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-04-round6-security-parity-performance-and-ux-polish-design.md`

## Global Constraints

- Strictly Serverless / Zero-DB: no database, Redis, or external state store.
- Backend verification: `.\apps\server\gradlew.bat -p apps\server test` (0 failures).
- Frontend verification (from `apps/web`): `npx.cmd eslint . --max-warnings=0`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run --maxWorkers=2`, `npm.cmd run build`.
- Keep `GameSession.lock` strictly a leaf lock (never invoke `RoomManager`, `RoomBroadcaster`, or `WebSocketPresenceListener` while holding `GameSession.lock`).
- Preserve 100% Java ↔ TypeScript parser/validator parity across `docs/parity/hexscript-corpus.json`.
- Zero `any`, `@ts-ignore`, or `@ts-expect-error` in `apps/web/src`.

## Review Focus

1. **Fog-of-War disconnect forfeit replay bypass (`X-Seat-Token` on `GET /api/rooms/{id}/replay`):** Seat 0 or a spectator must receive `409 REPLAY_NOT_READY` (and `PlayWorkspace` must not auto-save or show `Watch Replay`) while `forfeitedByDisconnect && config.fogOfWar()`; once **Continue vs Bot** finishes naturally, replay must succeed. (Pinned in Tasks 1 & 5.)
2. **Oversized REST bodies (both `Content-Length > 256 KB` and chunked transfer encoding without `Content-Length`):** Both must return `413 PAYLOAD_TOO_LARGE` before Jackson allocates multi-megabyte strings, while normal 32 KB plans still succeed. (Pinned in Task 2.)
3. **AST nesting depth parity at exact 32-level boundaries (blocks + assign, parens, unary `-`/`!`, right-associative `^`):** Java `PlanParser` and TypeScript `validateHexScript` must agree on every boundary case in `docs/parity/hexscript-corpus.json`. (Pinned in Task 4.)
4. **Typing a multi-digit seed into Dry-Run Preview `Rand:` input:** Preview must stay mounted, retain focus, and recalculate preview results live on each change instead of unmounting on the first keystroke. (Pinned in Task 5.)
5. **Crafted/malicious replay JSON (`finalPlans: {"0": {}}`, non-string `events[].message`, out-of-bounds `initialTiles`, >2 MB file import) and invalid `NEXT_PUBLIC_SITE_URL`:** `isValidReplay` and `handleImportFile` must cleanly reject malformed/oversized inputs without throwing in React, and `resolveSiteUrl()` must fall back safely without crashing SSR/build. (Pinned in Tasks 5 & 6.)

---

## Phase 6A — Backend Security, Privacy, Scheduler Fairness & Error Hygiene (`apps/server`)

### Task 1: Fog Replay Closure, Sticky 2P Historical Event Redaction & Scheduler Fairness

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameEngine.java:895-903`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java:1420-1435, 1694-1715, 1773-1799`
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomViewProjectionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`

**Interfaces:**
- Produces:
  - `public Set<HexGrid.Coord> GameEngine.cachedVisionSet(int viewerSeat)`
  - `static final int GameSession.MAX_INSTANT_STEPS_PER_TICK = 1_000`
  - `GameSession.replayAtGameOver(long nowMs)` throws `IllegalStateException("Replay is unavailable after a Fog-of-War disconnect forfeit")` when `forfeitedByDisconnect && Boolean.TRUE.equals(config.fogOfWar())`.

- [ ] **Step 1: Write failing backend tests**
  - In `RoomRestControllerTest`:
    - `getReplayReturns409ForPlayerTokenAfterFogDisconnectForfeit`: create a 2P Fog-of-War room, join Seat 1, force Seat 1 disconnect forfeit (`GAME_OVER`, `forfeitedByDisconnect = true`), call `GET /api/rooms/{id}/replay` with Seat 0's `X-Seat-Token`, assert `409` with `error == "REPLAY_NOT_READY"`. Then call `continueVsBot`, complete the match normally, and assert `GET /api/rooms/{id}/replay` returns `200`.
  - In `RoomViewProjectionTest` / `GameSessionTest`:
    - `defaultTwoPlayerOnlineHistoricalEventsStayRedactedAfterLaterScouting`: create a `TWO_PLAYER_ONLINE` room with `fogOfWar = false`, record an opponent `positionSensitive` event outside Seat 0's vision, later move Seat 0 adjacent to that tile, and assert the historical event remains `redacted == true` (while events visible at record time remain unredacted after moving away).
  - In `GameSessionTest`:
    - `instantPlaybackCapsActionsPerSchedulerTick`: create a room with `PlaybackSpeed.INSTANT`, `maxStatementsPerTurn = 5_000`, and a plan that emits `> 1_200` actions (e.g., `while (i < 1200) { invest 0  i = i + 1 }` with `initBudget = 10_000`), invoke `stepExecutionIfDue(nowMs)` once, assert phase is still `EXECUTING` (bounded to `MAX_INSTANT_STEPS_PER_TICK = 1_000` actions), then invoke a second tick and assert completion.

- [ ] **Step 2: Run targeted tests to verify they fail**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.api.RoomRestControllerTest" --tests "com.hexscript.room.GameSessionTest" --tests "com.hexscript.room.RoomViewProjectionTest"`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement changes in `GameEngine.java` and `GameSession.java`**
  - In `GameEngine.java:895`: change `private Set<HexGrid.Coord> cachedVisionSet(int viewerSeat)` to `public Set<HexGrid.Coord> cachedVisionSet(int viewerSeat)`.
  - In `GameSession.java`:
    - Add `static final int MAX_INSTANT_STEPS_PER_TICK = 1_000;`.
    - In `stepExecutionLocked`: change `int maxSteps = config.maxStatementsPerTurn();` to `int maxSteps = Math.min(config.maxStatementsPerTurn(), MAX_INSTANT_STEPS_PER_TICK);`.
    - In `recordEventLocked`: replace the `if` condition with:
      ```java
      if ((Boolean.TRUE.equals(config.fogOfWar()) || mode == GameMode.TWO_PLAYER_ONLINE)
              && !event.ownerOnly()
              && event.positionSensitive()
              && event.row() != null
              && event.col() != null) {
          HexGrid.Coord coord = new HexGrid.Coord(event.row(), event.col());
          visibleAtRecord = new boolean[seats.length];
          for (int s = 0; s < seats.length; s++) {
              visibleAtRecord[s] = engine.cachedVisionSet(s).contains(coord);
          }
      }
      ```
    - In `replayAtGameOver(long nowMs)`: after `phase != TurnPhase.GAME_OVER` check, add:
      ```java
      if (forfeitedByDisconnect && Boolean.TRUE.equals(config.fogOfWar())) {
          throw new IllegalStateException("Replay is unavailable after a Fog-of-War disconnect forfeit");
      }
      ```

- [ ] **Step 4: Re-run targeted tests**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.api.RoomRestControllerTest" --tests "com.hexscript.room.GameSessionTest" --tests "com.hexscript.room.RoomViewProjectionTest"`
  - Expected: PASS.

---

### Task 2: REST Request Body Size Limit (`413`), `HEAD` Rate Limiting & Multi-Header `X-Forwarded-For`

**Files:**
- Create: `apps/server/src/main/java/com/hexscript/config/RequestBodySizeLimitFilter.java`
- Modify: `apps/server/src/main/java/com/hexscript/config/RateLimitFilter.java:175-256`
- Modify: `apps/server/src/main/resources/application.properties`
- Modify: `apps/server/.env.example`
- Test: `apps/server/src/test/java/com/hexscript/config/RequestBodySizeLimitFilterTest.java` (create)
- Test: `apps/server/src/test/java/com/hexscript/config/RateLimitFilterTest.java`

**Interfaces:**
- Produces:
  - `RequestBodySizeLimitFilter(@Value("${hexscript.http.max-request-body-bytes:262144}") long maxRequestBodyBytes)` registered as a servlet filter at `Ordered.HIGHEST_PRECEDENCE + 3` (after `CorsFilter`, `SecurityHeadersFilter`, `RateLimitFilter`) returning `413 PAYLOAD_TOO_LARGE` (`ApiErrorResponse` JSON) for `/api/**` bodies exceeding `maxRequestBodyBytes` (both known `Content-Length` and chunked/streaming reads).
  - `RateLimitFilter.matchRule()` matches both `GET` and `HEAD` for read rules.
  - `RateLimitFilter.resolveClientIp()` inspects all `X-Forwarded-For` headers from last to first, right-to-left.

- [ ] **Step 1: Write failing filter tests**
  - Create `RequestBodySizeLimitFilterTest`:
    - `rejectsApiRequestWithOversizedContentLength`: `POST /api/plans/validate` with `Content-Length` > limit returns `413` and JSON `error == "PAYLOAD_TOO_LARGE"`, never invokes downstream filter chain.
    - `rejectsChunkedApiRequestExceedingLimit`: `POST /api/plans/validate` with `contentLength == -1` and body stream > limit triggers `413` `PAYLOAD_TOO_LARGE` as soon as the limit is exceeded while reading.
    - `allowsNormalSizedApiRequest`: `POST /api/plans/validate` with 32 KB body passes through to the filter chain and reads full body intact.
    - `normalizesMatrixSegmentsBeforeApiPrefixCheck`: `POST /api;foo=1/plans/validate` with oversized body still returns `413`.
  - In `RateLimitFilterTest`:
    - `headRequestsCountAgainstGetRateLimits`: exceed `list_rooms` (`60`) or `replay_room` (`20`) using `HEAD /api/rooms/{id}/replay` and assert `429`.
    - `multiHeaderXForwardedForUsesLastHeaderRightmostNonInternalIp`: set two separate `X-Forwarded-For` headers (`"198.51.100.1"` spoofed first header, `"203.0.113.55, 10.0.0.2"` proxy-appended second header) with `trustForwardedHeaders = true` and `remoteAddr = "10.0.0.1"`, assert bucket tracks `203.0.113.55` even when the first header rotates on every request.

- [ ] **Step 2: Run targeted tests to verify they fail**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.config.RequestBodySizeLimitFilterTest" --tests "com.hexscript.config.RateLimitFilterTest"`
  - Expected: FAIL (missing class / failing assertions).

- [ ] **Step 3: Implement `RequestBodySizeLimitFilter` and update `RateLimitFilter` + config**
  - Create `apps/server/src/main/java/com/hexscript/config/RequestBodySizeLimitFilter.java`:
    - Extends `OncePerRequestFilter`, `@Component`, `@Order(Ordered.HIGHEST_PRECEDENCE + 3)`.
    - Uses `RequestPathNormalizer.normalizePath(request)`: only inspect paths starting with `"/api/"`.
    - If `request.getContentLengthLong() > maxRequestBodyBytes`, immediately write `413` JSON (`ApiErrorResponse.of(413, "PAYLOAD_TOO_LARGE", "Request payload exceeds maximum allowed size")`) with `application/json` content type and return.
    - Otherwise wrap `request` in a lightweight `HttpServletRequestWrapper` whose `getInputStream()` / `getReader()` counts bytes read and throws a private `PayloadTooLargeException extends RuntimeException` once `bytesRead > maxRequestBodyBytes`.
    - Catch `PayloadTooLargeException` (or unwrap cause from `ServletException` / `HttpMessageNotReadableException`) and if `!response.isCommitted()`, write `413` JSON cleanly.
  - In `RateLimitFilter.java`:
    - In `matchRule`: define `boolean isRead = "GET".equalsIgnoreCase(method) || "HEAD".equalsIgnoreCase(method);` and use `isRead` on the 4 GET rules (`ws_handshake`, `list_rooms`, `replay_room`, `room_get`).
    - In `resolveClientIp`: read `Enumeration<String> headers = request.getHeaders("X-Forwarded-For");`, collect non-null headers into a `List<String>`, iterate `h = list.size() - 1` down to `0`, and inside each split on `,` from right to left returning the first non-blank, non-internal candidate (falling back to `rightmostNonBlank` then `normalizedRemote`).
  - Add `hexscript.http.max-request-body-bytes=${HEXSCRIPT_MAX_REQUEST_BODY_BYTES:262144}` to `application.properties` and document in `apps/server/.env.example`.

- [ ] **Step 4: Re-run targeted tests**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.config.RequestBodySizeLimitFilterTest" --tests "com.hexscript.config.RateLimitFilterTest"`
  - Expected: PASS.

---

### Task 3: Exception Sanitization, CORS Hardening, API CSP & Backend Polish

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/api/GlobalExceptionHandler.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomWebSocketController.java:180-192`
- Modify: `apps/server/src/main/java/com/hexscript/config/CorsConfig.java`
- Modify: `apps/server/src/main/java/com/hexscript/config/SecurityHeadersFilter.java:25-36`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java:1-25, 83-91`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java:1-20`
- Modify: `apps/server/src/main/java/com/hexscript/config/SeatTokenChannelInterceptor.java:1-15`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java:740-750`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomWebSocketControllerTest.java` (or existing WebSocket controller test)
- Test: `apps/server/src/test/java/com/hexscript/config/SecurityHeadersFilterTest.java`

**Interfaces:**
- Produces:
  - `GlobalExceptionHandler` returns `404 NOT_FOUND`, `405 METHOD_NOT_ALLOWED`, `415 UNSUPPORTED_MEDIA_TYPE` instead of `500`.
  - `RoomWebSocketController.handleRuntimeException(MessageConversionException)` returns `"Malformed STOMP JSON payload"`.
  - `CorsConfig` registers CORS solely via `CorsFilter` bean with `allowCredentials = false`.
  - `SecurityHeadersFilter` emits `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`.

- [ ] **Step 1: Write failing tests**
  - In `RoomRestControllerTest`:
    - Assert `GET /api/does-not-exist` returns `404` (`NOT_FOUND`), `DELETE /api/rooms` returns `405` (`METHOD_NOT_ALLOWED`), and `POST /api/plans/validate` with `Content-Type: text/plain` returns `415` (`UNSUPPORTED_MEDIA_TYPE`).
    - Assert `POST /api/rooms/quick-play` with `{"playerName": ""}` creates Seat 0 with displayName `"Player 1"` (not `"Player 2"`).
  - In `SecurityHeadersFilterTest`:
    - Assert `Content-Security-Policy` header equals `"default-src 'none'; frame-ancestors 'none'"`.
  - In WebSocket controller test:
    - Assert `handleRuntimeException(new MessageConversionException("Cannot deserialize com.hexscript.room.PlaybackSpeed"))` returns `400 BAD_REQUEST` with message `"Malformed STOMP JSON payload"` (does not contain `"com.hexscript"`).

- [ ] **Step 2: Run targeted tests to verify they fail**
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.api.RoomRestControllerTest" --tests "com.hexscript.config.SecurityHeadersFilterTest"`
  - Expected: FAIL on new assertions.

- [ ] **Step 3: Implement backend exception, CORS, CSP & cleanup updates**
  - `GlobalExceptionHandler.java`: add `@ExceptionHandler` for `NoResourceFoundException` (404), `HttpRequestMethodNotSupportedException` (405), and `HttpMediaTypeNotSupportedException` (415).
  - `RoomWebSocketController.java`: split `if (ex instanceof MessageConversionException)` before `IllegalArgumentException`, log at `debug`, return `ApiErrorResponse.of(400, "BAD_REQUEST", "Malformed STOMP JSON payload")`.
  - `CorsConfig.java`: drop `implements WebMvcConfigurer`, remove `addCorsMappings`, remove unused `Order` / `CorsRegistry` / `WebMvcConfigurer` imports, set `config.setAllowCredentials(false)`.
  - `SecurityHeadersFilter.java`: add `response.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");`.
  - `RoomRestController.java`: remove unused `MatchReplayResponse`, `RoomViewProjection` imports; in `quickPlay`, pass `String name = (request != null && request.playerName() != null && !request.playerName().isBlank()) ? request.playerName().trim() : null;`.
  - `RoomViewProjection.java`, `SeatTokenChannelInterceptor.java`: remove unused imports (`PlayerMatchStatsView`, `HashSet`, `StompCommand`).
  - `GameSession.java:746`: condition the `"use Continue vs Bot"` hint on `forfeitedByDisconnect`.

- [ ] **Step 4: Run full backend test suite & commit Phase 6A**
  - Run: `.\apps\server\gradlew.bat -p apps\server test`
  - Expected: `BUILD SUCCESSFUL` (0 failures).
  - Commit: `git add apps/server && git commit -m "fix(server): close fog replay leak, cap REST body size, bound instant ticks, and harden error/rate filters"`

---

## Phase 6B — Frontend Parity, Simulator/Replay Integrity & UX Polish (`apps/web`)

### Task 4: AST Nesting Depth Parity, Fractional `INVEST` Cap Parity & Expanded Parity Corpus

**Files:**
- Modify: `apps/web/src/lib/hexscriptValidator.ts:380-845`
- Modify: `apps/web/src/lib/turnSimulator.ts:1115-1126`
- Modify: `docs/parity/hexscript-corpus.json`
- Test: `apps/web/src/lib/__tests__/hexscriptParity.test.ts`
- Test: `apps/web/src/lib/__tests__/turnSimulator.test.ts`
- Test (Java verification): `apps/server/src/test/java/com/hexscript/lang/PlanParserParityTest.java`

**Interfaces:**
- Produces:
  - `HexParser` in `hexscriptValidator.ts` enforces `depth > MAX_AST_DEPTH` (`32`) on the exact same recursive edges as `PlanParser.java`.
  - `turnSimulator.ts` uses `Math.floor(ctx.maxDeposit - (tile?.deposit ?? 0))` for `INVEST` gap.
  - `docs/parity/hexscript-corpus.json` expanded with 6 AST nesting depth boundary cases (25 total).

- [ ] **Step 1: Add failing parity corpus cases & simulator unit test**
  - Append 6 boundary cases to `docs/parity/hexscript-corpus.json`:
    1. `blocks_31_plus_assign_valid`: `"{ ".repeat(31) + "x = 1" + " }".repeat(31)` -> `valid: true`
    2. `blocks_32_plus_assign_invalid`: `"{ ".repeat(32) + "x = 1" + " }".repeat(32)` -> `valid: false`
    3. `parens_31_valid`: `"x = " + "(".repeat(31) + "1" + ")".repeat(31)` -> `valid: true`
    4. `parens_32_invalid`: `"x = " + "(".repeat(32) + "1" + ")".repeat(32)` -> `valid: false`
    5. `unary_32_invalid`: `"x = " + "-".repeat(32) + "1"` -> `valid: false`
    6. `power_32_invalid`: `"x = " + "2 ^ ".repeat(32) + "1"` -> `valid: false`
  - In `turnSimulator.test.ts`: add test verifying a tile with fractional deposit `999.7` and `maxDeposit: 1000` computes `gap = 0` and skips `invest 10` (0 budget spent), matching `GameEngine.java`.

- [ ] **Step 2: Run parity & simulator tests to verify they fail on TS (and confirm Java passes the new corpus)**
  - Run (from `apps/web`): `npx.cmd vitest run src/lib/__tests__/hexscriptParity.test.ts src/lib/__tests__/turnSimulator.test.ts --maxWorkers=2`
  - Run (Java check): `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.lang.PlanParserParityTest"`
  - Expected: Java `PlanParserParityTest` PASSES all 25 cases; TS `hexscriptParity.test.ts` and `turnSimulator.test.ts` FAIL on the new cases.

- [ ] **Step 3: Align `HexParser` depth tracking in `hexscriptValidator.ts` and `INVEST` gap in `turnSimulator.ts`**
  - In `hexscriptValidator.ts`: replace `this.depth` / `enterDepth()` / `exitDepth()` with explicit `depth: number` parameters matching `PlanParser.java` line-for-line:
    - `checkDepth(depth)` throws `Maximum nesting depth exceeded (${MAX_AST_DEPTH})` when `depth > MAX_AST_DEPTH`.
    - `parseProgram()` calls `parseStatement(0)`.
    - `parseStatement(depth)` calls `checkDepth(depth)`; passes `depth + 1` to nested statements and to `parseExpression(depth + 1)` from assignment, `log`, `if` cond, `while` cond, `invest`, `collect`, `shoot` amount, and dynamic direction expr.
    - `parseExpression(depth)` calls `checkDepth(depth)`; `parseUnary(depth)` calls `checkDepth(depth)` and recurses with `depth + 1`; `parsePower(depth)` calls `checkDepth(depth)` and recurses right-associatively with `depth + 1`; `parsePrimary(depth)` passes `depth + 1` into `(expr)`, `min`/`max`/`abs` args, and `nearby`/`canmove` direction expr.
  - In `turnSimulator.ts:1119-1121`: replace `ctx.maxDeposit - Math.trunc(tile.deposit)` with `Math.max(0, Math.floor(ctx.maxDeposit - (tile?.deposit ?? 0)))`.

- [ ] **Step 4: Re-run both TS and Java parity tests**
  - Run (from `apps/web`): `npx.cmd vitest run src/lib/__tests__/hexscriptParity.test.ts src/lib/__tests__/turnSimulator.test.ts --maxWorkers=2`
  - Run: `.\apps\server\gradlew.bat -p apps\server test --tests "com.hexscript.lang.PlanParserParityTest"`
  - Expected: PASS on both runtimes.

---

### Task 5: Live Dry-Run Seed Update, Fog Replay Guard, Strict Replay Validation & Replay Theater Polish

**Files:**
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx:274-336, 755-815`
- Modify: `apps/web/src/components/game/RoomOverlays.tsx:730-742, 822-840`
- Modify: `apps/web/src/lib/replay.ts:36-116`
- Modify: `apps/web/src/components/replay/ReplayWorkspace.tsx:115-130, 195-225, 325-340`
- Test: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`
- Test: `apps/web/src/lib/__tests__/replay.test.ts`
- Test: `apps/web/src/components/replay/__tests__/ReplayWorkspace.test.tsx`

**Interfaces:**
- Produces:
  - `PlayWorkspace`: `handleChangeSimRandomSeed(nextSeed: number)` re-runs `simulateTurnPreview` live while preview is open; skips `fetchRoomReplay` auto-save when `room.forfeitedByDisconnect && room.config.fogOfWar`.
  - `GameOverOverlay`: hides `Watch Replay` when `forfeitedByDisconnect && config.fogOfWar`; displays `"? regions"` when `ownedRegionCount === null`.
  - `isValidReplay(value)` validates `mode`, `initialTiles` bounds/deposit, `players[].displayName`, `events[].message`/`row`/`col`, and `finalPlans` plain-object string values.
  - `ReplayWorkspace`: enforces `2 * 1024 * 1024` byte cap + `reader.onerror` on file import, guards Spacebar on 0-event replays, formats `winReason` labels.

- [ ] **Step 1: Write failing frontend tests**
  - In `PlayWorkspace.test.tsx`:
    - `changingSimRandomSeedUpdatesPreviewLiveWithoutUnmountingInput`: click **Simulate**, change `Rand:` input to `42`, assert the preview panel and `Rand:` input stay mounted with value `42`.
    - `skipsReplayAutoSaveAndHidesWatchReplayOnFogDisconnectForfeit`: render `GAME_OVER` room with `forfeitedByDisconnect: true` and `config.fogOfWar: true`, assert `fetchRoomReplay` is NOT called, `Watch Replay` is NOT rendered, and fogged opponent with `ownedRegionCount: null` renders `"? regions"`.
  - In `replay.test.ts`:
    - `rejectsCraftedNonStringEventMessageFinalPlansAndOutOfBoundsTiles`: assert `isValidReplay` returns `false` for `events[0].message = {}`, `finalPlans = { "0": {} }`, `initialTiles[0].row = 99`, `mode = "INVALID"`.
  - In `ReplayWorkspace.test.tsx`:
    - `rejectsOversizedReplayJsonImport`: simulate uploading a >2 MB File and assert error status is shown without calling `saveMatchReplay`.
    - `spacebarIgnoredOnZeroEventReplayAndWinReasonFormatted`: verify `CITY_CENTER_DESTROYED` renders readable label and Spacebar on 0 events does not toggle playing.

- [ ] **Step 2: Run targeted tests to verify they fail**
  - Run (from `apps/web`): `npx.cmd vitest run src/components/game/__tests__/PlayWorkspace.test.tsx src/lib/__tests__/replay.test.ts src/components/replay/__tests__/ReplayWorkspace.test.tsx --maxWorkers=2`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement fixes across `PlayWorkspace.tsx`, `RoomOverlays.tsx`, `replay.ts`, `ReplayWorkspace.tsx`**
  - `PlayWorkspace.tsx`:
    - Skip replay auto-save when `room.forfeitedByDisconnect && room.config.fogOfWar`.
    - Extract `runSimulation(seed: number)` and wire `onChangeSimRandomSeed` to update `simRandomSeed` and re-run `runSimulation(nextSeed)` immediately whenever `activeSimulationPreview !== null`.
  - `RoomOverlays.tsx`:
    - Render `{player.ownedRegionCount !== null ? player.ownedRegionCount : "?"} regions`.
    - Hide **Watch Replay** link when `room.forfeitedByDisconnect && room.config.fogOfWar`.
  - `replay.ts`: tighten `isValidReplay` for `mode`, `initialTiles` coordinate/deposit bounds, `players[].displayName`, `events[].message`/`row`/`col`, and `finalPlans` plain object with string values.
  - `ReplayWorkspace.tsx`: reject files `> 2 * 1024 * 1024` bytes, add `reader.onerror`, guard `if (activeReplay.events.length === 0) return;` in Spacebar handler, and map `winReason` enum to readable labels (`City Center Destroyed`, `Territory Control`, `Turn Limit`, `Surrender`, `Disconnect Forfeit`).

- [ ] **Step 4: Re-run targeted tests**
  - Run (from `apps/web`): `npx.cmd vitest run src/components/game/__tests__/PlayWorkspace.test.tsx src/lib/__tests__/replay.test.ts src/components/replay/__tests__/ReplayWorkspace.test.tsx --maxWorkers=2`
  - Expected: PASS.

---

### Task 6: Walkthrough Accuracy, Room Browser Guard, Safe Site URL & HUD/Board/Puzzle/App-Shell Polish

**Files:**
- Create: `apps/web/src/lib/siteUrl.ts`
- Modify: `apps/web/src/app/layout.tsx:1-15`
- Modify: `apps/web/src/app/robots.ts:1-12`
- Modify: `apps/web/src/app/sitemap.ts:1-12`
- Modify: `apps/web/src/app/global-error.tsx`
- Modify: `apps/web/public/favicon.ico` (regenerate from `apps/web/public/logo.png`)
- Modify: `apps/web/src/components/how-to-play/WalkthroughGallery.tsx`
- Modify: `apps/web/src/components/lobby/RoomBrowser.tsx:115-124`
- Modify: `apps/web/src/components/game/PlayerHudCards.tsx`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx` (pass `territoryControlStreak` & `territoryControlPercent` to `PlayerHudCards`)
- Modify: `apps/web/src/components/game/ActionFeed.tsx:19-95`
- Modify: `apps/web/src/components/game/HexScriptCheatSheet.tsx:25-32`
- Modify: `apps/web/src/components/game/HexBoard.tsx:1100-1115, 1300-1320`
- Modify: `apps/web/src/components/puzzles/PuzzleWorkspace.tsx:815-835`
- Modify: `apps/web/src/lib/storage.ts:145-160, 385-395`
- Test: `apps/web/src/lib/__tests__/siteUrl.test.ts` (create)
- Test: `apps/web/src/components/lobby/__tests__/RoomBrowser.test.tsx`
- Test: `apps/web/src/app/how-to-play/__tests__/page.test.tsx`
- Test: `apps/web/src/components/game/__tests__/PlayerHudCards.test.tsx` (or `PlayWorkspace.test.tsx`)

**Interfaces:**
- Produces:
  - `resolveSiteUrl(raw?: string): URL` and `resolveSiteOrigin(raw?: string): string` in `apps/web/src/lib/siteUrl.ts`.
  - `PlayerHudCardsProps`: optional `territoryControlStreak?: number[]` and `territoryControlPercent?: number`.

- [ ] **Step 1: Write failing tests**
  - Create `siteUrl.test.ts`: test valid URL, trailing slash trimming, blank string, and malformed value (`"not-a-url"`) falling back cleanly to `https://hexscript.vercel.app`.
  - In `RoomBrowser.test.tsx`: assert a `ONE_PLAYER_BOT` room with `allowSpectators: false` does NOT render an enabled Spectate button.
  - In `how-to-play/__tests__/page.test.tsx`: assert Step 02 displays real presets (`Quick Duel`, `Gold Rush Frontier`, `2 rounds`), Step 03 code snippet contains NO `;` character and passes `validateHexScript()`, and Watchtower mentions `Radius 3` (not `+1 vision`).
  - In `PlayerHudCards` / `PlayWorkspace` test: assert `territoryControlStreak: [1, 0]` with `territoryControlPercent: 65` displays a `Control 1/2` alert badge on Seat 0.

- [ ] **Step 2: Run targeted tests to verify they fail**
  - Run (from `apps/web`): `npx.cmd vitest run src/lib/__tests__/siteUrl.test.ts src/components/lobby/__tests__/RoomBrowser.test.tsx src/app/how-to-play/__tests__/page.test.tsx --maxWorkers=2`
  - Expected: FAIL on new tests.

- [ ] **Step 3: Implement all Task 6 updates**
  - Create `apps/web/src/lib/siteUrl.ts` and wire into `layout.tsx`, `robots.ts`, and `sitemap.ts`.
  - Update `WalkthroughGallery.tsx`: remove `;` from Step 03 snippet, sync Step 02 presets (`Quick Duel 8×8`, `Standard 20×15`, `Gold Rush Frontier 14×14`, `Mega Map 28×22`), update Territory Control to `65% · 2 rounds`, and update Watchtower labels to `Radius 3` / `R3 VIS`.
  - Update `RoomBrowser.tsx`: respect `room.allowSpectators` on `ONE_PLAYER_BOT` rooms.
  - Update `PlayerHudCards.tsx` & `PlayWorkspace.tsx`: display Territory Control streak badge (`Control ${streak}/2`) when `territoryControlPercent > 0 && streak > 0`.
  - Update `PuzzleWorkspace.tsx`: pass both `crewDeposit` and `centerDeposit` (derived from `centerTile`) to `viewerTelemetry`.
  - Update `ActionFeed.tsx`: copy `filteredEvents`, show transient `"Copied"` state, add `"LOG"` entry in `EVENT_TYPE_STYLES`.
  - Update `HexScriptCheatSheet.tsx`: guard `"Shoot Adjacent"` with `if ((nearby up / 100) == 1) then shoot up 100 else done`.
  - Update `HexBoard.tsx`: pass `style={{ animationDuration: `${vfxDurationMs}ms` }}` to inner `RELOCATE` polygon; use `zoom > 1 ? "touch-none" : "touch-pan-y"` on board container.
  - Update `global-error.tsx`: import `./globals.css`, add dark fallback inline styles on `<body>`, and replace `<Link href="/">` with `<a href="/">`.
  - Move `ROOM_DRAFT_PREFIX` constant above its first usage in `storage.ts`.
  - Regenerate `apps/web/public/favicon.ico` from `apps/web/public/logo.png` (16×16 + 32×32 PNG-embedded ICO via Node/PowerShell script).

- [ ] **Step 4: Run full frontend quality gate & commit Phase 6B**
  - Run (from `apps/web`):
    - `npx.cmd eslint . --max-warnings=0`
    - `npx.cmd tsc --noEmit`
    - `npx.cmd vitest run --maxWorkers=2`
    - `npm.cmd run build`
  - Expected: All 4 commands exit `0` with 0 warnings/failures.
  - Commit: `git add apps/web docs/parity/hexscript-corpus.json && git commit -m "fix(web): align AST depth/invest parity, fix live sim seed, harden replay/walkthrough, and polish UX"`

---

## Phase 6C — Docker, CI/CD, Dependabot, Deployment Docs & Repo Hygiene

### Task 7: `NEXT_PUBLIC_SITE_URL` Wiring, Backend Dockerfile Optimization, CI/Dependabot & Docs/License

**Files:**
- Modify: `apps/web/.env.example`
- Modify: `apps/web/Dockerfile`
- Modify: `docker-compose.yml`
- Modify: `apps/server/Dockerfile`
- Modify: `apps/server/.dockerignore`
- Modify: `.github/dependabot.yml`
- Modify: `.github/workflows/ci.yml`
- Modify: `docs/deployment.md`
- Modify: `docs/language-spec.md`
- Modify: `docs/architecture.md`
- Create: `LICENSE`

- [ ] **Step 1: Wire `NEXT_PUBLIC_SITE_URL` across `.env.example`, `apps/web/Dockerfile`, and `docker-compose.yml`**
  - Add `NEXT_PUBLIC_SITE_URL=http://localhost:3000` to `apps/web/.env.example`.
  - Add `ARG NEXT_PUBLIC_SITE_URL=https://hexscript.vercel.app` and `ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL` in `apps/web/Dockerfile` builder stage.
  - Add `NEXT_PUBLIC_SITE_URL: ${NEXT_PUBLIC_SITE_URL:-http://localhost:3000}` under `web.build.args` in `docker-compose.yml`.

- [ ] **Step 2: Optimize `apps/server/Dockerfile` & align `apps/server/.dockerignore`**
  - Change `COPY src src` to `COPY src/main src/main` in `apps/server/Dockerfile`.
  - Use `COPY --from=builder --chown=root:hexscript --chmod=a-w,a+rX /app/application /app/application` and `chown root:hexscript /app/app.jsa && chmod 0444 /app/app.jsa` (with a writable temp dir for CDS training if needed, or keeping `/app` owned appropriately before locking permissions) so `lib/` is not duplicated into a second layer.
  - Add `.env`, `.env.*`, `!.env.example`, `.vscode/` to `apps/server/.dockerignore`.

- [ ] **Step 3: Expand `.github/dependabot.yml` & `.github/workflows/ci.yml`**
  - Add `docker` ecosystem entries for `/apps/server` and `/apps/web` in `.github/dependabot.yml`.
  - In `.github/workflows/ci.yml` (`docker-ci` smoke script):
    - Assert backend response includes `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`.
    - Assert frontend `Content-Security-Policy` includes `http://localhost:8080` in `connect-src`.
    - Assert backend rejects an oversized (>256 KB) `POST /api/plans/validate` body with HTTP `413`.

- [ ] **Step 4: Sync docs & add `LICENSE`**
  - `docs/deployment.md`: document `NEXT_PUBLIC_SITE_URL`, `HEXSCRIPT_MAX_REQUEST_BODY_BYTES`, and add `gcloud run services add-iam-policy-binding hexscript-server --region=asia-southeast1 --member="allUsers" --role="roles/run.invoker"` to the Cloud Run deployment steps.
  - `docs/language-spec.md`: document `collect <expr>` draining a tile to `0` forfeiting ownership and draining your own City Center to `0` causing immediate self-defeat.
  - `docs/architecture.md`: document `RequestBodySizeLimitFilter` (`413`), `GlobalExceptionHandler` (`404`/`405`/`415`/`500`), and iterative chain AST nodes (`BinaryChainExpr`, `CompareChainExpr`, `LogicalChainExpr`).
  - Create root `LICENSE` (MIT).

- [ ] **Step 5: Final end-to-end verification, commit & push**
  - Run full backend suite: `.\apps\server\gradlew.bat -p apps\server test --rerun-tasks`
  - Run full frontend suite (from `apps/web`): `npx.cmd eslint . --max-warnings=0`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run --maxWorkers=2`, `npm.cmd run build`
  - Commit Phase 6C, push `main` to `origin`, and verify all 4 GitHub Actions CI jobs pass green (`gh run list` / `gh run view`).
