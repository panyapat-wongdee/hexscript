<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/banner-light.svg">
  <img alt="HexScript — Deterministic Turn-Based Hex Strategy Powered by a Custom DSL" src="docs/assets/banner-dark.svg" width="100%">
</picture>

<p>
  <strong>Programmable Hex-Grid Strategy Game</strong> — Write tactical control scripts in a custom domain-specific language to command your City Crew, expand hexagonal territory, manage compound economy, and outsmart opponents under Fog of War.
</p>

<p>
  <a href="https://hexscript.vercel.app"><img src="https://img.shields.io/badge/Live_Demo-hexscript.vercel.app-10b981?logo=vercel&logoColor=white" alt="Live Demo"></a>
  <a href="https://github.com/panyapat-wongdee/hexscript/actions/workflows/ci.yml"><img src="https://github.com/panyapat-wongdee/hexscript/actions/workflows/ci.yml/badge.svg" alt="HexScript CI"></a>
  <a href="https://github.com/panyapat-wongdee/hexscript/actions/workflows/codeql.yml"><img src="https://github.com/panyapat-wongdee/hexscript/actions/workflows/codeql.yml/badge.svg" alt="CodeQL SAST"></a>
  <a href="https://github.com/panyapat-wongdee/hexscript/releases"><img src="https://img.shields.io/github/v/release/panyapat-wongdee/hexscript?color=14b8a6&label=Release" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-10b981.svg" alt="License: MIT"></a>
  <a href="apps/server/build.gradle"><img src="https://img.shields.io/badge/Java-25-f97316.svg" alt="Java 25"></a>
  <a href="apps/web/package.json"><img src="https://img.shields.io/badge/Next.js-16-0ea5e9.svg" alt="Next.js 16"></a>
</p>

<p>
  <a href="https://hexscript.vercel.app"><strong>▶ Play Live Demo</strong></a> ·
  <a href="#overview">Overview</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#system-architecture">Architecture</a> ·
  <a href="#routes--core-capabilities">Routes &amp; Features</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#documentation">Documentation</a> ·
  <a href="#contributing--license">Contributing</a>
</p>

</div>

---

## Table of Contents

