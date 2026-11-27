# Phase 3 Implementation Plan — Docker Packaging, CI Compose Verification & Cloud Deployment

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` to implement this plan task-by-task cleanly on `main`.
>
> **Environment Constraints:**
> - **No Local Docker:** Docker Desktop / Engine is **not** installed locally. Dockerfiles and `docker-compose.yml` are authored with strict best practices, checked locally for Next standalone/bootJar packaging, and verified end-to-end inside GitHub Actions (`docker-ci` on `ubuntu-latest`).
> - **Windows PowerShell 5.1:** Never use `&&`; use `;` or `if ($LASTEXITCODE -eq 0) { ... }`. Always invoke `npm.cmd` and `npx.cmd`.
> - **Backend JDK 25:** Set `$env:JAVA_HOME = 'C:\Program Files\Eclipse Adoptium\jdk-25.0.5.10002-hotspot'; $env:Path = "$env:JAVA_HOME\bin;$env:Path"`.

**Goal:** Containerize `apps/server` (Java 25 + Spring Boot 4.2) and `apps/web` (Next.js 16 standalone + Node 24), orchestrate them cleanly with `docker-compose.yml` + healthchecks, add remote GitHub Actions `docker-ci` build + container smoke testing, add Cloud deployment blueprints/guides (`render.yaml`, `docs/deployment.md`), and polish `README.md` / `docs/architecture.md`.

---

## Task 1: Backend Health Endpoint (`GET /api/health`)

**Files:**
- Modify: `apps/server/src/main/java/com/hexscript/api/RoomRestController.java` (add `GET /api/health`)
- Modify: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java` (test `GET /api/health`)

**Requirements:**
1. Add `@GetMapping("/health")` in `RoomRestController` returning `ResponseEntity.ok(Map.of("status", "UP", "service", "hexscript-server"))` (no auth token required, lightweight, matches `/api/**` CORS mapping).
2. Add unit/MockMvc test in `RoomRestControllerTest` verifying `GET /api/health` returns HTTP `200`, `$.status == "UP"`, `$.service == "hexscript-server"`.

**Verification:**
- `.\gradlew.bat -p apps/server test --tests com.hexscript.api.RoomRestControllerTest --no-daemon`

---

## Task 2: Multi-Stage Dockerfiles, `.dockerignore` Files, Next Standalone & `docker-compose.yml`

**Files:**
- Modify: `apps/web/next.config.ts` (add `output: "standalone"`)
- Create: `apps/server/.dockerignore`
- Create: `apps/web/.dockerignore`
- Create: `apps/server/Dockerfile`
- Create: `apps/web/Dockerfile`
- Create: `docker-compose.yml`

**Requirements:**
1. **`apps/web/next.config.ts`:** Set `output: "standalone"` cleanly while keeping `reactStrictMode: true` and `images: { unoptimized: true }`.
2. **`apps/server/.dockerignore` & `apps/web/.dockerignore`:** Exclude `.gradle/`, `build/`, `bin/`, `out/`, `node_modules/`, `.next/`, `coverage/`, `.env*.local`, `.git/`.
3. **`apps/server/Dockerfile`:**
   - Multi-stage build:
     - `builder`: `eclipse-temurin:25-jdk-alpine`, copy `gradle/`, `gradlew`, `build.gradle`, `settings.gradle` (if present — check!), pre-warm/run `./gradlew bootJar --no-daemon` safely with `chmod +x gradlew` and strip CRLF if needed (`sed -i 's/\r$//' gradlew`), then extract single non-plain executable jar (`find build/libs -maxdepth 1 -name '*.jar' ! -name '*-plain.jar' -exec cp {} /app/app.jar \;`).
     - `runtime`: `eclipse-temurin:25-jre-alpine`, create non-root `hexscript` user/group, copy `/app/app.jar`, set `ENV PORT=8080`, `EXPOSE 8080`, `HEALTHCHECK` using `wget -qO- http://127.0.0.1:8080/api/health || exit 1`, `ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/app.jar"]`.
