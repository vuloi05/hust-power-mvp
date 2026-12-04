# Hust Power — HUST Campus Dual 2D/3D Outlet Map, 100W Lending & RBAC Platform

**Hust Power** is a campus utility web application for Hanoi University of Science and Technology (HUST / Đại học Bách khoa Hà Nội) students, counter staff, and administrators, solving lecture-hall and library power-outlet scarcity alongside 100W laptop power-bank and extension-cord lending.

> **Product Brand vs. Infrastructure Naming**: The user-facing application is **Hust Power**. The canonical repository and Docker infrastructure identifiers are standardized to `hust-power` (`D:\GitHub\hust-power-mvp`, Compose `name: hust-power`, network `hust-power-net`, volumes `hust_power_pgdata`/`hust_power_m2_cache`, database/user `hust_power`, cookies `HUST_POWER_SESSION` & `HUST_POWER_REFRESH`, and canonical env vars `HUST_POWER_*`). Internal code-level technical identifiers remain stable for compatibility (`vn.edu.hust.powerlink`, `powerlink-backend`, API field `powerLinkEnabled`, CSS prefix `--pl-*`, `localStorage` `'powerlink.spatial.viewMode'`, `sessionStorage` `'powerlink.oauth.next'`, and two-folder Flyway migrations `schema/V1` + `seed/V2`).

---

## Documentation Suite (English / 日本語 / Tiếng Việt)

| Language | 01. Product Spec | 02. Architecture & Backend | 03. API & Database | 04. Frontend 3D & Design | 05. Docker & Demo Runbook |
| --- | --- | --- | --- | --- | --- |
| **English** | [Product Spec](docs/en/01-product-specification.md) | [Architecture & Backend](docs/en/02-architecture-and-backend.md) | [API & Database](docs/en/03-api-and-database.md) | [Frontend 3D & Design](docs/en/04-frontend-3d-and-design.md) | [Docker & Demo Runbook](docs/en/05-docker-demo-runbook.md) |
| **日本語 (Japanese)** | [製品仕様書](docs/ja/01-product-specification.md) | [アーキテクチャ・バックエンド](docs/ja/02-architecture-and-backend.md) | [API・データベース設計](docs/ja/03-api-and-database.md) | [フロントエンド3D・UI設計](docs/ja/04-frontend-3d-and-design.md) | [Dockerデモ手順書](docs/ja/05-docker-demo-runbook.md) |
| **Tiếng Việt** | [Đặc tả Sản phẩm](docs/vi/01-product-specification.md) | [Kiến trúc & Backend](docs/vi/02-architecture-and-backend.md) | [Đặc tả API & Cơ sở dữ liệu](docs/vi/03-api-and-database.md) | [Giao diện 3D & Thiết kế](docs/vi/04-frontend-3d-and-design.md) | [Hướng dẫn Docker & Demo](docs/vi/05-docker-demo-runbook.md) |

### Technical Governance & Research References

- [Tech Stack Decisions & Pinned Versions](docs/TECH_STACK_DECISIONS.md)
- [Frontend Design Direction, Tokens & Dual 2D/3D Spec](docs/DESIGN_DIRECTION.md)
- [Round 3 External, Product & Campus Research Sources](docs/research/ROUND3_SOURCES.md) (supersedes [Round 2 Sources](docs/research/ROUND2_SOURCES.md) for rev `1273` and Round 3 overhaul)

---

## Current Repository State (`[EXISTS]`)

