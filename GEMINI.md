# PowerLink — Gemini CLI & Antigravity Entry Point (`GEMINI.md`)

This file guides Gemini CLI and Antigravity sessions in `D:\GitHub\hust-power-mvp`.

- **Gemini CLI**: Auto-loads `GEMINI.md` (with `@` imports below), `.gemini/skills/`, `.gemini/commands/*.toml`, and `.gemini/settings.json`; it does NOT auto-load `.gemini/rules/` without explicit `@` imports or read instructions.
- **Antigravity**: Auto-loads `GEMINI.md` and `AGENTS.md`; it does NOT auto-load `.gemini/rules/` or `.gemini/skills/`.

## Mandatory Instructions for Every Agent

1. Read and obey **all** rules `00`–`09` in `.gemini/rules/` (kept identical to `.claude/rules/`).
2. Invoke and follow every applicable skill from `.gemini/skills/<name>/SKILL.md` (or slash commands `/<name>` from `.gemini/commands/*.toml`).
3. Before every new change group, re-read applicable rules and skills.
4. Keep `.agents/` strictly read-only, never read or print `.env`/`*.pem`/`*.key`, and obey read-only git when directed by the round.
5. **Permanent AI Free-Tier Anti-Spam Policy**: NEVER spam-test live LLM keys (`GROQ_API_KEY*`, `OPENROUTER_API_KEY*`, `ORCAROUTER_API_KEY*`, 9Router). Automated tests, E2E suites, load benchmarks, and scripted `/browser` audits MUST use mocks/fakes and exclude `/api/v1/ai/chat` (max `1` manual smoke query per round only when an AI provider change is explicitly requested).
6. **Mandatory Local Docker CI Before Commit/Push**: Before any permitted `git commit` or `git push`, pass the full containerized CI pipeline (`./scripts/ci/run-ci-docker.ps1` or `./scripts/ci/run-ci-docker.sh` via `compose.ci.yaml` with zero live LLM keys), verify `git diff --cached --name-only` and secret scans are clean, and enable versioned hooks via `git config core.hooksPath .githooks` (`.githooks/pre-push`). Keep `.gemini/settings.json` and `.claude/settings.json` untouched.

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
