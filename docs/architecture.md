# HexScript Architecture

This document describes the current **HexScript** full-stack architecture implemented across `apps/server` (**Java 25 LTS**, **Spring Boot 4.2.0**, **Gradle 9.9.3**) and `apps/web` (**Next.js 16**, **React 19**, **Tailwind CSS v4**, **shadcn/ui**, **Monaco Editor**, **Motion**, **Zustand**, **Vitest**), aligned with [the language specification](language-spec.md).

---

## 1. System Overview & Communication Flow

```mermaid
sequenceDiagram
    participant P1 as Player 1 (Browser)
    participant API as REST /api
    participant WS as STOMP /ws
    participant Sess as GameSession + TurnScheduler
    participant P2 as Player 2 / Bot

    P1->>API: POST /api/rooms (mode, config)
    API-->>P1: 201 { roomId, seatToken, seatIndex=0, mode, phase }
    P1->>WS: CONNECT (X-Seat-Token) + SUBSCRIBE /user/queue/state & /user/queue/errors
    opt 2P Online Mode
        P2->>API: POST /api/rooms/{roomId}/join
        API-->>P2: 200 { roomId, seatToken, seatIndex=1, mode, phase }
        P2->>WS: CONNECT (X-Seat-Token) + SUBSCRIBE /user/queue/state & /user/queue/errors
    end
    P1->>API: POST /api/plans/validate (optional live check)
    API-->>P1: { valid, diagnostics[] }
    P1->>WS: SEND /app/rooms/{roomId}/plan
    WS-->>P1: /user/queue/state (or /user/queue/errors on invalid plan)
    Sess->>Sess: TurnScheduler ticks deadlines & AST actions in EXECUTING
    Sess-->>P1: Private RoomViewResponse (myPlan + Fog-of-War)
    Sess-->>P2: Private RoomViewResponse (myPlan + Fog-of-War)
```

---

## 2. Backend Architecture (`apps/server` — `com.hexscript.*`)

The Spring Boot 4.2.0 backend runs on **Java 25 LTS** with **Virtual Threads** enabled (`spring.threads.virtual.enabled=true` in `application.properties`) and zero static game singletons.

