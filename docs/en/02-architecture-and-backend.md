<!-- cspell:words onnxruntime onnx dfine pyyaml opencv PDPL -->
# 02 — System Architecture & Backend Design (`docs/en/02-architecture-and-backend.md`)

**Navigation**: [README](../../README.md) | [01. Product Spec](01-product-specification.md) | **02. Architecture & Backend** | [03. API & Database](03-api-and-database.md) | [04. Frontend 3D & Design](04-frontend-3d-and-design.md) | [05. Docker & Demo Runbook](05-docker-demo-runbook.md)

---

## 1. System Architecture & `[EXISTS]` Round 1–5 Evolution

**Hust Power** uses a containerized multi-tier architecture scoped under Compose project `hust-power` (`D:\GitHub\hust-power-mvp`, root Java package `vn.edu.hust.powerlink`):

```text
[Student / Staff / Admin Browser]
        |  Local HTTP (3000 -> 80)  OR  VPS HTTPS (443 -> tls-proxy -> frontend/backend)
        v
[Nginx 1.30.8-alpine3.24]  -- Static Vite/React 19.3 + Native History API Router
        |                     Dual 2D Blueprint + R3F 3D + static @fontsource/*.woff2 (lazy ja)
        |                     upstream backend_pool (keepalive 32) + client_max_body_size 4m
        |                     try_files SPA fallback + Gzip + Immutable Cache + OWASP/HSTS Headers
        |--- /api/v1/ai/* SSE proxy (resolver + proxy_buffering off) -> http://ai-service:8000/api/v1/ai/
        |                       [Python 3.12 FastAPI ai-service: Groq/OrcaRouter/OpenRouter + RBAC + RtkCompressor]
        |--- /api/v1/rooms/*/camera*, /events & /api/v1/admin/cameras/* -> http://backend:8080/api/
        |--- /api/* reverse proxy -> http://backend_pool/api/
        v
[Spring Boot 4.2.0 / Java 25 LTS (Build-Time AppCDS .jsa)]
  |-- Vision Proxy & Fusion (HttpClient + HMAC X-Vision-Secret, fail-safe when vision-service is off)
  |-- Java 25 Virtual Threads (JEP 491) + Bounded HikariCP (max 16)
  |-- Spring Security 7.2.0 + CORS (RFC 7519 HS256 JWT: HUST_POWER_SESSION + HUST_POWER_REFRESH, LOCAL auth)
  |-- EmailVerificationService (HUST MSSV & domain allow-list + SHA-256 token + POST /verify-email)
  |-- Cloudinary Avatar Upload/Destroy (RestClient SHA-1 signed HTTP outside @Transactional)
  |-- PasswordResetService + PasswordResetMailService + JdkSmtpMailSender (JDK 25 Socket/TLS)
  |-- Bucket4j 8.23.0 + Caffeine 3.3.1 Rate Limiter (429 + Retry-After) + RefreshTokenService
  |-- Caffeine Cache + ShallowEtagHeaderFilter (304) + Gzip
  |-- @Scheduled Sweepers (FOR UPDATE SKIP LOCKED) + Clock (Asia/Ho_Chi_Minh)
        |  JDBC (PostgreSQL 42.7.14, SCRAM-SHA-256, port 5432, DB hust_power)
        v
[PostgreSQL 18.7-alpine3.24 (Container-Tuned)]
  |-- Flyway 12.11.0 (schema/V1..V19 + seed/V2..V18 + prod/V8)
  |-- Atomic UPDATE ... RETURNING, user_refresh_tokens, password_reset_tokens, email_verification_tokens, ai_* tables
```

### 1.1 Overall System & Microservice Gateway Diagram

```mermaid
flowchart TB
  Browser["Browser Client - React 19.3 / Vite 8.4"] -->|"HTTP :3000 or HTTPS :443"| Nginx["Nginx 1.30.8 / tls-proxy"]
  Nginx -->|"/ Static SPA + WOFF2 (lazy ja)"| Assets["Vite Static Bundle + CSP/OWASP Headers"]
  Nginx -->|"/api/v1/ai/* SSE proxy_buffering off"| AiSvc["FastAPI ai-service :8000 - Python 3.12"]
  Nginx -->|"/api/* & /actuator/health (keepalive 32)"| CoreSvc["Spring Boot 4.2.0 :8080 - Java 25 AppCDS"]
  AiSvc -->|"9Router 6-Tier Dynamic Keys"| LLM["Groq / OrcaRouter / OpenRouter"]
  AiSvc -->|"Caller JWT Forward"| CoreSvc
  AiSvc -->|"psycopg3 Pool"| PG[("PostgreSQL 18.7 :5432 - 24 Tables - V1..V26")]
  CoreSvc -->|"HikariCP max 16 / SCRAM-SHA-256"| PG
  CoreSvc -.->|"Internal HTTP + HMAC (optional, fail-safe)"| VisionSvc["FastAPI vision-service :8002 - ONNX D-FINE-N"]
```

### 1.2 Vision AI Sidecar Microservice (`vision-service`, Round 28)

