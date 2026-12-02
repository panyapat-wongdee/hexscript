# Phase 3 Design: Special Terrain, 1P Fog-of-War Practice & Interactive Puzzle Missions

**Date:** 2026-12-02  
**Status:** Draft (Pending User Approval)  
**Scope:** Phase 3 of 3 — Map Replayability, Fog Practice Mode & Zero-Server-Cost Interactive Puzzles  
**Prerequisites:** Phases 1 & 2 ([Phase 1 Spec](2026-12-02-phase1-smoothness-caps-design.md), [Phase 2 Spec](2026-12-02-phase2-language-simulator-design.md)) are **assumed already implemented and merged** before Phase 3 begins — specifically Phase 2's full TypeScript HexScript parser/evaluator (`hexscriptValidator.ts` / `turnSimulator.ts`), `canmove <dir>`, `turn`, `centerrow`/`centercol`, and `GameConfig` extensions.

---

## 1. Intent & Why

Once gameplay is smooth (Phase 1) and scripting is expressive with dry-run previews (Phase 2), HexScript still faces two replayability and onboarding gaps:
1. **Flat Map Topology & Passive Openings:** Every hex on the board currently behaves identically, so players can bunker in opposite corners without ever contesting central territory, and `1P vs Bot` always reveals the entire board (`openObserver = true`), giving solo players no way to practice `2P Online` Fog-of-War scouting.
2. **Steep Onboarding Curve vs. 3-Room Server Cap:** New players learn best through hands-on interactive missions rather than reading `/how-to-play`, **but** running tutorial rooms on the single-instance backend would consume the global `HEXSCRIPT_MAX_ROOMS = 3` cap and block live multiplayer matches.

Phase 3 solves both without overloading the backend:
1. **Symmetric Terrain Modifiers (`GOLD_VEIN`, `OBSTACLE`) + 1P Fog-of-War Practice Toggle:** Adds opt-in strategic map features (`enableTerrain`) and Fog-of-War practice (`fogOfWar`) in `1P vs Bot`.
2. **100% Client-Side Interactive Puzzle Missions (`/puzzles`):** Reuses the TypeScript HexScript interpreter (`turnSimulator.ts` extended into a local multi-turn sandbox runner), `HexBoard`, and `HexScriptEditor` to deliver 5 progressive missions with zero backend room slots and instant execution.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Add `Region.Terrain` (`NORMAL`, `GOLD_VEIN`, `OBSTACLE`) with symmetric 180° map generation and BFS connectivity validation (`enableTerrain` boolean in `GameConfig`, default `false` in `GameConfig.defaults()` for full backwards compatibility, optional toggle in `CreateRoomForm` + enabled in a new or opt-in toggle).
  - `GOLD_VEIN`: `2×` compound interest rate multiplier on `applyInterest` / `interestRate`, motivating mid-map territorial contests.
  - `OBSTACLE`: Impassable mountain tile (`move` skips with fee, `canmove <dir>` returns `0`, cannot be claimed/spawned on).
- Project `terrain` on `TileView` (and `RoomDeltaMessage` when changed, though static terrain never changes mid-match) and render distinct SVG visuals + `TileInspector` telemetry + `turnSimulator.ts` parity.
- Add `fogOfWar` toggle for `1P vs Bot` (`GameConfig.fogOfWarInBotMode` / `CreateRoomRequest` opt-in, default `false`), wiring `RoomViewProjection` so players can practice real Fog-of-War duels solo.
- Build `/puzzles` route with **5 curated interactive missions** running locally in-browser (no server `RoomManager` slot, no rate limits), tracking completion in `localStorage` (`hexscript.puzzles.v1`).

### Non-Goals
- Server-side leaderboards, user accounts, or persistent database storage for puzzle completions.
- Destructible terrain or dynamic weather/terrain shifts mid-match.
- Breaking changes to existing `GameConfig` constructors or existing `1P vs Bot` default open-map tests.

