# Phase 2 Frontend Implementation Plan — HexScript Gameplay UI & UX

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` to implement this plan task-by-task cleanly on `main`.
>
> **Environment Notes (Windows + PowerShell 5.1):**
> - Never use `&&` in PowerShell; use `;` or `if ($LASTEXITCODE -eq 0) { ... }`.
> - Use `npm.cmd` and `npx.cmd` instead of `npm` / `npx`.
> - Run `apps/web` checks from `apps/web` (`npm.cmd run lint; npm.cmd run typecheck; npm.cmd run test:run; npm.cmd run build`). If `next build` fails transiently inside Windows sandbox with `EPERM: operation not permitted, mkdir`, retry once per sandbox rules.
> - For Gradle (`apps/server`), set `$env:JAVA_HOME = 'C:\Program Files\Eclipse Adoptium\jdk-25.0.5.10002-hotspot'; $env:Path = "$env:JAVA_HOME\bin;$env:Path"` and run `.\gradlew.bat clean test bootJar --no-daemon`.

**Goal:** Build the complete, portfolio-grade **HexScript** interactive web gameplay UI in `apps/web` (`Next.js 16 + React 19 + Tailwind CSS v4 + shadcn/ui + Monaco Editor + Motion + Zustand + @stomp/stompjs`) integrated end-to-end with the Spring Boot 4.2 REST + STOMP backend, plus batch minor deferred polish items from Stack Upgrade.

**Architecture Highlights:**
- **Type-Safe Backend Mirroring:** Every TypeScript interface and union (`RoomViewResponse`, `TileView`, `PlayerSummaryView`, `TurnEventView`, `SyntaxCheckResponse`, `ApiErrorResponse`, `GameConfig`, `TurnPhase`, `PlaybackSpeed`) matches the exact Java `record` / `enum` contracts in `apps/server/src/main/java/com/hexscript/`.
- **Single Persistent STOMP Connection:** Managed centrally inside `src/stores/gameStore.ts` + `src/lib/stompClient.ts` (`X-Seat-Token` header on STOMP `CONNECT`, subscriptions on `/user/queue/state` & `/user/queue/errors`, immediate `/app/rooms/{roomId}/sync` on connect, clean teardown on unmount/room switch).
- **Zero-Drift Hex Geometry:** `src/lib/hexGeometry.ts` reproduces `HexGrid.java` flat-top **even-column downward parity (`col % 2 === 0`)** exactly so coordinates, neighbor rays, and troop animations align 1:1 with the server engine.
- **Offline/Bundled Monaco Editor:** Uses `@monaco-editor/react` configured with local `monaco-editor` package (`loader.config({ monaco })`, no public CDN) registering a custom `hexscript` Monarch tokenizer, autocomplete provider, `hexscript-dark` theme, and `setModelMarkers` squiggly diagnostics.
- **Fail-Safe Seat Sessions & Invite Flow:** Per-room `SeatToken` saved safely in browser `localStorage`; visiting `/play/[roomId]` without a local token automatically presents an inline Join Room card for `2P_ONLINE` matches.

---

## Task 1: Backend Type Contracts, REST Client, Session Storage, Presets & Repo Polish

**Files:**
- Create: `apps/web/src/types/hexscript.ts`
- Create: `apps/web/src/lib/api.ts`
- Create: `apps/web/src/lib/storage.ts`
- Create: `apps/web/src/lib/presets.ts`
- Create: `apps/web/src/lib/__tests__/api.test.ts`
- Create: `apps/web/src/lib/__tests__/storage.test.ts`
- Modify: `apps/web/src/lib/__tests__/env.test.ts` (move `vi.unstubAllEnvs()` from `beforeEach` to `afterEach`)
- Modify: `.gitignore` (add `apps/server/bin/` so Eclipse/IDE build output stays untracked)
- Modify: `apps/server/src/test/java/com/hexscript/api/StompMultiRoomIntegrationTest.java` (cache `RestTestClient` instance per test client URI instead of building per helper call)

**Requirements:**
1. **`src/types/hexscript.ts`:** Define exact TypeScript types matching `GameMode`, `BotDifficulty`, `TurnPhase`, `PlaybackSpeed`, `GameConfig`, `SyntaxDiagnostic`, `SyntaxCheckResponse`, `ApiErrorResponse`, `CreateRoomRequest`, `CreateRoomResponse`, `JoinRoomRequest`, `JoinRoomResponse`, `PlayerSummaryView`, `TileVisibility` (`"OWNED" | "ENEMY" | "NEUTRAL" | "SCOUTED" | "FOG"`), `TileType` (`"CITY_CENTER" | "TERRITORY" | "NEUTRAL" | "HIDDEN"`), `TileView`, `TurnEventView`, `RoomViewResponse`, `PlanSubmitRequest`, `AutoPlayRequest`, `PlaybackRequest`. Export `DEFAULT_GAME_CONFIG` (exact match to `GameConfig.defaults(true)`: `rows: 20, cols: 15, initPlanSeconds: 300, planRevSeconds: 1800, initBudget: 10000, initCenterDeposit: 100, revCost: 100, maxDeposit: 1000000, interestPct: 5, unlimitedTimers: true, maxStatementsPerTurn: 10000`) and `GAME_CONFIG_LIMITS`. Export `isSyntaxCheckResponse(payload)` and `isApiErrorResponse(payload)` type guards for `/user/queue/errors`.
2. **`src/lib/api.ts`:** Typed fetch wrapper using `getRuntimeEnv().apiUrl`:
   - `createRoom(request: CreateRoomRequest): Promise<CreateRoomResponse>` (`POST /api/rooms`)
   - `joinRoom(roomId: string, request?: JoinRoomRequest): Promise<JoinRoomResponse>` (`POST /api/rooms/${encodeURIComponent(normalizedId)}/join`)
   - `getRoom(roomId: string, seatToken: string): Promise<RoomViewResponse>` (`GET /api/rooms/${encodeURIComponent(normalizedId)}` with `X-Seat-Token`)
   - `validatePlan(script: string): Promise<SyntaxCheckResponse>` (`POST /api/plans/validate`)
   - Custom `HexScriptApiError extends Error` capturing `status`, `code`, `diagnostics`. Always trim/uppercase `roomId` when constructing paths. Handle non-JSON error responses gracefully.
3. **`src/lib/storage.ts`:** SSR-safe `localStorage` helpers (`saveSeatSession`, `loadSeatSession`, `clearSeatSession`, `listSavedRooms`) storing `{ roomId, seatToken, seatIndex, mode, playerName, savedAt }` under `hexscript.seat.<UPPERCASE_ROOM_ID>` plus `hexscript.lastRoomId`.
4. **`src/lib/presets.ts`:** Curated starter HexScript presets (`Starter Balanced`, `Aggressive Raider`, `Turtle Economy`, `Minimal Skip`) matching strict `Command := Assignment | Action` grammar (`if (...) then ... else ...`, `while (...) { ... }`, `done`, `move`, `invest`, `collect`, `shoot`, `opponent`, `nearby`).
5. **Polish fixes:**
   - In `apps/web/src/lib/__tests__/env.test.ts`, move `vi.unstubAllEnvs()` into `afterEach` and remove `beforeEach`.
   - In `.gitignore`, ignore `bin/` or `apps/server/bin/` cleanly.
   - In `StompMultiRoomIntegrationTest.java`, cache the `RestTestClient` instance cleanly so `createRoom` / `joinRoom` / `getRoom` helpers reuse it per test lifecycle.

**Verification:**
- Run `apps/web`: `npm.cmd run lint; npm.cmd run typecheck; npm.cmd run test:run`
- Run targeted backend test: `.\gradlew.bat -p apps/server test --tests com.hexscript.api.StompMultiRoomIntegrationTest --no-daemon`

---

## Task 2: Persistent STOMP Transport & Zustand Game Store

**Files:**
- Create: `apps/web/src/lib/stompClient.ts`
- Create: `apps/web/src/stores/gameStore.ts`
- Create: `apps/web/src/stores/__tests__/gameStore.test.ts`

**Requirements:**
1. **`src/lib/stompClient.ts`:** Thin, mockable wrapper around `@stomp/stompjs` `Client`:
   - Interface `StompConnectionOptions`: `{ wsUrl, roomId, seatToken, onConnect, onState, onErrorPayload, onStatusChange, onDisconnect }`
   - Interface `StompTransport`: `{ activate(): void; deactivate(): Promise<void> | void; publish(destination: string, body?: unknown): void; }`
   - Default implementation `createStompTransport(options)`: creates `new Client({ brokerURL: options.wsUrl, connectHeaders: { "X-Seat-Token": options.seatToken }, reconnectDelay: 2500, heartbeatIncoming: 10000, heartbeatOutgoing: 10000 })`, subscribes `/user/queue/state` and `/user/queue/errors`, sends `/app/rooms/${roomId}/sync` immediately in `onConnect`, parses JSON safely, and handles `onStompError` / `onWebSocketClose`.
2. **`src/stores/gameStore.ts`:** Zustand store (`useGameStore`, plus injectable `createGameStore` factory for isolated tests!) holding:
   - Connection & Room state: `roomId`, `seatToken`, `connectionStatus` (`"idle" | "connecting" | "connected" | "reconnecting" | "disconnected" | "error"`), `room` (`RoomViewResponse | null`), `errorBanner` (`{ code?: string; message: string } | null`).
   - Editor & Diagnostics state: `draftPlan` (`string`), `isDirty` (`boolean`), `validating` (`boolean`), `serverDiagnostics` (`SyntaxDiagnostic[]`), `liveDiagnostics` (`SyntaxDiagnostic[]`), `selectedTile` (`{ row: number; col: number } | null`), `highlightedTile` (`{ row: number; col: number } | null`).
   - Actions:
     - `connectRoom(roomId, seatToken)`: deactivates any prior transport first (guaranteeing max 1 active STOMP client), optionally hydrates via `getRoom` first if needed or connects STOMP (`wsUrl` + `X-Seat-Token`), syncs `draftPlan` from `room.myPlan` on first snapshot or whenever `!isDirty`!
     - `disconnectRoom()`: cleans up active transport and resets transient room state cleanly.
     - `setDraftPlan(script: string)`: updates `draftPlan`, marks `isDirty = draftPlan !== (room?.myPlan ?? "")`, clears stale `serverDiagnostics`.
     - `validateDraftPlan()`: calls `api.validatePlan(draftPlan)` -> sets `liveDiagnostics` cleanly (ignoring out-of-order stale responses if `draftPlan` changed mid-flight!).
     - `submitPlan()`: publishes `/app/rooms/${roomId}/plan` with `{ script: draftPlan }`, clears `isDirty` once confirmed via matching state snapshot or optimistically marks clean on server push where `myPlan === draftPlan`.
     - `executeTurn()`, `setAutoPlay(enabled)`, `setPlayback(paused, speed)`, `syncRoom()`: publish to exact `/app/rooms/${roomId}/...` destinations.
     - `selectTile(coord | null)`, `highlightTile(coord | null)`, `clearError()`.
   - When `/user/queue/errors` delivers `SyntaxCheckResponse`, write `diagnostics` to `serverDiagnostics` AND set readable `errorBanner` (`"Construction plan contains syntax errors"`). When `ApiErrorResponse` arrives, set `errorBanner` (and `serverDiagnostics` if non-empty).

**Verification:**
- `npm.cmd run lint; npm.cmd run typecheck; npm.cmd run test:run` (all `gameStore.test.ts` cases passing).

---

## Task 3: UI Primitives, Lobby Home (`/`), and `/how-to-play` Documentation Route

**Files:**
- Create: `apps/web/src/components/ui/input.tsx`
- Create: `apps/web/src/components/ui/label.tsx`
- Create: `apps/web/src/components/ui/tabs.tsx`
- Create: `apps/web/src/components/ui/switch.tsx`
- Create: `apps/web/src/components/lobby/CreateRoomForm.tsx`
- Create: `apps/web/src/components/lobby/JoinRoomForm.tsx`
- Create: `apps/web/src/components/lobby/LobbyClient.tsx`
- Modify: `apps/web/src/app/globals.css` (custom scrollbar & subtle hex-grid background pattern utility)
- Modify: `apps/web/src/app/page.tsx` (render tactical Lobby landing shell + `<LobbyClient />`, link to `/how-to-play`)
- Create: `apps/web/src/app/how-to-play/page.tsx`
- Update: `apps/web/src/app/__tests__/page.test.tsx`
- Create: `apps/web/src/components/lobby/__tests__/LobbyClient.test.tsx`
- Create: `apps/web/src/app/how-to-play/__tests__/page.test.tsx`

**Requirements:**
1. **UI Primitives (`input`, `label`, `tabs`, `switch`):** Clean React 19 + Tailwind v4 accessible primitives matching `button.tsx`/`card.tsx`/`badge.tsx` aesthetic (`dark` obsidian-slate & emerald-teal).
2. **`CreateRoomForm.tsx`:**
   - Player Name (default `"Commander 1"` or placeholder `"Player 1"`), Mode selector (`1P vs Bot` | `2P Online`), Bot Difficulty (`BALANCED`, `AGGRESSIVE`, `DEFENSIVE` — visible in `1P vs Bot`), Timers mode (`Unlimited Timers` switch; when off, shows `initPlanSeconds` & `planRevSeconds`), collapsible Advanced Match Rules (`rows` 4-30, `cols` 4-30, `initBudget`, `initCenterDeposit`, `revCost`, `maxDeposit`, `interestPct`, `maxStatementsPerTurn`) with client-side bounds matching `GameConfig`.
   - Submits `createRoom(...)`, saves session via `saveSeatSession(...)`, pushes to `/play/${created.roomId}`. Displays inline accessible error banner on rejection.
3. **`JoinRoomForm.tsx`:**
   - Accepts optional `initialRoomId` (from `?join=ROOMID` query param in browser!). Room ID input auto-trimmed & uppercased; Player Name input; submits `joinRoom(roomId, { playerName })`, saves session via `saveSeatSession(...)`, pushes to `/play/${joined.roomId}`.
4. **`LobbyClient.tsx`:**
   - Hosts Create Match / Join Room tabs, quick "Resume Recent Room" card if `loadSavedLastRoom()` finds a valid stored session (plus Clear button), and a concise feature strip highlighting Custom AST Engine, Fog-of-War, and Live Monaco Diagnostics.
5. **`/how-to-play/page.tsx`:**
   - Server/static-friendly App Router page with link back to `/` (`Back to Lobby`), sections for:
     - Match Lifecycle (`LOBBY`, `INIT_PLANNING`, `REVISION`, `EXECUTING`, `GAME_OVER`)
     - HexScript Syntax & Grammar (`if/then/else`, `while`, `move/invest/collect/shoot/relocate/done`, 6 directions `up/upright/downright/down/downleft/upleft`, `opponent`/`nearby` 6-digit encoding, built-in read-only variables `rows, cols, currow, curcol, budget, deposit, int, maxdeposit, random`)
     - Visual Guide showcasing `/howToPlay/*.png` screenshots (`main.png`, `configuration.png`, `constructionPlanP1.png`, `constructionPlanP2.png`, `editPlan.png`, `territory.png`, `betweenTurn.png`, `finish.png`).

**Verification:**
- `npm.cmd run lint; npm.cmd run typecheck; npm.cmd run test:run; npm.cmd run build`

---

## Task 4: HexGrid Geometry & Interactive SVG + Motion `HexBoard`

**Files:**
- Create: `apps/web/src/lib/hexGeometry.ts`
- Create: `apps/web/src/components/game/HexBoard.tsx`
- Create: `apps/web/src/components/game/TileInspector.tsx`
- Create: `apps/web/src/lib/__tests__/hexGeometry.test.ts`
- Create: `apps/web/src/components/game/__tests__/HexBoard.test.tsx`

**Requirements:**
1. **`src/lib/hexGeometry.ts`:**
   - Implements flat-top hexagonal layout matching `HexGrid.java` **even-column downward parity (`col % 2 === 0`)**:
     - `hexWidth = 2 * size`, `hexHeight = Math.sqrt(3) * size`, `colStep = 1.5 * size`.
     - `cx(col) = padding + size + col * colStep`
     - `cy(row, col) = padding + hexHeight * 0.5 + row * hexHeight + (col % 2 === 0 ? hexHeight * 0.5 : 0)`
     - `hexPolygonPoints(cx, cy, size)` returning formatted SVG polygon `points` string for flat-top hexagon (`0, 60, 120, 180, 240, 300` deg).
     - `computeBoardMetrics(rows, cols, size = 28)` returning `width`, `height`, `hexWidth`, `hexHeight`.
     - Coordinate display matches `GameEngine.SeatContext.curRow()/curCol()` (`0 .. rows - 1`, `0 .. cols - 1` 0-based `(row, col)`).
2. **`src/components/game/HexBoard.tsx`:**
   - Renders responsive zoomable/scrollable SVG board (`viewBox` scaled cleanly to `rows x cols` up to `30x30`) with toolbar (`Zoom In`, `Zoom Out`, `Fit Board`, plus visual Fog-of-War & Territory Legend).
   - Color & icon encoding per `TileView`:
     - `OWNED` (`viewerSeat`): emerald/teal surface & crisp border (`CITY_CENTER` shows crown/beacon ring; deposit text rendered clearly).
     - `ENEMY` or (`SCOUTED` with `ownerSeat !== null && ownerSeat !== viewerSeat`): amber/rose enemy styling (`CITY_CENTER` shows enemy citadel marker).
     - `NEUTRAL` or (`SCOUTED` with `ownerSeat === null`): slate border + deposit badge if `deposit > 0`.
     - `FOG` (`type === "HIDDEN"`): deep obsidian matte fill + subtle dashed outline + `?` glyph.
   - Renders visible **City Crew** tokens from `players` where `crewRow !== null && crewCol !== null` using `motion.g` animated to target `(cx, cy)` (`animate={{ x, y }}`) with clear seat indicator (`P1`/`P2` or `You`/`Bot`).
   - Clicking any hex calls `onSelectTile({ row, col })`; renders crisp selection ring around `selectedTile` and subtle pulse ring around `highlightedTile`.
3. **`src/components/game/TileInspector.tsx`:**
   - Compact telemetry strip/card showing selected tile's 0-based coordinate (`currow`, `curcol`), Visibility status (`OWNED` / `SCOUTED` / `FOG` / `NEUTRAL` / `ENEMY`), Tile Type (`CITY_CENTER` / `TERRITORY` / `NEUTRAL` / `HIDDEN`), Owner name (or `"Unclaimed"` / `"Hidden in Fog"`), Deposit (`"Hidden"` when `null`), and whether a visible City Crew is currently stationed there.

**Verification:**
- `npm.cmd run lint; npm.cmd run typecheck; npm.cmd run test:run`

---

## Task 5: Custom Monaco HexScript IDE (`HexScriptEditor`) with Syntax Highlighting & Diagnostics

**Files:**
- Create: `apps/web/src/lib/hexscriptLanguage.ts`
- Create: `apps/web/src/components/game/HexScriptEditor.tsx`
- Create: `apps/web/src/lib/__tests__/hexscriptLanguage.test.ts`
- Create: `apps/web/src/components/game/__tests__/HexScriptEditor.test.tsx`

**Requirements:**
1. **`src/lib/hexscriptLanguage.ts`:**
   - Constants: `HEXSCRIPT_LANGUAGE_ID = "hexscript"`, `HEXSCRIPT_THEME_ID = "hexscript-dark"`, `HEXSCRIPT_KEYWORDS`, `HEXSCRIPT_ACTIONS`, `HEXSCRIPT_DIRECTIONS`, `HEXSCRIPT_BUILTIN_VARS` (matching `PlanTokenizer` + `IdentifierExpr`: `rows`, `cols`, `currow`, `curcol`, `budget`, `deposit`, `int`, `maxdeposit`, `random`).
   - `registerHexScriptLanguage(monaco)`: idempotent registration helper (`registered` guard per Monaco instance):
     - Registers language `hexscript` + `#` comment config + `{ }` auto-closing pairs.
     - Registers `setMonarchTokensProvider`: comments (`#.*`), control keywords (`if`, `then`, `else`, `while`), actions (`done`, `relocate`, `move`, `invest`, `collect`, `shoot`), radar queries (`opponent`, `nearby`), directions (`up`, `upright`, `downright`, `down`, `downleft`, `upleft`), read-only built-in vars, identifiers, integer literals, arithmetic/power/assignment operators (`+ - * / % ^ =`).
     - Registers `defineTheme("hexscript-dark", ...)` matching HexScript obsidian/teal/amber palette.
     - Registers `registerCompletionItemProvider` for keywords, actions, directions, and read-only variables with brief documentation (`nearby <dir>` 100*distance + terrain encoding, etc.).
   - `toMonacoMarkers(diagnostics, model)` pure mapper turning `SyntaxDiagnostic[]` (`line`, `column`, `message`, clamped cleanly to model line/col bounds) into Monaco `IMarkerData[]` (`MarkerSeverity.Error`).
2. **`src/components/game/HexScriptEditor.tsx`:**
   - Configures `@monaco-editor/react` `loader.config({ monaco })` cleanly in browser/client mount without hitting any external CDN.
   - Controlled editor backed by `value`, `onChange`, `diagnostics`, `readOnly` (locked during `EXECUTING` or `GAME_OVER` or waiting turn if desired — allow editing draft locally anytime with clear note if submission is locked until your turn!), `phase`, `revCost`, `isDirty`, `validating`, `onValidate`, `onSubmitPlan`, `onApplyPreset`.
   - Preset selector (`HEXSCRIPT_PRESETS`) + `Check Syntax` button + `Submit Plan` button (`Submit Initial Plan` in `INIT_PLANNING`, `Revise Plan (-N budget)` in `REVISION` when `isDirty`, or `Re-apply Plan (0 cost)` when clean).
   - Interactive **Diagnostics Panel** underneath editor showing green `"No syntax issues"` badge or clickable `Line L:C — message` list that reveals & focuses that line in Monaco.

**Verification:**
- `npm.cmd run lint; npm.cmd run typecheck; npm.cmd run test:run`

---

## Task 6: Live Play Room Workspace (`/play/[roomId]`), HUD, Controls, Overlays & Action Feed

**Files:**
- Create: `apps/web/src/components/game/MatchHeader.tsx`
- Create: `apps/web/src/components/game/PlayerHudCards.tsx`
- Create: `apps/web/src/components/game/PlaybackControls.tsx`
- Create: `apps/web/src/components/game/ActionFeed.tsx`
- Create: `apps/web/src/components/game/RoomOverlays.tsx`
- Create: `apps/web/src/components/game/PlayWorkspace.tsx`
- Create: `apps/web/src/app/play/[roomId]/page.tsx`
- Create: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`

**Requirements:**
1. **`MatchHeader.tsx`:**
   - Displays Room Code (`roomId`), Copy Invite Link button (`/?join=ROOMID` + toast/copied indicator), Mode badge (`1P vs Bot` / `2P Online`), Phase badge (`LOBBY`, `INIT_PLANNING`, `REVISION`, `EXECUTING`, `GAME_OVER`), Real Turn / Total Turn counter, **live countdown timer** derived from `phaseDeadlineEpochMs` (ticking every 250ms when `!unlimitedTimers && phaseDeadlineEpochMs !== null`, formatted `MM:SS`, urgent color `< 15s`; shows `Unlimited` pill otherwise), Connection badge, and Back to Lobby link.
2. **`PlayerHudCards.tsx`:**
   - Cards for Seat 0 & Seat 1 showing Active Turn ring (`activeSeatIndex === seatIndex`), `"You"` pill on `viewerSeat`, Bot badge + difficulty, Budget (`${player.budget}` or `"Hidden (Fog)"` when `budget === null`), Owned Regions (`ownedRegionCount`), City Center (`(row, col)` 0-based or `"Hidden"` when `null`), Initial Plan ready check (`submittedInitialPlan`), Auto-Play badge, and Defeated badge.
3. **`PlaybackControls.tsx`:**
   - `Run Turn` primary button (enabled when `phase === "REVISION" && activeSeatIndex === viewerSeat`).
   - `Auto-Play` switch (`checked={viewerPlayer.autoPlay}`, disabled on `GAME_OVER`).
   - `Pause / Resume` toggle & `PlaybackSpeed` segmented buttons (`X1`, `X2`, `X4`, `INSTANT`), properly gated to match server permissions (`mode === "ONE_PLAYER_BOT"` -> Seat 0 always allowed; `2P_ONLINE` -> Seat 0 during `LOBBY`/`INIT_PLANNING`, active seat during `REVISION`/`EXECUTING`; disabled in `GAME_OVER`).
4. **`ActionFeed.tsx`:**
   - Scrollable feed of `recentEvents` (newest-first toggle or newest at top with turn pill), color-coded by `event.type`, displaying `event.message`, Fog-of-War badge when `event.redacted`, and clickable coordinate chip `(row, col)` (0-based matching `TileView` and `currow`/`curcol`) when `row !== null && col !== null` that selects & highlights the tile on `HexBoard`.
5. **`RoomOverlays.tsx`:**
   - **No-Token Inline Join Gate:** If visitor loads `/play/[roomId]` with no local `seatToken`, renders a clean Join Match card right in `/play/[roomId]` (plus link back to Lobby if room is 1P/full).
   - **Waiting for Opponent (`LOBBY`):** Clear banner with large monospace Room Code and Copy Invite Link button while Seat 1 hasn't joined yet.
   - **Game Over Summary (`GAME_OVER`):** Clean collapsible victory/defeat banner displaying Winner name, Seat 0 vs Seat 1 territory count, and `"New Match"` / `"Dismiss to Inspect Board"` buttons.
6. **`PlayWorkspace.tsx` & `src/app/play/[roomId]/page.tsx`:**
   - `page.tsx` awaits Next.js 16 `params` (`const { roomId } = await params;`) and renders `<PlayWorkspace roomId={decodeURIComponent(roomId).toUpperCase()} />`.
   - `PlayWorkspace.tsx` wires `useGameStore` lifecycle (`connectRoom` on mount/token ready, `disconnectRoom` on unmount), displays error banners cleanly, and arranges the responsive split tactical layout (`HexBoard` + `TileInspector` + `ActionFeed` + `PlayerHudCards` + `PlaybackControls` + `HexScriptEditor`).

**Verification:**
- `npm.cmd run lint; npm.cmd run typecheck; npm.cmd run test:run; npm.cmd run build`

---

## Task 7: Documentation Sync & Full Monorepo Verification

**Files:**
- Modify: `README.md` (mark Phase 2 `[x]`, document new web features & routes accurately, replace hardcoded `(85 tests passing)` with count-agnostic test suite description)
- Modify: `docs/architecture.md` (update `apps/web` section to reflect implemented Lobby, Play Workspace, Store, HexBoard, and Monaco IDE modules)

**Verification:**
- Frontend (`apps/web`): `npm.cmd run lint; npm.cmd run typecheck; npm.cmd run test:run; npm.cmd run build`
- Backend (`apps/server`): `.\gradlew.bat clean test bootJar --no-daemon` (with JDK 25 `JAVA_HOME`)
- Repo Hygiene Check: `git status` clean of unintended untracked artifacts; `AllPlanTestFiles/*.txt` untouched; no student personal names or local paths committed.
