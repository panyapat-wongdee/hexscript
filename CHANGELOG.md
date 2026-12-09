# Changelog

All notable changes to **HexScript** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-09

### Added
- **Multi-Room Real-Time Strategy Backend (`apps/server` — Java 25 LTS, Spring Boot 4.2.0, Gradle 9.9.3):**
  - Custom HexScript v2 DSL (`PlanTokenizer`, depth-bounded `PlanParser`, metered `PlanExecutor` with injected `GameContext`) supporting dynamic directions, control flow, spatial radar, math built-ins, and `log` tracing.
  - Thread-safe `GameSession` and `RoomManager` supporting 1P vs Bot (4 difficulties × 5 personalities with adaptive swaps), 2P Online with Fog-of-War isolation, Quick Play matchmaking, Spectator Mode, Mutual Rematch, Resign, Continue vs Bot on disconnect forfeit, and Zero-DB Match Replays.
  - REST API + STOMP over WebSocket (`/ws`) with cryptographic `X-Seat-Token` auth, monotonic `stateSeq` `DELTA` broadcasting, `ServerShutdownNotifier`, per-IP HTTP/STOMP/WS rate limits & connection caps, `/api/health` (with build `version`), `/api/health/live`, `/api/health/ready`, `RequestCorrelationFilter` MDC, `OperationalMetrics`, and clean ECS JSON logging (`spring.main.banner-mode=off`).
- **Interactive Tactical Web Client (`apps/web` — Next.js 16, React 19, TypeScript, Tailwind CSS v4):**
  - Lobby & Public Room Browser (`/`) with 1-click Guest Solo onboarding, live Tactical Arena (`/play/[roomId]`) with SVG + Motion `HexBoard`, locally bundled Monaco `HexScriptEditor`, client-side Fog-safe Dry-Run Turn Simulator, 10-mission offline `/puzzles` sandbox, Zero-DB `/replay` Match Replay Theater with compressed `#replay2=` URL sharing, and `/how-to-play` interactive guide.
  - Self-hosted `Inter` and `JetBrains Mono` typography (`next/font/google`), `tabular-nums` on timers/HUD/stats, shared `TERRAIN_PALETTE` (`boardPalette.ts`), vector SVG terrain icons, accessible `Select` and `RangeSlider` primitives, and `.hex-tactical-bg` framing across all routes, error boundaries, 404, and loading shells.
  - Full WCAG 2.1 AA accessibility & responsive ergonomics: verified AA contrast tokens, skip-to-content link, `<h1>` landmarks on all routes, Monaco keyboard escape (`Shift+Esc` / `Ctrl+M`), polite/assertive `aria-live` match announcers, hex-shaped SVG focus rings, `prefers-reduced-motion` support, coarse-pointer 44px touch targets, sticky `MatchHeader` with mobile overflow menu, mobile `Board | Code | Intel` tabs on `/play/[roomId]` and `/puzzles`, `isDirty` Run-Turn confirmation guard, and isolated `HexBoard` hover state.
  - Resilient `fetchWithTimeout`, on-demand cold-start `/api/health` wake-up UX, STOMP auto-recovery on `online`/`visibilitychange`, and strict CSP/security headers.
- **Unified Vector Brand System, Diagrams & Visual Showcase:**
  - Single canonical vector brand emblem (`apps/web/public/icon.svg` / `docs/assets/logo.svg`) unified across all in-app routes, regenerated raster/PWA icons (`logo.png`, `apple-icon.png`, `icon-192.png`, `icon-512.png`, `icon-512-maskable.png`, multi-frame `favicon.ico`), dark/light GitHub README hero banners, `opengraph-image.tsx`, `twitter-image.tsx`, and `docs/assets/social-preview.png`.
  - Live product screenshots (`docs/assets/screenshot-{lobby,arena,puzzles,replay,mobile}.png`) and Mermaid diagrams for System Architecture (`README.md`), Match Lifecycle State Machine (`docs/architecture.md`), HexScript Compiler & Sandbox Pipeline (`docs/language-spec.md`), and Cloud Deployment Topology (`docs/deployment.md`).
- **DevOps, Security, Contracts & Open-Source Governance:**
  - Multi-stage non-root Dockerfiles with AppCDS (`apps/server/Dockerfile`) and standalone Next.js (`apps/web/Dockerfile`), hardened `docker-compose.yml`, `render.yaml`, and `deploy/cloudrun-service.yaml` (targeting `/api/health/live` and `/api/health/ready`).
  - SHA-pinned GitHub Actions (`ci.yml`, `codeql.yml`, `release.yml`), Trivy CVE/SARIF gating, Playwright desktop + mobile E2E smoke tests, OpenAPI 3.1 contract (`docs/openapi.yaml`) with automated Java ↔ TypeScript parity tests, `docs/runbook.md`, `.env.example` templates, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `.github/CODEOWNERS`, and PR/Issue templates.
