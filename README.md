# HexScript

> **Programmable Hex-Grid Strategy Game** — Write tactical control scripts in a custom domain-specific language to command your City Crew, expand hexagonal territory, manage resources, and outmaneuver opponents in real time.

---

## Overview

**HexScript** is a full-stack programmable strategy game built around a custom **Tokenizer → Recursive-Descent Parser → AST Interpreter** paired with a multi-room hexagonal grid game engine (**Java 25 LTS** / **Spring Boot 4.2.0** / **Gradle 9.9.2**) and a modern web client (**Next.js 16** / **React 19** / **TypeScript** / **Tailwind CSS v4** / **shadcn/ui** / **Monaco Editor**).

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
├── .github/workflows/       # GitHub Actions CI pipelines (server-ci, web-ci, repo-hygiene)
├── apps/
│   ├── server/              # Java 25 LTS + Spring Boot 4.2.0 + Gradle 9.9.2 backend
│   └── web/                 # Next.js 16 + React 19 + Tailwind CSS v4 + TypeScript frontend
└── docs/
    ├── architecture.md      # Backend & frontend architecture reference
    ├── language-spec.md     # HexScript Construction Plan grammar & semantics
    └── superpowers/         # Design specs & milestone implementation plans
```

---

## Tech Stack

| Layer | Current Stack |
| --- | --- |
| **Backend Core** | Java 25 LTS (Temurin), Spring Boot 4.2.0, Gradle 9.9.2, Virtual Threads (`spring.threads.virtual.enabled=true`), Java `record` DTOs |
| **Language Engine** | Hand-written `PlanTokenizer`, Recursive-Descent `PlanParser` (depth-bounded), `PlanExecutor` with injected `GameContext` & structured diagnostics |
| **Real-Time & Multi-Room** | REST (`/api/rooms`, `/api/plans/validate`), STOMP WebSocket (`/ws`), `X-Seat-Token` auth, `/user/queue/state` Fog-of-War views, `TurnScheduler`, optional timers |
| **Frontend** | Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind CSS v4, shadcn/ui, Monaco Editor, Motion, Zustand, `@stomp/stompjs` |
| **Testing & DevOps** | JUnit 5 + Spring Boot 4 / STOMP integration tests, Vitest + React Testing Library, ESLint 9, GitHub Actions CI |

---

## Development Roadmap

- [x] **Phase 0 — Monorepo & GitHub Baseline:** Unified repo layout (`apps/server`, `apps/web`), Git hygiene, baseline CI, architecture & language docs.
- [x] **Phase 1 — Multi-Room Backend & Stack Upgrade:** Replaced static singletons with `GameContext` injection, added `RoomManager` + ephemeral `X-Seat-Token` auth, `TurnScheduler`, **1P vs Bot** + **2P Online** Fog-of-War, optional timers, REST (`/api/rooms`, `/api/plans/validate`), STOMP (`/ws`, `/app/rooms/*`, `/user/queue/state`, `/user/queue/errors`), upgraded backend to **Java 25 LTS / Spring Boot 4.2.0 / Gradle 9.9.2** with virtual threads, and upgraded `apps/web` foundation to **Next.js 16 / React 19 / Tailwind CSS v4 / shadcn/ui / Monaco Editor / Motion / Zustand / Vitest**.
- [x] **Phase 2 — Full Gameplay UI (`apps/web`):** Lobby & room creation/join flow (`/`), dedicated `/how-to-play` reference guide, single Zustand + `@stomp/stompjs` store, SVG + Motion `HexBoard` with Fog-of-War & `TileInspector`, custom Monaco `HexScriptEditor` with Monarch highlighting & diagnostic markers, and `/play/[roomId]` live match workspace with HUD, turn/playback controls, countdown timers, and `ActionFeed`.
- [ ] **Phase 3 — CI Docker Verification, Cloud Deployment & Polish:** Multi-stage Dockerfiles & `docker-compose.yml` tested via GitHub Actions CI, live demo screenshots, and cloud deployment.

---

## Current Status & Quick Start

> **Current Status:** Phase 0, Phase 1 (multi-room backend + Java 25 / Spring Boot 4.2.0 / Next.js 16 stack upgrade), and Phase 2 (complete interactive gameplay web UI in `apps/web`) are complete. `apps/server` passes its JUnit 5 + STOMP test suite and builds an executable `bootJar`, while `apps/web` passes ESLint 9, TypeScript strict checking, Vitest component/store/unit tests, and Next.js production builds.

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
./gradlew clean test bootJar --no-daemon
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
npm run test:run
npm run build
```

---

## Documentation

- [Architecture Overview](docs/architecture.md)
- [Construction Plan Language Specification](docs/language-spec.md)
- [Portfolio Transformation Design Spec](docs/superpowers/specs/2026-11-25-upbeat-portfolio-design.md)

---

## Credits & Attribution

Originally inspired by **UPBEAT**, a programming-strategy game specification designed by **Asst. Prof. Chinawat Isradisaikul** for the course *261200 Object-Oriented Programming* at **Chiang Mai University**.

**HexScript** reimagines and expands that core concept into an independent full-stack web application with multi-room WebSocket gameplay, solo Bot support, modernized UI/editor tooling, and production-ready architecture.