- **`[EXISTS]` Round 1 Foundation**: Containerized Docker Compose bootstrap (migrated to `name: hust-power`) with `postgres:18.7-alpine3.24` (SCRAM-SHA-256), `backend` (`Spring Boot 4.2.0` on `Java 25`), `frontend` (`React 19.3.1` + `TypeScript 6.0.3` + `Vite 8.4.0` served via non-root `nginx:1.30.8-alpine3.24`), `tokens.css`, Tier 1 custom `24x24` SVGs, and `vi.ts`.
- **`[EXISTS]` Round 2 Full MVP Phase 2**: Complete `backend/`, `frontend/`, `e2e/`, and `compose.yaml` delivering the HUST campus/building/room outlet map, 12-period shift state machine, 100W power-bank lending with atomic PostgreSQL concurrency, security/rate-limiting, trilingual UI (`vi`/`en`/`ja`), zero-warning lint gates, and hardened Nginx/JVM demo stack.
- **`[EXISTS]` Round 3 Full-Stack Overhaul (`M1`–`M5`)**:
  - **Hust Power Rebrand & Bespoke Vector Logo**: `HustPowerLogo.tsx` (`viewBox="0 0 64 64"` Parabol Gate + 100W conduit, `useId()`-safe, SVGO-clean) + adaptive `frontend/public/favicon.svg` + `frontend/index.html` (superseding the Phase 1 root `index.html` prototype in commit `0fe2f51`).
  - **Unified Auth, 3-Role RBAC & Admin Console**: Consolidated Flyway schema (`schema/V1__init_schema.sql` + `schema/V3__hardening_constraints.sql`: `20` tables, `28` explicit indexes, `5` time-order `CHECK` constraints) and seed (`seed/V2__seed_initial_data.sql`: `app_users`, `desk_reports` triage columns + `4` sample reports), `StaffBootstrapInitializer`, strict RBAC across `/api/v1/student/**`, `/api/v1/staff/**`, and `/api/v1/admin/**` (`8` endpoints), plus native History API SPA Router (`17` explicit path routes + `*` wildcard: `/`, `/login`, `/forgot-password`, `/map`, `/map/:buildingCode`, `/map/:buildingCode/:roomCode`, `/lending`, `/staff`, `/staff/terminal`, `/admin`, `/admin/overview`, `/admin/buildings`, `/admin/users`, `/admin/reports`, `/admin/ai`, `/403`, `/404`, plus `*`).
  - **Minimalist Design System, Global Caro/Grid Ban & CSP Fix**: Removed all checkered/grid/graph-paper backgrounds globally (`global.css`, `spatial3d.css`, `brandIntroSplash.css`, and all `ComplexSvg.tsx` schematics — enforced automatically by `antiCaroGuard.test.ts`, while preserving 45-degree color-blind hatch, 3D glass mullions, and chart lines), synchronized `tokens.css` (`#F6F6F3`/`#0B0F17`, `--pl-brand-accent`, `--pl-max-workspace: 1840px`), optimized `1920x1080` (`320px/1fr/380px`, stage `clamp(480px, 62vh, 720px)`) and compact `375x812` mobile chrome, and configured `vite.config.ts` `build.assetsInlineLimit: 0` emitting `182` static `.woff2` files (`0` `CSP font-src 'self'` errors).
  - **Dual 2D Architectural Blueprint + Realistic HUST 3D**: `'2d'` (`CampusBlueprint2D`, `BuildingBlueprint2D`, `RoomBlueprint2D` with `wall-top`/`wall-left`/`wall-right`/`.pl-plug-strip`) and `'3d'` (`CampusScene3D`, `BuildingCutaway3D`, `RoomBlueprint3D` with zero `<gridHelper>`) across **14 HUST buildings** (`4` active: `D9`, `TQB`, `D4`, `TC` + `10` contextual landmarks: `C1`, `C2`, `C7`, `D3`, `D3-5`, `D5`, `D6`, `D7`, `D8`, `B1`), with automatic WebGL/`webglcontextlost`/`ErrorBoundary` fallback directly to `'2d'`.
  - **Google Sheet MVP rev `1273` (`17` sheets) Alignment**: Aligns `FB No.7` 4-channel color-blind legend, `5` counters (`D9-T1`, `TC-T1`, `D4-T1`, `TQB-T3`, `TQB-T4`), `180W` gaming laptop advisory, `10s` QR/MSSV checkout, `5m` Hold + `TQB-T4 -> TQB-T3` suggestion, `2h` countdown + `10m` pre-expiry alert + `+30m/+60m` extend.
- **`[EXISTS]` Round 4 Production VPS Readiness, RFC 7519 JWT/Google Auth, V6 Rich Seed & Minimalist UX (`F2`–`F12`)**:
  - **Repository Migration & 1:1 Env Sync (`F0`, `F2`)**: Migrated canonical repo to `D:\GitHub\hust-power-mvp`, standardized Compose (`name: hust-power`, `hust-power-net`, `hust_power_pgdata`, `hust_power_m2_cache`), database/user `hust_power`, standard local port mapping (`3000`/`8080`/`8000`/`5173`/`5432`, with `ports: !reset []` on `db` in `compose.prod.yaml`), and synchronized `.env.example` & `.env` (`.env.example` expanded to `74` variables in M4.3, then streamlined to **57** base variables with dynamic AI multi-key auto-discovery).
  - **RFC 7519 HS256 JWT + Refresh Rotation & DB Revocation (`F3`, `F7`)**: Replaced 2-part tokens with standard 3-part RFC 7519 `HS256` JWTs (`iss`, `sub`, `iat`, `exp`, `jti`, `role`, `ver`, `type`) via JDK `javax.crypto.Mac` + Jackson 3 (zero new Maven dependencies), delivered via `HUST_POWER_SESSION` (`15m`) + `HUST_POWER_REFRESH` (`7d`) `HttpOnly` cookies and `Authorization: Bearer`, backed by `user_refresh_tokens` family replay detection, `app_users.token_version` revocation, `SecurityConfig` CORS (`HUST_POWER_CORS_ALLOWED_ORIGINS`), and fail-fast `prod` secret/admin guardrails.
  - **Quick Register, Google OAuth2/Sandbox & First-Time Password Setup (`F4`, `F5`)**: Added `POST /api/v1/auth/register` (`ROLE_STUDENT`), `GET /api/v1/auth/providers`, `GET /api/v1/auth/google/authorize` + `/callback` (RS256 JWKS verification via `RestClient` + JDK `Signature`), `POST /api/v1/auth/google` (ID token or non-`prod` `GoogleSandboxModal`), and `POST /api/v1/auth/setup-password` driving the non-dismissible `PasswordSetupModal` when `mustSetPassword: true`.
  - **Consolidated Seed Inventory (`seed/V2__seed_initial_data.sql`)**: Seeds **14 HUST buildings** (`4` active: `D9`, `TQB`, `D4`, `TC` + `10` landmarks), **17 rooms**, **`287` desks** (with `extension_cord_recommended = TRUE` on `CENTER_NO_OUTLET` desks), **`288` outlet ports**, **5 counters** (`TQB-T4 = 0/10`), **46 battery units**, **5 counter staff** (`staff_d9`, `staff_tc`, `staff_d4`, `staff_tqb3`, `staff_tqb4` + `counter_staff`), **6 students** (`20235768`, `20225678`, `20219999`, `20235769`, `20215432`, `20245123`), `admin_hust` (all `!BOOTSTRAP_PENDING!`), historical/active/overdue lending telemetry, and `4` `desk_reports`.
  - **Minimalist UX Redesign (`F9`–`F11`)**: `LanguageSwitcher` compact dropdown (`VI`/`EN`/`JA`), `ThemeToggle` icon switch (`role="switch"`), consolidated Account/Utility Menu in `HeaderBar` (`HealthBadge` surfaced on bar only when `down`), single centered `/login` card (`[Sign In | Quick Register]` tabs, Google button), collapsible report form in `DeskInspectorDrawer`, empty default battery input in `QuickHoldPanel`, streamlined `StaffTerminalPanel`, and create-user modal in `AdminUsersPage`.
  - **Production VPS Overlay & Ops (`F8`)**: Added `compose.prod.yaml` (`ports: !reset []` on `db`/`backend`/`frontend` + `tls-proxy` `nginx:1.30.8-alpine3.24`), `infra/nginx/vps-tls.conf` (HTTP->HTTPS 301, TLS 1.2/1.3, HSTS, ACME webroot), `scripts/backup-db.sh`, and `scripts/restore-db.sh`.
