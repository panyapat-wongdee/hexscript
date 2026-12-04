# HexScript Round 5: Engine Safety, Security Hardening, Replay Integrity & Product Polish — Design Specification

**Date:** 2026-12-04  
**Baseline Commit:** `6889cd2`  
**Scope:** Full-stack remediation of every Critical (1), High (8), Medium (15), and Low/Polish (10) finding from the post-Round-4 deep audit, including replacing legacy `/how-to-play` prototype screenshots with interactive HexScript UI walkthrough cards/diagrams.  
**Architecture Constraint:** Strictly Serverless / Zero-DB (in-memory Java 25 / Spring Boot 4 backend + Next.js 16 / React 19 TypeScript frontend), implemented natively on `main`.

---

## 1. Global Constraints

- **Backend:** Java 25 LTS, Spring Boot 4, Gradle 9.9.2 (`.\apps\server\gradlew.bat -p apps\server test`, 0 failures).
- **Frontend:** Node 24, Next.js 16 (App Router, `output: "standalone"`), React 19, TypeScript, Vitest (`npx.cmd vitest run --maxWorkers=2`), ESLint 9 (`npx.cmd eslint . --max-warnings=0`).
- **Zero-DB:** No database, Redis, or external state store introduced. All room/presence/rate-limit state remains strictly bounded in-memory.
- **Locking Discipline:** `GameSession.lock` remains a strict leaf lock (never call `RoomManager`, `RoomBroadcaster`, or `WebSocketPresenceListener` while holding `GameSession.lock`).
- **Language & Corpus Parity:** Any parser, tokenizer, or executor rule change preserves 100% agreement between Java (`apps/server`) and TypeScript (`apps/web`) across `docs/parity/hexscript-corpus.json`.

---

## 2. Phase 5A — Backend Engine Safety, Security, Fog-of-War, Bot AI & Lifecycle (`apps/server`)

### 2.1 Critical: Stack-Safe Expression Chains, Empty-Block Metering & Scheduler Fault Isolation

1. **Iterative Flattening of Binary/Compare/Logical Chains (`PlanParser.java`, `BinaryExpr.java`, `CompareExpr.java`, `LogicalExpr.java`)**
   - **Root Cause:** `parseOrExpr`, `parseAndExpr`, `parseEqualityExpr`, `parseRelationalExpr`, `parseAdditiveExpr`, and `parseTerm` loop up to `MAX_BINARY_CHAIN = 128` without incrementing `depth`, while `(` in `parsePrimary` resets `chain = 0` and only increments `depth + 1`. A valid 8 KB script with 31 nested parenthesized 128-chains creates a 3,968-deep left-leaning AST spine that overflows the production `-Xss256k` thread stack.
   - **Design:**
     - Refactor `BinaryExpr`, `CompareExpr`, and `LogicalExpr` (or introduce compact chain nodes `BinaryChainExpr`, `CompareChainExpr`, `LogicalChainExpr`) to store a flat `Expr initial` + `List<OpOperand>` (`Operator op`, `Expr right`) for left-associative chains parsed by each `while` loop, evaluating sequentially in a `for` loop instead of left-recursing `left.eval(...)`.
     - Preserve exact left-to-right evaluation, short-circuiting (`&&`/`||` stop immediately without evaluating remaining operands), 32-bit overflow checks (`addExact`/`subtractExact`/`multiplyExact`), and `ctx.recordExprEval()` per operation.
     - Keep `MAX_AST_DEPTH = 32` and `MAX_BINARY_CHAIN = 128` unchanged so valid flat chains remain accepted and Java↔TS corpus parity holds, while runtime Java call stack depth drops from `O(MAX_AST_DEPTH * MAX_BINARY_CHAIN)` (~3,968 frames) to `O(MAX_AST_DEPTH)` (~64 frames).
