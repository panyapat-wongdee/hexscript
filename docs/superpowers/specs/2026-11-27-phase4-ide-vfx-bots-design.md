# Phase 4 Design: Gameplay Polish, IDE Debugger, 4-Tier Bots & Board UX

**Date:** 2026-11-27  
**Status:** Approved (Ready for Planning / Implementation on explicit user start)  
**Sequence:** Approach 1 — Phase A of 2 (`Phase 4` before `Phase 5`)  
**Repo Scope:** `apps/server` (Java 25 / Spring Boot 4) + `apps/web` (Next.js 16 / TypeScript / Tailwind / Monaco)

---

## 1. Intent & Why

HexScript already has a working AST engine, multi-room WebSocket sync, Fog-of-War projection, Monaco editor, 3-room Render Free cap, and public Room Browser. However, playing and authoring scripts still feel dry and opaque in four areas:
1. Players cannot see their own HexScript variables or which line is executing during a turn, making debugging scripts blind guesswork.
2. Board actions (`shoot`, `invest`, `collect`, `relocate`) mutate numbers quietly with no projectile beams, pulse VFX, floating numbers, hover tooltips, or smooth mouse pan/zoom.
3. Bot difficulty uses style names (`DEFENSIVE`, `BALANCED`, `AGGRESSIVE`) instead of intuitive skill tiers and lacks a strong tactical tier.
4. Lobby friction exists when waiting alone in a `2P Online` room (no fallback to Bot), joining from the Room Browser (hardcoded callsign), or tuning match configs quickly.

Phase 4 upgrades the core coding + tactile gameplay loop without changing the WebSocket protocol architecture (full `RoomViewResponse` stays intact; Delta WS sync, Rematch, Post-Match Reveal, and Spectator Mode belong to Phase 5).

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Intuitive 4-Tier Bots:** Rename `BotDifficulty` to `EASY`, `NORMAL`, `HARD`, `EXPERT` with clear style subtitles (`Easy · Passive`, `Normal · Balanced`, `Hard · Raider`, `Expert · Tactical Hunter`) and add a verified `EXPERT` script in `BotPlanLibrary`.
- **Live IDE Script Debugger:** Track 1-based AST statement lines (`PlanParser` -> `PlanExecutor` -> `GameSession`), project `myVariables` and `currentExecutingLine` strictly for `viewerSeat` in `RoomViewResponse`, render a **Variable Watch** panel, and highlight the executing line in Monaco.
- **In-Editor Ergonomics:** Add a collapsible **HexScript Reference / Snippet Drawer**, **Custom Saved Scripts** persisted in `localStorage`, and workspace keyboard shortcuts (`Ctrl+Enter` validate/submit, guarded `Space` run/pause).
- **Board UX & Tactical VFX:** Add SVG VFX (crimson shoot beam + floating damage, invest/collect/relocate pulses & floating deltas), wheel zoom + drag-pan, "Center on Crew" & "Follow Action" controls, hover hex tooltip (Fog-safe), and procedural Web Audio SFX toggle.
- **Lobby & Config Smoothness:** Add Match Archetype presets (`Quick Duel`, `Standard`, `Mega Map`, `Custom`) in `CreateRoomForm`, editable callsign before joining in `RoomBrowser`, and an in-lobby **"Play vs Bot Instead"** action (`POST /api/rooms/{roomId}/bot-fill`) for Seat 0 waiting in `2P Online` `LOBBY`.

### Non-Goals (Deferred to Phase 5)
- In-room Rematch (`POST /api/rooms/{roomId}/rematch`), Post-Match Stats & Opponent Script Reveal.
- WebSocket Delta/Patch broadcasting (`RoomPatch` + `seq`).
- Spectator Mode (`allowSpectators`), 2P Quick Emotes/Chat, and Smart Lobby Auto-Refresh.
- Modifying the HexScript grammar (`docs/language-spec.md`) or `apps/server/src/test/AllPlanTestFiles/*.txt`.

### Anti-Goals
- Leaking `myVariables` or `currentExecutingLine` of Seat B to Seat A (must remain strictly `viewerSeat`-scoped and `null` on opponent turns).
- Revealing `FOG`/`HIDDEN` tile deposits or ownership in the hover tooltip.
- Keeping dual parallel `BotDifficulty` enum names or legacy UI labels once renamed.

---

## 3. Approaches Considered

