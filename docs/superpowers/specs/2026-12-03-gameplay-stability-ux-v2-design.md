# HexScript — 3-Phase Stability, UX & Gameplay v2 Design Specification

**Date:** 2026-12-03
**Baseline Commit:** `main` @ `3fa4237`
**Architecture Mode:** Serverless / Zero-DB (JVM In-Memory Authority + Client-Side `localStorage` & JSON Replay)
**Scope:** Full-stack (`apps/server` Java 25 / Spring Boot 4.2 + `apps/web` Next.js 16 / React 19 / TypeScript)

---

## 1. Intent & Why

HexScript already has a clean deterministic engine, STOMP delta sync, Fog of War, Terrain, Monaco editor, and a 5-mission puzzle mode. However, a deep full-stack audit revealed:
1. **Live-play stability bugs** that break matches in production (permanently stuck STOMP auto-reconnect in `@stomp/stompjs` v7, Bot AI unable to reach the opponent on the default `20×15` map, mid-match idle eviction during auto-play, unilateral Turn-0 rematch forfeit, timer clock-skew drift, and Fog-of-War spectator ghosting).
2. **Frontend & UX friction** that slows down play and hurts mobile usability (`HexBoard` re-rendering up to 900 SVG tiles on every hover, zoom-in shrinking small boards, Puzzle Follow Action broken, Monaco stealing scroll during execution, missing City Center HP in HUD, and a 6-panel vertical stack on mobile).
3. **Gameplay & language ceilings** that limit long-term fun (mandatory `else`, no unary `-`, 6-branch direction boilerplate instead of `move(d)`, static non-relocating Bots, only 3 terrain types, 5 short puzzles without star medals, and no way to save or replay matches).

This specification defines a 3-phase upgrade to make HexScript **rock-solid in live play**, **smooth and intuitive across desktop and mobile**, and **deeply fun and replayable**—without adding external database infrastructure.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Zero live-play blockers:** Reliable WebSocket reconnect, accurate cross-clock timers, safe room eviction/closure notifications, fair Rematch/Resign/AFK flows, Fog-safe spectating, and competitive Bots on all map sizes.
- **60fps-feel Board & Productive Editor:** Memoized SVG board rendering, intuitive camera/zoom/compass overlays, helpful Monaco hover/autocomplete/diagnostics, clear HUD telemetry, responsive audio, and mobile-friendly tabbed layout.
- **Deep Strategy & Replayability:** Ergonomic HexScript v2 (100% backward-compatible with v1), 3 new tactical terrain types, Territory Control victory, distinct Bot Personalities, a 10-mission 3-star Puzzle campaign, Quick-Play, and Zero-DB Match Replay (`/replay`).

### Non-Goals
- No external database (Postgres/SQLite/Redis), no user accounts/OAuth, no global server-side leaderboards.
- No horizontal multi-instance clustering (remains single-container Cloud Run compatible).
- No breaking changes to existing HexScript v1 scripts, existing REST room smoke tests, or existing CI jobs.

### Anti-Goals
- Do **not** break `RoomManagerTest.abandonedRoomEvictsAfter60Seconds...` or REST-only room lifecycle assumptions.
- Do **not** let backend and frontend language semantics (`PlanParser`/`PlanExecutor` vs `hexscriptValidator`/`turnSimulator`) drift out of sync.
- Do **not** clutter the gameplay screen with heavy modals or mandatory tutorials that block experienced players.

---

## 3. Approaches Considered

| Approach | Summary | Trade-offs | Decision |
|---|---|---|---|
| **A. Serverless / Zero-DB (Selected)** | Keep JVM in-memory room authority; store 3-star puzzle progress & recent match history (up to 20 matches) in browser `localStorage`; provide self-contained `.json` Export/Import and URL-hash Replay on `/replay`. | **Pros:** Zero extra infra/cost, preserves single-container `deploy/cloudrun-service.yaml`, fast CI & tests. **Cons:** Active rooms reset on server restart; no cross-device cloud sync. | **Selected by user** |
| **B. Stateful DB + Redis Backend** | Add Postgres/SQLite for match history/replays and Redis for STOMP pub/sub + session snapshots. | **Pros:** Survives restarts, central leaderboards, multi-instance scaling. **Cons:** Significant infra/cost/migration overhead, breaks simple Cloud Run setup. | Rejected |

---

## 4. Phase 1 — Stability, Live-Play Reliability & Bot AI Range Fixes