- **Fault-Isolated Sidecar (`vision-service` :8002 / dev :8003)**: `python:3.12.16-slim-bookworm` runs `onnxruntime==1.24.4` (intra/inter-op thread cap for 2-vCPU VPS targets) and `D-FINE-N` (`dfine-nano-coco` FP32 `15.26 MiB`, `model.onnx`) together with `opencv-python-headless==5.1.0.95` (unmodified LGPL-2.1 FFmpeg dynamic wheel) and `PyYAML==6.0.3` for normalized polygon calibration (`calibration/d4_201.yaml`).
- **Fail-Closed Privacy Guardrails (PDPL `91/2025/QH15`)**: Demo-only streaming (`source_kind='DEMO'`) displays the mandatory `"Video minh họa"` badge; any non-demo feed enforces server-side face/person blur or refuses streaming with `503 Service Unavailable`, and zero live camera feeds or `.onnx`/`.mp4` blobs exist in Git or CI.
- **Security & Priority State Fusion**: `vision-service` has zero direct PostgreSQL access and communicates internally with `backend` via HMAC-SHA256 `X-Vision-Secret`. `backend` owns `room_cameras`, `vision_desk_states`, and `vision_audit_events` (`V25`/`V26`), serves `GET /api/v1/rooms/{code}/camera`, `camera/stream` (`Range`/`206`), and room-scoped SSE `/events` strictly via `HttpOnly` cookie `HUST_POWER_SESSION` (never URL tokens), and prioritizes `MAINTENANCE` and `STUDENT` check-ins above `CAMERA` occupancy. `backend` does **not** depend on `vision-service` for startup or core availability.

### Codebase Boundary (`Round 1` -> `Round 2` -> `Round 3` -> `Round 4` -> `Round 5` -> `Microservice & Flyway Consolidation`)

| Component | `[EXISTS]` Round 1–2 Baseline | `[EXISTS]` Round 3–5 & Pre-Deploy Consolidation (`M1` + `F2`–`F8` + `R5` + `Flyway 2-Folder`) |
| --- | --- | --- |
| `backend/pom.xml` | `spring-boot-starter-parent:4.2.0`, Java `25`, `flyway-database-postgresql:12.11.0`, `validation`, `security`, `cache` + `caffeine:3.3.1`, `bucket4j_jdk17-*:8.23.0`, `springdoc-openapi:3.2.1`, `testcontainers-postgresql:2.0.5`, `-Xlint:all,-processing -Werror`, Checkstyle `14.5.0`, SpotBugs `4.10.5`, PMD `7.30.0`. | Zero new dependencies added (RFC 7519 JWT and SMTP/TLS mail use JDK `Mac`/`Socket`/`SSLSocketFactory`, Spring `RestClient`, and Jackson 3); maintains `0 errors, 0 warnings` across all compiler and static analysis gates. |
| `backend/src/...` | Capability slices under `vn.edu.hust.powerlink`: `config/`, `security/`, `common/`, `topology/`, `outlet/`, `lending/`, `scheduler/`. | Adds `admin/`, `AppUserEntity`/`AppUserRepository`, `AuthController`, `BearerAuthFilter`, `StaffBootstrapInitializer`, `StudentIdentityResolver`, `BuildingArchitecturalCueRegistry`, `ProblemLocalization`, `HustStudentCode`/`HustStudentCodeValidator`, `TokenService`, `RefreshTokenService`, `EmailVerificationService`, `EmailVerificationTokenEntity`/`Repository`, `TokenCleanupSweeper`, `AuthService`, `SecurityConfig` CORS, `PowerlinkSecurityProperties`, `application-prod.yml`, `mail/` (`PowerlinkMailProperties`, `MailMessage`, `MailDeliveryException`, `MailSender`, `JdkSmtpMailSender`, `PasswordResetMailService`), `PasswordResetTokenEntity`/`Repository`, `PasswordResetService`, `PasswordResetController` (`/forgot-password`, `/reset-password`), `PasswordResetInvalidException`, `BucketGroup.PASSWORD_RESET`, `LendingService.normalizeCheckoutLookup` (`HOLD_URI`, `LEGACY_HOLD_URI`, `PICKUP_CODE` hold-only guard, `STUDENT_CODE` walk-in) + `LendingRepository.findStudentCodeByQrOrPickup`, and `SecurityHeaders` `Permissions-Policy: camera=(self)`. Flyway migrations follow the two-folder odd/even split under `db/migration/schema/` (`V1..V19` DDL) and `db/migration/seed/` (`V2..V18` DML). |

### Clean Code & Layering Rules (`[TARGET]`)

- **Thin Controllers**: Only HTTP binding, `@Valid` validation, and delegation to services. Zero SQL or business rules in controllers.
- **Constructor Injection Only**: Single-constructor Spring beans omit redundant `@Autowired`; zero field injection.
- **Deterministic Time**: All shift boundaries, hold expirations, loan countdowns, and auto-resets inject `java.time.Clock` normalized to `ZoneId.of("Asia/Ho_Chi_Minh")`.
- **Cleanliness**: Zero magic numbers, zero `System.out.println`, zero dead code or `TODO` stubs, English *why* comments only.

