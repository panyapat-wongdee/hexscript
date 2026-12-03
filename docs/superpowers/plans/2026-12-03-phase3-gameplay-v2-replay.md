# HexScript Phase 3 — HexScript v2, Tactical Terrain, Bot Personalities, 3-Star Puzzles & Zero-DB Replay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade HexScript to v2 (100% backward-compatible), add 3 tactical terrain types (`FORTRESS`, `WATCHTOWER`, `RUIN`) + Territory Control victory + Fog radar fairness, introduce selectable Bot Personalities with fair mid-match adaptation, expand Puzzles to 10 missions with 3-star ratings, and ship Quick-Play + Zero-DB Match Replay (`/replay`).

**Architecture:** Backend (`apps/server`) extends `lang` AST/executor, `engine` terrain/vision/victory rules, `bot` personality templates & adaptive swap logic, and `room` in-memory replay buffer (`GET /api/rooms/{roomId}/replay` at `GAME_OVER`) + `POST /api/rooms/quick-play`. Frontend (`apps/web`) mirrors HexScript v2 in `hexscriptValidator.ts` / `turnSimulator.ts` / `hexscriptLanguage.ts`, updates `HexBoard` / `CreateRoomForm` / `LobbyClient`, expands `puzzles.ts` + `presets.ts`, and adds `/replay`.

**Tech Stack:** Java 25, Spring Boot 4.2.0 (Gradle), Next.js 16, React 19, TypeScript, Vitest, JUnit 5.

**Spec:** `docs/superpowers/specs/2026-12-03-gameplay-stability-ux-v2-design.md` (Section 6)

## Global Constraints
- **100% HexScript v1 backward compatibility:** All existing v1 scripts, unit tests, presets, and puzzle solutions must continue to parse and execute identically.
- **Serverless / Zero-DB:** Match replay buffer lives in `GameSession` in-memory (capped at `2_000` events) until normal finished-room eviction; client history persists in `localStorage` (up to `20` matches, max 2 MB).
- **Exact Java ↔ TypeScript parity:** Every HexScript v2 grammar/runtime rule (`move(d)`, optional `else`, unary `-`, `terrain`, `owner`, `centerdeposit`, `ownedcount`, `log`) must match identically between Java `PlanExecutor` and TS `turnSimulator`.

## Review Focus
- **Out-of-range dynamic direction `move(0)` / `move(7)` / `shoot(-1, 50)` / `nearby(9)` / `canmove(0)`:** Must never throw; commands are 0-cost safe no-ops and queries return `0` in both Java and TS (tested in Tasks 1 & 2).
- **Private `log <expr>` leakage:** `LOG` events from Seat 0 must NEVER appear in Seat 1's view/delta, and logs beyond `10` per turn must be silently capped (tested in Task 1).
- **Territory Control fairness on Turn 5 vs Turn 6 and tie-breaking:** Must evaluate at end of full round (after Seat 1 finishes), only starting on Turn 6 (`turnNumber > 5`), requiring 2 consecutive rounds (earliest win: end of Turn 7) (tested in Task 3).
- **Adaptive Bot fog fairness & budget protection:** `HARD`/`EXPERT` bot must pay `config.revCost()`, skip swap if `budget < revCost`, never read hidden enemy state, and obey 3-turn cooldown (tested in Task 4).
- **`localStorage` quota overflow on Match History:** Saving a 21st match or exceeding 2 MB must FIFO-evict oldest replays cleanly without throwing `QuotaExceededError` (tested in Task 6).

---

### Task 1: Backend HexScript v2 (Parser, AST, Executor & Private `log`)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanLexer.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanParser.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanExecutor.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/GameContext.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/MoveStmt.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/ShootStmt.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/NearbyExpr.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/CanMoveExpr.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/IdentifierExpr.java`
- Create: `apps/server/src/main/java/com/hexscript/lang/ast/LogStmt.java`
- Modify: `apps/server/src/main/java/com/hexscript/engine/TurnEvent.java`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameEngine.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Test: `apps/server/src/test/java/com/hexscript/lang/PlanExecutorTest.java`, `apps/server/src/test/java/com/hexscript/room/RoomViewProjectionTest.java`