- [Overview](#overview)
- [Screenshots](#screenshots)
- [System Architecture](#system-architecture)
- [Routes & Core Capabilities](#routes--core-capabilities)
- [Tech Stack](#tech-stack)
- [Monorepo Structure](#monorepo-structure)
- [Quick Start](#quick-start)
- [Quality, Testing & API Parity](#quality-testing--api-parity)
- [Troubleshooting](#troubleshooting)
- [Documentation](#documentation)
- [Contributing & License](#contributing--license)

---

## Overview

**HexScript** is a full-stack programmable strategy game built around a custom **Tokenizer → Recursive-Descent Parser → Metered AST Interpreter** paired with a multi-room hexagonal grid engine (**Java 25 LTS** / **Spring Boot 4.2.0** / **Gradle 9.9.3**) and a responsive web client (**Next.js 16** / **React 19** / **TypeScript** / **Tailwind CSS v4** / **Monaco Editor**).

Instead of clicking unit moves manually each turn, players author **Construction Plans** in HexScript (`while`, `if/then/else`, arithmetic/logical expressions, spatial radar sensors, and tactical actions). The server compiles plans into an immutable AST and executes turns deterministically over STOMP WebSockets with per-seat cryptographic authentication, Fog-of-War projection isolation, and optional turn timers.

---

## Screenshots

### Live Tactical Arena — HexBoard, Terrain, Fog of War & Monaco IDE

<p align="center">
  <img src="docs/assets/screenshot-arena.png" alt="HexScript Live Tactical Arena with 14x14 HexBoard, special terrain, Player HUD cards, and Monaco HexScript IDE highlighting the executing line" width="100%">
</p>

### Lobby, Puzzle Missions, Replay Theater & Tablet Cockpit

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/assets/screenshot-lobby.png" alt="HexScript Lobby with Active Rooms, Join by Room Code, Quick Play (2P), and Create Match configurator" width="100%"><br>
      <sub><strong>Command Deck Lobby</strong> — Active Rooms (<code>/5</code>), Join by Code, Quick Play (2P) &amp; Match Configurator</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/assets/screenshot-puzzles.png" alt="HexScript Puzzle Missions picker showing 10 tactical missions with star ratings and progress bar" width="100%"><br>
      <sub><strong>Puzzle Missions (<code>/puzzles</code>)</strong> — 10 offline client-side tactical missions with 3-star par</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/assets/screenshot-replay.png" alt="HexScript Match Replay Theater with timeline scrubber and dense terminal Action Feed" width="100%"><br>
      <sub><strong>Match Replay Theater (<code>/replay</code>)</strong> — Replay library, turn-by-turn scrubbing, JSON export &amp; URL-hash sharing</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/assets/screenshot-tablet.png" alt="HexScript Tablet Tactical IDE Cockpit at 1024x768 with split-pane HexBoard and Monaco IDE" width="100%"><br>
      <sub><strong>Tablet Cockpit (<code>1024×768</code>)</strong> — Split-pane Tactical Grid &amp; Monaco IDE optimized for Tablet &amp; Laptop+</sub>
    </td>
  </tr>
</table>

---

## System Architecture

```mermaid
flowchart LR
    subgraph Client ["apps/web (Next.js 16 + React 19 + TypeScript + WCAG 2.1 AA)"]
        Lobby["Lobby & Quick Play"]
        Arena["PlayWorkspace + HexBoard + Monaco IDE"]
        Sim["Client Dry-Run Turn Simulator"]
        Puzzles["10-Mission Puzzle Engine (Offline)"]
        Replay["Match Replay Theater (localStorage + #hash)"]
        Store["Zustand Store + STOMP Client (SNAPSHOT / DELTA)"]

        Lobby --> Store
        Arena --> Store
        Arena <--> Sim
    end

    subgraph Server ["apps/server (Java 25 LTS + Spring Boot 4.2.0)"]
        Filters["SecurityHeaders + RequestBodyLimit (256 KiB) + RateLimitFilter"]
        REST["RoomRestController (/api/**)"]
        WS["RoomWebSocketController + SeatTokenChannelInterceptor (/ws)"]
        Sess["RoomManager + GameSession + TurnScheduler"]
        Bot["Adaptive HexBot (4 Tiers × 5 Personalities)"]
        Engine["Deterministic GameEngine + HexGrid + Terrain"]
        Lang["PlanTokenizer → PlanParser → Metered PlanExecutor"]
        Proj["RoomViewProjection (Fog-of-War & Delta Diff)"]

        Filters --> REST
        Filters --> WS
        REST --> Sess
        WS --> Sess
        Sess --> Bot
        Sess --> Engine
        Sess --> Lang
        Engine <--> Lang
        Sess --> Proj
    end

    Store -- "HTTPS REST (/api/rooms, /api/plans/validate, /api/health)" --> Filters
    Store <-- "WSS STOMP (/app/rooms/* & /user/queue/{state,errors,emotes})" --> Filters
```

---

## Routes & Core Capabilities

### Application Routes

| Route | Purpose | Highlights |
| --- | --- | --- |
| `/` | **Command Deck Lobby** | **Launch Match**, **Quick Play (2P)** matchmaking, Match Archetypes (`Quick Duel`, `Standard`, `Gold Rush Frontier`, `Grand Arena`, `Custom`), unified `Active Rooms` (`/5`) with inline Join-by-code, and on-demand server wake-up |
| `/play/[roomId]` | **Live Tactical Arena** | Zero-scroll `100dvh` Tactical IDE Cockpit with full-bleed SVG + Motion `HexBoard`, borderless Monaco `HexScriptEditor`, Dry-Run Simulator toggle, live variable watch & executing-line highlight, `TileInspector`, `ActionFeed`, Spectator Mode, and `GAME_OVER` Script Reveal |
| `/puzzles` · `/puzzles/[missionId]` | **Puzzle Missions** | 100% client-side 10-mission picker and dedicated `100dvh` Tactical IDE Cockpit (0 server slots) covering economy, Gold Veins, Obstacles, Fog-of-War radar, and combat with 3-star par tracking |
| `/replay` · `/replay/[roomId]` | **Match Replay Theater** | Zero-DB paginated replay library (`/replay`, 20 matches / 2 MB) and `100dvh` Replay Theater (`/replay/[roomId]`) with timeline scrubber, step playback (`1x`/`2x`/`4x`), final script reveal, JSON import/export, and compressed `#replay2=` URL sharing |
| `/how-to-play` | **Interactive Guide & DSL Reference** | Sticky progress-tracked `GuideSidebar`, match lifecycle & inline SVG tactical diagrams, full HexScript v2 grammar & operator table, terrain rules, and a 6-step interactive visual walkthrough |

### Core Capabilities

- **HexScript v2 DSL & Monaco IDE:** Hand-written tokenizer, depth-bounded recursive-descent parser (`depth ≤ 32`), and metered AST interpreter (`while`, `if/then/else` with optional `else`, relational/logical operators, `min`/`max`/`abs`, dynamic directions `move(d)`/`shoot(d, amt)`/`nearby(d)`/`canmove(d)`, spatial sensors, `log`), paired with Monaco Monarch highlighting, live diagnostics, keyboard escape (`Shift+Esc`/`Ctrl+M`), and a Fog-safe 1-turn **Dry-Run Simulator**.
- **Deterministic Engine, Terrain & Fog of War:** Hex grids from `4×4` to `30×30` with symmetric `GOLD_VEIN` (`2×` interest), BFS-connected `OBSTACLE`, `FORTRESS` (`½` damage), `WATCHTOWER` (radius-3 vision), and `RUIN` (`+500` bounty). Victory via `CITY_CENTER_DESTROYED`, `TERRITORY_CONTROL` (2 consecutive rounds from Turn 6+), or `TURN_LIMIT`.
- **Adaptive AI & Real-Time 2P Multiplayer:** Solo Bot mode with 4 difficulties (`EASY`–`EXPERT`), 5 personalities (`BALANCED`, `RUSHER`, `ECONOMIST`, `FORTRESS`, `HUNTER`), and optional Fog-of-War practice; 2P Online with per-seat `X-Seat-Token` auth, incremental `stateSeq` `DELTA` sync, Quick Emotes, Fog-safe Spectator Mode, Rematch, Resign, and **Continue vs Bot** disconnect recovery.
- **Hardened Security & Container Ops:** Bounded `256 KiB` HTTP/STOMP payloads, per-IP HTTP/WS rate limits & connection caps (`8/IP`), SLF4J MDC `X-Request-Id`, `/api/health/{live,ready}` probes, graceful shutdown (`503 SERVER_RESTARTING`), non-root read-only multi-stage Dockerfiles with AppCDS, SHA-pinned base images, CodeQL SAST, and Trivy CVE gates.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Backend (`apps/server`)** | Java 25 LTS (Temurin), Spring Boot 4.2.0, Gradle 9.9.3, Virtual Threads, Java `record` DTOs, STOMP over WebSocket |
| **Language Engine** | Hand-written `PlanTokenizer`, Recursive-Descent `PlanParser`, Metered `PlanExecutor`, shared Java ↔ TypeScript parity corpora |
| **Frontend (`apps/web`)** | Next.js 16 (App Router, `standalone`), React 19, TypeScript (strict), Tailwind CSS v4, shadcn/ui, `Inter` & `JetBrains Mono`, Monaco Editor, Motion, Zustand, `@stomp/stompjs` |
| **Testing & DevOps** | JUnit 5 + JaCoCo, Vitest + V8 + React Testing Library, ESLint 10, Playwright E2E (desktop + narrow-viewport gate), Multi-stage Docker + Compose, GitHub Actions CI, CodeQL SAST, Trivy, GHCR/Cloud Run SLSA release workflow |

---

## Monorepo Structure

```text
hexscript/
├── .github/
│   ├── ISSUE_TEMPLATE/         # Structured bug report & feature request forms
│   ├── workflows/              # CI (`ci.yml`), CodeQL SAST (`codeql.yml`), GHCR/Cloud Run CD (`release.yml`)
│   ├── CODEOWNERS              # Repository code ownership
│   └── PULL_REQUEST_TEMPLATE.md
├── apps/
│   ├── server/                 # Java 25 LTS + Spring Boot 4.2.0 + Gradle 9.9.3 backend, `.env.example`, Dockerfile
│   └── web/                    # Next.js 16 + React 19 + Tailwind v4 frontend, `e2e/` Playwright specs, `.env.example`, Dockerfile
├── deploy/
│   └── cloudrun-service.yaml   # Google Cloud Run single-instance Knative manifest
├── docs/
│   ├── assets/                 # Vector brand logos/banners, social preview & live product screenshots
│   ├── parity/                 # Shared Java <-> TypeScript syntax & execution parity corpora
│   ├── architecture.md         # System architecture, state machine & multi-instance scaling tradeoffs
│   ├── deployment.md           # Cloud (Vercel + Render / Railway / Fly.io / Cloud Run) & Docker Compose guide
│   ├── language-spec.md        # HexScript v2 grammar, compiler sandbox pipeline & semantics
│   ├── openapi.yaml            # OpenAPI 3.1 REST & x-stomp-endpoints contract
│   └── runbook.md              # Operational limits, probes, incident playbooks & rollback procedures
├── .env.example                # Root Docker Compose environment variable template
├── CHANGELOG.md                # Release history (Keep a Changelog)
├── CODE_OF_CONDUCT.md          # Contributor Covenant v2.1
├── CONTRIBUTING.md             # Local dev setup, PR workflow & quality gates
├── LICENSE                     # MIT License
├── SECURITY.md                 # Vulnerability disclosure policy & security architecture
├── docker-compose.yml          # Hardened full-stack container orchestration with healthchecks
└── render.yaml                 # Render Blueprint for single-instance backend deployment
```

---

## Quick Start

### Option 1: Docker Compose (Fastest Full-Stack Boot)

Requires Docker Engine + Docker Compose v2:

```bash
docker compose up --build
```

- **Web UI:** `http://localhost:3000`
- **Backend API & Healthcheck:** `http://localhost:8080/api/health`

### Option 2: Local Development

**Prerequisites:** **Java 25 (JDK)** (Eclipse Temurin 25) and **Node.js 24+** (`npm`).

#### 1. Start the Backend (`apps/server`)

```bash
cd apps/server
./gradlew bootRun      # Windows: .\gradlew.bat bootRun
```

Runs on `http://localhost:8080` (REST `/api/**`, STOMP WebSocket `ws://localhost:8080/ws`).

#### 2. Start the Frontend (`apps/web`)

Copy `apps/web/.env.example` to `apps/web/.env.local` if you need custom backend URLs (defaults to `http://localhost:8080` and `ws://localhost:8080/ws`):

```bash
cd apps/web
npm ci
npm run dev
```

Runs on `http://localhost:3000`.

### Cloud Deployment

HexScript is built for split cloud hosting (**Vercel** for `apps/web` + single-instance **Render / Railway / Fly.io / Google Cloud Run** container for `apps/server` via [render.yaml](render.yaml) or [cloudrun-service.yaml](deploy/cloudrun-service.yaml)). See the [Cloud & Docker Deployment Guide](docs/deployment.md) for the full topology diagram and environment variables.

---

## Quality, Testing & API Parity

| Suite | Scope | Command |
| --- | --- | --- |
| **Backend Unit & STOMP Integration** | 33 JUnit 5 test classes (291 tests), Spring Boot 4 / STOMP integration, OpenAPI parity & JaCoCo gates (`≥ 70%` line, `≥ 55%` branch) | `cd apps/server && ./gradlew clean test jacocoTestReport jacocoTestCoverageVerification bootJar --no-daemon` |
| **Frontend Lint & Typecheck** | ESLint 10 (`--max-warnings=0`) & TypeScript strict (`tsc --noEmit`) | `cd apps/web && npm run lint && npm run typecheck` |
| **Frontend Unit & Component Tests** | 42 Vitest + React Testing Library suites (327 tests) with V8 coverage | `cd apps/web && npm run test:coverage` |
| **Production Build & E2E** | Next.js 16 standalone production build + 4 Playwright E2E specs (desktop + narrow-viewport gate) | `cd apps/web && npm run build && npm run test:e2e` |
| **Security Scans (CI)** | CodeQL SAST (Java + JS/TS) & Trivy container CVE/SARIF scans | Automated in `.github/workflows/ci.yml` & `codeql.yml` |

### API & DSL Parity Contracts

- **OpenAPI 3.1 Contract ([`docs/openapi.yaml`](docs/openapi.yaml)):** Documents all 17 REST endpoints and `x-stomp-endpoints`. Backend `ApiContractParityTest` verifies endpoint and schema parity automatically in CI.
- **Java ↔ TypeScript DSL Parity ([`docs/parity/hexscript-corpus.json`](docs/parity/hexscript-corpus.json), [`docs/parity/hexscript-exec-corpus.json`](docs/parity/hexscript-exec-corpus.json)):** Both the Java server (`PlanParser` / `PlanExecutor`) and the TypeScript client validator / Dry-Run Turn Simulator are tested against identical shared corpora so client previews never drift from authoritative server execution.

---

## Troubleshooting

<details>
<summary><strong>Common Local Development & Deployment Issues</strong></summary>

| Symptom | Cause & Fix |
| --- | --- |
| **Windows PowerShell blocks `npm`/`npx` scripts (`UnauthorizedAccess`)** | Use `npm.cmd` / `npx.cmd` (or invoke `node ./node_modules/vitest/vitest.mjs run`) instead of `.ps1` shims, or allow signed local scripts for your user profile. |
| **Browser blocks API/WebSocket calls in production (`CSP connect-src`)** | `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL` are inlined at build time in `apps/web/next.config.ts`. Set both before building/deploying Vercel or Docker, and pair `https://` with `wss://`. |
| **CORS rejected on `/api/**` or `/ws`** | Ensure `CORS_ALLOWED_ORIGINS` has **no trailing slash** (e.g. `https://your-app.vercel.app`, not `https://your-app.vercel.app/`) and restart the backend after updating it. |
| **Playwright E2E fails with missing browser binary** | Run `cd apps/web && npx playwright install chromium` before `npm run test:e2e`. |
| **Port `8080` or `3000` already in use** | Stop any running Docker Compose stack (`docker compose down`) or set `PORT=8081` for `apps/server` alongside matching `NEXT_PUBLIC_*` URLs in `apps/web/.env.local`. |

</details>

---

## Documentation

- [Architecture Overview](docs/architecture.md) ([Architecture Tradeoffs & Multi-Instance Scaling](docs/architecture.md#5-architecture-tradeoffs--multi-instance-scaling))
- [Construction Plan Language Specification](docs/language-spec.md)
- [Cloud & Docker Deployment Guide](docs/deployment.md)
- [Operational Runbook](docs/runbook.md)
- [OpenAPI 3.1 API Specification](docs/openapi.yaml)
- [Shared Java ↔ TypeScript Syntax Parity Corpus](docs/parity/hexscript-corpus.json)
- [Shared Java ↔ TypeScript Execution Parity Corpus](docs/parity/hexscript-exec-corpus.json)
- [Contributing Guide](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [Security Policy](SECURITY.md) · [Code of Conduct](CODE_OF_CONDUCT.md)

---

## Contributing & License

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) and our [Code of Conduct](CODE_OF_CONDUCT.md) before opening a pull request.

### Credits & Attribution

Originally inspired by **UPBEAT**, a programming-strategy game specification designed by **Asst. Prof. Chinawat Isradisaikul** for the course *261200 Object-Oriented Programming* at **Chiang Mai University**. **HexScript** reimagines and expands that core concept into an independent full-stack web application with multi-room WebSocket gameplay, adaptive Bot support, an interactive browser IDE, tactical puzzles, match replays, and hardened production architecture.

### License

Licensed under the [MIT License](LICENSE).
