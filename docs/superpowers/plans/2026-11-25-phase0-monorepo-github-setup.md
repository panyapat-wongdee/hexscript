# HexScript Phase 0: Monorepo Restructure & GitHub Baseline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restructure the existing UPBEAT backend (`UPBEAT-Group-7-`) and frontend (`UPBEAT-Group-7-React`) into a clean `hexscript` Monorepo with Git hygiene, portfolio documentation, and baseline backend CI, then push the initial `main` branch to GitHub before starting Phase 1–3 code refactoring.

**Architecture:** Single root Git repository (`hexscript`) separating the Java 17/Spring Boot backend under `apps/server/` and the Next.js/TypeScript frontend under `apps/web/`, supported by root `.gitignore`, `.github/workflows/ci.yml`, and `docs/` (`architecture.md`, `language-spec.md`, and `superpowers/`). Legacy build/IDE caches (`node_modules/`, `.next/`, `build/`, `.gradle/`, `.idea/`) and obsolete scratch files (`note.txt`) are excluded from version control.

**Tech Stack:** Git (`2.56+`), GitHub (`hexscript` repo / `gh` CLI), Gradle 7.6.1 / Java 17 (`apps/server`), Next.js 13.2.4 / TypeScript (`apps/web` baseline), GitHub Actions (`actions/setup-java@v4`).

**Spec:** [2026-11-25-upbeat-portfolio-design.md](../specs/2026-11-25-upbeat-portfolio-design.md)

---

## Global Constraints

- Project brand name is `HexScript`; GitHub repository name is `hexscript`.
- GitHub First Workflow: complete Monorepo layout, `.gitignore`, baseline docs, and initial push to GitHub before starting backend/frontend refactoring (`Phase 1` and `Phase 2`).
- Credit **only** the original game specification designer and course instructor: **Asst. Prof. Chinawat Isradisaikul** (`261200 Object-Oriented Programming`, Chiang Mai University); do **not** include any legacy student group member lists or scratch test notes.
- Never commit generated build/IDE/dependency artifacts (`node_modules/`, `.next/`, `build/`, `.gradle/`, `.idea/`, `.env*.local`).
- Preserve all existing backend source files, `gradle/wrapper/gradle-wrapper.jar`, and `src/test/AllPlanTestFiles/` so existing backend tests continue passing without modification in Phase 0.

## Review Focus

- **Executable permission on `gradlew` in Windows Git:** Committing `apps/server/gradlew` from Windows defaults to file mode `100644`, causing `./gradlew test` in Linux CI to fail with `Permission denied` unless explicitly set to `100755` via `git update-index --chmod=+x`.
- **Tracked cache/IDE artifacts:** `UPBEAT-Group-7-` contains `.gradle/`, `build/`, `.idea/` and `UPBEAT-Group-7-React` contains `node_modules/`, `.next/`; root `.gitignore` must be committed *before* staging `apps/` and verified via `git ls-files`.
- **Over-aggressive `.gitignore` dropping `gradle-wrapper.jar`:** Ignoring `*.jar` globally would break Gradle wrapper execution in CI; `.gitignore` must include `!**/gradle/wrapper/gradle-wrapper.jar`.
- **Broken Phase 0 CI from legacy frontend TS errors:** `UPBEAT-Group-7-React` currently has ~42 TypeScript errors (e.g., `Test1.tsx`, `Test2.tsx`, broken `../dataTypes/configulation` import in `pages/index.tsx`); Phase 0 CI must verify `apps/server` tests and repo structure hygiene, deferring `apps/web` strict TS/build CI checks to Phase 2.
- **Broken Spring Boot Initializr stub in legacy tests:** `UPBEAT-Group-7-/src/test/java/com/example/demo/ApplicationTests.java` uses `package com.example.demo` while `@SpringBootApplication` lives in `package Sever`, causing `./gradlew test` to fail (`Unable to find a @SpringBootConfiguration`). Exclude `src/test/java/com/example/demo/` (already ignored in legacy `.gitignore`) during Phase 0 migration so `./gradlew test` runs green in CI, and replace it with a proper context test in Phase 1.
- **Legacy teammate attribution leak:** Old `UPBEAT-Group-7-/README.md`, `UPBEAT-Group-7-React/note.txt`, and `HowtoPlay.tsx` contain group names/test notes; Phase 0 must omit old `README.md` / `note.txt` and ensure new `README.md` / `docs/` only credit Asst. Prof. Chinawat Isradisaikul.

