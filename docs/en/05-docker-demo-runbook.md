<!-- cspell:words onnx -->
# 05 — Docker Compose Stack, Production VPS & Demo Runbook (`docs/en/05-docker-demo-runbook.md`)

**Navigation**: [README](../../README.md) | [01. Product Spec](01-product-specification.md) | [02. Architecture & Backend](02-architecture-and-backend.md) | [03. API & Database](03-api-and-database.md) | [04. Frontend 3D & Design](04-frontend-3d-and-design.md) | **05. Docker & Demo Runbook**

---

## 1. Pinned Compose Stack (`compose.yaml`, `name: hust-power`)

**Hust Power** uses the modern Docker Compose Specification in `D:\GitHub\hust-power-mvp` with fixed project name `hust-power` (omitting deprecated `version:`) so every container, bridge network (`hust-power-net`), and volume (`hust_power_pgdata`, `hust_power_m2_cache`) stays strictly isolated from unrelated host projects. Internal code-level identifiers (`vn.edu.hust.powerlink`, `powerlink-backend`, `powerLinkEnabled`, `--pl-*`) remain stable while all Docker, database (`hust_power`), cookie (`HUST_POWER_SESSION`, `HUST_POWER_REFRESH`), and environment identifiers (`HUST_POWER_*`) are unified under `hust-power`.

### Pinned Base Images & Verified Digests (`[EXISTS]`)

| Service / Stage | Base Image & Tag | Docker Hub Index SHA256 Digest | Runtime User |
| --- | --- | --- | --- |
| `db` | `postgres:18.7-alpine3.24` | `sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71` | `postgres` (SCRAM-SHA-256) |
| `backend` (build) | `maven:3.10.2-eclipse-temurin-25-alpine` | `sha256:6b11edc062a0d1e745276f1dc1b62074f9216d3bf26d9588671cd04771c2a41b` | build stage |
| `backend` (run) | `eclipse-temurin:25.0.5.1_2-jre-alpine-3.24` | `sha256:69c2a26e9894016e274c880fa542956d005b3755f84db765145185e87405bd89` | `appuser:appgroup` (non-root) |
| `ai-service` (run) | `python:3.12.16-slim-bookworm` | `sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64` | `appuser:appgroup` (non-root) |
| `frontend` (build) | `node:26.13.1-alpine3.24` | `sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5` | build stage |
| `frontend` (run) | `nginx:1.30.8-alpine3.24` | `sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3` | `nginx` (non-root, `cap_net_bind_service=+ep`) |
| `tls-proxy` (`prod`) | `nginx:1.30.8-alpine3.24` | `sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3` | `nginx` (`compose.prod.yaml`) |
| `frontend-dev` (`dev`) | `node:26.13.1-alpine3.24` | `sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5` | dev container |
| `backend-dev` (`dev`) | `maven:3.10.2-eclipse-temurin-25-alpine` | `sha256:6b11edc062a0d1e745276f1dc1b62074f9216d3bf26d9588671cd04771c2a41b` | dev container |
| `ai-service-dev` (`dev`) | `python:3.12.16-slim-bookworm` | `sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64` | dev container |

### 1.1 Local Compose vs Production VPS Topology Diagram

```mermaid
flowchart TB
  subgraph Local["Local Compose - compose.yaml (127.0.0.1 only)"]
    LH["Loopback Ports - 127.0.0.1:3000 / :8080 / :8000 / :5432"]
    LDev["Dev Profile - 127.0.0.1:5173 / :8081 / :8001"]
  end

  subgraph Prod["Production VPS - compose.prod.yaml"]
    Internet["Public HTTPS :443 / HTTP :80 - hustpower.id.vn"] --> TLS["tls-proxy nginx 1.30.8 + Certbot ACME"]
  end

  subgraph Net["Docker Bridge hust-power-net - ports !reset on Prod"]
    FE["frontend nginx :80 - Static + /api & /api/v1/ai"]
    BE["backend Spring Boot :8080"]
    AI["ai-service FastAPI :8000 - minimal x-ai-environment"]
    DB[("db PostgreSQL 18.7 :5432 - expose only in Prod")]
    Vol[("hust_power_pgdata + backup-db.sh / restore-db.sh")]
  end

  LH --> FE
  LH --> BE
  LH --> AI
  LH --> DB
  TLS -->|"/"| FE
  TLS -->|"/api/ & /actuator/health"| BE
  TLS -->|"/api/v1/ai/* SSE"| AI
  FE --> BE
  FE --> AI
  BE --> DB
  AI --> DB
  DB --- Vol
```

---

## 2. Environment Configuration & Standard Default Ports (`.env.example`)

### Standard Local Port Mapping & DB Isolation

Internal and host ports match standard development defaults (`5432`, `3000`, `8080`, `8000`, `5173`) locally in `compose.yaml`, while `compose.prod.yaml` resets `ports: !reset []` + `expose: ["5432"]` on `db` for VPS security:

| Env Variable | Default Value (`.env.example`) | Container Target | Purpose |
| --- | --- | --- | --- |
| `POSTGRES_PORT` | `5432` | `5432` | PostgreSQL `18.7` (`hust_power`, `ports: !reset []` in `compose.prod.yaml`) |
| `BACKEND_PORT` | `8080` | `8080` | Spring Boot runtime (`ports: !reset []` in `compose.prod.yaml`) |
| `BACKEND_DEV_PORT` | `8081` | `8080` | Maven `spring-boot:run` (`--profile dev`) |
| `AI_SERVICE_PORT` | `8000` | `8000` | Python FastAPI `ai-service` (`ports: !reset []` in `compose.prod.yaml`) |
| `AI_SERVICE_DEV_PORT` | `8001` | `8000` | Uvicorn `--reload` AI dev loop (`--profile dev`) |
| `FRONTEND_PORT` | `3000` | `80` | Nginx static SPA + `/api` & `/api/v1/ai` proxy (`ports: !reset []` in `prod`) |
| `FRONTEND_DEV_PORT` | `5173` | `5173` | Vite HMR dev server (`--profile dev`) |

> **Secret Hygiene**: `.env` is strictly git-ignored; never open, print, echo, or commit `.env`, `*.pem`, or `*.key`. Copy `.env.example` to `.env` (`cp .env.example .env`) and populate CSPRNG secrets locally before starting Docker.

### Complete `.env.example` Reference (`65` Base Variables + Dynamic AI Key Discovery)