---

## 2. High-Throughput Concurrency & Resource Efficiency

### 2.1 Java 25 Virtual Threads (JEP 491)

- Enabled via `spring.threads.virtual.enabled=true`.
- **Why Java 25 LTS**: OpenJDK **JEP 491** ("Synchronize Virtual Threads without Pinning") allows virtual threads to unmount cleanly even inside `synchronized` blocks used by legacy JDBC drivers and connection pools, eliminating carrier-thread starvation under bursty campus check-in and lending traffic.
- **No Artificial Throttling**: Hust Power never uses `Thread.sleep` or artificial CPU/RAM caps to simulate load safety; throughput is achieved through short non-blocking request handlers, fast SQL, and caching.

### 2.2 Bounded HikariCP Pool & Transaction Hygiene

Scaling HikariCP connections to match Virtual Thread counts degrades PostgreSQL performance due to context switching and lock contention. Hust Power sizes the pool strictly by PostgreSQL capacity (`(DB_CPU_Cores * 2) + Effective_Spindle_Count`):

```yaml
spring:
  threads:
    virtual:
      enabled: true
  datasource:
    hikari:
      maximum-pool-size: 16
      minimum-idle: 4 # application.yml default; compose.yaml sets HIKARI_MINIMUM_IDLE=16
      connection-timeout: 3000
      leak-detection-threshold: 5000 # dev/test guardrail
  jpa:
    open-in-view: false
    hibernate:
      ddl-auto: validate
```

- **`open-in-view: false`** (`[EXISTS]`): Prevents holding scarce JDBC connections across view/JSON serialization.
- **Ultra-Short `@Transactional` Scopes**: Transactions execute strictly local SQL operations (never outbound HTTP calls).
- **PostgreSQL Session Guardrails**: Enforce `idle_in_transaction_session_timeout = 15s` and `lock_timeout = 3s` so stalled clients never wedge inventory rows.

---

## 3. PostgreSQL 18.7 Migrations, Race-Free SQL & Indexing (`[TARGET]`)

### 3.1 Two-Folder Odd/Even & Immutable Flyway Discipline (`12.11.0`, `schema/V1` + `seed/V2`)

- Spring Boot 4.x modularized Flyway into `spring-boot-starter-flyway`, paired with `org.flywaydb:flyway-database-postgresql:12.11.0` for PostgreSQL 18 dialect support and configured via `spring.flyway.locations: classpath:db/migration/schema,classpath:db/migration/seed`.
- **Two-Folder Odd/Even Split**:
  - `db/migration/schema/` (odd versions `V1, V3, V5...`, DDL only): `schema/V1__init_schema.sql` consolidates all `20` tables, `CHECK` constraints, foreign keys, `27` explicit partial/unique/covering `INCLUDE` indexes, and `ai_config.guest_chat_enabled BOOLEAN NOT NULL DEFAULT FALSE`; `schema/V3__hardening_constraints.sql` adds partial unique index `ux_power_loans_active_battery` (`28` indexes total) plus `5` time-order `CHECK` constraints (`chk_class_shifts_time_order`, `chk_desk_sessions_time_order`, `chk_power_holds_time_order`, `chk_power_loans_time_order`, `chk_user_refresh_tokens_time_order`).
  - `db/migration/seed/` (even versions `V2, V4, V6...`, DML only): `seed/V2__seed_initial_data.sql` seeds `14` buildings (`4` active `D9`/`TQB`/`D4`/`TC` + `10` landmarks), `5` `class_shifts`, `17` `rooms`, `287` `desks` (all `CENTER_NO_OUTLET` marked `extension_cord_recommended = TRUE`), `288` `outlet_ports`, `1` `desk_session`, `5` `lending_counters` (`TQB-T4 = 0/10`), `46` `battery_units` (`-07` `CHARGING` units preserving `AVAILABLE` counts), `1` `staff_users` + `13` `app_users` with `!BOOTSTRAP_PENDING!`, `3` `power_holds`, `4` `power_loans`, `4` `desk_reports`, `ai_config(id=1, guest_chat_enabled=FALSE)`, and `rtk_stats(id=1)`.
- **Immutability Rule**: Every applied migration (`V1`–`V17` and `prod/V8`) is strictly immutable (never edited or renamed): DDL migrations advance via odd versions (`schema/V5`, `V7`, `V9`, `V11`, `V13`, `V15`, `V17`, and `schema/V19` dropping legacy external-provider artifacts and validating `chk_app_users_auth_provider CHECK (auth_provider IN ('LOCAL'))` via `NOT VALID` + `VALIDATE CONSTRAINT`), and seed/backfill migrations advance via even versions (`seed/V6`, `V10`, `V14`, and `seed/V18` converting legacy external-provider rows to `'LOCAL'` while preserving `email_verified` and clearing pending challenge rows).

### 3.2 Zero-Oversell Concurrency Patterns (Eliminating TOCTOU)