### 4.1 STOMP Auto-Reconnect Fix
- **Files:** `apps/web/src/lib/stompClient.ts`, `apps/web/src/components/game/MatchHeader.tsx`
- **Root Cause:** With `@stomp/stompjs` v7 and `reconnectDelay: 0`, a dropped WebSocket leaves `client.active === true`, so `setTimeout(() => client.activate(), delayMs)` is a no-op and the client stays stuck in `reconnecting` forever.
- **Design:**
  - In `createStompTransport`, before calling `client.activate()` inside the backoff retry timer, call `await client.deactivate()` (guarded against user-initiated permanent disconnect via a `disposed` flag) so `client.state` returns to `INACTIVE` before reactivating.
  - Increment `reconnectAttempt` reliably on each close while `!disposed`; when `reconnectAttempt > maxReconnectAttempts`, transition status to `"error"` with message `"Connection lost. Click Reconnect to try again."` so `MatchHeader` renders the manual `Reconnect` button.
  - Reset `reconnectAttempt = 0` on `onConnect` and trigger `/sync` recovery as today.

### 4.2 Server Clock-Skew Sync for All Timers
- **Files:**
  - Backend: `RoomViewResponse.java`, `RoomDeltaMessage.java`, `RoomBrowserResponse.java`, `RoomViewProjection.java`, `RoomManager.java`
  - Frontend: `apps/web/src/types/hexscript.ts`, `apps/web/src/stores/gameStore.ts`, `MatchHeader.tsx`, `PlayerHudCards.tsx`, `RoomOverlays.tsx`, `RoomBrowser.tsx`
- **Design:**
  - Add `long serverNowEpochMs` to `RoomViewResponse`, `RoomDeltaMessage`, and `RoomBrowserResponse`, populated from `clock.millis()`.
  - Add `clockOffsetMs: number` (default `0`) to `gameStore` (and local offset in `LobbyClient` for `RoomBrowser`). On every snapshot/delta/browser response with `serverNowEpochMs`, compute `clockOffsetMs = serverNowEpochMs - Date.now()`.
  - All countdown helpers use `const syncedNow = Date.now() + clockOffsetMs` when subtracting from `phaseDeadlineEpochMs`, `disconnectDeadlineEpochMs`, and `evictionDeadlineEpochMs`.

### 4.3 Active Match Idle Eviction, Configured TTLs & Room Close Push
- **Files:** `GameSession.java`, `RoomViewProjection.java`, `RoomManager.java`, `RoomBroadcaster.java`, `apps/web/src/stores/gameStore.ts`, `PlayWorkspace.tsx`
- **Design:**
  - **Idle Eviction Fix:** Change `GameSession.isEvictable(nowMs, idleTtlMs, finishedTtlMs)` so active matches check `nowMs - lastActivityEpochMs >= idleTtlMs` (instead of `ownerLastActivityEpochMs` alone). Ensure `stepExecutionLocked`, `startExecutingActiveSeatLocked`, and human actions all update `lastActivityEpochMs`.
  - **Configured TTL Alignment:** Pass `RoomManager`'s configured `idleTtlMs` and `finishedTtlMs` into `RoomViewProjection.project(...)` instead of hardcoding `600_000L, 60_000L` in `GameSession.viewForSeat`.
  - **Eviction Warning:** Update `evictionDeadlineLocked` to return `lastActivityEpochMs + idleTtlMs` during active play (or the earliest applicable deadline among abandoned/finished/idle), so `MatchHeader` displays its `< 120_000ms` closing warning accurately.
  - **Push Notification on Close/Evict:** Before `RoomManager.closeRoom` or `evictExpiredRooms` revokes seat tokens and clears baselines, call `broadcaster.broadcastRoomClosed(session, code, message)` sending a STOMP error frame (`ROOM_CLOSED` or `ROOM_EXPIRED`) to every connected seat and spectator.
  - **Frontend Handling:** Treat `ROOM_CLOSED` and `ROOM_EXPIRED` as fatal in `gameStore.ts`, clearing local seat/spectator credentials and presenting a clean terminal banner/overlay with a "Back to Lobby" button.

