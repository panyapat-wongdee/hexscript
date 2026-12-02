# Phase 3: Special Terrain, 1P Fog-of-War Practice & Interactive Puzzle Missions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver symmetric map terrain (`NORMAL`, `GOLD_VEIN`, `OBSTACLE`), opt-in `1P vs Bot` Fog-of-War practice mode, and a zero-server-cost client-side `/puzzles` mission runner with 5 progressive missions.

**Architecture:** The Java backend adds `Terrain` topology to `Region`/`Territory`, extends `GameConfig`/`TileView`/`RoomViewProjection` while preserving backward-compatible constructors and JSON deserialization, and updates `BotPlanLibrary` to steer around obstacles with `canmove`. The Next.js frontend projects `terrain` visually on `HexBoard` and `TileInspector`, syncs `turnSimulator.ts`, and reuses Phase 2's TypeScript AST parser/evaluator to run 5 multi-turn interactive missions in-browser under `/puzzles` without touching `POST /api/rooms`.

**Tech Stack:** Java 25, Spring Boot 4.2.0, JUnit 5, Gradle (`.\gradlew.bat`), Next.js 16, React 19, TypeScript, Tailwind CSS, Vitest, Testing Library.

**Spec:** [docs/superpowers/specs/2026-12-02-phase3-terrain-fog-puzzles-design.md](../../specs/2026-12-02-phase3-terrain-fog-puzzles-design.md)

## Global Constraints

- `GameConfig` defaults: `enableTerrain` and `fogOfWar` MUST resolve `null` to `false`, and all existing 11-arg and 13-arg `GameConfig` constructors and `CreateRoomRequest` overrides MUST remain backwards-compatible.
- `Terrain` values are strictly `"NORMAL"`, `"GOLD_VEIN"`, and `"OBSTACLE"`.
- `GOLD_VEIN`: multiplies `Region.interestRate(turn)` by `2.0`; has no movement restriction.
- `OBSTACLE`: blocks `move` (charges 1 budget action fee, skips move with `"Move <dir> blocked by obstacle at (r, c)"`), returns `0` for `canmove <dir>`, cannot be claimed or spawned on, wastes `shoot` (`"Shot obstacle at (r, c)"`, deducts `1 + amount`, `shotsFiredDelta = 1`, `damageDealtDelta = 0`), and does NOT block radar (`opponent` / `nearby <dir>`).
- Symmetric Terrain Generation: runs only when `enableTerrain == true`; uses 180° rotational pairs `(r, c)` and `(rows - 1 - r, cols - 1 - c)`; never overlaps spawns; `OBSTACLE` only on `rows >= 6 && cols >= 6` (~8–10% target) and never adjacent (`shortestDistance <= 1`) to any spawn; `GOLD_VEIN` ~4–6% target biased toward central half on `rows >= 6 && cols >= 6` (0 obstacles and at most 1 non-spawn `GOLD_VEIN` pair on smaller grids when >= 4×4); BFS from `spawns.get(0)` MUST keep 100% of non-`OBSTACLE` tiles in one connected component.
- Fog Visibility Rule: `openObserver = spectator || (mode == GameMode.ONE_PLAYER_BOT && !Boolean.TRUE.equals(config.fogOfWar()))`. Static `terrain` is ALWAYS projected on `TileView` (even when `visibility == "FOG"`), while `ownerSeat`, `deposit`, and `type = "HIDDEN"` remain hidden in Fog. `OBSTACLE` renders visually as impassable stone with no `?` fog question mark.
- Client-Side Puzzles (`/puzzles`): MUST NEVER call `POST /api/rooms` or consume `HEXSCRIPT_MAX_ROOMS`; persists completions and best turn counts in `localStorage` under `hexscript.puzzles.v1`.
- Windows Tooling: run JS scripts with `npm.cmd`, production Next build with `.\node_modules\.bin\next.cmd build --webpack` (`BypassSandbox: true` if needed), and Gradle/git commands with `BypassSandbox: true` when sandbox lock permissions require it.

## Review Focus

1. **Boxed `enableTerrain` / `fogOfWar` preservation across constructors & JSON:** `CreateRoomRequest.resolvedConfig()` copying `unlimitedTimers` or Jackson omitting nullable trailing fields must retain `enableTerrain`/`fogOfWar` (pinned in Task 1).
2. **Symmetric generation edge cases (`4×4`, `5×10`, odd centers, 50+ seeds):** Minimal boards (`rows < 6 || cols < 6`) must yield `0` obstacles, odd-grid centers must not corrupt symmetry, and 50 random seeds with `enableTerrain = true` must maintain 100% single-component BFS connectivity (pinned in Task 2).
3. **Full obstacle/edge lockdown in `BotPlanLibrary`:** If a crew is boxed in where all 6 directions have `canmove <dir> == 0`, bots must terminate cleanly via `fallthrough` without hitting `stepLimitReached` or `runtimeError` (pinned in Task 3).
4. **1P-vs-Bot `fogOfWar = true` redaction vs Spectator open-observer:** Seat 0 sees `"FOG"`/`"HIDDEN"` outside vision, redacted opponent events, and hidden opponent budget/crew/center (while `terrain` remains visible and Spectators retain `openObserver = true`) (pinned in Task 3).
5. **Client-side `/puzzles` network isolation, dynamic Fog discovery, and `while (1)` loop safety:** All 5 missions solve cleanly with reference scripts without `fetch` (`POST /api/rooms`), Mission 3 dynamically expands vision to reveal and shoot the hidden target, and infinite loops hit the statement guard cleanly without freezing the UI (pinned in Tasks 6 & 7).