| Variable | Local Default (`.env.example`) | Production VPS Recommendation (`compose.prod.yaml`) | Purpose |
| --- | --- | --- | --- |
| `POSTGRES_DB` | `hust_power` | `hust_power` | PostgreSQL database name |
| `POSTGRES_USER` | `hust_power` | `hust_power` | PostgreSQL SCRAM-SHA-256 role |
| `POSTGRES_PASSWORD` | `change_me_local_dev_only` | Strong CSPRNG (`openssl rand -hex 32`) | Required DB password |
| `POSTGRES_PORT` | `5432` | Internal only (`ports: !reset []`) | Host PostgreSQL port (`5432:5432` locally) |
| `BACKEND_PORT` | `8080` | Internal only (`ports: !reset []`) | Host backend HTTP port |
| `BACKEND_DEV_PORT` | `8081` | Unused in `prod` | Host `backend-dev` port |
| `SPRING_PROFILES_ACTIVE` | `docker` | `prod` (forced by `compose.prod.yaml`) | Active Spring Boot profile |
| `FRONTEND_PORT` | `3000` | Internal only (`ports: !reset []`) | Host Nginx HTTP port |
| `FRONTEND_DEV_PORT` | `5173` | Unused in `prod` | Host Vite HMR port |
| `HUST_POWER_PUBLIC_URL` | `http://localhost:3000` | `https://<your-domain>` | Canonical public origin |
| `HUST_POWER_CORS_ALLOWED_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173,https://hustpower.id.vn` | `https://<your-domain>` | Comma-separated CORS origins |
| `HUST_POWER_FORWARDED_STRATEGY` | `web-server` | `web-server` | Spring forwarded header handling |
| `HUST_POWER_INTERNAL_PROXIES` | RFC 1918 + `127.0.0.1` regex | Docker bridge / trusted proxy regex | Tomcat `RemoteIpValve` proxies |
| `HUST_POWER_AUTH_SECRET` | *(empty -> backend uses ephemeral `SecureRandom`, `/admin/ai` & AI chat unavailable)* | Required `>= 32` chars CSPRNG (required for `/admin/ai` & AI chat) | Shared HS256 JWT HMAC key (`backend` + `ai-service`) |
| `HUST_POWER_JWT_ISSUER` | `hust-power` | `hust-power` | RFC 7519 `iss` claim |
| `HUST_POWER_JWT_ACCESS_TTL_MINUTES` | `15` | `15` | Access JWT & `HUST_POWER_SESSION` TTL |
| `HUST_POWER_JWT_REFRESH_TTL_DAYS` | `7` | `7` | Refresh JWT & `HUST_POWER_REFRESH` TTL |
| `HUST_POWER_COOKIE_SECURE` | `auto` | `true` (forced in `compose.prod.yaml`) | Cookie `Secure` attribute |
| `HUST_POWER_COOKIE_SAME_SITE` | `Lax` | `Lax` | Cookie `SameSite` policy |
| `HUST_POWER_ALLOWED_EMAIL_DOMAINS` | `sis.hust.edu.vn` | `sis.hust.edu.vn` (or `sis.hust.edu.vn,hust.edu.vn`) | Comma-separated allowed HUST email domains |
| `HUST_POWER_EMAIL_VERIFICATION_TTL_HOURS` | `24` | `24` | Email verification token/link TTL in hours |
| `HUST_POWER_STUDENT_PASSWORD` | *(empty -> locked `!BOOTSTRAP_PENDING!`)* | Ignored when `demoSeedAuthEnabled=false` | Hydrates pending seeded student accounts once when `demoSeedAuthEnabled=true` |
| `HUST_POWER_STAFF_PASSWORD` | *(empty -> locked `!BOOTSTRAP_PENDING!`)* | Strong password if staff seed enabled | Hydrates pending seeded counter staff accounts once |
| `HUST_POWER_ADMIN_PASSWORD` | *(empty -> locked `!BOOTSTRAP_PENDING!`)* | **Required** strong password in `prod` if pending | Hydrates `admin_hust` once when pending |
| `HUST_POWER_DEMO_SEED_AUTH_ENABLED` | `false` | `false` (forced in `compose.prod.yaml`) | Opt-in switch for demo seed logins |
| `HUST_POWER_SCHEDULER_ENABLED` | `true` | `true` | Enables hold/shift/overdue sweepers |
| `HUST_POWER_RATE_LIMIT_ENABLED` | `true` | `true` | Enables Bucket4j `429` rate limits |
| `HUST_POWER_MAX_RESTOCK_DELTA` | `50` | `50` (bounded `1..500`) | Max batteries/cords added per staff restock |
| `HUST_POWER_MAX_LOAN_DURATION_MINUTES` | `120` | `120` (bounded `60..480`) | Default max student loan duration before `/admin` override |
| `HUST_POWER_LOAN_EXTENSION_WINDOW_MINUTES` | `5` | `5` | Pre-expiry window (minutes remaining) allowing `+30m`/`+60m` extension |
| `HUST_POWER_LOAN_REMINDER_MINUTES` | `5` | `5` | Minutes before `dueAt` when urgent reminder surfaces |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | *(empty in `.env.example`)* | Cloudinary account credentials (`backend` only) | Enables cloud WebP/JPEG avatar upload in `/profile` (falls back when unset) |
| `HUST_POWER_CLOUDINARY_FOLDER` | *(empty -> `powerlink/<envTag>/avatars`)* | Optional override (e.g. `powerlink/prod/avatars`) | Target folder inside Cloudinary for uploaded student/staff avatars |
| `HUST_POWER_MAIL_MODE` | `disabled` | `smtp` (via `HUST_POWER_PROD_MAIL_MODE`; `sandbox` blocked in `prod`) | Password reset mail delivery mode (`disabled \| sandbox \| smtp`) |
| `HUST_POWER_SMTP_HOST` | *(empty)* | SMTP relay host | Outbound SMTP host for JDK 25 `JdkSmtpMailSender` |
| `HUST_POWER_SMTP_PORT` | `587` | `587` (`STARTTLS`) or `465` (implicit TLS) | Outbound SMTP port (`1..65535`) |
| `HUST_POWER_SMTP_USERNAME` | *(empty)* | SMTP account username | SMTP `AUTH PLAIN` / `AUTH LOGIN` username |
| `HUST_POWER_SMTP_PASSWORD` | *(empty)* | SMTP app password / secret | SMTP authentication password |
| `HUST_POWER_SMTP_FROM` | `no-reply@hustpower.id.vn` | Verified sender address | `From` header address for reset emails |
| `HUST_POWER_SMTP_STARTTLS` | `true` | `true` (port `587`) | Require mandatory `STARTTLS` upgrade |
| `HUST_POWER_SMTP_TLS` | `false` | `false` (`true` for implicit TLS `465`) | Enable implicit TLS socket transport |
| `HUST_POWER_DOMAIN` | `hustpower.id.vn` | `hustpower.id.vn` | Canonical VPS domain for `compose.prod.yaml` & `vps-tls.conf` |
| `HUST_POWER_PROD_PUBLIC_URL` | `https://hustpower.id.vn` | `https://hustpower.id.vn` | Production public URL override in `compose.prod.yaml` |
| `HUST_POWER_PROD_CORS_ALLOWED_ORIGINS` | `https://hustpower.id.vn,https://www.hustpower.id.vn` | `https://hustpower.id.vn,https://www.hustpower.id.vn` | Production CORS origin list override |
| `AI_SERVICE_PORT` / `AI_SERVICE_DEV_PORT` | `8000` / `8001` | Internal only (`ports: !reset []`) | Host ports for `ai-service` and `ai-service-dev` |
| `GROQ_MODEL` / `GROQ_MODEL_FALLBACK` | `openai/gpt-oss-120b` / `qwen/qwen3.8-27b` | Same or tuned in `/admin/ai` | Primary & fallback Groq models |
| `ORCAROUTER_MODEL` / `OPENROUTER_MODEL` (+ `_FALLBACK`) | `deepseek/deepseek-v4-flash-free` (`tencent/hy4-preview-free`) / `nvidia/nemotron-3-ultra-550b-a55b:free` | Same or tuned in `/admin/ai` | Primary & fallback OrcaRouter / OpenRouter models |
| `ORCAROUTER_API_URL` / `OPENROUTER_API_URL` | `https://api.orcarouter.ai/v1/chat/completions` / `https://openrouter.ai/api/v1/chat/completions` | Same | OrcaRouter & OpenRouter chat completions endpoints |
| `GROQ_REASONING_EFFORT_DEFAULT` | `medium` | `low \| medium \| high` | Default Groq reasoning effort |
| `GROQ_API_KEY`, `GROQ_API_KEYS`, `OPENROUTER_API_KEY`, `OPENROUTER_API_KEYS`, `ORCAROUTER_API_KEY`, `ORCAROUTER_API_KEYS` | *(empty in `.env.example`)* | Real secret keys in `.env` (single key or comma-separated list in `*_API_KEYS`) | Explicit multi-provider AI key pool forwarded cleanly to `ai-service` (without exposing `SMTP_*`/`*_PASSWORD` via `env_file`) |