### 4.4 Resign, Rematch Consent & AFK Protection
- **Files:** `GameSession.java`, `RoomRestController.java`, `RoomWebSocketController.java`, `RoomViewResponse.java`, `RoomDeltaMessage.java`, `TurnEvent.java`, `RoomOverlays.tsx`, `MatchHeader.tsx`, `gameStore.ts`
- **Design:**
  - **Resign / Surrender:**
    - New endpoint `POST /api/rooms/{roomId}/resign` (header `X-Seat-Token`) and STOMP `/app/rooms/{roomId}/resign`.
    - Allowed for any human seat when `phase` is `INIT_PLANNING`, `EXECUTING`, or `REVISION_PLANNING`.
    - Marks the resigning player defeated, sets the opponent as winner, appends a `DEFEAT` event with detail `"Resigned"`, sets `phase = TurnPhase.GAME_OVER`, and broadcasts full unmasked final state.
    - UI: Add a "Resign" button with inline confirmation in `MatchHeader` (only shown to active players during play).
  - **Rematch Consent (2P Online):**
    - Add `List<Boolean> rematchReady` (length 2) to `RoomViewResponse` and `RoomDeltaMessage`.
    - In `1P vs Bot` (or after `continueVsBot`), `POST /rematch` resets immediately as today.
    - In `2P Online`, `POST /rematch` marks `rematchReady[callerSeat] = true` and broadcasts. If the opponent is disconnected, return `409 OPPONENT_DISCONNECTED` (UI shows "Opponent disconnected — Continue vs Bot instead"). When both `rematchReady[0]` and `rematchReady[1]` are `true`, reset the match, clear `rematchReady = [false, false]`, reset `speed = X1`, and **clear all `disconnectDeadlineEpochMs` to `null`** so stale GAME_OVER disconnect deadlines cannot trigger Turn-0 forfeit.
    - UI (`GameOverOverlay`): Show "Waiting for opponent..." when caller is ready, or "Opponent wants a rematch — Accept" when opponent is ready.
  - **AFK Consecutive Timeout Protection:**
    - Track `consecutiveRevisionTimeouts` per human seat (reset to `0` on any manual submit/skip/revision action).
    - When `unlimitedTimers == false` and a seat hits `2` consecutive revision timeouts, automatically enable `autoPlay = true` for that seat and emit a system notice in the Action Feed (`"<Player> switched to Auto-Play after 2 consecutive timeouts"`).

### 4.5 Spectator Fog Anti-Ghosting, Zombie Slot Cleanup & Minor Live-UI Fixes
- **Files:** `RoomViewProjection.java`, `GameSession.java`, `RoomManager.java`, `RoomRestController.java`, `RoomOverlays.tsx`, `PlayWorkspace.tsx`, `RoomBrowser.tsx`
- **Design:**
  - **Spectator Anti-Ghosting `[Design Call]`:** In `RoomViewProjection`, when `mode == TWO_PLAYER` and `config.fogOfWar() == true` and `phase != GAME_OVER`, set `openObserver = false` for spectators using a strict zero-info projection: spectators see static terrain (`NORMAL`, `GOLD_VEIN`, `OBSTACLE`, etc.) and public match metadata (turn number, phase, timers, player names), while all player-owned tile ownership/deposits, crew coordinates, budgets, and private events remain masked until `GAME_OVER`. Display a clear `"Fog of War Active — Full board reveals at Game Over"` banner in `PlayWorkspace` for spectators. (In `1P vs Bot` or when `fogOfWar == false`, spectators remain `openObserver = true`.)
  - **Zombie Spectator Cleanup:** Track `wsConnectedAtLeastOnce` and `joinedAtEpochMs` on `SpectatorEntry`. If a spectator never establishes a STOMP connection within `spectatorGraceMs` (10s), `evictExpiredSpectators` removes the slot automatically. (Human REST-created seats keep `connected = true` to preserve REST-only smoke tests.)
  - **JoinRoomGate Pre-Check:** On mounting `JoinRoomGate`, call `GET /api/rooms/{roomId}` (already rate-limited at 120/min) to inspect room status (`phase`, `openSeat`, `allowSpectators`, `spectatorCount`, `maxSpectators`) and disable unavailable Join/Spectate buttons with clear explanatory text before the user submits.
  - **Live-UI Bug Fixes:**
    - `PlayWorkspace.tsx`: Track `gameOverDismissedKey` using `${room.roomId}:${room.turnNumber}:${room.winnerSeat ?? "draw"}` instead of `room.stateSeq` so spectator join/leave does not reopen `GameOverOverlay`.
    - `RoomBrowser.tsx`: Allow closing a room from the lobby if the saved session is Seat 0 **or** if the room is in `SINGLE_PLAYER` / bot-filled mode where the saved seat is the sole human.