**Interfaces:**
- Produces:
  - Optional `else` on `if (...) then <stmt>`
  - Unary `-` expression
  - Dynamic direction forms: `move(expr)`, `shoot(expr, amountExpr)`, `nearby(expr)`, `canmove(expr)` (1..6; out-of-range = safe no-op / `0`)
  - Read-only built-ins: `terrain`, `owner`, `centerdeposit`, `ownedcount`
  - `log <expr>` emitting `TurnEvent.Type.LOG` (0 budget, capped at 10/turn, redacted for opponent)

- [ ] **Step 1: Write failing tests in `PlanExecutorTest.java` & `RoomViewProjectionTest.java`**

- `PlanExecutorTest.java`:
  - `supportsOptionalElseAndUnaryMinus`: run `"x = -5\nif (x < 0) then { x = -x }\ninvest x"`, assert `x == 5` and invest executes.
  - `supportsDynamicDirectionExpressionsAndSafeOutOfRange`: run `"d = 1\nif (canmove(d)) then move(d)\na = nearby(0)\nb = nearby(7)\nmove(0)\nshoot(-1, 50)"`, assert `move(1)` moves `UP`, `a == 0`, `b == 0`, out-of-range commands cost 0 budget and do not throw.
  - `readsTerrainOwnerCenterDepositOwnedCount`: assert `terrain`, `owner`, `centerdeposit`, `ownedcount` return expected integers.
  - `logStatementEmitsMaxTenEventsAtZeroCost`: loop 15 times calling `log i`, assert exactly 10 `TurnEvent.Type.LOG` events emitted and budget unchanged.
- `RoomViewProjectionTest.java`:
  - `redactsOpponentLogEvents`: assert Seat 0's `LOG` event is visible to Seat 0 and omitted for Seat 1.

- [ ] **Step 2: Run tests to verify failure**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.lang.PlanExecutorTest --tests com.hexscript.room.RoomViewProjectionTest --no-daemon`
Expected: FAIL.

- [ ] **Step 3: Implement HexScript v2 in `apps/server`**

- `PlanLexer.java`: add `LOG` keyword token.
- `PlanParser.java`: make `else` optional in `parseIf`; add prefix `-` in `parseUnary`; allow `(` `expr` `)` alongside direction keywords in `move`, `shoot`, `nearby`, `canmove`; parse `log <expr>` into `LogStmt`.
- `GameContext.java` / `GameEngine.java` / `PlanExecutor.java`: implement `terrainCode()`, `ownerCode()`, `centerDeposit()`, `ownedCount()`, `log(long value, int line)` with `10`-per-turn cap, and `Direction.fromCode(int)` (`1..6` -> `Direction`, else `null` no-op/`0`).
- `TurnEvent.java` & `RoomViewProjection.java`: add `LOG` type and omit opponent `LOG` events in projection.

- [ ] **Step 4: Run tests to verify pass**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.lang.PlanExecutorTest --tests com.hexscript.room.RoomViewProjectionTest --no-daemon`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/server/src
git commit -m "feat(lang): implement HexScript v2 (optional else, unary minus, dynamic dirs, sensors, log)"
```

---

### Task 2: Frontend HexScript v2 Parity (`hexscriptValidator`, `turnSimulator`, `hexscriptLanguage`, Docs)

**Files:**
- Modify: `apps/web/src/lib/hexscriptValidator.ts`
- Modify: `apps/web/src/lib/turnSimulator.ts`
- Modify: `apps/web/src/lib/hexscriptLanguage.ts`
- Modify: `apps/web/src/components/game/HexScriptCheatSheet.tsx`
- Modify: `apps/web/src/app/how-to-play/page.tsx`
- Modify: `docs/language-spec.md`
- Test: `apps/web/src/lib/__tests__/hexscriptValidator.test.ts`, `apps/web/src/lib/__tests__/turnSimulator.test.ts`, `apps/web/src/lib/__tests__/hexscriptLanguage.test.ts`

**Interfaces:**
- Consumes: Exact HexScript v2 grammar & semantics from Task 1.
- Produces: Full validator, dry-run simulator, Monaco highlighting/hover/completions, and docs parity for HexScript v2.

- [ ] **Step 1: Write failing parity tests in `hexscriptValidator.test.ts` & `turnSimulator.test.ts`**

- `hexscriptValidator.test.ts`: validate optional `else`, unary `-`, `move(d)`, `shoot(d, amt)`, `nearby(d)`, `canmove(d)`, `log x`, and read-only warnings on `terrain`/`owner`/`centerdeposit`/`ownedcount`.
- `turnSimulator.test.ts`: simulate `"d = 1\nif (canmove(d)) then move(d)\nlog terrain\nlog owner\nmove(9)"` and assert `UP` movement, `LOG` events (capped at 10/turn), `0`-cost `move(9)` no-op, and exact `terrain`/`owner`/`centerdeposit`/`ownedcount` values.

- [ ] **Step 2: Run tests to verify failure**

Run: `npm.cmd --prefix apps/web run test:run -- src/lib/__tests__/hexscriptValidator.test.ts src/lib/__tests__/turnSimulator.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement Frontend v2 parity & update CheatSheet / How-To-Play / `language-spec.md`**

