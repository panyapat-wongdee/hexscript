# Phase 4: Gameplay Polish, IDE Debugger, 4-Tier Bots & Board UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade HexScript with intuitive 4-tier bot difficulties (`EASY`, `NORMAL`, `HARD`, `EXPERT`), live viewer-scoped IDE debugging (`myVariables` + executing line highlight + Cheat Sheet + saved scripts + shortcuts), board VFX/pan-zoom/hover-tooltip/SFX, and smoother lobby controls (`Quick Duel`/`Standard`/`Mega Map` presets, editable Room Browser callsign, and `LOBBY` Bot Fill).

**Architecture:** Extend `RoomViewResponse` with strictly viewer-scoped `myVariables` and `currentExecutingLine` derived from AST line numbers tracked by `PlanExecutor` and `GameSession`, while adding one REST fallback endpoint (`POST /api/rooms/{roomId}/bot-fill`) for Seat 0 in `2P Online` lobbies. Build all client ergonomics (Monaco decorations, `localStorage` script library, procedural Web Audio SFX, SVG VFX, wheel zoom/drag-pan) cleanly inside existing Next.js components and Zustand store contracts.

**Tech Stack:** Java 25, Spring Boot 4 (`spring-boot-starter-webmvc`, `spring-boot-starter-websocket`), Gradle 9 / JUnit 5, Next.js 16, React 19, TypeScript, Tailwind CSS v4, Monaco Editor, Zustand 5, Vitest.