1. **Approach 1 — Phased Modular Delivery on Existing REST + STOMP Contracts (Chosen):** Extend `RoomViewResponse` cleanly with viewer-scoped debug fields (`myVariables`, `currentExecutingLine`) and add one additive REST endpoint (`POST /api/rooms/{roomId}/bot-fill`) while keeping full-snapshot STOMP intact until Phase 5's Delta protocol overhaul. Trades touching `RoomViewResponse` again in Phase 5 for clean isolation and fast, low-risk verification of all UX/IDE/Bot features now.
2. **Approach 2 — Single Monolithic Release (Rejected):** Bundling Phase 4 UX/Bot/Debugger changes with Phase 5 Delta WS sync, Spectator seats, and Rematch into one ~35-file patch would tangle UI bugs with WebSocket state-diff edge cases.
3. **Approach 3 — Frontend-Only Polish (Rejected):** Cannot deliver `BotDifficulty` tier renaming, `EXPERT` bot logic, server-side AST line/variable debugging, or `LOBBY` bot conversion.

---

## 4. Detailed Architecture & Design

### 4.1 4-Tier `BotDifficulty` & `BotPlanLibrary` (`apps/server` + `apps/web`)
- **`BotDifficulty.java`:** Enum values become `EASY, NORMAL, HARD, EXPERT` (default when `null`: `NORMAL`, replacing `BALANCED`). No production deploy exists yet, so all server DTOs, `CreateRoomRequest`, `PlayerSeat.bot`, `BotPlanLibrary`, TypeScript `BotDifficulty` union (`"EASY" | "NORMAL" | "HARD" | "EXPERT"`), UI components, and tests migrate directly.
- **Seat Display Name (`PlayerSeat.bot`):** Human-friendly title format `"HexBot (Easy)"`, `"HexBot (Normal)"`, `"HexBot (Hard)"`, `"HexBot (Expert)"`.
- **UI Labels (`CreateRoomForm.tsx`, `RoomBrowser.tsx`, `PlayerHudCards.tsx`):**
  - `EASY` -> label `"Easy"`, hint `"Passive · Slow economy & border defense"`
  - `NORMAL` -> label `"Normal"`, hint `"Balanced · Steady expansion & counter-strikes"`
  - `HARD` -> label `"Hard"`, hint `"Raider · Fast sweeps & aggressive shots"`
  - `EXPERT` -> label `"Expert"`, hint `"Tactical Hunter · Efficient economy, aggressive expansion & lethal finishers"`
- **`BotPlanLibrary.java` Mapping:**
  - `EASY` <- former `DEFENSIVE` plan
  - `NORMAL` <- former `BALANCED` plan
  - `HARD` <- former `AGGRESSIVE` plan
  - `EXPERT` <- new curated HexScript strategy executing up to 8 loop steps/turn: collects efficiently when budget runs low (`budget < 300`), invests early (`invest 60`) on cheap unclaimed/low-deposit tiles (`deposit < 160` when `budget > 160`), chases spotted enemies deterministically, and shoots adjacent targets (`10 ^ (nearby <dir> % 100 + 1)`) using `nearby` distance/digit intelligence whenever affordable, with fallback harassment shot if rich (`budget > 500`). Must compile cleanly via `PlanParser.parse` and run cleanly against `GameEngine` in unit tests.

### 4.2 AST Execution Line Tracking & Live Variable Debugger
- **AST & Parser (`apps/server/.../lang/`):**
  - Add 1-based `int line` metadata (`0` = unspecified) to `AssignStmt`, `ActionStmt`, `IfStmt`, `WhileStmt` (keeping overloaded constructors with `line = 0` so existing tests compile unchanged).
  - `PlanParser` captures `tok.line()` from the statement's leading token.
- **Executor (`PlanExecutor.java`):**
  - Maintain `private int currentLine = 0;` updated immediately before evaluating `AssignStmt`, `ActionStmt`, `IfStmt` condition, or `WhileStmt` condition.
  - Expose `public int currentLine()`. Clear/reset appropriately on completion or step-limit exit.
