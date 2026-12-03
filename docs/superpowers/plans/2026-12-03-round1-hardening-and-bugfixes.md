# Round 1 — Critical Bugfix, Anti-Cheat & Security Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate all critical gameplay/frontend bugs, backend DoS/rate-limit/anti-cheat gaps, and Bot AI personality defects identified in the post-v2 audit.

**Architecture:** Fix backend security, parser safety, seat lifecycle, Fog redaction, replay deltas, and Bot AI inside `apps/server` first, then align frontend room creation, Replay Theater reconstruction, `turnSimulator`, Puzzle Engine, and mobile/Quick Play UX inside `apps/web`. All changes remain strictly Serverless / Zero-DB with backward-compatible `HexScriptReplayV1` storage.

**Tech Stack:** Java 21 / Spring Boot 4 / Gradle (`apps/server`), TypeScript / Next.js 16 / React 19 / Vitest (`apps/web`).

**Spec:** `docs/superpowers/specs/2026-12-03-post-v2-hardening-and-polish-design.md`

## Global Constraints

- Strictly Serverless / Zero-DB: no external database, Redis, or persistent server-side user storage.
- Preserve `HexScriptReplayV1` backward compatibility for replays already saved in browser `localStorage`.
- All backend commands run on Windows PowerShell 5.1 (`.\gradlew.bat test ...`); frontend commands run in `apps/web` (`npx vitest run ...`, `npm run lint`, `npx tsc --noEmit`).
- Every new/updated backend `TurnEventView` replay field must use `@JsonInclude(JsonInclude.Include.NON_NULL)` so live WebSocket ticks do not grow in payload size.
- Zero ESLint warnings, zero TypeScript errors, zero failing unit/integration tests.

## Review Focus

- Legacy `HexScriptReplayV1` JSON stored in `localStorage` without the new optional `tileDepositAfter`/`crewRowAfter` fields must still load and scrub cleanly without throwing.
- REST-only backend unit tests that create/join rooms without opening a STOMP WebSocket must not spuriously forfeit mid-test due to the new `wsConnected` join grace timer.
- Scripts hitting `MAX_SCRIPT_CHARS` (32 KB), `MAX_BINARY_CHAIN` (128), or `MAX_USER_VARIABLES` (128) must return structured syntax/eval errors rather than crashing JVM threads or leaking stack traces.
- Fog-of-War 2P matches must hide opponent `ownedRegionCount` (`null` -> `"?"`) and redact opponent event types to `"HIDDEN"` during active play, then reveal everything on `GAME_OVER`.
- All 10 Puzzle `referenceSolution` scripts must still pass within `star3MaxTurns` after enabling true Watchtower vision and Fog-safe radar, while Mission 6–10 `solutionOutline` stubs must NOT auto-pass without edits.

---

### Task 1: Backend Rate Limiting & Quick Play Race Hardening (R1.6)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/config/RateLimitFilter.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java`
- Test: `apps/server/src/test/java/com/hexscript/config/RateLimitFilterTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java`

**Interfaces:**
- Consumes: `RoomManager.evictExpiredRooms(long nowMs)`, `ApiErrorResponse`
- Produces:
  - `RateLimitFilter` rules for `POST /api/rooms/quick-play` (`8/60s`), `POST /api/rooms/{id}/resign` (`10/60s`), `DELETE /api/rooms/{id}` (`10/60s`), `GET /api/rooms/{id}/replay` (`20/60s`)
  - Structured `ApiErrorResponse` JSON body on `409 Conflict` from `GET /api/rooms/{roomId}/replay` before `GAME_OVER`
  - Race-safe `RoomManager.quickPlay(String playerName)` calling `evictExpiredRooms` first and catching `RoomJoinException | RoomNotFoundException | IllegalRoomStateException | IllegalStateException`

- [ ] **Step 1: Write failing tests for `/quick-play` rate limiting, `/replay` 409 JSON body, and `quickPlay()` race fallback**

Add tests in `RateLimitFilterTest.java` (sending 9 requests to `POST /api/rooms/quick-play` and asserting the 9th returns `429`) and `RoomManagerTest.java` (expired lobby skipped + race where candidate room is filled before join falls through to creating a new 2P room).

- [ ] **Step 2: Run targeted backend tests to verify they fail**

