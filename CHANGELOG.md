# Changelog

All notable changes to **HexScript** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Frontend UI/UX & Accessibility Overhaul:**
  - Self-hosted `Inter` and `JetBrains Mono` typography (`next/font/google`) with `tabular-nums` across timers, HUD telemetry, and stat tables.
  - Shared `TERRAIN_PALETTE` (`boardPalette.ts`), vector SVG terrain icons on `HexBoard`, synchronized `HexScriptCheatSheet` colors, and reusable `Select` and `RangeSlider` UI primitives.
  - Full WCAG 2.1 AA upgrades: AA-compliant destructive/border/Monaco contrast tokens, skip-to-content link, `<h1>` landmarks on all routes, Monaco keyboard escape (`Shift+Esc` / `Ctrl+M`), polite/assertive `aria-live` match announcers, hex-shaped SVG focus ring, `prefers-reduced-motion` support, and coarse-pointer 44px touch ergonomics.
  - Responsive ergonomics: sticky `MatchHeader` with mobile overflow menu, mobile `Board | Code | Intel` tabs on `/puzzles`, persistent compact mobile HUD bar and selected-tile summary pill on `/play/[roomId]`, `isDirty` Run-Turn confirmation guard, Guest Solo quick-launch on onboarding, and `.hex-tactical-bg` framing on `/replay`, error, 404, and loading shells.
- **Branding, Diagrams & Visual Showcase:**
  - Scalable vector brand emblem (`icon.svg` / `logo.svg`), dark/light GitHub README hero banners, `apple-icon.png`, multi-size `favicon.ico`, `twitter-image.tsx`, emblem-enhanced `opengraph-image.tsx`, and `docs/assets/` product screenshots.
  - Mermaid diagrams for Match Lifecycle State Machine (`docs/architecture.md`), HexScript Compiler & Sandbox Pipeline (`docs/language-spec.md`), and Cloud Deployment Topology (`docs/deployment.md`).
- **Open-Source Governance & Developer Experience:**
  - Added `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `CHANGELOG.md`, `.github/CODEOWNERS`, PR/Issue templates, and root `.env.example`.

### Changed
- Aligned `apps/web/package.json` version (`1.0.0`) and metadata with `apps/server/build.gradle`.
- Exposed application `version` in `GET /api/health` and disabled Spring ASCII startup banner (`spring.main.banner-mode=off`) for clean ECS JSON logging.
- Updated Cloud Run probes in `deploy/cloudrun-service.yaml` to target `/api/health/live` (liveness) and `/api/health/ready` (startup).
- Synced `apps/server/.env.example` and `docs/deployment.md` with WebSocket DoS and graceful-shutdown environment variables.

### Fixed
- Fixed mobile horizontal overflow (`+641px` → `0px`) on `/how-to-play` (`GuideSidebar` and code/table grid tracks).
- Fixed squished `20px` `Enter Lobby` button on mobile onboarding (`40px` full-height CTA).
- Isolated `HexBoard` pointer hover state so hovering no longer re-renders the SVG board and coordinate overlays.

## [1.0.0] - 2026-12-08

### Added
- **Multi-Room Real-Time Strategy Backend (`apps/server` — Java 25, Spring Boot 4.2, Gradle 9.9.3):**
  - Custom HexScript DSL (`PlanTokenizer`, depth-bounded `PlanParser`, metered `PlanExecutor` with injected `GameContext`) supporting dynamic directions, control flow, spatial radar, math built-ins, and `log` tracing.
  - Thread-safe `GameSession` and `RoomManager` supporting 1P vs Bot (4 difficulties × 5 personalities with adaptive swaps), 2P Online with Fog-of-War isolation, Quick Play, Spectator Mode, Mutual Rematch, Resign, Continue vs Bot on disconnect forfeit, and Zero-DB Match Replays.
  - REST API + STOMP over WebSocket (`/ws`) with cryptographic `X-Seat-Token` auth, monotonic `stateSeq` `DELTA` broadcasting, `ServerShutdownNotifier`, per-IP HTTP/STOMP/WS rate limits & connection caps, `/api/health/{live,ready}` probes, `RequestCorrelationFilter` MDC, and `OperationalMetrics`.
- **Interactive Tactical Web Client (`apps/web` — Next.js 16, React 19, TypeScript, Tailwind CSS v4):**
  - Lobby & Public Room Browser (`/`), live Tactical Arena (`/play/[roomId]`) with SVG `HexBoard` + Monaco `HexScriptEditor` + client-side Fog-safe Dry-Run Simulator, 10-mission client-side `/puzzles` sandbox, Zero-DB `/replay` Match Replay Theater with URL hash sharing, and `/how-to-play` interactive guide.
  - Resilient `fetchWithTimeout`, cold-start `/api/health` wake-up UX, STOMP auto-recovery on `online`/`visibilitychange`, and strict CSP/security headers.
- **DevOps, Security & Contracts:**
  - Multi-stage non-root Dockerfiles with AppCDS (`apps/server/Dockerfile`) and standalone Next.js (`apps/web/Dockerfile`), hardened `docker-compose.yml`, `render.yaml`, and `deploy/cloudrun-service.yaml`.
  - SHA-pinned GitHub Actions (`ci.yml`, `codeql.yml`, `release.yml`), Trivy CVE/SARIF gating, Playwright desktop + mobile E2E smoke tests, OpenAPI 3.1 contract (`docs/openapi.yaml`) with automated Java ↔ TypeScript parity tests, `SECURITY.md`, and `docs/runbook.md`.
