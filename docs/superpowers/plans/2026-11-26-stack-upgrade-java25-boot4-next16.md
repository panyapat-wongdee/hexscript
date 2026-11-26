# HexScript Stack Upgrade Plan: Java 25 LTS + Spring Boot 4.2 + Gradle 9.9.2 & Next.js 16 + React 19 + Tailwind v4

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade the full HexScript monorepo stack onto 2026 LTS/stable versions before building Phase 2 UI features: Backend (`apps/server`) to **Java 25 LTS + Gradle 9.9.2 + Spring Boot 4.2.0** (with Virtual Threads & Jackson 3 / Spring Framework 7 alignment), Frontend (`apps/web`) to **Next.js 16 + React 19 + Tailwind CSS v4 + shadcn/ui + `@monaco-editor/react` >= 4.7.0 + `monaco-editor` + `motion` + Zustand + `@stomp/stompjs` + ESLint 9 Flat Config + Vitest**, and CI (`.github/workflows/ci.yml`) to run both `server-ci` and `web-ci` cleanly.

**Architecture:** Preserve 100% of Phase 1 backend behavior and test coverage (`85` tests + `bootJar`) across the Spring Boot 4.2 / Java 25 upgrade, replace legacy Next.js 13 + Bootstrap Pages Router files in `apps/web` with a clean zero-error Next.js 16 App Router + Tailwind v4 + shadcn/ui foundation (preparing directly for Phase 2 gameplay UI), and enforce both backend and frontend gates in GitHub Actions.

**Tech Stack:** Java 25 LTS (`Temurin 25`), Gradle `9.9.2`, Spring Boot `4.2.0`, Next.js `16.x`, React `19.x`, TypeScript `5.x`, Tailwind CSS `4.x`, shadcn/ui, `@monaco-editor/react` + `monaco-editor`, `motion`, Zustand `5.x`, `@stomp/stompjs` `7.x`, ESLint `9.x`, Vitest.

### Global Constraints

1. **Java 25 Local Path on Windows:** Installed at `C:\Program Files\Eclipse Adoptium\jdk-25.0.5.10002-hotspot`. Subagent shells started prior to install must prefix Gradle commands with `$env:JAVA_HOME = 'C:\Program Files\Eclipse Adoptium\jdk-25.0.5.10002-hotspot'; $env:Path = "$env:JAVA_HOME\bin;$env:Path"`. Use `.\apps\server\gradlew.bat -p apps/server ...`.
2. **Backend Behavior Preservation:** Keep all Phase 1 REST/STOMP contracts (`/api/rooms`, `/api/plans/validate`, `/ws`, `/app/rooms/*`, `/user/queue/state`, `/user/queue/errors`), Fog-of-War, and `apps/server/src/test/AllPlanTestFiles/*.txt` intact and unmodified.
3. **Frontend Cleanliness & Compatibility:** Remove legacy Bootstrap / Pages Router / unused dependencies cleanly; keep static visual assets in `apps/web/public/` (`logo.png`, `favicon.ico`, `webmap.png`, `howToPlay/*`); update `apps/web/.env.example` to `NEXT_PUBLIC_WS_URL=ws://localhost:8080/ws`. Use `npm.cmd` and `npx.cmd` on Windows PowerShell.
4. **Hygiene & Main Execution:** Work directly on `main` (per user authorization). Exclude personal local paths and legacy student names. No tracked `node_modules/`, `.next/`, `build/`, `.gradle/`, `.env`.

---

### Task 1: Upgrade Backend (`apps/server`) to Java 25 LTS, Gradle 9.9.2 & Spring Boot 4.2.0

**Files:**
- Modify: `apps/server/gradle/wrapper/gradle-wrapper.properties` (+ `gradle-wrapper.jar` / scripts via wrapper task)
- Modify: `apps/server/build.gradle`
- Modify: `apps/server/src/main/resources/application.properties`
- Modify: `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/api/StompMultiRoomIntegrationTest.java`
- Modify: `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`

- [ ] **Step 1: Update Gradle Wrapper to `9.9.2`**
  Update `apps/server/gradle/wrapper/gradle-wrapper.properties` (and run `.\apps\server\gradlew.bat -p apps/server :wrapper --gradle-version=9.9.2 --gradle-distribution-sha256-sum=971fcd7150ca4ba04852c0b2ca0d2d0ab9468e14b03473eab19528809914c76b --no-daemon` with JDK 25 on `JAVA_HOME`/`PATH`).
  Verify `.\apps\server\gradlew.bat -p apps/server --version` prints `Gradle 9.9.2` and `Launcher JVM: 25...`.