- **`[EXISTS]` Round 5 Auth Polish, 4-Color Google Brand Mark & Forgot/Reset Password (`M1`–`M3`)**:
  - **Two-Folder Odd/Even Flyway & Zero-Dependency JDK 25 Mail**: Pre-deploy migrations consolidated into `schema/V1__init_schema.sql` (odd versions = DDL only) and `seed/V2__seed_initial_data.sql` (even versions = DML only) via `spring.flyway.locations: classpath:db/migration/schema,classpath:db/migration/seed` (`password_reset_tokens` with SHA-256 `token_hash`, `15m` TTL, `max_attempts=5`), pure JDK 25 `JdkSmtpMailSender` (`Socket`/`SSLSocketFactory` + `SSLParameters` HTTPS endpoint ID + `AUTH PLAIN`/`LOGIN` + Base64 MIME + CRLF/NUL guards), `PasswordResetMailService` (`HUST_POWER_MAIL_MODE=sandbox|smtp|disabled` with strict `prod` sandbox suppression and `503 MAIL_DELIVERY_FAILED`), `POST /api/v1/auth/forgot-password` (anti-enumeration `200 OK`), `POST /api/v1/auth/reset-password` (`400 INVALID_RESET_CODE`, `REQUIRES_NEW` lockout, BCrypt update preserving whitespace, `token_version` + `user_refresh_tokens` revocation), `BucketGroup.PASSWORD_RESET` (`15` req/`60s` per IP), and synchronized **57**-variable `.env.example` + `compose*.yaml`.
  - **Official 4-Color Google Mark, Clean Production `/login` & `/forgot-password` (`M2`)**: Added `--pl-brand-google-{blue,green,yellow,red}` tokens + Tier 2 `GoogleBrandMark.tsx`, removed quick-demo disclosures and internal handle placeholders across `vi`/`en`/`ja` (student-only placeholders; empty `StaffLoginCard` default), added `"Quên mật khẩu?"` link next to Password on `/login`, and built the 2-step `/forgot-password` route (`ForgotPasswordPage.tsx`).
  - **Full Verification Baseline**: Verified across `167` main + `36` test Java files (`113` Unit Tests + `66` Testcontainers PostgreSQL `18.7` ITs PASS, `0` lint violations), `76` `ai-service` pytest tests (`5` files), `35` Vitest files / `253` frontend unit tests PASS (including `antiCaroGuard.test.ts`), and `39` E2E files / `288` tests (`npm run test:mock` PASS).
- **`[EXISTS]` Round 10 In-House ISO/IEC 18004 QR Workspace, Staff Camera/Upload Scanner & Interactive Counter Navigation**:
  - **Root npm Workspaces & Zero-Dependency QR Packages (`packages/`)**: Unified root `package.json` (`"workspaces": ["packages/*", "frontend"]`) and `package-lock.json` (`e2e/` isolated) shipping `@hust-power/qr-encoder@1.0.0` (ISO/IEC 18004 Versions 1–40, L/M/Q/H, Numeric/Alphanumeric/UTF-8 Byte, GF(256) `0x11D` Reed-Solomon, 8 masks + penalty evaluation, merged-run SVG `<path>` with `quietZone >= 4`) and `@hust-power/qr-decoder@1.0.0` (`BarcodeDetector` fast path + pure-TS ISO/IEC 18004 decoder with adaptive local/Otsu thresholding, `1:1:3:1:1` finder triplet localization, 4-point perspective sampling, BCH format/version decoding, and GF(256) RS correction), cross-validated against `qrcode@1.5.4` and `jsqr@1.4.0` (`devDependencies` only).
  - **Staff Terminal Camera + Image Upload QR Scanner & Cross-Counter Return (`QrScannerModal`, `qrPayload.ts`, `LendingService`)**: Added `Permissions-Policy: camera=(self), microphone=(), geolocation=()` across Nginx, Spring Security, FastAPI, and E2E mock server; added `QrMatrixSvg` light-background polarity (`--pl-qr-bg`/`--pl-qr-fg` across Light/Dark themes), live `getUserMedia` camera scanning + `"Tải ảnh lên để quét"` (`decodeImageFile`) + HID keyboard-wedge normalization (`powerlink://hold/<pickupCode>/<studentCode>`, legacy `POWERLINK:HOLD:<id>:<pickupCode>`, strict `^PL-\d+$` hold-only guard, and 8-digit MSSV walk-in checkout), cross-counter active/overdue loan return lookup (`getStaffLoans({ studentCode, status: ['ACTIVE', 'OVERDUE'] })`), post-return draft clearing, and `0/0` restock guard.
  - **Interactive Level-2 Building Counter Navigation & Root Docker Context**: Clicking lending counters inside Level-2 `BuildingBlueprint2D` (`<button>` `>= 44px`) or `BuildingCutaway3D` navigates directly to `/lending` with that counter selected; root `.dockerignore`, `frontend/Dockerfile`, and `compose.yaml` (`frontend.build.context: .` and workspace-aware `frontend-dev`) build both QR packages cleanly before `frontend`.