- **Session & DTO Privacy (`GameSession.java`, `RoomViewResponse.java`, `RoomViewProjection.java`):**
  - Track `lastExecutedLine` per `PlayerSeat` (set during `stepSingleActionLocked` to `executor.currentLine()` when `nextOpt` executes, cleared to `null` when turn finishes / exits `EXECUTING`).
  - Extend `RoomViewResponse` with:
    - `Map<String, Integer> myVariables` — sorted `TreeMap` snapshot of `seats[viewerSeat].mutableVariables()` (empty map `{}` if none). Never contains the opponent's map.
    - `Integer currentExecutingLine` — returns `seats[viewerSeat].lastExecutedLine()` **if and only if** `phase == TurnPhase.EXECUTING && engine.activeSeatIndex() == viewerSeat` and line > 0; otherwise `null`. Zero opponent plan/line leak.
- **Frontend IDE Debugger (`apps/web`):**
  - Update `RoomViewResponse` TypeScript interface (`myVariables: Record<string, number>`, `currentExecutingLine: number | null`).
  - `HexScriptEditor.tsx`:
    - When `currentExecutingLine !== null`, apply a Monaco `createDecorationsCollection` line highlight (`hexscript-executing-line` CSS class + glyph indicator) and reveal that line gently; clear decorations whenever `currentExecutingLine === null` or unmount.
    - Render a compact **Variable Watch** bar/panel showing `myVariables` key-value pills alongside viewer's live built-in state (`budget`, `currow`, `curcol`, `deposit`) when `viewerPlayer` is joined.