Read-check-then-write in Java (`findById` -> `if (available > 0)` -> `save`) is strictly banned for inventory and desk ports.

1. **Single-Statement Conditional Atomic Update (Quick Hold, Check-In, Checkout, Extend)**:
   Under PostgreSQL `READ COMMITTED`, Hust Power executes single-statement conditional updates:

   ```sql
   UPDATE lending_counters
   SET available_batteries = available_batteries - 1
   WHERE id = :counterId
     AND available_batteries > 0
   RETURNING available_batteries;
   ```

   PostgreSQL acquires the row lock and re-evaluates `WHERE available_batteries > 0` after any concurrent transaction commits, guaranteeing **zero negative stock** (backed by database `CHECK (available_batteries >= 0)`). Equivalent atomic predicates protect `available_extension_cords > 0` and `free_ports >= :portCount`.
2. **Non-Blocking Scheduled Sweepers (`FOR UPDATE SKIP LOCKED`)**:
   Background tasks that expire 5-minute Quick Holds (`status = 'HELD' AND expires_at < :now`) or reset end-of-shift lecture desks batch-claim rows without blocking active student requests:

   ```sql
   SELECT id, counter_id, need_extension_cord
   FROM power_holds
   WHERE status = 'HELD' AND expires_at < :now
   ORDER BY id ASC
   LIMIT 100
   FOR UPDATE SKIP LOCKED;
   ```

3. **Deterministic Lock Ordering (`ORDER BY id ASC`)**:
   Multi-row mutations (battery `swap`, `hold -> loan` checkout, desk `leave` + session update) lock rows in ascending `id` order to eliminate deadlocks.

### 3.3 Partial & Covering `INCLUDE` Indexes

- **Partial Indexes**: Compact, cache-resident indexes over hot subsets (`WHERE status IN ('HELD', 'ACTIVE')`, `WHERE status = 'HELD'`, `WHERE status = 'ACTIVE'`), plus partial unique indexes limiting each `student_code` to at most `1` active hold, `1` active loan, and `1` active desk session.
- **Partial & Covering Indexes (`INCLUDE`)**: Include read-mostly columns on room/desk/counter/port lookups (`schema/V1` + `[TARGET]` `schema/V5__performance_indexes.sql` adding `idx_outlet_ports_desk_cover`, `idx_power_loans_active_counter_checkout`, and `idx_power_holds_active_qr_lower`) so PostgreSQL 18.7 serves hot queries via **Index-Only Scan** (`EXPLAIN (ANALYZE, BUFFERS)` verified).
- **Round 11 SQL & Sweeper Efficiency (`[TARGET]`)**: Push `buildingId` predicates before desk/port aggregation in `TopologyQueryRepository` and `DeskMutationRepository`, replace 16 scalar subqueries in `AdminRepository.OVERVIEW_SQL` with per-table `FILTER (WHERE ...)` CTEs, batch `DeskAutoResetSweeper` port releases with per-desk `ROW_NUMBER()` limits, and consolidate `ai-service` `usage_service.py` analytics queries.

---

## 4. Multi-Layer Caching, ETag & Compression (`[TARGET]`)

| Layer | Technology | Behavior & Invalidation |
| --- | --- | --- |
| **In-Memory Cache** | `spring-boot-starter-cache` + synchronous `CaffeineCacheManager` (`Caffeine 3.3.1`) | Configured in `application.yml` and `CacheConfig` for `buildings`, `shifts`, `rooms`, and `counters` (`maximumSize=1000`, `expireAfterWrite=60s`, `setAllowNullValues(false)`, `recordStats()`); explicit `@CacheEvict` clears affected entries immediately on desk check-in/leave/report or counter mutations. |
| **HTTP Conditional Caching** | `ShallowEtagHeaderFilter` | Applied to GET `/api/v1/**` read routes; `SecurityConfig` disables default `no-store` override while `NoStoreHeaderFilter` enforces `no-store` on `/auth/**`, `/student/**`, `/staff/**`, `/admin/**`, and public read controllers (`/topology/**`, `/rooms/**`, `/counters/**`, `/lending/policy`) emit `CacheControl.noCache().cachePrivate()` (`Cache-Control: no-cache, private`) so browsers always revalidate with origin while `ShallowEtagHeaderFilter` emits `ETag` and serves `304 Not Modified`. |
| **Response Compression** | `server.compression.enabled=true` + Nginx `gzip on` | Compresses JSON (`application/json`, `application/problem+json`) and static assets. |
| **Zero N+1 Queries** | Spring Data JPA DTO projections & `@EntityGraph` | Repositories return dedicated record projections; direct serialization of JPA entities is prohibited. |

---

## 5. Security, Unified RBAC, IDOR Protection & Rate Limiting (`[EXISTS]`)

### 5.1 Authentication & 3-Role Separation (`Spring Security 7.2.0`)

