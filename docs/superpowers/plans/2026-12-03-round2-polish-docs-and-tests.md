# Round 2 — Production Polish, Observability, Docs & Testing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve all remaining Medium/Low backend concurrency/state edge cases, elevate frontend UX/accessibility, bring all documentation/in-app guides to 100% HexScript v2 parity, harden production observability/Next.js/CI, and close critical test gaps.

**Architecture:** Cleanly sequence five independent tasks: (1) backend concurrency/state/engine polish, (2) frontend UX/accessibility/state hygiene + unused asset cleanup, (3) documentation & in-app guide parity, (4) production observability, Next.js security headers/metadata/error boundaries, Docker/Cloud Run & CI caching, and (5) expanded STOMP & frontend component test coverage.

**Tech Stack:** Java 21 / Spring Boot 4 / Gradle (`apps/server`), TypeScript / Next.js 16 / React 19 / Vitest (`apps/web`), GitHub Actions, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-03-post-v2-hardening-and-polish-design.md`

## Global Constraints

- Strictly Serverless / Zero-DB: no new database, Redis, or heavy telemetry dependencies.
- Keep all existing REST and STOMP contracts backward-compatible.
- Zero ESLint warnings, zero TypeScript errors, zero failing tests, and zero GitHub Actions CI warnings.

## Review Focus

- Moving `broadcaster.broadcastRoomClosed(...)` outside `ConcurrentHashMap.computeIfPresent` must not leave dangling room tokens or drop notifications when two eviction paths race on the same room.
- Adding `GameConfig` upper bounds and player-name sanitization must reject oversized inputs with `400 Bad Request` (`ApiErrorResponse`) without breaking any existing preset or test fixture.
- `ReplayWorkspace` JSON import must gracefully reject malformed files (`{"version":"HexScriptReplayV1"}` missing `config`/`players`) and allow re-importing the same file after fixing it (`input.value = ""`).
- `GET /api/health` returning `503` during `ServerShutdownNotifier.stop()` must not break normal startup or Docker `HEALTHCHECK` while running.
- Removing `apps/web/public/logo.png` and `apps/web/public/webmap.png` must leave zero broken image references across `apps/web/src` and `next build`.

---

### Task 1: Backend Concurrency, State Integrity & Engine Polish (R2.1)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Modify: `apps/server/src/main/java/com/hexscript/game/GameConfig.java`
- Modify: `apps/server/src/main/java/com/hexscript/game/GameEngine.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/UnaryMinusExpr.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/BinaryExpr.java`
- Modify: `apps/server/src/main/java/com/hexscript/ws/SeatTokenChannelInterceptor.java`
- Modify: `apps/server/src/main/java/com/hexscript/HexScriptApplication.java`
- Modify: `apps/web/src/types/hexscript.ts` (`GAME_CONFIG_LIMITS` upper bounds)
- Test: `apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java`
- Test: `apps/server/src/test/java/com/hexscript/game/GameEngineTest.java`
- Test: `apps/server/src/test/java/com/hexscript/lang/PlanExecutorTest.java`

**Interfaces:**
- Produces:
  - `GameSession.summaryView(long idleTtlMs, long finishedTtlMs, long nowMs)`
  - `RoomViewProjection` `winReason = "DISCONNECT_FORFEIT"` when `forfeitedByDisconnect == true`
  - `GameConfig` upper bounds (`maxDeposit <= 10_000_000`, `initBudget <= 1_000_000`, `initCenterDeposit <= 100_000`, `interestPct <= 100`, `revCost <= 100_000`, `initPlanSeconds <= 3600`, `planRevSeconds <= 3600`, `maxTurns <= 500`)
  - Name sanitization (strip control chars, trim, cap 24 chars)
  - `UnaryMinusExpr` overflow & `BinaryExpr.MOD` `% 0` both throwing `EvalError`

- [ ] **Step 1: Write failing backend tests for `"IDLE"` eviction summary, `DISCONNECT_FORFEIT`, `GameConfig` upper bounds, `UnaryMinus`/`MOD` `EvalError`, and `FORTRESS` 1-damage message**

Add targeted assertions in `RoomManagerTest.java`, `GameEngineTest.java`, and `PlanExecutorTest.java`.

- [ ] **Step 2: Run targeted backend tests to verify they fail**

Run: `cd apps/server; .\gradlew.bat test --tests "*RoomManagerTest" --tests "*GameEngineTest" --tests "*PlanExecutorTest"`  
Expected: FAIL.

- [ ] **Step 3: Implement R2.1 backend fixes**

1. Extract `broadcastRoomClosed` + `clearRoom` outside `sessions.computeIfPresent` and `roomCreationLock` in `RoomManager.java`, and broadcast `"IDLE_TIMEOUT"` in `evictIdleRooms()`.
2. Pass `nowMs` into `GameSession.summaryView(...)`; clear `activeExecutor` in `markGameOverLocked()`; reset `forfeitedSeat`, `preForfeitPhase`, `forfeitedByDisconnect`, and `lastEmoteEpochMs` in `rematch()`; switch `eventLog` to `ArrayDeque`.
3. Emit `"DISCONNECT_FORFEIT"` in `RoomViewProjection.java`.
4. Enforce `GameConfig` upper bounds (and mirror in `hexscript.ts`) + sanitize display names in `RoomRestController` / `RoomManager`.
5. Fix `FORTRESS` 1-damage log wording and `executeInvest` integer gap in `GameEngine.java`; throw `EvalError` in `UnaryMinusExpr` and `BinaryExpr.MOD`; re-validate seat token on STOMP `SUBSCRIBE`/`SEND` in `SeatTokenChannelInterceptor`; remove unused `@EnableScheduling` in `HexScriptApplication.java`.

- [ ] **Step 4: Run full backend test suite**

Run: `cd apps/server; .\gradlew.bat test`  
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/server/src/ apps/web/src/types/hexscript.ts
git commit -m "fix(server): harden concurrency, config bounds, eviction reporting, and engine edge cases"
```