---

### Task 1: Initialize Root Git Repository & `.gitignore` Hygiene

**Files:**
- Create: `.gitignore`
- Existing (to track): `docs/superpowers/specs/2026-11-25-upbeat-portfolio-design.md`, `docs/superpowers/plans/2026-11-25-phase0-monorepo-github-setup.md`

**Interfaces:**
- Consumes: Existing `UPBEAT-Group-7-/.gitignore` and `UPBEAT-Group-7-React/.gitignore` rules.
- Produces: Initialized Git repository on branch `main` with clean `.gitignore` rules verified against legacy cache directories.

- [ ] **Step 1: Initialize Git repository on branch `main` at workspace root**

Run: `git init -b main`
Expected: `Initialized empty Git repository in <repo-root>/.git/`

- [ ] **Step 2: Create root `.gitignore` covering Java/Gradle, Node/Next.js, Docker, IDE, and OS artifacts**

Write `.gitignore` combining:
- Java & Gradle: `.gradle/`, `build/`, `out/`, `*.class`, `*.jar`, `*.war`, `*.ear`, `!**/gradle/wrapper/gradle-wrapper.jar`
- Node & Next.js: `node_modules/`, `.next/`, `dist/`, `.turbo/`, `coverage/`, `*.tsbuildinfo`, `next-env.d.ts`, `npm-debug.log*`, `pnpm-debug.log*`, `.vercel`
- IDE & OS: `.idea/`, `*.iml`, `*.iws`, `*.ipr`, `.vscode/`, `.DS_Store`, `Thumbs.db`
- Env files: `.env`, `.env*.local`, `!.env.example`

- [ ] **Step 3: Verify `.gitignore` blocks existing cache/dependency paths before moving files**

Run: `git check-ignore -v UPBEAT-Group-7-/.gradle UPBEAT-Group-7-/build UPBEAT-Group-7-/.idea UPBEAT-Group-7-React/node_modules UPBEAT-Group-7-React/.next UPBEAT-Group-7-/gradle/wrapper/gradle-wrapper.jar`
Expected: All cache/IDE/`node_modules`/`.next` paths print matching ignore rules; `gradle-wrapper.jar` is explicitly negated by `!**/gradle/wrapper/gradle-wrapper.jar` (exit code 0).

- [ ] **Step 4: Commit `.gitignore` and planning documents**

```bash
git add .gitignore docs/superpowers/specs/2026-11-25-upbeat-portfolio-design.md docs/superpowers/plans/2026-11-25-phase0-monorepo-github-setup.md
git commit -m "chore: initialize hexscript monorepo with gitignore and design docs"
```
Expected: Clean commit on `main`.

---

### Task 2: Migrate Backend into `apps/server`

**Files:**
- Create (migrated from `UPBEAT-Group-7-`): `apps/server/build.gradle`, `apps/server/settings.gradle`, `apps/server/gradlew`, `apps/server/gradlew.bat`, `apps/server/gradle/wrapper/*`, `apps/server/src/**`
- Modify: `apps/server/settings.gradle`
- Exclude: `UPBEAT-Group-7-/.gradle/`, `UPBEAT-Group-7-/build/`, `UPBEAT-Group-7-/.idea/`, `UPBEAT-Group-7-/README.md`, `UPBEAT-Group-7-/HELP.md`, `UPBEAT-Group-7-/.gitignore`, `UPBEAT-Group-7-/src/test/java/com/example/demo/`

**Interfaces:**
- Consumes: Root `.gitignore` from Task 1; full `UPBEAT-Group-7-` source tree.
- Produces: Self-contained `apps/server/` Gradle project with executable `gradlew` bit (`100755`) and `rootProject.name = 'hexscript-server'`.

- [ ] **Step 1: Write migration verification check before copying**

