# HexScript Cloud & Docker Deployment Guide

HexScript is split into two deployable services inside this monorepo:

- **Backend (`apps/server`):** Java 25 + Spring Boot 4.2 REST (`/api/**`) and STOMP WebSocket (`/ws`) server, packaged via [`apps/server/Dockerfile`](../apps/server/Dockerfile).
- **Frontend (`apps/web`):** Next.js 16 App Router UI (standalone output), deployable natively on Vercel or via [`apps/web/Dockerfile`](../apps/web/Dockerfile).

> **Note:** Room and game state is held in memory (`RoomManager`), so deploy `apps/server` as a **single instance** (1 replica).

---

## 1. Deploy the Backend (`apps/server`)

### Option A: Render (Blueprint via `render.yaml`)

This repository includes [`render.yaml`](../render.yaml) at the root, defining the `hexscript-server` Docker web service:

- `runtime: docker`
- `dockerfilePath: ./apps/server/Dockerfile`
- `dockerContext: ./apps/server`
- `healthCheckPath: /api/health`

Steps:

1. In the Render dashboard, select **New + → Blueprint** and connect this GitHub repository.
2. Render detects `render.yaml` and creates the `hexscript-server` service.
3. When prompted for `CORS_ALLOWED_ORIGINS` (`sync: false`), enter your Vercel frontend origin (for example `https://hexscript.vercel.app`, or a comma-separated list with **no trailing slashes**).
4. Leave `PORT` unset so Render injects its dynamic `PORT` environment variable, which Spring Boot binds via `server.port=${PORT:8080}`.
5. Wait for `/api/health` to return `{"status":"UP","service":"hexscript-server"}` and copy your service URL (for example `https://hexscript-server.onrender.com`).

> **Free plan tuning & cold-start UX:** `render.yaml` and `apps/server/Dockerfile` configure `JAVA_OPTS` (`-XX:+UseSerialGC -XX:MaxRAMPercentage=65.0 -XX:TieredStopAtLevel=1 -Xss256k`), Spring Boot AppCDS (`app.jsa`), Tomcat compression/thread caps, and a **3-room limit** (`1m` `GAME_OVER` / `10m` idle eviction) to stay safely inside Render Free (`512 MB RAM / 0.1 CPU`). Because Render Free spins down after 15 minutes of inactivity without consuming hours via background pings, the Vercel UI detects cold starts on demand and displays a `"Waking up HexScript Server..."` loader polling `/api/health` until ready (~30–60s).

### Option B: Railway

1. Create a new Railway project from this GitHub repository and add a service pointing to **Root Directory:** `apps/server` (or Dockerfile path `apps/server/Dockerfile` with context `apps/server`).
2. Railway automatically builds using `apps/server/Dockerfile` and injects `PORT`.
3. Add environment variable:
   - `CORS_ALLOWED_ORIGINS=https://<your-vercel-domain>`
4. Configure the healthcheck path as `/api/health` and generate a public domain (`https://<your-service>.up.railway.app`).

### Option C: Fly.io

1. Install `flyctl`, authenticate (`fly auth login`), change into `apps/server` (so Fly uses `apps/server` as the Docker build context for `apps/server/Dockerfile`), and initialize `fly.toml`:
   ```bash
   cd apps/server
   fly launch --no-deploy
   ```
2. From `apps/server`, set your CORS secret, deploy, and ensure a single machine/instance is used for in-memory room state:
   ```bash
   fly secrets set CORS_ALLOWED_ORIGINS="https://<your-vercel-domain>"
   fly deploy
   fly scale count 1
   ```
3. Verify `https://<your-app>.fly.dev/api/health` returns HTTP `200`.

---

## 2. Deploy the Frontend (`apps/web`) on Vercel

1. In Vercel, select **Add New… → Project** and import this GitHub repository.
2. Set **Root Directory** to `apps/web`.
3. Keep the default Next.js framework preset (`npm run build`).
4. Configure **Environment Variables** (Production & Preview as needed):
   - `NEXT_PUBLIC_API_URL` = `https://<your-backend-domain>` (no trailing slash, e.g. `https://hexscript-server.onrender.com`)
   - `NEXT_PUBLIC_WS_URL` = `wss://<your-backend-domain>/ws` (must use `wss://` over HTTPS, e.g. `wss://hexscript-server.onrender.com/ws`)
5. Deploy and copy your assigned Vercel URL (e.g. `https://hexscript.vercel.app`).

> **Important:** `NEXT_PUBLIC_*` variables are inlined into the Next.js client bundle at build time. If you change `NEXT_PUBLIC_API_URL` or `NEXT_PUBLIC_WS_URL`, trigger a fresh Vercel deployment.

---

## 3. CORS & WebSocket Pairing Checklist

The Spring Boot backend reads `CORS_ALLOWED_ORIGINS` (mapped to `hexscript.cors.allowed-origins`) in both `CorsConfig` (`/api/**`) and `WebSocketConfig` (`/ws`):

1. **Exact Origin Match (No Trailing Slash):**
   - Use `https://your-app.vercel.app`, **not** `https://your-app.vercel.app/`.
2. **Multiple Origins (Comma-Separated):**
   - To allow both production and local testing or custom domains:
     ```text
     CORS_ALLOWED_ORIGINS=https://hexscript.vercel.app,https://preview.example.com
     ```
   - Wildcard patterns supported by Spring's `allowedOriginPatterns` (e.g. `https://*.vercel.app`) also work if you need Vercel preview deployments.
3. **Mixed-Content / Secure WebSocket (`wss://`):**
   - Browsers block insecure `ws://` connections from an `https://` Vercel page. Always pair `https://` in `NEXT_PUBLIC_API_URL` with `wss://.../ws` in `NEXT_PUBLIC_WS_URL`.
4. **Update Backend After First Vercel Deploy:**
   - Once Vercel assigns your production URL, update `CORS_ALLOWED_ORIGINS` on Render/Railway/Fly.io and redeploy/restart the backend so the new origin takes effect.

---

## 4. Optional: Full-Stack Docker Compose (Local / VPS)

To run both containers together on any machine with Docker Engine and Docker Compose v2:

```bash
docker compose up --build -d
```

- Web UI: `http://localhost:3000`
- Backend REST & Health: `http://localhost:8080/api/health`
- WebSocket endpoint: `ws://localhost:8080/ws`

For a custom host or domain behind a reverse proxy, supply the build-time frontend URLs and runtime CORS origin:

```bash
NEXT_PUBLIC_API_URL=https://api.example.com \
NEXT_PUBLIC_WS_URL=wss://api.example.com/ws \
CORS_ALLOWED_ORIGINS=https://play.example.com \
docker compose up --build -d
```

To inspect logs or tear down the stack:

```bash
docker compose logs -f
docker compose down -v
```
