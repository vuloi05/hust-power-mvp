---
name: code-review-checklist
description: Use when conducting internal peer review or pre-handoff audit; verifies scope, security/OWASP/rate-limits, 3D/Motion 60fps & WebGL fallback, 4-device UX, Tier 2 SVGs, trilingual i18n, Java 25/PostgreSQL concurrency, zero-warning lint, and mirror parity.
---

# Internal Peer Review Checklist

A reviewer role/member distinct from the author executes this checklist before final reporting.

## 1. Scope & Boundary Audit

- [ ] All changes stay strictly within the active milestone scope and match `PROJECT.md` / `TECH_STACK_DECISIONS.md`.
- [ ] Active branch matches the short-lived branch from `main` assigned for the round, respecting any read-only git constraint.
- [ ] `.agents/` is untouched and unreferenced by tracked code or builds.

## 2. Security & Hygiene Audit

- [ ] `.env`, `*.pem`, `*.key`, and credentials are absent from git status, diffs, logs, and screenshots; no hardcoded production secrets exist in source/config.
- [ ] Docker runtime stages run as non-root `USER`, use pinned non-`latest` tags, use standard default ports (`FRONTEND_PORT=3000`, `FRONTEND_DEV_PORT=5173`, `BACKEND_PORT=8080`, `BACKEND_DEV_PORT=8081`, `AI_SERVICE_PORT=8000`, `AI_SERVICE_DEV_PORT=8001`, `POSTGRES_PORT=5432`), publish `5432:5432` locally in `compose.yaml`, and reset `db` to `ports: !reset []` + `expose: ["5432"]` in `compose.prod.yaml`.
- [ ] Bucket4j `429` (`Retry-After`, `X-RateLimit-Remaining`), Spring Security Student vs `ROLE_STAFF` Bearer separation, `jakarta.validation`, RFC 9457 `ProblemDetail`, and OWASP HTTP headers (Backend + Nginx) are verified.
- [ ] **AI Auth-Gating & Endpoint RBAC**: `AiRobotTrigger` and `AiAssistantDrawer` NEVER render when unauthenticated or on `/login`, `/forgot-password`, `/`, `/403`, or `/404`; `POST /api/v1/ai/chat`, `GET /api/v1/ai/history`, and `POST /api/v1/ai/actions/confirm` reject unauthenticated calls with HTTP `401` (`guest_chat_enabled` defaults to `FALSE`), and `/api/v1/ai/admin/**` enforces `ROLE_ADMIN`.

## 3. Code, Lint & Parity Audit

- [ ] **Frontend Lint (`0 errors, 0 warnings`)**: `npm run lint` (`--max-warnings=0`), `npx tsc --noEmit`, and SVGO pass cleanly with raw output captured.
- [ ] **Backend Lint (`0 errors, 0 warnings`)**: Maven `-Xlint:all` and static analyzers (Checkstyle/SpotBugs/PMD) pass cleanly with raw output captured.
- [ ] **Clean Code**: Enforces DRY, SRP, modular structure, zero dead files/unused imports/`TODO` stubs/magic numbers, and English *why* comments.
- [ ] **Mirror Parity & Entry Points**: `.claude/rules/` == `.gemini/rules/` and `.claude/skills/` == `.gemini/skills/` (SHA-256 identical); `.gemini/commands/*.toml` matches all 8 skills; `AGENTS.md`, `GEMINI.md`, `CLAUDE.md` list all skills accurately; zero emoji anywhere.

## 4. Frontend 3D, Motion, SVG, 4-Device & i18n Audit

- [ ] Lazy-loaded R3F/Three.js 3D campus/building/room scenes (`D9`, `TC`, `D4`, `TQB` + 10 HUST landmarks) wrap `<Canvas>` in `ErrorBoundary` + `webglcontextlost` fallback to CSS 3D/2D.
- [ ] `motion/react` uses `LazyMotion` + `<MotionConfig reducedMotion="user">`; animations touch only `transform`/`opacity`/`stroke-dashoffset` (`60fps`, `CLS <= 0.05`); timers/RAF/`AbortController`/Three.js resources clean up on unmount.
- [ ] Layout verified across 4 devices: Mobile (`375px`), Tablet (`768px`), Laptop (`1024–1366px` low-height `720–768px` keeping map above-the-fold), External Desktop (`1440–1920px+`); `scrollWidth <= innerWidth`; `>= 44x44px` tap targets.
- [ ] Zero external icon libraries or emoji; Tier 1 `24x24` and Tier 2 multi-layer SVGs use sanitized `useId()` defs and non-stripping SVGO rules; 4-channel color-blind-safe legend + `vi`/`en`/`ja` live i18n + self-hosted `@fontsource/*` fonts.
- [ ] **Zero Caro / Grid Backgrounds & Kinetic Splash**: Zero dual-axis `linear-gradient` / `repeating-linear-gradient` square grids, `radial-gradient` dot-grids, CSS checkerboards, SVG `<pattern>` graph grids, or Three.js `<gridHelper>` in `brandIntroSplash.css`, `ComplexSvg.tsx`, pages, cards, modals, or 3D stages (preserving 45-degree color-blind hatch in `StatusMarker.tsx` / `.pl-desk-tile--in-use`, 3D glass facade mullions in `spatialTextures.ts`, SVG chart axis lines in `adminAi.css`, and CSS Grid `display: grid` containers); `BrandIntroSplash` uses kinetic brand motion with zero loading progress bar or corner brackets.

## 5. Backend High-Load, DB Concurrency & Evidence Audit

- [ ] `spring.threads.virtual.enabled=true`, bounded HikariCP (`open-in-view: false`), Caffeine + `ShallowEtagHeaderFilter` + Gzip, DTO projections (zero N+1).
- [ ] **Two-Folder Odd/Even Immutable Flyway (`ddl-auto: validate`)**: `backend/src/main/resources/db/migration/schema/` holds ONLY odd versions (`V1`, `V3`, `V5`, ...) for DDL schema; `backend/src/main/resources/db/migration/seed/` holds ONLY even versions (`V2`, `V4`, `V6`, ...) for DML seed data; `spring.flyway.locations` includes both paths and existing migrations remain strictly immutable post `V1`/`V2` consolidation; Partial/Covering `INCLUDE` indexes verified via `EXPLAIN ANALYZE`, atomic conditional `UPDATE ... RETURNING`, `SKIP LOCKED` sweepers, `ORDER BY id` lock ordering, and multi-threaded concurrency tests passing with raw output.