### Anti-Goals
- **Consuming Server Room Capacity for Tutorials:** `/puzzles` must never call `POST /api/rooms`.
- **Unplayable Map Generation:** Random `OBSTACLE` placement must never trap a player's City Center in an isolated pocket unreachable from the opponent.
- **Bot Blindness Traps:** `OBSTACLE` must block movement (`move`/`canmove`), not radar (`opponent`/`nearby`), so built-in `BotPlanLibrary` scripts don't lose sight of the opponent across a 1-tile mountain.

---

## 3. Approaches Considered

### 3.1 Interactive Puzzle Execution Architecture
- **Approach A — Client-Side Local Sandbox Engine (`Chosen`):**
  - Extends Phase 2's TypeScript `turnSimulator.ts` into a deterministic multi-turn local match runner (`puzzleEngine.ts`) executing player scripts (and scripted puzzle opponents/targets) in the browser at `X1`/`X2`/`X4`/`INSTANT` or `Step` speeds.
  - *Trade-offs:* Zero server rooms consumed (`MAX_ROOMS = 3` untouched), works offline/without waking serverless containers, instant restart/reset, and reuses `HexBoard` + `HexScriptEditor` + `ActionFeed` + `PlaybackControls`.
- **Approach B — Server-Hosted Tutorial Rooms:**
  - *Rejected:* Exhausts `HEXSCRIPT_MAX_ROOMS = 3` immediately when 3 learners open tutorials and suffers cold-start delays.

### 3.2 Terrain Line-of-Sight vs. Movement Semantics
- **Approach A — `OBSTACLE` Blocks Movement & Claims Only; Radar Penetrates (`Chosen`):**
  - `move <dir>` onto `OBSTACLE` skips (charging the standard 1 fee) and `canmove <dir>` returns `0`; `shoot <dir>` onto `OBSTACLE` wastes the shot (`"Shot obstacle at (r, c)"`); `opponent` and `nearby <dir>` rays still detect enemy regions beyond `OBSTACLE`.
  - *Trade-offs:* Keeps existing `BotPlanLibrary` chase logic functional while making pathing (`canmove`) and choke-point control meaningful.
- **Approach B — `OBSTACLE` Also Blocks Radar (`opponent`/`nearby`):**
  - *Rejected:* Causes existing bots (`EASY`–`EXPERT`) to wander randomly when separated by a single central obstacle.

---

## 4. Detailed Design

### 4.1 Symmetric Terrain System (`apps/server` & `apps/web`)