---

## Demo Credentials (`schema/V1` + `seed/V2` & `StaffBootstrapInitializer`)

> Flyway `seed/V2__seed_initial_data.sql` initializes all seeded accounts (`1` `staff_users` + `13` `app_users`) with `!BOOTSTRAP_PENDING!` (zero static BCrypt hashes). `StaffBootstrapInitializer` hydrates demo credentials solely from `.env` (`HUST_POWER_STUDENT_PASSWORD`, `HUST_POWER_STAFF_PASSWORD`, `HUST_POWER_ADMIN_PASSWORD`) when `HUST_POWER_DEMO_SEED_AUTH_ENABLED=true` (local dev/docker). Setting `HUST_POWER_DEMO_SEED_AUTH_ENABLED=false` (default in `prod` / `compose.prod.yaml`) disables seeded student accounts and keeps unconfigured accounts locked; `prod` fails fast if `admin_hust` remains `!BOOTSTRAP_PENDING!` without `HUST_POWER_ADMIN_PASSWORD`.

| Role | Username | Password Source (`.env`) | Authorized Routes & Scope |
| --- | --- | --- | --- |
| **Students** (`STUDENT`) | `20235768`, `20225678`, `20219999`, `20235769`, `20215432`, `20245123` | `HUST_POWER_STUDENT_PASSWORD` (requires `HUST_POWER_DEMO_SEED_AUTH_ENABLED=true`; locked if unset) | `/map`, `/map/:buildingCode/:roomCode`, `/lending` (or register new via `POST /api/v1/auth/register` / Google Sign-In) |
| **Counter Staff** (`STAFF`) | `staff_d9` (`D9-T1`), `staff_tc` (`TC-T1`), `staff_d4` (`D4-T1`), `staff_tqb3` (`TQB-T3`), `staff_tqb4` (`TQB-T4`), `counter_staff` (`D9-T1`) | `HUST_POWER_STAFF_PASSWORD` (locked in `!BOOTSTRAP_PENDING!` when unset) | `/staff`, `/staff/terminal` |
| **System Admin** (`ADMIN`) | `admin_hust` | `HUST_POWER_ADMIN_PASSWORD` (required in `prod`; locked when unset in non-prod) | `/admin`, `/admin/overview`, `/admin/buildings`, `/admin/users`, `/admin/reports`, `/admin/ai` + cross-role oversight |

---

## Overview & Core Capabilities (`[EXISTS]`)

1. **Dual 2D Architectural Blueprint & Realistic HUST 3D Campus**
   - Grounded in HUST's ~26 ha campus (`HUST_CAMPUS_3D`): 5 street axes (`Đại Cồ Việt`, `Giải Phóng`, `Trần Đại Nghĩa`, `Tạ Quang Bửu`, `Lê Thanh Nghị`), 3 gates including `Cổng Parabol` (inset ~20m from Giải Phóng), `Quảng trường C1`, `Hồ Tiền`, `Sân vận động Bách Khoa`, **4 active Hust Power buildings** (`D9`, `TC`, `D4`, `TQB`), and **10 contextual landmarks** (`C1`, `C2`, `C7`, `D3`, `D3-5`, `D5`, `D6`, `D7`, `D8`, `B1`).
   - Lazy-loaded `@react-three/fiber@9.8.2` + `three@0.187.0` and `motion@14.14.0` (`LazyMotion` + `MotionConfig reducedMotion="user"`), persisting `'powerlink.spatial.viewMode'` (`'3d'` default) and falling back seamlessly to `'2d'` blueprint on WebGL failure.
2. **Shift-Aware Outlet Map & Anti-Phantom-Occupancy**
   - Real-time HUST 12-period schedule resolution (`CA_1`–`CA_4`, `SELF_STUDY`, `BETWEEN_SHIFTS`) via injectable `Clock` (`Asia/Ho_Chi_Minh`).
   - Group & port filtering (`onlyAvailable`, `minFreePorts >= 1/2/3`, `outletType`), 1-tap check-in (`IN_USE`), compact pinned bar with 1-tap **"Rời chỗ" (Leave Desk)**, crowd-sourced status verification feeding Admin report triage, nearest free room suggestions, and `FOR UPDATE SKIP LOCKED` end-of-shift auto-reset.