### 4.6 Bot AI `20×15` Range & Combat Fix
- **Files:** `apps/server/src/main/java/com/hexscript/bot/BotPlanLibrary.java`
- **Design:**
  - Fix the `20×15` spawn-distance reachability bug (`defaultMinSpawnDistance >= 9` vs old 2/4/6/8-step caps):
    - `EASY`: Moves toward spotted opponents (replacing the broken `RANDOM_MOVE_BLOCK` in the chase branch) with 4 steps/turn and gentle expansion.
    - `NORMAL`, `HARD`, `EXPERT`: Add safe `relocate` milestones (e.g., after expanding 4–6 steps toward the opponent/center with sufficient budget reserve, call `relocate` to advance the City Center forward base), enabling Bots to actually engage and destroy the opponent's City Center on `20×15` and `30×30` maps.
  - Fix `shootAdjacentBlock` over-spending: replace `10^(digits + 1)` with bounded damage scaled to budget reserve (e.g., `dmg = min(budget - 100, 10 ^ (nearby dir % 100) * 3)`) so bots don't burn `1,000` budget on a `100`-deposit tile.
  - Remove unused `t = t + 1` dead variable.

---

## 5. Phase 2 — Board Performance, Editor DX, Audio/HUD & Mobile UX Polish

### 5.1 HexBoard Performance, Camera & Visual Aids
- **Files:** `apps/web/src/components/game/HexBoard.tsx`, `TileInspector.tsx`, `PuzzleWorkspace.tsx`, `apps/web/src/app/globals.css`
- **Design:**
  - **Render Optimization:**
    - Memoize static hex layout geometry (`hexCenter`, `hexPolygonPoints`, SVG `viewBox` metrics) per `(rows, cols)` via `useMemo`.
    - Extract the SVG tile grid into a `React.memo` component `<HexTileGrid>` that does **not** depend on `hoveredCoord`.
    - Isolate hover tooltip state in a lightweight overlay component (positioned `absolute` instead of `sticky` to eliminate scroll-height jitter).
  - **Consistent Zoom & Camera Navigation:**
    - Track container width via `ResizeObserver` and compute `baseFitWidth`. Always render SVG width as `baseFitWidth * zoom` (never switching between `"100%"` and raw `metrics.width * zoom`), fixing the small-board zoom-shrink bug.
    - Wheel zoom: only intercept wheel when `event.ctrlKey || event.metaKey` (allowing normal page scrolling otherwise), and adjust scrollLeft/scrollTop to zoom around the cursor position.
    - Add 2-pointer touch pinch-to-zoom alongside existing single-pointer drag-pan.
  - **Coordinate & 6-Direction Compass Overlays:**
    - Add two toolbar toggle buttons (`Coords` and `Compass`, persisted in `localStorage`):
      - `Coords`: renders compact `r,c` labels on visible tiles.
      - `Compass`: draws subtle directional badges (`1:↑`, `2:↗`, `3:↘`, `4:↓`, `5:↙`, `6:↖`) on the 6 hexes adjacent to the viewer's City Crew.
  - **TileInspector Enhancements:**
    - Compute and display hex distance from viewer's crew, estimated `relocate` cost (`5 * dist + 10`), terrain effect summary, and a one-click **Copy `(r,c)`** button.
  - **Puzzle Follow-Action & VFX Scaling:**
    - In `PuzzleWorkspace.tsx`, maintain separate `highlightedTile` state for Follow Action and pass it to `HexBoard` (leaving `selectedTile` untouched for manual inspection), and read VFX `fromRow/fromCol` from the acting seat's previous crew coordinate.
    - Scale VFX CSS duration by `PlaybackSpeed` (`X1`: `650ms`, `X2`: `350ms`, `X4`: `180ms`, `INSTANT`: disabled) and disable animations under `@media (prefers-reduced-motion: reduce)`.