2. **Empty `BlockStmt` Metering (`PlanExecutor.java`)**
   - In `PlanExecutor.nextAction()`, before skipping an empty `BlockStmt` (`nested.statements().isEmpty()`), check and increment `stepsEvaluatedThisTurn` and `totalStatementsThisTurn` (calling `finishAtStepLimit()` if exceeded) so `while (1) { {} {} ... }` cannot bypass statement metering.
3. **Defense-in-Depth `StackOverflowError` Containment (`PlanExecutor.java`, `TurnScheduler.java`)**
   - In `PlanExecutor.nextAction()`, catch `StackOverflowError` alongside `ArithmeticException | EvalError` and record a clean seat `runtimeError` (`"Expression evaluation stack limit exceeded"`), clearing the executor stack and marking `finished = true`.
   - In `TurnScheduler.tick()`, catch `RuntimeException | StackOverflowError` in both the presence loop and execution loop so a fault in one room can never terminate `ScheduledThreadPoolExecutor`'s repeating future for other rooms.

### 2.2 High & Medium: Fog-of-War, Spectator Access Control & Event Privacy

1. **Fix 1P-vs-Bot `allowSpectators` Override (`CreateRoomRequest.java`, `GameSession.java`)**
   - In `CreateRoomRequest.resolvedAllowSpectators()`:
     ```java
     if (allowSpectators != null) {
         return allowSpectators;
     }
     return resolvedMode() == GameMode.ONE_PLAYER_BOT && !Boolean.TRUE.equals(resolvedConfig().fogOfWar());
     ```
   - In `GameSession` constructor: honor the resolved `allowSpectators` boolean directly (`this.allowSpectators = allowSpectators;`). Update any 1P non-fog internal helper that expects default `true` to pass `!Boolean.TRUE.equals(config.fogOfWar())`.
   - In `GameSession.convertToBot()` and `GameSession.continueVsBot()`: only set `this.allowSpectators = true` when `!Boolean.TRUE.equals(config.fogOfWar())`; when `fogOfWar` is enabled, preserve the room's existing `allowSpectators` setting (`false` for Quick Play / private Fog rooms).
2. **Keep Fog-of-War Masked on Disconnect-Forfeit Until Match Truly Ends (`RoomViewProjection.java`, `GameSession.java`)**
   - When `phase == TurnPhase.GAME_OVER && forfeitedByDisconnect && Boolean.TRUE.equals(config.fogOfWar())`:
     - Do **not** set `openObserver = true` for player seats (spectators are already blocked unless explicitly opted in).
     - Do **not** populate `revealedPlans` (`revealedPlans = null`).
   - Once the player either clicks `Continue vs Bot` (which clears `forfeitedByDisconnect = false` and resumes the match) and finishes that match naturally, or if the match ends via normal defeat/surrender/turn-limit/territory-control, `forfeitedByDisconnect` is `false` so full board and `revealedPlans` reveal normally.
3. **Immutable Record-Time Event Visibility for Fog-of-War (`GameSession.java`, `RoomViewProjection.java`)**
   - Extend `GameSession.SequencedEvent` with `boolean[] visibleToSeatsAtRecord` (length 2, nullable when `!fogOfWar` or `!event.positionSensitive()`).
   - Inside `GameSession.recordEventLocked(TurnEvent event)`, when `Boolean.TRUE.equals(engine.config().fogOfWar()) && event.positionSensitive() && event.row() != null && event.col() != null`: compute each seat's current vision via `RoomViewProjection.computeVisionSet(engine, seat)` and store whether `(event.row(), event.col())` was visible to seat `0` and seat `1` at the moment the event occurred.
   - In `RoomViewProjection.projectEvent()`, check `!sequenced.wasVisibleAtRecord(viewerSeat)` instead of live `vision` so later scouting never retroactively un-redacts historical fog events.
4. **Private Skipped `collect` Events (`GameEngine.java`)**
   - Change `executeCollect()` skipped event (`deposit < amount`) from `TurnEvent.locatedEvent(...)` to `TurnEvent.locatedPrivateEvent(...)`, matching `executeInvest`, `executeShoot`, and `executeRelocate`.
