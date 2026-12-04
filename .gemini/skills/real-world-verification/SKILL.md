---
name: real-world-verification
description: Use before claiming completion of any build, concurrency test, lint gate, Docker demo, or UI check; enforces Iron Law raw outputs, zero-warning lint gates, concurrency/Testcontainers proof, and the 4-device/trilingual/WebGL-fallback /browser matrix.
---

# Real-World Verification Workflow

## 1. The Iron Law (No Theory Claims)

- Never state "should pass", "looks good", or "verified" without executing the real check after the **final edit** and inspecting raw stdout/stderr + exit code.
- If any check fails, return to root-cause research (`09-research-and-verification.md`), fix the cause cleanly (never weaken or fake tests), and re-run the full verification suite from scratch.

## 2. Lint, Build, Concurrency & Live API Gates

- **Mandatory Zero-Warning Lint Outputs**:
  - Frontend: `npm run lint` (`--max-warnings=0`), `npx tsc --noEmit`, SVGO checks, `npm test`, `npm run build`.
  - Backend: `mvn -B clean verify` (including `-Xlint:all` + Checkstyle/SpotBugs/PMD `0 errors, 0 warnings`).
- **Real PostgreSQL & Concurrency Stress Tests**:
  - Run integration tests against real PostgreSQL (Testcontainers / Compose `db`), never H2 substitutes.
  - Execute multi-threaded contention tests (e.g., 50 concurrent threads competing for the last 100W battery -> `1` HTTP `201`, `49` HTTP `409`, stock `>= 0`; sweeper `SKIP LOCKED`; `EXPLAIN (ANALYZE, BUFFERS)` query plan check).
- **Config & Live HTTP Probes**:
  - Validate `docker compose config`, JSON/TOML syntax, SHA-256 `.gemini/` == `.claude/` parity, and zero-emoji scans.
  - Probe live `localhost` endpoints with `curl -i` (`/api/health`, `/actuator/health`, `/api/v1/ai/health`, unauthenticated `POST /api/v1/ai/chat` & `GET /api/v1/ai/history` returning `401`, `/api/v1/topology/buildings` `ETag`/`304`/Gzip, `429` + `Retry-After`, staff/admin `401/403`, Nginx OWASP security headers on `http://localhost:3000`) and verify `flyway_schema_history` records `schema/V1` and `seed/V2` (plus subsequent odd/even versions).

## 3. Expanded Antigravity `/browser` Matrix (Binding Rule R2)

Run ONLY against `http://localhost:<port>` via Antigravity `/browser` (when a subagent cannot invoke `/browser` directly, coordinate via parent/Sentinel with exact URL, viewports, and test flows and record host-verified raw outputs):

- **4 Device Viewports**: `375x812` (Mobile), `768x1024` (Tablet), `1280x720` / `1366x768` (low-height Laptop — verify 3D/isometric map & primary actions sit above-the-fold), `1920x1080` / `1440x900` (External Desktop).
- **Themes & Trilingual Switching**: Light mode + Dark mode across `vi`, `en`, and `ja` (confirm zero overflow, intact Vietnamese diacritics, clean fonts).
- **3D, Motion & Fallback Modes**: Test 3-level 3D Campus -> Building -> Room interaction, verify **WebGL fallback** (CSS 3D isometric / 2D renders cleanly without crash), and verify **`prefers-reduced-motion: reduce`**.
- **Real User Interactions & Resilience**: Left/right/double click, hover, full scroll (`document.documentElement.scrollWidth <= window.innerWidth`), `Tab`/`Shift+Tab`/`Enter`/`Space`/`Escape` with `:focus-visible`, form validation, back/forward/reload, and error states (`503` unreachable backend, `409`, `429`) with `0` unexpected console/network errors.
- **AI Auth-Gating & Anti-Caro `/browser` Checks**: Confirm on `/login` and `/forgot-password` (unauthenticated) that `[data-pl-ai-trigger="true"]` and `.pl-ai-drawer` do NOT exist in the DOM or viewport; sign in as `ROLE_STUDENT` / `ROLE_STAFF` / `ROLE_ADMIN` to verify the AI launcher and compact popup (`>= 72%` chat viewport, single-row header, quick chips, streaming/action flow); verify `BrandIntroSplash` plays kinetic brand motion without a loading progress bar or corner brackets and zero pages, cards, modals, or 3D scenes use caro/grid backgrounds.