3. **100W Power Bank & Extension Cord Lending Engine**
   - Live inventory across 5 HUST counters (`D9-T1`, `TC-T1`, `D4-T1`, `TQB-T3`, `TQB-T4`) with `100W PD` (`2x USB-C PD + 1x USB-A`) + round-pin adapters + extension cords and explicit `180W` gaming laptop advisory.
   - Single-statement atomic conditional `UPDATE ... RETURNING` for 5-minute Quick Hold (with automatic nearest-counter fallback on `0/10`), 10-second QR/MSSV staff terminal (`checkout`, `return`, `swap`, `restock`), 2-hour (`120m`) live countdown with 10-minute alert, and 1-tap `+30m`/`+60m` extension.
4. **High-Throughput Backend, Explicit RBAC & WCAG 2.2 AA**
   - Java 25 Virtual Threads (JEP 491), bounded HikariCP pool (`16`), PostgreSQL 18.7 Partial & Covering `INCLUDE` indexes, Caffeine + `ShallowEtagHeaderFilter` + Gzip, Bucket4j `429` rate limiting, Spring Security RBAC + IDOR checks, and RFC 9457 `ProblemDetail`.
   - Trilingual live UI (`vi` default with full diacritics, `en`, `ja`), static `@fontsource/*` fonts (`0` CDN requests, `0` CSP errors), bespoke Tier 2 `HustPowerLogo` + Tier 1 (`24x24`) SVGs (zero emoji, zero external icon packs), `FB No.7` 4-channel color-blind legend, and 4-device responsive UX (`375x812`, `768x1024`, `1024–1439px`, `1440–1920px+`).

---

## System & Microservice Gateway Architecture

```mermaid
flowchart LR
  Browser["Browser Client - React 19.3 / TS 6.0 / R3F 3D + 2D"] -->|"HTTPS 443 Prod or HTTP 3000 Local"| Gateway["Nginx Gateway / tls-proxy 1.30.8"]
  Gateway -->|"/ Static Assets + SPA fallback"| Frontend["Static Vite Bundle + 182 WOFF2 Fonts"]
  Gateway -->|"/api/v1/ai/* SSE proxy_buffering off"| AiService["Python 3.12 FastAPI ai-service :8000"]
  Gateway -->|"/api/* & /actuator/health"| Backend["Spring Boot 4.2.0 Core :8080 - Java 25"]
  Backend -->|"HikariCP max 16 / SCRAM-SHA-256"| DB[("PostgreSQL 18.7 :5432 - 20 Tables, 28 Indexes - schema/V1,V3 + seed/V2")]
  AiService -->|"psycopg3 Pool & JWT Verify"| DB
  AiService -->|"Zero-Trust Caller Bearer Forward"| Backend
  AiService -->|"9Router 6-Tier Dynamic Keys"| Providers["Groq / OrcaRouter / OpenRouter"]
```

### End-to-End Request & AI Agent Flow

```mermaid
flowchart TB
  User(["Student / Staff / Admin"]) --> Splash["BrandIntroSplash 3-Phase Kinetic Reveal z-95"]
  Splash --> Auth["/login or /forgot-password - HS256 JWT + Refresh - No AI Widget"]
  Auth --> Workspace["Authenticated Workspace - 3-Level Spatial Map + 100W Lending"]
  Workspace --> Robot["AiRobotTrigger 3D R3F / 2D SVG - Authenticated Only"]
  Robot --> Popup["AiAssistantDrawer Compact 53px Header / >=72% Chat Viewport z-55"]
  Popup -->|"POST /api/v1/ai/chat SSE"| ReAct["ReAct Loop + RTK Compressor"]
  ReAct -->|"Read Tools parallel"| ReadApi["GET /api/v1/rooms & /counters"]
  ReAct -->|"Mutation Tool"| Pending["HMAC-SHA256 pendingAction PENDING"]
  Pending -->|"User Click Confirm"| Confirm["POST /api/v1/ai/actions/confirm"]
  Confirm -->|"IDOR + Atomic Claim -> Caller JWT"| WriteApi["POST /api/v1/student or /staff or /admin"]
```

---

## Verified Tech Stack Summary