5. **Mark Resigned Player Defeated (`GameSession.java`)**
   - In `GameSession.resign()`, call `engine.player(callerSeat).markDefeated()` so final `RoomViewResponse` and `MatchReplayResponse` consistently report `defeated: true` for the resigned seat.

### 2.3 High & Medium: HTTP Path Normalization, STOMP Frame Rate Limit & Presence Cleanup

1. **Normalize Request URIs in HTTP Filters (`RequestPathNormalizer.java`, `RateLimitFilter.java`, `SecurityHeadersFilter.java`)**
   - Create `com.hexscript.config.RequestPathNormalizer` with a static `normalizePath(HttpServletRequest request)` method using Spring's `RequestPath.parse(request.getRequestURI(), request.getContextPath()).pathWithinApplication()` to strip RFC 3986 matrix parameters (`;key=val`) from every segment and produce a canonical `/`-joined path.
   - Use `RequestPathNormalizer.normalizePath(request)` in both `RateLimitFilter.doFilterInternal()` (before `matchRule`) and `SecurityHeadersFilter.doFilterInternal()` (for `/api/` `Cache-Control: no-store` detection).
2. **Pre-Deserialization STOMP `SEND` Rate Limit (`SeatTokenChannelInterceptor.java`)**
   - Add a bounded per-token STOMP `SEND` rate limit (`60` frames per `10_000L` ms, capped at `4_096` tracked principals with stale eviction) inside `authorizeSend()` so malformed JSON frames cannot bypass `RoomWebSocketController.enforceStompRateLimit()` and flood `/user/queue/errors`.
3. **Presence Baseline Cleanup & Tombstone Cap (`WebSocketPresenceListener.java`)**
   - In `onSessionDisconnect()`, whenever a token's last active WebSocket session disconnects (including spectators), invoke `broadcaster.clearPrincipalBaseline(principal.seatToken())` outside `presenceLock` so a spectator reconnecting within the 10s grace window receives a fresh `SNAPSHOT` instead of a stale-base `DELTA`.
   - Cap `disconnectedTombstones` at `4_096` entries; when at capacity, evict expired entries first and, if still full, drop the oldest entries so rapid unauthenticated disconnects cannot grow memory unbounded within the 60s window.

### 2.4 Medium & Low: Bot AI, Room Lifecycle & Engine Edge Cases

1. **Bot Personality Economy & Relocate Fixes (`BotPlanLibrary.java`, `GameEngine.java`)**
   - Add `collect` harvesting branches to `RUSHER`, `ECONOMIST`, `FORTRESS`, and `HUNTER` templates in `BotPlanLibrary.java` (e.g., when standing on an owned non-center tile with surplus deposit and low budget, or harvesting compound interest on Gold Veins / owned tiles while preserving City Center safety).
   - Guard `relocate` in `RUSHER` and `HUNTER` with `(currow != centerrow || curcol != centercol)` so bots never waste `10` budget on a same-tile relocate (while `GameEngine.executeRelocate()` retains the canonical `5 * distance + 10` spec formula).
2. **Atomic Quick Play Matchmaking (`RoomManager.java`, `GameSession.java`)**
   - Synchronize `quickPlay()` scan-and-create under `roomCreationLock` and pass a `boolean quickPlayLobby` flag into room creation (setting `quickPlayLobby = true` before inserting into `sessions`) so concurrent Quick Play requests deterministically pair into a single room instead of creating two stranded lobbies.
3. **Evict Expired Lobbies on `joinRoom()` (`RoomManager.java`)**
   - Inside `RoomManager.joinRoom()`'s `sessions.computeIfPresent()`, check `session.isEvictable(nowMs, idleTtlMs, finishedTtlMs)`. If evictable, remove its tokens, return `null`, record it for room-closed broadcast/broadcaster cleanup outside the map update, and throw `RoomNotFoundException`.