- **Public Read & Auth Entry**: `GET /api/health`, `GET /actuator/health`, `GET /api/v1/topology/**`, `GET /api/v1/rooms/**`, `GET /api/v1/counters/**`, `GET /api/v1/lending/policy`, `GET /api/v1/shifts/current`, `GET /api/v1/auth/session`, `GET /api/v1/auth/providers`, plus `POST /api/v1/auth/{login,register,verify-email,resend-verification,forgot-password,reset-password,refresh,logout,staff-login}`. (`GET/POST` requests to removed auth endpoints fall through to `GlobalExceptionHandler.handleNotFound` returning `404 application/problem+json` `RESOURCE_NOT_FOUND` regardless of `Accept` header.)
- **Authenticated Profile, Change Password & Cloudinary Avatar (`AuthController`, `AuthService`, `CloudinaryAvatarService`)**:
  - `PATCH /api/v1/auth/me` edits `displayName` (`2..120` trimmed, no ISO control chars) with `findByUsernameForUpdate` last-write-wins semantics and structured `AUDIT` logging; `email` and role/identity fields remain strictly read-only.
  - `POST /api/v1/auth/change-password` verifies `currentPassword` in constant time, enforces NIST weak-password/reuse rules, updates `app_users` and `staff_users` under pessimistic lock, increments `token_version`, revokes all prior `user_refresh_tokens` & password-reset tokens, sends notification mail, and issues a rotated session cookie/JWT pair (rate-limited per IP + per account; passwordless accounts receive `409 PASSWORD_SETUP_REQUIRED`).
  - `POST/DELETE /api/v1/auth/me/avatar` verifies JPEG/PNG/static WebP magic bytes + `ImageIO` metadata dimensions (`<= 2 MB`), executes SHA-1 signed Cloudinary HTTP `upload`/`destroy` via `RestClient` strictly **outside** `@Transactional`, and saves `avatar_url`/`avatar_public_id` in a short DB transaction. `RateLimitFilter` only exempts `GET /api/v1/auth/me`, protecting `PATCH /me`, `/me/avatar`, and `/change-password`.
- **RFC 7519 HS256 JWT, Refresh Rotation, HUST Email Verification & Live DB Verification (`TokenService`, `RefreshTokenService`, `EmailVerificationService`, `AuthController`, `BearerAuthFilter`)**:
  - `POST /api/v1/auth/login` verifies `app_users` (plus `staff_users` fallback) via `BCryptPasswordEncoder(10)` *first* (`401 INVALID_CREDENTIALS` on mismatch) and rejects unverified `ROLE_STUDENT` accounts (`!email_verified`) with `403 EMAIL_NOT_VERIFIED`; on success issues an RFC 7519 3-part `HS256` access JWT (`HUST_POWER_SESSION`, `HttpOnly`, `Path=/`, `15m` TTL) + refresh JWT (`HUST_POWER_REFRESH`, `HttpOnly`, `Path=/api/v1/auth`, `7d` TTL), stores the SHA-256 hash in `user_refresh_tokens`, and returns `{ token, expiresAt, user }` (`Cache-Control: no-store`).
  - `POST /api/v1/auth/register` enforces `@HustStudentCode` (`^20[1-3][0-9]{5}$`) and `HUST_POWER_ALLOWED_EMAIL_DOMAINS` (default `sis.hust.edu.vn`; `400 INVALID_HUST_EMAIL_DOMAIN`), locks all candidate rows (`ORDER BY id ASC`) to safely overwrite expired unverified rows without active tokens (returning uniform anti-enumeration `201`), persists `email_verified = FALSE` + 32-byte `SHA-256` token (`24h` TTL) in `email_verification_tokens`, dispatches `/verify-email?token=...`, and returns `201 Created` (`pendingVerification: true`) with **zero** JWTs or cookies.
  - `POST /api/v1/auth/verify-email` (POST-only to defend against mail scanner prefetching) validates tokens under `PESSIMISTIC_WRITE`, sets `email_verified = TRUE`, and invalidates sibling active tokens (`400 EMAIL_VERIFICATION_INVALID` on invalid/used/expired). `POST /api/v1/auth/resend-verification` throttles by both IP and normalized identifier (`AuthRateLimiter`) and returns uniform anti-enumeration `200 OK`. `TokenCleanupSweeper` purges expired tokens and expired unverified student rows lacking active tokens.
  - `POST /api/v1/auth/setup-password` (Authenticated) sets a local BCrypt password (`8..100` chars) for `LOCAL` accounts with `must_set_password = TRUE`, clears `must_set_password = FALSE`, increments `token_version`, revokes prior refresh tokens, and issues a rotated session pair; accounts with `must_set_password = FALSE` receive `403 FORBIDDEN_STUDENT_SCOPE`.
  - `POST /api/v1/auth/forgot-password` & `POST /api/v1/auth/reset-password` (`PasswordResetController`, `PasswordResetService`, `PasswordResetMailService`, `JdkSmtpMailSender`): `forgot-password` silently ignores unverified accounts (uniform `200 OK`), persists an 8-char `15m` SHA-256 code in a short `REQUIRES_NEW` transaction *before* opening any outbound SMTP socket (revoking it in a separate `REQUIRES_NEW` transaction if SMTP fails with `503 MAIL_DELIVERY_FAILED`), returns uniform anti-enumeration `200 OK`, and strictly blocks `sandbox` / `sandboxPreviewCode` when `prod` profile is active. `reset-password` validates codes via constant-time `MessageDigest.isEqual` inside `REQUIRES_NEW` (incrementing `attempts` and locking at `5`), preserves `newPassword` whitespace, updates `BCrypt`, clears `must_set_password`, keeps `auth_provider = 'LOCAL'`, increments `token_version`, revokes all `user_refresh_tokens`, and evicts cached tokens.
  - `POST /api/v1/auth/refresh` rotates refresh tokens atomically and revokes the entire `family_id` on replay detection.
  - `POST /api/v1/auth/logout` revokes the refresh family, increments `app_users.token_version`, revokes `jti` in Caffeine, and clears both `HUST_POWER_SESSION` and `HUST_POWER_REFRESH` (`204 No Content`).
  - `GET /api/v1/auth/me` and `BearerAuthFilter` validate live DB `enabled`, `role`, and `token_version` via `appUserRepository.findAccountByUsername(...)` (unconditionally rejecting legacy `am="student_session"` tokens with `401` and rejecting deleted/orphaned `app_users` JWTs).
  - `StaffBootstrapInitializer` hydrates pending (`!BOOTSTRAP_PENDING!` or non-BCrypt) hashes only once via `HUST_POWER_STUDENT_PASSWORD` (when `HUST_POWER_DEMO_SEED_AUTH_ENABLED=true`), `HUST_POWER_STAFF_PASSWORD`, and `HUST_POWER_ADMIN_PASSWORD` without overwriting existing valid BCrypt hashes on restart (failing fast in `prod` if `admin_hust` lacks a usable hash and `HUST_POWER_ADMIN_PASSWORD` is blank), and disables unconfigured pending seed accounts when `HUST_POWER_DEMO_SEED_AUTH_ENABLED=false`. `matchesUsableHash(...)` rejects `!BOOTSTRAP_PENDING!` cleanly (`401`) without `BCryptPasswordEncoder` warnings.
