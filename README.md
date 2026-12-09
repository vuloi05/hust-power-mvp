# Hust Power — HUST Campus Outlet Map, 100W Lending & AI Assistant

**Hust Power** is a campus utility platform for Hanoi University of Science and Technology (HUST) students, counter staff, and administrators. It provides a real-time dual 2D/3D power-outlet map across campus buildings and classrooms alongside 100W laptop power-bank and extension-cord lending. An authenticated multi-provider AI assistant and role-based operations console round out the workflow.

## Key Features

- **Dual 2D/3D HUST Campus & Room Outlet Map**: Publicly browsable `/map` with 4-level spatial drill-down (`Campus -> Building -> Floor -> Room`, including `/map/:buildingCode/floor/:floorNumber`), interactive 2D blueprints (`FloorBlueprint2D`), lazy-loaded Three.js 3D campus/building/floor/room views (`FloorPlanWorld3D`), `dvh`-calibrated stage heights with bounding-box auto-fit camera, balanced filter/search grid with custom WAI-ARIA APG `<Select>` dropdowns, shift-aware occupancy, code search with autocomplete, compact 4-channel legend, and WebGL fallback.
- **100W PD Power-Bank Lending & Staff Terminal**: Publicly browsable `/lending` with popup-first 5-minute quick holds (login prompted on hold), locked out-of-stock counters with nearest-counter guidance, user-chosen loan duration (`30/60/90/120` min default, configurable up to `480` min via `HUST_POWER_MAX_LOAN_DURATION_MINUTES` or `/admin`), 5-minute pre-expiry extension window, and 10-second QR/MSSV checkout.
- **Verified HUST Auth, Profile & Account Security**: Local HUST account sign-in (`studentCode | username | email` + password), student self-registration enforcing 8-digit HUST MSSV (`^20[1-3][0-9]{5}$`) and allow-listed school email (`@sis.hust.edu.vn`, `/verify-email` prefetch-safe POST confirmation), forgot/reset password flow, self-service profile modal (`displayName` edit, read-only HUST email), server-signed Cloudinary 1:1 avatar upload/removal, NIST-aligned change-password with session rotation, ARIA account menu, and live user online status indicator.
- **AI Assistant with Multi-Provider Routing**: Authenticated FastAPI + ReAct streaming assistant routing across Groq, OrcaRouter, and OpenRouter key pools with confirmation-gated actions.
- **3-Role RBAC & Trilingual WCAG 2.2 AA UI**: Strict `STUDENT`, `STAFF`, and `ADMIN` access control with `vi`/`en`/`ja` live switching (lazy Japanese font loading), Light/Dark themes, and 4-channel color-blind indicators.

## Architecture

```mermaid
flowchart LR
  Browser["Browser - React 19.3 / TS 6.0 / 2D + R3F 3D"] -->|"HTTPS 443 / HTTP 3000"| Gateway["Nginx Gateway / tls-proxy 1.30.8"]
  Gateway -->|"/"| Frontend["frontend - Static Vite + WOFF2"]
  Gateway -->|"/api/* & /actuator/health"| Backend["backend - Spring Boot 4.2.0 / Java 25"]
  Gateway -->|"/api/v1/ai/* SSE"| AiService["ai-service - FastAPI / Python 3.12"]
  Backend -->|"HikariCP / SCRAM-SHA-256"| DB[("PostgreSQL 18.7 :5432")]
  AiService -->|"psycopg3 & JWT"| DB
  AiService -->|"Bearer Forward"| Backend
  AiService -->|"Multi-Key Routing"| Providers["Groq / OrcaRouter / OpenRouter"]
```

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React `19.3`, TypeScript `6.0`, Vite `8.4`, Three.js / R3F, Motion, static `@fontsource/*`, Nginx `1.30.8` |
| **Packages** | Root npm workspaces `@hust-power/qr-encoder` and `@hust-power/qr-decoder` (zero runtime dependencies) |
| **Backend** | Java `25`, Spring Boot `4.2.0` (build-time AppCDS), Spring Security (HS256 JWT + HUST `@sis.hust.edu.vn` email verification + local `LOCAL` auth), Flyway, Caffeine, Bucket4j, Cloudinary HTTP API (`RestClient`) |
| **AI Service** | Python `3.12`, FastAPI, Uvicorn, `httpx`, `psycopg3`, PyJWT, `ruff`, `mypy`, `pytest` |
| **Database** | PostgreSQL `18.7` (`SCRAM-SHA-256`, container-tuned), odd/even Flyway `schema/` + `seed/` (`V1`–`V19`, `+ prod/V8` cleanup in `prod` profile, `21` tables) |
| **Infra & CI** | Docker Compose (`name: hust-power`), Nginx `keepalive` + `4m` upload cap, `compose.prod.yaml` (`tls-proxy`), `compose.ci.yaml`, GitHub Actions |