Run: `cd apps/server; .\gradlew.bat test --tests "*RateLimitFilterTest" --tests "*RoomManagerTest"`  
Expected: FAIL on missing `/quick-play` rate limit and uncaught `RoomJoinException` / expired lobby match.

- [ ] **Step 3: Implement rate limit rules, structured `/replay` 409 error, and `quickPlay()` fixes**

Update `RateLimitFilter.matchRule()`, `RoomRestController.getRoomReplay()`, and `RoomManager.quickPlay()`.

- [ ] **Step 4: Re-run targeted backend tests to verify pass**

Run: `cd apps/server; .\gradlew.bat test --tests "*RateLimitFilterTest" --tests "*RoomManagerTest" --tests "*RoomRestControllerTest"`  
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/server/src/main/java/com/hexscript/config/RateLimitFilter.java apps/server/src/main/java/com/hexscript/room/RoomManager.java apps/server/src/main/java/com/hexscript/api/RoomRestController.java apps/server/src/test/java/com/hexscript/config/RateLimitFilterTest.java apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java
git commit -m "fix(server): rate-limit quick-play/replay/resign and harden quickPlay races"
```

---

### Task 2: HexScript Parser DoS & Variable Cap Hardening (R1.7)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanTokenizer.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanParser.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/AssignStmt.java`
- Modify: `apps/web/src/lib/hexscriptValidator.ts`
- Test: `apps/server/src/test/java/com/hexscript/lang/PlanParserTest.java`
- Test: `apps/server/src/test/java/com/hexscript/lang/PlanExecutorTest.java`
- Test: `apps/web/src/lib/__tests__/hexscriptValidator.test.ts`

**Interfaces:**
- Produces:
  - `PlanTokenizer.MAX_SCRIPT_CHARS = 32_768`, `PlanTokenizer.MAX_TOKENS = 8_192`
  - `PlanParser.MAX_AST_NODES = 4_096`, `PlanParser.MAX_BINARY_CHAIN = 128`
  - `AssignStmt.MAX_USER_VARIABLES = 128` (throws `EvalError` on 129th distinct variable)
  - Matching `MAX_SCRIPT_CHARS = 32_768` check in `hexscriptValidator.ts`

- [ ] **Step 1: Write failing tests for chained `1+1+...` DoS, >32 KB script, and >128 variables**

Add tests in `PlanParserTest.java` (2,000 chained `+` terms rejected cleanly without `StackOverflowError`; 40 KB script rejected cleanly), `PlanExecutorTest.java` (assigning 129 unique variables throws `EvalError`), and `hexscriptValidator.test.ts` (>32 KB script emits error diagnostic).

- [ ] **Step 2: Run targeted tests to verify they fail**

Run: `cd apps/server; .\gradlew.bat test --tests "*PlanParserTest" --tests "*PlanExecutorTest"`  
Run: `cd apps/web; npx vitest run src/lib/__tests__/hexscriptValidator.test.ts`  
Expected: FAIL.

- [ ] **Step 3: Implement script/token/AST/binary-chain limits and 128-variable cap**

Enforce `MAX_SCRIPT_CHARS` and `MAX_TOKENS` in `PlanTokenizer`, `MAX_AST_NODES` and `MAX_BINARY_CHAIN` in all binary expression loops in `PlanParser`, `MAX_USER_VARIABLES` in `AssignStmt.execute()`, and `MAX_SCRIPT_CHARS` in `hexscriptValidator.ts`.

- [ ] **Step 4: Re-run tests to verify pass**