4. **Bound Unattended Auto-Play Activity Refresh (`GameSession.java`)**
   - Track `autoPlayAutoSteps` (reset to `0` on any explicit human REST/STOMP interaction: submit plan, execute turn, toggle auto-play, rematch, emote).
   - Refresh `ownerLastActivityEpochMs` during Auto-Play ticks **only** when Seat 0 (or the sole human in 1P mode) has Auto-Play enabled **and** either `config.maxTurns() > 0` or `autoPlayAutoSteps < 50`. This prevents `maxTurns = 0` stalemate slot pinning and prevents Seat 1 Auto-Play from overriding Seat 0's idle eviction.
5. **Dynamic `Territory.ownedCounts` & Exact `executeInvest` Gap (`Territory.java`, `GameEngine.java`)**
   - In `Territory.java`, grow `ownedCounts` dynamically if `seat >= ownedCounts.length` (starting at length 4).
   - In `GameEngine.executeInvest()`, compute `int gap = Math.max(0, (int) Math.floor(config.maxDeposit() - region.deposit()))` so fractional deposits near `maxDeposit` never charge `1` budget for `< 1.0` gain.

---

## 3. Phase 5B — Frontend Replay, Parity, UX, Interactive Walkthrough & App Shell (`apps/web`)

### 3.1 High: Auto-Save Replay Auth & Rematch Key Lifecycle

- **`PlayWorkspace.tsx`:**
  - Pass `seatToken={activeToken}` from `PlayWorkspace` into `RoomContent`.
  - In `RoomContent`'s `GAME_OVER` auto-save effect, call `fetchRoomReplay(room.roomId, undefined, seatToken)`.
  - Reset `savedReplayKeyRef.current = null` and `setGameOverDismissedKey(null)` whenever `room.phase !== "GAME_OVER"`, and include `room.stateSeq` (or a monotonic game-over epoch ref incremented on `non-GAME_OVER -> GAME_OVER` transition) in `currentGameOverKey` so rematches ending on the same `realTurn` and `winnerSeat` always save replays and show the Game Over overlay.

### 3.2 High & Medium: Replay Validation, Compound Interest & Playback Fixes

- **`apps/web/src/lib/replay.ts`:**
  - Harden `isValidReplay(value)` with strict structural and numeric bounds:
    - `Number.isInteger(r.config.rows) && r.config.rows >= 1 && r.config.rows <= GAME_CONFIG_LIMITS.maxGridSize` (30)
    - `Number.isInteger(r.config.cols) && r.config.cols >= 1 && r.config.cols <= GAME_CONFIG_LIMITS.maxGridSize` (30)
    - `r.winnerSeat === null || (typeof r.winnerSeat === "number" && Number.isInteger(r.winnerSeat) && r.winnerSeat >= 0)`
    - `r.players.length <= 8`, `r.initialTiles.length <= r.config.rows * r.config.cols`, `r.events.length <= 25_000`
    - Validate every element of `r.players`, `r.initialTiles`, and `r.events` is a non-null plain object with valid primitive field types (`event.type` string, `event.turn`/`event.seatIndex` finite numbers, etc.).
  - In `buildReplayFrameAtCursor(replay, cursor)`:
    - Maintain an internal floating-point `depositMap` alongside `tileMap`.
    - On `ev.type === "TURN_START"` when `ev.seatIndex >= 0 && ev.turn >= 1`, apply compound interest via `computeInterestRate(exactDeposit, replay.config.interestPct, ev.turn, terrain === "GOLD_VEIN")` to every owned tile belonging to `ev.seatIndex`, capped at `replay.config.maxDeposit`, updating `tile.deposit = Math.trunc(nextExact)`.
    - Whenever a located event provides `ev.tileDepositAfter != null`, synchronize both `depositMap` and `tile.deposit` to `ev.tileDepositAfter`.