## Quick Start (Docker)

Prerequisites: Docker Desktop / Docker Engine with Compose V2 (`docker compose version`).

```bash
cp .env.example .env
docker compose up -d --build --wait
```

- **Web App**: `http://127.0.0.1:3000` (or `http://localhost:3000`)
- **Backend API / Actuator**: `http://127.0.0.1:8080`
- **AI Service**: `http://127.0.0.1:8000`
- **PostgreSQL**: `127.0.0.1:5432` (internal only via `expose` in `compose.prod.yaml`)

## Demo Accounts & Fresh-Install Setup

| Role | Usernames | Authorized Routes |
| --- | --- | --- |
| Guest (Unauthenticated) | *(anonymous visitor)* | `/map`, `/map/:buildingCode`, `/map/:buildingCode/floor/:floorNumber`, `/map/:buildingCode/:roomCode`, `/lending`, `/verify-email` (read-only browsing; login required on mutations/AI) |
| `STUDENT` | `20235768`, `20225678`, `20219999`, `20235769`, `20215432`, `20245123` | `/map`, `/lending` |
| `STAFF` | `staff_d9` (`D9-T1`), `staff_tc` (`TC-T1`), `staff_d4` (`D4-T1`), `staff_tqb3` (`TQB-T3`), `staff_tqb4` (`TQB-T4`), `counter_staff` (`D9-T1`) | `/staff`, `/staff/terminal` |
| `ADMIN` | `admin_hust` | `/admin/overview`, `/admin/buildings`, `/admin/users`, `/admin/reports`, `/admin/ai` |

> Passwords are NEVER hardcoded; they are hydrated from `.env` (`HUST_POWER_STUDENT_PASSWORD`, `HUST_POWER_STAFF_PASSWORD`, `HUST_POWER_ADMIN_PASSWORD`) only when unset/pending, with `HUST_POWER_DEMO_SEED_AUTH_ENABLED=false`, `HUST_POWER_MAIL_MODE=disabled`, `HUST_POWER_ALLOWED_EMAIL_DOMAINS=sis.hust.edu.vn`, and `HUST_POWER_EMAIL_VERIFICATION_TTL_HOURS=24` by default.

To enable all seeded demo accounts and authenticated AI features (`/admin/ai` and AI chat) on a fresh install:

1. Edit `.env` before starting (or after copying `.env.example`):
   - Set `HUST_POWER_DEMO_SEED_AUTH_ENABLED=true`
   - Set non-empty passwords for `HUST_POWER_STUDENT_PASSWORD`, `HUST_POWER_STAFF_PASSWORD`, and `HUST_POWER_ADMIN_PASSWORD`
   - Set a shared non-empty `HUST_POWER_AUTH_SECRET` (`>= 32` characters, e.g. `openssl rand -hex 32`) — **required** for `/admin/ai` and authenticated AI chat so `backend` and `ai-service` share the same HS256 JWT signing key
