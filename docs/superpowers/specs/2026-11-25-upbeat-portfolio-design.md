# HexScript (`hexscript`) — Portfolio Architecture, Repo & Framework Design

**Date:** 2026-11-25  
**Status:** Approved (Project Name: `HexScript`, GitHub Repo: `hexscript`)  
**Target:** Elevate the UPBEAT coursework project (`261200 OOP Programming`) into a production-style Full-Stack Developer portfolio project, starting with Monorepo restructuring and GitHub setup before feature/refactoring work.

---

## 1. Intent & Why

Currently, the project exists as two disconnected local folders without Git history:
- `UPBEAT-Group-7-`: A Java 17 / Spring Boot 3 / Gradle backend containing a custom language **Tokenizer**, **Recursive-Descent Parser**, **AST Interpreter**, **Hexagonal Territory Engine**, **Graph**, **JUnit tests**, and a **WebSocket (STOMP)** controller.
- `UPBEAT-Group-7-React`: A Next.js 13 / TypeScript / React 18 frontend using `@monaco-editor/react`, `@stomp/stompjs`, Bootstrap, Framer Motion, and an SVG HexGrid.

The user wants to rebrand the game with a new original identity (expanded UI and gameplay beyond the original assignment) and elevate it into a portfolio project for **Developer** job applications. Technical recruiters and interviewers evaluating a portfolio repo look for:
1. Clean repository structure, Git hygiene, and clear documentation.
2. Thoughtful architecture (separation of concerns, thread-safe multi-room state, private player isolation, clean API/WebSocket contracts).
3. Modern, cohesive frontend UX instead of prototype/test scaffolding.
4. Automated tests, CI checks, native local execution (Java 17 + Node.js, without requiring local Docker), GitHub Actions Docker build verification, and direct Cloud deployment upon completion.

### Attribution & Credits Policy
- Credit **only** the original game specification designer and course instructor: **Asst. Prof. Chinawat Isradisaikul** (`261200 Object-Oriented Programming`, Chiang Mai University) in `README.md` and the in-app About/Credits view.
- Do **not** include legacy student group member lists from the original coursework UI/README.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Phase 0 — Repo Restructure & GitHub Baseline First:** Before refactoring code or adding features, initialize a single clean Git monorepo (`apps/server`, `apps/web`, `docs/`), migrate existing files cleanly without build/IDE junk (`node_modules/`, `.next/`, `build/`, `.gradle/`, `.idea/`), and push the structured repository to GitHub.
- **Multi-Room Online & Solo Bot Architecture:** Eliminate static singletons (`internalOperator.instance()`, `Graph.instance()`) and single-game controller state (`GameSystemController.gameSystem`) so the backend safely supports concurrent isolated rooms in **1P vs Bot** and **2P Online Room** modes.
- **Authoritative Server Execution & Turn Flow:** Move step-by-step action execution onto a server-side room scheduler, pausing before each human turn (`REVISION` phase) so players can revise their Construction Plan or run the turn, while Bot turns auto-execute.
- **2P Online Privacy (Fog of War):** Keep opponent Construction Plans private at all times and enforce Fog-of-War territory visibility in 2P Online rooms via per-seat private STOMP destinations.
- **Structured Language Diagnostics & Bug Fixes:** Upgrade syntax verification from boolean to structured diagnostics (line, column, message) and fix known legacy Java engine bugs (`Graph` state leak, `nearby()` infinite loop, `\r`/`\t` tokenization, `PlanParser` casts).
- **Production-Grade Frontend Stack:** Rebuild the UI on Next.js (App Router) + TypeScript + Tailwind CSS + shadcn/ui + Zustand + Monaco Editor with a single persistent STOMP WebSocket service and environment-driven endpoints.
- **Verification & Reproducibility:** Preserve and expand JUnit 5 tests, add Spring Boot REST/STOMP integration tests, add Vitest frontend tests, configure `docker-compose.yml`, and set up GitHub Actions CI.

### Non-Goals (Out of Scope for This Milestone)
- Rewriting the UPBEAT language Tokenizer/Parser/AST engine from Java to TypeScript.
- Supporting 2P Local Hot-Seat mode (explicitly excluded in favor of **1P vs Bot** and **2P Online Room**).
- Implementing full user accounts/OAuth, ELO matchmaking, payments, or persistent SQL databases (in-memory room management behind a repository interface is sufficient for this phase).
- Building native mobile apps.