- **`apps/web/src/components/replay/ReplayWorkspace.tsx`:**
  - Replace `activeReplay.winnerSeat !== null` with `activeReplay.winnerSeat != null`.
  - Fix React StrictMode impure updater: in the playback `useEffect`, guard `if (cursor >= activeReplay.events.length) { setPlaying(false); return; }` and only advance `setCursor((c) => Math.min(c + 1, activeReplay.events.length))` in the timeout/interval callback; disable the Play button when `activeReplay.events.length === 0`.
  - Call `setPlaying(false)` inside the `<input type="range">` `onChange` handler.
  - Reset `setSelectedTile(null)` and `setShowFinalPlans(false)` whenever the active replay changes (switching history item, importing JSON, loading URL hash, or deleting a replay).

### 3.3 Medium & Low: Language/Config Parity, Board/Puzzle/Lobby UX & Audio Polish

1. **Java ↔ TS Parity Micro-Gaps:**
   - `hexscriptValidator.ts`: allow exactly `MAX_TOKENS = 8_192` non-EOF tokens (`tokens.length >= MAX_TOKENS` triggers on the 8,193rd non-EOF token, matching `PlanTokenizer.java:196`).
   - `turnSimulator.ts`:
     - Add expression-eval metering (`MAX_EXPR_EVALS_PER_ACTION = 500_000`, `MAX_TOTAL_TURN_EXPR_EVALS = 2_500_000`), recording on every binary/compare/logical/unary/math/identifier/sensor eval and throwing `EvalError` (`"Expression evaluation limit exceeded"`).
     - Check `iterations >= MAX_WHILE_ITERATIONS` before `segmentStatements >= ctx.maxStatementsPerTurn` in `while` loop evaluation.
     - Meter empty `BlockStmt` (`{}`) against `segmentStatements` / `totalStatements`.
   - `CreateRoomForm.tsx`: require `>= 1` (and `<input min={1}>`) for `initPlanSeconds` and `planRevSeconds` when `!unlimitedTimers`, matching `GameConfig.java`.
2. **Board, Lobby, Puzzle & Transport Fixes:**
   - `HexBoard.tsx`: pass `event` to `handlePointerUpOrCancel(event)` inside `onPointerLeave` (and clear `activePointersRef.current.clear()` + `pinchStartDistRef.current = null` whenever `event` is omitted); exclude `player.defeated` from `visibleCrews`.
   - `RoomBrowser.tsx`: change `canClose` to `savedSession.seatIndex === 0 || (room.mode === "ONE_PLAYER_BOT" && savedSession.seatIndex >= 0)`.
   - `PuzzleWorkspace.tsx`:
     - Guard global `Space`/`N` handler with `target instanceof Element && Boolean(target.closest("input, textarea, select, button, a, [role='button'], [contenteditable='true'], .monaco-editor"))` and `!event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey`.
     - Trigger victory/defeat SFX on `session.outcome` transition to `"WON"` / `"LOST"`.
     - Skip SVG VFX bursts during `handleRunInstant` (matching `PlayWorkspace`).
   - `stompClient.ts`: keep manual-reconnect suppression active across `client.deactivate()` and reset it inside `.finally(...)` right before `client.activate()`.
3. **UI & Audio Polish:**
   - `MatchHeader.tsx`: reset `confirmingResign` when `phase === "GAME_OVER" || phase === "LOBBY"`; verify `typeof navigator !== "undefined" && Boolean(navigator.clipboard?.writeText)` before setting `copied = true` (same guard in `RoomOverlays.tsx` and `TileInspector.tsx`).
   - `sound.ts`: return immediately in `playTone` / `playNoise` when `getSfxVolume() <= 0`.
   - `HexScriptEditor.tsx`: disable `Simulate` when `phase === "LOBBY" || phase === "EXECUTING"`; render `severity === "warning"` diagnostics in amber (`text-amber-300`, counted separately from red syntax errors).

### 3.4 High & Medium: Interactive `/how-to-play` Walkthrough Cards/Diagrams & App Shell Polish