2. Apply the environment changes:
   - First boot: `docker compose up -d --build --wait`
   - If you already booted once with `.env.example` defaults: recreate containers so `backend` and `ai-service` pick up the updated `.env` and re-enable bootstrap-locked demo accounts: `docker compose up -d --force-recreate`
3. Open `http://127.0.0.1:3000` or `http://localhost:3000` (both origins are enabled by default in `HUST_POWER_CORS_ALLOWED_ORIGINS`).

## Production Deploy & CI/CD

- **Local Docker CI Gate**: Run `./scripts/ci/run-ci-docker.ps1` (Windows) or `./scripts/ci/run-ci-docker.sh` (Linux/macOS/Git Bash) to pass green inside pinned containers before every commit/push, and enable the versioned hook once per clone with `git config core.hooksPath .githooks` (`.githooks/pre-push`).
- **Production CD (`main` Only)**: GitHub Actions CD (`.github/workflows/cd.yml`) deploys strictly from `main` to HTTPS production (`hustpower.id.vn`) with pre-deploy DB backups, container/HTTPS smoke checks, and automatic rollback (`scripts/deploy/deploy.sh`). See [Docker & VPS Runbook](docs/en/05-docker-demo-runbook.md) ([VI](docs/vi/05-docker-demo-runbook.md) / [JA](docs/ja/05-docker-demo-runbook.md)) for full setup, TLS renewal, and troubleshooting.

## Documentation

| Language | 01. Product Spec | 02. Architecture | 03. API & DB | 04. 3D & Design | 05. Docker & Demo |
| --- | --- | --- | --- | --- | --- |
| **English** | [Product Spec](docs/en/01-product-specification.md) | [Architecture](docs/en/02-architecture-and-backend.md) | [API & DB](docs/en/03-api-and-database.md) | [3D & Design](docs/en/04-frontend-3d-and-design.md) | [Runbook](docs/en/05-docker-demo-runbook.md) |
| **Vietnamese** | [Product Spec](docs/vi/01-product-specification.md) | [Architecture](docs/vi/02-architecture-and-backend.md) | [API & DB](docs/vi/03-api-and-database.md) | [3D & Design](docs/vi/04-frontend-3d-and-design.md) | [Runbook](docs/vi/05-docker-demo-runbook.md) |
| **Japanese** | [Product Spec](docs/ja/01-product-specification.md) | [Architecture](docs/ja/02-architecture-and-backend.md) | [API & DB](docs/ja/03-api-and-database.md) | [3D & Design](docs/ja/04-frontend-3d-and-design.md) | [Runbook](docs/ja/05-docker-demo-runbook.md) |

Additional architecture references: [Tech Stack Decisions](docs/TECH_STACK_DECISIONS.md) | [Design Direction](docs/DESIGN_DIRECTION.md).

## Project Structure

```text
hust-power-mvp/
├── ai-service/               # FastAPI + multi-provider AI microservice
├── backend/                  # Spring Boot 4.2.0 + Flyway + Testcontainers
├── packages/                 # @hust-power/qr-encoder & @hust-power/qr-decoder
├── frontend/                 # React 19.3 + TS 6.0 + Vite 8.4 + R3F + Nginx
├── e2e/                      # Opaque-box E2E test suite (mock & live)
├── infra/                    # VPS TLS Nginx configuration
├── scripts/                  # DB backup/restore, Docker CI, and VPS deploy scripts
├── docs/                     # Trilingual specs (en/vi/ja) & design/stack references
├── .github/workflows/        # GitHub Actions CI & main-only CD pipelines
├── .githooks/                # Versioned pre-push Docker CI hook
├── compose.yaml              # Local Compose stack (name: hust-power)
├── compose.prod.yaml         # Production TLS overlay (tls-proxy)
└── compose.ci.yaml           # Isolated local Docker CI stack (name: hust-power-ci)
```