---

### Task 2: Frontend UX, Accessibility, State Hygiene & Asset Cleanup (R2.2)

**Files:**
- Modify: `apps/web/src/components/game/HexBoard.tsx`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Modify: `apps/web/src/components/game/RoomOverlays.tsx`
- Modify: `apps/web/src/components/game/TileInspector.tsx`
- Modify: `apps/web/src/components/game/ActionFeed.tsx`
- Modify: `apps/web/src/components/lobby/CreateRoomForm.tsx`
- Modify: `apps/web/src/lib/countdown.ts`
- Modify: `apps/web/src/lib/api.ts`
- Modify: `apps/web/src/lib/stompClient.ts`
- Modify: `apps/web/src/lib/replay.ts`
- Modify: `apps/web/src/components/replay/ReplayWorkspace.tsx`
- Modify: `apps/web/src/stores/gameStore.ts`
- Delete: `apps/web/public/logo.png`
- Delete: `apps/web/public/webmap.png`
- Test: `apps/web/src/lib/__tests__/replay.test.ts`
- Test: `apps/web/src/lib/__tests__/countdown.test.ts`

**Interfaces:**
- Produces:
  - `getRoom(roomId, seatToken, signal?: AbortSignal)` and `validatePlan(script, signal?: AbortSignal)`
  - Strict `isValidReplay(value)` validating `config.rows/cols`, `players`, `recordedAtEpochMs` + `QuotaExceededError` retry loop in `saveMatchReplay`
  - Accessible `HexBoard` (roving `tabIndex`, `FORTRESS`/`WATCHTOWER`/`RUIN` ARIA & legend, `touch-none` pinch-zoom, Fit scroll reset)
  - `[N]` keyboard shortcut for step-forward in `PlayWorkspace` + `role="tab"`/`aria-selected` on mobile tabs

- [ ] **Step 1: Write failing tests for strict `isValidReplay`, `QuotaExceededError` retry, and `useTickNow` immediate activation**

