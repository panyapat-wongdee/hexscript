# Security Policy

## Supported Versions

Security updates are applied to the latest commit on `main` and the most recent tagged container release (`v*`).

| Version | Supported |
| --- | --- |
| `main` / latest `v*` tag | Yes |
| Older tags / snapshots | No |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for suspected security vulnerabilities (including WebSocket/STOMP authorization bypasses, Fog-of-War data leaks, DoS/resource-exhaustion bugs, or container/dependency CVEs).

Instead, report vulnerabilities privately via **[GitHub Security Advisories](https://github.com/panyapat-wongdee/hexscript/security/advisories/new)** (**Security → Advisories → Report a vulnerability** in this repository).

Please include:
1. A clear description of the issue and affected component (`apps/server`, `apps/web`, or deployment config).
2. Minimal reproduction steps or proof-of-concept request/script.
3. Expected vs. actual behavior and potential impact.

### Response Expectations
- **Acknowledgement:** Within 72 hours.
- **Triage & Fix Plan:** Within 7 days for confirmed High/Critical issues.
- **Disclosure:** Coordinated disclosure after a fix is merged and verified in CI.

## Security Architecture Highlights
- Per-seat cryptographic `X-Seat-Token` authentication and Fog-of-War projection isolation.
- Bounded HTTP request bodies (`256 KiB`), per-IP HTTP/WS rate limits, per-IP WebSocket connection caps, and STOMP frame/subscription limits.
- Non-root, read-only container runtime with SHA-pinned base images, Gradle/npm lockfiles, Trivy CVE gates, and CodeQL SAST.