4. **`apps/web/Dockerfile`:**
   - Multi-stage build:
     - `deps`: `node:24-alpine`, `WORKDIR /app`, copy `package.json` `package-lock.json`, `npm ci`.
     - `builder`: `node:24-alpine`, `WORKDIR /app`, copy `node_modules` & app source, `ARG NEXT_PUBLIC_API_URL=http://localhost:8080`, `ARG NEXT_PUBLIC_WS_URL=ws://localhost:8080/ws`, export `ENV`, `ENV NEXT_TELEMETRY_DISABLED=1`, run `npm run build`.
     - `runtime`: `node:24-alpine`, `WORKDIR /app`, `ENV NODE_ENV=production`, `ENV NEXT_TELEMETRY_DISABLED=1`, `ENV PORT=3000`, `ENV HOSTNAME=0.0.0.0`, non-root `nextjs` user, copy `.next/standalone`, `.next/static`, `public`, `EXPOSE 3000`, `HEALTHCHECK` using Node `fetch('http://127.0.0.1:3000/')`, `CMD ["node", "server.js"]`.
5. **`docker-compose.yml`:**
   - Defines `server` (`build: context: ./apps/server`, port `8080:8080`, `PORT: 8080`, `CORS_ALLOWED_ORIGINS: ${CORS_ALLOWED_ORIGINS:-http://localhost:3000}`, healthcheck on `/api/health`) and `web` (`build: context: ./apps/web`, args `NEXT_PUBLIC_API_URL` & `NEXT_PUBLIC_WS_URL`, port `3000:3000`, `depends_on: server: condition: service_healthy`, healthcheck on `http://127.0.0.1:3000/`).

**Verification:**
- `apps/web`: `npm.cmd run lint; npm.cmd run typecheck; npm.cmd run test:run; npx.cmd next build --webpack` (confirm `apps/web/.next/standalone/server.js` exists).

---

## Task 3: GitHub Actions `docker-ci`, Cloud Deploy Config & Deployment Guide

**Files:**
- Modify: `.github/workflows/ci.yml`
- Create: `render.yaml`
- Create: `docs/deployment.md`

**Requirements:**
1. **`.github/workflows/ci.yml`:**
   - Add `docker-ci` job (`name: Docker Compose Build & Container Smoke Test`, `runs-on: ubuntu-latest`) that:
     - Validates `docker compose config --quiet`
     - Runs `docker compose build`
     - Boots stack via `docker compose up -d --wait`
     - Verifies live container HTTP endpoints (`curl -fsS http://localhost:8080/api/health`, `POST /api/rooms`, `http://localhost:3000/`, `http://localhost:3000/how-to-play`)
     - Dumps `docker compose logs --tail=100` on failure (`if: failure()`) and tears down `docker compose down -v` (`if: always()`).
   - Extend `repo-hygiene` check to assert `docker-compose.yml`, `apps/server/Dockerfile`, `apps/web/Dockerfile`, `render.yaml`, and `docs/deployment.md` exist.
2. **`render.yaml`:** Valid Render Blueprint (`services:` web Docker service `hexscript-server` pointing to `dockerfilePath: ./apps/server/Dockerfile`, `dockerContext: ./apps/server`, `healthCheckPath: /api/health`, `envVars` `PORT`, `CORS_ALLOWED_ORIGINS` `sync: false`).
3. **`docs/deployment.md`:** Concise, accurate Cloud deployment guide for **Render / Railway / Fly.io** (`apps/server` Docker) + **Vercel** (`apps/web` Root Directory `apps/web`), exact env vars (`NEXT_PUBLIC_API_URL` `https://...`, `NEXT_PUBLIC_WS_URL` `wss://.../ws`, `CORS_ALLOWED_ORIGINS` `https://...`, `PORT`), and optional Docker Compose local run notes.

**Verification:**
- Validate YAML & workflow syntax; check `repo-hygiene` script expectations locally.

---

## Task 4: Portfolio Docs Polish & Final Local Verification Gate

**Files:**
- Modify: `README.md` (mark Phase 3 `[x]`, add Docker Compose + Cloud Deployment section + link `docs/deployment.md`, update monorepo tree)
- Modify: `docs/architecture.md` (document `GET /api/health` and Next `output: "standalone"` / Docker container topology cleanly)

**Verification:**
- `apps/server`: `.\gradlew.bat -p apps/server clean test bootJar --no-daemon`
- `apps/web`: `npm.cmd run lint; npm.cmd run typecheck; npm.cmd run test:run; npx.cmd next build --webpack`
- `git status --short` clean of untracked artifacts; `AllPlanTestFiles/*.txt` untouched.
