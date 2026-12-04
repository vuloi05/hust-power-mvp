# PowerLink — Agent Entry Point (`AGENTS.md`)

PowerLink is a campus utility web app for HUST students (real-time 3D/isometric outlet map and 100W laptop power-bank lending).
Stack: Java 25 + Spring Boot 4.2.0 + PostgreSQL 18.7 | React 19.3 + TypeScript 6.0 + Vite 8.4 | Docker Compose (`name: hust-power`).

## Mandatory Loading Directive (Read Before Any Edit)

Antigravity auto-loads `AGENTS.md` and `GEMINI.md` at the repository root, but **does NOT auto-load** workspace `.claude/`, `.gemini/rules/`, or `.gemini/skills/`.
Therefore, EVERY agent working in this repository MUST explicitly:

1. Read **all** numbered rules in `.gemini/rules/` (mirrored byte-for-byte in `.claude/rules/`) BEFORE any edit.
2. Read and follow step-by-step **every applicable skill** in `.gemini/skills/<name>/SKILL.md` (mirrored byte-for-byte in `.claude/skills/`).
3. Re-read applicable rules and skills before each new change group.

## Rules Index (`.gemini/rules/` == `.claude/rules/`)

- `00-base-rules.md` — Base rules R0–R3, `[EXISTS]`/`[TARGET]` markers, browser & wait protocols
- `01-project-overview-and-scope.md` — HUST domain context, real-campus 3D grounding, MVP Phase 2 scope, `vi`/`en`/`ja`
- `02-git-workflow.md` — Read-only git guardrail, Trunk-Based branching, Atomic/Conventional Commits, immutable migrations, mandatory local Docker CI before commit/push (`git config core.hooksPath .githooks`)
- `03-code-quality-and-review.md` — Clean code, zero-warning lint gates, concurrency/3D/motion gates, internal peer review
- `04-backend-java-spring.md` — Java 25 Virtual Threads, Spring Boot 4.2.0, HikariCP, Caffeine/ETag/Gzip, Flyway, `-Xlint:all`
- `05-frontend-react-typescript.md` — React 19.3, TS 6.0 strict, ESLint `--max-warnings=0`, `@fontsource/*`, `vi`/`en`/`ja`, lazy 3D
- `06-ui-ux-and-design-system.md` — Anti-AI-look bans, HUST 3D/Motion + WebGL fallback, Tier 1/2 custom SVGs, 4-device UX, WCAG 2.2 AA
- `07-docker-and-environment.md` — Compose Spec `hust-power`, standard ports & `db` internal expose, JVM container ergonomics, Nginx hardening, healthchecks
- `08-security-baseline.md` — Secret hygiene, SCRAM-SHA-256, Bucket4j `429`, Spring Security RBAC, OWASP headers, input validation
- `09-research-and-verification.md` — Research-first workflow, raw lint/concurrency/DB outputs, 4-viewport `/browser` matrix

## Skills Index (`.gemini/skills/` == `.claude/skills/`)

- `ui-ux-design` | `custom-icon-design` | `spring-boot-feature-scaffold` | `postgres-performance-and-migrations` | `react-feature-scaffold` | `docker-compose-ops` | `code-review-checklist` | `real-world-verification`

## Non-Negotiable Boundaries

- `.agents/` is strictly READ-ONLY local prompt storage; never edit it or reference it from tracked files or builds.
- Never open, read, print, or commit `.env`, `*.pem`, `*.key`, or credentials.
- **Permanent AI Free-Tier Anti-Spam Policy**: NEVER spam-test live LLM provider keys (`GROQ_API_KEY*`, `OPENROUTER_API_KEY*`, `ORCAROUTER_API_KEY*`, 9Router). Automated unit, integration, E2E, load, and scripted `/browser` tests MUST use mocks/fakes (`npm run test:mock`, `pytest` fakes) and exclude `/api/v1/ai/chat` (max `1` manual live smoke query per round only when an AI provider change is explicitly requested).
- **Mandatory Local Docker CI Before Commit/Push**: Whenever commits/pushes are permitted, run `./scripts/ci/run-ci-docker.ps1` (Windows) or `./scripts/ci/run-ci-docker.sh` (Linux/macOS/Git Bash) to green inside Docker (`compose.ci.yaml`, zero live LLM keys), verify `git diff --cached --name-only` and secret-pattern scans are clean, and configure `git config core.hooksPath .githooks` once per clone (`.githooks/pre-push`).
- When the active round specifies read-only git, never run state-changing git commands.