---

### Task 1: Backend `Terrain` Enum, `Region` 2× Gold Vein Interest, `GameConfig` & `CreateRoomRequest` Phase 3 Fields

**Files:**
- Create: `apps/server/src/main/java/com/hexscript/engine/Terrain.java`
- Modify: `apps/server/src/main/java/com/hexscript/engine/Region.java:1-153`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameConfig.java:1-151`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/CreateRoomRequest.java:51-75`
- Test: `apps/server/src/test/java/com/hexscript/engine/GameEngineTest.java`

**Interfaces:**
- Produces:
  - `public enum Terrain { NORMAL, GOLD_VEIN, OBSTACLE }` in `com.hexscript.engine`
  - `Region`: `public Terrain terrain()`, `void setTerrain(Terrain terrain)` (throws `IllegalStateException` if claiming/initializing city center on `OBSTACLE`), `interestRate(int turn)` returning `2.0 * baseRate` for `GOLD_VEIN`
  - `GameConfig(..., Boolean enableTerrain, Boolean fogOfWar)` canonical 15-arg record + 11-arg and 13-arg compatibility overloads resolving both flags to `false` by default

- [ ] **Step 1: Write the failing test in `GameEngineTest.java`**

Add tests checking `Terrain` values, `Region` `GOLD_VEIN` 2× interest rate multiplier, `GameConfig` defaults (`enableTerrain == false`, `fogOfWar == false`), 11-arg/13-arg overload defaults, JSON omission defaulting to `false`, and `CreateRoomRequest.resolvedConfig()` preserving `enableTerrain`/`fogOfWar` when overriding `unlimitedTimers`.

```java
@Test
void phase3ConfigFieldsDefaultFalseAndSurviveOverloadsAndRequestCopy() throws Exception {
    GameConfig defaults = GameConfig.defaults();
    assertFalse(defaults.enableTerrain());
    assertFalse(defaults.fogOfWar());

    GameConfig legacy11 = new GameConfig(8, 8, 30, 60, 5000, 100, 50, 100000, 5, true, 10000);
    assertFalse(legacy11.enableTerrain());
    assertFalse(legacy11.fogOfWar());

    GameConfig phase3 = new GameConfig(8, 8, 30, 60, 5000, 100, 50, 100000, 5, false, 10000, 4, 80, true, true);
    assertTrue(phase3.enableTerrain());
    assertTrue(phase3.fogOfWar());

    CreateRoomRequest req = new CreateRoomRequest(
            com.hexscript.room.GameMode.ONE_PLAYER_BOT,
            "Tester",
            com.hexscript.bot.BotDifficulty.NORMAL,
            phase3,
            true
    );
    GameConfig resolved = req.resolvedConfig();
    assertTrue(resolved.unlimitedTimers());
    assertTrue(resolved.enableTerrain());
    assertTrue(resolved.fogOfWar());
}

@Test
void goldVeinDoublesRegionInterestRateWhileKeepingMaxDepositCap() {
    Region normal = new Region(0, 0, 10_000, 5);
    normal.claim(0, 200);
    Region gold = new Region(0, 1, 10_000, 5);
    gold.setTerrain(Terrain.GOLD_VEIN);
    gold.claim(0, 200);

    assertEquals(normal.interestRate(4) * 2.0, gold.interestRate(4), 1e-9);
    gold.applyInterest(4);
    assertTrue(gold.deposit() > 200.0);
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `.\gradlew.bat test --tests "com.hexscript.engine.GameEngineTest.phase3ConfigFieldsDefaultFalse*" --tests "com.hexscript.engine.GameEngineTest.goldVeinDoublesRegionInterestRate*"` (with `BypassSandbox: true` if Gradle lock requires)
Expected: FAIL compilation — `Terrain` symbol and `GameConfig` 15-arg constructor / `enableTerrain()` / `fogOfWar()` not defined.

- [ ] **Step 3: Implement `Terrain.java`, `Region.java`, `GameConfig.java`, and `CreateRoomRequest.java`**

1. Create `apps/server/src/main/java/com/hexscript/engine/Terrain.java` with `NORMAL, GOLD_VEIN, OBSTACLE`.
2. Update `Region.java`: add `private Terrain terrain = Terrain.NORMAL;`, `public Terrain terrain()`, `public void setTerrain(Terrain terrain)`, guard `initCityCenter` and `claim` against `terrain == Terrain.OBSTACLE`, and multiply computed rate in `interestRate(int turn)` by `2.0` when `terrain == Terrain.GOLD_VEIN`.
3. Update `GameConfig.java`: append `Boolean enableTerrain, Boolean fogOfWar` to record components, normalize `null -> false` in compact constructor, keep 11-arg and 13-arg constructors chaining with `false, false`, and pass `false, false` in `defaults(boolean)`.
4. Update `CreateRoomRequest.java` lines 54-69 so copying `GameConfig` when `unlimitedTimers` overrides passes `config.enableTerrain(), config.fogOfWar()`.

- [ ] **Step 4: Run tests to verify pass**

Run: `.\gradlew.bat test --tests "com.hexscript.engine.GameEngineTest"`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/main/java/com/hexscript/engine/Terrain.java apps/server/src/main/java/com/hexscript/engine/Region.java apps/server/src/main/java/com/hexscript/engine/GameConfig.java apps/server/src/main/java/com/hexscript/api/dto/CreateRoomRequest.java apps/server/src/test/java/com/hexscript/engine/GameEngineTest.java
git commit -m "feat(engine,api): add Terrain enum, GOLD_VEIN 2x interest, and Phase 3 GameConfig flags"
```