| Layer | Round 1–3 Baseline | Round 4–5 Production VPS, Auth Polish & AI Microservice Upgrade (Pinned) |
| --- | --- | --- |
| **Database** | `postgres:18.7-alpine3.24` (SCRAM-SHA-256), Flyway `12.11.0` (`spring.flyway.locations: classpath:db/migration/schema,classpath:db/migration/seed`) | Odd/Even Two-Folder Consolidation: `schema/V1__init_schema.sql` (`20` tables, `27` explicit indexes, `ai_config.guest_chat_enabled BOOLEAN NOT NULL DEFAULT FALSE`) + `seed/V2__seed_initial_data.sql` (`14` buildings, `5` shifts, `17` rooms, `287` desks, `288` ports, `5` counters, `46` batteries, `!BOOTSTRAP_PENDING!` accounts, `ai_config`, `rtk_stats`) + `schema/V3__hardening_constraints.sql` (`ux_power_loans_active_battery` + `5` time-order `CHECK` constraints = `28` indexes); future `V5`/`V7` DDL in `schema/`, `V4`/`V6` DML in `seed/` |
| **Backend** | `Java 25.0.5.1+2` (Temurin), `Spring Boot 4.2.0` (`webmvc`, `data-jpa`, `actuator`, `security`, `cache` + `caffeine:3.3.1`, `bucket4j:8.23.0`) | Zero new Maven deps: RFC 7519 HS256 JWT (`Mac`), Google RS256 JWKS (`RestClient` + `Signature`), JDK 25 `JdkSmtpMailSender` (`Socket`/`SSLSocketFactory` + TLS/STARTTLS), `/forgot-password` & `/reset-password`, `BucketGroup.PASSWORD_RESET` |
| **Backend Lint** | Maven `3.10.2` | `-Xlint:all,-processing -Werror`, Checkstyle `14.5.0`, SpotBugs `4.10.5` (ASM `9.11+`), PMD `7.30.0` (`0 errors, 0 warnings`) |
| **AI Service** | — | `python:3.12.16-slim-bookworm` (non-root `appuser`), `fastapi@0.165.0`, `uvicorn@0.55.0`, `pydantic@2.14.4`, `httpx@0.29.0`, `psycopg@3.3.9`, `PyJWT@2.15.1`, 6-tier Groq/OrcaRouter/OpenRouter dynamic multi-key pool (`GROQ_API_KEY*`, `ORCAROUTER_API_KEY*`, `OPENROUTER_API_KEY*`), `RtkCompressor`, authenticated 3-role RBAC (`ROLE_STUDENT`/`ROLE_STAFF`/`ROLE_ADMIN`; `401 UNAUTHORIZED_STAFF` on unauthenticated `/chat`, `/history`, `/actions/confirm`; `guest_chat_enabled=FALSE`), `pytest@9.2.0` + `ruff@0.17.6` |
| **Frontend** | `React 19.3.1`, `TypeScript 6.0.3`, `Vite 8.4.0`, `Vitest 5.1.2`, `SVGO 4.1.0`, `three@0.187.0`, `@react-three/fiber@9.8.2`, `motion@14.14.0`, `@fontsource/*@5.3.0` | Clean `/login` + `/forgot-password` + `PasswordSetupModal`, 3-phase kinetic `BrandIntroSplash`, authenticated-only `AiRobotTrigger` + `AiAssistantDrawer`, `/admin/ai`, `45` Tier-1 icons (`pl-camera`/`pl-upload`), `17` explicit routes (`*` wildcard), in-house `@hust-power/qr-encoder@1.0.0` & `@hust-power/qr-decoder@1.0.0` (`0` runtime deps), `QrScannerModal` (camera + image upload + wedge), interactive Level-2 counter navigation |
| **Frontend Lint** | `tsc --noEmit` | `eslint@9.39.5` + `typescript-eslint@8.74.0` + `react-hooks@7.1.1` + `jsx-a11y@6.10.2` (`--max-warnings=0`) across root `packages/*` and `frontend/` |
| **Infra & Proxy** | Docker Compose (`name: hust-power`), `nginx:1.30.8-alpine3.24` (non-root) | `compose.prod.yaml` (`ports: !reset []` + `db` `expose: ["5432"]` + `tls-proxy`), `/api/v1/ai/*` SSE proxy, `Permissions-Policy: camera=(self)`, root `.dockerignore` + repo-root `frontend/Dockerfile` workspace build, `scripts/backup-db.sh` & `scripts/restore-db.sh` |

---

## One-Command Docker Quick Start (`compose.yaml`, `name: hust-power`)

### Prerequisites

- Docker Desktop / Docker Engine with Compose V2 (`docker compose version`)
- Free host ports matching `.env.example` (default: `FRONTEND_PORT=3000`, `FRONTEND_DEV_PORT=5173`, `BACKEND_PORT=8080`, `BACKEND_DEV_PORT=8081`, `AI_SERVICE_PORT=8000`, `AI_SERVICE_DEV_PORT=8001`, `POSTGRES_PORT=5432`; stop any host PostgreSQL service occupying `:5432` before running local Compose)
- Optional for local non-container checks: Java `25`, Maven `3.10.2`, Node.js `26.13.1` LTS

### Local Demo Stack

```bash
cp .env.example .env
docker compose up -d --build --wait
```

Flyway two-folder migrations (`schema/V1__init_schema.sql` and `seed/V2__seed_initial_data.sql`) run automatically on startup, booting the stack pre-seeded with all 14 HUST buildings (`D9`, `TC`, `D4`, `TQB` active), 17 rooms, 5 shifts, 287 desks, 288 outlet ports, 5 100W lending counters (`TQB-T4 = 0/10`), 46 battery units, 5 counter staff accounts + `counter_staff`, 6 students, `admin_hust` (hydrated from `.env`), password reset token store, AI microservice tables (`ai_config` with `guest_chat_enabled=FALSE`, `rtk_stats`, `ai_conversations`, `ai_messages`, `ai_usage_logs`), sample holds/loans, and `4` `desk_reports`.

Verify health and runtime:

```bash
docker compose ps
curl -i http://localhost:8080/api/health
curl -i http://localhost:8080/actuator/health
curl -i http://localhost:8000/api/v1/ai/health
curl -i http://localhost:3000/api/health
curl -i http://localhost:3000/api/v1/ai/health
```

Open `http://localhost:3000` (plays the kinetic `BrandIntroSplash` and routes to `/login`, where the AI widget remains hidden until authenticated) in a browser.

### Production VPS Deployment (`compose.prod.yaml`)