### Additional VPS Production & Runtime Variables (`8` Overrides)

| Variable | Default | Purpose |
| --- | --- | --- |
| `HUST_POWER_PROD_MAIL_MODE` | `smtp` | Sets `HUST_POWER_MAIL_MODE` inside `compose.prod.yaml` (`smtp` or `disabled`; `sandbox` blocked in `prod`) |
| `HUST_POWER_SMTP_CONNECT_TIMEOUT_MS` | `5000` | Socket connect timeout in ms (capped at `30000`) |
| `HUST_POWER_SMTP_READ_TIMEOUT_MS` | `10000` | Socket read timeout in ms (capped at `60000`) |
| `HUST_POWER_TLS_HTTP_PORT` | `80` | Host HTTP port bound by `tls-proxy` in `compose.prod.yaml` |
| `HUST_POWER_TLS_HTTPS_PORT` | `443` | Host HTTPS port bound by `tls-proxy` in `compose.prod.yaml` |
| `HUST_POWER_TLS_CERT_DIR` | `./infra/nginx/certs` | Host path containing `fullchain.pem` & `privkey.pem` (e.g. `/etc/letsencrypt/live/<domain>`) |
| `HUST_POWER_ACME_WEBROOT` | `./infra/nginx/certbot` | Host webroot served at `/.well-known/acme-challenge/` for Certbot HTTP-01 renewal |
| `HUST_POWER_REGISTRATION_ENABLED` | `true` | Controls `POST /api/v1/auth/register` and the Login Quick Register tab |

---

## 3. Hardening, PostgreSQL 18 Tuning & JVM Container Ergonomics (`[EXISTS]`)

- **`[EXISTS]` Non-Root Runtime & SCRAM-SHA-256**: `db` runs `--auth-host=scram-sha-256 --auth-local=scram-sha-256` alongside container-tuned PostgreSQL 18 parameters (`shared_buffers=256MB`, `effective_cache_size=768MB`, `work_mem=16MB`, `maintenance_work_mem=128MB`, `max_connections=100`, `idle_in_transaction_session_timeout=15000`, `random_page_cost=1.1` for SSD container volumes); `backend` executes as `appuser:appgroup`; `frontend` executes as `nginx`; `security_opt: no-new-privileges:true`, `cap_drop: [ALL]`, `read_only: true` + bounded `tmpfs` mounts, and JSON log rotation (`10m x 5`) apply across services.
- **`[EXISTS]` JVM Ergonomics & Build-Time AppCDS**: `compose.yaml` sets `JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75.0 -XX:+UseG1GC"` without artificial CPU or memory throttling, alongside `spring.threads.virtual.enabled=true` and `hikari.minimum-idle: 16` (`application.yml` fallback `4`). `backend/Dockerfile` extracts the Spring Boot fat JAR via `-Djarmode=tools extract` and generates a build-time read-only AppCDS shared archive (`-XX:ArchiveClassesAtExit=/app/app.jsa`, `chmod a+r`) booted via `-XX:SharedArchiveFile=/app/app.jsa` in `ENTRYPOINT`, staying 100% compatible with `read_only: true` and non-root `uid=100`.
- **`[EXISTS]` Nginx & Docker Build Context Hardening (`frontend/Dockerfile`, `.dockerignore`, `frontend/nginx.conf`, `frontend/nginx.security-headers.conf`, `infra/nginx/vps-tls.conf`)**:
  - `frontend` builds from the repository root context (`context: .`, `dockerfile: frontend/Dockerfile`, scoped by root `.dockerignore` to `package.json`, `package-lock.json`, `packages/`, and `frontend/` while excluding `Server/`, `.env*`, `backend/`, `ai-service/`, `e2e/`, and `node_modules/`), building `@hust-power/qr-encoder` and `@hust-power/qr-decoder` prior to `tsc --noEmit`, `eslint --max-warnings=0`, and `vite build`. Under `--profile dev`, `frontend-dev` mounts root `package.json`, `package-lock.json`, `./packages`, and `./frontend` with isolated anonymous `node_modules` volumes and compiles workspace packages before launching Vite HMR.
  - `server_tokens off;`, `/tmp/*_temp` non-root buffer paths, `http2 on;` on TLS listeners, `upstream backend_pool` (`keepalive 32`) + HTTP/1.1 `Connection ""` keepalive pooling (while preserving Docker `resolver 127.0.0.11 valid=10s ipv6=off;` + `$ai_service_upstream` dynamic lookup for `/api/v1/ai/`), and `gzip on` for JS, CSS, JSON, `application/problem+json`, and SVG.
  - `Cache-Control: public, max-age=31536000, immutable` on `/assets/*` and `Cache-Control: no-cache` on `/index.html` and SPA routes.
  - `client_max_body_size 4m` (supporting `<= 2MB` multipart avatar uploads), `(%5c|\\\\|%00)` request URI guard (`400`), reverse-proxy headers (`X-Forwarded-For $remote_addr`, `X-Forwarded-Proto`), `proxy_hide_header` deduplication, and OWASP security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()`, `Content-Security-Policy` `'self'` with `img-src 'self' data: blob: https://res.cloudinary.com`).