---

### Task 2: Symmetric Terrain Generation, BFS Connectivity, & Obstacle Rules (`Territory`, `GameEngine`)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/engine/Territory.java:10-78`
- Modify: `apps/server/src/main/java/com/hexscript/engine/GameEngine.java:56-96, 355-731`
- Create: `apps/server/src/test/java/com/hexscript/engine/GameEngineTerrainTest.java`

**Interfaces:**
- Consumes: `Terrain`, `GameConfig.enableTerrain()`, `Region.setTerrain`, `HexGrid.shortestDistance`
- Produces:
  - `Territory.generateSymmetricTerrain(List<HexGrid.Coord> spawns, Random random)`: symmetric 180° terrain placer + BFS connectivity check over non-`OBSTACLE` tiles
  - `Territory.countTerrain(Terrain terrain)` helper for diagnostics/tests
  - Updated `GameEngine.executeMove`, `executeShoot`, `SeatContext.canMove` enforcing `OBSTACLE` blocking (`canMove` returns `0` for `OBSTACLE`)

- [ ] **Step 1: Write failing tests in `GameEngineTerrainTest.java`**

Cover:
1. Symmetric generation across 50 random seeds (`10×10` and `20×15` with `enableTerrain = true`): both players can reach each other, 100% of non-`OBSTACLE` tiles form one connected BFS component from `spawn0`, every `(r, c)` has identical `terrain` at `(rows - 1 - r, cols - 1 - c)`, no `OBSTACLE` overlaps any spawn or is within `shortestDistance <= 1` of any spawn, and `GOLD_VEIN` > 0 & `OBSTACLE` > 0.
2. Small boards (`4×4` and `5×10` with `enableTerrain = true`): `0` obstacles placed, symmetric `GOLD_VEIN` never overlaps spawns.
3. Obstacle combat & movement mechanics via `GameEngine.withSpawns`: `canmove` returns `0` toward an `OBSTACLE`, `move` onto `OBSTACLE` deducts 1 budget fee and records `"Move <dir> blocked by obstacle at (r, c)"` with crew staying put, `shoot` onto `OBSTACLE` deducts `1 + amount` with `"Shot obstacle at (r, c)"` (`shotsFiredDelta = 1`, `damageDealtDelta = 0`), and `opponent` / `nearby` still detect enemy territory through an intervening `OBSTACLE`.

- [ ] **Step 2: Run test to verify it fails**

Run: `.\gradlew.bat test --tests "com.hexscript.engine.GameEngineTerrainTest"`
Expected: FAIL compilation — `Territory.generateSymmetricTerrain` does not exist / `OBSTACLE` rules unimplemented.

- [ ] **Step 3: Implement `Territory.generateSymmetricTerrain` and `GameEngine` obstacle semantics**

1. In `Territory.java`: add `public void generateSymmetricTerrain(List<HexGrid.Coord> spawns, Random random)` and `public int countTerrain(Terrain terrain)`:
   - Return immediately if `rows * cols < 16`.
   - Candidate half-board coordinates `(r, c)` paired with `(rows - 1 - r, cols - 1 - c)` (deduplicating pairs so `(r, c)` is visited once). Exclude any coord matching a spawn or whose mirror matches a spawn.
   - If `rows >= 6 && cols >= 6`:
     - Place `OBSTACLE` pairs (~`Math.max(1, Math.round(rows * cols * 0.09 / 2.0))` pairs, skipping candidates with `r == rows - 1 - r && c == cols - 1 - c` or adjacent `shortestDistance <= 1` to any spawn): temporarily set both to `OBSTACLE`, run BFS from `spawns.get(0)` counting reachable non-`OBSTACLE` tiles; keep if `reachable == (rows * cols - currentObstacles)`, else revert to `NORMAL`.
     - Place `GOLD_VEIN` pairs (~`Math.max(1, Math.round(rows * cols * 0.05 / 2.0))` pairs on remaining `NORMAL` non-spawn coords, sorting/prioritizing central half first so mid-map contests are rewarded).
   - If `rows < 6 || cols < 6`: place `0` obstacles and at most 1 symmetric `GOLD_VEIN` pair on non-spawn `NORMAL` tiles.
2. In `GameEngine` private constructor `(GameConfig config, List<HexGrid.Coord> spawns, Random random)`:
   - Validate spawns & build `Territory`, and if `Boolean.TRUE.equals(config.enableTerrain())`, call `territory.generateSymmetricTerrain(spawns, random)` before calling `initCityCenter(...)` (ensure spawns remain `NORMAL` or at minimum never `OBSTACLE`; `generateSymmetricTerrain` excludes spawns so spawns stay `NORMAL`).
