# HexScript

[![HexScript CI](https://github.com/panyapat-wongdee/hexscript/actions/workflows/ci.yml/badge.svg)](https://github.com/panyapat-wongdee/hexscript/actions/workflows/ci.yml)
[![CodeQL SAST](https://github.com/panyapat-wongdee/hexscript/actions/workflows/codeql.yml/badge.svg)](https://github.com/panyapat-wongdee/hexscript/actions/workflows/codeql.yml)

> **Programmable Hex-Grid Strategy Game** — Write tactical control scripts in a custom domain-specific language to command your City Crew, expand hexagonal territory, manage resources, and outmaneuver opponents in real time.

---

## Overview

**HexScript** is a full-stack programmable strategy game built around a custom **Tokenizer → Recursive-Descent Parser → AST Interpreter** paired with a multi-room hexagonal grid game engine (**Java 25 LTS** / **Spring Boot 4.2.0** / **Gradle 9.9.3**) and a modern web client (**Next.js 16** / **React 19** / **TypeScript** / **Tailwind CSS v4** / **shadcn/ui** / **Monaco Editor**).

Rather than manually clicking unit movements each turn, players author **Construction Plans** using a dedicated scripting language (`while`, `if/then/else`, arithmetic expressions, spatial radar queries, and tactical actions). The server validates syntax into an Abstract Syntax Tree (AST) and executes player strategies turn-by-turn over WebSockets (STOMP) with per-seat authentication, Fog-of-War isolation, and optional turn timers.

---

## System Architecture

```mermaid
flowchart LR
    subgraph Client ["apps/web (Next.js 16 + React 19 + TypeScript)"]
        UI[App Router UI & Lobby]
        Editor[Monaco Editor + Syntax Markers]
        Board[HexBoard + Fog of War + Motion]
        Store[Zustand Store + STOMP Client]
        UI --> Store
        Editor --> Store
        Board --> Store
    end

    subgraph Server ["apps/server (Java 25 + Spring Boot 4.2.0)"]
        REST[RoomRestController]
        WS[RoomWebSocketController + STOMP /ws]
        Sess[RoomManager + GameSession + TurnScheduler]
        Bot[BotPlanLibrary]
        Engine[GameEngine + Territory + HexGrid]
        Lang[PlanTokenizer + PlanParser + PlanExecutor]

        REST --> Sess
        WS --> Sess
        Sess --> Bot
        Sess --> Engine
        Sess --> Lang
        Engine <--> Lang
    end

    Store -- "HTTP /api/rooms & /api/plans/validate" --> REST
    Store <-- "STOMP /ws (/app/rooms/* & /user/queue/state)" --> WS
```

---

## Monorepo Structure

```text
hexscript/
├── .github/workflows/       # GitHub Actions CI (`ci.yml`), CodeQL SAST (`codeql.yml`), & GHCR/Cloud Run CD (`release.yml`)
├── apps/
│   ├── server/              # Java 25 LTS + Spring Boot 4.2.0 + Gradle 9.9.3 backend + Dockerfile
│   └── web/                 # Next.js 16 standalone + React 19 + Tailwind v4 frontend + Dockerfile
├── docs/
│   ├── architecture.md      # Backend, frontend & scaling roadmap architecture reference
│   ├── deployment.md        # Cloud deployment (Render / Railway / Fly.io / Cloud Run + Vercel) & Docker guide
│   ├── runbook.md           # Operational runbook (probes, OOM, rate limits, shutdown, rollbacks)
│   ├── language-spec.md     # HexScript Construction Plan grammar & semantics
│   ├── openapi.yaml         # OpenAPI 3.1 REST & x-stomp-endpoints contract
│   ├── parity/              # Shared Java <-> TypeScript syntax & execution parity corpora
│   └── superpowers/         # Design specs & milestone implementation plans
├── deploy/
│   └── cloudrun-service.yaml # Google Cloud Run single-instance service template
├── docker-compose.yml       # Full-stack multi-container orchestration with healthchecks
├── render.yaml              # Render Blueprint for containerized backend deployment
└── SECURITY.md              # Vulnerability disclosure policy & supported versions
```

---

## Tech Stack

| Layer | Current Stack |
| --- | --- |
| **Backend Core** | Java 25 LTS (Temurin), Spring Boot 4.2.0, Gradle 9.9.3, Virtual Threads (`spring.threads.virtual.enabled=true`), Java `record` DTOs |
| **Language Engine** | Hand-written `PlanTokenizer`, Recursive-Descent `PlanParser` (depth-bounded), `PlanExecutor` with injected `GameContext` & structured diagnostics |
| **Real-Time & Multi-Room** | REST (`/api/rooms`, `/api/plans/validate`, `/api/health`, `/api/health/live`, `/api/health/ready`), 3-room cap with `1m` `GAME_OVER` / `10m` idle auto-eviction, manual `DELETE /api/rooms/{roomId}`, STOMP WebSocket (`/ws`), `X-Seat-Token` auth, `/user/queue/state` Fog-of-War views, `TurnScheduler`, optional timers |
| **Frontend** | Next.js 16 (App Router, `standalone`), React 19, TypeScript (strict), Tailwind CSS v4, shadcn/ui, Monaco Editor, Motion, Zustand, `@stomp/stompjs`, Public Room Browser & on-demand cold-start wake-up UX |
| **Testing, Containers & DevOps** | JUnit 5 + JaCoCo + Spring Boot 4 / STOMP integration tests, Vitest + V8 coverage + React Testing Library, ESLint 10, Playwright E2E (desktop + mobile), CodeQL SAST & Trivy CVE/SARIF scans, Multi-stage Dockerfiles + Docker Compose, GitHub Actions CI & GHCR/Cloud Run SLSA release workflow (`.github/workflows/release.yml`) |

---

## Development Roadmap

- [x] **Phase 0 — Monorepo & GitHub Baseline:** Unified repo layout (`apps/server`, `apps/web`), Git hygiene, baseline CI, architecture & language docs.
- [x] **Phase 1 — Multi-Room Backend & Stack Upgrade:** Replaced static singletons with `GameContext` injection, added `RoomManager` + ephemeral `X-Seat-Token` auth, `TurnScheduler`, **1P vs Bot** + **2P Online** Fog-of-War, optional timers, REST (`/api/rooms`, `/api/plans/validate`), STOMP (`/ws`, `/app/rooms/*`, `/user/queue/state`, `/user/queue/errors`), upgraded backend to **Java 25 LTS / Spring Boot 4.2.0 / Gradle 9.9.3** with virtual threads, and upgraded `apps/web` foundation to **Next.js 16 / React 19 / Tailwind CSS v4 / shadcn/ui / Monaco Editor / Motion / Zustand / Vitest**.
- [x] **Phase 2 — Full Gameplay UI (`apps/web`):** Lobby & room creation/join flow (`/`), dedicated `/how-to-play` reference guide, single Zustand + `@stomp/stompjs` store, SVG + Motion `HexBoard` with Fog-of-War & `TileInspector`, custom Monaco `HexScriptEditor` with Monarch highlighting & diagnostic markers, and `/play/[roomId]` live match workspace with HUD, turn/playback controls, countdown timers, and `ActionFeed`.
- [x] **Phase 3 — CI Docker Verification, Cloud Deployment & Polish:** Backend `/api/health` readiness endpoint, multi-stage Dockerfiles (`eclipse-temurin:25-jre-alpine`, `node:24-alpine` standalone), `docker-compose.yml` with healthchecks, GitHub Actions `docker-ci` live container smoke tests, `render.yaml` & `docs/deployment.md`, and portfolio documentation polish.
- [x] **Phase 4 — Gameplay Polish, Live IDE Debugger, 4-Tier Bots & Board UX:** International 4-tier bot skill levels (`EASY`, `NORMAL`, `HARD`, `EXPERT`) with a tactical hunter `EXPERT` AI, AST line tracking & viewer-scoped live script debugger (`myVariables`, `currentExecutingLine`, Monaco executing-line highlight, collapsible `Reference`/snippet drawer, `localStorage` saved scripts, `Ctrl/Cmd+Enter` & guarded `Space` shortcuts), `HexBoard` tactical VFX, wheel zoom, drag-pan, Fog-safe hover tooltip, `Center Crew`/`Follow Action`, procedural Web Audio SFX toggle, Match Archetypes (`Quick Duel`, `Standard`, `Mega Map`), editable Room Browser callsign, and `POST /api/rooms/{roomId}/bot-fill`.
- [x] **Phase 5 — Rematch, Script Reveal, Delta WebSocket Sync, Spectator Mode & Social Polish:** In-room `POST /api/rooms/{roomId}/rematch` preserving seats and human drafts, per-match combat/economy stats (`MatchStatsSummary`) & strict natural-`GAME_OVER`-only opponent/bot script reveal (`revealedPlans`), monotonic `stateSeq` + incremental `DELTA` (`RoomDeltaMessage`) WebSocket patches with auto-`/sync` gap recovery, Fog-safe Spectator Mode (`POST/DELETE /api/rooms/{roomId}/spectate`, open on non-Fog `1P vs Bot` unless disabled & explicit `allowSpectators` opt-in on `2P Online`/Fog, read-only workspace), throttled `2P Online` Quick Emotes (`/app/rooms/{roomId}/emote` -> `/user/queue/emotes`), and awake/visibility-guarded Lobby auto-refresh.
- [x] **Phases 6–8 — DSL Expansion, Dry-Run Simulator, Terrain, 1P Fog Practice & `/puzzles` Sandbox:** Added relational/logical operators (`==`, `!=`, `<`, `<=`, `>`, `>=`, `&&`, `||`, `!`), `min`/`max`/`abs`, `turn`/`centerrow`/`centercol`/`canmove`, 100% client-side Fog-safe Dry-Run Turn Simulator (`turnSimulator.ts`), symmetric special terrain (`GOLD_VEIN`, `OBSTACLE`, `FORTRESS`, `WATCHTOWER`, `RUIN` with single-component BFS connectivity), optional `1P vs Bot` Fog-of-War Practice mode, interactive `/puzzles` 10-mission client-side sandbox with 3-star ratings, `continue-bot` disconnect recovery, `RateLimitFilter` + `ServerShutdownNotifier` resilience, and Cloud Run deployment template.
- [x] **Phase 9 — HexScript v2, Territory Control, Bot Personalities, Match Replay & Quick Play:** Added HexScript v2 dynamic directions (`move(expr)`, `shoot(expr, expr)`, `nearby(expr)`, `canmove(expr)`), unary `-`, optional `else`, `log <expr>`, built-in `terrain`/`owner`/`centerdeposit`/`ownedcount`, Territory Control (`territoryWinPercent`, 2 consecutive rounds from Turn 6) and `TURN_LIMIT` win conditions, 5 `BotPersonality` profiles with adaptive swaps, `POST /api/rooms/quick-play`, `POST /api/rooms/{roomId}/resign`, and Zero-DB `/replay` Match Replay Theater (`localStorage` + `#replay2=` / `#replay=` URL hash sharing).

---

## Current Status & Quick Start

> **Current Status:** All Phases (0–9) and post-v2 hardening are complete. `apps/server` passes its full JUnit 5 + STOMP test suite and packages an executable `bootJar`; `apps/web` passes ESLint 10 (0 warnings), TypeScript strict checking, Vitest component/store/unit tests, and Next.js standalone production builds; and multi-stage Docker images + `docker-compose.yml` are verified in GitHub Actions `docker-ci`.

### Prerequisites
- **Java 25 (JDK)** (Eclipse Temurin 25)
- **Node.js 24+** & **npm**

### Run & Verify Backend (`apps/server`)

```bash
cd apps/server
./gradlew bootRun      # Windows: .\gradlew.bat bootRun
```

The Spring Boot server starts on `http://localhost:8080` with REST endpoints under `/api` and STOMP WebSocket endpoint `ws://localhost:8080/ws`. To run the full backend test suite and build the executable JAR:

```bash
cd apps/server
./gradlew clean test jacocoTestReport jacocoTestCoverageVerification bootJar --no-daemon
```

### Run & Verify Frontend (`apps/web`)

Copy `apps/web/.env.example` to `apps/web/.env.local` if you need custom backend URLs (defaults to `http://localhost:8080` and `ws://localhost:8080/ws`):

```bash
cd apps/web
npm ci
npm run dev
```

To run all frontend quality gates:

```bash
cd apps/web
npm run lint
npm run typecheck
npm run test:coverage
npm run build
npm run test:e2e   # against running local or Docker Compose stack
```

### Run via Docker Compose (Optional)

If Docker is available on your host, boot both containers with healthcheck orchestration:

```bash
docker compose up --build
```

- Web UI: `http://localhost:3000`
- Backend API & Healthcheck: `http://localhost:8080/api/health`

### Cloud Deployment

HexScript is ready for split Cloud deployment (**Vercel** for `apps/web` + **Render / Railway / Fly.io / Google Cloud Run** single-instance Docker container for `apps/server` using [render.yaml](render.yaml) or [cloudrun-service.yaml](deploy/cloudrun-service.yaml)). See [Cloud & Docker Deployment Guide](docs/deployment.md) for environment variables (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`, `NEXT_PUBLIC_SITE_URL`, `CORS_ALLOWED_ORIGINS`, `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS`, `PORT`).

---

## Documentation

- [Architecture Overview](docs/architecture.md) ([Scaling Roadmap & Architecture Tradeoffs](docs/architecture.md#5-scaling-roadmap--architecture-tradeoffs))
- [Cloud & Docker Deployment Guide](docs/deployment.md)
- [Operational Runbook](docs/runbook.md)
- [Security Policy](SECURITY.md)
- [Construction Plan Language Specification](docs/language-spec.md)
- [OpenAPI 3.1 API Specification](docs/openapi.yaml)
- [Shared Java ↔ TypeScript DSL Syntax Parity Corpus](docs/parity/hexscript-corpus.json)
- [Shared Java ↔ TypeScript Execution Parity Corpus](docs/parity/hexscript-exec-corpus.json)

---

## Credits & Attribution

Originally inspired by **UPBEAT**, a programming-strategy game specification designed by **Asst. Prof. Chinawat Isradisaikul** for the course *261200 Object-Oriented Programming* at **Chiang Mai University**.

**HexScript** reimagines and expands that core concept into an independent full-stack web application with multi-room WebSocket gameplay, solo Bot support, modernized UI/editor tooling, and production-ready architecture.
