# HexScript Cloud & Docker Deployment Guide

HexScript is split into two deployable services inside this monorepo:

- **Backend (`apps/server`):** Java 25 + Spring Boot 4.2 REST (`/api/**`) and STOMP WebSocket (`/ws`) server, packaged via [`apps/server/Dockerfile`](../apps/server/Dockerfile).
- **Frontend (`apps/web`):** Next.js 16 App Router UI (standalone output), deployable natively on Vercel or via [`apps/web/Dockerfile`](../apps/web/Dockerfile).

> **Note:** Room and game state is held in memory (`RoomManager`), so deploy `apps/server` as a **single instance** (1 replica).

```mermaid
flowchart TB
    Browser["Player Browser (Desktop / Tablet)"]
    subgraph Edge ["Vercel (apps/web — Next.js 16)"]
        Web["App Router SSR + Static Assets + CSP"]
    end
    subgraph Backend ["Render / Cloud Run / Fly.io (apps/server — 1 Instance)"]
        Proxy["HTTPS / WSS Edge Proxy (X-Forwarded-For)"]
        JVM["Java 25 + Spring Boot 4.2 (AppCDS, Virtual Threads)"]
        Probes["Probes: /api/health/live & /api/health/ready"]
        Rooms["In-Memory RoomManager (max 5 rooms) + TurnScheduler"]
        Proxy --> JVM
        JVM --- Probes
        JVM --- Rooms
    end

    Browser -- "HTTPS (Page Load & Assets)" --> Web
    Browser -- "HTTPS REST (/api/rooms, /api/plans/validate, /api/health)" --> Proxy
    Browser <-- "WSS STOMP (/ws — X-Seat-Token, SNAPSHOT / DELTA)" --> Proxy
```

---

## Quick Pre-Flight Checklist: Vercel + Render (Recommended)

Follow this exact order for a clean first production deploy:

1. **Deploy Backend on Render:** In Render, create a **New + → Blueprint** from this repo (`render.yaml` deploys `apps/server` with `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS=true`, `HEXSCRIPT_LOG_FORMAT=ecs`, and 512 MB-safe `JAVA_OPTS`). Leave `CORS_ALLOWED_ORIGINS` as a temporary placeholder or your planned Vercel URL, then wait for `/api/health` to return `200 OK` and copy `https://<your-service>.onrender.com`.
2. **Deploy Frontend on Vercel:** Import this repo in Vercel, set **Root Directory = `apps/web`**, and configure:
   - `NEXT_PUBLIC_API_URL=https://<your-service>.onrender.com`
   - `NEXT_PUBLIC_WS_URL=wss://<your-service>.onrender.com/ws` *(optional: auto-derived from `NEXT_PUBLIC_API_URL` if omitted, but recommended explicitly)*
   - `NEXT_PUBLIC_SITE_URL=https://<your-vercel-domain>` *(optional on Vercel: falls back to `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL`)*
3. **Pair Backend CORS:** In Render → **Environment**, set `CORS_ALLOWED_ORIGINS=https://<your-vercel-domain>` (exact origin, **no trailing slash**) and save to redeploy `hexscript-server`.
4. **Post-Deploy Smoke Test:**
   - `GET https://<your-service>.onrender.com/api/health` returns `{"status":"UP","service":"hexscript-server","version":"1.0.0","activeRooms":0}`.
   - Open `https://<your-vercel-domain>`, click **Play Solo vs Bot**, verify Monaco loads with zero browser console/CSP errors, submit a turn, and confirm STOMP live playback completes.
   - Open a second browser/incognito tab, create & join a **2P Online** room, and confirm real-time WebSocket turn sync.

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
4. Leave `PORT` unset so Render injects its dynamic `PORT` environment variable, which Spring Boot binds via `server.port=${PORT:8080}`. Set `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS=true` when running behind a reverse proxy (Render, Cloud Run, Nginx) so per-IP rate limiting reads `X-Forwarded-For` right-to-left; leave it `false` for direct exposure.
5. Wait for `/api/health` to return `{"status":"UP","service":"hexscript-server","version":"1.0.0","activeRooms":0}` and copy your service URL (for example `https://hexscript-server.onrender.com`).