3. In `GameEngine`:
   - `executeMove`: after `if (next.isEmpty())` check, if `territory.regionAt(nextCoord).terrain() == Terrain.OBSTACLE`, deduct 1 fee (handling defeat if budget == 0 identically to off-grid/occupied), return `"Move " + direction.keyword() + " blocked by obstacle at (" + nextCoord.row() + ", " + nextCoord.col() + ")"` with `turnEnded = false`.
   - `executeShoot`: if `target.terrain() == Terrain.OBSTACLE`, return `"Shot obstacle at (" + targetCoord.row() + ", " + targetCoord.col() + ")"` with `ActionMetrics(1, 0L, 0L, 0L)` and `turnEnded = false`.
   - `SeatContext.canMove(Direction)`: return `0` when `destRegion.terrain() == Terrain.OBSTACLE`.

- [ ] **Step 4: Run tests to verify pass**

Run: `.\gradlew.bat test --tests "com.hexscript.engine.GameEngineTerrainTest" --tests "com.hexscript.engine.GameEngineTest" --tests "com.hexscript.engine.GameEngineExecutionTest"`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/main/java/com/hexscript/engine/Territory.java apps/server/src/main/java/com/hexscript/engine/GameEngine.java apps/server/src/test/java/com/hexscript/engine/GameEngineTerrainTest.java
git commit -m "feat(engine): add symmetric terrain generator with BFS connectivity and obstacle mechanics"
```

---

### Task 3: Bot Obstacle Avoidance (`BotPlanLibrary`) & Terrain + 1P Fog Projection (`TileView`, `RoomViewProjection`)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/bot/BotPlanLibrary.java:19-40, 188-226`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/TileView.java:1-14`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java:70-100, 175-325`
- Test: `apps/server/src/test/java/com/hexscript/bot/BotPlanLibraryTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomViewProjectionTest.java`

**Interfaces:**
- Produces:
  - `TileView(int row, int col, String visibility, Integer ownerSeat, String type, Integer deposit, String terrain)` + 6-arg overload defaulting `terrain = "NORMAL"`
  - `RoomViewProjection`: `openObserver = spectator || (mode == GameMode.ONE_PLAYER_BOT && !Boolean.TRUE.equals(config.fogOfWar()))`, projects `region.terrain().name()` even on `"FOG"` tiles, and applies full Fog/redaction/budget hiding when `openObserver == false`

- [ ] **Step 1: Write failing tests in `BotPlanLibraryTest.java` and `RoomViewProjectionTest.java`**