- **Student Endpoints** (`/api/v1/student/desks/**`, `/api/v1/student/holds/**`, `/api/v1/student/loans/**`, `/api/v1/student/active-desk`, `/api/v1/student/lending-status`, plus legacy `/api/v1/desks/**`, `/api/v1/holds/**`, `/api/v1/loans/**`, `/api/v1/students/**`):
  Require `hasAnyRole("STUDENT", "ADMIN")` via cookie/Bearer (or validated `X-Student-Code` for legacy integrations); unauthenticated callers receive `401`, `ROLE_STAFF` receives `403`. `StudentIdentityResolver` enforces IDOR scope checks (`403 FORBIDDEN_STUDENT_SCOPE` on cross-student access).
- **Counter Staff Terminal (`/api/v1/staff/**`)**:
  Requires `hasAnyRole("STAFF", "ADMIN")` (`ROLE_STUDENT` receives `403`). Signing secret is loaded from `HUST_POWER_AUTH_SECRET` (required `>= 32` chars in `prod` with fail-fast startup validation; runtime `SecureRandom` fallback in local dev/demo). Auth, staff, and admin responses emit `Cache-Control: no-store`.
- **Admin Console (`/api/v1/admin/**`)**:
  Requires `hasRole("ADMIN")` ONLY (`ROLE_STUDENT` and `ROLE_STAFF` receive `403`). Enforces `409 DUPLICATE_USER` on duplicate username/`studentCode`, self-lockout/demotion protection, and last-admin protection (`409 INVALID_STATE_TRANSITION`). `SecurityConfig` configures CORS from `HUST_POWER_CORS_ALLOWED_ORIGINS`.

### 5.2 Token-Bucket Rate Limiting (`Bucket4j 8.23.0` + `Caffeine`)

- Uses `com.bucket4j:bucket4j_jdk17-core:8.23.0` and `com.bucket4j:bucket4j_jdk17-caffeine:8.23.0` (lock-free CAS safe for Virtual Threads).
- Throttles mutation and auth routes keyed by client IP and `studentCode`, including dedicated `BucketGroup.PASSWORD_RESET` (`15` req/`60s` per IP across `/forgot-password` and `/reset-password`).
- Exhausted buckets return HTTP `429 Too Many Requests` (`ProblemDetail` with `code: "RATE_LIMIT_EXCEEDED"`), `Retry-After`, and `X-RateLimit-Remaining`.

### 5.3 Input Validation, RFC 9457 `ProblemDetail` & OWASP Headers