---

## 4. One-Command Startup & Smoke Verification

```bash
cp .env.example .env
docker compose config
docker compose up -d --build --wait
```

`docker compose up -d --build --wait` automatically executes Flyway two-folder odd/even migrations (`schema/V1`..`schema/V19` + `seed/V2`..`seed/V18`, plus `prod/V8` when `prod` profile is active: `21` tables including `email_verification_tokens`, `28+` explicit indexes including `idx_desk_reports_open_expires` and `idx_email_verification_tokens_user_active`, `5` time-order `CHECK` constraints, `chk_app_users_auth_provider` validated by `V19` (`LOCAL` only) plus `email_verified`, `ai_config.guest_chat_enabled = FALSE`; `seed/V2__seed_initial_data.sql` + `seed/V6` + `seed/V10` + `seed/V14` + `seed/V18`: `14` HUST buildings with `4` active, **`17` rooms**, `5` shifts, **`287` desks**, **`288` outlet ports**, `1` active desk session, `5` 100W lending counters with `TQB-T4 = 0/10`, **`46` batteries**, **`5` counter staff accounts + `counter_staff`**, **`6` student accounts**, `admin_hust` with `!BOOTSTRAP_PENDING!`, `3` holds, `4` loans, `4` `desk_reports` with `60`-minute `expires_at` backfilled by `V10`, `V11` `120`-minute `lending_settings` duration/window defaults, and `V14`/`V18` `email_verified = TRUE` backfill + cleanup to `LOCAL`).

### Post-Boot Smoke Checks

```bash
docker compose ps
docker compose exec -T backend id
docker compose exec -T ai-service id
docker compose exec -T frontend id
curl -i http://localhost:8080/api/health
curl -i http://localhost:8080/actuator/health
curl -i http://localhost:8000/api/v1/ai/health
curl -i http://localhost:3000/api/v1/ai/health
curl -i http://localhost:3000/api/v1/topology/buildings
curl -s http://localhost:3000/api/v1/counters
curl -sSI http://localhost:3000/ | grep -i permissions-policy
```

Expected confirmations:

- `docker compose ps` shows `healthy` on `db`, `backend`, `ai-service`, and `frontend`.
- All three `id` commands confirm non-root `uid != 0`.
- `/api/v1/ai/health` (both `8000` and `3000`) returns status-only JSON `{ "status": "UP", "service": "ai-service", "timestamp": "..." }` (no provider names, models, or key counts).
- `/api/v1/topology/buildings` via `localhost:3000` returns `ETag`, `gzip` (with `Accept-Encoding: gzip`), and Nginx OWASP security headers.
- `http://localhost:3000/` and `http://127.0.0.1:3000/` return `Permissions-Policy: camera=(self), microphone=(), geolocation=()`.
- `/api/v1/counters` returns all 5 counters (`D9-T1`, `TC-T1`, `D4-T1`, `TQB-T3`, `TQB-T4`).

### Enabling Demo Accounts & AI Features After Fresh Install

1. In `.env`, set `HUST_POWER_DEMO_SEED_AUTH_ENABLED=true`, populate `HUST_POWER_STUDENT_PASSWORD`, `HUST_POWER_STAFF_PASSWORD`, and `HUST_POWER_ADMIN_PASSWORD`, and set a shared non-empty `HUST_POWER_AUTH_SECRET` (`>= 32` chars, required for `/admin/ai` and authenticated AI chat).
2. If you already booted the stack once with `.env.example` defaults (which auto-locks unconfigured seeded accounts), run `docker compose up -d --force-recreate` so `backend` and `ai-service` reload `.env`, hydrate/re-enable bootstrap-disabled demo accounts (while preserving any admin-disabled accounts), and share the JWT signing key.

---

## 5. Live Client Demo Walkthrough & E2E Suite (`[EXISTS]` Round 4–6)

### Seeded Demo Accounts (`seed/V2__seed_initial_data.sql`)

| Role | Username | Password Source (`.env`) | Scope & Landing Route |
| --- | --- | --- | --- |
| **Students** (`STUDENT`) | `20235768`, `20225678`, `20219999`, `20235769`, `20215432`, `20245123` | `HUST_POWER_STUDENT_PASSWORD` (requires `HUST_POWER_DEMO_SEED_AUTH_ENABLED=true`) | `/map`, `/lending` (or register new via `/login` Quick Register + `@sis.hust.edu.vn` email verification) |
| **Counter Staff** (`STAFF`) | `staff_d9` (`D9-T1`), `staff_tc` (`TC-T1`), `staff_d4` (`D4-T1`), `staff_tqb3` (`TQB-T3`), `staff_tqb4` (`TQB-T4`), `counter_staff` (`D9-T1`) | `HUST_POWER_STAFF_PASSWORD` | `/staff`, `/staff/terminal` |
| **System Admin** (`ADMIN`) | `admin_hust` | `HUST_POWER_ADMIN_PASSWORD` (required in `prod`) | `/admin/overview`, `/admin/buildings`, `/admin/users`, `/admin/reports`, `/admin/ai` + full cross-role access |

Open `http://localhost:3000` or `http://127.0.0.1:3000` (defaults cleanly to `/map` as public read-only view, while `AiRobotTrigger` and `AiAssistantDrawer` appear strictly after signing in on authenticated workspace routes `/map`, `/lending`, `/staff`, or `/admin`) in a browser and demonstrate the end-to-end Hust Power workflow:

### Part A — Minimalist Auth (`/login`), Email Verification (`/verify-email`), Forgot Password (`/forgot-password`) & 3-Level Dual 2D/3D Campus (w/ Floor Focus)

