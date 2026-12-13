# Rule 08 — Security Baseline

## Secret & Credential Hygiene

- Never open, read, print, echo, or screenshot `.env`, `*.pem`, `*.key`, private certificates, or credential files.
- Never commit secrets, passwords, API keys, JWT signing secrets, or real personal user data into git, logs, comments, tests, or commit proposals.
- Keep `.env` git-ignored; `.env.example` may contain only clearly marked local development placeholders.
- Enforce SCRAM-SHA-256 authentication on PostgreSQL rather than legacy MD5 (`[EXISTS]`).

## Container, Dependency & Input Hardening

- Run all application containers as non-root `USER`s (`[EXISTS]`).
- Require Team Lead approval (or explicit round authorization) before adding any new dependency; pin exact versions, verify permissive licenses (MIT, Apache-2.0, BSD, ISC, EPL), and record version, release date, source URL, and compatibility notes in `docs/TECH_STACK_DECISIONS.md`.
- Validate all external inputs at API boundaries using `jakarta.validation` (`@Valid`, strict regexes for `studentCode`, `roomCode`, `deskCode`) and parameterized JPA/JDBC queries only—never concatenate SQL strings.
- Return RFC 9457 `ProblemDetail` (`application/problem+json`) with invariant machine-readable `code` fields and never expose stack traces, SQL errors, or internal paths.

## Application Security, Rate Limiting & OWASP Headers (`[TARGET]`)

- **Auth & RBAC Separation (`spring-boot-starter-security`)**:
  - Public read endpoints: `GET /api/health`, `GET /actuator/health`, `GET /api/v1/topology/**`, `GET /api/v1/rooms/**`, `GET /api/v1/counters/**`, `GET /api/v1/shifts/current`.
  - Student mutation actions: require validated `X-Student-Code` (`^(20[1-3][0-9]{5}|[A-Za-z0-9_-]{6,20})$`) or HMAC-SHA256 ephemeral student token from `POST /api/v1/auth/student-session`.
  - Counter Staff terminal (`/api/v1/staff/**`): require `Authorization: Bearer <staff-token>` with `ROLE_STAFF` obtained from `POST /api/v1/auth/staff-login` using `BCryptPasswordEncoder` and env/runtime-configured JWT signing keys (never hardcode production secrets in source).
  - AI Assistant service (`/api/v1/ai/**`): only `GET /api/v1/ai/health` is public; `POST /api/v1/ai/chat`, `GET /api/v1/ai/history`, and `POST /api/v1/ai/actions/confirm` require an authenticated JWT (`Authorization: Bearer` or `HUST_POWER_SESSION` cookie, returning `401` when unauthenticated; `guest_chat_enabled` defaults to `FALSE`); `/api/v1/ai/admin/**` requires `ROLE_ADMIN`.
  - Room Camera & Vision Occupancy (`/api/v1/rooms/*/camera`, `/camera/stream`, `/events`, `/internal/v1/vision/**`, `/api/v1/admin/cameras/*/toggle`):
    - **Cookie-Only Auth (Zero URL Stream Tokens)**: `/camera`, `/camera/stream`, and `/events` require authenticated `HUST_POWER_SESSION` cookie (or `Authorization: Bearer`) and `Cache-Control: no-store`; never pass stream tokens in query strings, JSON payloads, or access logs.
    - **Internal HMAC & Nginx Isolation**: `/internal/v1/vision/**` is blocked publicly by Nginx (`403`) and guarded in backend by `VisionHmacAuthFilter` (`X-Vision-Timestamp` skew `<= 30s`, constant-time `MessageDigest.isEqual` HMAC-SHA256, `BucketGroup.VISION_INTERNAL`).
    - **Fail-Closed Non-Demo Refusal**: Any non-demo camera source (`sourceKind != DEMO`) MUST refuse to serve video pixels (`503`) and report `UNKNOWN` desk status until server-side person blurring is implemented and verified.
    - **Room-Scoped SSE Limits**: `RoomVisionEventBroker` enforces per-user-per-room, per-room, and global connection caps (`429`/`503` without evicting other users).
    - **Vietnam PDPL `91/2025/QH15` (`2026-01-01`, Article 32) & Decree `356/2025/ND-CP`**: Display localized monitoring notice in-UI, persist zero frames or video to disk/DB/logs, and perform zero facial recognition or cross-frame identity tracking.
  - **AI Free-Tier Quota Protection (No-Spam Rule)**: Never probe, flood, or exhaust live free-tier LLM provider quotas (`Groq`, `OpenRouter`, `OrcaRouter` via 9Router) in automated tests, E2E suites, verification scripts, or load benchmarks. Automated checks must target mocks/fakes (`npm run test:mock`, `pytest` fakes) and exclude `/api/v1/ai/chat`; never expose key prefixes, slots, or upstream secret metadata on unauthenticated health endpoints.
- **Rate Limiting & Anti-Abuse (`Bucket4j` + `Caffeine`)**: Apply token-bucket rate limiting (per IP and per student code) on write and auth endpoints, returning HTTP `429 Too Many Requests` (`ProblemDetail`) with `Retry-After` and `X-RateLimit-Remaining`. Enforce domain anti-abuse caps (at most `1` active hold/loan and `1` active desk session per student, valid state transitions only).
- **OWASP HTTP Security Headers**: Emit `Content-Security-Policy` (allowing `'self'` scripts/fonts, `data:`/`blob:` for SVG/WebGL canvas, same-origin `/api/`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy` in both Spring Security and `frontend/nginx.conf`.
- Guard `.gemini/settings.json` to block state-changing git commands and `.env*` (except `.env.example`) / `*.pem` / `*.key` access.
