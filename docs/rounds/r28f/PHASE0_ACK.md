<!-- cspell:words VONG Testcontainers overlayfs -->
# Round 28F — Phase 0 Acknowledgment

- **Date**: `2026-12-15`
- **Branch**: `feat/r27-full-campus` (`HEAD = 3fad0dc`)
- **Scope**: Investigate and fix the order-dependent backend integration test failure on GitHub Actions run `49498122946` (`FlywaySchemaAndSeedIT.flywayTwoFolderHistoryAndConsolidatedDeltasMatchContract` expected `116000L` vs `32800L`), audit all 26 `*IT.java` classes for shared-state leaks across Spring contexts / Testcontainers PostgreSQL / Caffeine caches / DB rows, and prove multi-order determinism plus full Docker CI green.

## 1. Files Read Before Any Edit

- `.agents/PROMPT_BASE_RULES_EN.txt` (R0–R4)
- `.agents/PROMPT_VONG28F_EN.txt`
- `AGENTS.md`, `GEMINI.md`, `CLAUDE.md`
- `.claude/rules/00-base-rules.md` through `09-research-and-verification.md` (verified 18/18 SHA-256 parity with `.gemini/`)
- `.claude/skills/spring-boot-feature-scaffold/SKILL.md`
- `.claude/skills/postgres-performance-and-migrations/SKILL.md`
- `.claude/skills/code-review-checklist/SKILL.md`
- `.claude/skills/real-world-verification/SKILL.md`
- `docs/rounds/r28e/PHASE0_ACK.md`, `docs/research/ROUND28E_SOURCES.md`
- `backend/pom.xml`, `backend/.mvn/maven.config`, `backend/checkstyle.xml`, `backend/pmd-ruleset.xml`, `backend/spotbugs-exclude.xml`, `backend/src/test/resources/application-test.yml`
- `backend/src/main/resources/application.yml`, `application-prod.yml`, Flyway migrations `V2`, `V10`, `V25`, `V26`, `V28`, `V30`
- All 26 `*IT.java` files, `PostgresTestcontainersConfig.java`, `TestStudentAuthHelper.java`, and vision/admin/topology/security Java classes (`VisionInternalService`, `VisionRepository`, `VisionCameraService`, `VisionHeartbeatSweeper`, `RoomVisionEventBroker`, `StudentLendingEventBroker`, `TokenService`, `RateLimitFilter`, `StaffBootstrapInitializer`, `AdminService`, `AdminRepository`, `TopologyQueryRepository`, `RoomQueryService`, `RoomSummaryCacheReader`, `BuildingTopologyService`).

## 2. Applicable Rules & Skills (One Concrete Constraint & Proof Each)