Record source file count (excluding `src/test/java/com/example/demo/ApplicationTests.java`) under `UPBEAT-Group-7-/src` and `UPBEAT-Group-7-/gradle`:
Run: `(Get-ChildItem "UPBEAT-Group-7-\src", "UPBEAT-Group-7-\gradle" -Recurse -File | Where-Object { $_.FullName -notmatch 'com\\example\\demo' }).Count`
Expected: Non-zero exact file count recorded for parity check after copy.

- [ ] **Step 2: Copy backend project files into `apps/server/`**

Copy `build.gradle`, `settings.gradle`, `gradlew`, `gradlew.bat`, `gradle/`, and `src/` from `UPBEAT-Group-7-` into `apps/server/` (excluding `.gradle/`, `build/`, `.idea/`, `README.md`, `HELP.md`, `.gitignore`, and `src/test/java/com/example/demo/`).

- [ ] **Step 3: Update `apps/server/settings.gradle`**

Set `rootProject.name = 'hexscript-server'` in `apps/server/settings.gradle`.

- [ ] **Step 4: Verify source parity, wrapper jar presence, and executable mode**

Run parity count check:
`(Get-ChildItem "apps/server/src", "apps/server/gradle" -Recurse -File).Count` (must equal Step 1 count) and verify `Test-Path "apps/server/gradle/wrapper/gradle-wrapper.jar"` returns `True`.
Stage files and set executable bit on `gradlew`:
```bash
git add apps/server
git update-index --chmod=+x apps/server/gradlew
git ls-files --stage apps/server/gradlew apps/server/gradle/wrapper/gradle-wrapper.jar
```
Expected: `apps/server/gradlew` shows mode `100755` and `gradle-wrapper.jar` is staged (`100644`). If JDK 17 is configured on the machine, also run `cd apps/server && .\gradlew.bat test` and confirm all tests pass.

- [ ] **Step 5: Commit `apps/server` baseline**

```bash
git commit -m "chore(server): migrate UPBEAT Java/Spring Boot backend to apps/server"
```
Expected: Clean commit containing only source/build/wrapper files (zero `.gradle/`, `build/`, or `.idea/` files).

---

### Task 3: Migrate Frontend Baseline into `apps/web` & Clean Legacy Folders

**Files:**
- Create (migrated from `UPBEAT-Group-7-React`): `apps/web/package.json`, `apps/web/package-lock.json`, `apps/web/next.config.js`, `apps/web/tsconfig.json`, `apps/web/components/**`, `apps/web/dataTypes/**`, `apps/web/grid/**`, `apps/web/pages/**`, `apps/web/public/**`, `apps/web/styles/**`, `apps/web/.env.example`
- Exclude from Git: `node_modules/`, `.next/`, `note.txt`, `UPBEAT-Group-7-React/README.md`, `UPBEAT-Group-7-React/.gitignore`
- Remove after verification: `UPBEAT-Group-7-/`, `UPBEAT-Group-7-React/`

**Interfaces:**
- Consumes: Root `.gitignore` from Task 1; full `UPBEAT-Group-7-React` source tree.
- Produces: Self-contained `apps/web/` frontend baseline and clean root directory free of duplicate legacy folders.

- [ ] **Step 1: Record frontend source file count before migration**

Run: `(Get-ChildItem "UPBEAT-Group-7-React\components", "UPBEAT-Group-7-React\dataTypes", "UPBEAT-Group-7-React\grid", "UPBEAT-Group-7-React\pages", "UPBEAT-Group-7-React\public", "UPBEAT-Group-7-React\styles" -Recurse -File).Count`
Expected: Non-zero count recorded for post-migration parity verification.

- [ ] **Step 2: Copy frontend source files into `apps/web/` and add `.env.example`**

Copy `package.json`, `package-lock.json`, `next.config.js`, `tsconfig.json`, `components/`, `dataTypes/`, `grid/`, `pages/`, `public/`, `styles/` from `UPBEAT-Group-7-React/` to `apps/web/` (excluding `.next/`, `node_modules/`, `note.txt`, `README.md`, `.gitignore`).
Create `apps/web/.env.example` with:
```env
NEXT_PUBLIC_API_URL=http://localhost:8080
NEXT_PUBLIC_WS_URL=ws://localhost:8080/demo-websocket
```