### 5.2 Monaco Editor DX Upgrades
- **Files:** `apps/web/src/components/game/HexScriptEditor.tsx`, `apps/web/src/lib/hexscriptLanguage.ts`, `apps/web/src/lib/hexscriptValidator.ts`, `apps/web/src/stores/gameStore.ts`, `PlayWorkspace.tsx`
- **Design:**
  - **Hover Documentation:** Register `monaco.languages.registerHoverProvider("hexscript", ...)` returning markdown docs (syntax, cost, return value, example) for all commands, built-in variables, directions, and functions.
  - **Context-Aware Autocomplete & Snippets:**
    - Detect preceding token (`move`, `shoot`, `nearby`, `canmove`) and prioritize direction completions.
    - Provide `InsertAsSnippet` templates with tabstops for `if (${1:cond}) then {\n\t$0\n}` and `while (${1:cond}) {\n\t$0\n}`.
    - Extract user-declared identifiers from the current editor buffer and include them in completions.
  - **Diagnostics Improvements:**
    - Populate `endColumn` on syntax/semantic diagnostics to span the full offending token instead of `startColumn + 1`.
    - Emit a **warning** diagnostic when assigning to read-only built-ins (`budget`, `rows`, `cols`, `currow`, `curcol`, `deposit`, `int`, `maxdeposit`, `random`, `opponent`, `turn`, `terrain`, `owner`, `centerdeposit`, `ownedcount`).
    - In `gameStore.ts`, retain the last `liveDiagnostics` during the 200ms debounce window instead of resetting to `[]` on every keystroke (eliminating the green flicker).
  - **Non-Intrusive Execution Line & Storage Caching:**
    - Only call `editor.revealLineInCenter(...)` when `!editor.hasTextFocus()` and the player does not have unsaved draft edits during `EXECUTING` (with a small "Auto-scroll line" toggle).
    - Load `savedScripts` via `useState` lazy initializer / explicit refresh callback rather than synchronous `localStorage.getItem` on every render.
  - **Expand Toggle & Optional Auto-Simulate:**
    - Add an **Expand / Collapse Editor** button (`340px` ↔ `65vh` / modal drawer).
    - Add an optional **Auto-Simulate** toggle (default off) in `PlayWorkspace` that re-runs the local dry-run simulator 500ms after edits when syntax is valid, and highlights the corresponding board arrow when hovering a simulated step.

### 5.3 HUD, ActionFeed, Audio & Keyboard Shortcuts
- **Files:** `PlayerHudCards.tsx`, `ActionFeed.tsx`, `PlaybackControls.tsx`, `MatchHeader.tsx`, `apps/web/src/lib/sound.ts`, `PlayWorkspace.tsx`, `PuzzleWorkspace.tsx`
- **Design:**
  - **PlayerHudCards:** Add **City Center HP (`centerDeposit`)** with a visual bar and make the City Center `(r,c)` badge clickable to focus/highlight the tile on `HexBoard`.
  - **ActionFeed:** Add filter pills (`All`, `Combat`, `Errors`, `Logs`), group events under subtle `Turn N` dividers, and add a `Copy Log` button.
  - **Web Audio Polish:**
    - Attach a one-time `pointerdown` / `keydown` listener in both workspaces to call `resumeSfxContext()` so the very first sound never clips.
    - Add a `0–100%` volume slider (persisted in `localStorage`) alongside Mute.
    - Add two new synthesized cues in `sound.ts`: `playTurnReady()` (soft rising chime on entering planning/revision) and `playUrgentTick()` (subtle pulse when `< 15s` remain).
  - **Shortcuts & Labels:**
    - Add tooltip on disabled `Step` button (`"Pause playback to step one action at a time"`).
    - Add `N` shortcut for `Step`, and wire `Space` / `Ctrl+Enter` / `N` in `PuzzleWorkspace.tsx` as well as `PlayWorkspace.tsx`.
    - Format `MatchHeader` phase pills into human-readable labels (`Waiting`, `Initial Planning`, `Executing`, `Revision`, `Game Over`).

### 5.4 Mobile & Tablet Responsive Layout
- **Files:** `PlayWorkspace.tsx`, `PuzzleWorkspace.tsx`, `MatchHeader.tsx`, `HexBoard.tsx`
- **Design:**
  - **`PlayWorkspace` (`< lg` / `< 1024px`):** Render a 3-tab switcher (`Board` | `Code` | `Intel` where `Intel` holds `PlayerHudCards` + `ActionFeed` + `TileInspector`) plus a sticky bottom action bar showing phase timer, `Simulate`, and primary CTA (`Submit Plan` / `Play-Pause`). Desktop (`>= lg`) keeps the full multi-panel layout.
  - **`PuzzleWorkspace` (`< lg`):** Collapse the mission sidebar `<aside>` into a compact top mission dropdown/selector bar, and enable the 2-column Board + Editor split starting at `lg` (`1024px`) instead of `xl` (`1280px`).
  - **Compact Toolbars:** Hide secondary button text labels below `sm` (`< 640px`) in `MatchHeader` and `HexBoard`, retaining icon + `aria-label` + tooltip.

---

## 6. Phase 3 — Gameplay Depth, HexScript v2, Bot Personalities, 3-Star Puzzles & Zero-DB Replay

