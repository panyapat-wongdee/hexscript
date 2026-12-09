# HexScript Operational Runbook

This runbook covers day-2 operations, incident triage, and rollback procedures for the **HexScript** single-instance backend (`apps/server`) and frontend (`apps/web`).

---

## Operational Limits Quick-Reference

| Limit / Policy | Default | Env Var / Property |
| --- | --- | --- |
| Concurrent active rooms | `3` | `HEXSCRIPT_MAX_ROOMS` |
| Max REST request body | `256 KiB` (`262144` bytes) | `HEXSCRIPT_MAX_REQUEST_BODY_BYTES` |
| Max WebSocket connections per IP | `8` | `HEXSCRIPT_WS_MAX_CONNECTIONS_PER_IP` |
| WebSocket idle / first-message timeout | `60s` / `5s` | `HEXSCRIPT_WS_MAX_SESSION_IDLE_TIMEOUT_MS` / `HEXSCRIPT_WS_TIME_TO_FIRST_MESSAGE_MS` |
| Finished / Idle room eviction TTL | `1 min` / `10 min` | `HEXSCRIPT_FINISHED_TTL_MS` / `HEXSCRIPT_IDLE_TTL_MS` |
| Player disconnect / Abandoned room grace | `60s` / `60s` | `HEXSCRIPT_PLAYER_DISCONNECT_GRACE_MS` / `HEXSCRIPT_ABANDONED_ROOM_GRACE_MS` |
| STOMP per-seat rate limits (10s window) | `/plan` `15`, `/sync` `10`, `/playback*` `30`, `/turn/execute` `20`, `/emote` `10`, `/resign` `5` | Built into `RoomWebSocketController` |

---

## 1. Health & Readiness Endpoints

| Endpoint | Purpose | Healthy | Draining / Unhealthy |
| --- | --- | --- | --- |
| `GET /api/health` | Backward-compatible liveness/readiness probe | `200` (`status: UP`) | `503` (`status: SHUTTING_DOWN`) |
| `GET /api/health/live` | Process liveness probe | `200` (`status: UP`) | Process unreachable |
| `GET /api/health/ready` | Readiness & operational metrics snapshot | `200` (`status: UP`) | `503` (`status: SHUTTING_DOWN`) |

Every HTTP response includes an `X-Request-Id` header echoed from the SLF4J MDC (`requestId`) for log correlation.

---

## 2. Common Incident Playbooks

### A. Out-Of-Memory (OOM) Crash / Restart Loop
- **Symptoms:** Container exits with code `137` or JVM logs `Terminating due to java.lang.OutOfMemoryError` (`-XX:+ExitOnOutOfMemoryError`).
- **Triage:**
  1. Check `activeRooms` and WS connection metrics in recent logs (`HEXSCRIPT_LOG_FORMAT=ecs` on Cloud Run / Render).
  2. Verify `HEXSCRIPT_MAX_ROOMS` (default `3`), `JAVA_OPTS` (`-XX:MaxRAMPercentage=65.0` or `-Xmx512m`), and container memory limit (`512m` Docker/Render, `1Gi` Cloud Run).
- **Mitigation:**
  - Lower `HEXSCRIPT_MAX_ROOMS` temporarily or raise container memory limit.
  - On Docker Compose VPS, `restart: unless-stopped` brings the JVM back automatically; inspect `docker compose logs --tail=200 server`.

### B. Room Capacity Exhaustion (`409 ROOM_CAPACITY_REACHED`)
- **Symptoms:** Users cannot create rooms; `/api/rooms` shows `activeCount == maxRooms` (default `3`).
- **Triage:**
  1. Inspect `GET /api/rooms` for `phase`, `lastActivityEpochMs`, and `evictionDeadlineEpochMs`.
  2. Confirm `TurnScheduler` eviction TTLs (`HEXSCRIPT_IDLE_TTL_MS=600000`, `HEXSCRIPT_FINISHED_TTL_MS=60000`, `HEXSCRIPT_ABANDONED_ROOM_GRACE_MS=60000`).
- **Mitigation:**
  - Idle/abandoned rooms self-evict automatically. If legitimate traffic exceeds 3 concurrent rooms, increase `HEXSCRIPT_MAX_ROOMS` alongside container RAM (budget ~50–80 MB headroom per active 30×30 room).

### C. WebSocket Connection Flood / HTTP Rate-Limit Spike (`429 TOO_MANY_REQUESTS`)
- **Symptoms:** Elevated `429` responses or `HTTP rate limit exceeded` / WS per-IP cap warnings in logs.
- **Triage:**
  1. Verify `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS=true` **only** behind a trusted reverse proxy (Render, Cloud Run, Nginx). If all users share one IP, check whether the proxy's `X-Forwarded-For` header is being ignored or if `:8080` is exposed directly.
  2. Check `Retry-After` response headers and per-IP WebSocket connection cap (`hexscript.ws.max-connections-per-ip`, default `8`).
- **Mitigation:**
  - Enforce edge WAF/rate limits at Cloud Armor / Cloudflare / Nginx in front of the backend.
  - Never expose `:8080` on `0.0.0.0` when `HEXSCRIPT_RATE_LIMIT_TRUST_FORWARDED_HEADERS=true`.

### D. Graceful Shutdown & Planned Maintenance
- **Behavior:** On `SIGTERM`, `ServerShutdownNotifier` runs ahead of Tomcat graceful shutdown:
  1. Flips `/api/health` and `/api/health/ready` to `503 SHUTTING_DOWN` and rejects new room creation, joins, spectates, and rematches.
  2. Broadcasts `503 SERVER_RESTARTING` over `/user/queue/errors` and waits `hexscript.shutdown.flush-delay-ms` (default `250ms`) before Tomcat/STOMP broker teardown.
- **Note:** Active in-memory matches cannot survive a restart. Schedule deploys during low activity when `activeRooms == 0`.

---

## 3. Rollback Procedures

### Google Cloud Run
```bash
# List recent revisions
gcloud run revisions list --service=hexscript-server --region=asia-southeast1

# Route 100% of traffic back to a known-good revision
gcloud run services update-traffic hexscript-server \
  --region=asia-southeast1 \
  --to-revisions=<PREVIOUS_REVISION>=100
```

### Render
1. Open the `hexscript-server` service in the Render Dashboard → **Events / Deploys**.
2. Click **Rollback to this deploy** on the last healthy deployment.

### Docker Compose (VPS)
```bash
# Check out previous release tag and rebuild/restart
git checkout <previous-tag>
docker compose up --build -d
docker compose ps
```

### Vercel (`apps/web`)
1. Open the Vercel project → **Deployments**.
2. Select the previous production deployment → **Instant Rollback**.