- [ ] **Step 3: Verify frontend parity and confirm ignored files are not staged**

Verify file count under `apps/web/{components,dataTypes,grid,pages,public,styles}` matches Step 1.
Stage `apps/web` and check `git status`:
```bash
git add apps/web
git ls-files apps/web | Select-String "node_modules|\.next|note\.txt"
```
Expected: Zero matches for `node_modules`, `.next`, or `note.txt`, while `apps/web/.env.example` IS staged.

- [ ] **Step 4: Remove legacy source folders after verifying parity**

Remove `UPBEAT-Group-7-` and `UPBEAT-Group-7-React` directories so only `apps/server` and `apps/web` remain at root.
Run: `Get-ChildItem -Directory -Name`
Expected: Only `apps`, `docs` (plus hidden `.git`).

- [ ] **Step 5: Commit `apps/web` baseline**

```bash
git commit -m "chore(web): migrate Next.js frontend baseline to apps/web"
```
Expected: Clean commit on `main`.

---

### Task 4: Write Portfolio Documentation (`README.md`, `docs/architecture.md`, `docs/language-spec.md`)

**Files:**
- Create: `README.md`, `docs/architecture.md`, `docs/language-spec.md`

**Interfaces:**
- Consumes: `docs/superpowers/specs/2026-11-25-upbeat-portfolio-design.md`, `apps/server/src/main/java/Parser/PlanParser.java`, `apps/server/src/main/java/Tokenizer/PlanTokenizer.java`, `apps/server/src/ConstructionPlan.txt`.
- Produces: Portfolio-ready root README and technical architecture/language specs with proper attribution.

- [ ] **Step 1: Write root `README.md` for HexScript**

Include:
- Project title & tagline (`HexScript — Programmable Hex-Grid Strategy Game`)
- Overview & why this project exists (custom language interpreter + real-time multiplayer architecture)
- Mermaid architecture diagram (`apps/web` <-> REST + STOMP WebSockets <-> `apps/server` Room/Engine/AST)
- Monorepo directory overview (`apps/server`, `apps/web`, `docs/`)
- Tech Stack & Roadmap table marking Phase 0 (Complete), Phase 1 (Multi-Room Backend, Bot & Bugfixes), Phase 2 (Next.js App Router + Tailwind + Monaco Rebuild), Phase 3 (GitHub Actions Docker Build CI, Cloud Deployment & Full CI)
- Local setup instructions for `apps/server` (Java 17 / Gradle) and `apps/web` (Node.js / npm)
- **Credits & Attribution**: Explicitly credit **only** **Asst. Prof. Chinawat Isradisaikul** (`261200 Object-Oriented Programming`, Chiang Mai University) as the original UPBEAT concept designer; do **not** mention any group member names.

- [ ] **Step 2: Write `docs/architecture.md`**

Document:
- Current baseline architecture (STOMP endpoints from `GameSystemController.java`, AST/Parser/Tokenizer pipeline, `Territory`/`Graph` engine)
- Target Phase 1–2 architecture (RoomManager, SeatToken auth, `GameContext` decoupling, `/user/queue/state` Fog-of-War delivery, Server TurnScheduler)

- [ ] **Step 3: Write `docs/language-spec.md`**

Document the exact Construction Plan language based on `PlanParser.java`, `PlanTokenizer.java`, `Dir.java`, and `ConstructionPlan.txt`:
- Comments (`# ...`) and identifiers/variables
- Control flow (`if ... then ... else ...`, `while (...) ...`, `{ ... }` blocks)
- Actions (`done`, `relocate`, `move <dir>`, `invest <expr>`, `collect <expr>`, `shoot <dir> <expr>`)
- Directions (`up`, `down`, `upleft`, `upright`, `downleft`, `downright`)
- Built-in info expressions & read-only variables (`rows`, `cols`, `currow`, `curcol`, `budget`, `deposit`, `int`, `maxdeposit`, `random`, `opponent`, `nearby <dir>`)
- Arithmetic operators (`+`, `-`, `*`, `/`, `%`, `^`) and sample starter plan

- [ ] **Step 4: Verify documentation hygiene and attribution rules**

