<!-- cspell:words VONG -->
# Round 28E — Phase 0 Acknowledgment

- **Date**: `2026-12-15`
- **Branch**: `feat/r27-full-campus` (`HEAD = e37ff7f`)
- **Scope**: Investigate and fix the 3 failing GitHub Actions CI checks on PR #8 (run `49114776311`):
  1. `Packages & Frontend` (`151082449504`): `AiAssistantDrawer.test.tsx` R27 T6 focus assertion.
  2. `E2E Mock Suite` (`151082449907`): `tier4-r28-vision-camera.test.ts` `T4 (R28D)` no-reload ONLINE recovery.
  3. `Production Docker Build` (`151082449765`): `backend/Dockerfile` Maven HTTP 429 resilience against `repo.maven.apache.org`.

## 1. Files Read Before Any Edit

- `.agents/PROMPT_BASE_RULES_EN.txt` (R0–R4)
- `.agents/PROMPT_VONG28E_EN.txt`
- `AGENTS.md`, `GEMINI.md`, `CLAUDE.md`
- `.claude/rules/00-base-rules.md` through `09-research-and-verification.md` (verified 18/18 SHA-256 parity with `.gemini/`)
- `.claude/skills/code-review-checklist/SKILL.md`
- `.claude/skills/docker-compose-ops/SKILL.md`
- `.claude/skills/react-feature-scaffold/SKILL.md`
- `.claude/skills/real-world-verification/SKILL.md`
- `.claude/skills/spring-boot-feature-scaffold/SKILL.md`
- Raw GitHub Actions logs for run `49114776311`: jobs `151082449504`, `151082449907`, `151082449765`, and passing job `151082449785`.

## 2. Applicable Rules & Skills (One Concrete Constraint & Proof Each)

- **Rule 00 (`00-base-rules.md`) / R0–R4**: Stay on `feat/r27-full-campus` with strictly read-only git (`STAGED_COUNT=0`), zero edits to `.agents/` or `.env`, zero live LLM calls (`/api/v1/ai/chat`), and concise Vietnamese milestone updates (`[DANG CHAY]` / `[CAN DUYET - DOI TEAM LEAD]`). Proved via `git status --short` and `STAGED_COUNT=0` check.
- **Rule 01 (`01-project-overview-and-scope.md`)**: Stay strictly within Round 28E CI failure root-causing, deterministic fixes, Maven HTTP 429 resilience, and CI parity comparison; preserve R28 camera SSE/fusion behavior and `vi`/`en`/`ja` support. Proved via diff review against PR #8 scope.
- **Rule 02 (`02-git-workflow.md`)**: Keep Flyway migrations immutable (`V1`–`V30`, `prod/V8`), keep `.claude/` == `.gemini/` 18/18 SHA-256 parity, and run `./scripts/ci/run-ci-docker.ps1` after the final edit. Proved via parity script and `tmp/rounds/r28e/final_ci_docker.log`.
- **Rule 03 (`03-code-quality-and-review.md`)**: Enforce zero-warning lint (`--max-warnings=0`, `tsc --noEmit`), zero `sleep` / arbitrary timeout bumps / weakened assertions, clean timer/effect cleanup, and independent Gate 2 peer review. Proved via lint outputs and Gate 2 review record.
- **Rule 04 (`04-backend-java-spring.md`)**: Preserve Java 25 + Spring Boot 4.2.0 + Maven 3.10.2 compatibility; do not introduce unpinned plugins or runtime dependencies. Proved via `pom.xml` / `.mvn/` / `Dockerfile` inspection and backend `ci-maven` pass.
- **Rule 05 (`05-frontend-react-typescript.md`)**: Keep React 19.3 + TS 6.0 strict clean (`0` errors, `0` warnings) and use injectable clocks / real DOM or fake-timer conditions for deterministic tests. Proved via `npm run lint`, `npx tsc --noEmit`, `npm test`, and 20x repeated Vitest proof.
- **Rule 06 (`06-ui-ux-and-design-system.md`)**: Preserve accessibility (`focus-visible`, modal focus restoration, `aria-modal="true"`), zero caro backgrounds, and zero emoji. Proved via Vitest + E2E CDP checks and Gate 2 audit.
- **Rule 07 (`07-docker-and-environment.md`)**: Keep pinned non-`latest` tags, non-root runtime users, BuildKit hygiene, and `-p hust-power` stack untouched (5/5 healthy). Proved via `docker compose -f compose.yaml -f compose.prod.yaml config -q`, empty-cache Docker build test (`t3_docker_build.log`), and `docker compose -p hust-power ps`.
- **Rule 08 (`08-security-baseline.md`)**: Never open/print `.env`, `*.pem`, `*.key`; zero hardcoded credentials; preserve cookie-only vision stream auth and CSP/OWASP headers. Proved via secret scan and E2E security suite.
- **Rule 09 (`09-research-and-verification.md`)**: Research official docs/issues first (`docs/research/ROUND28E_SOURCES.md`), reproduce failures locally before fixing (`t1_repro_before.log`), verify post-fix 20x (`t1_repro_after.log`), and pass frozen `./scripts/ci/run-ci-docker.ps1` (`final_ci_docker.log`).
- **Applicable Skills**:
  - `react-feature-scaffold`: Governs any React 19 modal/focus/SSE hook changes (`0` lint warnings, StrictMode cleanup).
  - `docker-compose-ops`: Governs `backend/Dockerfile`, BuildKit cache mounts, `.github/workflows/ci.yml`, and `compose.prod.yaml` build verification.
  - `real-world-verification`: Governs honest raw command logs, pre/post reproduction, and empty-cache Docker build proof.
  - `code-review-checklist`: Governs independent Gate 2 review before final freeze.

## 3. Change-Group Re-Read Log

- `Re-read: 00-base-rules.md, 03-code-quality-and-review.md, 05-frontend-react-typescript.md, 07-docker-and-environment.md, 09-research-and-verification.md, react-feature-scaffold, docker-compose-ops, real-world-verification, code-review-checklist, before Round 28E investigation and edits`
- `Re-read: 03-code-quality-and-review.md, 05-frontend-react-typescript.md, 06-ui-ux-and-design-system.md, 07-docker-and-environment.md, react-feature-scaffold, docker-compose-ops, before T2 frontend/E2E fixes and T3 Maven/Docker CI resilience edits`