- Mirror Task 1 grammar and semantics in `hexscriptValidator.ts`, `turnSimulator.ts`, and `hexscriptLanguage.ts` (Monarch tokenizer, HoverProvider, CompletionItemProvider).
- Update `HexScriptCheatSheet.tsx`, `how-to-play/page.tsx`, and `docs/language-spec.md` with v2 syntax, sensors, and `log`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npm.cmd --prefix apps/web run test:run -- src/lib/__tests__/hexscriptValidator.test.ts src/lib/__tests__/turnSimulator.test.ts src/lib/__tests__/hexscriptLanguage.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src docs/language-spec.md
git commit -m "feat(web,docs): add HexScript v2 validator, simulator, Monaco tooling, and language spec parity"
```

---

### Task 3: Tactical Terrain (`FORTRESS`, `WATCHTOWER`, `RUIN`), Fog Radar Fairness & Territory Control Win

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/engine/Terrain.java`
- Modify: `apps/server/src/main/java/com/hexscript/engine/Territory.java`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameConfig.java`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameEngine.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomViewResponse.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomDeltaMessage.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomBroadcaster.java`
- Modify: `apps/web/src/types/hexscript.ts`
- Modify: `apps/web/src/lib/turnSimulator.ts`
- Modify: `apps/web/src/components/game/HexBoard.tsx`
- Modify: `apps/web/src/components/game/TileInspector.tsx`
- Modify: `apps/web/src/components/game/PlayerHudCards.tsx`
- Modify: `apps/web/src/components/game/RoomOverlays.tsx`
- Modify: `apps/web/src/components/lobby/CreateRoomForm.tsx`
- Test: `apps/server/src/test/java/com/hexscript/engine/GameEngineTest.java`, `apps/web/src/components/lobby/__tests__/CreateRoomForm.test.tsx`, `apps/web/src/lib/__tests__/turnSimulator.test.ts`

**Interfaces:**
- Produces:
  - `Terrain`: `NORMAL(0)`, `GOLD_VEIN(1)`, `OBSTACLE(2)`, `FORTRESS(3)`, `WATCHTOWER(4)`, `RUIN(5)`.
  - `GameConfig.territoryWinPercent` (default `0` in `defaultConfig()`; valid `0` or `50..90`).
  - `winReason: String | null` & `territoryControlStreak: [number, number]` on `RoomViewResponse` / `RoomDeltaMessage`.
  - Lobby Map Presets in `CreateRoomForm.tsx` (*Gold Rush Frontier* default, *Fog Ambush*, *Blitz Arena*, *Classic Open*).

- [ ] **Step 1: Write failing tests**