Run: `cd apps/server; .\gradlew.bat test --tests "*PlanParserTest" --tests "*PlanExecutorTest"`  
Run: `cd apps/web; npx vitest run src/lib/__tests__/hexscriptValidator.test.ts`  
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/server/src/main/java/com/hexscript/lang/ apps/server/src/test/java/com/hexscript/lang/ apps/web/src/lib/hexscriptValidator.ts apps/web/src/lib/__tests__/hexscriptValidator.test.ts
git commit -m "fix(lang): cap script size, binary AST chain depth, and per-seat variables"
```

---

### Task 3: Zombie Human Seat Eviction & Fog-of-War Anti-Cheat Hardening (R1.8 & R1.9)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/room/PlayerSeat.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/PlayerSummaryView.java`
- Modify: `apps/web/src/types/hexscript.ts`
- Modify: `apps/web/src/components/game/PlayerHudCards.tsx`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomViewProjectionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`

**Interfaces:**
- Produces:
  - `PlayerSeat.wsConnected()` & `PlayerSeat.joinedAtEpochMs()` with initial `disconnectDeadlineEpochMs = nowMs + joinWsGraceMs` (cleared by `markSeatConnected`)
  - `RoomViewProjection`: redacted events emit `type = "HIDDEN"` and `message = "Activity detected in Fog of War."`; `PlayerSummaryView.ownedRegionCount` is nullable `Integer` (`null` when `fogOfWar && !openObserver` before `GAME_OVER`)
  - Frontend `PlayerSummaryView.ownedRegionCount: number | null` rendering `"?"` in `PlayerHudCards.tsx`

- [ ] **Step 1: Write failing tests for zombie human seat expiry and Fog redaction**

Add tests in `GameSessionTest.java` (human joined via REST without ever calling `markSeatConnected` expires after grace deadline) and `RoomViewProjectionTest.java` (redacted event has `type == "HIDDEN"`; opponent and 2P fogged spectator see `ownedRegionCount == null` mid-match and exact count on `GAME_OVER`).

- [ ] **Step 2: Run targeted backend tests to verify they fail**

Run: `cd apps/server; .\gradlew.bat test --tests "*RoomViewProjectionTest" --tests "*GameSessionTest"`  
Expected: FAIL.

- [ ] **Step 3: Implement `wsConnected` join grace deadline and Fog redaction fixes**

Update `PlayerSeat`, `GameSession`, `RoomViewProjection`, `PlayerSummaryView`, `apps/web/src/types/hexscript.ts`, and `PlayerHudCards.tsx`. Ensure any existing REST-only tests that advance past 60s without WS explicitly connect seats where appropriate.

- [ ] **Step 4: Run full backend test suite + frontend typecheck/tests**

Run: `cd apps/server; .\gradlew.bat test`  
Run: `cd apps/web; npx tsc --noEmit; npm test`  
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/server/src/ apps/web/src/types/hexscript.ts apps/web/src/components/game/PlayerHudCards.tsx
git commit -m "fix(security): evict zombie human seats and close Fog-of-War info leaks"
```

---

### Task 4: Bot AI Personalities & Adaptive Swap Fixes (R1.10)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/bot/BotPlanLibrary.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Test: `apps/server/src/test/java/com/hexscript/bot/BotPlanLibraryTest.java`

**Interfaces:**
- Produces:
  - `BotPlanLibrary.buildPersonalitySource(BotPersonality, BotDifficulty)` parameterizing all 5 personalities (`BALANCED`, `RUSHER`, `ECONOMIST`, `FORTRESS`, `HUNTER`) with `while (steps < maxSteps)` loops (`2/4/6/8` steps by difficulty), `if (owner == 1) { relocate }` guards, and `digits` clamped `<= 6` before `10 ^ digits`.

- [ ] **Step 1: Write failing tests for all 5 personalities × 4 difficulties**

Add tests in `BotPlanLibraryTest.java` compiling and running every `(BotPersonality, BotDifficulty)` combination in `GameEngine` — asserting 0 `SCRIPT_ERROR`s on neutral tiles and extreme deposit tiles (`>= 1_000_000_000`), and asserting `HARD`/`EXPERT` non-`BALANCED` bots execute multiple actions per turn instead of stalling at 1.

- [ ] **Step 2: Run `BotPlanLibraryTest` to verify it fails**

Run: `cd apps/server; .\gradlew.bat test --tests "*BotPlanLibraryTest"`  
Expected: FAIL on `relocate` failure, single-step non-`BALANCED` personalities, and `10 ^ digits` overflow.

- [ ] **Step 3: Upgrade all 5 personalities in `BotPlanLibrary.java`**

Implement difficulty-scaled `while` loops, `owner == 1` guard before `relocate`, clamped `digits <= 6`, and terrain-aware `FORTRESS`/`HUNTER` heuristics.

- [ ] **Step 4: Re-run `BotPlanLibraryTest` and full backend tests**