- [ ] **Step 2: Upgrade `apps/server/build.gradle` and `application.properties`**
  - Update plugins:
    - `id 'org.springframework.boot' version '4.2.0'`
    - `id 'io.spring.dependency-management' version '1.1.7'`
  - Set `group = 'com.hexscript'`, `java { toolchain { languageVersion = JavaLanguageVersion.of(25) } }`.
  - Replace dependencies cleanly (remove unused `lombok`):
    - `implementation 'org.springframework.boot:spring-boot-starter-webmvc'`
    - `implementation 'org.springframework.boot:spring-boot-starter-websocket'`
    - `testImplementation 'org.springframework.boot:spring-boot-starter-test'`
    - `testImplementation 'org.springframework.boot:spring-boot-starter-webmvc-test'`
    - `testImplementation 'org.springframework.boot:spring-boot-starter-websocket-test'` (if available in 4.2.0; otherwise verify transitive WebSocket test classes)
    - `testImplementation 'org.springframework.boot:spring-boot-starter-restclient-test'`
  - Add `spring.threads.virtual.enabled=true` to `apps/server/src/main/resources/application.properties`.

- [ ] **Step 3: Migrate Spring Boot 4 / Jackson 3 test imports & client APIs**
  - `RoomRestControllerTest.java`:
    - `tools.jackson.databind.JsonNode`, `tools.jackson.databind.ObjectMapper`
    - `org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc`
    - `org.springframework.test.context.bean.override.mockito.MockitoSpyBean` (replacing removed `@SpyBean`)
  - `GameSessionTest.java`:
    - `tools.jackson.databind.ObjectMapper` (or `tools.jackson.databind.json.JsonMapper`)
  - `StompMultiRoomIntegrationTest.java`:
    - `tools.jackson.databind.JsonNode`, `tools.jackson.databind.ObjectMapper`
    - `org.springframework.messaging.converter.JacksonJsonMessageConverter` (replacing deprecated `MappingJackson2MessageConverter`)
    - Replace deprecated `TestRestTemplate` with Spring Boot 4 `RestTestClient` (`@AutoConfigureRestTestClient` or `RestTestClient.bindToServer().baseUrl("http://localhost:" + port).build()`) cleanly across all HTTP assertions.

- [ ] **Step 4: Run Full Verification Gate on JDK 25**
  Run: `.\apps\server\gradlew.bat -p apps/server clean test bootJar --no-daemon`
  Expected: `BUILD SUCCESSFUL` with all 85+ tests passing (0 failed, 0 skipped), `bootJar` built cleanly, and `AllPlanTestFiles/*.txt` untouched.
  Commit cleanly on `main`.

---

### Task 2: Upgrade Frontend Base (`apps/web`) to Next.js 16, React 19, Tailwind CSS v4, shadcn/ui, Monaco, Motion, Zustand, ESLint 9 & Vitest

**Files:**
- Remove legacy Pages Router / prototype files in `apps/web/`: `pages/`, `components/`, `grid/`, `dataTypes/`, `styles/grid.css`, `styles/Home.module.css`, `public/bganimation.tsx`, `next.config.js`
- Keep reusable assets: `apps/web/public/logo.png`, `favicon.ico`, `webmap.png`, `howToPlay/*`
- Modify: `apps/web/package.json`, `apps/web/package-lock.json`, `apps/web/.env.example`, `apps/web/tsconfig.json`
- Create:
  - `apps/web/next.config.ts`
  - `apps/web/postcss.config.mjs`
  - `apps/web/eslint.config.mjs`
  - `apps/web/vitest.config.ts`
  - `apps/web/vitest.setup.ts`
  - `apps/web/components.json` (shadcn/ui Tailwind v4 config)
  - `apps/web/src/app/globals.css` (Tailwind v4 `@import "tailwindcss";` + HexScript dark/light theme tokens)
  - `apps/web/src/app/layout.tsx`
  - `apps/web/src/app/page.tsx` (clean HexScript Next.js 16 App Router landing/foundation placeholder referencing `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_WS_URL`, ready for Phase 2 UI)
  - `apps/web/src/lib/utils.ts` (`cn` helper)
  - `apps/web/src/components/ui/button.tsx`, `card.tsx`, `badge.tsx` (shadcn-compatible UI primitives)
  - `apps/web/src/lib/env.ts` (typed runtime env config defaulting to `http://localhost:8080` and `ws://localhost:8080/ws`)
  - `apps/web/src/app/__tests__/page.test.tsx` (Vitest + RTL rendering test verifying upgraded React 19 + Tailwind + UI primitives + env resolution)