1. Copy `.env.example` to `.env`, set `SPRING_PROFILES_ACTIVE=prod` (or use `compose.prod.yaml` which sets `HUST_POWER_PROD_*` overrides for `hustpower.id.vn`), generate CSPRNG secrets (`openssl rand -hex 32`) for `POSTGRES_PASSWORD` and `HUST_POWER_AUTH_SECRET`, set strong `HUST_POWER_ADMIN_PASSWORD` and `HUST_POWER_STAFF_PASSWORD`, configure `HUST_POWER_PROD_PUBLIC_URL=https://hustpower.id.vn`, `HUST_POWER_PROD_CORS_ALLOWED_ORIGINS=https://hustpower.id.vn,https://www.hustpower.id.vn`, `HUST_POWER_COOKIE_SECURE=true`, `HUST_POWER_DEMO_SEED_AUTH_ENABLED=false`, configure Google OAuth2 (`HUST_POWER_PROD_GOOGLE_MODE=oauth2`, `HUST_POWER_GOOGLE_CLIENT_ID`, `HUST_POWER_GOOGLE_CLIENT_SECRET`, `HUST_POWER_PROD_GOOGLE_REDIRECT_URI`), and configure SMTP mail (`HUST_POWER_PROD_MAIL_MODE=smtp`, `HUST_POWER_SMTP_HOST`, `HUST_POWER_SMTP_PORT`, `HUST_POWER_SMTP_USERNAME`, `HUST_POWER_SMTP_PASSWORD`, `HUST_POWER_SMTP_FROM`).
2. Place `fullchain.pem` and `privkey.pem` in `infra/nginx/certs/` (or point `HUST_POWER_TLS_CERT_DIR` to `/etc/letsencrypt/live/<domain>`).
3. Launch with the production overlay (locks `db`/`backend`/`frontend` off `0.0.0.0` via `ports: !reset []` and exposes only `tls-proxy` on `80`/`443`):

   ```bash
   docker compose -f compose.yaml -f compose.prod.yaml up -d --build --wait
   ```

4. Back up and restore PostgreSQL (`hust_power`) safely with checksum verification:

   ```bash
   ./scripts/backup-db.sh
   ./scripts/restore-db.sh backups/hust_power_<UTC_TIMESTAMP>.dump --yes
   ```

See [Docker & VPS Runbook](docs/en/05-docker-demo-runbook.md) (or [VI](docs/vi/05-docker-demo-runbook.md) / [JA](docs/ja/05-docker-demo-runbook.md)) for the full 57-variable `.env.example` (+ dynamic `*_API_KEY*` multi-key discovery) + VPS override reference and TLS/ACME setup.

### Development Profile (Hot Reload)

```bash
docker compose --profile dev up -d --build --wait
```

- Vite HMR dev server: `http://localhost:5173` (proxies `/api/v1/ai/*` to `http://ai-service:8000` and `/api/*` + `/actuator/*` to `http://backend:8080`)
- Maven `spring-boot:run` loop: `http://localhost:8081`
- Uvicorn `--reload` AI microservice dev loop: `http://localhost:8001`

### Stop & Clean Teardown

- **Stop containers (preserve PostgreSQL data in `hust_power_pgdata`)**:

  ```bash
  docker compose down
  ```

- **Stop containers and wipe all `hust-power` project volumes (`hust_power_pgdata`, `hust_power_m2_cache`)**:

  ```bash
  docker compose --profile dev down -v
  ```

> Always run `docker compose` from `D:\GitHub\hust-power-mvp` (`name: hust-power`). Never run `docker system prune` if unrelated containers share the host.

---

## Standard Ports Table

| Service | Container Port | Default Host Port (`.env.example`) | Compose Fallback | Host Binding / Notes | Purpose |
| --- | --- | --- | --- | --- | --- |
| `db` | `5432` | `5432` | `5432` | `127.0.0.1` / localhost (`5432:5432` locally; `ports: !reset []` + `expose: ["5432"]` in `compose.prod.yaml`) | PostgreSQL `18.7` (`hust_power`, SCRAM-SHA-256) |
| `backend` | `8080` | `8080` | `8080` | `127.0.0.1` / localhost | Spring Boot `4.2.0` compiled runtime |
| `frontend` | `80` | `3000` | `3000` | `127.0.0.1` / localhost | Nginx static bundle + SPA fallback + `/api` & `/api/v1/ai` proxy |
| `ai-service` | `8000` | `8000` | `8000` | `127.0.0.1` / localhost | Python 3.12 FastAPI HustPower AI microservice (Groq/OrcaRouter/OpenRouter) |
| `frontend-dev` (`dev`) | `5173` | `5173` | `5173` | `127.0.0.1` / localhost | Vite HMR dev server |
| `backend-dev` (`dev`) | `8080` | `8081` | `8081` | `127.0.0.1` / localhost | Maven `spring-boot:run` dev loop |
| `ai-service-dev` (`dev`) | `8000` | `8001` | `8001` | `127.0.0.1` / localhost | Uvicorn `--reload` AI microservice dev loop |
| `tls-proxy` (`prod`) | `80` / `443` | `80` / `443` (`HUST_POWER_TLS_*`) | `80` / `443` | Public `0.0.0.0` | VPS HTTPS termination (`vps-tls.conf` for `hustpower.id.vn`) |

---

## Quality, Lint & Verification Commands