1. In `BotPlanLibraryTest.java`:
   - `botsNavigateAroundInterveningObstacleWithoutSlammingMountain`: place opponent across an obstacle in the primary chase direction, run `BotDifficulty.NORMAL`, assert zero `"blocked by obstacle"` events and zero `stepLimitReached` / `runtimeError`.
   - `botsTerminateCleanlyWhenCompletelyBoxedInByObstacles`: surround bot spawn with `OBSTACLE` on all 6 neighbors (except if crew can't move anywhere), run all difficulties for 2 turns, assert zero `runtimeError` and `!executor.isStepLimitReached()`.
2. In `RoomViewProjectionTest.java`:
   - `onePlayerBotWithFogOfWarMasksUnseenTilesEventsAndStatsWhilePreservingStaticTerrain`: create `ONE_PLAYER_BOT` `GameSession` with `fogOfWar = true` and `enableTerrain = true`, place a `GOLD_VEIN` and an `OBSTACLE` outside Seat 0's vision (use `withSpawns` + `territory.regionAt(...).setTerrain(...)`), assert Seat 0 sees `visibility == "FOG"`, `type == "HIDDEN"`, `ownerSeat == null`, `deposit == null`, YET `terrain == "GOLD_VEIN"` / `"OBSTACLE"`, opponent `budget == null` and off-vision `centerRow == null`, and bot position-sensitive events outside vision are redacted; meanwhile Seat `SPECTATOR_SEAT` STILL sees the full open-observer board.

- [ ] **Step 2: Run tests to verify failure**

Run: `.\gradlew.bat test --tests "com.hexscript.bot.BotPlanLibraryTest" --tests "com.hexscript.room.RoomViewProjectionTest"`
Expected: FAIL

- [ ] **Step 3: Implement `BotPlanLibrary`, `TileView`, and `RoomViewProjection`**

1. In `BotPlanLibrary.java`: refactor `MOVE_TOWARD_OPP_BLOCK` and `RANDOM_MOVE_BLOCK` using a clean helper block (e.g., `moveWithCanMoveFallback(String dir)` that checks `if (canmove <dir>) then move <dir> else if (canmove <leftAdj>) then move <leftAdj> else if (canmove <rightAdj>) then move <rightAdj> else {}`) so primary direction -> `±1` adjacent hex ring directions are tried via `canmove` before gracefully skipping if boxed in. Avoid duplicating nested `if/else` boilerplate for all 6 directions by generating the helper string from `DIRS` ring array!
2. In `TileView.java`: add `String terrain` as 7th record component, keep 6-arg constructor delegating `terrain = "NORMAL"`, and normalize `terrain == null ? "NORMAL" : terrain` in compact constructor.
3. In `RoomViewProjection.java`:
   - Line 72: `boolean openObserver = spectator || (mode == GameMode.ONE_PLAYER_BOT && !Boolean.TRUE.equals(config.fogOfWar()));`
   - Pass `openObserver` into `projectTiles`, `projectPlayers`, `projectEvents` instead of re-deriving `mode == GameMode.ONE_PLAYER_BOT` inside each helper!
   - `projectTile`: if `openObserver`, classify `OWNED` / `ENEMY` / `NEUTRAL`; else if owned -> `"OWNED"`, else if `vision.contains(...)` -> `"SCOUTED"`, else return `new TileView(region.row(), region.col(), "FOG", null, "HIDDEN", null, region.terrain().name())`.
   - `visibleTile`: pass `region.terrain().name()` as 7th argument.
   - `projectPlayers`: `boolean unrestricted = openObserver || (seatIdx == viewerSeat);`
   - `projectEvent`: `boolean shouldRedact = !openObserver && (event.seatIndex() != viewerSeat) && event.positionSensitive() && ...;`

- [ ] **Step 4: Run full server test suite to verify**

Run: `.\gradlew.bat test`
Expected: ALL backend tests PASS

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/main/java/com/hexscript/bot/BotPlanLibrary.java apps/server/src/main/java/com/hexscript/api/dto/TileView.java apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java apps/server/src/test/java/com/hexscript/bot/BotPlanLibraryTest.java apps/server/src/test/java/com/hexscript/room/RoomViewProjectionTest.java
git commit -m "feat(bot,projection): add obstacle avoidance and 1P Fog-of-War + terrain TileView projection"
```

---

### Task 4: Frontend Types, `CreateRoomForm` Toggles (`enableTerrain`, 1P `fogOfWar`), & `turnSimulator.ts` Terrain Parity

**Files:**
- Modify: `apps/web/src/types/hexscript.ts:60-225`
- Modify: `apps/web/src/components/lobby/CreateRoomForm.tsx:270-360, 505-575`
- Modify: `apps/web/src/lib/turnSimulator.ts:150-350`
- Test: `apps/web/src/components/lobby/__tests__/LobbyClient.test.tsx` (or new `CreateRoomForm.test.tsx`)
- Test: `apps/web/src/lib/__tests__/turnSimulator.test.ts`

**Interfaces:**
- Produces:
  - `TileTerrain = "NORMAL" | "GOLD_VEIN" | "OBSTACLE"`
  - `TileView.terrain?: TileTerrain` (optional in TS interface with helper `getTileTerrain(tile) => tile.terrain ?? "NORMAL"` so all existing test fixtures compile untouched while backend always sends `"NORMAL" | "GOLD_VEIN" | "OBSTACLE"`)
  - `GameConfig.enableTerrain?: boolean` and `GameConfig.fogOfWar?: boolean` (default `false` in `DEFAULT_GAME_CONFIG`)
  - `turnSimulator.ts`: handles `terrain === "OBSTACLE"` for `canmove` (`0`), `move` (blocked with fee, `SKIPPED`), `shoot` (`EXECUTED`, 0 damage, waste fee `"Shot obstacle at (r, c)"`), and `GOLD_VEIN` (`2×` interest in `NEXT_TURN_ESTIMATE`)

- [ ] **Step 1: Write failing tests in `turnSimulator.test.ts` and `CreateRoomForm.test.tsx`**

1. In `turnSimulator.test.ts`:
   - `treats OBSTACLE as impassable for canmove, move, and shoot`: set `(1, 1)` to `terrain: "OBSTACLE"`, assert `canmove upright` returns `0` (`var canGo = 0`), `move upright` records `SKIPPED` `"blocked by obstacle"` leaving crew at start, and `shoot upright 25` records `"Shot obstacle at (1, 1)"` deducting `26` budget without ending game or conquering.
   - `doubles interest rate on GOLD_VEIN tiles in NEXT_TURN_ESTIMATE`: set Seat 0 owned tile `(1, 1)` with `deposit: 200` and `terrain: "GOLD_VEIN"`, compare `NEXT_TURN_ESTIMATE` deposit delta against identical `NORMAL` tile at turn `4`.
2. In `apps/web/src/components/lobby/__tests__/CreateRoomForm.test.tsx`:
   - Verify `"Fog of War (Practice)"` switch appears in `ONE_PLAYER_BOT` mode (hides in `TWO_PLAYER_ONLINE`) and `"Map Terrain (Gold Veins & Obstacles)"` switch appears in both modes; submitting with both toggled ON sends `config.enableTerrain: true` and `config.fogOfWar: true` to `createRoom`.

- [ ] **Step 2: Run Vitest on these 2 files to verify failure**

Run: `npm.cmd run test:run -- src/lib/__tests__/turnSimulator.test.ts src/components/lobby/__tests__/CreateRoomForm.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `hexscript.ts`, `CreateRoomForm.tsx`, and `turnSimulator.ts`**

1. In `apps/web/src/types/hexscript.ts`: add `export type TileTerrain = "NORMAL" | "GOLD_VEIN" | "OBSTACLE";`, `terrain?: TileTerrain` on `TileView`, and `enableTerrain?: boolean; fogOfWar?: boolean;` on `GameConfig` (with `enableTerrain: false, fogOfWar: false` in `DEFAULT_GAME_CONFIG`).
2. In `CreateRoomForm.tsx`:
   - Add `const [enableTerrain, setEnableTerrain] = useState(false);` and `const [fogOfWar, setFogOfWar] = useState(false);`.
   - Render `"Fog of War (Practice)"` `<Switch id="fog-of-war-switch">` inside `{mode === "ONE_PLAYER_BOT" && (...)}`.
   - Render `"Map Terrain (Gold Veins & Obstacles)"` `<Switch id="enable-terrain-switch">` in the switches section cleanly (marking archetype `"custom"` if user toggles it manually, or preserving preset defaults).
   - Include `enableTerrain` and `fogOfWar: mode === "ONE_PLAYER_BOT" ? fogOfWar : true` (or `false` for 2P since backend handles 2P Fog automatically — spec says `null/false` default, ignored in `TWO_PLAYER_ONLINE`, so sending `mode === "ONE_PLAYER_BOT" ? fogOfWar : false` is cleanest) in `config` payload on submit.
3. In `turnSimulator.ts`:
   - Export/use `resolveTileTerrain(tile): TileTerrain` (`tile?.terrain ?? "NORMAL"`).
   - Update `NEXT_TURN_ESTIMATE` interest calculation to double `rate` when `resolveTileTerrain(tile) === "GOLD_VEIN"`.
   - Update `evalSensor` `canmove` to return `0` when destination tile has `terrain === "OBSTACLE"`.
   - Update `move` and `shoot` execution paths to handle `OBSTACLE` identically to `GameEngine.java` (`move`: 1 fee + `SKIPPED` `"Move <dir> blocked by obstacle at (r, c)"`; `shoot`: `1 + amount` fee + `EXECUTED` `"Shot obstacle at (r, c)"` without touching `deposit`).

- [ ] **Step 4: Run tests and typecheck to verify pass**

Run: `npm.cmd run test:run -- src/lib/__tests__/turnSimulator.test.ts src/components/lobby/__tests__/CreateRoomForm.test.tsx && npm.cmd run typecheck`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/types/hexscript.ts apps/web/src/components/lobby/CreateRoomForm.tsx apps/web/src/lib/turnSimulator.ts apps/web/src/lib/__tests__/turnSimulator.test.ts apps/web/src/components/lobby/__tests__/CreateRoomForm.test.tsx
git commit -m "feat(web): add Phase 3 terrain/fog config toggles and turnSimulator terrain parity"
```

---

### Task 5: Terrain Visuals & Telemetry (`HexBoard.tsx`, `TileInspector.tsx`)

**Files:**
- Modify: `apps/web/src/components/game/HexBoard.tsx:70-185, 535-705, 1075-1105`
- Modify: `apps/web/src/components/game/TileInspector.tsx:20-170`
- Test: `apps/web/src/components/game/__tests__/HexBoard.test.tsx`
- Create: `apps/web/src/components/game/__tests__/TileInspector.test.tsx`

**Interfaces:**
- Consumes: `TileView.terrain`, `TileTerrain`
- Produces:
  - `HexBoard`: `data-terrain={terrain}` on `<g>`, dark charcoal rock fill + mountain glyph (no `?`) on `OBSTACLE`, amber accent ring (`#f59e0b`) + corner diamond spark on `GOLD_VEIN` (preserved even in Fog), conditional `Gold Vein (2× Interest)` and `Obstacle` items in Board Legend when any tile on the board has non-`NORMAL` terrain, and terrain mention in hover tooltip & `aria-label`.
  - `TileInspector`: renders `Terrain` row (`Normal` / `Gold Vein (2× Interest)` / `Obstacle (Impassable)`).

- [ ] **Step 1: Write failing tests in `HexBoard.test.tsx` and `TileInspector.test.tsx`**

1. In `HexBoard.test.tsx`:
   - Render tiles containing `{ visibility: "FOG", type: "HIDDEN", terrain: "OBSTACLE" }` and `{ visibility: "OWNED", terrain: "GOLD_VEIN" }` and `{ visibility: "FOG", type: "HIDDEN", terrain: "GOLD_VEIN" }`.
   - Assert `<g>` `data-terrain="OBSTACLE"` renders mountain icon `data-testid="obstacle-glyph-..."` with NO `?` text inside that tile group; assert `GOLD_VEIN` renders `data-testid="gold-vein-glyph-..."` even under `FOG`; assert Board Legend includes `"Gold Vein (2× Interest)"` and `"Obstacle"`; assert absent when all tiles are `"NORMAL"`.
2. In `TileInspector.test.tsx`:
   - Inspect an `OBSTACLE` tile (even with `visibility: "FOG"`) -> displays `"Obstacle (Impassable)"` while owner/deposit still show hidden; inspect a `GOLD_VEIN` tile -> displays `"Gold Vein (2× Interest)"`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npm.cmd run test:run -- src/components/game/__tests__/HexBoard.test.tsx src/components/game/__tests__/TileInspector.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `HexBoard.tsx` and `TileInspector.tsx`**

1. In `HexBoard.tsx`:
   - Extract `terrain = tile.terrain ?? "NORMAL"` in `classifyTile` (`isObstacle`, `isGoldVein`).
   - In `getTilePalette`: if `isObstacle`, return slate-charcoal fill `#111318`, stroke `#334155`, strokeWidth `1.5`, textColor `#64748b` (overrides Fog styling).
   - Suppress `?` text when `isObstacle` (`{isFog && !isObstacle && (...)}`).
   - Render SVG mountain rock path (`data-testid="obstacle-glyph-${row}-${col}"`) when `isObstacle`, and amber inner ring + top-left gem diamond (`data-testid="gold-vein-glyph-${row}-${col}"`) when `isGoldVein`.
   - Update `buildTileAriaLabel` and `hoveredTile` tooltip to append terrain label (`"Gold Vein (2x Interest)"` or `"Obstacle (Impassable)"`).
   - Show `Gold Vein (2× Interest)` and `Obstacle` items inside `aria-label="Board Legend"` whenever `tiles.some((t) => t.terrain && t.terrain !== "NORMAL")`.
2. In `TileInspector.tsx`: add a `Terrain` row showing `"Normal"`, `"Gold Vein (2× Interest)"`, or `"Obstacle (Impassable)"` using `tile.terrain ?? "NORMAL"`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npm.cmd run test:run -- src/components/game/__tests__/HexBoard.test.tsx src/components/game/__tests__/TileInspector.test.tsx && npm.cmd run typecheck`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/game/HexBoard.tsx apps/web/src/components/game/TileInspector.tsx apps/web/src/components/game/__tests__/HexBoard.test.tsx apps/web/src/components/game/__tests__/TileInspector.test.tsx
git commit -m "feat(web): render GOLD_VEIN and OBSTACLE visuals, legend, and TileInspector telemetry"
```

---

### Task 6: Client-Side Multi-Turn Puzzle Runner (`puzzleEngine.ts`) & 5 Curated Missions (`puzzles.ts`)

**Files:**
- Create: `apps/web/src/lib/puzzles.ts`
- Create: `apps/web/src/lib/puzzleEngine.ts`
- Test: `apps/web/src/lib/__tests__/puzzleEngine.test.ts`

**Interfaces:**
- Consumes: `parseHexScript`, `turnSimulator` AST evaluator / `hexGeometry` (`stepHex`, `shortestHexDistance`, `getHexNeighbors`)
- Produces:
  - `PuzzleMission`: `{ id, order, title, subtitle, objectiveSummary, grid: { rows, cols }, maxTurns, fogOfWar, initBudget, initCenterDeposit, interestPct, maxDeposit, seat0Spawn, seat1Spawn?, seat1CenterDeposit?, specialTiles, botPlan?, hints: string[], solutionOutline: string, checkVictory(state): { achieved: boolean; reason?: string } }`
  - `PUZZLE_MISSIONS: readonly PuzzleMission[]` (5 missions per spec §4.3)
  - `loadPuzzleProgress()`, `savePuzzleCompletion(missionId, turnsUsed)` using `localStorage` key `"hexscript.puzzles.v1"`
  - `createPuzzleSession(mission)`, `submitPuzzlePlan(session, source)`, `stepPuzzleExecution(session)`, `runPuzzleToCompletion(session, maxTotalSteps?)`, `toRoomViewResponse(session)` (returns full `RoomViewResponse` shape so `HexBoard`, `TileInspector`, `ActionFeed`, `PlaybackControls`, `HexScriptEditor` bind directly with zero backend calls!)

- [ ] **Step 1: Write failing tests in `puzzleEngine.test.ts`**

1. Assert `PUZZLE_MISSIONS` has `5` unique missions matching spec titles/boards:
   - `mission-1-first-expansion` (`6×6`, `5` turns, budget `200`, goal: `>= 3` owned tiles AND `>= 1` tile deposit `>= 80`)
   - `mission-2-compound-harvest` (`7×7`, `6` turns, `GOLD_VEIN` 2 hexes from spawn, goal: `budget >= 1200`)
   - `mission-3-fog-sniper` (`8×8`, `fogOfWar: true`, `6` turns, stationary Target Center with deposit `120`, goal: defeat Seat 1)
   - `mission-4-mountain-pathfinder` (`8×8`, `OBSTACLE` wall + target beacon/center, `8` turns, goal: navigate around wall & claim/destroy objective without wasting budget hitting mountains)
   - `mission-5-tactical-duel` (`10×10`, terrain + `fogOfWar: true`, `25` turns vs local `NORMAL` obstacle-aware bot script, goal: defeat Seat 1 City Center)
2. Test a concrete valid reference HexScript solution for **every single one of the 5 missions** through `runPuzzleToCompletion`, asserting `session.outcome === "VICTORY"` and `turn <= mission.maxTurns`.
3. Test Mission 3 dynamic Fog-of-War discovery: initially Seat 1 target is `"FOG"` / `"HIDDEN"`; once player expands/moves adjacent, `toRoomViewResponse(session)` flips target to `"SCOUTED"` / `"CITY_CENTER"` and `shoot` wins.
4. Test failure conditions: exceeding `maxTurns` marks `outcome === "FAILED"`; infinite loop `while (1) { x = x + 1 }` triggers statement limit (`MAX_STATEMENTS_PER_TURN`) safely in bounded time; neither calls `globalThis.fetch`.
5. Test `savePuzzleCompletion` / `loadPuzzleProgress` round-trip and best-turn retention (`min(prevBest, next)`).

- [ ] **Step 2: Run test to verify failure**

Run: `npm.cmd run test:run -- src/lib/__tests__/puzzleEngine.test.ts`
Expected: FAIL — modules `puzzles.ts` and `puzzleEngine.ts` do not exist.

- [ ] **Step 3: Export reusable step-evaluator primitive from `turnSimulator.ts` (if needed cleanly) and implement `puzzles.ts` + `puzzleEngine.ts`**

1. Check `turnSimulator.ts`: factor shared AST evaluator into a step-by-step generator/iterator or stateful `TurnProgramCursor` (yielding `ActionStep` per action, respecting `MAX_STATEMENTS_PER_TURN = 10_000` and `MAX_WHILE_ITERATIONS = 10_000`) so `turnSimulator.ts` (single-turn preview) and `puzzleEngine.ts` (multi-turn live/stepped runner with per-seat persistent `vars` and `currentExecutingLine`) never duplicate expression/statement evaluation logic!
2. Implement `puzzles.ts`: define the 5 calibrated missions (`initBudget`, deposits, coordinates, hints, starter scaffolds) and `hexscript.puzzles.v1` `localStorage` load/save helpers.
3. Implement `puzzleEngine.ts`: multi-turn deterministic local engine matching `GameEngine` + `RoomViewProjection` rules (turn-start interest with `GOLD_VEIN` 2×, crew reset to `cityCenter`, `move`/`invest`/`collect`/`shoot`/`relocate`/`done`, defeat clears owned tiles, scripted bot turn in Mission 5, `Step (+1 Action)` via `stepPuzzleExecution`, plus `toRoomViewResponse`).

- [ ] **Step 4: Run tests to verify pass**

Run: `npm.cmd run test:run -- src/lib/__tests__/puzzleEngine.test.ts src/lib/__tests__/turnSimulator.test.ts && npm.cmd run typecheck`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/turnSimulator.ts apps/web/src/lib/puzzles.ts apps/web/src/lib/puzzleEngine.ts apps/web/src/lib/__tests__/puzzleEngine.test.ts
git commit -m "feat(puzzles): implement 100% client-side multi-turn puzzle engine and 5 missions"
```

---

### Task 7: `/puzzles` Interactive UI, Navigation Links, & Build Verification

**Files:**
- Create: `apps/web/src/components/puzzles/PuzzleWorkspace.tsx`
- Create: `apps/web/src/app/puzzles/page.tsx`
- Modify: `apps/web/src/components/lobby/LobbyClient.tsx:515-525, 680-690`
- Modify: `apps/web/src/app/how-to-play/page.tsx`
- Test: `apps/web/src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`
- Test: `apps/web/src/app/__tests__/page.test.tsx`

**Interfaces:**
- Consumes: `PUZZLE_MISSIONS`, `createPuzzleSession`, `submitPuzzlePlan`, `stepPuzzleExecution`, `toRoomViewResponse`, `loadPuzzleProgress`, `savePuzzleCompletion`, `HexBoard`, `TileInspector`, `PlaybackControls`, `ActionFeed`, `HexScriptEditor`
- Produces: Route `/puzzles` rendering interactive mission workspace + Lobby & How-to-Play links (`href="/puzzles"`)

- [ ] **Step 1: Write failing tests in `PuzzleWorkspace.test.tsx` and update `app/__tests__/page.test.tsx`**

1. In `PuzzleWorkspace.test.tsx`:
   - Spy on `globalThis.fetch` and assert `0` calls throughout mounting, mission switching, simulating, and running Mission 1 to completion!
   - Render `PuzzleWorkspace` with `skipLocalMonacoBootstrap={true}`, verify 5 missions listed, switch mission, open `"Show Hint"`, click `"Load Outline"` to populate editor, execute Mission 1 script -> verify `"VICTORY"` banner appears and `localStorage.getItem("hexscript.puzzles.v1")` records `mission-1-first-expansion`.
2. In `apps/web/src/app/__tests__/page.test.tsx`: assert link `{ name: /puzzles/i }` pointing to `/puzzles` is rendered in Lobby/Welcome view.

- [ ] **Step 2: Run tests to verify failure**

Run: `npm.cmd run test:run -- src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx src/app/__tests__/page.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `PuzzleWorkspace.tsx`, `src/app/puzzles/page.tsx`, and `"Puzzles"` links in `LobbyClient.tsx` & `how-to-play/page.tsx`**

1. Build `PuzzleWorkspace.tsx`:
   - Mission selector rail showing all 5 missions with `Solved` badge + `Best: N turns` from `hexscript.puzzles.v1`, plus `"Back to Lobby"` & `"How to Play"` header links and a `"Client-Side Sandbox (0 Server Slots)"` pill.
   - Objective card (`Objective`, turn progress `turn / maxTurns`, `VICTORY` / `FAILED` banner, `Retry Mission` & `Next Mission` buttons, collapsible `Hint` accordion, `Load Outline` button).
   - Main board + inspector (`HexBoard` + `TileInspector` + `ActionFeed`), playback bar (`PlaybackControls` driving timed interval on `X1`/`X2`/`X4`/`INSTANT`, Pause/Resume, and `Step (+1 Action)`), and `HexScriptEditor` wired to client-side `validateHexScript` + `simulateTurn` + `submitPuzzlePlan`.
2. Create `apps/web/src/app/puzzles/page.tsx` rendering `<PuzzleWorkspace />`.
3. Add `<Link href="/puzzles">Puzzles</Link>` buttons alongside `"How to Play"` in both welcome card and lobby header of `LobbyClient.tsx`, and in `how-to-play/page.tsx` header.

- [ ] **Step 4: Run full frontend & backend verification gates**

Run:
1. `npm.cmd run lint`
2. `npm.cmd run typecheck`
3. `npm.cmd run test:run`
4. `.\node_modules\.bin\next.cmd build --webpack` (check `/puzzles` static generation cleanly)
5. `.\gradlew.bat clean test bootJar --no-daemon`
Expected: ALL pass with 0 errors.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/puzzles/PuzzleWorkspace.tsx apps/web/src/app/puzzles/page.tsx apps/web/src/components/lobby/LobbyClient.tsx apps/web/src/app/how-to-play/page.tsx apps/web/src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx apps/web/src/app/__tests__/page.test.tsx
git commit -m "feat(web): add /puzzles interactive sandbox UI and lobby navigation links"
```