### 6.1 HexScript v2 Language Upgrades (100% Backward-Compatible)
- **Files:**
  - Backend: `PlanLexer.java`, `PlanParser.java`, `PlanExecutor.java`, `GameContext.java`, `IdentifierExpr.java`, `AssignStmt.java`, `MoveStmt.java`, `ShootStmt.java`, `NearbyExpr.java`, `CanMoveExpr.java`, `LogStmt.java` (new), `TurnEvent.java`
  - Frontend: `hexscriptValidator.ts`, `hexscriptLanguage.ts`, `turnSimulator.ts`, `HexScriptCheatSheet.tsx`, `how-to-play/page.tsx`, `docs/language-spec.md`
- **Grammar & Semantics Additions:**
  1. **Optional `else`:** `if (expr) then stmt` is valid without `else`; `else stmt` remains supported with standard nearest-`if` binding.
  2. **Unary Minus (`-`):** Support prefix `-` in unary expression grammar (`-1`, `-x`, `-(a + b)`).
  3. **Dynamic Direction Expressions:**
     - `move(expr)` — evaluates `expr` to integer `1..6` (`1=up, 2=upright, 3=downright, 4=down, 5=downleft, 6=upleft`). Out-of-range values (`<1` or `>6`) act as a safe no-op (costing 0 budget, emitting no move).
     - `shoot(expr, amountExpr)` — dynamic direction + amount; out-of-range direction is a safe no-op.
     - `nearby(expr)` — dynamic direction query; out-of-range returns `0`.
     - `canmove(expr)` — dynamic direction passability check; out-of-range returns `0`.
     - Existing keyword forms (`move up`, `shoot upright 50`, `nearby down`, `canmove left` -> `downleft`/`upleft`) remain 100% valid.
  4. **New Read-Only Built-In Sensors:**
     - `terrain`: integer code of the crew's current tile (`0=NORMAL`, `1=GOLD_VEIN`, `2=OBSTACLE`, `3=FORTRESS`, `4=WATCHTOWER`, `5=RUIN`).
     - `owner`: ownership of the crew's current tile (`0=neutral`, `1=self`, `-1=enemy`).
     - `centerdeposit`: viewer's current City Center deposit.
     - `ownedcount`: total number of regions owned by viewer.
  5. **Debug `log <expr>` Statement:**
     - Costs `0` budget, does not end the turn, emits `TurnEvent.Type.LOG` with the evaluated integer value and source line.
     - Capped at `10` logs per turn per player to prevent log flooding.
     - Private to the acting player (redacted/omitted for the opponent in `RoomViewProjection`).
  6. **Read-Only Assignment Warning:** Assigning to any built-in identifier remains a safe no-op at runtime (preserving compatibility) while `hexscriptValidator.ts` surfaces a Monaco warning diagnostic.

### 6.2 New Terrain Types, Map Presets, Fog Fairness & Territory Control Win
- **Files:** `Terrain.java`, `Territory.java`, `GameConfig.java`, `GameEngine.java`, `RoomViewProjection.java`, `CreateRoomForm.tsx`, `HexBoard.tsx`, `TileInspector.tsx`, `turnSimulator.ts`
- **Design:**
  - **3 New Symmetric Terrain Types** (generated when `enableTerrain = true`, keeping 180° rotational symmetry and BFS connectivity):
    - `FORTRESS` (~4% of tiles): Incoming `shoot` damage against this tile is reduced by 50% (`effectiveDmg = dmg / 2`, minimum `1` if `dmg > 0`).
    - `WATCHTOWER` (~3% of tiles): While owned by a player, grants `+2` extra vision radius centered on that tile when `fogOfWar == true`.
    - `RUIN` (~3% of tiles): First player whose crew steps onto the tile claims a one-time `+500` budget bounty (emits a `COLLECT` / `RUIN_CLAIMED` event), after which the tile converts to `NORMAL`.
  - **Fog of War & Obstacle Radar Fairness:**
    - When `fogOfWar == true`, `opponent` and `nearby` rays stop at `OBSTACLE` tiles and only detect enemy tiles that are currently visible to the acting player (via crew/owned vision or `WATCHTOWER`). When `fogOfWar == false`, existing ray behavior is preserved for backward compatibility.
  - **Territory Control Victory `[Design Call]`:**
    - Add `int territoryWinPercent` to `GameConfig` (default `0` = disabled in `GameConfig.defaultConfig()` so existing unit tests stay green; valid range `0` or `50..90`).
    - Evaluated at the **end of each full round** (after Seat 1 completes the round, matching `maxTurns` fairness so Seat 1 always gets a counter-turn), starting on **Turn 6** (`turnNumber > 5`). If a player owns `>= territoryWinPercent%` of all non-`OBSTACLE` tiles at round end, increment their `territoryControlStreak`; otherwise reset it to `0`. Reaching `2` consecutive rounds (earliest possible win: end of Turn 7) triggers immediate victory (`WinReason.TERRITORY_CONTROL`).
    - Expose `String winReason` (nullable; e.g. `CENTER_DESTROYED`, `MAX_TURNS`, `TERRITORY_CONTROL`, `RESIGN`, `FORFEIT`) and `List<Integer> territoryControlStreak` (`[s0, s1]`) in `RoomViewResponse` and `RoomDeltaMessage`, rendering a live `1/2` control warning badge in `PlayerHudCards` and the exact win reason in `GameOverOverlay`.
  - **Lobby Map Presets (`CreateRoomForm.tsx`):**
    - *Gold Rush Frontier (Recommended Default in UI)*: `20×15`, `enableTerrain = true`, `fogOfWar = false`, `territoryWinPercent = 65`.
    - *Fog Ambush*: `16×16`, `enableTerrain = true`, `fogOfWar = true`, `territoryWinPercent = 65`.
    - *Blitz Arena*: `12×12`, `enableTerrain = true`, `fogOfWar = false`, `maxTurns = 40`, `territoryWinPercent = 60`.
    - *Classic Open*: `20×15`, `enableTerrain = false`, `fogOfWar = false`, `territoryWinPercent = 0`.