1. **Clean Single-Provider Login, Verified HUST Register & Forgot Password (`/login`, `/verify-email`, `/forgot-password`)**: Show the clean centered production card (`HustPowerLogo`, student-only placeholders, `"Forgot password?"` aligned cleanly inside `.pl-auth-label-row`), switch between `[Sign In | Quick Register]` tabs (validating `^20[1-3][0-9]{5}$`, `@sis.hust.edu.vn`, and matching student code inside the email local part before `+tag`), submit registration to reach the uniform `201` `pendingVerification` state and confirm via `/verify-email`, and test **Forgot password?** -> `/forgot-password` (request reset code for a verified student -> obtain `sandboxPreviewCode` in local mode -> set new password -> verify old session revocation and sign in with the new password).
2. **Minimalist Header & Dual `'3d'` / `'2d'` Spatial Stage**: Showcase the compact **Language Dropdown** (`VI`/`EN`/`JA`), compact **Theme Icon Switch** (`role="switch"`), and consolidated **Account/Utility Menu** (`HealthBadge` only appears on the bar when `down`). Explore `Cổng Parabol`, `Quảng trường C1`, `Hồ Tiền`, `Sân vận động Bách Khoa`, 4 active buildings (`D9`, `TC`, `D4`, `TQB` across **17 rooms**), and 10 contextual landmarks (`C1`–`B1`), toggling live between **3D Campus** and **2D Blueprint**.
3. **Contextual Landmark Guard**: Click `C7` or `C1` to display its architectural context card and use the **1-tap jump** button to navigate directly to `D9` (confirming `searchQuery` resets cleanly).
4. **Trilingual, Theme & 4-Channel Color-Blind Legend**: Toggle live between `vi` -> `en` -> `ja` via Language Dropdown, switch Light <-> Dark via Theme Icon Switch, and open the **4-Channel Color-Blind Legend** + **3-Step Onboarding** from the Account/Utility Menu.
5. **3-Level Drill-Down w/ Floor Focus (`Campus -> Building Cutaway -> Floor Focus -> Room`), Interactive Counters & Room 2D/3D Blueprint**: Drill down along `/map` -> `/map/D9` (Level 2 Building Cutaway floor selector) -> `/map/D9/floor/4` (Level 2 Floor Focus sub-state `FloorBlueprint2D` / `FloorPlanWorld3D` with corridor-oriented doors and counters) -> `/map/D9/D9-401` or `/map/TQB/TQB-501` (Level 3 room blueprint, or click a lending counter badge/mesh in Level 2 / Floor Focus to jump directly to `/lending` with that counter selected), filter by `onlyAvailable` and `minFreePorts >= 2`, tap **Check-In**, open the collapsible report toggle inside `DeskInspectorDrawer`, and tap **"Rời chỗ" (Leave Desk)**.

### Part B — Student 100W Quick Hold & Nearest Counter Fallback (`/lending`)

1. **Out-of-Stock Fallback**: Select `TQB-T4` (`0/10`) to show the `409 Conflict` alert with automatic **nearest available counter suggestion** (`TQB-T4` -> `TQB-T3`).
2. **5-Minute Quick Hold**: Select `D9-T1`, enter battery percentage (empty `''` by default), toggle **Extension Cord**, and trigger **Quick Hold** to obtain a `pickupCode`, QR payload, and `05:00` countdown.

### Part C — Counter Staff Terminal (`/staff/terminal`) & 2-Hour Loan Lifecycle

1. Sign in as any counter staff (`staff_d9`..`staff_tqb4`) -> lands on `/staff` with a single counter selector.
2. Open **Scan QR** (`QrScannerModal`, supporting live camera `getUserMedia`, image upload `"Upload QR image"`, and HID keyboard-wedge) or enter a student's `powerlink://hold/<pickupCode>/<studentCode>` / 8-digit MSSV (including walk-in checkout such as `20235776`) to execute **Checkout** in `< 10 seconds`, switch back to the student session to verify the live **`dueAt` countdown** (`30m`–`120m` default, configurable up to `480m`) and **5-minute pre-expiry reminder**, tap **`+30m` Extend** strictly within the final `5 minutes` (`extensionWindowMinutes`), then scan QR/MSSV in the Return/Swap section (cross-counter lookup supported) to execute **Swap** and **Return** cleanly.

### Part D — System Admin Console (`/admin/*`) & RBAC Route Guards

1. Sign in as `admin_hust` -> lands on `/admin/overview` (live KPIs and 5-counter table).
2. Visit `/admin/buildings` (toggle `powerLinkEnabled` or localized names), `/admin/users` (open the **Create User** modal, toggle accounts with last-admin protection), and `/admin/reports` (triage `'OPEN'` reports with `SET_AVAILABLE`/`SET_MAINTENANCE`/`KEEP`).
3. Verify RBAC guards: signing in as a `STUDENT` and visiting `/staff` or `/admin` routes to `/403`, and an unknown URL routes to `/404`.

### Opaque-Box E2E Suite (`39` Files, `288` Tests) — `76` `ai-service` pytest Tests (`5` Files)

> **Permanent AI Free-Tier Anti-Spam Policy**: NEVER spam-test live LLM provider API keys (`GROQ_API_KEY*`, `OPENROUTER_API_KEY*`, `ORCAROUTER_API_KEY*`, or 9Router upstreams) from automated unit, integration, E2E, load/performance benchmarks, or scripted `/browser` UI audits. Run all automated AI verification against mocks/fakes (`e2e npm run test:mock`, `ai-service pytest` fake clients/DB fixtures) and strictly exclude `/api/v1/ai/chat` from load tests against a live stack (at most `1` manual smoke query per round is permitted, and only when an AI provider change is explicitly requested).

```bash
# Offline / mock-first AI & E2E verification (zero live LLM requests):
cd ai-service && ruff check . && mypy app && pytest -q
cd ../e2e && npm run typecheck && npm run lint && npm run test:mock

# Non-AI live stack mode against http://localhost:3000 & http://localhost:8080 (excludes live LLM spam):
# npm test
```

---

## 6. Production VPS Deployment, TLS & Backup/Restore Runbook

### 6.1 VPS `.env` Preparation & Production Security Guardrails