- `GameEngineTest.java`:
  - `fortressHalvesIncomingShootDamage`: shoot `100` at enemy `FORTRESS` tile with deposit `200`, assert deposit becomes `150`.
  - `ruinGrantsOneTime500BudgetBountyAndBecomesNormal`: move onto `RUIN`, assert budget increases by `500` (minus move cost) and tile becomes `NORMAL`; stepping again grants nothing.
  - `watchtowerExpandsFogVisionAndFogBlocksRadarRays`: with `fogOfWar = true`, assert enemy behind `OBSTACLE` or outside vision returns `opponent == 0`, while owning a `WATCHTOWER` reveals enemy within `+2` radius.
  - `territoryControlVictoryTriggersAfterTwoConsecutiveFullRoundsFromTurn6`: set `territoryWinPercent = 60`, have Seat 0 hold `>= 60%` at end of Turn 5 (streak remains `0`), Turn 6 (streak `1`), Turn 7 (wins with `winReason == "TERRITORY_CONTROL"`).
- `CreateRoomForm.test.tsx`: assert default preset is *Gold Rush Frontier* (`enableTerrain: true`, `territoryWinPercent: 65`) and switching presets updates form fields.

- [ ] **Step 2: Run tests to verify failure**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.engine.GameEngineTest --no-daemon`
Run: `npm.cmd --prefix apps/web run test:run -- src/components/lobby/__tests__/CreateRoomForm.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement Terrain, Fog Radar Fairness, Territory Control Win & UI**

- Backend: add `FORTRESS`/`WATCHTOWER`/`RUIN` to `Terrain` and symmetric generation in `Territory` (~4%/3%/3% when `enableTerrain = true`); apply 50% damage reduction on `FORTRESS`, `+500` one-time claim on `RUIN`, `+2` vision radius on owned `WATCHTOWER`; gate `opponent`/`nearby` rays by obstacle + visibility when `fogOfWar == true`; track `territoryControlStreak` at full-round end starting Turn 6; expose `winReason` and `territoryControlStreak` in DTOs/broadcaster.
- Frontend: mirror terrain rules in `turnSimulator.ts`; add distinct visual badges/colors in `HexBoard.tsx` & `TileInspector.tsx`; show `1/2` control streak badge in `PlayerHudCards.tsx` and `winReason` in `RoomOverlays.tsx`; add 4 Map Presets in `CreateRoomForm.tsx`.

- [ ] **Step 4: Run tests to verify pass**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.engine.GameEngineTest --no-daemon`
Run: `npm.cmd --prefix apps/web run test:run -- src/components/lobby/__tests__/CreateRoomForm.test.tsx src/lib/__tests__/turnSimulator.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/server/src apps/web/src
git commit -m "feat(gameplay): add FORTRESS/WATCHTOWER/RUIN terrain, fog radar fairness, territory win, and map presets"
```

---

### Task 4: Bot Personalities & Fair Mid-Match Adaptation

**Files:**
- Create: `apps/server/src/main/java/com/hexscript/bot/BotPersonality.java`
- Modify: `apps/server/src/main/java/com/hexscript/bot/BotPlanLibrary.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/CreateRoomRequest.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/BotFillRequest.java` (or equivalent request DTO)
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomViewResponse.java`
- Modify: `apps/web/src/types/hexscript.ts`
- Modify: `apps/web/src/components/lobby/CreateRoomForm.tsx`
- Test: `apps/server/src/test/java/com/hexscript/bot/BotPlanLibraryTest.java`, `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`

**Interfaces:**
- Consumes: HexScript v2 (`move(d)`, `canmove(d)`, `terrain`, `centerdeposit`) from Task 1 and new terrain codes from Task 3.
- Produces: `BotPersonality` enum (`BALANCED`, `RUSHER`, `ECONOMIST`, `FORTRESS`, `HUNTER`), selectable in `CreateRoomForm` and `BotPlanLibrary.planFor(BotDifficulty, BotPersonality)`.

- [ ] **Step 1: Write failing tests**

- `BotPlanLibraryTest.java`: `allDifficultyAndPersonalityCombinationsParseCleanly` — verify all `4 × 5 = 20` combinations parse cleanly with `PlanParser`.
- `GameSessionTest.java`:
  - `hardBotPaysRevCostAndRespects3TurnCooldownOnAdaptation`: drop `HARD` bot's `centerDeposit` below 50% of `initCenterDeposit`, verify bot swaps to defensive plan and pays `revCost`, then verify it does NOT swap again within the next 3 turns (and skips swap if `budget < revCost`).