> **Free plan tuning & cold-start UX:** `render.yaml` and `apps/server/Dockerfile` configure `JAVA_OPTS` (`-XX:+UseCompressedOops -XX:+UseSerialGC -XX:MaxRAMPercentage=50.0 -XX:MaxMetaspaceSize=96m -XX:ReservedCodeCacheSize=48m -XX:TieredStopAtLevel=1 -XX:+ExitOnOutOfMemoryError -Xss256k`), Spring Boot AppCDS (`app.jsa`), Tomcat compression and `server.tomcat.max-connections=128` (for Virtual Threads), and a **5-room limit** (`1m` `GAME_OVER` / `10m` idle eviction) to stay safely inside Render Free (`512 MB RAM / 0.1 CPU`). Because Render Free spins down after 15 minutes of inactivity without consuming hours via background pings, the Vercel UI detects cold starts on demand and displays a `"Waking up HexScript Server..."` loader polling `/api/health` until ready (~30–60s).

### Option B: Railway

1. Create a new Railway project from this GitHub repository and add a service pointing to **Root Directory:** `apps/server` (or Dockerfile path `apps/server/Dockerfile` with context `apps/server`).
2. Railway automatically builds using `apps/server/Dockerfile` and injects `PORT`.
3. Add environment variables:
   - `CORS_ALLOWED_ORIGINS=https://<your-vercel-domain>`
   - `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS=true` (required behind Railway's edge proxy so per-IP rate limits do not collapse to the proxy IP)
4. Configure the healthcheck path as `/api/health` and generate a public domain (`https://<your-service>.up.railway.app`).

### Option C: Fly.io

1. Install `flyctl`, authenticate (`fly auth login`), change into `apps/server` (so Fly uses `apps/server` as the Docker build context for `apps/server/Dockerfile`), and initialize `fly.toml`:
   ```bash
   cd apps/server
   fly launch --no-deploy
   ```
2. From `apps/server`, set your CORS and proxy secrets, deploy, and ensure a single machine/instance is used for in-memory room state:
   ```bash
   fly secrets set CORS_ALLOWED_ORIGINS="https://<your-vercel-domain>" HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS="true"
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
   - `NEXT_PUBLIC_WS_URL` = `wss://<your-backend-domain>/ws` (must use `wss://` over HTTPS, e.g. `wss://hexscript-server.onrender.com/ws`; if omitted while `NEXT_PUBLIC_API_URL` is set, the client automatically derives `wss://.../ws` from `https://...` and `ws://.../ws` from `http://...`)
   - `NEXT_PUBLIC_SITE_URL` = `https://<your-frontend-domain>` (canonical URL used for `metadataBase`, `robots.txt`, and `sitemap.xml`; on Vercel, falls back automatically to `VERCEL_PROJECT_PRODUCTION_URL` → `VERCEL_URL`, and `Strict-Transport-Security` is enabled automatically on Vercel and HTTPS builds)
5. Deploy and copy your assigned Vercel URL (e.g. `https://hexscript.vercel.app`).

> **Important:** `NEXT_PUBLIC_*` variables are inlined into the Next.js client bundle and its `Content-Security-Policy` `connect-src` allowlist (`apps/web/next.config.ts`) at build time. If omitted in a production build, `connect-src` falls back to `http://localhost:8080` / `ws://localhost:8080`, which will block browser API/WebSocket requests on a public domain. Always supply both `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL` in cloud production builds, and trigger a fresh Vercel deployment whenever either changes.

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
   - Scoped wildcard patterns supported by Spring's `allowedOriginPatterns` (for example `https://hexscript-*.vercel.app`) also work if you need Vercel preview deployments. **Never** use a broad `https://*.vercel.app` pattern in production, as that would allow any third-party Vercel tenant to send cross-origin requests to your backend.
3. **Mixed-Content / Secure WebSocket (`wss://`):**
   - Browsers block insecure `ws://` connections from an `https://` Vercel page. Always pair `https://` in `NEXT_PUBLIC_API_URL` with `wss://.../ws` in `NEXT_PUBLIC_WS_URL`.
4. **Update Backend After First Vercel Deploy:**
   - Once Vercel assigns your production URL, update `CORS_ALLOWED_ORIGINS` on Render/Railway/Fly.io and redeploy/restart the backend so the new origin takes effect.

---

## 4. Option D: Google Cloud Run (Single-Instance Serverless Container)

Because HexScript keeps authoritative match state in JVM memory (`RoomManager` + `RoomBroadcaster`), Cloud Run deployments **must** pin `maxScale: "1"` (`--max-instances=1`) so all REST and STOMP WebSocket traffic lands on the same container instance.

A ready-to-apply Knative template is provided at [cloudrun-service.yaml](../deploy/cloudrun-service.yaml):

1. Build and push the server image from `apps/server/Dockerfile` to Artifact Registry (`IMAGE_URL`).
2. Update `image` (pinning an immutable `@sha256:DIGEST` built from `apps/server/Dockerfile`), `CORS_ALLOWED_ORIGINS` (`https://your-app.vercel.app`), and `serviceAccountName` (`hexscript-runner@PROJECT_ID.iam.gserviceaccount.com` — a dedicated least-privilege service account with zero project-wide roles) in `deploy/cloudrun-service.yaml`.
3. Deploy and grant public unauthenticated invocation for browser clients:
   ```bash
   gcloud run services replace deploy/cloudrun-service.yaml --region=asia-southeast1
   gcloud run services add-iam-policy-binding hexscript-server \
     --region=asia-southeast1 \
     --member="allUsers" \
     --role="roles/run.invoker"
   ```
4. Key single-instance resilience settings:
   - `autoscaling.knative.dev/maxScale: "1"` and `minScale: "0"` (scales to zero when idle; on-demand `TurnScheduler` stops its tick loop when `0` rooms exist).
   - `timeoutSeconds: 3600` (keeps STOMP WebSockets alive up to 60 minutes per request).
   - **Presence & Eviction Environment Variables:**
     - `HEXSCRIPT_PLAYER_DISCONNECT_GRACE_MS` (default `60000`): 60s countdown before a disconnected player forfeits (`GAME_OVER`, allowing the remaining player to **Continue vs Bot**).
     - `HEXSCRIPT_SPECTATOR_GRACE_MS` (default `10000`): 10s silent grace on unexpected spectator WebSocket drop (explicit `DELETE /api/rooms/{roomId}/spectate` removes immediately).
     - `HEXSCRIPT_ABANDONED_ROOM_GRACE_MS` (default `60000`): 60s countdown before an abandoned room (all human seats disconnected) is evicted.
     - `HEXSCRIPT_RATE_LIMIT_ENABLED` (default `true`): enables per-IP token-bucket protection (`RateLimitFilter`) on room creation, listing, `GET /api/rooms/{roomId}`, `quick-play`, `join`, `bot-fill`, `continue-bot`, `spectate` / `DELETE /spectate`, `rematch`, `resign`, `replay`, `delete`, WebSocket handshake (`/ws`), and script validation endpoints (plus per-seat STOMP rate limits on `/plan`, `/sync`, `/playback*`, `/turn/execute`, `/emote`, and `/resign`).
     - `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS` (default `false`): when set to `true` behind a trusted reverse proxy (Render, Cloud Run, Nginx; automatically enabled in `render.yaml` and `cloudrun-service.yaml`), trusts rightmost non-internal `X-Forwarded-For` headers only when `remoteAddr` is a private/loopback/CGNAT proxy address. Leave `false` for direct exposure.

---

## 5. Optional: Full-Stack Docker Compose (Local / VPS)

To run both containers together on any machine with Docker Engine and Docker Compose v2:

```bash
docker compose up --build -d
```

- Web UI: `http://localhost:3000`
- Backend REST & Health: `http://localhost:8080/api/health`
- WebSocket endpoint: `ws://localhost:8080/ws`

For a custom host or domain behind a reverse proxy, supply the build-time frontend URLs, runtime CORS origin, and reverse-proxy header trust:

> **Security Warning:** `docker-compose.yml` binds host ports to `127.0.0.1` by default (`${HEXSCRIPT_BIND_HOST:-127.0.0.1}`). When setting `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS=true`, **never** expose `:8080` on `0.0.0.0` (the Docker bridge gateway `172.x.x.1` is classified as an internal proxy, so direct external access to `:8080` would let callers spoof `X-Forwarded-For`). Keep `:8080` bound to `127.0.0.1` or an internal Docker network behind Nginx/Caddy.

> **GHCR Prebuilt `hexscript-web` Image Note:** Prebuilt images published to `ghcr.io/panyapat-wongdee/hexscript-web:<version>` are compiled with default `localhost:8080` / `localhost:3000` build args because Next.js inlines `NEXT_PUBLIC_*` and CSP `connect-src` at build time. For any public domain on Docker/VPS, **build `apps/web` from source** with `--build-arg NEXT_PUBLIC_*` (via `docker compose up --build -d` below) or host `apps/web` on Vercel. (`ghcr.io/panyapat-wongdee/hexscript-server:<version>` is 100% runtime-configurable via environment variables.)

```bash
NEXT_PUBLIC_API_URL=https://api.example.com \
NEXT_PUBLIC_WS_URL=wss://api.example.com/ws \
NEXT_PUBLIC_SITE_URL=https://play.example.com \
CORS_ALLOWED_ORIGINS=https://play.example.com \
HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS=true \
docker compose up --build -d
```

### VPS Reverse Proxy (Nginx & Caddy WebSocket Config)

Always terminate TLS at Nginx or Caddy in front of `127.0.0.1:3000` and `127.0.0.1:8080`, set `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS=true`, and configure WebSocket upgrade + long read timeouts for `/ws` (Nginx's default `60s` `proxy_read_timeout` will otherwise drop idle STOMP sessions):

**Nginx (`api.example.com`):**

```nginx
server {
    listen 443 ssl http2;
    server_name api.example.com;

    location /ws {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

**Caddy (`Caddyfile` — automatic HTTPS + native WebSocket support):**

```caddyfile
play.example.com {
    reverse_proxy 127.0.0.1:3000
}

api.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

---

## 6. Backend Environment Variables Reference (`apps/server/.env.example`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8080` | HTTP/WebSocket bind port (`server.port`) |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:3000` | Comma-separated allowed origins/patterns for `/api/**` and `/ws` |
| `HEXSCRIPT_MAX_ROOMS` | `5` | Hard cap on concurrent in-memory match rooms |
| `HEXSCRIPT_IDLE_TTL_MS` | `600000` | Idle room eviction TTL (10 minutes) |
| `HEXSCRIPT_FINISHED_TTL_MS` | `60000` | Post-`GAME_OVER` room eviction TTL (1 minute) |
| `HEXSCRIPT_PLAYER_DISCONNECT_GRACE_MS` | `60000` | Disconnect grace before forfeit in 2P matches |
| `HEXSCRIPT_SPECTATOR_GRACE_MS` | `10000` | Silent grace before purging disconnected spectators |
| `HEXSCRIPT_ABANDONED_ROOM_GRACE_MS` | `60000` | Grace before evicting rooms where all humans disconnected |
| `HEXSCRIPT_RATE_LIMIT_ENABLED` | `true` | Enables per-IP HTTP rate limiting (`RateLimitFilter`) |
| `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS` | `false` | Set `true` behind trusted reverse proxies (Render, Cloud Run, Railway, Fly.io, Nginx) |
| `HEXSCRIPT_CLIENT_IP_HEADER` | *(empty)* | Optional trusted single-client IP header when behind a proxy+CDN (e.g. `True-Client-IP` on Render/Cloudflare) |
| `HEXSCRIPT_MAX_REQUEST_BODY_BYTES` | `262144` | Maximum REST JSON request body size (`256 KiB`; returns `413 PAYLOAD_TOO_LARGE`) |
| `HEXSCRIPT_SHUTDOWN_FLUSH_DELAY_MS` | `250` | Delay (ms) after broadcasting `503 SERVER_RESTARTING` before broker/Tomcat teardown |
| `HEXSCRIPT_WS_TIME_TO_FIRST_MESSAGE_MS` | `5000` | Maximum time (ms) a newly opened WebSocket may stay open before sending STOMP `CONNECT` |
| `HEXSCRIPT_WS_MAX_SESSION_IDLE_TIMEOUT_MS` | `60000` | Maximum idle WebSocket timeout (ms) before server closes an inactive connection |
| `HEXSCRIPT_WS_MAX_CONNECTIONS_PER_IP` | `8` | Maximum concurrent WebSocket connections allowed per client IP |
| `HEXSCRIPT_LOG_FORMAT` | *(empty)* | Structured log format (empty for plain console text, or `ecs` / `gelf` / `logstash` for Cloud Run JSON logs) |
| `JAVA_OPTS` | See Dockerfile | JVM heap/GC/stack tuning (`-XX:+ExitOnOutOfMemoryError -Xss256k`) |

To inspect logs or tear down the stack:

```bash
docker compose logs -f
docker compose down -v
```