**Spec:** [2026-11-27-phase4-ide-vfx-bots-design.md](file:///d:/my%20resume%20profile/Game/docs/superpowers/specs/2026-11-27-phase4-ide-vfx-bots-design.md)

## Global Constraints

- Preserve existing HexScript grammar in `docs/language-spec.md`; never modify `apps/server/src/test/AllPlanTestFiles/*.txt`.
- Enforce strict privacy: `myVariables` and `currentExecutingLine` must belong solely to `viewerSeat`; `currentExecutingLine` must be `null` whenever `phase != EXECUTING` or `activeSeatIndex != viewerSeat`.
- Keep Fog-of-War intact: `HexBoard` hover tooltips and VFX must never display hidden deposit, owner, or unredacted coordinates on `FOG`/`HIDDEN` or redacted events.
- Credit only **Asst. Prof. Chinawat Isradisaikul** (`261200 OOP Programming`, Chiang Mai University); no legacy student names or local absolute machine paths in tracked files.
- Work in Windows PowerShell (`;` + `$LASTEXITCODE`, setting `$env:JAVA_HOME` for Gradle) and avoid `React` ESLint violations (`react-hooks/set-state-in-effect`, `@next/next/no-location-assign-relative-destination`).

## Review Focus

- **Executing line leak prevention:** Calling `viewForSeat(1)` while Seat 0 is in `EXECUTING` must yield `currentExecutingLine == null` and `myVariables` scoped only to Seat 1.
- **Bot Fill authorization & state safety:** Calling `POST /api/rooms/{roomId}/bot-fill` as Seat 1 (or in `INIT_PLANNING`/`REVISION`/`ONE_PLAYER_BOT`) must fail with `403`/`409` without mutating seats or mode.
- **Drag-pan vs click selection on HexBoard:** Dragging the board container by >5px must pan smoothly without triggering `onSelectTile` on pointer release, while normal clicks (<5px) still select hexes.
- **Shortcut isolation inside Monaco/inputs:** Pressing `Space` while focused inside `.monaco-editor`, `<input>`, `<textarea>`, or `<select>` must type normally and never run or pause a turn.
- **Malformed/full `localStorage` resilience:** Corrupt JSON under `"hexscript.savedScripts.v1"` or `"hexscript.sfxMuted.v1"` must fall back safely to empty list / `false` without throwing in SSR or client render.

---

### Task 1: Rename `BotDifficulty` to `EASY / NORMAL / HARD / EXPERT` & Add `EXPERT` Bot AI

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/bot/BotDifficulty.java`
- Modify: `apps/server/src/main/java/com/hexscript/bot/BotPlanLibrary.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/CreateRoomRequest.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/PlayerSeat.java`
- Test: `apps/server/src/test/java/com/hexscript/bot/BotPlanLibraryTest.java`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/room/TurnSchedulerTest.java`
- Test: `apps/server/src/test/java/com/hexscript/api/StompMultiRoomIntegrationTest.java`

**Interfaces:**
- Produces:
  - `enum BotDifficulty { EASY, NORMAL, HARD, EXPERT }` with helper `public String displayLabel()` (`"Easy"`, `"Normal"`, `"Hard"`, `"Expert"`).
  - `CreateRoomRequest.resolvedBotDifficulty()` defaulting `null` -> `BotDifficulty.NORMAL`.
  - `PlayerSeat.bot(int seatIndex, BotDifficulty difficulty)` displaying `"HexBot (" + resolved.displayLabel() + ")"` and defaulting `null` -> `BotDifficulty.NORMAL`.
  - `BotPlanLibrary.planSource(BotDifficulty)` / `planProgram(BotDifficulty)` supporting all 4 values including tactical `EXPERT` plan.

- [ ] **Step 1: Write failing tests for 4-tier `BotDifficulty` and `EXPERT` tactical bot**

Update `BotPlanLibraryTest.java` to assert all 4 difficulties (`EASY`, `NORMAL`, `HARD`, `EXPERT`) compile cleanly via `PlanParser.parse`, `BotDifficulty.NORMAL.displayLabel().equals("Normal")`, and a deterministic `EXPERT` bot simulation executes economy + expansion/combat actions against `GameEngine`. Update existing test references from `DEFENSIVE`/`BALANCED`/`AGGRESSIVE` to `EASY`/`NORMAL`/`HARD`.

- [ ] **Step 2: Run server unit tests to verify compilation fails on missing enum constants**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.bot.BotPlanLibraryTest --no-daemon`
Expected: FAIL because `EASY`, `NORMAL`, `HARD`, `EXPERT` and `displayLabel()` do not exist yet.

- [ ] **Step 3: Implement `BotDifficulty`, `BotPlanLibrary.EXPERT`, `CreateRoomRequest`, and `PlayerSeat`**

Update `BotDifficulty.java` with `EASY("Easy")`, `NORMAL("Normal")`, `HARD("Hard")`, `EXPERT("Expert")` and `displayLabel()`. Map `EASY` <- passive/defensive script, `NORMAL` <- balanced script, `HARD` <- raider/aggressive script, and author `EXPERT` tactical hunter script (up to 8 steps/turn, opportunistic low-budget `collect`, early `invest 60`, deterministic pursuit, optimal `10 ^ (nearby <dir> % 100 + 1)` adjacent finish + fallback pressure shot when rich). Update defaults in `CreateRoomRequest` and `PlayerSeat`.

- [ ] **Step 4: Run full server test suite to verify green**

Run: `.\apps\server\gradlew.bat -p apps/server test --no-daemon`
Expected: `BUILD SUCCESSFUL`, all tests pass.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src
git commit -m "feat(server): rename BotDifficulty to EASY/NORMAL/HARD/EXPERT and add EXPERT AI"
```

---

### Task 2: AST Execution Line Tracking & Viewer-Scoped Live Debugger State

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/Statement.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/ActionStmt.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/AssignStmt.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/IfStmt.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/ast/WhileStmt.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanParser.java`
- Modify: `apps/server/src/main/java/com/hexscript/lang/PlanExecutor.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/PlayerSeat.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/dto/RoomViewResponse.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
- Test: `apps/server/src/test/java/com/hexscript/lang/PlanExecutorTest.java` (or existing `lang` executor test)
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`

**Interfaces:**
- Consumes: Task 1 types.
- Produces:
  - `Statement.line()` (`default int line() { return 0; }` or record accessor `int line()`, preserving overloaded constructors without `line` parameter defaulting to `0`).
  - `PlanExecutor.currentLine()` returning 1-based `int` of last evaluated statement (`0` when finished or none).
  - `RoomViewResponse(..., Map<String, Integer> myVariables, Integer currentExecutingLine)` (plus backward-compatible canonical/overloaded constructor if any existing unit tests construct `RoomViewResponse` directly).

- [ ] **Step 1: Write failing tests for AST line tracking and private `myVariables` / `currentExecutingLine` projection**

Add tests verifying:
1. `PlanExecutor.currentLine()` tracks exact 1-based source line across multi-line `assign`, `if`, `while`, and `action` statements, and resets when finished.
2. `GameSession.viewForSeat(0)` during Seat 0's `EXECUTING` step returns `currentExecutingLine > 0` and Seat 0's `myVariables` sorted snapshot, whereas `viewForSeat(1)` in `2P Online` returns `currentExecutingLine == null` and never contains Seat 0's variables.

- [ ] **Step 2: Run targeted tests to verify failure**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.room.GameSessionTest --no-daemon`
Expected: FAIL due to missing `currentLine()`, `myVariables`, and `currentExecutingLine`.

- [ ] **Step 3: Implement AST `line` metadata, `PlanParser` capture, `PlanExecutor.currentLine()`, and `RoomViewProjection` fields**

Capture `tok.line()` in `PlanParser.parseBlock`/`parseIf`/`parseWhile`/`parseAssign`/`parseAction`. Update `PlanExecutor.nextAction()` to record `currentLine = stmt.line()` (and `wf.stmt.line()`) before evaluation, clearing `currentLine = 0` on completion. Record `activeSeat.setLastExecutedLine(...)` in `GameSession.stepSingleActionLocked` and clear on `finishTurnAndAdvanceLocked` / `markGameOverLocked`. Project `TreeMap` copy of `seats[viewerSeat].mutableVariables()` and conditional `currentExecutingLine` in `RoomViewProjection`.

- [ ] **Step 4: Run full server test suite to verify green**

Run: `.\apps\server\gradlew.bat -p apps/server test --no-daemon`
Expected: `BUILD SUCCESSFUL`, all tests pass.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src
git commit -m "feat(server): track AST executing line and project private myVariables for live debugger"
```

---

### Task 3: Lobby "Play vs Bot Instead" Conversion Endpoint

**Files:**
- Create: `apps/server/src/main/java/com/hexscript/api/dto/BotFillRequest.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/GameSession.java`
- Modify: `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java`
- Test: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
- Test: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`

**Interfaces:**
- Consumes: `BotDifficulty` (`NORMAL` default), `GameSession`, `RoomManager`, `RoomBroadcaster`.
- Produces:
  - `BotFillRequest(BotDifficulty botDifficulty)` with `resolvedBotDifficulty()`.
  - `GameSession.convertToBot(int callerSeat, BotDifficulty difficulty, long nowMs)`.
  - `RoomManager.convertLobbyToBot(String roomId, String seatToken, BotDifficulty difficulty) -> GameSession`.
  - `POST /api/rooms/{roomId}/bot-fill` (`X-Seat-Token` header, optional `BotFillRequest` JSON body) -> `200 OK` `RoomViewResponse` (and STOMP broadcast).

- [ ] **Step 1: Write failing tests for `POST /api/rooms/{roomId}/bot-fill` and `GameSession.convertToBot`**

Add tests covering:
- Seat 0 in `TWO_PLAYER_ONLINE` `LOBBY` converts Seat 1 to `HexBot (Hard)` -> room `mode` becomes `ONE_PLAYER_BOT`, `phase` becomes `INIT_PLANNING`, deadline initialized when `!unlimitedTimers`, returns `200 OK` `RoomViewResponse`.
- Calling on a room already in `INIT_PLANNING`, already `ONE_PLAYER_BOT`, missing/bad `X-Seat-Token` (`403`), or unknown room (`404`) returns appropriate error status (`409`/`403`/`404`).

- [ ] **Step 2: Run targeted tests to verify failure**

Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.api.RoomRestControllerTest --no-daemon`
Expected: FAIL (endpoint and method missing).

- [ ] **Step 3: Implement `BotFillRequest`, `GameSession.convertToBot`, `RoomManager.convertLobbyToBot`, and REST endpoint**

Make `GameSession.mode` mutable under `lock` (`mode()` accessor synchronized with `lock` or volatile/locked everywhere). In `convertToBot`, verify `callerSeat == 0`, `mode == GameMode.TWO_PLAYER_ONLINE`, `phase == TurnPhase.LOBBY`, and `!seats[1].isJoined()`; replace `seats[1]` with `PlayerSeat.bot(1, resolvedDifficulty)`, set `mode = GameMode.ONE_PLAYER_BOT`, `phase = TurnPhase.INIT_PLANNING`, set `phaseDeadlineEpochMs`, and touch `lastActivityEpochMs`. Wire `POST /api/rooms/{roomId}/bot-fill` in `RoomRestController` calling `broadcaster.broadcastRoomState(session)`.

- [ ] **Step 4: Run full server test suite & Gradle build check**

Run: `.\apps\server\gradlew.bat -p apps/server clean test --no-daemon`
Expected: `BUILD SUCCESSFUL`.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src
git commit -m "feat(server): add POST /api/rooms/{roomId}/bot-fill to convert 2P lobby to bot match"
```

---

### Task 4: Frontend Contracts, `localStorage` Saved Scripts & Procedural Web Audio SFX

**Files:**
- Modify: `apps/web/src/types/hexscript.ts`
- Modify: `apps/web/src/lib/api.ts`
- Modify: `apps/web/src/lib/storage.ts`
- Create: `apps/web/src/lib/sound.ts`
- Modify: `apps/web/src/stores/gameStore.ts`
- Test: `apps/web/src/lib/__tests__/api.test.ts`
- Test: `apps/web/src/lib/__tests__/storage.test.ts`
- Create: `apps/web/src/lib/__tests__/sound.test.ts`
- Test: `apps/web/src/stores/__tests__/gameStore.test.ts`

**Interfaces:**
- Produces:
  - `BotDifficulty = "EASY" | "NORMAL" | "HARD" | "EXPERT"`; `RoomViewResponse` with `myVariables: Record<string, number>` and `currentExecutingLine: number | null`; `BotFillRequest = { botDifficulty?: BotDifficulty | null }`.
  - `fillLobbyWithBot(roomId: string, seatToken: string, request?: BotFillRequest, signal?: AbortSignal): Promise<RoomViewResponse>` in `api.ts`.
  - `SavedScript = { id: string; name: string; script: string; updatedAt: number }`; `loadSavedScripts()`, `saveCustomScript(name, script)`, `deleteCustomScript(id)`, `loadSfxMuted()`, `saveSfxMuted(muted)` in `storage.ts`.
  - `playSfxCue(cue: SfxCue, muted: boolean): void` and `resumeSfxContext(): void` in `sound.ts` (`SfxCue = "move" | "invest" | "collect" | "shoot" | "relocate" | "error" | "victory" | "defeat"`).
  - `applySnapshot(snapshot: RoomViewResponse): void` action in `gameStore.ts` (so REST `bot-fill` updates store immediately even before STOMP frame arrives).

- [ ] **Step 1: Write failing unit tests for `fillLobbyWithBot`, `SavedScript` storage resilience, `sound.ts` SSR safety, and `gameStore.applySnapshot`**

Include Review Focus tests: malformed JSON in `"hexscript.savedScripts.v1"` returns `[]` cleanly; max-20 cap enforces newest retention; `playSfxCue` is a silent no-op when `muted === true` or `AudioContext` is undefined.

- [ ] **Step 2: Run Vitest on `lib` and `stores` tests to verify failure**

Run: `npm.cmd --prefix apps/web run test:run -- src/lib/__tests__/api.test.ts src/lib/__tests__/storage.test.ts src/lib/__tests__/sound.test.ts src/stores/__tests__/gameStore.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement TypeScript types, `fillLobbyWithBot`, storage helpers, `sound.ts`, and `gameStore.applySnapshot`**

Also update test fixtures referencing `"BALANCED"`/`"AGGRESSIVE"`/`"DEFENSIVE"` and `RoomViewResponse` mocks across `apps/web` tests (`api.test.ts`, `gameStore.test.ts`, `RoomBrowser.test.tsx`, `LobbyClient.test.tsx`, `PlayWorkspace.test.tsx`).

- [ ] **Step 4: Run Vitest & `typecheck` to verify pass**

Run: `npm.cmd --prefix apps/web run typecheck; if ($LASTEXITCODE -eq 0) { npm.cmd --prefix apps/web run test:run -- src/lib src/stores }`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src
git commit -m "feat(web): update types for 4-tier bots, debugger fields, bot-fill API, saved scripts, and SFX"
```

---

### Task 5: Lobby Smoothness — Archetype Presets, 4-Tier Bot Labels, Callsign Input & Lobby Bot Fill UI

**Files:**
- Modify: `apps/web/src/components/lobby/CreateRoomForm.tsx`
- Modify: `apps/web/src/components/lobby/RoomBrowser.tsx`
- Modify: `apps/web/src/components/lobby/LobbyClient.tsx`
- Modify: `apps/web/src/components/game/PlayerHudCards.tsx`
- Modify: `apps/web/src/components/game/RoomOverlays.tsx`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Test: `apps/web/src/components/lobby/__tests__/RoomBrowser.test.tsx`
- Test: `apps/web/src/components/lobby/__tests__/LobbyClient.test.tsx`
- Test: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`
- Test: `apps/web/src/app/__tests__/page.test.tsx`

**Interfaces:**
- Consumes: `BotDifficulty` (`EASY`, `NORMAL`, `HARD`, `EXPERT`), `fillLobbyWithBot`, `gameStore.applySnapshot`.
- Produces:
  - `CreateRoomForm`: 4 difficulty cards (`Easy · Passive`, `Normal · Balanced`, `Hard · Raider`, `Expert · Tactical Hunter`) + Match Archetype Presets (`Quick Duel`, `Standard`, `Mega Map`, `Custom`).
  - `RoomBrowser`: `joinCallsign` input passed into `onJoinRoom(room.roomId, callsign)` instead of hardcoded `"Commander 2"`.
  - `WaitingOpponentBanner`: Bot difficulty selector + `"Play vs Bot Instead"` button calling `onConvertToBot(difficulty)`.

- [ ] **Step 1: Write failing component tests**

Add tests verifying:
1. `CreateRoomForm` displays `Easy`, `Normal`, `Hard`, `Expert` options and clicking `"Quick Duel"` / `"Mega Map"` populates expected `rows`/`cols`/`initBudget` values while manual edits switch active preset pill to `"Custom"`.
2. `RoomBrowser` edits callsign `"Alice"` and passes `"Alice"` when clicking `Join Match`.
3. `WaitingOpponentBanner` renders `"Play vs Bot Instead"`, invokes `fillLobbyWithBot` with selected difficulty, and updates workspace to `1P vs Bot` / `INIT_PLANNING`.

- [ ] **Step 2: Run lobby & workspace Vitest specs to verify failure**

Run: `npm.cmd --prefix apps/web run test:run -- src/components/lobby src/components/game/__tests__/PlayWorkspace.test.tsx src/app/__tests__/page.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `CreateRoomForm`, `RoomBrowser`, `LobbyClient`, `PlayerHudCards`, `RoomOverlays`, and `PlayWorkspace` updates**

Keep `WaitingOpponentBanner` copy clear and responsive; disable Bot Fill button while request is in flight and surface `HexScriptApiError` on `workspace-error-banner` if conversion fails.

- [ ] **Step 4: Run Vitest & `lint` on touched scope**

Run: `npm.cmd --prefix apps/web run test:run -- src/components/lobby src/components/game/__tests__/PlayWorkspace.test.tsx src/app/__tests__/page.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src
git commit -m "feat(web): add 4-tier bot UI, match archetypes, room browser callsign, and lobby bot fill"
```

---

### Task 6: IDE Live Debugger, Variable Watch, Cheat Sheet Drawer, Saved Scripts & Shortcuts

**Files:**
- Create: `apps/web/src/components/game/HexScriptCheatSheet.tsx`
- Modify: `apps/web/src/components/game/HexScriptEditor.tsx`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Modify: `apps/web/src/app/globals.css`
- Test: `apps/web/src/components/game/__tests__/HexScriptEditor.test.tsx`
- Test: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`

**Interfaces:**
- Consumes: `myVariables`, `currentExecutingLine`, `loadSavedScripts`, `saveCustomScript`, `deleteCustomScript`.
- Produces:
  - `HexScriptEditor` new optional props: `myVariables?: Record<string, number>`, `currentExecutingLine?: number | null`, `viewerTelemetry?: { budget: number | null; crewRow: number | null; crewCol: number | null; centerDeposit?: number | null }`.
  - Collapsible `"Reference"` drawer inserting snippets into Monaco (or appending to draft fallback) + `"Save Script"` modal/inline bar managing `localStorage` custom scripts + `Ctrl/Cmd+Enter` keybinding + guarded `Space` shortcut in `PlayWorkspace`.

- [ ] **Step 1: Write failing tests for Variable Watch, executing line indicator, Cheat Sheet snippet insertion, Saved Scripts, and shortcut isolation**

Include Review Focus tests:
- Pressing `Space` with target inside `<input>` or `.monaco-editor` must NOT trigger `executeTurn` or `setPlayback`; pressing `Space` on document body during viewer's `REVISION` turn triggers `executeTurn`.
- Rendering `myVariables={{ steps: 2, opp: 14 }}` and `currentExecutingLine={5}` renders variable pills and executing-line indicator cleanly without errors even when `skipLocalMonacoBootstrap` is enabled.

- [ ] **Step 2: Run editor & workspace tests to verify failure**

Run: `npm.cmd --prefix apps/web run test:run -- src/components/game/__tests__/HexScriptEditor.test.tsx src/components/game/__tests__/PlayWorkspace.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `HexScriptCheatSheet`, `HexScriptEditor` debugger/saved-scripts/decorations, `PlayWorkspace` shortcuts, and Monaco CSS class in `globals.css`**

Use `editor.createDecorationsCollection` (guarded cleanly when unavailable) and clean up decorations on `currentExecutingLine == null` and unmount. Keep `HexScriptCheatSheet` concise covering Actions, Radar codes (`1..6`), Built-ins, Operator Precedence, and 4 quick-insert snippets.

- [ ] **Step 4: Run Vitest & `typecheck` to verify pass**

Run: `npm.cmd --prefix apps/web run typecheck; if ($LASTEXITCODE -eq 0) { npm.cmd --prefix apps/web run test:run -- src/components/game/__tests__/HexScriptEditor.test.tsx src/components/game/__tests__/PlayWorkspace.test.tsx }`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src
git commit -m "feat(web): add live script debugger, variable watch, cheat sheet, saved scripts, and shortcuts"
```

---

### Task 7: `HexBoard` VFX, Wheel Zoom / Drag-Pan, Hover Tooltip, Auto-Follow & SFX Toggle

**Files:**
- Modify: `apps/web/src/components/game/HexBoard.tsx`
- Modify: `apps/web/src/components/game/MatchHeader.tsx`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Modify: `apps/web/src/app/globals.css`
- Test: `apps/web/src/components/game/__tests__/HexBoard.test.tsx`
- Test: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`

**Interfaces:**
- Consumes: `playSfxCue`, `resumeSfxContext`, `loadSfxMuted`, `saveSfxMuted`, `TurnEventView[]`.
- Produces:
  - `BoardVfxEffect` type (`{ id: string; kind: "SHOOT" | "INVEST" | "COLLECT" | "RELOCATE" | "DEFEAT" | "VICTORY"; targetRow: number; targetCol: number; fromRow?: number; fromCol?: number; label?: string }`) rendered on `HexBoard` SVG overlay layer (`data-testid="hex-vfx-layer"`).
  - `HexBoard` wheel zoom (`50%`–`250%`), drag-pan (>5px threshold preserving tile click), `"Center Crew"` button, `"Follow Action"` toggle, and Fog-safe hover tooltip (`data-testid="hex-hover-tooltip"`).
  - `MatchHeader` mute/unmute audio toggle (`aria-label="Toggle sound effects"`).

- [ ] **Step 1: Write failing tests for hover tooltip Fog safety, drag-pan vs click threshold, VFX rendering, and SFX toggle**

Include Review Focus tests:
- Hovering a `FOG` tile displays `"Hidden in Fog"` and never leaks numeric deposit or owner.
- Simulating pointer drag >= 10px on board container pans scroll position without invoking `onSelectTile`, while pointer down + up < 5px selects the tile.
- Passing an active `SHOOT` VFX renders beam + floating damage label; unmuting/muting updates `MatchHeader` toggle and persisted `localStorage`.

- [ ] **Step 2: Run board & workspace tests to verify failure**

Run: `npm.cmd --prefix apps/web run test:run -- src/components/game/__tests__/HexBoard.test.tsx src/components/game/__tests__/PlayWorkspace.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `HexBoard` VFX layer/pan-zoom/tooltip/center-crew/follow-action, `MatchHeader` SFX toggle, `PlayWorkspace` event-diff VFX/audio trigger, and SVG animations in `globals.css`**

In `PlayWorkspace`, track processed event count via `useRef` initialized on first snapshot so opening an existing match never replays old SFX/VFX, and trigger VFX/SFX strictly for newly appended visible (`!event.redacted`) events during live updates. Parse numeric deltas cleanly from standard engine messages (e.g. `Shot (...) for N`, `Invested N`, `Collected N`).

- [ ] **Step 4: Run Vitest & `lint` to verify pass**

Run: `npm.cmd --prefix apps/web run lint; if ($LASTEXITCODE -eq 0) { npm.cmd --prefix apps/web run test:run -- src/components/game }`
Expected: 0 lint warnings/errors, all game tests PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src
git commit -m "feat(web): add HexBoard tactical VFX, wheel zoom, drag-pan, hover tooltip, and Web Audio SFX"
```

---

### Task 8: Documentation Sync & Full End-to-End Verification

**Files:**
- Modify: `README.md`
- Modify: `docs/architecture.md`

- [ ] **Step 1: Update `README.md` and `docs/architecture.md`**

Document 4-tier bots (`EASY`, `NORMAL`, `HARD`, `EXPERT`), `POST /api/rooms/{roomId}/bot-fill`, live IDE debugger (`myVariables`, `currentExecutingLine`, Cheat Sheet, saved scripts), board VFX/pan-zoom/SFX, and Match Archetype Presets while preserving attribution policy (**Asst. Prof. Chinawat Isradisaikul** only).

- [ ] **Step 2: Run full Backend verification**

Run (set `$env:JAVA_HOME` cleanly first):
`.\apps\server\gradlew.bat -p apps/server clean test bootJar --no-daemon`
Expected: `BUILD SUCCESSFUL`, 0 failures, 0 skipped tests.

- [ ] **Step 3: Run full Frontend verification**

Run:
`npm.cmd --prefix apps/web run lint; if ($LASTEXITCODE -eq 0) { npm.cmd --prefix apps/web run typecheck }; if ($LASTEXITCODE -eq 0) { npm.cmd --prefix apps/web run test:run }; if ($LASTEXITCODE -eq 0) { npx.cmd --prefix apps/web next build --webpack }`
Expected: 0 lint warnings/errors, TypeScript clean, all Vitest suites green, Next.js production build exits 0.

- [ ] **Step 4: Verify no forbidden leftovers and commit documentation**

Check `git status` and commit documentation updates (`docs: document Phase 4 IDE debugger, 4-tier bots, and board UX features`).