- [ ] **Step 1: Clean legacy `apps/web` source files and update `.env.example`**
  Remove old `pages/`, `components/`, `grid/`, `dataTypes/`, `styles/grid.css`, `styles/Home.module.css`, `public/bganimation.tsx`, `next.config.js`. Update `apps/web/.env.example`:
  ```env
  NEXT_PUBLIC_API_URL=http://localhost:8080
  NEXT_PUBLIC_WS_URL=ws://localhost:8080/ws
  ```

- [ ] **Step 2: Configure clean `package.json`, install upgraded dependencies (`npm.cmd install`), and configure TypeScript / Next / PostCSS / ESLint / Vitest**
  Dependencies: `next@^16`, `react@^19`, `react-dom@^19`, `@monaco-editor/react@^4.7.0`, `monaco-editor`, `@stomp/stompjs@^7`, `zustand@^5`, `motion`, `lucide-react`, `clsx`, `tailwind-merge`, `class-variance-authority`.
  DevDependencies: `typescript`, `@types/node`, `@types/react`, `@types/react-dom`, `tailwindcss@^4`, `@tailwindcss/postcss@^4`, `eslint@^9`, `eslint-config-next@^16`, `vitest`, `@vitejs/plugin-react`, `jsdom`, `@testing-library/react`, `@testing-library/dom`, `@testing-library/user-event`, `@testing-library/jest-dom`, `vite-tsconfig-paths`.
  Scripts in `package.json`:
  - `"dev": "next dev"`
  - `"build": "next build"`
  - `"start": "next start"`
  - `"lint": "eslint ."`
  - `"typecheck": "tsc --noEmit"`
  - `"test": "vitest"`
  - `"test:run": "vitest run"`
  Update `tsconfig.json` (`"target": "ES2022"`, `"moduleResolution": "bundler"`, `"strict": true`, `@/*` -> `./src/*`, clean `include`).

- [ ] **Step 3: Implement Next.js 16 App Router base, Tailwind v4 `@theme` + shadcn/ui foundation, and Vitest smoke tests (TDD RED -> GREEN)**
  Verify:
  - `npm.cmd --prefix apps/web run lint` -> 0 errors, 0 warnings
  - `npm.cmd --prefix apps/web run typecheck` -> 0 errors
  - `npm.cmd --prefix apps/web run test:run` -> passes cleanly
  - `npm.cmd --prefix apps/web run build` -> Next.js production build succeeds cleanly (`.next/` remains gitignored!).
  Commit cleanly on `main`.

---

### Task 3: Upgrade CI Pipeline (`.github/workflows/ci.yml`) & Sync Documentation

**Files:**
- Modify: `.github/workflows/ci.yml`
- Modify: `README.md`
- Modify: `docs/architecture.md`

- [ ] **Step 1: Upgrade `.github/workflows/ci.yml`**
  - Update `actions/checkout` to `@v5` and `actions/setup-java` to `@v5` (`distribution: "temurin"`, `java-version: "25"`).
  - Add `web-ci` job (`name: Frontend Lint, Typecheck, Tests & Build`) using `actions/setup-node` (`node-version: "24"`, `cache: "npm"`, `cache-dependency-path: apps/web/package-lock.json`) running `npm ci`, `npm run lint`, `npm run typecheck`, `npm run test:run`, `npm run build` in `apps/web`.
  - Keep `repo-hygiene` checking required files and verifying zero tracked `node_modules/`, `.next/`, `build/`, `.gradle/`, `.env`.

- [ ] **Step 2: Update stack references in `README.md` and `docs/architecture.md`**
  - Update tech stack table & versions (`Java 25 LTS`, `Spring Boot 4.2.0`, `Gradle 9.9.2`, `Next.js 16`, `React 19`, `Tailwind CSS v4`, `Vitest`), mark Phase 1 backend completed, and fix `docs/architecture.md` link / WS endpoint reference (`/ws`).

- [ ] **Step 3: Run Full Cross-Stack Verification Gate**
  Run both:
  - `.\apps\server\gradlew.bat -p apps/server clean test bootJar --no-daemon` (with JDK 25)
  - `npm.cmd --prefix apps/web run lint; npm.cmd --prefix apps/web run typecheck; npm.cmd --prefix apps/web run test:run; npm.cmd --prefix apps/web run build`
  Verify `git status` shows clean tracked files (no `node_modules/` or `.next/` tracked). Commit cleanly on `main`.