Run: `cd apps/server; .\gradlew.bat test --tests "*BotPlanLibraryTest"`  
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/server/src/main/java/com/hexscript/bot/BotPlanLibrary.java apps/server/src/main/java/com/hexscript/room/GameSession.java apps/server/src/test/java/com/hexscript/bot/BotPlanLibraryTest.java
git commit -m "fix(bot): scale all bot personalities by difficulty and guard relocate/overflow"
```

---

### Task 5: Replay Event Deltas & Faithful Replay Theater Reconstruction (R1.2)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/api/TurnEventView.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/web/src/types/hexscript.ts`
- Modify: `apps/web/src/lib/replay.ts`
- Modify: `apps/web/src/components/replay/ReplayWorkspace.tsx`
- Test: `apps/server/src/test/java/com/hexscript/room/MatchReplayTest.java`
- Test: `apps/web/src/lib/__tests__/replay.test.ts`

**Interfaces:**
- Produces:
  - Optional `@JsonInclude(NON_NULL)` replay fields on `TurnEventView`: `tileDepositAfter`, `tileOwnerAfter`, `tileTypeAfter`, `crewRowAfter`, `crewColAfter`, `centerRowAfter`, `centerColAfter`, `ruinClaimed`
  - `buildReplayFrameAtCursor(replay: HexScriptReplayV1, cursor: number): { tiles: TileView[]; players: PlayerSummaryView[] }` exported from `apps/web/src/lib/replay.ts`
  - Hydration-safe `ReplayWorkspace.tsx` with Play-from-end auto-reset, delete cursor reset, playback speed (`X1`/`X2`/`X4`), and range scrubber

- [ ] **Step 1: Write failing backend & frontend tests for replay event metadata and frame reconstruction**

Add backend test asserting `GET /api/rooms/{id}/replay` populates post-action tile/crew metadata on `MOVE`, `INVEST`, `COLLECT`, `SHOOT`, `RELOCATE`. Add frontend unit tests in `replay.test.ts` testing `buildReplayFrameAtCursor` across all action types plus legacy replays without the new fields.

- [ ] **Step 2: Run targeted tests to verify they fail**

Run: `cd apps/server; .\gradlew.bat test --tests "*MatchReplayTest"`  
Run: `cd apps/web; npx vitest run src/lib/__tests__/replay.test.ts`  
Expected: FAIL.

- [ ] **Step 3: Implement backend replay delta recording and frontend `buildReplayFrameAtCursor` + `ReplayWorkspace` fixes**

Record post-action tile/crew/center/ruin fields in `GameSession`, export `buildReplayFrameAtCursor` in `replay.ts`, and update `ReplayWorkspace.tsx` to load history/hash in `useEffect`, pass reconstructed `players` to `HexBoard`, reset `cursor` to `0` on Play-at-end and on delete, and add speed selector + scrubber.

- [ ] **Step 4: Re-run backend & frontend tests**

Run: `cd apps/server; .\gradlew.bat test --tests "*MatchReplayTest"`  
Run: `cd apps/web; npx vitest run src/lib/__tests__/replay.test.ts`  
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/server/src/main/java/com/hexscript/api/TurnEventView.java apps/server/src/main/java/com/hexscript/room/GameSession.java apps/server/src/test/java/com/hexscript/room/MatchReplayTest.java apps/web/src/types/hexscript.ts apps/web/src/lib/replay.ts apps/web/src/components/replay/ReplayWorkspace.tsx apps/web/src/lib/__tests__/replay.test.ts
git commit -m "fix(replay): record post-action deltas and faithfully reconstruct board/crew"
```

---

### Task 6: 2P Fog Default, `turnSimulator` Obstacle Parity, Mobile Bar & Quick Play Errors (R1.1, R1.3, R1.5)

**Files:**
- Modify: `apps/web/src/components/lobby/CreateRoomForm.tsx`
- Modify: `apps/web/src/components/lobby/LobbyClient.tsx`
- Modify: `apps/web/src/lib/turnSimulator.ts`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Test: `apps/web/src/lib/__tests__/turnSimulator.test.ts`
- Test: `apps/web/src/components/lobby/__tests__/LobbyClient.test.tsx`

**Interfaces:**
- Produces:
  - `CreateRoomForm` sends `fogOfWar: true` for `TWO_PLAYER_ONLINE`
  - `SimulatorContext.fogOfWar: boolean` gating `OBSTACLE` ray-blocking independently from `fogSafePreview`
  - `PlayWorkspace` mobile sticky action bar `disabled={!canSubmitPlan}`
  - `LobbyClient.handleQuickPlay` displays API errors in the lobby error banner

- [ ] **Step 1: Write failing tests for `turnSimulator` obstacle rays (`fogOfWar: false` vs `true`) and Lobby Quick Play error + 2P `fogOfWar: true`**

Add tests in `turnSimulator.test.ts` and `LobbyClient.test.tsx`.

- [ ] **Step 2: Run targeted frontend tests to verify they fail**

Run: `cd apps/web; npx vitest run src/lib/__tests__/turnSimulator.test.ts src/components/lobby/__tests__/LobbyClient.test.tsx`  
Expected: FAIL.

- [ ] **Step 3: Apply fixes in `CreateRoomForm.tsx`, `turnSimulator.ts`, `PlayWorkspace.tsx`, and `LobbyClient.tsx`**

Update all four files per spec R1.1, R1.3, R1.5.

- [ ] **Step 4: Re-run tests and typecheck**

Run: `cd apps/web; npx vitest run src/lib/__tests__/turnSimulator.test.ts src/components/lobby/__tests__/LobbyClient.test.tsx; npx tsc --noEmit`  
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/components/lobby/CreateRoomForm.tsx apps/web/src/components/lobby/LobbyClient.tsx apps/web/src/lib/turnSimulator.ts apps/web/src/components/game/PlayWorkspace.tsx apps/web/src/lib/__tests__/turnSimulator.test.ts apps/web/src/components/lobby/__tests__/LobbyClient.test.tsx
git commit -m "fix(web): enable 2P fog default, align simulator obstacle rays, and fix mobile/quick-play UX"
```