### 6.3 Bot Personalities & Adaptive Mid-Match Strategy
- **Files:** `BotPersonality.java` (new), `BotPlanLibrary.java`, `GameSession.java`, `CreateRoomRequest.java`, `CreateRoomForm.tsx`, `RoomViewResponse.java`
- **Design:**
  - Add optional `BotPersonality` enum (`BALANCED`, `RUSHER`, `ECONOMIST`, `FORTRESS`, `HUNTER`; default `BALANCED`) to room creation and bot-fill requests.
  - Author clean HexScript v2 templates (`move(d)`, `canmove(d)`, `terrain`, `centerdeposit`, `relocate`) for each personality:
    - `RUSHER`: Aggressive forward `relocate` + fast ray-hunt.
    - `ECONOMIST`: Seeks `GOLD_VEIN` (`terrain == 1`) & `RUIN` (`terrain == 5`), invests heavily before pushing.
    - `FORTRESS`: Prioritizes `FORTRESS` tiles (`terrain == 3`), defends City Center, counter-punches.
    - `HUNTER`: Prioritizes `WATCHTOWER` (`terrain == 4`) and precision `nearby(d)` sniping.
  - **Adaptive Mid-Match Swaps (`HARD` & `EXPERT`) `[Design Call]`:** At the start of `REVISION_PLANNING`, `GameSession` evaluates two fog-safe triggers (never reading hidden enemy state):
    1. *Defensive Switch:* bot's `centerDeposit < config.initCenterDeposit() / 2` -> switches to defensive reinforcement script.
    2. *Aggressive Push:* bot's `budget >= config.initBudget() * 3` -> switches to forward `relocate` push script.
    - The bot **fairly pays `config.revCost()`** to swap (skipping the swap if `budget < config.revCost()`), and enforces a **3-turn cooldown/hysteresis** before switching modes again or reverting to its base personality script so it never drains its budget oscillating.

### 6.4 Expanded 10-Mission Puzzle Campaign, 3-Star Rating & Modern Presets
- **Files:** `apps/web/src/lib/puzzles.ts`, `apps/web/src/lib/puzzleEngine.ts`, `apps/web/src/components/puzzles/PuzzleWorkspace.tsx`, `apps/web/src/lib/presets.ts`
- **Design:**
  - Expand `PUZZLES` from 5 to **10 missions**:
    1–5: Existing missions (updated hints to show clean v2 syntax where helpful; existing solutions remain valid).
    6. *Forward Base* (10×10, 10t — teaches `relocate` to bridge long distance).
    7. *Precision Strike* (8×8, 8t — teaches `nearby(d)` + `move(d)` + budget-efficient sniping).
    8. *Fortress Siege* (9×9, 12t — teaches `FORTRESS` damage reduction + `GOLD_VEIN` economy).
    9. *Watchtower Recon* (10×10, 12t — teaches `WATCHTOWER` vision expansion in `fogOfWar`).
    10. *Grandmaster Gauntlet* (12×12, 25t — Boss duel with Terrain, Fog, `RUIN`, and `relocate`).
  - **3-Star Rating System** (persisted in `localStorage` under `hexscript.puzzleProgress.v2`, auto-migrating v1 records):
    - ★1: Complete mission objective within `maxTurns`.
    - ★2: Complete within `parTurns`.
    - ★3: Complete within `parTurns` AND meet `star3Criteria` (`minBudgetRemaining` or `maxScriptLines`).
  - **Modernize `presets.ts`:** Update `starter-balanced`, `aggressive-raider`, and `turtle-economy` to use HexScript v2 (`>=`, `&&`, `canmove(d)`, `move(d)`, optional `else`) so every preset is terrain-safe and idiomatic.

