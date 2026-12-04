# Rule 03 — Code Quality and Review

## Definition of Done

- Every deliverable must pass compilation, strict zero-warning static checks/linting, automated tests, and runtime verification with raw output and exit code captured after the final edit.
- Never claim a task or check passes from memory or theory; run the actual command after the last change.
- After renaming or deleting any file, execute a clean build (`mvn -B clean ...` or fresh Vite/TypeScript build) so stale artifacts cannot mask failures.

## Clean Code & Zero-Tolerance Lint Gates (`[TARGET]`)

- Enforce **DRY** (Don't Repeat Yourself), **Single Responsibility Principle (SRP)**, clear modular boundaries, self-documenting names, and zero magic numbers (extract named constants, config properties, or design tokens).
- Leave zero dead files, unused imports/variables, placeholder stubs, `TODO` / `FIXME` comments, or commented-out code blocks.
- Keep comments in English explaining *why* a non-obvious decision or constraint exists rather than restating *what* clear code does.
- **Zero-Error / Zero-Warning Static Lint (`0 errors, 0 warnings`)**:
  - Frontend: `npx tsc --noEmit` + strict ESLint (`npm run lint` with `--max-warnings=0`) + SVGO validation.
  - Backend: Maven compiler `-Xlint:all` + configured static analysis plugins (Checkstyle / SpotBugs or PMD compatible with JDK 25 & Spring Boot 4.2, pinned in `pom.xml` and `docs/TECH_STACK_DECISIONS.md`).
  - Include raw lint command outputs in completion reports. Never silence lint checks with `eslint-disable` or `@SuppressWarnings` unless strictly unavoidable and explicitly justified.

## Backend Performance & Concurrency Gates (`[TARGET]`)

- Every contended resource mutation (Quick Hold, checkout, return, swap, loan extend, desk check-in) MUST pass unit tests plus multi-threaded concurrency stress tests on real PostgreSQL proving zero oversell and zero deadlocks.
- Verify zero N+1 query patterns and validate hot read/sweeper query plans with `EXPLAIN (ANALYZE, BUFFERS)`.

## Frontend 3D, Motion & Lifecycle Gates (`[TARGET]`)

- Lazy-load heavy 3D/WebGL chunks (`React.lazy`) so initial route paint stays fast; animate only GPU-composited properties (`transform`, `opacity`, and lightweight SVG `stroke-dashoffset`) targeting `60fps` and `CLS <= 0.05`.
- Properly clean up every `requestAnimationFrame`, timer/interval, DOM/window listener, `AbortController`, and Three.js geometry/material/renderer resource on unmount; maintain `0` console/runtime errors.
- Inject `java.time.Clock` (backend) and explicit time providers (`nowMs: () => number`, frontend) into all time-dependent logic so tests are deterministic without `sleep`.

## Mandatory Internal Peer Review

- Before reporting completion, have a reviewer role/member distinct from the author inspect every modified deliverable against scope, rules `00`–`09`, security, clean code, lint outputs, and acceptance criteria.
- Record concrete review findings and resulting fixes in the verification/handoff report. Write behavior-focused tests covering edge and failure paths—never trivial assertions that always pass.
