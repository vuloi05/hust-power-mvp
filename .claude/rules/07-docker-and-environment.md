# Rule 07 — Docker and Environment

## Compose Specification & Standard Ports (`[EXISTS]` / `[TARGET]`)

- Keep root `compose.yaml` aligned with the Compose Specification: top-level `name: hust-power` and **omit** the deprecated `version:` key.
- Define services `db` (PostgreSQL), `backend` (Spring Boot), `ai-service` (Python FastAPI), and `frontend` (React/Nginx + `dev` profile services `backend-dev`, `frontend-dev`, and `ai-service-dev`).
- Pin every base image in `compose.yaml` and `Dockerfile`s to an explicit versioned non-`latest` tag matching `docs/TECH_STACK_DECISIONS.md` (e.g., `postgres:18.7-alpine3.24`, `eclipse-temurin:25.0.5.1_2-jre-alpine-3.24`, `python:3.12.16-slim-bookworm`, `node:26.13.1-alpine3.24`, `nginx:1.30.8-alpine3.24`).
- **Standard Default Ports & Production DB Isolation (User Override)**: `.env.example` and `.env` MUST use standard default ports (`POSTGRES_PORT=5432`, `BACKEND_PORT=8080`, `BACKEND_DEV_PORT=8081`, `FRONTEND_PORT=3000`, `FRONTEND_DEV_PORT=5173`, `AI_SERVICE_PORT=8000`, `AI_SERVICE_DEV_PORT=8001`). Local `compose.yaml` publishes `${POSTGRES_PORT:-5432}:5432` on `db` for direct localhost inspection, while `compose.prod.yaml` applies `ports: !reset []` + `expose: ["5432"]` so VPS DB ports remain unexposed; internal container ports stay standard (`5432`, `8080`, `8000`, `80`, `5173`).

## Reliability, Non-Root Runtime & Performance Ergonomics

- Attach `healthcheck` to every service (`db` via `pg_isready`, `backend` via `/actuator/health`, `ai-service` via `/api/v1/ai/health`, `frontend` via HTTP probe) and wire `depends_on` with `condition: service_healthy`.
- Store PostgreSQL data in named volume `hust_power_pgdata` on bridge network `hust-power-net`.
- Use multi-stage `Dockerfile`s with `.dockerignore`, cached dependency layers, and non-root `USER` directives.
- **JVM Container Ergonomics (`[TARGET]`)**: Configure container-aware JVM memory/GC flags (`-XX:MaxRAMPercentage=75.0`, `-XX:+UseG1GC`) without artificial CPU/memory throttling so demo and load runs remain fast.
- **One-Command Demo Readiness (`[TARGET]`)**: `docker compose up -d --build --wait` must automatically execute Flyway schema + HUST demo seed (`V1`, `V2`) so all buildings, shifts, desks, and 100W counters are immediately usable without manual seed scripts.

## Nginx Hardening & Docker Hygiene (`[TARGET]`)

- Configure `frontend/nginx.conf` with `gzip on`, `Cache-Control: public, max-age=31536000, immutable` on `/assets/*`, `Cache-Control: no-cache` on `/index.html`, bounded `client_max_body_size`, proxy headers for `/api/*`, and OWASP HTTP security headers.
- Commit `.env.example` with non-secret defaults; keep `.env` git-ignored. Scope all commands to `hust-power`; never run `docker system prune` or affect unrelated host containers; verify persistence (`down` -> `up`) and clean wipe (`down -v`).