1. **Interactive Visual Walkthrough (`apps/web/src/components/how-to-play/WalkthroughGallery.tsx`, `apps/web/src/app/how-to-play/page.tsx`)**
   - Delete all 8 legacy "UPBEAT Group7" prototype screenshots under `apps/web/public/howToPlay/`.
   - Build a clean, accessible client component `WalkthroughGallery.tsx` rendering **6 interactive, tabbed/steppable HexScript UI preview cards & SVG diagrams** styled directly with HexScript's real dark theme (`#070b12` board, emerald/cyan/amber/rose accents, monospace HUD):
     1. **Arena Lobby & Matchmaking:** Quick Play, 1P vs Bot (5 personalities), 2P Online, Puzzles & Replay navigation preview.
     2. **Match Rules & Fog of War:** Archetype presets (`Blitz`, `Standard`, `Fog Duel`, `Epic`), sliders, timer toggle, territory win threshold.
     3. **Monaco IDE & Dry-Run Simulator:** Live syntax diagnostics, built-in hover docs, and 1-turn preview path overlay before committing.
     4. **Tactical Hex Board & Terrain:** Mini inline SVG hex cluster illustrating City Center (crown), Crew marker, Gold Vein, Watchtower (+1 vision), Ancient Ruin, Mountain (impassable), and Fog-of-War shroud.
     5. **Live Execution & Action Feed:** Step-by-step execution ticker, budget/deposit bar, and event log entries (`MOVE`, `INVEST`, `SHOOT`, `COLLECT`).
     6. **Victory, Script Reveal & Replay:** Post-match stats summary, side-by-side revealed scripts, rematch button, and timeline scrubber.
   - Provide keyboard-accessible step selector buttons (`aria-pressed`), Previous/Next step navigation, and concise tactical callouts for each step.
   - Update `apps/web/src/app/how-to-play/__tests__/page.test.tsx` to verify the interactive walkthrough renders and switches steps cleanly with zero broken image links.
2. **Next.js App Shell, Metadata & Asset Optimization:**
   - `apps/web/src/app/play/[roomId]/page.tsx`: set `title: safeRoomId ? \`Match ${safeRoomId}\` : "Match"` (eliminating duplicate `| HexScript` suffix).
   - `apps/web/src/components/lobby/LobbyClient.tsx`: render a lightweight SSR hero + skeleton card when `!isClient` instead of returning `null`.
   - `apps/web/src/app/replay/page.tsx`: replace `<Suspense fallback={null}>` with a styled loading card.
   - `apps/web/src/app/error.tsx`: rename exported component to `RouteError`; create `apps/web/src/app/global-error.tsx` (with `<html lang="en" className="dark"><body>...</body></html>`); create `apps/web/src/app/loading.tsx` and `apps/web/src/app/play/[roomId]/loading.tsx`.
   - Optimize `apps/web/public/logo.png` (resize/compress from ~938 KB to `<= 35 KB`, 256×256 PNG).
   - Update `apps/web/src/app/layout.tsx`: add `metadataBase` (derived from `NEXT_PUBLIC_SITE_URL` or fallback `https://hexscript.vercel.app`), `openGraph.images`, `twitter.images`, `icons`, and `export const viewport: Viewport = { themeColor: "#090d14" }`.
   - Add `apps/web/src/app/manifest.ts` and `apps/web/src/app/sitemap.ts`, and link `sitemap` in `apps/web/src/app/robots.ts`.

---

## 4. Phase 5C — DevOps, Security Headers, Cloud Ops, Docs & Hygiene

1. **`apps/web/next.config.ts`:**
   - Add `poweredByHeader: false`.
   - Add `object-src 'none'` to CSP.
   - Send `Strict-Transport-Security: max-age=63072000; includeSubDomains` only when `process.env.NODE_ENV === "production"` (omitting `preload` so arbitrary subdomains are not locked into HSTS preload lists).
   - In `buildContentSecurityPolicy()`, when `!isDev && !apiOrigin && !wsOrigin`, include `http://localhost:8080` and `ws://localhost:8080` alongside `https:` and `wss:` so a local `npm run build && npm run start` without `.env.local` aligns with `env.ts` defaults; when either `NEXT_PUBLIC_API_URL` or `NEXT_PUBLIC_WS_URL` is configured (all cloud builds), `connect-src` stays strictly pinned to those origins.