- **Rule 00 (`00-base-rules.md`) / R0–R4**: Stay on `feat/r27-full-campus` with strictly read-only git (`STAGED_COUNT=0`), zero edits to `.agents/` or `.env`, zero live LLM calls (`/api/v1/ai/chat`), and concise Vietnamese milestone updates (`[DANG CHAY]` / `[CAN DUYET - DOI TEAM LEAD]`). Proved via `git status --short` and `STAGED_COUNT=0`.
- **Rule 01 (`01-project-overview-and-scope.md`)**: Stay strictly within Round 28F order-dependent IT state isolation; preserve `CAM-D4-201` `loop_duration_ms = 116000L` contract and R28 camera fusion semantics. Proved via diff inspection and `FlywaySchemaAndSeedIT` + `ProdFlywayCleanupIT` contract passes.
- **Rule 02 (`02-git-workflow.md`)**: Keep Flyway migrations immutable (`V1`–`V30`, `prod/V8`), keep `.claude/` == `.gemini/` 18/18 SHA-256 parity, and run `./scripts/ci/run-ci-docker.ps1` after the final edit. Proved via parity check and `tmp/rounds/r28f/final_ci_docker.log`.
- **Rule 03 (`03-code-quality-and-review.md`)**: Zero-warning backend lint (`-Xlint:all -Werror`, Checkstyle, PMD, SpotBugs), zero `Thread.sleep`, zero weakened assertions (`116000L` intact), zero hardcoded class order, and independent Gate 2 peer review. Proved via `mvn -B clean verify` raw outputs and Gate 2 review record.
- **Rule 04 (`04-backend-java-spring.md`)**: Preserve Java 25, Spring Boot 4.2.0, Virtual Threads, bounded HikariCP, Caffeine caches, and `java.time.Clock` determinism; do not modify non-test product code without Team Lead approval. Proved via `git diff` path inspection (`src/test/java/` + docs only) and `mvn -B clean verify`.
- **Rule 05 (`05-frontend-react-typescript.md`)**: No frontend edits in Round 28F; verify frontend/packages/e2e remain green in Docker CI. Proved via `ci-node` pass inside `tmp/rounds/r28f/final_ci_docker.log`.
- **Rule 06 (`06-ui-ux-and-design-system.md`)**: Zero emoji in all docs/reports/comments; keep Vietnamese diacritics intact in Vietnamese reports. Proved via `cspell`, `markdownlint-cli2`, and file audit.
- **Rule 07 (`07-docker-and-environment.md`)**: Keep `compose.ci.yaml` (`hust-power-ci`) and `-p hust-power` stack untouched (`5/5` healthy), leave `0` leftover `org.testcontainers=true` containers after verification. Proved via `docker ps` and `docker compose -p hust-power ps`.
- **Rule 08 (`08-security-baseline.md`)**: Never open/print `.env`, `*.pem`, `*.key`; zero hardcoded credentials or secret leaks in test logs/reports. Proved via secret-pattern scan in `run-ci-docker.ps1`.
- **Rule 09 (`09-research-and-verification.md`)**: Record authoritative research in `docs/research/ROUND28F_SOURCES.md` and `tmp/rounds/r28f/DECISIONS.md`; reproduce order failure locally (`t1_order_repro.log`), prove >= 3 distinct class orders including `random` (`t3_multi_order.log`), and freeze with `./scripts/ci/run-ci-docker.ps1` (`final_ci_docker.log`).
- **Applicable Skills**:
  - `spring-boot-feature-scaffold`: Governs Spring TestContext caching, Caffeine cache eviction, and Maven Checkstyle/PMD/SpotBugs compliance in backend ITs.
  - `postgres-performance-and-migrations`: Governs immutable `V1`–`V30`/`prod/V8` contracts, PostgreSQL 18.7 schema/row isolation, and `desks`/`outlet_ports`/`lending_counters`/`battery_units`/`room_cameras` invariants.
  - `code-review-checklist`: Governs independent Gate 2 review before final freeze.
  - `real-world-verification`: Governs honest raw command outputs, T1 local reproduction, T3 multi-order proof on Testcontainers PostgreSQL, and T4 full Docker CI pass.

## 3. Change-Group Re-Read Log

- `Re-read: 00-base-rules.md, 02-git-workflow.md, 03-code-quality-and-review.md, 04-backend-java-spring.md, 09-research-and-verification.md, spring-boot-feature-scaffold, postgres-performance-and-migrations, code-review-checklist, real-world-verification, before Round 28F spec mining and IT leak audit`
- `Re-read: 00-base-rules.md, 02-git-workflow.md, 03-code-quality-and-review.md, 04-backend-java-spring.md, 08-security-baseline.md, 09-research-and-verification.md, spring-boot-feature-scaffold, postgres-performance-and-migrations, code-review-checklist, real-world-verification, before T2 root-cause IT isolation fixes`
- `Re-read: 00-base-rules.md, 03-code-quality-and-review.md, 04-backend-java-spring.md, spring-boot-feature-scaffold, code-review-checklist, before T2 PMD and SpotBugs lint repair`