Run:
```powershell
Select-String -Path "README.md", "docs/architecture.md", "docs/language-spec.md", "apps/web/pages/HowtoPlay.tsx" -Pattern "สมาชิกกลุ่ม|UPBEAT-Group-7-"
```
Expected: Zero matches for legacy group member attribution or old coursework directory names (and confirm `Chinawat Isradisaikul` appears in `README.md`).

- [ ] **Step 5: Commit documentation**

```bash
git add README.md docs/architecture.md docs/language-spec.md
git commit -m "docs: add HexScript README, architecture overview, and language spec"
```
Expected: Clean commit on `main`.

---

### Task 5: Add Baseline GitHub Actions CI & Push `hexscript` to GitHub

**Files:**
- Create: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: `apps/server/` Gradle wrapper (`100755`), `apps/web/` baseline structure, GitHub credentials.
- Produces: Live remote GitHub repository `hexscript` with passing Phase 0 CI workflow on `main`.

- [ ] **Step 1: Create `.github/workflows/ci.yml`**

Configure workflow triggered on `push` (`main`) and `pull_request` (`main`) with two jobs:
1. `server-test`: runs on `ubuntu-latest`, `actions/checkout@v4`, `actions/setup-java@v4` (`distribution: 'temurin'`, `java-version: '17'`, `cache: 'gradle'`), executes `./gradlew test --no-daemon` with `working-directory: apps/server`.
2. `repo-hygiene`: verifies `README.md`, `docs/architecture.md`, `docs/language-spec.md`, `apps/web/package.json`, and confirms `node_modules/` / `.next/` / `build/` are not tracked in Git.
*(Note: Add `web-ci` (`lint`, `tsc`, `vitest`, `next build`) in Phase 2 once legacy frontend TypeScript errors are resolved.)*

- [ ] **Step 2: Commit CI workflow and run pre-push repo audit**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: add baseline server Gradle test and repo hygiene workflow"
git status
git ls-files --stage apps/server/gradlew
```
Expected: `working tree clean`, `apps/server/gradlew` has mode `100755`, zero files matching `node_modules/`, `.next/`, `build/`, `.gradle/`, `.idea/`.

- [ ] **Step 3: Create GitHub repository `hexscript` and push `main`**

Authenticate/verify GitHub CLI (outside sandbox if network/AppData access is needed) or add remote `origin` and push:
- If using GitHub CLI: `gh repo create hexscript --public --description "HexScript — Programmable Hex-Grid Strategy Game (Java Spring Boot + Next.js)" --source=. --remote=origin --push`
- Or if creating repo manually on GitHub: `git remote add origin https://github.com/panyapat-wongdee/hexscript.git` then `git push -u origin main`.
Expected: `main` branch pushed cleanly to `origin/main`.

- [ ] **Step 4: Verify remote repository and GitHub Actions run**

Run: `gh run list --limit 3` (or inspect Actions tab on `https://github.com/panyapat-wongdee/hexscript/actions`)
Expected: `server-test` (`./gradlew test`) and `repo-hygiene` both complete with status `completed / success`.

---

## Next Milestones (Separate Plans After Phase 0 Push)

Once `hexscript` is pushed and green on GitHub:
1. **Phase 1 Plan:** Backend Multi-Room Architecture (`RoomManager`, `SeatToken`, `GameContext` decoupling, `TurnScheduler`, `BotController`, Fog-of-War `/user/queue/state`, legacy engine bugfixes, JUnit & STOMP integration tests).
2. **Phase 2 Plan:** Frontend Rebuild (`apps/web` App Router, Tailwind CSS + shadcn/ui, Zustand, single STOMP client, Monaco UPBEAT syntax highlighting + markers, refactored `HexBoard` with Fog-of-War, Vitest tests, enable `web-ci`).
3. **Phase 3 Plan:** Author `apps/server/Dockerfile`, `apps/web/Dockerfile`, and `docker-compose.yml` without installing/running Docker locally — test Docker builds exclusively via GitHub Actions CI (`docker compose build`), finalize `README.md` screenshots/GIF & native local quick-start docs, and deploy directly to Cloud once all phases are complete.