- All request DTOs and student header/query parameters use `jakarta.validation` (`@Valid`, `@NotBlank`, `@Pattern`, `@Min`, `@Max`). Any constraint or binding failure—such as a malformed `X-Student-Code` header, missing required field, invalid `extendMinutes` (outside `30 | 60`), or out-of-range `portCount`—returns **HTTP `400 Bad Request`** (`application/problem+json` with `code: "VALIDATION_ERROR"` and an optional `violations` array).
- All domain, security, and validation errors render as `application/problem+json` (`ProblemDetail`) with invariant machine-readable `code` fields (never exposing stack traces, SQLState, or internal file paths).
- Spring Security emits `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()`, and `Content-Security-Policy` (synchronized across `SecurityHeaders.java`, `frontend/nginx.security-headers.conf`, `infra/nginx/vps-tls.conf`, and `ai-service/app/main.py` with `img-src 'self' data: blob: https://res.cloudinary.com;`, `worker-src 'self'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, and `Cache-Control: no-store` on `/api/v1/ai/chat` and `/api/v1/ai/actions/*`; `infra/nginx/vps-tls.conf` drops unknown `Host` requests via `default_server`).

### 5.4 Backend Request, Security, Rate-Limit & Cache Pipeline

```mermaid
flowchart LR
  Req["HTTP Request"] --> F1["TraceMethodFilter - Block TRACE 405"]
  F1 --> F2["NoStoreHeaderFilter - no-store on auth/staff/admin/student"]
  F2 --> F3["RateLimitFilter - Bucket4j 7 Groups 429"]
  F3 --> F4["BearerAuthFilter - HS256 JWT + DB token_version"]
  F4 --> F5["ShallowEtagHeaderFilter - Weak ETag 304 + Gzip"]
  F5 --> Ctrl["Controller - @Valid & DTOs"]
  Ctrl --> Svc["Service + Caffeine Cache 60s"]
  Svc --> Repo["Repository - HikariCP max 16 + SKIP LOCKED"]
  Repo --> PG[("PostgreSQL 18.7")]
```

### 5.5 AI ReAct Loop & IDOR-Safe `pendingAction` Confirmation Sequence

```mermaid
sequenceDiagram
  autonumber
  actor User as "Authenticated Caller"
  participant UI as "AiAssistantDrawer"
  participant AI as "FastAPI ai-service"
  participant LLM as "9Router LLM Pool"
  participant DB as "PostgreSQL 18.7"
  participant SB as "Spring Boot Core"
  User->>UI: "Ask AI to hold 100W battery at D9-T1"
  UI->>AI: "POST /api/v1/ai/chat (Bearer JWT / Cookie)"
  AI->>DB: "Verify token_version & load conversation"
  AI->>LLM: "ReAct Step 1 (Tools + Shift Snapshot)"
  LLM-->>AI: "Tool call create_hold_5m"
  AI->>AI: "Build HMAC-SHA256 pendingAction (TTL 300s)"
  AI->>DB: "Insert ai_messages (pending_action status=PENDING)"
  AI-->>UI: "SSE event: action (HMAC stripped)"
  User->>UI: "Click Confirm Action"
  UI->>AI: "POST /api/v1/ai/actions/confirm (actionId)"
  AI->>DB: "Verify owner + HMAC + atomic PENDING -> EXECUTING"
  AI->>SB: "POST /api/v1/student/holds (Caller Bearer JWT)"
  SB-->>AI: "201 HoldResponse"
  AI->>DB: "Finalize EXECUTED & append tool message"
  AI-->>UI: "200 Action Result + stateChanged"
```

---

## 6. HUST 24-Hour Shift State Machine (`Clock`, `Asia/Ho_Chi_Minh`)

All shift resolution and sweeper windows evaluate against `ZoneId.of("Asia/Ho_Chi_Minh")` (`ICT`, UTC+7) over 10 non-overlapping half-open `[start, end)` intervals:

| Time Window `[start, end)` (ICT) | `code` | `active` | `nextShiftCode` | Sweeper & `/api/v1/rooms` Behavior |
| --- | --- | --- | --- | --- |
| `06:45 – 09:15` | `CA_1` | `true` | `CA_2` | Morning shift 1 (Periods 1–3). |
| `09:15 – 09:20` | `BETWEEN_SHIFTS` | `false` | `CA_2` | Triggers `CA_1` desk auto-reset (`SKIP LOCKED`); UI previews `CA_2`. |
| `09:20 – 11:50` | `CA_2` | `true` | `SELF_STUDY` | Morning shift 2 (Periods 4–6). |
| `11:50 – 12:30` | `SELF_STUDY` | `true` | `CA_3` | Midday break/self-study; resets `CA_2` lecture desks while keeping `TQB` active. |
| `12:30 – 15:00` | `CA_3` | `true` | `CA_4` | Afternoon shift 3 (Periods 7–9). |
| `15:00 – 15:05` | `BETWEEN_SHIFTS` | `false` | `CA_4` | Triggers `CA_3` desk auto-reset; UI previews `CA_4`. |
| `15:05 – 17:35` | `CA_4` | `true` | `SELF_STUDY` | Afternoon shift 4 (Periods 10–12). |
| `17:35 – 17:45` | `BETWEEN_SHIFTS` | `false` | `SELF_STUDY` | Triggers `CA_4` lecture desk auto-reset; UI previews evening `SELF_STUDY`. |
| `17:45 – 21:30` | `SELF_STUDY` | `true` | `CA_1` | Evening library & self-study (`TQB` T3–T5 & open study rooms). |
| `21:30 – 06:45` | `BETWEEN_SHIFTS` | `false` | `CA_1` | Triggers end-of-day reset at `21:30`; `GET /api/v1/rooms` without `shiftCode` resolves `nextShiftCode` (`CA_1`) and sets `previewNextShift: true`. |

---

## 7. OpenAPI Caveats, Static Lint Gates & Testing (`[TARGET]`)

### 7.1 `springdoc-openapi-starter-webmvc-ui:3.2.1`

- Compatible with Spring Boot `4.2.0` and Jackson 3 (`tools.jackson`).
- Behind Nginx reverse proxy, configure `server.request.header.forwarded.use-prefix=false` and `server.request.header.forwarded.strategy` (replacing deprecated `server.forward-headers-strategy`).
- Because Swagger UI relies on inline scripts/styles that conflict with strict `Content-Security-Policy`, disable Swagger UI in hardened production profiles (or isolate CSP to `/swagger-ui/**`) and treat `docs/*/03-api-and-database.md` as the canonical static contract.

### 7.2 JDK 25 Zero-Warning Static Lint Triad (`0 errors, 0 warnings`)

| Gate | Maven Plugin & Engine | Pinned Version | Notes (Build-Time Only) |
| --- | --- | --- | --- |
| **Compiler Warnings** | `maven-compiler-plugin` | `3.16.0` | `<release>25</release>`, `-Xlint:all`, `-Xlint:-processing`, `-Werror`. |
| **Style & Clean Code** | `maven-checkstyle-plugin` + `checkstyle` | `3.6.0` + `14.5.0` | Full Java 25 grammar support (`_` unnamed patterns, records, switch); `config/checkstyle/checkstyle.xml` with `0` violations. |
| **Bytecode Bug Analysis** | `spotbugs-maven-plugin` + `spotbugs` | `4.10.5.0` + `4.10.5` | ASM `9.11+` for **JDK 25 classfile major version 69**. Prevent `EI_EXPOSE_REP` using Java `record` DTOs, `Instant`, and `List.copyOf(...)`. |
| **Source Static Analysis** | `maven-pmd-plugin` + `pmd-java` | `3.28.0` + `7.30.0` | Enforces unused code, complexity, error-prone, and concurrency rules (`0` violations). |

> **Build-Time Licensing Note**: Checkstyle (`LGPL-2.1-or-later`) and SpotBugs (`LGPL-2.1`) run exclusively during Maven `mvn verify` and are **never packaged** inside the runtime `app.jar`.

### 7.3 Testing Strategy (Real PostgreSQL, Unit Tests, Integration Tests & 50-Thread Concurrency)

- **Unit Tests (Surefire)**: Deterministic `Clock.fixed` tests for the 10 shift intervals, edge transitions (`09:14:59` -> `09:15:00` -> `09:20:00`), room-code normalization, `TokenServiceTest` (RFC 7519 HS256 JWT + unpadded Base64url + `prod` secret guardrail), `JdkSmtpMailSenderTest`, `PasswordResetMailServiceTest`, `PasswordResetServiceTest`, `SweeperUnitTest`, `ProblemDetailTest`, `StaffBootstrapInitializerTest`, and `ProdSecurityGuardrailsTest`.
- **API & Security Integration Tests (Failsafe + Testcontainers)**: Use `@AutoConfigureRestTestClient` / `MockMvc` paired with `spring-boot-starter-security-test` verifying `/login`, `/register`, `/verify-email`, `/resend-verification`, `/providers`, `/setup-password`, `/forgot-password`, `/reset-password`, `/refresh`, `/logout`, `/me`, `HUST_POWER_SESSION` + `HUST_POWER_REFRESH` rotation & replay family revocation, `401`, `403` RBAC/IDOR across `STUDENT`/`STAFF`/`ADMIN`, `404 application/problem+json` on unknown/retired auth paths, `/api/v1/admin/**`, `429` + `Retry-After`, and `ProblemDetail` (`AuthJwtAndSessionIT`, `EmailVerificationIT`, `PasswordResetIT`, `RateLimitIT`, `FlywaySchemaAndSeedIT`, `ProdFlywayCleanupIT`, etc.).
- **Testcontainers `2.0.5` (`postgres:18.7-alpine3.24`)**: Uses `spring-boot-testcontainers`, `testcontainers-postgresql:2.0.5`, `testcontainers-junit-jupiter:2.0.5`, and non-generic `org.testcontainers.postgresql.PostgreSQLContainer` (never H2 substitutes).
- **Concurrency Stress Proof**: 50 concurrent threads competing for the final battery (`1` HTTP `201`, `49` HTTP `409 Conflict`, stock `== 0 >= 0`), concurrent desk check-in contention, and `EXPLAIN (ANALYZE, BUFFERS)` query plan assertions.

---

**Related**: [Tech Stack Decisions](../TECH_STACK_DECISIONS.md) | [Design Direction](../DESIGN_DIRECTION.md) | [Round 3 Research Sources](../research/ROUND3_SOURCES.md)
