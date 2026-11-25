# HexScript Architecture

This document describes both the **Phase 0 baseline** (migrated directly from the original coursework codebase) and the **Phase 1–2 target architecture** defined in [the portfolio design spec](superpowers/specs/2026-11-25-upbeat-portfolio-design.md).

---

## 1. Phase 0 Baseline Architecture

### Backend (`apps/server`)
- **Entry & WebSocket Config (`Sever/`):**
  - `Application.java`: Spring Boot entry point.
  - `WebSocketConfig.java`: Registers STOMP endpoint `/demo-websocket` with broker prefix `/game/` and application destination prefix `/player`.
  - `GameSystemController.java`: Handles `/set/configuration`, `/set/checkSyntax`, `/set/constructionPlan`, `/start`, `/want/data`, `/set/changePlan`, `/nextAction`, `/nextTurn`, `/get/init_plan_sec`, `/get/plan_rev_sec`, and `/set/plan_rev_sec`.
- **Language Pipeline (`Tokenizer/`, `Parser/`, `AST/`):**
  - `PlanTokenizer` converts raw script text into arithmetic, block, identifier, keyword, and comment-stripped tokens.
  - `PlanParser` parses statements into a linked `StateTree` AST (`If`, `While`, `Assign`, `Action`, `BinaryArithExpr`, `InfoExpr`, `Identifier`, `Number`, `Dir`).
  - `PlanTree` exposes `iteratorRealTime()` to step through actions (`move`, `invest`, `collect`, `shoot`, `relocate`, `done`) lazily during gameplay.
- **Game Engine (`GameProcess/`, `Graph/`):**
  - `GameSystem`, `internalOperator`, `Territory`, `region`, `player`, `cityCrew`, `Clock`, and `Graph` track hexagonal grid ownership, region deposits, interest growth, budgets, and win conditions.

### Known Baseline Limitations Targeted in Phase 1–2
1. `GameSystemController` holds a single `GameSystem` field and `internalOperator`/`Graph` rely on static singletons (`instance()`), limiting the server to one global game at a time.
2. `PlanTokenizer` only ignores `' '` and `'\n'` (not `'\r'` or `'\t'`), and legacy `ParserTest` / `ParserSyntaxTest` / `PlanTreeTest` contain pre-existing failures from earlier coursework iterations.
3. `apps/web` opens a new STOMP `Client` per page with hardcoded `ws://localhost:8080/demo-websocket` and mixes prototype files (`Test1.tsx`, `Test2.tsx`, `Test3.tsx`) with Bootstrap.

---

## 2. Target Multi-Room Architecture (Phase 1–2)

```mermaid
sequenceDiagram
    participant P1 as Player 1 (Browser)
    participant API as REST /api/rooms
    participant WS as STOMP Broker
    participant Sess as GameSession + TurnScheduler
    participant P2 as Player 2 / Bot

    P1->>API: POST /api/rooms (mode, config)
    API-->>P1: { roomId, seatToken (seat=0) }
    P1->>WS: CONNECT (X-Seat-Token) + SUBSCRIBE /user/queue/state
    opt 2P Online Mode
        P2->>API: POST /api/rooms/{roomId}/join
        API-->>P2: { roomId, seatToken (seat=1) }
        P2->>WS: CONNECT (X-Seat-Token) + SUBSCRIBE /user/queue/state
    end
    P1->>WS: SEND /app/rooms/{roomId}/plan
    WS-->>P1: SyntaxCheckResponse (line, col, message)
    Sess->>Sess: TurnScheduler ticks AST actions in EXECUTING
    Sess-->>P1: Private PlayerRoomView (myPlan + Fog-of-War)
    Sess-->>P2: Private PlayerRoomView (myPlan + Fog-of-War)
```

### Key Architectural Upgrades
- **Explicit `GameContext` Injection:** `Expr.eval(bindings, ctx)` and `State` execution receive a per-session `GameContext` instead of calling static `internalOperator.instance()`.
- **Room & Seat Security:** `RoomManager` tracks concurrent `GameSession` instances by 6-character `roomId` and authorizes mutating REST/STOMP actions via ephemeral per-seat `seatToken`s.
- **Turn Lifecycle:** `LOBBY -> INIT_PLANNING -> REVISION -> EXECUTING -> GAME_OVER`. Human turns pause at `REVISION` so players can inspect the board and optionally revise their plan before execution; Bot turns auto-advance.
- **Fog of War & Plan Privacy:** Opponent Construction Plans are never exposed to the other player. In `2P Online`, `/user/queue/state` delivers per-seat filtered `territory` views.
- **Optional Timers:** `unlimitedTimers` defaults to `true` in `1P vs Bot` for stress-free exploration and can be enabled with server-enforced deadlines in `2P Online`.