- [ ] **Step 2: Run tests to verify failure**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.bot.BotPlanLibraryTest --tests com.hexscript.room.GameSessionTest --no-daemon`
Expected: FAIL.

- [ ] **Step 3: Implement `BotPersonality`, v2 Bot Scripts & Adaptive Hook**

- Create `BotPersonality` enum (`BALANCED`, `RUSHER`, `ECONOMIST`, `FORTRESS`, `HUNTER`).
- Author concise HexScript v2 templates in `BotPlanLibrary.java` for each personality + defensive/push adaptation scripts.
- Wire `botPersonality` (default `BALANCED`) through `CreateRoomRequest`, `GameSession`, `RoomViewResponse`, and `CreateRoomForm.tsx`.
- Implement fog-safe `HARD`/`EXPERT` revision-phase check in `GameSession.java` (charging `revCost` with 3-turn cooldown).

- [ ] **Step 4: Run tests to verify pass**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.bot.BotPlanLibraryTest --tests com.hexscript.room.GameSessionTest --no-daemon`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/server/src apps/web/src
git commit -m "feat(bot): add 5 Bot personalities using HexScript v2 and fair adaptive swaps"
```

---

### Task 5: 10-Mission Puzzle Campaign, 3-Star Rating & Modernized Presets

**Files:**
- Modify: `apps/web/src/lib/puzzles.ts`
- Modify: `apps/web/src/lib/puzzleEngine.ts`
- Modify: `apps/web/src/components/puzzles/PuzzleWorkspace.tsx`
- Modify: `apps/web/src/lib/presets.ts`
- Test: `apps/web/src/lib/__tests__/puzzleEngine.test.ts`, `apps/web/src/lib/__tests__/presets.test.ts`, `apps/web/src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`

**Interfaces:**
- Consumes: HexScript v2 & new terrain (`FORTRESS`, `WATCHTOWER`, `RUIN`) in `turnSimulator.ts` from Tasks 2 & 3.
- Produces: 10 verified puzzles with `parTurns` + `star3Criteria`, `PuzzleProgressV2` (`stars: 1 | 2 | 3`, auto-migrating v1 `localStorage`), and modernized v2 `presets.ts`.

- [ ] **Step 1: Write failing tests**

- `puzzleEngine.test.ts`:
  - `allTenPuzzleReferenceSolutionsPassAndEarnThreeStars`: run each mission's reference solution through `puzzleEngine` and assert `solved === true` and `stars === 3`.
  - `migratesV1PuzzleProgressToV2`: seed `localStorage` with v1 `{ solved: true, bestTurns: 4 }`, load progress, assert `stars >= 1` preserved.
- `presets.test.ts`: assert all 5 presets parse with 0 errors/warnings in `validateHexScript` and use `canmove` safely on obstacle maps.

- [ ] **Step 2: Run tests to verify failure**

Run: `npm.cmd --prefix apps/web run test:run -- src/lib/__tests__/puzzleEngine.test.ts src/lib/__tests__/presets.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement 10 Puzzles, 3-Star Rating UI & Modernized Presets**

- Add Missions 6–10 (*Forward Base*, *Precision Strike*, *Fortress Siege*, *Watchtower Recon*, *Grandmaster Gauntlet*) in `puzzles.ts` with `parTurns` and `star3Criteria`.
- Compute `1..3` stars in `puzzleEngine.ts`, auto-migrate v1 progress to `hexscript.puzzleProgress.v2`, and display star medals + criteria in `PuzzleWorkspace.tsx`.
- Modernize `starter-balanced`, `aggressive-raider`, and `turtle-economy` in `presets.ts` to idiomatic HexScript v2.

- [ ] **Step 4: Run tests to verify pass**

Run: `npm.cmd --prefix apps/web run test:run -- src/lib/__tests__/puzzleEngine.test.ts src/lib/__tests__/presets.test.ts src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/puzzles.ts apps/web/src/lib/puzzleEngine.ts apps/web/src/lib/presets.ts apps/web/src/components/puzzles apps/web/src/lib/__tests__
git commit -m "feat(puzzles,presets): expand campaign to 10 missions with 3-star ratings and HexScript v2 presets"
```

---

### Task 6: Zero-DB Match Replay (`/replay`), Local Match History & Quick-Play

