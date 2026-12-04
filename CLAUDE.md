# PowerLink — Claude Code Entry Point (`CLAUDE.md`)

PowerLink is a campus utility web app for HUST students (Java 25 + Spring Boot 4.2.0 + PostgreSQL 18.7 | React 19.3 + TypeScript 6.0 + Vite 8.4 | Docker Compose `hust-power`).

## Mandatory Workflow

- Claude Code auto-loads `.claude/rules/*.md` (`00`–`09`) at session start and discovers `.claude/skills/<name>/SKILL.md` on demand.
- Before ANY repository edit:
  1. Read and enforce all rules in `.claude/rules/` (kept identical to `.gemini/rules/`).
  2. Explicitly read and follow every applicable skill in `.claude/skills/<name>/SKILL.md` (kept identical to `.gemini/skills/`).
- Before every new change group, re-read the applicable rules and skills.

## Repository Rules (`.claude/rules/`)

- `00-base-rules.md` (R0–R3 binding rules), `01-project-overview-and-scope.md`, `02-git-workflow.md`, `03-code-quality-and-review.md`, `04-backend-java-spring.md`, `05-frontend-react-typescript.md`, `06-ui-ux-and-design-system.md`, `07-docker-and-environment.md`, `08-security-baseline.md`, `09-research-and-verification.md`.

## Repository Skills (`.claude/skills/`)

- `ui-ux-design`, `custom-icon-design`, `spring-boot-feature-scaffold`, `postgres-performance-and-migrations`, `react-feature-scaffold`, `docker-compose-ops`, `code-review-checklist`, `real-world-verification`.

## Guardrails

- `.claude/settings.json` enforces `permissions.deny` and `PreToolUse` hooks blocking state-changing git commands and secret file access (`.env`, `*.pem`, `*.key`, while allowing `.env.example`).
- `.agents/` is strictly read-only and never referenced by tracked code or builds.
