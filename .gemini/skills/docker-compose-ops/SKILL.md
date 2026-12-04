---
name: docker-compose-ops
description: Use when authoring, running, or verifying compose.yaml, Dockerfiles, nginx.conf, and .env.example; enforces hust-power project scoping, standard ports with internal db expose, JVM ergonomics, Nginx security/cache hardening, non-root runtime, and demo seed readiness.
---

# Docker Compose Operations Workflow

## 1. Specification, Pinning & Standard Ports

- Verify `compose.yaml` has top-level `name: hust-power` and **no** top-level `version:` key.
- Verify every image tag in `compose.yaml` and `Dockerfile`s is pinned to an explicit non-`latest` version matching `docs/TECH_STACK_DECISIONS.md`.
- **Standard Default Ports & Production DB Isolation**: Confirm `.env.example` (and `.env` via `docker compose config` without ever printing `.env` secrets) uses standard default ports (`POSTGRES_PORT=5432`, `BACKEND_PORT=8080`, `BACKEND_DEV_PORT=8081`, `FRONTEND_PORT=3000`, `FRONTEND_DEV_PORT=5173`, `AI_SERVICE_PORT=8000`, `AI_SERVICE_DEV_PORT=8001`). Local `compose.yaml` publishes `${POSTGRES_PORT:-5432}:5432` on `db`, while `compose.prod.yaml` resets `ports: !reset []` + `expose: ["5432"]` so VPS DB ports remain unexposed; internal container ports remain standard (`5432`, `8080`, `8000`, `80`, `5173`).

## 2. JVM Container Ergonomics & Nginx Hardening

- **Backend Runtime (`backend/Dockerfile`)**: Run as non-root `USER`; configure container-aware JVM ergonomics (`-XX:MaxRAMPercentage=75.0`, `-XX:+UseG1GC`) with `JAVA_TOOL_OPTIONS` support—never apply artificial CPU/memory throttling.
- **Nginx Hardening (`frontend/nginx.conf`)**:
  - Enable `gzip on` for JS, CSS, JSON, SVG, and WOFF2 fonts.
  - Set `Cache-Control: public, max-age=31536000, immutable` for `/assets/*` and `Cache-Control: no-cache` for `/index.html`.
  - Set OWASP headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and `Content-Security-Policy` compatible with `'self'` scripts/fonts, `data:`/`blob:` SVG/WebGL canvas, and same-origin `/api/`), plus `client_max_body_size` and reverse-proxy headers for `/api/`.

## 3. Build, Health & Demo Readiness Verification

- Validate merged syntax cleanly: `docker compose config` (zero deprecation warnings).
- Start full stack from clean state: `docker compose up -d --build --wait`.
- Verify `docker compose ps` reports `healthy` on `db`, `backend`, `ai-service`, and `frontend`, and verify non-root `USER` (`docker compose exec -T backend id`, `docker compose exec -T ai-service id`, `docker compose exec -T frontend id` with `uid != 0`).
- Verify one-command demo readiness: Flyway auto-seeds `D9`, `TC`, `D4`, `TQB`, shifts, desks, and 100W counters immediately on boot (probe `/api/health`, `/api/v1/topology/buildings`, `/api/v1/counters`, `/api/v1/ai/health`, and `http://localhost:3000`).

## 4. Persistence & Clean Teardown Proof

- Test persistence across `docker compose down` -> `docker compose up -d --wait` via `hust_power_pgdata`.
- Test clean wipe with `docker compose --profile dev down -v` and verify `docker ps -a --filter "name=hust-power"` and `docker volume ls --filter "name=hust_power"` are empty.
- Never run `docker system prune` or touch non-`hust-power` containers/volumes.
