# HexScript Architecture

This document describes the current **HexScript** full-stack architecture implemented across `apps/server` (**Java 25 LTS**, **Spring Boot 4.2.0**, **Gradle 9.9.2**) and `apps/web` (**Next.js 16**, **React 19**, **Tailwind CSS v4**, **shadcn/ui**, **Monaco Editor**, **Motion**, **Zustand**, **Vitest**), aligned with [the portfolio design spec](superpowers/specs/2026-11-25-upbeat-portfolio-design.md) and [the language specification](language-spec.md).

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
- **`HexScriptApplication`:** `@SpringBootApplication` with `@EnableScheduling` to drive the match loop.
- **`WebSocketConfig`:** Registers STOMP over WebSocket at `/ws`, enables simple broker destinations `/queue` and `/topic`, sets application destination prefix `/app` and user prefix `/user`, attaches `SeatTokenChannelInterceptor`, and enforces transport/container limits (`256 KB` STOMP message limit, `1 MB` send buffer, `20s` send timeout).
- **`SeatTokenChannelInterceptor`:** Authenticates `CONNECT` frames via `X-Seat-Token` into a `SeatPrincipal`, authorizes `SUBSCRIBE` destinations (`/user/queue/state`, `/user/queue/errors`, and room-matched `/topic/rooms/{roomId}/...`), and restricts `SEND` frames to `/app/rooms/{roomId}/...` matching the caller's room.
- **`CorsConfig`:** Configures CORS on `/api/**` and allowed origin patterns on `/ws` via `hexscript.cors.allowed-origins` (`CORS_ALLOWED_ORIGINS`, defaulting to `http://localhost:3000`).