### Entry & Configuration (`com.hexscript`, `com.hexscript.config`)
- **`HexScriptApplication`:** `@SpringBootApplication` entry point (match scheduling is managed on-demand by `TurnScheduler`).
- **`WebSocketConfig`:** Registers STOMP over WebSocket at `/ws`, enables simple broker destinations `/queue` and `/topic`, sets application destination prefix `/app` and user prefix `/user`, attaches `SeatTokenChannelInterceptor`, and enforces transport/container limits (`256 KB` STOMP message limit, `1 MB` send buffer, `20s` send timeout).
- **`SeatTokenChannelInterceptor`:** Authenticates `CONNECT` and STOMP 1.2 `STOMP` frames via `X-Seat-Token` into a `SeatPrincipal` (`seatIndex >= 0` for joined seats or `SPECTATOR_SEAT = -1` for read-only spectators), authorizes `SUBSCRIBE` destinations (`/user/queue/state`, `/user/queue/errors`, `/user/queue/emotes`, and room-matched `/topic/rooms/{roomId}/...`) with a per-session cap (`8` subscriptions) and pre-deserialization frame rate limit (`60/10s` across `SEND`/`SUBSCRIBE`), restricts `SEND` frames to `/app/rooms/{roomId}/...` matching the caller's room, and rejects all gameplay/emote STOMP sends from spectators except `/sync`.
- **`CorsConfig`:** Configures CORS on `/api/**` and allowed origin patterns on `/ws` via `hexscript.cors.allowed-origins` (`CORS_ALLOWED_ORIGINS`, defaulting to `http://localhost:3000`).
- **`RateLimitFilter`, `SecurityHeadersFilter` & `WebSocketPresenceListener`:** Protects room creation/listing/get/quick-play/join/spectate (create & delete)/rematch/resign/replay/delete/bot-fill/continue-bot/validate and `/ws` handshake endpoints with bounded per-IP token buckets (`hexscript.rate-limit.*`), attaches HTTP security headers (`Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, proxy-aware `Strict-Transport-Security`, `Cache-Control: no-store`), and tracks STOMP WebSocket disconnect grace periods (`player-disconnect-grace-ms`, `spectator-grace-ms`, `abandoned-room-grace-ms`).
- **`ServerShutdownNotifier`:** Listens for `ContextClosedEvent` (with idempotent `SmartLifecycle.stop()` fallback) to stop `TurnScheduler`, flip `/api/health` to `503 SHUTTING_DOWN`, and broadcast `503 SERVER_RESTARTING` over `/user/queue/errors` before Tomcat/STOMP broker teardown.

### REST & STOMP API (`com.hexscript.api`, `com.hexscript.api.dto`)
- **`RoomRestController` (`/api`):**
  - `GET /api/rooms` — Returns `RoomBrowserResponse` (`activeCount`, `maxRooms`, sorted public `RoomSummaryItem` list with `allowSpectators` / `spectatorCount` and zero tokens, scripts, or Fog-of-War coordinates).
  - `POST /api/rooms` — Creates a `ONE_PLAYER_BOT` or `TWO_PLAYER_ONLINE` match (enforcing `fogOfWar=true` server-side for `TWO_PLAYER_ONLINE`; default Standard grid `14×14`, `180s` init / `60s` revision timers, `enableTerrain=true`, `territoryWinPercent=55`, `maxActionsPerTurn=10`, `secondPlayerBudgetBonusPct=10`; optional `allowSpectators` defaults `false` in `2P Online` or when `fogOfWar=true`, and open in non-Fog `1P vs Bot` unless `allowSpectators=false`; enforces `hexscript.rooms.max-active`, default `5`, returning `409 ROOM_CAPACITY_REACHED` when full after evicting expired rooms) and returns `CreateRoomResponse` with cryptographic `seatToken` for seat `0`.
  - `POST /api/rooms/{roomId}/join` — Joins seat `1` of a `TWO_PLAYER_ONLINE` room and broadcasts updated room state.
  - `POST /api/rooms/{roomId}/bot-fill` — Host-only (`X-Seat-Token`, Seat `0` in `TWO_PLAYER_ONLINE` `LOBBY`) conversion of an open lobby into a `ONE_PLAYER_BOT` match with optional `{ botDifficulty }`, returning updated `RoomViewResponse` and broadcasting over STOMP.
  - `POST /api/rooms/quick-play` — Atomic matchmaking endpoint (under `roomCreationLock`) that pairs only with open Quick-Play-created `TWO_PLAYER_ONLINE` lobbies (`isQuickPlayLobby() == true`, never hijacking custom user lobbies) or creates a new timed 2P Fog+Terrain room (`14×14`, `180s` init / `60s` revision, `unlimitedTimers=false`, `fogOfWar=true`, `enableTerrain=true`, `territoryWinPercent=55`, `maxActionsPerTurn=10`, `secondPlayerBudgetBonusPct=10`, `allowSpectators=false`) if none is available.
  - `POST /api/rooms/{roomId}/resign` — Immediate human surrender (`GAME_OVER`, `winReason = SURRENDER`).
  - `GET /api/rooms/{roomId}/replay` — Returns `MatchReplayResponse` (`HexScriptReplayV1`) after `GAME_OVER` (`409 REPLAY_NOT_READY` while active or after a 2P disconnect forfeit until **Continue vs Bot** finishes; requires `X-Seat-Token` unless `allowSpectators && !forfeitedByDisconnect`).
  - `POST /api/rooms/{roomId}/continue-bot` — Converts a disconnected-forfeit `GAME_OVER` room into a resumed `ONE_PLAYER_BOT` match for the surviving human player.
  - `POST /api/rooms/{roomId}/rematch` — Joined-player rematch from `TurnPhase.GAME_OVER` (requires mutual confirmation `rematchReady[0] && rematchReady[1]` in `TWO_PLAYER_ONLINE`), resetting `GameEngine` spawns, match stats, and eviction timers cleanly into `INIT_PLANNING` while preserving human draft scripts.
  - `POST /api/rooms/{roomId}/spectate` & `DELETE /api/rooms/{roomId}/spectate` — Issues (up to `3` per eligible room, `403` when disallowed) and revokes read-only `SPECTATOR` tokens (`seatIndex = -1`).
  - `GET /api/rooms/{roomId}` — Returns a viewer-scoped `RoomViewResponse` (including private `myPlan`, sorted `myVariables`, viewer-only `currentExecutingLine`, and `GAME_OVER`-only `postMatchStats` / `revealedPlans`) authorized via `X-Seat-Token`.
  - `DELETE /api/rooms/{roomId}` — Closes a room manually (`X-Seat-Token` authorized for Seat `0` owner, or Seat `1` when sole human participant after `continue-bot`; rejected for spectators) to immediately free a server slot (`204 No Content`).
  - `POST /api/plans/validate` — Runs stateless `PlanParser.validate(script)` and returns `SyntaxCheckResponse` with line/column diagnostics.
  - `GET /api/health` — Returns `{ "status": "UP", "service": "hexscript-server", "version": "<appVersion>", "activeRooms": <count> }` (`503 SHUTTING_DOWN` during graceful shutdown) without authentication for Docker and Cloud probes.
  - `GET /api/health/live` — Process liveness probe returning `200` (`status: UP`) while the JVM is alive (used by Cloud Run `livenessProbe`).
  - `GET /api/health/ready` — Readiness probe and operational metrics snapshot (`activeRooms`, active WebSocket/STOMP sessions; returns `503 SHUTTING_DOWN` during graceful drain; used by Cloud Run `startupProbe`).
- **`RoomWebSocketController`:** Enforces per-seat fixed-window STOMP rate limits across `/plan` (`15/10s`), `/sync` (`10/10s`), `/playback*` & `/turn/auto-play` (`30/10s`), `/turn/execute` (`20/10s`), `/emote` (`10/10s`), and `/resign` (`5/10s`):
  - `/app/rooms/{roomId}/plan` — Validates, compiles, and stores the caller's Construction Plan.
  - `/app/rooms/{roomId}/turn/execute` — Advances/executes the active turn when allowed by the turn phase.
  - `/app/rooms/{roomId}/turn/auto-play` — Toggles per-seat auto-play (`AutoPlayRequest`).
  - `/app/rooms/{roomId}/playback` — Controls execution pause state and `PlaybackSpeed` (`PlaybackRequest`).
  - `/app/rooms/{roomId}/playback/step` — Advances a single action while paused during `EXECUTING` (including `INSTANT` speed).
  - `/app/rooms/{roomId}/sync` — Re-pushes a full `SNAPSHOT` `RoomViewResponse` and resets delta baseline.
  - `/app/rooms/{roomId}/emote` — Broadcasts throttled (`1.5s` cooldown per seat) preset `EmoteEvent` notifications (`GLHF`, `NICE_MOVE`, `GOOD_SHOT`, `THINKING`, `GG`, `CLOSE_CALL`) on `/user/queue/emotes` in `2P Online`.
  - `/app/rooms/{roomId}/resign` — Immediate human surrender over STOMP (`GAME_OVER`, `winReason = SURRENDER`).
  - `@MessageExceptionHandler` routes `InvalidPlanException` and runtime domain/authorization exceptions to `/user/queue/errors`.
- **`GlobalExceptionHandler` & `RequestBodySizeLimitFilter`:** `RequestBodySizeLimitFilter` caps `/api/**` request bodies at `256 KiB` (`413 PAYLOAD_TOO_LARGE` before Jackson deserialization), and `GlobalExceptionHandler` translates domain, header, authorization, routing, and JSON parsing errors into structured `ApiErrorResponse` HTTP payloads (`400`, `403`, `404`, `405`, `409`, `413`, `415`, `500`, `503`).

### Multi-Room Orchestration (`com.hexscript.room`)

```mermaid
stateDiagram-v2
    [*] --> LOBBY : POST /api/rooms (2P Online / Quick Play)
    [*] --> INIT_PLANNING : POST /api/rooms (1P vs Bot)
    LOBBY --> INIT_PLANNING : Seat 1 joins or POST /bot-fill
    INIT_PLANNING --> REVISION : Both seats submit opening plan (or timer expires)
    REVISION --> EXECUTING : Active seat submits/executes turn or Auto-Play
    EXECUTING --> REVISION : Turn actions complete & match continues
    EXECUTING --> GAME_OVER : City Center destroyed / Territory Control (2 rounds) / Turn Limit
    INIT_PLANNING --> GAME_OVER : Resign or disconnect grace expires (forfeit)
    REVISION --> GAME_OVER : Resign or disconnect grace expires (forfeit)
    GAME_OVER --> INIT_PLANNING : POST /rematch (mutual in 2P)
    GAME_OVER --> REVISION : POST /continue-bot (after 2P disconnect forfeit)
    LOBBY --> [*] : Idle TTL (10m) / DELETE /api/rooms/{roomId}
    GAME_OVER --> [*] : Finished TTL (1m) / DELETE /api/rooms/{roomId}
```

- **`RoomManager`:** Thread-safe `ConcurrentHashMap` registry mapping 6-character `roomId`s to `GameSession` instances and both seat + spectator tokens to `SeatPrincipal`s, enforcing `hexscript.rooms.max-active=5` across both `ONE_PLAYER_BOT` and `TWO_PLAYER_ONLINE` rooms and cleaning up all tokens on `closeRoom()` / eviction.
- **`GameSession`:** `ReentrantLock`-guarded match state machine coordinating `TurnPhase` (`LOBBY -> INIT_PLANNING -> REVISION -> EXECUTING -> GAME_OVER`), monotonic `stateSeq` + event `seq`, per-seat `MatchStatsSummary` counters, `rematch()`, spectator registration (`MAX_SPECTATORS_PER_ROOM = 3`), emote cooldowns, `finishedEpochMs`, phase deadlines, optional `unlimitedTimers`, playback speed, and turn execution.
- **`RoomBroadcaster` & `RoomViewProjection`:** Maintains per-principal baselines to emit full `SNAPSHOT` (`RoomViewResponse`) payloads on connect, phase boundaries, rematch, and `/sync` vs compact `DELTA` (`RoomDeltaMessage`) patches containing only changed `TileView` entries and new events during `TurnScheduler` `EXECUTING` ticks. Opponent Construction Plans (`revealedPlans`) and `postMatchStats` stay strictly `null` until natural `GAME_OVER` (staying masked on 2P disconnect forfeits until **Continue vs Bot** completes), and Fog of War (`TWO_PLAYER_ONLINE` or `ONE_PLAYER_BOT` with `fogOfWar=true`) applies across tiles, player summaries, and recent turn events outside the viewer's vision set for players (while spectators permitted by `allowSpectators == true` receive read-only open-observer telemetry).
- **`TurnScheduler`:** On-demand `ThreadPoolTaskScheduler` fixed-delay loop (`hexscript.scheduler.tick-ms=100`, started when a room is created and stopped when `0` rooms remain) checking turn deadlines (`180s` init / `60s` revision default when timed), stepping AST execution playback (`X1=400ms`, `X2=200ms`, `X4=100ms`, `INSTANT=0ms`), and running room eviction every 5s (`hexscript.scheduler.finished-ttl-ms=60000` for `GAME_OVER`, `hexscript.scheduler.idle-ttl-ms=600000` for idle rooms).

### Language Pipeline (`com.hexscript.lang`, `com.hexscript.lang.ast`)
- **`PlanTokenizer` & `PlanParser`:** Tokenizes scripts (ignoring spaces, tabs, newlines, carriage returns, and `#` comments; capped at `8,192` tokens) and parses statements into an immutable AST (`PlanProgram`) with bounded recursion depth (`32`) and structured `SyntaxDiagnostic` error reporting.
- **`PlanExecutor`:** Evaluates AST statements and expressions (`AssignStmt`, `IfStmt`, `WhileStmt`, `BlockStmt`, `LogStmt`, `ActionStmt`, `BinaryExpr`, `BinaryChainExpr`, `CompareExpr`, `CompareChainExpr`, `LogicalExpr`, `LogicalChainExpr`, `MathFuncExpr`, `UnaryMinusExpr`, `UnaryNotExpr`, `InfoExpr`, `IdentifierExpr`, `NumberExpr`) against a metered `GameContext` (`ownedcount`/sensor and AST expression caps), bounded by `GameConfig.maxStatementsPerTurn` (default `10_000`), and exposes `currentLine()` (1-based AST token line of the active statement) for viewer-scoped live execution debugging.

### Game Engine & Bot (`com.hexscript.engine`, `com.hexscript.bot`)
- **`GameEngine`, `GameContext`, `GameConfig`, `Territory`, `Terrain`, `HexGrid`, `Region`, `CityCrew`, `PlayerState`, `TurnEvent`:** Pure, per-match hexagonal grid simulation (`14×14` default grid) featuring 180° point-symmetric 2-player spawns, Seat 2 starting budget compensation (`secondPlayerBudgetBonusPct`, default `10%`), per-turn crew action caps (`maxActionsPerTurn`, default `10`, `0` = unlimited), symmetric special terrain (`NORMAL`, `GOLD_VEIN` 2× interest, impassable `OBSTACLE` with single-component BFS connectivity, `FORTRESS` ½ shoot damage, `WATCHTOWER` radius-3 vision, and `RUIN` +500 one-time bounty), region deposits, interest growth, budgets, crew movement/combat/investment, and win conditions (`CITY_CENTER_DESTROYED`, `TERRITORY_CONTROL` `40..90%` default `55%`, `TURN_LIMIT` default `45`).
- **`BotDifficulty`, `BotPersonality` & `BotPlanLibrary`:** Provides 4 AI skill tiers (`EASY`, `NORMAL`, `HARD`, `EXPERT`) and 5 tactical personalities (`BALANCED`, `RUSHER`, `ECONOMIST`, `FORTRESS`, `HUNTER`) with adaptive mid-game plan swaps.

---

## 3. Frontend Architecture (`apps/web`)

### Framework, Design System & Accessibility
- **Stack:** **Next.js 16** (App Router), **React 19**, **TypeScript** (`strict: true`), **Tailwind CSS v4** (`@import "tailwindcss";` + CSS theme tokens in `src/app/globals.css`), **shadcn/ui** primitives (`src/components/ui/`, including accessible `Select` and `RangeSlider`), **ESLint 10** flat config (`eslint.config.mjs`), and **Vitest** + React Testing Library.
- **Typography, Tokens & Vector Branding:** Self-hosted `Inter` (`--font-sans-loaded`) and `JetBrains Mono` (`--font-mono-loaded`) loaded via `next/font/google` in `src/app/layout.tsx`, synchronized terrain visual tokens in `src/lib/boardPalette.ts` (`TERRAIN_PALETTE`), dark-scheme native form styling (`color-scheme: dark`), and a scalable vector `icon.svg` brand mark shared across Lobby, inner-route headers, PWA metadata, and OpenGraph/Twitter cards.
- **WCAG 2.1 AA & Tablet/Laptop+ Ergonomics:** Skip-to-content link (`#main-content`), verified AA color contrast across destructive/input/Monaco tokens, Monaco keyboard focus escape (`Shift+Esc` / unwidgeted `Esc` + `Ctrl+M` Tab-focus hint), polite/assertive `aria-live` announcers for turn transitions and urgent countdowns, hex-shaped SVG focus rings with roving `tabIndex`, `prefers-reduced-motion` compliance, `tabular-nums` on live timers/counters, `100dvh` zero-scroll Tactical IDE Cockpit geometry, and `ViewportNotice` guarding narrow viewports (`< 768px`) on `/play/[roomId]`, `/puzzles/[missionId]`, and `/replay/[roomId]`.
- **Runtime Configuration (`src/lib/env.ts`, `src/lib/siteUrl.ts`, `.env.example`):** `getRuntimeEnv()` resolves `NEXT_PUBLIC_API_URL` (default `http://localhost:8080`) and `NEXT_PUBLIC_WS_URL` (default `ws://localhost:8080/ws`), while `resolveSiteUrl()` / `resolveSiteOrigin()` resolves `NEXT_PUBLIC_SITE_URL` (code default `https://hexscript.vercel.app`; `.env.example` / Compose default `http://localhost:3000`).

### Contracts, API, Storage & State Management
- **Contracts & REST (`src/types/hexscript.ts`, `src/lib/api.ts`, `src/lib/wakeup.ts`):** TypeScript mirrors of backend DTOs/enums (`RoomBrowserResponse`, `RoomSummaryItem`, `RoomDeltaMessage`, `MatchStatsSummary`, `EmoteType`, `EmoteEvent`, `SpectateRoomRequest/Response`, `BotFillRequest`, 4-tier `BotDifficulty`), `DEFAULT_GAME_CONFIG`, `GAME_CONFIG_LIMITS`, `HexScriptApiError`, REST wrappers (`createRoom`, `joinRoom`, `quickPlay`, `fillLobbyWithBot`, `continueVsBot`, `resignRoom`, `rematchRoom`, `spectateRoom`, `leaveSpectate`, `getRoom`, `fetchRooms`, `fetchRoomReplay`, `closeRoom`, `validatePlan`, `checkServerHealth`), and on-demand cold-start recovery (`executeWithServerWakeup`, zero idle background keep-alive pings).
- **Session Persistence, Presets & Web Audio (`src/lib/storage.ts`, `src/lib/presets.ts`, `src/lib/sound.ts`):** SSR-safe `localStorage` persistence (`saveSeatSession`/`loadSeatSession` supporting player `seatIndex >= 0` and spectator `seatIndex = -1`, `clearSeatSession`, `loadLastSeatSession`, `listSavedRooms`, custom saved scripts `loadSavedScripts`/`saveCustomScript`/`deleteCustomScript`, SFX mute `loadSfxMuted`/`saveSfxMuted`), curated starter presets (`HEXSCRIPT_PRESETS`), and zero-dependency procedural Web Audio SFX (`playSfxCue`).
- **Single STOMP + Zustand Store (`src/lib/stompClient.ts`, `src/stores/gameStore.ts`):** Manages a single active `@stomp/stompjs` connection per room with `X-Seat-Token`, `/user/queue/state`, `/user/queue/emotes`, and `/user/queue/errors` subscriptions, `SNAPSHOT` & incremental `DELTA` reconciliation (`applyDelta` with automatic `/app/rooms/{roomId}/sync` fallback on `stateSeq` mismatch), epoch-guarded async REST/validation calls, and dirty-draft preservation across live updates.

### Routes & Interactive Gameplay Components
- **Lobby (`src/app/page.tsx`, `src/components/lobby/`):** Direct Command Deck `LobbyClient` (with inline player-name editing, **Quick Play (2P)** matchmaking, visibility/awake-guarded 12s auto-refresh capped at 5m inactivity), `CreateRoomForm` (`Quick Duel` / `Standard` / `Gold Rush Frontier` / `Grand Arena` / `Custom` match archetypes, smooth collapsible **Customize Match** & **Match Rules** panels, `1P vs Bot` with optional `fogOfWar` practice toggle, `2P Online` + `allowSpectators` opt-in, 4-tier bot difficulty, timed vs unlimited timers, and **Launch Match**), unified `RoomBrowser` (integrated Join-by-code input + 5-room capacity list), `ServerWakeupOverlay`, and resume-session banner.
- **Puzzle Missions Sandbox (`src/app/puzzles/page.tsx`, `src/app/puzzles/[missionId]/page.tsx`, `src/components/puzzles/{PuzzleMissionPicker,PuzzleWorkspace}.tsx`, `src/lib/{puzzles,puzzleEngine,turnSimulator}.ts`):** 100% client-side 10-mission picker and dedicated `100dvh` Tactical IDE Cockpit with multi-turn local execution, all 6 terrains + `Fog-of-War` scenarios, `CockpitTabs` (`Code | Log | Ref`), live Dry-Run Simulator toggle, VFX/SFX, and `localStorage` 3-star completion tracking (`hexscript.puzzles.v2` with v1 migration).
- **Match Replay Theater (`src/app/replay/page.tsx`, `src/app/replay/[roomId]/page.tsx`, `src/components/replay/ReplayWorkspace.tsx`, `src/lib/replay.ts`):** Zero-DB paginated post-match replay library (`/replay`, 10 items/page) and dedicated `100dvh` Replay Theater (`/replay/[roomId]`) backed by `localStorage` (`hexscript.replays.v1`, capped at 20 matches / 2 MB), JSON import/export, deflate-compressed `#replay2=` and fallback `#replay=` URL hash sharing (`< 8 KB`), full-width timeline scrubber with truncated-replay end banner, and step-by-step board + City Crew reconstruction.
- **How to Play (`src/app/how-to-play/page.tsx`, `src/components/how-to-play/{GuideSidebar,GuideDiagrams,WalkthroughGallery,CopyCodeBlock,guideData}.ts*`):** Sticky progress-tracked `GuideSidebar`, match lifecycle & inline SVG diagrams (`TurnLifecycleDiagram`, `HexDirectionCompassDiagram`, `TerrainVisionDiagram`, `RadarEncodingDiagram`), complete HexScript v2 grammar, operator precedence table, terrain rules, `canmove`/math helpers, and a 6-step interactive visual walkthrough.
- **HexBoard & Spatial Geometry (`src/lib/hexGeometry.ts`, `src/lib/boardPalette.ts`, `src/components/game/{HexBoard,TileInspector}.tsx`):** Flat-top hex math matching `HexGrid.java`, full-bleed zoom/pan SVG board (`4x4`–`30x30`) with floating icon dock, legend popover, floating `TileInspector` pill, isolated hover tooltip state, vector SVG glyphs for `GOLD_VEIN`, `OBSTACLE`, `FORTRESS`, `WATCHTOWER`, and `RUIN`, Fog-of-War visibility states, Dry-Run trajectory overlay, and SVG action VFX.
- **Custom Monaco HexScript IDE (`src/lib/hexscriptLanguage.ts`, `src/lib/hexscriptValidator.ts`, `src/lib/turnSimulator.ts`, `src/components/game/{HexScriptEditor,HexScriptCheatSheet}.tsx`):** Locally bundled `monaco-editor` borderless IDE surface (with JetBrains Mono ligatures disabled for exact operator clarity), context-aware syntax diagnostics & typo hints synchronized with `PlanParser.java`, Fog-safe 1-turn **Dry-Run Simulator** toggle, live variable watch & executing-line highlight, inline runtime `SCRIPT_ERROR` feedback, `HexScriptCheatSheet` Quick Reference, custom `localStorage` script library, and `setModelMarkers` diagnostics.
- **Live Match Workspace (`src/app/play/[roomId]/page.tsx`, `src/components/game/{PlayWorkspace,MatchHeader,PlayerHudCards,PlaybackControls,CockpitTabs,ActionFeed,RoomOverlays,VolumePopover}.tsx`):** Dynamic Next.js 16 `100dvh` Tactical IDE Cockpit featuring slim `MatchHeader` (with `VolumePopover`, `Spectator Mode` / `Player` role, `1P vs Bot` / `2P Online`, `Turn X/45`, and inline Resign/Close confirmations), compact VS `PlayerHudCards` strip, inline join gate with **"Watch as Spectator"** (`?spectate=1`) & **"Leave Spectate"**, `LOBBY` invite banner with icon-only **Copy Invite Link** and **"Play vs Bot Instead"** conversion (`POST /api/rooms/{roomId}/bot-fill`), `2P Online` Quick Emotes & ephemeral emote toast, live `MM:SS` countdowns, Fog-of-War budget hiding, server-aligned `PlaybackControls` (`Run Turn` with `isDirty` unsaved-draft guard, `Auto-Play`, Pause/Resume, `1x`–`INSTANT` speed + guarded global `Space` shortcut), live event-diff VFX/SFX, `ActionFeed` tile highlighting, and organized `GAME_OVER` summary modal with **Rematch (Keep Room)**, post-match stats breakdown, and `GAME_OVER`-only opponent/bot Script Reveal.

---

## 4. Container Packaging & Cloud Deployment

- **Backend Container (`apps/server/Dockerfile`):** Multi-stage build compiling and extracting the Spring Boot JAR via `-Djarmode=tools` on `eclipse-temurin:25-jdk-alpine`, pre-generating an AppCDS archive (`app.jsa`) on `eclipse-temurin:25-jre-alpine`, and running as non-root `hexscript` with Render-tuned `$JAVA_OPTS` (`-XX:+UseCompressedOops`, `SerialGC`, `MaxRAMPercentage=50.0`, `MaxMetaspaceSize=96m`, `ReservedCodeCacheSize=48m`, `TieredStopAtLevel=1`, `-Xss256k`), `server.port=${PORT:8080}`, and `wget` healthcheck against `/api/health`.
- **Frontend Container (`apps/web/Dockerfile`):** Multi-stage `node:24-alpine` build packaging Next.js `output: "standalone"` (`next.config.ts`) under non-root `nextjs` with build-time `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`, and `NEXT_PUBLIC_SITE_URL`.
- **Compose & CI (`docker-compose.yml`, `.github/workflows/ci.yml`):** Orchestrates `server` (`:8080`) + `web` (`:3000`) with `service_healthy` gating and runs automated live smoke tests in GitHub Actions (`docker-ci`). See [deployment guide](deployment.md) and [operational runbook](runbook.md).

---

## 5. Architecture Tradeoffs & Multi-Instance Scaling

### Why Single-Instance In-Memory Today?
HexScript intentionally runs `apps/server` as a **Zero-DB, single-instance** JVM (`maxScale: "1"`, `HEXSCRIPT_MAX_ROOMS=5`):
- **Low Latency & Zero External Dependencies:** Match simulation, AST execution, Fog-of-War projection, and STOMP delta broadcasting execute in-process with sub-millisecond state transitions and zero database I/O.
- **Free/Low-Cost Serverless Hosting:** Fits cleanly inside Render Free (`512 MB`) or scale-to-zero Cloud Run (`minScale: 0`, `maxScale: 1`) without paying for managed Redis/PostgreSQL clusters.
- **Known Tradeoffs:** No horizontal scale-out beyond one replica, and any deployment or OOM restart terminates live in-memory matches (mitigated via `ServerShutdownNotifier` broadcasting `503 SERVER_RESTARTING` and client auto-recovery).

### Future Multi-Instance HA Migration Path
To scale horizontally (`maxScale > 1`) with zero-downtime rolling deploys:
1. **Externalize Room & Session State (Redis):** Persist `GameSession` snapshots, seat/spectator token mappings, and distributed locks in Redis (e.g., Redisson / Spring Data Redis) so any replica can serve REST requests and resume matches across restarts.
2. **External STOMP Broker Relay:** Replace `enableSimpleBroker("/queue", "/topic")` in `WebSocketConfig` with `enableStompBrokerRelay(...)` backed by RabbitMQ (STOMP plugin) or a Redis Pub/Sub fan-out adapter so `/user/queue/state` and `/user/queue/emotes` route cleanly across replicas.
3. **Distributed Rate Limiting & WS Caps:** Move `RateLimitFilter` token buckets and `WebSocketConnectionLimitInterceptor` counters from in-memory `ConcurrentHashMap` to atomic Redis Lua/sliding-window counters.
4. **Sticky Sessions + Leader-Elected Scheduler:** Keep `sessionAffinity: "true"` for WebSocket stability and partition `TurnScheduler` room ticks via consistent hashing or lease locks so only one replica ticks each active room.