1. Copy `.env.example` to `.env` on the VPS (`cp .env.example .env`) and set `chmod 600 .env`.
2. Generate strong CSPRNG values (`openssl rand -hex 32`) for `POSTGRES_PASSWORD` and `HUST_POWER_AUTH_SECRET` (`>= 32` characters required in `prod`; `TokenService` fails fast otherwise).
3. Set strong non-default credentials for `HUST_POWER_ADMIN_PASSWORD` (required in `prod` by `StaffBootstrapInitializer` when `admin_hust` is `!BOOTSTRAP_PENDING!`) and `HUST_POWER_STAFF_PASSWORD`, and configure `HUST_POWER_DOMAIN=hustpower.id.vn` / `HUST_POWER_PROD_*`.
4. Configure public HTTPS & domain origin in `.env`:
   - `SPRING_PROFILES_ACTIVE=prod`
   - `HUST_POWER_PUBLIC_URL=https://<your-domain>`
   - `HUST_POWER_CORS_ALLOWED_ORIGINS=https://<your-domain>`
   - `HUST_POWER_COOKIE_SECURE=true`
   - `HUST_POWER_ALLOWED_EMAIL_DOMAINS=sis.hust.edu.vn` (default), `HUST_POWER_EMAIL_VERIFICATION_TTL_HOURS=24`
   - `HUST_POWER_DEMO_SEED_AUTH_ENABLED=false` (automatically enforced by `compose.prod.yaml` & `application-prod.yml`).
   - Configure password-reset SMTP mail (`HUST_POWER_PROD_MAIL_MODE=smtp` or `disabled`; `sandbox` is strictly rejected in `prod`): `HUST_POWER_SMTP_HOST`, `HUST_POWER_SMTP_PORT` (`587` with `HUST_POWER_SMTP_STARTTLS=true`, or `465` with `HUST_POWER_SMTP_TLS=true`), `HUST_POWER_SMTP_USERNAME`, `HUST_POWER_SMTP_PASSWORD`, `HUST_POWER_SMTP_FROM`.
   - *(Optional for avatar upload inside `ProfileModal`)* Set Cloudinary credentials (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, and optional `HUST_POWER_CLOUDINARY_FOLDER`) in `.env` (`backend` only; never expose to `frontend` / `VITE_*`) and optionally override `HUST_POWER_MAX_LOAN_DURATION_MINUTES=120`, `HUST_POWER_LOAN_EXTENSION_WINDOW_MINUTES=5`, `HUST_POWER_LOAN_REMINDER_MINUTES=5`.

### 6.2 TLS Certificates, `compose.prod.yaml` & `infra/nginx/vps-tls.conf`

1. Place `fullchain.pem` and `privkey.pem` inside `./infra/nginx/certs/` (or set `HUST_POWER_TLS_CERT_DIR=/etc/letsencrypt/live/<your-domain>` and `HUST_POWER_ACME_WEBROOT=/var/www/certbot`).
2. `compose.prod.yaml` applies `ports: !reset []` on `db`, `backend`, `ai-service`, `vision-service`, and `frontend` (keeping `db` internal via `expose: ["5432"]`) so PostgreSQL, Spring Boot, FastAPI `ai-service`, `vision-service`, and internal Nginx never bind to `0.0.0.0`. By default `vision-service` is placed under `profiles: ["vision"]` (OFF by default on `2 vCPU / 2-4 GiB RAM` VPS hosts unless operators explicitly enable `--profile vision` and `HUST_POWER_VISION_ENABLED=true`). Only `tls-proxy` (`nginx:1.30.8-alpine3.24`) exposes `80` and `443`, enforcing HTTP->HTTPS `301` redirects, `/healthz`, `/.well-known/acme-challenge/`, TLS `1.2`/`1.3`, `Strict-Transport-Security`, OWASP `security-headers.conf`, SSE `/api/v1/ai/` routing, and `/api/` + `/actuator/health` proxying to `backend:8080`.
3. Launch or upgrade the production VPS stack:

   ```bash
   docker compose -f compose.yaml -f compose.prod.yaml up -d --build --wait
   docker compose -f compose.yaml -f compose.prod.yaml ps
   ```

### 6.3 PostgreSQL Backup, Retention, Off-Server Replication & Restore (`scripts/backup-db.sh`, `scripts/restore-db.sh`)

- **Create Compressed Backup + SHA-256 Checksum (`0600` Permissions & Retention Pruning)**:

  ```bash
  ./scripts/backup-db.sh
  ```

  Runs `pg_dump -Fc --no-owner --no-privileges` against container `db` (`hust-power`) under `umask 077`, writing `0600`-protected `./backups/hust_power_<UTC_TIMESTAMP>.dump` + `.dump.sha256`, and prunes backups older than `BACKUP_RETENTION_DAYS` (default `14`) while always preserving at least `BACKUP_MIN_KEEP` (default `7`) newest dumps.

- **Daily Systemd Schedule on VPS (`hust-power-backup.service`, `hust-power-backup.timer`)**:
  `scripts/deploy/vps-setup.sh` installs `scripts/deploy/hust-power-backup.service` (with `UMask=0077` under `[Service]` so newly created dumps start as `0600`) and `hust-power-backup.timer` into `/etc/systemd/system/` to run `/opt/hust-power/scripts/backup-db.sh` daily at `02:15:00` (`Persistent=true`, `User=deploy`). Script-level retention pruning (`BACKUP_RETENTION_DAYS`, `BACKUP_MIN_KEEP`) takes effect once the updated `scripts/backup-db.sh` is deployed. Inspect via `systemctl list-timers hust-power-backup.timer` and `journalctl -u hust-power-backup.service -n 20`.

- **Off-Server Backup Replication & Restore Verification Drill**:
  Replicate `/opt/hust-power/backups/*.dump*` off-host after each daily backup to encrypted remote storage (e.g., an encrypted S3/R2 bucket via `aws s3 sync` / `rclone sync` with server-side encryption, or an automated `rsync` / `scp` pull from a separate backup host) so a single VPS disk failure never loses backups. Perform a monthly restore verification drill against an isolated test PostgreSQL container (`sha256sum -c` + `pg_restore` + `SELECT COUNT(*)` sanity query), never against live production without prior snapshot.

- **Restore Verified Backup Safely (Dev or Production Compose)**:

  ```bash
  # Local dev/demo stack:
  ./scripts/restore-db.sh backups/hust_power_<UTC_TIMESTAMP>.dump --yes

  # Production VPS stack (or auto-detected when tls-proxy is running):
  ./scripts/restore-db.sh backups/hust_power_<UTC_TIMESTAMP>.dump --prod --yes
  ```

  Verifies the `.sha256` checksum, stops `backend` and `ai-service` cleanly (using `-f compose.yaml -f compose.prod.yaml` in `--prod` mode without `--profile dev`), executes `pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction`, and restarts the stopped services.

### 6.4 Local Docker CI Gate & Pre-Push Hook (`compose.ci.yaml`, `scripts/ci/run-ci-docker.*`, `.githooks/pre-push`)

