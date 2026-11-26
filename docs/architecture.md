# HexScript Architecture

This document describes the current **HexScript** full-stack architecture implemented across `apps/server` (**Java 25 LTS**, **Spring Boot 4.2.0**, **Gradle 9.9.2**) and `apps/web` (**Next.js 16**, **React 19**, **Tailwind CSS v4**, **shadcn/ui**, **Vitest**), aligned with [the portfolio design spec](superpowers/specs/2026-11-25-upbeat-portfolio-design.md) and [the language specification](language-spec.md).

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
  - `POST /api/rooms` — Creates a `ONE_PLAYER_BOT` or `TWO_PLAYER_ONLINE` match and returns `CreateRoomResponse` with cryptographic `seatToken` for seat `0`.
  - `POST /api/rooms/{roomId}/join` — Joins seat `1` of a `TWO_PLAYER_ONLINE` room and broadcasts updated room state.
  - `GET /api/rooms/{roomId}` — Returns a viewer-scoped `RoomViewResponse` authorized via `X-Seat-Token`.
  - `POST /api/plans/validate` — Runs stateless `PlanParser.validate(script)` and returns `SyntaxCheckResponse` with line/column diagnostics.
- **`RoomWebSocketController`:**
  - `/app/rooms/{roomId}/plan` — Validates, compiles, and stores the caller's Construction Plan.
  - `/app/rooms/{roomId}/turn/execute` — Advances/executes the active turn when allowed by the turn phase.
  - `/app/rooms/{roomId}/turn/auto-play` — Toggles per-seat auto-play (`AutoPlayRequest`).
  - `/app/rooms/{roomId}/playback` — Controls execution pause state and `PlaybackSpeed` (`PlaybackRequest`).
  - `/app/rooms/{roomId}/sync` — Re-pushes the caller's latest private `RoomViewResponse`.
  - `@MessageExceptionHandler` routes `InvalidPlanException` and runtime domain/authorization exceptions to `/user/queue/errors`.
- **`GlobalExceptionHandler`:** Translates domain, header, authorization, and JSON parsing errors into structured `ApiErrorResponse` HTTP payloads (`400`, `403`, `404`, `409`).

### Multi-Room Orchestration (`com.hexscript.room`)
- **`RoomManager`:** Thread-safe `ConcurrentHashMap` registry mapping 6-character `roomId`s to `GameSession` instances and `seatToken`s to `SeatPrincipal`s.
- **`GameSession`:** `ReentrantLock`-guarded match state machine coordinating `TurnPhase` (`LOBBY -> INIT_PLANNING -> REVISION -> EXECUTING -> GAME_OVER`), phase deadlines, optional `unlimitedTimers`, playback speed, and turn execution.
- **`RoomBroadcaster` & `RoomViewProjection`:** Projects leak-proof per-seat `RoomViewResponse` snapshots onto `/user/queue/state`. Opponent Construction Plans are never serialized to the opposing seat, and `TWO_PLAYER_ONLINE` applies **Fog of War** across tiles, player summaries, and recent turn events outside the viewer's owned + adjacent hex vision set.
- **`TurnScheduler`:** `@Scheduled` fixed-delay tick (`hexscript.scheduler.tick-ms=100`) checking turn deadlines, stepping AST execution playback, and evicting idle rooms (`hexscript.scheduler.idle-ttl-ms`, default 2 hours).

### Language Pipeline (`com.hexscript.lang`, `com.hexscript.lang.ast`)
- **`PlanTokenizer` & `PlanParser`:** Tokenizes scripts (ignoring spaces, tabs, newlines, carriage returns, and `#` comments) and parses statements into an immutable AST (`PlanProgram`) with bounded recursion depth and structured `SyntaxDiagnostic` error reporting.
- **`PlanExecutor`:** Evaluates AST expressions and statements (`AssignStmt`, `IfStmt`, `WhileStmt`, `BlockStmt`, `ActionStmt`, `BinaryExpr`, `InfoExpr`, `IdentifierExpr`, `NumberExpr`) against an injected `GameContext`, bounded by `GameConfig.maxStatementsPerTurn` (default `10_000`).

### Game Engine & Bot (`com.hexscript.engine`, `com.hexscript.bot`)
- **`GameEngine`, `GameContext`, `GameConfig`, `Territory`, `HexGrid`, `Region`, `CityCrew`, `PlayerState`, `TurnEvent`:** Pure, per-match hexagonal grid simulation tracking region deposits, interest growth, budgets, crew movement/combat/investment, and win conditions without global mutable state.
- **`BotDifficulty` & `BotPlanLibrary`:** Supplies Construction Plans for the AI opponent in `ONE_PLAYER_BOT` matches.

---

## 3. Frontend Architecture (`apps/web`)

### Current Foundation (Stack Upgrade Complete)
- **Framework & Tooling:** **Next.js 16** (App Router), **React 19**, **TypeScript** (`strict: true`), **Tailwind CSS v4** (`@import "tailwindcss";` + CSS theme tokens in `src/app/globals.css`), **ESLint 9** flat config, and **Vitest** + React Testing Library.
- **UI & Gameplay Libraries:** `shadcn/ui` primitives (`src/components/ui/badge.tsx`, `button.tsx`, `card.tsx`), `lucide-react`, `clsx`, `tailwind-merge`, `class-variance-authority`, plus Phase 2 gameplay packages installed and ready (`@monaco-editor/react`, `monaco-editor`, `@stomp/stompjs`, `zustand`, `motion`).
- **Runtime Configuration (`src/lib/env.ts`, `.env.example`):** `getRuntimeEnv()` resolves `NEXT_PUBLIC_API_URL` (default `http://localhost:8080`) and `NEXT_PUBLIC_WS_URL` (default `ws://localhost:8080/ws`).
- **Entry Shell (`src/app/layout.tsx`, `src/app/page.tsx`):** Dark-mode App Router shell verifying runtime endpoints, static assets (`public/logo.png`, `public/howToPlay/*`), and UI component rendering via `src/app/__tests__/page.test.tsx` and `src/lib/__tests__/env.test.ts`.

### Phase 2 Gameplay UI Target
Phase 2 builds the interactive game client on top of this Next.js 16 foundation:
1. **Lobby & Match Setup:** Create `1P vs Bot` or `2P Online` rooms via `POST /api/rooms` or join by `roomId` via `POST /api/rooms/{roomId}/join`.
2. **Single Zustand + STOMP Store:** One persistent `@stomp/stompjs` client connecting to `NEXT_PUBLIC_WS_URL` (`/ws`) with `X-Seat-Token`, subscribing to `/user/queue/state` and `/user/queue/errors`.
3. **Interactive HexBoard + Fog of War:** SVG hex grid rendering owned/visible/fogged tiles, City Crew position, and `Motion` transitions.
4. **Monaco Construction Plan Editor:** Custom HexScript language syntax highlighting, live validation via `POST /api/plans/validate`, inline diagnostic markers, and turn/playback controls.