### 6.5 Zero-DB Match Replay, Client Match History & Quick-Play
- **Files:**
  - Frontend: `apps/web/src/lib/replay.ts` (new), `apps/web/src/app/replay/page.tsx` (new), `apps/web/src/components/replay/ReplayWorkspace.tsx` (new), `RoomOverlays.tsx`, `LobbyClient.tsx`, `gameStore.ts`
  - Backend: `RoomRestController.java`, `RoomManager.java`
- **Design:**
  - **Zero-DB Match Replay (`HexScriptReplayV1`) `[Design Call]`:**
    - **Server-Built Unmasked Replay at `GAME_OVER` (Still Zero-DB):** During a match, `GameSession` keeps a lightweight in-memory replay log (initial board/terrain snapshot, config, players, and full unmasked turn-by-turn `TurnEvent` list—up to a safe cap of `2_000` events—plus final scripts & outcome). Once `phase == GAME_OVER`, `GET /api/rooms/{roomId}/replay` returns the unmasked `HexScriptReplayV1` JSON (accessible to seats & spectators until the room's normal 60s finished-TTL eviction). This guarantees complete, unmasked Fog-of-War replays even if a player refreshed their browser mid-match, without any database.
    - **Step-Level Playback & Storage:** On `GAME_OVER`, the frontend fetches `/replay` once and auto-saves up to `20` recent matches into `localStorage` (`hexscript.matchHistory.v1`, FIFO eviction, size-capped at 2 MB total to prevent quota errors). `ReplayWorkspace` replays action-step-by-step (with turn jump markers, Play/Pause, Step, Speed `X1..X4`, and Action Feed) by applying events cleanly onto the initial board snapshot.
    - On `GameOverOverlay`: provide **Watch Replay**, **Download `.json`**, and **Copy Share Link** (encodes deflate/base64url replay into URL `#replay=...` when `< 8 KB`, falling back to `.json` download guidance for large matches).
    - Dedicated `/replay` page: select from Local Match History, upload/paste a `.json` file, or open a `#replay=` link.
  - **Quick-Play (`POST /api/rooms/quick-play`):**
    - Accepts `{ playerName, fogOfWar?, enableTerrain? }`.
    - Atomically searches `RoomManager` for the oldest open `2P Online` room in `WAITING_FOR_PLAYER` (matching optional preferences if supplied) and joins Seat 1.
    - If no matching open room exists and room capacity permits, creates a new `2P Online` room with the recommended *Gold Rush Frontier* config and joins Seat 0.
    - Rate-limited alongside `POST /api/rooms` (`10/min`).
    - UI: Add a prominent **"Quick Play (2P)"** button at the top of `LobbyClient.tsx`.

---

## 7. What's Left to the Builder

- Exact visual styling, badge colors, and SVG iconography for `FORTRESS`, `WATCHTOWER`, and `RUIN` tiles (must remain high-contrast and colorblind-friendly).
- Exact sound synthesis waveforms/frequencies for `playTurnReady()` and `playUrgentTick()` in `sound.ts`.
- Exact par thresholds (`parTurns`, `star3Criteria`) for each of the 10 puzzle missions, verified by automated solver tests in `puzzleEngine.test.ts`.
- Internal helper decomposition and test file organization across `apps/server/src/test` and `apps/web/src/**/__tests__`.

---

## 8. Verification Criteria (Per Phase)

Every phase must pass before moving to the next:
1. `.\apps\server\gradlew.bat -p apps/server clean test bootJar --no-daemon` — 100% green, including new tests for every bug fix and v2 feature.
2. `npm.cmd --prefix apps/web run lint` — 0 errors, 0 warnings.
3. `npm.cmd --prefix apps/web run typecheck` — 0 errors.
4. `npm.cmd --prefix apps/web run test:run` — 100% green, including new tests for STOMP reconnect, clock skew, HexBoard memoization/zoom, Monaco diagnostics/hover, HexScript v2 validator/simulator parity, 10-mission 3-star puzzles, and Replay serialization.
5. `next build --webpack` — clean production build including new `/replay` route.