#### Engine & Config (`Region`, `Territory`, `GameConfig`, `GameEngine`)
- Add `public enum Terrain { NORMAL, GOLD_VEIN, OBSTACLE }` (on `Region` or `com.hexscript.engine.Terrain`).
- Add `Boolean enableTerrain` to `GameConfig` (`null` resolves to `false` for backward compatibility; exposed as a `"Map Terrain (Gold Veins & Obstacles)"` switch in `CreateRoomForm`).
- **Symmetric Placement & Connectivity (`Territory` / `GameEngine`):**
  - Only runs when `config.enableTerrain()` is `true` and `rows >= 6 && cols >= 6` (on tiny `4×4`–`5×5` boards, terrain generation gracefully stays all `NORMAL` or places at most 2 `GOLD_VEIN`s with `0` obstacles so movement isn't cramped).
  - **Symmetry:** For any candidate `(r, c)`, pair with its 180° mirror `(rows - 1 - r, cols - 1 - c)`. Neither coordinate may overlap any player spawn or be adjacent (`shortestDistance <= 1`) to a spawn if placing an `OBSTACLE`.
  - **Target Counts:**
    - `GOLD_VEIN`: ~`4–6%` of tiles (at least 1 symmetric pair, biased toward the central half of the board to reward contesting mid-map).
    - `OBSTACLE`: ~`8–10%` of tiles (only on `rows >= 6 && cols >= 6`).
  - **BFS Connectivity Guarantee:** After placing an obstacle pair, run BFS from Seat 0's spawn over all non-`OBSTACLE` tiles. Verify that Seat 1's spawn is reachable AND all non-`OBSTACLE` tiles remain in a single connected component; if placing a pair disconnects any tile, reject that pair and continue sampling (bounded attempts).
- **Rules & Interest:**
  - `Region.interestRate(int turn)`: if `terrain == GOLD_VEIN`, multiply computed rate by `2.0` (reflected automatically in `GameContext.interest()` and `Region.applyInterest(int turn)`!).
  - `GameEngine.executeMove`: if `destRegion.terrain() == Terrain.OBSTACLE`, charge 1 action fee and return skipped event `"Move <dir> blocked by obstacle at (r, c)"` (`turnEnded = false`).
  - `GameEngine.executeShoot`: if `target.terrain() == Terrain.OBSTACLE`, deduct shot budget (`1 + amount`) and return `"Shot obstacle at (r, c)"` (`shotsFiredDelta = 1`, `damageDealtDelta = 0`).
  - `GameEngine.SeatContext.canMove(dir)`: returns `0` if `next.isEmpty()`, `destRegion.terrain() == Terrain.OBSTACLE`, or `destRegion.isOwnedByOpponent(seatIndex)`.
- **Bot Obstacle Avoidance (`BotPlanLibrary.java`):**
  - Update `MOVE_TOWARD_OPP_BLOCK` (used by `NORMAL`, `HARD`, `EXPERT`) and `RANDOM_MOVE_BLOCK` to use Phase 2's `canmove <dir>` before calling `move <dir>`: if the primary chase direction is blocked (`!canmove <dir>`), try the adjacent left/right hex directions (`±1` in the 6-direction ring) before falling back to a random passable move, preventing bots from repeatedly slamming into `OBSTACLE` tiles on terrain maps.

#### Projection & Frontend Rendering (`TileView`, `HexBoard`, `TileInspector`, `turnSimulator`)
- Extend `TileView` with `String terrain` (backward-compatible secondary constructor defaulting `"NORMAL"` for existing tests), values `"NORMAL" | "GOLD_VEIN" | "OBSTACLE"`.
  - **Fog Visibility Rule:** Static terrain topology (`"NORMAL" | "GOLD_VEIN" | "OBSTACLE"`) is always projected on `TileView` (even when `visibility == "FOG"`), while `ownerSeat`, `deposit`, and `type = "HIDDEN"` remain strictly hidden in Fog.
- `HexBoard.tsx`:
  - `OBSTACLE`: dark slate-charcoal fill with subtle mountain/rock glyph, non-owned border, no `?` fog question mark (clearly impassable).
  - `GOLD_VEIN`: subtle warm amber/gold inner accent ring + diamond/gem spark icon in tile corner so `OWNED`/`ENEMY`/`NEUTRAL` fill color remains readable alongside the 2× interest indicator.
  - Add `Gold Vein (2× Interest)` and `Obstacle` to Board Legend when the map contains terrain.
- `TileInspector.tsx` & `turnSimulator.ts`:
  - Display `Terrain: Normal / Gold Vein (2× Interest) / Obstacle (Impassable)` in `TileInspector` and hover tooltip.
  - Mirror `GOLD_VEIN` `2×` interest and `OBSTACLE` movement/shot blocking identically in `turnSimulator.ts`.

### 4.2 1P-vs-Bot Fog-of-War Practice Mode
- Add `Boolean fogOfWar` to `GameConfig` (`null` resolves to `false` by default; ignored/forced `true` in `TWO_PLAYER_ONLINE`).
- In `CreateRoomForm.tsx`: when `mode === "ONE_PLAYER_BOT"`, show a `"Fog of War (Practice)"` switch (default `false`).
- In `RoomViewProjection.java`:
  - Replace `boolean openObserver = (mode == GameMode.ONE_PLAYER_BOT) || spectator;`
  - With `boolean openObserver = spectator || (mode == GameMode.ONE_PLAYER_BOT && !Boolean.TRUE.equals(config.fogOfWar()));`
  - When `fogOfWar == true` in `1P vs Bot`: Seat 0 sees only `computeVisionSet(engine, 0)`, bot budget/center/crew outside vision are hidden as `"Fog"`, and `recentEvents` outside vision are redacted identically to `2P Online`. (Spectators still get `openObserver = true`.)

### 4.3 Client-Side Interactive Puzzle Missions (`/puzzles`)
- **Navigation & Route:**
  - Add `/puzzles` App Router page (`apps/web/src/app/puzzles/page.tsx`) linked from the Lobby header (`"Puzzles"` button alongside `"How to Play"`) and `/how-to-play`.
- **5 Progressive Missions (`apps/web/src/lib/puzzles.ts`):**
  1. **Mission 1 — First Expansion (Economy Basics):** `6×6` board, 5 turns, fixed budget `200`. Goal: Claim at least `3` territory tiles and end with `>= 1` tile having `deposit >= 80`. Teaches `move`, `invest`, `while`, `canmove`.
  2. **Mission 2 — Compound Harvest (Gold Vein):** `7×7` board with a `GOLD_VEIN` 2 hexes away, 6 turns. Goal: Reach `budget >= 1,200` by investing on the Gold Vein and collecting interest. Teaches `turn`, `int`, `deposit`, `collect`.
  3. **Mission 3 — Fog Sniper (Radar & Math):** `8×8` board with `fogOfWar = true` and a stationary Target Center (`deposit = 120`, no actions). Goal: Destroy the target within `6` turns using `opponent`, `nearby <dir>`, and `shoot`.
  4. **Mission 4 — Mountain Pathfinder (`OBSTACLE` + `canmove`):** `8×8` board with `OBSTACLE` wall separating Crew from a target `GOLD_VEIN` / enemy beacon. Goal: Navigate around obstacles without wasting budget hitting mountains and destroy/claim the objective within `8` turns.
  5. **Mission 5 — Tactical Duel (Mini Boss):** `10×10` board with terrain + `fogOfWar` against a pre-configured `NORMAL` local bot script (mirroring `BotPlanLibrary.NORMAL` with `canmove` obstacle routing). Goal: Defeat the bot's City Center within `25` turns.
- **Local Multi-Turn Puzzle Runner (`apps/web/src/lib/puzzleEngine.ts`):**
  - Reuses Phase 2's TypeScript AST parser/evaluator (`hexscriptValidator.ts` + `turnSimulator.ts`) inside a full multi-turn state machine (`LOBBY/PLANNING -> EXECUTING -> VICTORY / FAILED`), supporting `X1`/`X2`/`X4`/`INSTANT`, `Pause/Resume`, **`Step (+1 Action)`**, live variable watch, `currentExecutingLine`, and Fog-of-War projection matching `RoomViewProjection`.
  - Provides **"Hint"** toggle (collapsible progressive hint per mission) and **"Load Solution Outline"** (optional starter scaffold, not full answer).
  - Persists solved mission IDs and best turn count in `localStorage` (`hexscript.puzzles.v1`).

---

## 5. What's Left to the Builder

- Exact SVG rock/diamond icon paths and color tokens for `OBSTACLE` and `GOLD_VEIN` in `HexBoard.tsx`.
- Exact coordinate layouts and scripted enemy plans for the 5 puzzle definitions in `puzzles.ts` (verified by unit tests in `puzzleEngine.test.ts` that reference solutions pass within the turn limit).
- Ensuring `GameConfig` constructor overloads and JSON deserialization remain backwards-compatible across all Phase 1, 2, and 3 fields (`minSpawnDistance`, `maxTurns`, `enableTerrain`, `fogOfWar`).