Add tests in `replay.test.ts` (malformed `{"version":"HexScriptReplayV1"}` rejected; `QuotaExceededError` pops oldest replay and succeeds) and `countdown.test.ts` (flipping `active` from `false` to `true` updates `nowMs` immediately).

- [ ] **Step 2: Run targeted frontend tests to verify they fail**

Run: `cd apps/web; npx vitest run src/lib/__tests__/replay.test.ts src/lib/__tests__/countdown.test.ts`  
Expected: FAIL.

- [ ] **Step 3: Implement R2.2 frontend fixes and delete unused assets**

Apply all R2.2 updates across `HexBoard.tsx`, `PlayWorkspace.tsx`, `RoomOverlays.tsx`, `TileInspector.tsx`, `ActionFeed.tsx`, `CreateRoomForm.tsx`, `countdown.ts`, `api.ts`, `stompClient.ts`, `replay.ts`, `ReplayWorkspace.tsx`, `gameStore.ts`, and remove `apps/web/public/logo.png` & `apps/web/public/webmap.png`.

- [ ] **Step 4: Run lint, typecheck, and frontend tests**

Run: `cd apps/web; npm run lint; npx tsc --noEmit; npm test`  
Expected: PASS with 0 warnings.

- [ ] **Step 5: Commit**

```powershell
git add -A apps/web/
git commit -m "fix(web): improve board accessibility, replay validation, reconnect UX, and clean unused assets"
```

---

### Task 3: Documentation & In-App Guide Parity (R2.3)

**Files:**
- Modify: `README.md`
- Modify: `docs/language-spec.md`
- Modify: `docs/architecture.md`
- Modify: `docs/deployment.md`
- Modify: `apps/web/src/app/how-to-play/page.tsx`
- Modify: `apps/web/src/components/game/HexScriptCheatSheet.tsx`

- [ ] **Step 1: Update `README.md`, `docs/language-spec.md`, `docs/architecture.md`, and `docs/deployment.md`**

Bring all 4 docs to 100% parity with HexScript v2 (6 terrains, Territory Control + `realTurn >= 6` gate + Turn Limit win, unary `-`, 32 KB / 128-variable limits, 10 Puzzles with 3-star ratings, `/replay`, Quick Play, Resign, Bot Personalities, and `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS`).

- [ ] **Step 2: Update `how-to-play/page.tsx` and `HexScriptCheatSheet.tsx`**

Document `TERRITORY_CONTROL` & `TURN_LIMIT`, `log <expr>`, dynamic `move(d)`/`shoot(d, expr)`, `FORTRESS`/`WATCHTOWER`/`RUIN` rules, unary `-` precedence, and correct the Fog-of-War obstacle radar note.

- [ ] **Step 3: Verify lint, typecheck, and build**

Run: `cd apps/web; npm run lint; npx tsc --noEmit`  
Expected: PASS.

- [ ] **Step 4: Commit**

```powershell
git add README.md docs/language-spec.md docs/architecture.md docs/deployment.md apps/web/src/app/how-to-play/page.tsx apps/web/src/components/game/HexScriptCheatSheet.tsx
git commit -m "docs: align README, specs, architecture, and in-app guides with HexScript v2"
```

---