1. **Isolated CI Compose Stack (`compose.ci.yaml`, `name: hust-power-ci`)**: Runs the full verification suite inside pinned containers (`ci-node` `node:26.13.1-alpine3.24` with isolated anonymous `node_modules` volumes across all 5 JS workspaces, `ci-python` `python:3.12.16-slim-bookworm` for `ai-service`, `ci-vision` `python:3.12.16-slim-bookworm` for `vision-service` running `ruff + mypy + pytest` without downloading model weights or video assets, `ci-maven` `maven:3.10.2-eclipse-temurin-25-alpine` with `/var/run/docker.sock` and `hust_power_ci_m2_cache`, and `ci-docs` `node:26.13.1-alpine3.24`) without touching the local `hust-power` stack or `hust_power_pgdata`.
2. **One-Command Local Docker CI**:

   ```bash
   # Linux / macOS / Git Bash:
   ./scripts/ci/run-ci-docker.sh
   ```

   ```powershell
   # Windows PowerShell:
   ./scripts/ci/run-ci-docker.ps1
   ```

   Executes in fail-fast order: `.gemini` == `.claude` (`18/18` SHA-256) parity & tracked secret/forbidden-file scan -> `packages` + `frontend` (`tsc`, `eslint --max-warnings=0`, `svgo:check`, `test`, `build`) -> `e2e` (`typecheck`, `lint`, `test:mock`) -> `ai-service` (`ruff check .`, `mypy app`, `pytest -q`) -> `vision-service` (`ruff check .`, `mypy app`, `pytest -q` using synthetic tests) -> `backend` (`mvn -B clean verify` with Testcontainers `postgres:18.7-alpine3.24`) -> docs lint (`markdownlint-cli2` >= `0.18.1` + `cspell` `8.17.5`) -> production image build (`docker compose -f compose.yaml -f compose.prod.yaml build`) -> `hust-power-ci` teardown.
3. **Zero Live LLM Calls & Zero Live Cameras**: Neither `compose.ci.yaml`, `scripts/ci/run-ci-docker.*`, nor `.githooks/pre-push` passes `GROQ_API_KEY*`, `OPENROUTER_API_KEY*`, `ORCAROUTER_API_KEY*`, `.onnx` model weights, or `.mp4` files; all AI, Vision, and E2E checks run strictly against mocks and synthetic fixtures.
4. **Versioned Pre-Push Hook**: Enable once per clone so `git push` always validates secret hygiene, `.gemini`/`.claude` parity, and local Docker CI before pushing:

   ```bash
   git config core.hooksPath .githooks
   ```

5. **Standalone Per-Workspace Commands (Optional Local Non-Container Runs)**:

   ```bash
   npm ci && npm run build:packages && npm run typecheck:packages && npm run lint:packages && npm run test:packages
   npm --workspace=frontend exec -- tsc --noEmit && npm run lint --workspace=frontend && npm run svgo:check --workspace=frontend && npm test --workspace=frontend && npm run build --workspace=frontend
   cd backend && mvn -B clean verify
   cd ai-service && ruff check . && mypy app && pytest -q
   cd e2e && npm run typecheck && npm run lint && npm run test:mock
   ```

### 6.5 GitHub Actions CI & CD Pipelines (`.github/workflows/ci.yml`, `.github/workflows/cd.yml`)

1. **CI Pipeline (`.github/workflows/ci.yml`, `CI`)**: Runs on `pull_request` (`main`), `push` (`main`), and `workflow_dispatch` with `contents: read` least privilege on `ubuntu-24.04`. Runs `node-packages-frontend`, `e2e-mock`, `ai-service`, `backend` (`mvn -B clean verify` + `~/.m2` cache), `hygiene-and-docs` (parity, secret scan, `markdownlint-cli2`, `cspell`), and `docker-build` (`compose.yaml` + `compose.prod.yaml`) using pinned images and zero live LLM keys.
2. **CD Pipeline — Strictly `main` Only (`.github/workflows/cd.yml`, `CD`)**: Deploys **strictly from `main` only** (never on PRs or feature branches). Triggers via `workflow_run` (`workflows: ["CI"]`, `types: [completed]`) only when `event == 'push'`, `head_branch == 'main'`, `conclusion == 'success'`, and `head_repository.full_name == github.repository`, or via manual `workflow_dispatch` strictly guarded by `github.ref == 'refs/heads/main'`. Keeps untrusted PR `CI` jobs isolated from production SSH credentials, validates the 40-char `TARGET_SHA`, and passes `--sha "${TARGET_SHA}"` to the VPS deploy script (which additionally verifies `origin/main` ancestry).
3. **Encrypted Repo Secrets & Concurrency**: Credentials (`VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_SSH_KNOWN_HOSTS`) are stored as encrypted GitHub repository secrets (omitting `environment:` so write-scoped collaborators are not blocked by `PUT /environments/production` `403`). Deployments are serialized under `concurrency: group: deploy-production` (`cancel-in-progress: false`) and connect with `StrictHostKeyChecking=yes` (`~/.ssh/deploy_key` `0600` cleaned in `if: always()`).

```mermaid
flowchart LR
  Trigger["PR / Push to main / Manual"] --> CI["CI Workflow on ubuntu-24.04"]
  subgraph CIGates["Containerized CI Gates - Zero Live LLM Keys"]
    Node["node-packages-frontend - node:26.13.1"]
    E2E["e2e-mock - test:mock"]
    AI["ai-service - ruff + mypy + pytest"]
    BE["backend - mvn clean verify + Testcontainers"]
    Docs["hygiene-and-docs - parity + secrets + md + cspell"]
    Build["docker-build - compose + compose.prod"]
  end
  CI --> CIGates
  CIGates -->|"main only: push + success (or dispatch on refs/heads/main)"| Gate["workflow_run main-only Gate + SHA Check"]
  Gate --> CD["CD Workflow - concurrency: deploy-production"]
  Secrets["Repo Secrets: VPS_HOST, VPS_USER, VPS_SSH_KEY, VPS_SSH_KNOWN_HOSTS"] --> CD
  CD -->|"SSH StrictHostKeyChecking=yes"| VPS["VPS /opt/hust-power deploy.sh --sha SHA"]
```

### 6.6 VPS Bootstrap, TLS Auto-Renewal, Automated Deploy/Rollback & Flyway Forward-Only Policy

