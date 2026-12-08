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
│   └── parity/              # Shared Java <-> TypeScript syntax & execution parity corpora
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

## Key Features & Capabilities

- **HexScript v2 Language Engine:** Custom hand-written tokenizer, depth-bounded recursive-descent parser, and metered AST interpreter supporting `while`, `if/then/else` (optional `else`), arithmetic/relational/logical operators (`==`, `!=`, `<`, `<=`, `>`, `>=`, `&&`, `||`, `!`, unary `-`), math helpers (`min`, `max`, `abs`), dynamic directions (`move(expr)`, `shoot(expr, expr)`, `nearby(expr)`, `canmove(expr)`), spatial sensors (`terrain`, `owner`, `centerdeposit`, `ownedcount`, `turn`, `centerrow`, `centercol`), `log <expr>`, and shared Java ↔ TypeScript syntax & execution parity corpora.
- **Multi-Room Real-Time Gameplay:** **1P vs Bot** (with optional Fog-of-War practice, 4 skill tiers `EASY`–`EXPERT`, and 5 adaptive `BotPersonality` profiles) and **2P Online** with Fog-of-War isolation, **Quick Play** matchmaking (`POST /api/rooms/quick-play`), lobby **Play vs Bot Instead** (`bot-fill`), **Continue vs Bot** disconnect recovery, **Rematch**, **Resign**, Fog-safe **Spectator Mode**, throttled Quick Emotes, and monotonic `stateSeq` incremental `DELTA` WebSocket sync over STOMP.
- **Tactical Map, Terrain & Win Conditions:** Hexagonal grid (`4×4`–`30×30`) with Match Archetypes (`Quick Duel`, `Standard`, `Gold Rush Frontier`, `Mega Map`, `Custom`), symmetric special terrain (`GOLD_VEIN`, `OBSTACLE` with BFS connectivity, `FORTRESS`, `WATCHTOWER`, `RUIN`), and `CITY_CENTER_DESTROYED`, `TERRITORY_CONTROL`, and `TURN_LIMIT` victory conditions.
- **Interactive Web IDE, Board UX, Puzzles & Replay:** Locally bundled Monaco `HexScriptEditor` with Monarch highlighting, live AST diagnostics, executing-line highlight & variable watch, 100% client-side Fog-safe **Dry-Run Turn Simulator**, SVG + Motion `HexBoard` (zoom/pan, tactical VFX, procedural Web Audio SFX, `TileInspector`, `ActionFeed`), interactive `/puzzles` 10-mission learning sandbox with 3-star progress, `/how-to-play` walkthrough, and Zero-DB `/replay` Match Replay Theater with URL-hash sharing.
- **Production-Grade Security, Observability & DevOps:** Per-seat cryptographic `X-Seat-Token` auth, bounded HTTP/STOMP payloads (`256 KiB`), per-IP HTTP/WS rate limits & WebSocket connection caps, SLF4J MDC `X-Request-Id` correlation, `/api/health/{live,ready}` probes with operational metrics, graceful shutdown notifications, non-root read-only multi-stage Dockerfiles with AppCDS & lockfiles, GitHub Actions CI + Playwright E2E + Trivy CVE/SARIF + CodeQL SAST, and GHCR/Cloud Run SLSA release automation.

---

## Quick Start

> **Verified Quality Gates:** `apps/server` passes JUnit 5, STOMP integration tests, OpenAPI/TypeScript contract parity, and JaCoCo coverage thresholds (`bootJar`); `apps/web` passes ESLint 10 (0 warnings), TypeScript strict checks, Vitest coverage, and Next.js standalone production builds; and multi-stage Docker images + `docker-compose.yml` are verified end-to-end with Playwright and Trivy in GitHub Actions.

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