### Anti-Goals
- Leaving legacy coursework artifacts (`Sever` package typo, `peekCiryCrew`, `Test1`/`Test2`/`Test3`, `StatusDisplsy`, broken `dataTypes/configulation` import in `pages/index.tsx`, legacy teammate credits).
- Hardcoding `ws://localhost:8080/demo-websocket` inside UI pages or opening a new STOMP client on every page navigation.
- Mixing Bootstrap CDN/packages with Tailwind CSS.
- Tracking generated artifacts (`node_modules`, `.next`, `build`, `.gradle`, `.idea`) in Git.

---

## 3. Constraints

1. **GitHub First Workflow:** Restructure the directory layout, initialize Git, add `.gitignore` and baseline docs, and push to GitHub **before** starting deep code refactoring and UI expansion.
2. **Preserve Core Java Domain Value:** Keep Java 17+ / Spring Boot 3 + Gradle for the backend (`Approach 1` selected by the user) because the custom language interpreter (`Tokenizer` / `Parser` / `AST`) and OOP game engine are core engineering highlights.
3. **Preserve Core Plan Compatibility:** Existing valid test plans in `src/test/AllPlanTestFiles/` and `src/ConstructionPlan.txt` must continue to parse and execute accurately.
4. **Solo Reviewer Usability:** Anyone inspecting the GitHub repository must be able to run the full stack natively with Java 17 + Node.js (without requiring local Docker, while optionally supporting `docker compose up` for reviewers who have Docker) and immediately play a complete game in **1P vs Bot** mode without timing out on default unlimited solo timers.
5. **Direct Cloud Deployability (Post-Completion):** Frontend and backend must read URLs and CORS/WS origins from environment variables (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`, `CORS_ALLOWED_ORIGINS`, `PORT`). No local Docker is installed on the dev machine; Docker builds are verified in GitHub Actions CI, and once all phases are complete, the application deploys directly to Cloud.

---

## 4. Approaches Evaluated

| Approach | Summary | Trade-offs | Decision |
| --- | --- | --- | --- |
| **Approach 1: Monorepo Full-Stack (Spring Boot + Next.js/Tailwind + CI Docker/Cloud)** | Unified Git monorepo (`apps/server`, `apps/web`), refactored multi-room Java backend with private per-seat WebSockets, modernized Next.js/Tailwind/Monaco frontend, native local execution (no local Docker), GitHub Actions Docker build CI, and direct Cloud deployment upon completion. | Preserves the strong Java Compiler/AST/OOP engine; uses Cloud hosting directly for deployment once all phases are complete. | **Selected** |
| **Approach 2: Monorepo TypeScript-Unified (Next.js + TS Game Engine)** | Port Tokenizer/Parser/AST/Territory from Java to TypeScript for browser/Node execution. | Single-click free Vercel deploy, but discards Java/Spring Boot showcase value and requires full rewrite of 30+ classes and tests. | Rejected |
| **Approach 3: Two Separate Git Repos** | Clean up backend and frontend in separate repositories. | Harder for recruiters to inspect/run together and harder to synchronize contracts and CI. | Rejected |

---

## 5. Decided Architecture, Repository Layout & Frameworks

### 5.1 Repository & Project Folder Structure

Target unified Git monorepo layout for **HexScript**:

```text
hexscript/
├── .github/
│   └── workflows/
│       └── ci.yml                  # Backend Gradle tests + Frontend lint/typecheck/test/build + Docker build check
├── apps/
│   ├── server/                     # Java 17+ / Spring Boot 3 / Gradle backend (migrated from UPBEAT-Group-7-)
│   │   ├── Dockerfile
│   │   ├── build.gradle
│   │   ├── settings.gradle         # rootProject.name = 'server'
│   │   ├── gradlew / gradlew.bat / gradle/
│   │   └── src/
│   │       ├── main/
│   │       │   ├── java/com/game/  # Clean base package replacing Sever / AST / GameProcess / Graph
│   │       │   │   ├── ServerApplication.java
│   │       │   │   ├── config/     # WebSocketConfig, CorsConfig
│   │       │   │   ├── api/        # RoomController (REST) & GameWebSocketController (STOMP)
│   │       │   │   ├── api/dto/    # Immutable Java record DTOs & viewer-filtered state views
│   │       │   │   ├── session/    # RoomManager, GameSession, SeatAuth, TurnScheduler, BotController
│   │       │   │   ├── engine/     # GameSystem, GameOperator, GameContext, Territory, Region, Player, CityCrew, Clock, Graph
│   │       │   │   ├── language/
│   │       │   │   │   ├── tokenizer/
│   │       │   │   │   ├── parser/
│   │       │   │   │   └── ast/
│   │       │   │   └── exception/  # LexicalError, SyntaxError, EvalError, GameRuleExceptions
│   │       │   └── resources/
│   │       │       ├── application.yml
│   │       │       └── plans/      # Default sample & bot construction plans
│   │       └── test/
│   │           ├── java/com/game/
│   │           │   ├── language/   # Migrated Tokenizer, Parser, AST, Variable tests + bugfix regression tests
│   │           │   ├── engine/     # Territory, Graph, GameOperator, TurnScheduler unit tests
│   │           │   └── api/        # Room REST, seat authorization, privacy & STOMP integration tests
│   │           └── resources/plans/# Migrated AllPlanTestFiles
│   │
│   └── web/                        # Next.js / TypeScript / Tailwind frontend (migrated from UPBEAT-Group-7-React)
│       ├── Dockerfile
│       ├── package.json
│       ├── next.config.mjs
│       ├── tailwind.config.ts
│       ├── tsconfig.json
│       ├── .env.example
│       ├── public/                 # Clean static assets (brand logo, tutorial diagrams)
│       └── src/
│           ├── app/                # Next.js App Router: / (Home/Lobby), /how-to-play, /rooms/[roomId]
│           ├── components/
│           │   ├── ui/             # shadcn/ui primitives (Button, Card, Input, Badge, Dialog, Tabs)
│           │   └── layout/         # Navbar, Credits/About modal, theme shell
│           ├── features/
│           │   ├── lobby/          # Create Room (1P vs Bot / 2P Online), Join by Room Code, Config Presets & Timers
│           │   ├── editor/         # Monaco Editor wrapper, custom Monarch syntax highlighting, error markers, cheat sheet
│           │   ├── board/          # Refactored SVG HexBoard, HexTile, Fog-of-War tile masking, unit markers, zoom/pan
│           │   └── gameplay/       # Phase banner, Run Turn / Auto-Play toggle, Speed Controls, Action Feed, Countdown, Victory
│           ├── stores/             # Zustand stores (useGameStore, useConnectionStore)
│           ├── services/           # Single STOMP WebSocket client manager & typed REST API client
│           ├── types/              # TypeScript types matching backend record DTOs
│           └── __tests__/          # Vitest + React Testing Library tests
│
├── docs/
│   ├── architecture.md             # System design, WebSocket event flow, AST interpreter, Fog-of-War design
│   ├── language-spec.md            # Construction Plan grammar, operators, info expressions, examples
│   ├── screenshots/                # UI & gameplay GIF/images for README
│   └── superpowers/specs/          # Design specifications
├── docker-compose.yml              # Runs server (:8080) + web (:3000) with healthchecks
├── .gitignore                      # Root ignore rules for Java/Gradle, Node/Next.js, OS, IDE
└── README.md                       # Project showcase, architecture diagram, quick start, credits, roadmap
```

*Phase 0 Migration Note:* During initial Phase 0 setup (before refactoring), `UPBEAT-Group-7-` moves cleanly into `apps/server` and `UPBEAT-Group-7-React` moves cleanly into `apps/web` (excluding `node_modules/`, `.next/`, `build/`, `.gradle/`, `.idea/`) so the repository is cleanly organized and pushed to GitHub immediately.

---

### 5.2 Backend Stack & Decided Gameplay Architecture (`apps/server`)

* **Frameworks & Libraries:**
  * **Language & Runtime:** Java 17 (LTS)
  * **Framework:** Spring Boot 3.x (`spring-boot-starter-web`, `spring-boot-starter-websocket`, `spring-boot-starter-validation`, `spring-boot-starter-actuator`)
  * **Build Tool:** Gradle (via existing wrapper)
  * **Testing:** JUnit 5, AssertJ, Mockito, Spring Boot Test (`@SpringBootTest` + `WebSocketStompClient`)

* **Decided Runtime & Multiplayer Mechanics:**
  1. **Game Modes & Ephemeral Seat Tokens (Decision 1A):**
     * Supports **1P vs Bot** (server fills Seat 2 with `BotController` using a built-in strategy plan) and **2P Online Room** (Player 1 creates a room and receives a shareable 6-char `roomId`; Player 2 joins via `/api/rooms/{roomId}/join`).
     * On room creation or join, the server issues an ephemeral UUID `seatToken` (`playerSeat`: `0` or `1`) stored client-side in `sessionStorage` and validated via REST headers (`X-Seat-Token`) and STOMP connect/message headers on all player-mutating operations (`submitPlan`, `revisePlan`, `runTurn`, `setSpeed`, `pause`).
  2. **Authoritative Server Execution & Pause-Between-Turns Flow (Decision 2A):**
     * Each `GameSession` owns a `ScheduledExecutorService` (or shared Spring task scheduler) driving action-by-action AST execution (`GamePhase`: `LOBBY -> INIT_PLANNING -> REVISION -> EXECUTING -> GAME_OVER`).
     * **Human Turn Start (`REVISION`):** Execution pauses before each human player's turn so they can inspect the board and either submit a revised plan (deducting `rev_cost` on valid syntax change) or click **Run Turn** (plus an optional **Auto-Play** toggle to skip manual confirmation on subsequent turns).
     * **Bot Turn:** In 1P vs Bot, Bot turns transition automatically into `EXECUTING` without waiting for manual confirmation.
     * **Speed Controls & Pause:** Adjusting playback speed (e.g., `0.5x`, `1x`, `2x`, `4x`) or pausing updates the room's server tick interval (in 2P Online, restricted to the active player or room host — **Builder Call: allow either seated player in 2P Online only to pause/adjust speed during their own turn, or let room host set default tick speed**).
  3. **Privacy & Fog of War in 2P Online (Decision 3A):**
     * **Construction Plans:** Never broadcast opponent plan text to the other seat. Each player only ever receives their own `myPlan`.
     * **2P Online Visibility:** Server constructs a per-seat `PlayerRoomView` using Fog-of-War filtering (`getVisibleTerritoryFor(seat)`): opponent-owned regions outside visible range mask `deposit`, `owner`, and opponent `budget`, while revealing player's own territories, adjacent/nearby info, and action events visible to that seat.
     * **1P vs Bot Visibility:** Full observation mode (shows full territory deposits and Bot budget/moves for easier learning and portfolio demo inspection, with optional Fog-of-War toggle).
     * **STOMP Channel Separation:** Public room metadata/phase events broadcast to `/topic/rooms/{roomId}/events`, while player-specific state views (containing `myPlan` and Fog-of-War `territory`) deliver to seat-authenticated channels (`/topic/rooms/{roomId}/seat/{seatToken}` or Spring user destination `/user/queue/state` — **Builder Call: use Spring STOMP user-session `/user/queue/state` mapped to validated `seatToken` on STOMP `CONNECT` so raw tokens are never exposed in subscribed topic paths**).
  4. **Configurable / Optional Timers (Decision 4):**
     * `init_plan` and `plan_rev` timers support an **`unlimitedTimers` flag** (default **`true` in 1P vs Bot** so recruiters/interviewers can inspect the board and write scripts freely without forced timeout; configurable **`false`/timed in 2P Online**).
     * When timers are active, `GameSession` enforces deadlines on the server and sends `phaseDeadlineEpochMs` in state snapshots so client countdowns stay synchronized. If a timer expires before a valid new plan is submitted, the server falls back to the player's last valid plan (or default starter plan during initial planning) and advances the phase.
  5. **Legacy Engine Refactorings & Bug Fixes Included:**
     * Remove static `internalOperator.instance()` and `Graph.instance()` singletons by passing an explicit `GameContext` to AST evaluation (`Expr.eval(bindings, ctx)`, `State.eval(...)`) and isolating `Graph` per `Territory`.
     * Remove misplaced `@Component` annotations on domain entities (`PlanTree`, `InfoExpr`, `Clock`, `player`, `Territory`, `PlanTokenizer`, `PlanParser`, `DisplayGameSystem`, `internalOperator`).
     * Fix `Graph.executeList` accumulation leak across path queries, `internalOperator.nearby()` boundary/loop bug, `\r`/`\t` whitespace handling in `PlanTokenizer`, and `ClassCastException` edge cases in `PlanParser`.
     * Upgrade syntax checking from boolean to structured `SyntaxCheckResponse(boolean valid, String message, Integer line, Integer column)`.

---

### 5.3 Frontend Stack & Decided Architecture (`apps/web`)

* **Frameworks & Libraries:**
  * **Framework:** Next.js 14/15 (App Router) + React 18 + TypeScript (`strict: true`)
  * **Styling & UI:** **Tailwind CSS** + **shadcn/ui** + `lucide-react` (completely removing `bootstrap` and legacy CSS modules)
  * **State & Networking:** **Zustand** (`useGameStore`, `useConnectionStore`) + single `@stomp/stompjs` WebSocket client (`NEXT_PUBLIC_WS_URL`) + typed REST fetch wrapper (`NEXT_PUBLIC_API_URL`)
  * **Code Editor:** `@monaco-editor/react` with custom Monarch syntax highlighting for the Construction Plan language + inline syntax error markers + embedded Language Cheat Sheet drawer
  * **Animations:** `framer-motion` (clean turn/victory animations, dark-mode tactical aesthetic replacing heavy `tsparticles` background)
  * **Testing:** **Vitest** + **React Testing Library** + ESLint + `tsc --noEmit`

* **Key Frontend Modules:**
  1. **Unified Room Route (`/rooms/[roomId]`):** Replaces the fragmented 7-page Pages Router navigation (`SetConfigurationPlan` -> `SetConstructionPlanPlayer1/2` -> `CurrentConstructionPlan` -> `UpdateConstructionPlan` -> `TerritoryPage` -> `FinishPage`) with a single stateful Game Room view backed by one STOMP session and `GamePhase`-driven layout.
  2. **HexBoard (`src/features/board/`):** Replaces `Test1.tsx`, `Test2.tsx`, `Test3.tsx`, and `grid/` with clean typed SVG components supporting Fog-of-War unknown tile styling, City Center / City Crew visual indicators, deposit heat coloring, and hover tooltips.
  3. **Null-Safe Gameplay HUD (`src/features/gameplay/`):** Displays current phase, active player, budget, step-by-step Action Execution Log, `Run Turn` / `Revise Plan` / `Auto-Play` controls, `Speed Controls`, and synchronized server deadline countdown.

---

### 5.4 DevOps, CI & Portfolio Documentation

* **Local Development Workflow (No Local Docker):** Docker is **not** installed or run on the local development machine. Backend (`apps/server`) runs natively with Java 17 + Gradle wrapper (`./gradlew bootRun` / `.\gradlew.bat bootRun`), and frontend (`apps/web`) runs natively with Node.js + npm (`npm run dev` / `npm.cmd run dev`).
* **Docker (`docker-compose.yml` — CI & Cloud Packaging):** Multi-stage Dockerfiles for `apps/server` (`eclipse-temurin:17-jdk-alpine` -> `17-jre-alpine`) and `apps/web` (Node 20 Alpine Next.js standalone) with healthchecks, maintained for CI verification and cloud portability rather than local Docker execution.
* **CI (`.github/workflows/ci.yml`):** Runs `./gradlew test`, frontend `lint` + `typecheck` + `test` + `build`, and **`docker compose build` on GitHub Actions (`ubuntu-latest`)** to test and verify Docker builds remotely without needing Docker installed locally.
* **Direct Cloud Deployment (Post-Completion):** After Phases 1–3 are complete and all CI gates pass, deploy directly to Cloud (e.g., `apps/web` on Vercel and `apps/server` on Railway / Render / Fly.io) configured via environment variables (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`, `CORS_ALLOWED_ORIGINS`, `PORT`).
* **Portfolio Documentation:** Root `README.md` (overview, Mermaid architecture diagram, native local & optional Docker quick start, Cloud deployment notes, feature highlights, screenshots, single-designer academic attribution), `docs/architecture.md`, and `docs/language-spec.md`.