1. **Idempotent VPS Bootstrap (`scripts/deploy/vps-setup.sh`)**: Provisions Ubuntu 24.04 (`x86_64`) with `unattended-upgrades`, UFW (`default deny incoming`, allow `22/tcp`, `80/tcp`, `443/tcp`), `fail2ban`, `4G` `/swapfile` (`vm.swappiness=10`), official Docker Engine + Compose v2 (`json-file` `10m x 5` log rotation), non-root `deploy` user in the `docker` group, read-only HTTPS checkout at `/opt/hust-power` restricted to `main` only (`remote.origin.fetch` configured for `main`), `/etc/hust-power/certs/`, `/var/www/certbot`, `chmod 600 /opt/hust-power/.env`, and daily systemd `hust-power-backup.timer`.
2. **Let's Encrypt TLS & Renewal Hook**: Verifies DNS `A` records (`hustpower.id.vn`, `www.hustpower.id.vn`) match the host IPv4, issues certs via `certbot certonly` (`--webroot -w /var/www/certbot` or `--standalone`), copies dereferenced `fullchain.pem` (`0644`) and `privkey.pem` (`deploy:deploy` `0640`) into `/etc/hust-power/certs/`, and installs `/etc/letsencrypt/renewal-hooks/deploy/hust-power-reload.sh` (`cd /opt/hust-power` + `docker compose -p hust-power -f compose.yaml -f compose.prod.yaml exec -T tls-proxy nginx -s reload || true`) under `certbot.timer`.
3. **Atomic Deploy, `origin/main` Ancestry Guard, SHA-256 `tls-proxy` Sync, Smoke Checks, Prune & Automatic Rollback (`scripts/deploy/deploy.sh`)**: Uses `DEPLOY_DIR="${DEPLOY_DIR:-/opt/hust-power}"` and `cd "${DEPLOY_DIR}"` (safe when streamed via `ssh ... bash -s`) under an exclusive `flock` (`/var/lock/hust-power-deploy.lock`). Validates `.env` secrets and TLS files, fetches `main` from `origin`, **refuses any commit SHA not reachable from `origin/main` via `git merge-base --is-ancestor <sha> origin/main`**, records `PREV_SHA`, tags per-service `:rollback` images, runs `./scripts/backup-db.sh` if `db` is running, checks out `TARGET_SHA`, builds and starts `compose.yaml` + `compose.prod.yaml --wait`. Next, `sync_tls_proxy` compares local vs container SHA-256 digests for both single-file bind-mounted nginx configs (`infra/nginx/vps-tls.conf` <-> `/etc/nginx/conf.d/default.conf` and `frontend/nginx.security-headers.conf` <-> `/etc/nginx/snippets/security-headers.conf`): if the container is missing or any hash drifted (preventing stale bind-mount inode retention after `git checkout --force`), it runs `up -d --no-deps --force-recreate --wait tls-proxy`; otherwise it runs `exec -T tls-proxy nginx -s reload` (never masked with `|| true`). It then verifies all 5 services healthy + HTTPS smoke checks (`301` HTTP->HTTPS, OWASP headers including `Content-Security-Policy` containing `img-src 'self' data: blob: https://res.cloudinary.com`, running `tls-proxy` `location = /api/v1/me/lending/events` block containing `proxy_buffering off;`, `/actuator/health`, `/api/v1/ai/health`, `/api/v1/topology/buildings`; supports `--simulate-failure`), prunes dangling/superseded images while preserving `:rollback` on GREEN, or automatically rolls back to `PREV_SHA` + `:rollback` tags (`up -d --no-build --wait` + `sync_tls_proxy`), re-verifies health + smoke checks, and exits non-zero on RED.
4. **Flyway Forward-Only Rollback Policy**: Flyway migrations (`V1`..`V19` and `prod/V8`) are strictly forward-only and never down-migrated. Standard app rollbacks keep the forward-compatible database intact; only if a future deployment applies a breaking schema change must an operator restore the pre-deploy snapshot before starting the previous code:

   ```bash
   ./scripts/restore-db.sh backups/hust_power_<UTC_TIMESTAMP>.dump --prod --yes
   ```

5. **PR-Level Deploy Notes**:
   - Any PR modifying `infra/nginx/vps-tls.conf`, `frontend/nginx.security-headers.conf`, or `scripts/deploy/deploy.sh` must pass `scripts/ci/test-backup-restore.sh` (verifying all 4 mock deploy cases: config change -> `tls-proxy` recreate, unchanged -> `nginx -s reload`, recreate failure -> rollback, missing CSP `https://res.cloudinary.com` -> fail + rollback).
   - CD remains strictly gated to `main`; once merged to `main`, `deploy.sh` automatically handles `tls-proxy` recreation on single-file config drift with zero manual VPS intervention.

```mermaid
flowchart TB
  Start["deploy.sh --sha TARGET_SHA"] --> Lock["Acquire flock + cd /opt/hust-power"]
  Lock --> Preflight["Validate .env, TLS certs, TARGET_SHA & merge-base --is-ancestor origin/main"]
  Preflight --> Tag["Record PREV_SHA + tag :rollback images"]
  Tag --> DbUp{"Is db container running?"}
  DbUp -->|"Yes"| Backup["Run ./scripts/backup-db.sh"]
  DbUp -->|"No - initial deploy"| BuildUp
  Backup --> BuildUp["git checkout TARGET_SHA + compose build + up -d --wait"]
  BuildUp --> SyncTLS["sync_tls_proxy: SHA-256 match -> reload / drift -> --force-recreate tls-proxy"]
  SyncTLS --> Smoke["Check 5 healthy containers + HTTPS smoke + CSP Cloudinary + SSE proxy_buffering off"]
  Smoke --> Green{"All checks GREEN?"}
  Green -->|"Yes"| Prune["Prune dangling & superseded images - keep :rollback"]
  Prune --> Done(["Deploy Complete - exit 0"])
  Green -->|"No"| HasPrev{"Has PREV_SHA / :rollback?"}
  HasPrev -->|"No - initial deploy"| FailInit(["Print diagnostics - exit 1"])
  HasPrev -->|"Yes"| Rollback["Checkout PREV_SHA + re-tag :rollback to :latest + up -d --no-build --wait + sync_tls_proxy"]
  Rollback --> SchemaNote["Note: Flyway forward-only - use restore-db.sh only on breaking DDL"]
  SchemaNote --> VerifyRB["Re-verify health + HTTPS smoke checks"]
  VerifyRB --> FailRB(["Rollback Verified - exit 1 for CD alert"])
```

---

## 7. Persistence Check, Clean Teardown & Safety Rules

- **Verify Persistence Across Restart**:

  ```bash
  docker compose down
  docker compose up -d --wait
  ```

  Confirm data stored in `hust_power_pgdata` remains intact.

- **Clean Teardown (Scoped Strictly to `hust-power`)**:

  ```bash
  docker compose --profile dev down -v
  docker ps -a --filter "name=hust-power"
  docker volume ls --filter "name=hust_power"
  ```

  Both filter checks must return empty output. **Never** run `docker system prune` or modify containers/volumes outside the `hust-power` project.

- **Windows Host `:5432` Port Conflicts & Live Container Logs**:
  - If a host PostgreSQL service or Windows excluded port range blocks `:5432`, stop the host service or change `POSTGRES_PORT` in `.env`, and inspect reserved ranges with `netsh interface ipv4 show excludedportrange protocol=tcp`.
  - Tail live runtime logs across services with `docker compose logs -f db backend ai-service frontend`.

---

**Related**: [Tech Stack Decisions](../TECH_STACK_DECISIONS.md) | [Design Direction](../DESIGN_DIRECTION.md) | [Round 3 Research Sources](../research/ROUND3_SOURCES.md)