2. **Docker Compose, Cloud Run & Tooling:**
   - `docker-compose.yml`: pass `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS: ${HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS:-false}`, `HEXSCRIPT_MAX_ROOMS: ${HEXSCRIPT_MAX_ROOMS:-3}`, `HEXSCRIPT_LOG_FORMAT: ${HEXSCRIPT_LOG_FORMAT:-text}`.
   - `deploy/cloudrun-service.yaml`: add `timeoutSeconds: 4` to both `startupProbe` and `livenessProbe`.
   - `.gitignore`: ignore `.env` and `.env.*` while whitelisting `!.env.example` and `!.env.local.example`.
   - `apps/web/.dockerignore`: add `*.tsbuildinfo`, `out/`, `build/`, `.vercel/`.
   - `apps/web/package.json` + `package-lock.json`: add `"engines": { "node": ">=24" }` and upgrade `@types/node` to `^24.0.0`.
   - Create `apps/server/.env.example` documenting all backend env vars with defaults, and add `.github/dependabot.yml` (Gradle, npm, GitHub Actions weekly).
3. **CI Pipeline (`/.github/workflows/ci.yml`):**
   - Tighten env-file hygiene regex to catch `.env.*` (excluding `.env.example` / `.env.local.example`).
   - Expand `docker-ci` smoke test to assert:
     - Backend `/api/health` returns `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`.
     - Frontend `/` returns `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and does **not** return `X-Powered-By`.
     - Frontend `/robots.txt`, `/sitemap.xml`, and `/manifest.webmanifest` return HTTP `200`.
4. **Docs Sync, Legacy File Cleanup & Parity Corpus Expansion:**
   - Remove the 15 dead unreferenced test-output files (`apps/server/src/tokenizerTestResult.txt` and 14 zero-byte `apps/server/src/test/AllPlanTestFiles/*ParseTestResult*.txt`).
   - Update `docs/deployment.md`: add `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS=true` under Railway, Fly.io, and reverse-proxied Docker Compose; add a complete Backend Environment Variables reference table; include `-XX:+ExitOnOutOfMemoryError` in the `JAVA_OPTS` snippet; clarify that cloud builds must set `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL`.
   - Update `docs/architecture.md`: document `isQuickPlayLobby()` isolation on Quick Play and add the 4 missing `api.ts` functions (`continueVsBot`, `resignRoom`, `quickPlay`, `fetchRoomReplay`).
   - Update `README.md`: keep doc links concise and focused on canonical references (`architecture.md`, `deployment.md`, `language-spec.md`).
   - Expand `docs/parity/hexscript-corpus.json` with:
     - Exact `8,192`-token boundary acceptance case (or dedicated parity unit test asserting exact `8,192` passes and `8,193` fails in both Java and TS),
     - Nested parenthesized binary-chain stress expression (`((((0+1+...)+1+...)...))`), ensuring both Java and TS accept and evaluate identically without stack overflow.

---

## 5. Verification Strategy

1. **Backend:** `.\apps\server\gradlew.bat -p apps\server test` — all existing + new Round 5 tests pass (0 failures).
2. **Frontend:**
   - `npx.cmd eslint . --max-warnings=0` (0 errors, 0 warnings)
   - `npx.cmd tsc --noEmit` (exit 0)
   - `npx.cmd vitest run --maxWorkers=2` (all suites green)
   - `npm.cmd run build` (clean standalone production build)
3. **CI:** Push commits to `origin/main` and verify all 4 GitHub Actions jobs (`server-ci`, `web-ci`, `repo-hygiene`, `docker-ci`) pass.