- **Backend (`backend/`)** (`116` Unit Tests + `67` Testcontainers PostgreSQL `18.7` ITs):

  ```bash
  cd backend && mvn -B clean verify
  ```

  Enforces `-Xlint:all,-processing -Werror`, Checkstyle `14.5.0`, SpotBugs `4.10.5`, PMD `7.30.0` (`0 errors, 0 warnings`), and multi-threaded concurrency + `EXPLAIN (ANALYZE, BUFFERS)` verification.

- **QR Workspace Packages & Frontend (`packages/*`, `frontend/`)** (`@hust-power/qr-encoder` `6` tests + `@hust-power/qr-decoder` `10` tests + Frontend `37` Vitest files, `266` tests):

  ```bash
  npm ci
  npm run build:packages && npm run typecheck:packages && npm run lint:packages && npm run test:packages
  npm --workspace=frontend exec -- tsc --noEmit && npm run lint --workspace=frontend && npm run svgo:check --workspace=frontend && npm test --workspace=frontend && npm run build --workspace=frontend
  ```

  Enforces ESLint (`--max-warnings=0`, `0 errors, 0 warnings`) across `packages/*` and `frontend/`, strict TypeScript `6.0.3`, SVGO Tier 1/2 validation, global anti-caro/grid guard (`antiCaroGuard.test.ts`), ISO/IEC 18004 QR round-trip + cross-validation (`qrcode` & `jsqr`), Vitest (`node:26.13.1`), and static `@fontsource/*` `.woff2` emission (`build.assetsInlineLimit: 0`). Docker builds run from repository root context (`.dockerignore` + `frontend/Dockerfile`) so `@hust-power/qr-encoder` and `@hust-power/qr-decoder` build deterministically prior to Vite bundling.

- **AI Service (`ai-service/`)** (`77` pytest tests across `5` test files):

  ```bash
  cd ai-service && ruff check . && ruff format --check --diff . && pytest -v
  ```

- **Opaque-Box E2E Suite (`e2e/`)** (`40` files, `291` tests: `9` Infra Smoke + `104` Tier 1 + `109` Tier 2 + `24` Tier 3 + `20` Tier 4 + `25` Tier 5):

  ```bash
  cd e2e && npm run typecheck && npm run lint && npm run test:mock
  ```

  Run `cd e2e && npm test` against the live Docker Compose stack (`http://localhost:3000`).

---

## Repository Layout

```text
hust-power-mvp/
├── ai-service/               # Python 3.12 + FastAPI + Groq/OrcaRouter/OpenRouter AI microservice (8000)
├── backend/                  # Java 25 + Spring Boot 4.2.0 + Flyway schema/V1 + seed/V2 + Testcontainers
├── packages/                 # Root npm workspaces: @hust-power/qr-encoder & @hust-power/qr-decoder (0 runtime deps)
├── frontend/                 # React 19.3 + TS 6.0 + Vite 8.4 + Router + Dual 2D/3D + QR Scanner + AI Drawer + Nginx
├── e2e/                      # Opaque-box E2E suite (Smoke & Tiers 1–5; isolated package.json)
├── infra/nginx/              # VPS TLS reverse proxy config (vps-tls.conf) & README
├── scripts/                  # PostgreSQL backup-db.sh & restore-db.sh
├── docs/
│   ├── en/                   # English documentation suite (01..05)
│   ├── ja/                   # Japanese documentation suite (01..05)
│   ├── vi/                   # Vietnamese documentation suite (01..05)
│   ├── research/             # ROUND1_SOURCES.md, ROUND2_SOURCES.md, ROUND3_SOURCES.md
│   ├── DESIGN_DIRECTION.md   # W3C DTCG tokens, 26-pair WCAG matrix, Dual 2D/3D, SVGs, UX R4–R5
│   └── TECH_STACK_DECISIONS.md
├── .dockerignore             # Scopes root Docker context to package*.json, packages/, and frontend/
├── compose.yaml              # Docker Compose Spec (name: hust-power; root frontend build context)
├── compose.prod.yaml         # VPS TLS overlay (tls-proxy, prod profile, port reset)
├── eslint.config.mjs         # Root ESLint flat config for packages/*/src/**/*.ts
├── package.json              # Root npm workspaces (packages/*, frontend)
├── package-lock.json         # Unified workspace lockfile
└── .env.example              # 57-variable local & VPS environment template (with dynamic AI multi-key discovery)
```

---

## Troubleshooting

- **Windows host `:5432` or port conflict**: Local `compose.yaml` publishes `${POSTGRES_PORT:-5432}:5432` (while `compose.prod.yaml` resets `ports: !reset []` + `expose: ["5432"]` on VPS). If a local Windows PostgreSQL service occupies `:5432`, stop it (set to Manual startup) or adjust `POSTGRES_PORT` / other host ports in `.env`, and inspect `netsh interface ipv4 show excludedportrange protocol=tcp`.
- **`POSTGRES_PASSWORD must be set in .env`**: Ensure `.env` exists at repository root (`cp .env.example .env`).
- **`prod` startup refuses weak secret or pending admin bootstrap**: In `SPRING_PROFILES_ACTIVE=prod`, `HUST_POWER_AUTH_SECRET` must be `>= 32` characters and `HUST_POWER_ADMIN_PASSWORD` must be set if `admin_hust` is in `!BOOTSTRAP_PENDING!` state.
- **Database schema/cluster reset**: Run `docker compose --profile dev down -v` and start fresh with `docker compose up -d --build --wait`.
- **Inspect live container logs**: `docker compose logs -f db backend ai-service frontend`.