### Task 4: Observability, Next.js Security/Metadata, Docker & CI Caching (R2.4)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java`
- Modify: `apps/server/src/main/java/com/hexscript/ws/ServerShutdownNotifier.java`
- Modify: `apps/server/src/main/resources/application.properties`
- Modify: `apps/web/next.config.ts`
- Modify: `apps/web/src/app/layout.tsx`
- Modify: `apps/web/src/app/how-to-play/page.tsx`
- Modify: `apps/web/src/app/puzzles/page.tsx`
- Modify: `apps/web/src/app/replay/page.tsx`
- Create: `apps/web/src/app/error.tsx`
- Create: `apps/web/src/app/not-found.tsx`
- Create: `apps/web/src/app/robots.ts`
- Modify: `apps/web/Dockerfile`
- Modify: `apps/server/Dockerfile`
- Modify: `deploy/cloudrun-service.yaml`
- Modify: `.github/workflows/ci.yml`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`

- [ ] **Step 1: Write failing backend test for `/api/health` returning `503` during shutdown**

Add test in `RoomRestControllerTest.java` verifying `200 UP` normally (with `activeRooms`) and `503 SHUTTING_DOWN` after `ServerShutdownNotifier.stop()`.

- [ ] **Step 2: Run `RoomRestControllerTest` to verify it fails**

Run: `cd apps/server; .\gradlew.bat test --tests "*RoomRestControllerTest"`  
Expected: FAIL.

- [ ] **Step 3: Implement readiness probe, structured log config, Next.js metadata/error boundaries/security headers, and Docker/CI updates**

Update backend health endpoint + `application.properties`, add Next.js `headers()` + route metadata + `error.tsx`/`not-found.tsx`/`robots.ts`, fix `apps/web/Dockerfile` `${PORT:-3000}` and `apps/server/Dockerfile` pre-fetch, add `livenessProbe` to `deploy/cloudrun-service.yaml`, and add `/replay` smoke check + BuildKit GHA cache to `.github/workflows/ci.yml`.

- [ ] **Step 4: Run backend tests and frontend lint/typecheck/build**

Run: `cd apps/server; .\gradlew.bat test --tests "*RoomRestControllerTest"`  
Run: `cd apps/web; npm run lint; npx tsc --noEmit; npm run build`  
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/server/ apps/web/ deploy/cloudrun-service.yaml .github/workflows/ci.yml
git commit -m "chore(ops): add readiness probe, Next.js security headers/metadata, and CI caching"
```

---

### Task 5: Expanded STOMP & Frontend Component Test Coverage (R2.5)

**Files:**
- Modify: `apps/server/src/test/java/com/hexscript/ws/StompMultiRoomIntegrationTest.java`
- Modify: `apps/web/src/lib/__tests__/api.test.ts`
- Create: `apps/web/src/components/replay/__tests__/ReplayWorkspace.test.tsx`
- Create: `apps/web/src/components/lobby/__tests__/CreateRoomForm.test.tsx`

- [ ] **Step 1: Add live STOMP integration tests for Spectator Fog redaction, Rematch, and Resign**

Extend `StompMultiRoomIntegrationTest.java` with end-to-end WebSocket tests covering:
- 2P Fog spectator receiving `HIDDEN` events and `ownedRegionCount == null` until `GAME_OVER`
- `POST /resign` transitioning to `GAME_OVER` with `winReason == "SURRENDER"`
- 2P `rematch` resetting board/replay state cleanly.

- [ ] **Step 2: Add frontend unit & component tests for `api.ts`, `ReplayWorkspace.tsx`, and `CreateRoomForm.tsx`**

- `api.test.ts`: test `quickPlay` and `fetchRoomReplay` (200 & 409 error handling).
- `ReplayWorkspace.test.tsx`: test Play-from-end reset to 0, board/crew reconstruction across steps, and malformed JSON import rejection.
- `CreateRoomForm.test.tsx`: test `TWO_PLAYER_ONLINE` submitting `fogOfWar: true` and archetype switch resetting `enableTerrain`.

- [ ] **Step 3: Run full backend + frontend verification suite**

Run: `cd apps/server; .\gradlew.bat test`  
Run: `cd apps/web; npm run lint; npx tsc --noEmit; npm test; npm run build`  
Expected: 100% PASS, 0 errors, 0 warnings.

- [ ] **Step 4: Commit**

```powershell
git add apps/server/src/test/java/com/hexscript/ws/StompMultiRoomIntegrationTest.java apps/web/src/lib/__tests__/api.test.ts apps/web/src/components/replay/__tests__/ReplayWorkspace.test.tsx apps/web/src/components/lobby/__tests__/CreateRoomForm.test.tsx
git commit -m "test: add STOMP Spectator/Rematch/Resign and Replay/Lobby frontend coverage"
```