---

## 6. Calls Made by Architect (Minor Decisions)

1. **GitHub First (Phase 0) Clean Migration:** Move existing `UPBEAT-Group-7-` and `UPBEAT-Group-7-React` into `apps/server` and `apps/web` with root `.gitignore`, `.github/`, `README.md`, and `docs/` first so GitHub history starts clean from day one before code refactoring begins.
2. **STOMP Private User Queue over Token-in-Topic:** Route per-seat Fog-of-War state & private Construction Plan through Spring STOMP `/user/queue/state` bound to `seatToken` on `CONNECT` rather than exposing `seatToken` inside public topic URLs.
3. **2P Online Playback Controls:** In `EXECUTING` phase during 2P Online, the active turn's player controls Pause/Speed (while room host sets initial speed) to prevent two clients from fighting over playback state.
4. **Java 17 & `record` DTOs:** Keep Java 17 + Gradle wrapper compatibility while adopting Java `record`s for new immutable API/WebSocket DTOs.
5. **In-Memory Room Persistence:** Use `ConcurrentHashMap` behind a `RoomRepository` interface so both native local execution (without Docker or external DB setup) and direct Cloud deployment run with zero external database dependencies while keeping future DB/Redis extension clean.

---

## 7. Left to the Implementation Plan / Builder

- Exact visual palette, typography, and shadcn/ui theme tokens.
- Exact Gradle / npm dependency versions compatible with current LTS releases.
- Detailed task breakdown across **Phase 0 (Repo Structure & GitHub Push)**, **Phase 1 (Backend Multi-Room, Engine Bugfixes & Bot)**, **Phase 2 (Frontend App Router, Tailwind, HexBoard & Monaco)**, and **Phase 3 (GitHub Actions Docker Build CI, Portfolio Docs & Direct Cloud Deployment)**.
- Future roadmap items (replay viewer, match history persistence, advanced Bot scripts).