**Files:**
- Create: `apps/server/src/main/java/com/hexscript/api/dto/MatchReplayResponse.java`
- Create: `apps/server/src/main/java/com/hexscript/api/dto/QuickPlayRequest.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java`
- Modify: `apps/server/src/main/java/com/hexscript/config/RateLimitFilter.java`
- Create: `apps/web/src/lib/replay.ts`
- Create: `apps/web/src/components/replay/ReplayWorkspace.tsx`
- Create: `apps/web/src/app/replay/page.tsx`
- Modify: `apps/web/src/lib/api.ts`
- Modify: `apps/web/src/stores/gameStore.ts`
- Modify: `apps/web/src/components/game/RoomOverlays.tsx`
- Modify: `apps/web/src/components/lobby/LobbyClient.tsx`
- Modify: `.github/workflows/ci.yml`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`, `apps/web/src/lib/__tests__/replay.test.ts`, `apps/web/src/components/lobby/__tests__/LobbyClient.test.tsx`

**Interfaces:**
- Produces:
  - `GET /api/rooms/{roomId}/replay` (returns `409 MATCH_NOT_FINISHED` before `GAME_OVER`, `200 MatchReplayResponse` at `GAME_OVER`).
  - `POST /api/rooms/quick-play` (rate-limited `10/min`; joins oldest matching open 2P room or creates *Gold Rush Frontier* 2P room).
  - `/replay` Next.js route + `replay.ts` (`saveReplayToHistory`, `loadReplayHistory`, `encodeReplayHash`, `decodeReplayHash`, `applyReplayStep`).

- [ ] **Step 1: Write failing tests**

- `RoomRestControllerTest.java`:
  - `replayEndpointReturns409DuringPlayAnd200UnmaskedAtGameOver`
  - `quickPlayCreatesRoomWhenNoneOpenAndJoinsExistingOpenRoomForSecondPlayer`
- `replay.test.ts`:
  - `roundTripsReplayJsonAndUrlHash`
  - `evictsOldestReplayWhenExceeding20MatchesOr2MbQuota`
- `LobbyClient.test.tsx`: `quickPlayButtonCallsQuickPlayApiAndNavigatesToRoom`.

- [ ] **Step 2: Run tests to verify failure**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.api.RoomRestControllerTest --no-daemon`
Run: `npm.cmd --prefix apps/web run test:run -- src/lib/__tests__/replay.test.ts src/components/lobby/__tests__/LobbyClient.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement Replay Endpoint, Quick-Play & `/replay` UI**

- Backend: record initial board snapshot + up to `2_000` unmasked `TurnEvent`s in `GameSession`; expose `GET /api/rooms/{roomId}/replay` when `phase == GAME_OVER`; implement atomic `RoomManager.quickPlay(...)` + `POST /api/rooms/quick-play` + `RateLimitFilter` `10/min` rule.
- Frontend: implement `replay.ts` (schema `HexScriptReplayV1`, `localStorage` FIFO history capped at `20` entries / `2 MB`, base64url `#replay=` encoder/decoder for `< 8 KB`, step-by-step board reducer); build `ReplayWorkspace.tsx` and `/replay/page.tsx`; wire auto-fetch/save + `Watch Replay` / `Download .json` / `Copy Share Link` on `GameOverOverlay`; add `Quick Play (2P)` button and `Replay` nav link in `LobbyClient.tsx`; add `/replay` smoke check in `.github/workflows/ci.yml`.

- [ ] **Step 4: Run full Phase 3 verification suite**

Run: `.\apps\server\gradlew.bat -p apps/server clean test bootJar --no-daemon`
Run: `npm.cmd --prefix apps/web run lint`
Run: `npm.cmd --prefix apps/web run typecheck`
Run: `npm.cmd --prefix apps/web run test:run`
Run: `Set-Location apps/web; .\node_modules\.bin\next.cmd build --webpack`
Expected: All PASS, 0 errors, 0 warnings, `/replay` route built cleanly.

- [ ] **Step 5: Commit**

```powershell
git add apps/server/src apps/web/src .github/workflows/ci.yml
git commit -m "feat(replay,lobby): add Zero-DB Match Replay (/replay), local history, and Quick-Play"
```
