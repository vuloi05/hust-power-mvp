# PowerLink — Gemini CLI & Antigravity Entry Point (`GEMINI.md`)

This file guides Gemini CLI and Antigravity sessions in `D:\GitHub\hust-power-mvp`.

- **Gemini CLI**: Auto-loads `GEMINI.md` (with `@` imports below), `.gemini/skills/`, `.gemini/commands/*.toml`, and `.gemini/settings.json`; it does NOT auto-load `.gemini/rules/` without explicit `@` imports or read instructions.
- **Antigravity**: Auto-loads `GEMINI.md` and `AGENTS.md`; it does NOT auto-load `.gemini/rules/` or `.gemini/skills/`.

## Mandatory Instructions for Every Agent

1. Read and obey **all** rules `00`–`09` in `.gemini/rules/` (kept identical to `.claude/rules/`).
2. Invoke and follow every applicable skill from `.gemini/skills/<name>/SKILL.md` (or slash commands `/<name>` from `.gemini/commands/*.toml`).
3. Before every new change group, re-read applicable rules and skills.
4. Keep `.agents/` strictly read-only, never read or print `.env`/`*.pem`/`*.key`, and obey read-only git when directed by the round.

## Imported Project Rules (`.gemini/rules/`)

@./.gemini/rules/00-base-rules.md
@./.gemini/rules/01-project-overview-and-scope.md
@./.gemini/rules/02-git-workflow.md
@./.gemini/rules/03-code-quality-and-review.md
@./.gemini/rules/04-backend-java-spring.md
@./.gemini/rules/05-frontend-react-typescript.md
@./.gemini/rules/06-ui-ux-and-design-system.md
@./.gemini/rules/07-docker-and-environment.md
@./.gemini/rules/08-security-baseline.md
@./.gemini/rules/09-research-and-verification.md

## Skills Directory (`.gemini/skills/`)

- `ui-ux-design` | `custom-icon-design` | `spring-boot-feature-scaffold` | `postgres-performance-and-migrations` | `react-feature-scaffold` | `docker-compose-ops` | `code-review-checklist` | `real-world-verification`