---

### Task 7: Puzzle Engine Watchtower Vision, Fog Parity, Mission 6–10 Stubs & 3-Star Criteria (R1.4)

**Files:**
- Modify: `apps/web/src/lib/puzzleEngine.ts`
- Modify: `apps/web/src/lib/puzzles.ts`
- Modify: `apps/web/src/components/puzzles/PuzzleWorkspace.tsx`
- Test: `apps/web/src/lib/__tests__/puzzleEngine.test.ts`

**Interfaces:**
- Produces:
  - `PuzzleMission.star3MaxTurns: number` and `PuzzleMission.referenceSolution: string`
  - `computeVisionSet` expanding radius-3 hex vision around owned `WATCHTOWER` tiles
  - `savePuzzleCompletion(missionId, turnsUsed, parTurns, star3MaxTurns)`
  - `PuzzleWorkspace` gating Run/Step/Submit on `severity !== "warning"`

- [ ] **Step 1: Write failing tests in `puzzleEngine.test.ts`**

Add tests verifying:
1. Claiming a `WATCHTOWER` in Mission 9 reveals tiles at hex distance 3.
2. Fog missions do not pierce Fog/Obstacles with `opponent`/`nearby`.
3. All 10 `referenceSolution` scripts pass within `star3MaxTurns`.
4. Starter `solutionOutline` scripts for Missions 6–10 do NOT auto-pass.
5. `savePuzzleCompletion` awards 3 stars for `<= star3MaxTurns`, 2 stars for `<= parTurns`, 1 star otherwise.

- [ ] **Step 2: Run `puzzleEngine.test.ts` to verify it fails**

Run: `cd apps/web; npx vitest run src/lib/__tests__/puzzleEngine.test.ts`  
Expected: FAIL.

- [ ] **Step 3: Implement Watchtower vision, Fog parity, Mission 6–10 `# TODO` stubs, `star3MaxTurns`, and warning-only Run allowance**

Update `puzzleEngine.ts`, `puzzles.ts` (including Mission 3 hint correction), and `PuzzleWorkspace.tsx`. Update stale `"5 curated missions"` labels in `puzzleEngine.test.ts`.

- [ ] **Step 4: Run full verification for Round 1**

Run: `cd apps/server; .\gradlew.bat test`  
Run: `cd apps/web; npm run lint; npx tsc --noEmit; npm test`  
Expected: 0 errors, 0 warnings, all tests PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/puzzleEngine.ts apps/web/src/lib/puzzles.ts apps/web/src/components/puzzles/PuzzleWorkspace.tsx apps/web/src/lib/__tests__/puzzleEngine.test.ts
git commit -m "fix(puzzles): add Watchtower vision, Fog parity, starter stubs, and aligned 3-star ratings"
```
