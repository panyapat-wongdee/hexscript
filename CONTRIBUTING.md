# Contributing to HexScript

Thank you for your interest in contributing to **HexScript**! This guide covers local setup, code standards, contract parity rules, and the pull request workflow.

## Prerequisites

- **Java 25 (JDK)** — Eclipse Temurin 25 (used by `apps/server` Gradle toolchain)
- **Node.js 24+** and **npm** (used by `apps/web`)
- **Docker** (optional, for full-stack Compose and container smoke testing)

## Local Setup

1. Fork and clone the repository:
   ```bash
   git clone https://github.com/panyapat-wongdee/hexscript.git
   cd hexscript
   ```
2. Install frontend dependencies:
   ```bash
   cd apps/web
   npm ci
   ```
3. Run the backend (port `8080`):
   ```bash
   cd apps/server
   ./gradlew bootRun    # Windows: .\gradlew.bat bootRun
   ```
4. Run the frontend (port `3000`):
   ```bash
   cd apps/web
   npm run dev
   ```

## Branch & Pull Request Workflow

1. Create a descriptive feature or fix branch from `main` (e.g., `feat/terrain-tooltip` or `fix/stomp-resync`).
2. Follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat(web): ...`, `fix(server): ...`, `docs: ...`, `ci: ...`).
3. Keep pull requests focused and include unit/integration tests for behavioral changes.
4. Fill out the pull request template checklist and ensure all CI checks pass before requesting review.

## Verification Commands

### Backend (`apps/server`)

```bash
cd apps/server
./gradlew test jacocoTestCoverageVerification --no-daemon
```

- Line coverage gate: **>= 70%**; Branch coverage gate: **>= 55%**.
- Compiler warnings are checked with `-Xlint:deprecation`; aim for **0 warnings**.
- If you add or update Gradle dependencies, regenerate `apps/server/gradle.lockfile`:
  ```bash
  ./gradlew dependencies --write-locks
  ```

### Frontend (`apps/web`)

```bash
cd apps/web
npm run typecheck
npm run lint
npm run test:run
npm run build
```

- ESLint runs with `--max-warnings=0`.
- TypeScript strict mode (`strict: true`) must pass with 0 errors.

### End-to-End (Playwright)

With both `apps/server` (`:8080`) and `apps/web` (`:3000`) running (or via `docker compose up -d --wait`):

```bash
cd apps/web
npm run test:e2e
```

## Contract & Language Parity Rules

HexScript enforces automated parity between Java (`apps/server`) and TypeScript (`apps/web`):

- **REST & STOMP Contracts:** Any DTO or endpoint change in `RoomRestController` / `RoomWebSocketController` must be mirrored in `docs/openapi.yaml` and `apps/web/src/types/hexscript.ts` (verified by `ApiContractParityTest`).
- **HexScript DSL Parity:** Syntax and execution behavior changes must stay synchronized between `PlanParser`/`PlanExecutor` (Java) and `hexscriptValidator.ts`/`turnSimulator.ts` (TypeScript), backed by `docs/parity/hexscript-corpus.json` and `docs/parity/hexscript-exec-corpus.json`.

## Code Style

- Follow `.editorconfig` (UTF-8, LF line endings except `*.bat`/`*.cmd`, 4 spaces for Java, 2 spaces for TypeScript/YAML/JSON/Markdown).
- Never commit secrets, `.env` files, or build artifacts (enforced by CI `repo-hygiene`).

## Security

Please report security vulnerabilities privately via [GitHub Security Advisories](https://github.com/panyapat-wongdee/hexscript/security/advisories/new). See [SECURITY.md](SECURITY.md) for details.