### 4.3 In-Editor Cheat Sheet, Saved Scripts (`localStorage`) & Shortcuts
- **Collapsible Reference Drawer (`HexScriptEditor.tsx`):**
  - `"Reference"` toggle button in the editor header opens an inline/side drawer inside `HexScriptEditor` documenting Actions, `opponent`/`nearby` direction encoding (`1=up`..`6=upleft`), Built-in Variables, and Operator Precedence (`^` > `* / %` > `+ -`).
  - Clicking any snippet pill (e.g. `while loop`, `if-else`, `chase opponent`, `shoot adjacent`) inserts the snippet at the current Monaco cursor selection (or appends when Monaco isn't mounted in unit tests).
- **Custom Saved Scripts (`apps/web/src/lib/storage.ts`):**
  - Persist `SavedScript` records (`{ id, name, script, updatedAt }`) in `localStorage` under `"hexscript.savedScripts.v1"` (max 20 entries, SSR/quota-safe).
  - `HexScriptEditor` preset bar supports saving current draft with a name (`Save Script`), loading either built-in `HEXSCRIPT_PRESETS` or user saved scripts, and deleting user saved scripts.
- **Keyboard Shortcuts (`PlayWorkspace.tsx`, `HexScriptEditor.tsx`):**
  - `Ctrl+Enter` / `Cmd+Enter` inside editor invokes `onSubmitPlan` if `canSubmit && !submitDisabled`, otherwise invokes `onValidate`.
  - Global `Space` keydown listener on `PlayWorkspace` (explicitly ignored when target is inside `input`, `textarea`, `select`, `[contenteditable]`, or `.monaco-editor`) triggers `executeTurn` during viewer's `REVISION` turn, or toggles `paused` during `EXECUTING` (when `canControlPlayback` is true).

### 4.4 `HexBoard` VFX, Zoom/Pan, Hover Tooltip, Auto-Follow & Web Audio SFX
- **Ephemeral Action VFX (`HexBoard.tsx` + `PlayWorkspace.tsx`):**
  - Compare `room.recentEvents` across updates during `EXECUTING` (ignoring initial room load history). Whenever new visible events arrive (`!event.redacted` and `event.row !== null && event.col !== null`):
    - Derive target coordinate (`SHOOT` event carries target/outcome coordinates; origin is active player's `crewRow`/`crewCol` or previous crew coordinate tracked across snapshots).
    - Render an SVG overlay animation (~650ms auto-clearing):
      - `SHOOT`: crimson glowing line between shooter and target hex + floating `-<dmg>` badge.
      - `INVEST`: emerald expanding hex ring + `+$` / `+invest` pulse label.
      - `COLLECT`: lime/amber ring + `+collected` floating label.
      - `RELOCATE`: indigo double ring around relocated City Center.
      - `DEFEAT` / `VICTORY`: burst ring around affected City Center.
- **Wheel Zoom, Drag-Pan & Navigation Controls (`HexBoard.tsx`):**
  - Support `Ctrl+Wheel` (and mouse wheel inside board container with zoom lock or standard wheel zoom preventing page scroll) to zoom smoothly between `50%` and `250%`.
  - Support click-and-drag panning on `hex-board-scroll-container` (>5px movement threshold so clicking a hex tile still triggers `onSelectTile` cleanly).
  - Add toolbar controls: **"Center Crew"** (scrolls container to viewer's City Crew) and **"Follow Action"** toggle (default ON; automatically sets `highlightedTile` to the latest non-redacted action tile during `EXECUTING`).
- **Hover Tooltip (`HexBoard.tsx`):**
  - On hex hover, render a lightweight floating HUD badge inside the board container showing `(row, col)`, visibility/type, owner label, and deposit — strictly displaying `"Hidden in Fog"` for `FOG`/`HIDDEN` tiles.
- **Web Audio SFX (`apps/web/src/lib/sound.ts` + `MatchHeader.tsx`):**
  - Pure Web Audio API oscillator cue generator (`move`, `invest`, `collect`, `shoot`, `relocate`, `error`, `victory`, `defeat`), safe no-op in headless/test environments without `AudioContext`.
  - Persist mute toggle (`"hexscript.sfxMuted.v1"`, default unmuted `false`; lazily resumes `AudioContext` on user interaction) via a speaker toggle button in `MatchHeader`.

### 4.5 Lobby & Config Smoothness
- **Match Archetype Templates (`CreateRoomForm.tsx`):**
  - 4 clickable archetype pills above Mode/Advanced Rules:
    - `Quick Duel`: `8×8`, `initBudget: 5000`, `initCenterDeposit: 80`, `revCost: 50`, `interestPct: 6`, `unlimitedTimers: true`
    - `Standard`: `DEFAULT_GAME_CONFIG` (`20×15`, `10000`, `100`, `100`, `5%`)
    - `Mega Map`: `28×22`, `initBudget: 25000`, `initCenterDeposit: 200`, `revCost: 150`, `interestPct: 8`, `unlimitedTimers: true`
    - `Custom`: active automatically whenever the user edits any Advanced Rules field manually.
- **Room Browser Callsign Input (`RoomBrowser.tsx` + `LobbyClient.tsx`):**
  - Add an editable `"Join Callsign"` input in `RoomBrowser` (initialized to `"Commander 2"`, synced to `localStorage` optional or component state, max 32 chars) passed to `onJoinRoom(roomId, callsign)` instead of a fixed string.
- **In-Lobby Switch to Bot (`GameSession.java`, `RoomRestController.java`, `api.ts`, `RoomOverlays.tsx`):**
  - Add `POST /api/rooms/{roomId}/bot-fill` taking `X-Seat-Token` header and optional `{ botDifficulty }` body (`BotFillRequest`).
  - `RoomManager.convertLobbyToBot(roomId, seatToken, botDifficulty)`:
    - Requires valid Seat 0 token (`RoomAccessDeniedException` otherwise), `mode == TWO_PLAYER_ONLINE`, `phase == LOBBY`, and `!seats[1].isJoined()` (`IllegalRoomStateException` otherwise).
    - Converts Seat 1 to `PlayerSeat.bot(1, resolvedDifficulty)`, sets `mode = GameMode.ONE_PLAYER_BOT` under session `lock`, advances `phase = TurnPhase.INIT_PLANNING` (setting `phaseDeadlineEpochMs` unless `unlimitedTimers`), refreshes `lastActivityEpochMs`, broadcasts updated state over STOMP, and returns `RoomViewResponse` (`200 OK`).
  - `WaitingOpponentBanner` (`RoomOverlays.tsx` / `PlayWorkspace.tsx`) includes a compact difficulty picker + **"Play vs Bot Instead"** button wired through `X-Seat-Token` REST call + immediate store state update.

---

## 5. What's Left to the Builder

- Exact CSS animations/keyframes (`@keyframes` in `globals.css`) and SVG visual styling for shoot beams, floating badges, and Monaco active-line decorations.
- Exact `BotPlanLibrary.EXPERT` HexScript implementation details so long as it parses cleanly, plays noticeably stronger than `HARD`, and passes `GameEngine` deterministic match tests.
- Event parsing rules to derive shoot target coordinates or delta text cleanly from existing `TurnEvent` fields without altering `AllPlanTestFiles` behavior.
- Unit & integration test structure covering all new server endpoints, AST line/variable projection isolation, `localStorage` helpers, shortcut guards, VFX triggers, and Room Browser callsign.
