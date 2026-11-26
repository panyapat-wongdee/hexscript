# HexScript

> **Programmable Hex-Grid Strategy Game** — Write tactical control scripts in a custom domain-specific language to command your City Crew, expand hexagonal territory, manage resources, and outmaneuver opponents in real time.

---

## Overview

**HexScript** is a full-stack programmable strategy game built around a custom **Tokenizer → Recursive-Descent Parser → AST Interpreter** paired with a hexagonal grid game engine (`Java 17` / `Spring Boot 3`) and an interactive web client (`Next.js` / `TypeScript` / `Monaco Editor`).

Rather than manually clicking unit movements each turn, players author **Construction Plans** using a dedicated scripting language (`while`, `if/then/else`, arithmetic expressions, spatial radar queries, and tactical actions). The server validates syntax into an Abstract Syntax Tree (AST) and executes player strategies turn-by-turn over WebSockets (STOMP).

---

## Target System Architecture

```mermaid
flowchart LR
    subgraph Client ["apps/web (Next.js + TypeScript)"]
        UI[Lobby & Game Room UI]
        Editor[Monaco Editor + Syntax Markers]
        Board[SVG HexBoard + Fog of War]
        Store[Zustand Store + STOMP Client]
        UI --> Store
        Editor --> Store
        Board --> Store
    end

    subgraph Server ["apps/server (Java 17 + Spring Boot 3)"]
        REST[Room REST API]
        WS[STOMP WebSocket Broker]
        Sess[RoomManager + SeatAuth + TurnScheduler]
        Bot[BotController]
        Engine[Territory + Graph + GameOperator]
        Lang[Tokenizer + Parser + AST Interpreter]

        REST --> Sess
        WS --> Sess
        Sess --> Bot
        Sess --> Engine
        Sess --> Lang
        Engine <--> Lang
    end

    Store -- "HTTP /api/rooms" --> REST
    Store <-- "STOMP /app & /user/queue/state" --> WS
```

---

## Monorepo Structure

```text
hexscript/
├── .github/workflows/       # GitHub Actions CI pipelines
├── apps/
│   ├── server/              # Java 17 + Spring Boot 3 + Gradle backend (language engine & game server)
│   └── web/                 # Next.js + TypeScript frontend (editor, hex grid & gameplay UI)
└── docs/
    ├── architecture.md      # Baseline & target multi-room / Fog-of-War architecture
    ├── language-spec.md     # HexScript Construction Plan grammar & semantics
    └── superpowers/         # Architecture design specs & milestone implementation plans
```

---

## Tech Stack

| Layer | Current Baseline (Phase 0) | Target Portfolio Architecture (Phases 1–3) |
| --- | --- | --- |
| **Backend Core** | Java 17, Spring Boot 3.0.4, Gradle 7.6.1 | Java 17, Spring Boot 3.x, Gradle, `record` DTOs, Multi-room `GameSession` |
| **Language Engine** | Hand-written Tokenizer, Recursive-Descent Parser, AST | Context-injected AST evaluation (`GameContext`), structured syntax diagnostics |
| **Real-Time Transport** | Spring WebSocket (STOMP `/demo-websocket`) | Room-scoped STOMP + `/user/queue/state` private Fog-of-War views + `TurnScheduler` |
| **Frontend** | Next.js 13 (Pages Router), TypeScript, Bootstrap, Monaco | Next.js App Router, TypeScript strict, Tailwind CSS, shadcn/ui, Zustand, Monaco |
| **Testing & DevOps** | JUnit 5 (backend) | JUnit 5 + Spring Integration Tests, Vitest + RTL, GitHub Actions CI (incl. Docker build checks), Direct Cloud Deploy |

---

## Development Roadmap

- [x] **Phase 0 — Monorepo & GitHub Baseline:** Unified repo layout (`apps/server`, `apps/web`), Git hygiene, baseline CI, architecture & language docs.
- [ ] **Phase 1 — Multi-Room Backend, Bot & Engine Hardening:** Remove static singletons (`GameContext` injection), add `RoomManager` + ephemeral seat tokens, server-driven `TurnScheduler`, **1P vs Bot** + **2P Online** Fog-of-War, legacy parser/engine bug fixes, and full JUnit + STOMP test coverage.
- [ ] **Phase 2 — Frontend Rebuild (`apps/web`):** Migrate to Next.js App Router, Tailwind CSS + shadcn/ui, single Zustand STOMP manager, custom Monaco syntax highlighting + diagnostics, refactored `HexBoard`, and Vitest tests.
- [ ] **Phase 3 — CI Docker Verification, Cloud Deployment & Polish:** Multi-stage Dockerfiles & `docker-compose.yml` tested remotely via GitHub Actions CI (no local Docker required), full CI gates, live demo screenshots, and direct Cloud deployment once complete.

---

## Phase 0 Baseline Status & Quick Start

> **Note (Phase 0 Baseline):** The repository is currently at the **Phase 0 Monorepo baseline**.
> - `apps/server` compiles (`./gradlew compileJava compileTestJava bootJar`), boots (`./gradlew bootRun`), and passes baseline tokenizer/execution tests (`PlanTokenizerTest`, `callVariableTest`); 24 legacy coursework tests (`ParserTest`, `ParserSyntaxTest`, `PlanTreeTest`) are slated for remediation in **Phase 1**.
> - `apps/web` holds the migrated coursework Next.js baseline prior to the **Phase 2** UI/App Router rebuild (it currently contains legacy missing imports in `pages/index.tsx` and `pages/game_play/FinishPage.tsx`, and does not yet consume `.env.example`).

### Prerequisites
- **Java 17 (JDK)**
- **Node.js 18+** & **npm** (required starting in Phase 2)

### Run the Backend Baseline (`apps/server`)

```bash
cd apps/server
./gradlew bootRun      # Windows: .\gradlew.bat bootRun
```

The Spring Boot server starts on `http://localhost:8080` with STOMP WebSocket endpoint `ws://localhost:8080/demo-websocket`. To verify the Phase 0 backend baseline checks:

```bash
cd apps/server
./gradlew compileJava compileTestJava bootJar --no-daemon
./gradlew test --no-daemon --tests PlanTokenizerTest
./gradlew test --no-daemon --tests callVariableTest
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