### REST & STOMP API (`com.hexscript.api`, `com.hexscript.api.dto`)
- **`RoomRestController` (`/api`):**
  - `GET /api/rooms` — Returns `RoomBrowserResponse` (`activeCount`, `maxRooms`, sorted public `RoomSummaryItem` list without tokens, scripts, or Fog-of-War coordinates).
  - `POST /api/rooms` — Creates a `ONE_PLAYER_BOT` or `TWO_PLAYER_ONLINE` match (enforcing `hexscript.rooms.max-active`, default `3`, returning `409 ROOM_CAPACITY_REACHED` when full after evicting expired rooms) and returns `CreateRoomResponse` with cryptographic `seatToken` for seat `0`.
  - `POST /api/rooms/{roomId}/join` — Joins seat `1` of a `TWO_PLAYER_ONLINE` room and broadcasts updated room state.
  - `POST /api/rooms/{roomId}/bot-fill` — Host-only (`X-Seat-Token`, Seat `0` in `TWO_PLAYER_ONLINE` `LOBBY`) conversion of an open lobby into a `ONE_PLAYER_BOT` match with optional `{ botDifficulty }`, returning updated `RoomViewResponse` and broadcasting over STOMP.
  - `GET /api/rooms/{roomId}` — Returns a viewer-scoped `RoomViewResponse` (including private `myPlan`, sorted `myVariables`, and viewer-only `currentExecutingLine` during the viewer's `EXECUTING` step) authorized via `X-Seat-Token`.
  - `DELETE /api/rooms/{roomId}` — Closes a room manually (`X-Seat-Token` authorized) to immediately free a server slot (`204 No Content`).
  - `POST /api/plans/validate` — Runs stateless `PlanParser.validate(script)` and returns `SyntaxCheckResponse` with line/column diagnostics.
  - `GET /api/health` — Returns `{ "status": "UP", "service": "hexscript-server" }` without authentication for Docker and Cloud readiness probes.
- **`RoomWebSocketController`:**
  - `/app/rooms/{roomId}/plan` — Validates, compiles, and stores the caller's Construction Plan.
  - `/app/rooms/{roomId}/turn/execute` — Advances/executes the active turn when allowed by the turn phase.
  - `/app/rooms/{roomId}/turn/auto-play` — Toggles per-seat auto-play (`AutoPlayRequest`).
  - `/app/rooms/{roomId}/playback` — Controls execution pause state and `PlaybackSpeed` (`PlaybackRequest`).
  - `/app/rooms/{roomId}/sync` — Re-pushes the caller's latest private `RoomViewResponse`.
  - `@MessageExceptionHandler` routes `InvalidPlanException` and runtime domain/authorization exceptions to `/user/queue/errors`.
- **`GlobalExceptionHandler`:** Translates domain, header, authorization, and JSON parsing errors into structured `ApiErrorResponse` HTTP payloads (`400`, `403`, `404`, `409`).

### Multi-Room Orchestration (`com.hexscript.room`)
- **`RoomManager`:** Thread-safe `ConcurrentHashMap` registry mapping 6-character `roomId`s to `GameSession` instances and `seatToken`s to `SeatPrincipal`s, enforcing `hexscript.rooms.max-active=3` across both `ONE_PLAYER_BOT` and `TWO_PLAYER_ONLINE` rooms and supporting `listRoomSummaries()` + `closeRoom()`.
- **`GameSession`:** `ReentrantLock`-guarded match state machine coordinating `TurnPhase` (`LOBBY -> INIT_PLANNING -> REVISION -> EXECUTING -> GAME_OVER`), `finishedEpochMs`, phase deadlines, optional `unlimitedTimers`, playback speed, and turn execution.
- **`RoomBroadcaster` & `RoomViewProjection`:** Projects leak-proof per-seat `RoomViewResponse` snapshots onto `/user/queue/state`. Opponent Construction Plans are never serialized to the opposing seat, and `TWO_PLAYER_ONLINE` applies **Fog of War** across tiles, player summaries, and recent turn events outside the viewer's owned + adjacent hex vision set.
- **`TurnScheduler`:** `@Scheduled` fixed-delay tick (`hexscript.scheduler.tick-ms=100`, `O(1)` short-circuit when idle) checking turn deadlines, stepping AST execution playback, and running room eviction every 5s (`hexscript.scheduler.finished-ttl-ms=60000` for `GAME_OVER`, `hexscript.scheduler.idle-ttl-ms=600000` for idle rooms).

### Language Pipeline (`com.hexscript.lang`, `com.hexscript.lang.ast`)
- **`PlanTokenizer` & `PlanParser`:** Tokenizes scripts (ignoring spaces, tabs, newlines, carriage returns, and `#` comments) and parses statements into an immutable AST (`PlanProgram`) with bounded recursion depth and structured `SyntaxDiagnostic` error reporting.
- **`PlanExecutor`:** Evaluates AST expressions and statements (`AssignStmt`, `IfStmt`, `WhileStmt`, `BlockStmt`, `ActionStmt`, `BinaryExpr`, `InfoExpr`, `IdentifierExpr`, `NumberExpr`) against an injected `GameContext`, bounded by `GameConfig.maxStatementsPerTurn` (default `10_000`), and exposes `currentLine()` (1-based AST token line of the active statement) for viewer-scoped live execution debugging.

### Game Engine & Bot (`com.hexscript.engine`, `com.hexscript.bot`)
- **`GameEngine`, `GameContext`, `GameConfig`, `Territory`, `HexGrid`, `Region`, `CityCrew`, `PlayerState`, `TurnEvent`:** Pure, per-match hexagonal grid simulation tracking region deposits, interest growth, budgets, crew movement/combat/investment, and win conditions without global mutable state.
- **`BotDifficulty` & `BotPlanLibrary`:** Provides 4 international AI skill tiers (`EASY`, `NORMAL`, `HARD`, `EXPERT`) for solo matches, including a tactical hunter `EXPERT` Construction Plan with low-budget harvesting, early territory investment, opponent pursuit, and `10 ^ (nearby <dir> % 100 + 1)` finishers.

---

## 3. Frontend Architecture (`apps/web`)

### Framework & Tooling
- **Stack:** **Next.js 16** (App Router), **React 19**, **TypeScript** (`strict: true`), **Tailwind CSS v4** (`@import "tailwindcss";` + CSS theme tokens in `src/app/globals.css`), **shadcn/ui** primitives (`src/components/ui/`), **ESLint 9** flat config (`eslint.config.mjs`), and **Vitest** + React Testing Library.
- **Runtime Configuration (`src/lib/env.ts`, `.env.example`):** `getRuntimeEnv()` resolves `NEXT_PUBLIC_API_URL` (default `http://localhost:8080`) and `NEXT_PUBLIC_WS_URL` (default `ws://localhost:8080/ws`).

### Contracts, API, Storage & State Management
- **Contracts & REST (`src/types/hexscript.ts`, `src/lib/api.ts`, `src/lib/wakeup.ts`):** TypeScript mirrors of backend DTOs/enums (`RoomBrowserResponse`, `RoomSummaryItem`, `HealthResponse`, `BotFillRequest`, 4-tier `BotDifficulty`), `DEFAULT_GAME_CONFIG`, `GAME_CONFIG_LIMITS`, `HexScriptApiError`, REST wrappers (`createRoom`, `joinRoom`, `fillLobbyWithBot`, `getRoom`, `fetchRooms`, `closeRoom`, `validatePlan`, `checkServerHealth`), and on-demand cold-start recovery (`executeWithServerWakeup`, zero idle background keep-alive pings).
- **Session Persistence, Presets & Web Audio (`src/lib/storage.ts`, `src/lib/presets.ts`, `src/lib/sound.ts`):** SSR-safe `localStorage` persistence (`saveSeatSession`, `loadSeatSession`, `clearSeatSession`, `loadLastSeatSession`, `listSavedRooms`, custom saved scripts `loadSavedScripts`/`saveCustomScript`/`deleteCustomScript`, SFX mute `loadSfxMuted`/`saveSfxMuted`), curated starter presets (`HEXSCRIPT_PRESETS`), and zero-dependency procedural Web Audio SFX (`playSfxCue`).
- **Single STOMP + Zustand Store (`src/lib/stompClient.ts`, `src/stores/gameStore.ts`):** Manages a single active `@stomp/stompjs` connection per room with `X-Seat-Token`, `/user/queue/state` & `/user/queue/errors` subscriptions, `/app/rooms/{roomId}/sync` hydration, `applySnapshot` REST state updates, epoch-guarded async REST/validation calls, and dirty-draft preservation across live snapshots.

### Routes & Interactive Gameplay Components
- **Lobby (`src/app/page.tsx`, `src/components/lobby/`):** `LobbyClient`, `CreateRoomForm` (`Quick Duel` / `Standard` / `Mega Map` / `Custom` match archetypes, `1P vs Bot` / `2P Online`, 4-tier bot difficulty, timed vs unlimited timers, advanced `GameConfig` limits, 3-room capacity awareness), `JoinRoomForm` (supporting `?join=CODE`), live `RoomBrowser` (`Active Rooms: X / 3` + editable Join Callsign), `ServerWakeupOverlay`, and resume-session banner.
- **How to Play (`src/app/how-to-play/page.tsx`):** Match lifecycle guide, complete HexScript grammar & 0-based `currow`/`curcol` + `opponent`/`nearby` documentation, Fog-of-War rules, and gallery backed by `public/howToPlay/*`.
- **HexBoard & Spatial Geometry (`src/lib/hexGeometry.ts`, `src/components/game/{HexBoard,TileInspector}.tsx`):** Flat-top hex math matching `HexGrid.java` even-column downward parity (`col % 2 === 0`), wheel-zoomable (`50%`–`250%`) & mouse-drag-pannable SVG board (`4x4`–`30x30`), Fog-of-War visibility states (`OWNED`, `ENEMY`, `SCOUTED`, `NEUTRAL`, `FOG`/`HIDDEN`), Fog-safe hover tooltip, `Center Crew` & `Follow Action` toolbar controls, SVG action VFX (`SHOOT` beams, pulse rings, floating deltas), `motion/react` animated City Crew markers, and 0-based coordinate telemetry.
- **Custom Monaco HexScript IDE (`src/lib/hexscriptLanguage.ts`, `src/components/game/{HexScriptEditor,HexScriptCheatSheet}.tsx`):** Locally bundled `monaco-editor` via `@monaco-editor/react` `loader.config({ monaco })` (zero external CDN), registering custom Monarch syntax highlighting, dark theme (`hexscript-dark`), autocomplete, live variable watch & executing-line highlight (`myVariables`, `currentExecutingLine`), collapsible Cheat Sheet/snippet drawer, custom `localStorage` script library, `Ctrl/Cmd+Enter` editor shortcut, clickable diagnostic strip, and `setModelMarkers` squiggly underlines.
- **Live Match Workspace (`src/app/play/[roomId]/page.tsx`, `src/components/game/{PlayWorkspace,MatchHeader,PlayerHudCards,PlaybackControls,ActionFeed,RoomOverlays}.tsx`):** Dynamic Next.js 16 room route featuring inline join gate when unauthenticated, `LOBBY` invite banner with **"Play vs Bot Instead"** conversion (`POST /api/rooms/{roomId}/bot-fill`), Web Audio SFX toggle (`MatchHeader`), live `MM:SS` countdowns, Fog-of-War budget hiding, server-aligned `PlaybackControls` (`Run Turn`, `Auto-Play`, Pause/Resume, `X1`–`INSTANT` speed + guarded global `Space` shortcut), live event-diff VFX/SFX, `ActionFeed` tile highlighting, and dismissible `GAME_OVER` summary.

---

## 4. Container Packaging & Cloud Deployment

- **Backend Container (`apps/server/Dockerfile`):** Multi-stage build compiling and extracting the Spring Boot JAR via `-Djarmode=tools` on `eclipse-temurin:25-jdk-alpine`, pre-generating an AppCDS archive (`app.jsa`) on `eclipse-temurin:25-jre-alpine`, and running as non-root `hexscript` with Render-tuned `$JAVA_OPTS` (`SerialGC`, `MaxRAMPercentage=65.0`, `TieredStopAtLevel=1`, `-Xss256k`), `server.port=${PORT:8080}`, and `wget` healthcheck against `/api/health`.
- **Frontend Container (`apps/web/Dockerfile`):** Multi-stage `node:24-alpine` build packaging Next.js `output: "standalone"` (`next.config.ts`) under non-root `nextjs` with build-time `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_WS_URL`.
- **Compose & CI (`docker-compose.yml`, `.github/workflows/ci.yml`):** Orchestrates `server` (`:8080`) + `web` (`:3000`) with `service_healthy` gating and runs automated live smoke tests in GitHub Actions (`docker-ci`). See [deployment guide](deployment.md).
