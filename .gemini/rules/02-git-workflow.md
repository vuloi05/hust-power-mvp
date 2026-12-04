# Rule 02 — Git Workflow

## 1. Active Round Agent Guardrail (`[EXISTS]`)

- Work strictly on the short-lived branch from `main` assigned by the Team Lead (`[EXISTS]`).
- When the round prompt specifies read-only git and uncommitted changes (binding in Round 1 and Round 2), NEVER run `git add`, `commit`, `push`, `stage`, `amend`, `rebase`, `reset`, `stash`, `tag`, `merge`, `switch`, `restore`, `pull`, or branch deletion (`branch -d/-D/-m/-M`).
- Only read-only inspection commands (`git status`, `git diff`, `git log`, `git show`, `git branch --show-current`, `git ls-files`) are allowed. Propose atomic commit groups in the final report for the Team Lead to execute.

## 2. Repository Git & Branching Standard (`[TARGET]`)

- **Trunk-Based Short-Lived Branches**: Develop new work on short-lived branches (`feat/*`, `fix/*`, `perf/*`, `docs/*`, `chore/*`) created from `main`; never commit directly to `main`. Merge via pull requests using linear history (Squash & Merge or clean rebase).
- **Atomic Commits**: Each commit or commit proposal must represent one cohesive, self-contained logical change that compiles and passes tests independently. Keep DB migrations, backend API slices, frontend UI modules, Docker/infra configs, and documentation in distinct commit groups.
- **Conventional Commits 1.0.0**: Format every commit message and proposal in English as `<type>(<scope>)[!]: <imperative summary>` (`feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`, `chore`, with `BREAKING CHANGE:` footer when breaking) — or use the round prompt's explicit task prefix when specified.
- **Immutable Two-Folder Database Migration Merge Rules (Odd/Even Convention)**:
  - Separate Flyway migrations under `backend/src/main/resources/db/migration/` into two folders configured via `spring.flyway.locations: classpath:db/migration/schema,classpath:db/migration/seed`: `schema/` holds **ONLY odd versions** (`V1`, `V3`, `V5`, ...) for **DDL schema changes only**, and `seed/` holds **ONLY even versions** (`V2`, `V4`, `V6`, ...) for **DML seed/reference data only**.
  - Post pre-deploy `V1`/`V2` consolidation (`schema/V1__init_schema.sql` and `seed/V2__seed_initial_data.sql`), never modify, reorder, or delete any existing `schema/V<odd>__*.sql` or `seed/V<even>__*.sql` migration once created or applied.
  - If concurrent branches produce colliding Flyway version numbers `V<N>`, the later branch MUST renumber its new migration to the next **same-parity** version `V<N+2>` (next odd in `schema/` for DDL, next even in `seed/` for DML) and verify `flyway validate` against both a fresh database and an upgraded database before merge.

## 3. Pre-Proposal / Pre-PR Checklist

- Verify `git branch --show-current` matches the assigned branch.
- Inspect `git status --short` and `git diff` to confirm zero `.env`, `*.pem`, `*.key`, `.agents/`, IDE caches, build outputs (`target/`, `dist/`, `node_modules/`), or temporary screenshots in tracked/untracked output.
- Confirm `.claude/rules/` == `.gemini/rules/` and `.claude/skills/` == `.gemini/skills/` parity before handoff.

## 4. Mandatory Local Docker CI Before Commit/Push

- **Full Docker CI Gate**: Before any `git commit` or `git push` (whenever commits/pushes are permitted), the full CI pipeline MUST pass green inside Docker locally via `./scripts/ci/run-ci-docker.ps1` (Windows PowerShell) or `./scripts/ci/run-ci-docker.sh` (Linux/macOS/Git Bash) using `compose.ci.yaml` (`name: hust-power-ci`), with raw command output recorded and zero live LLM API keys passed (`e2e` runs `--mock` only).
- **Versioned Git Hook Setup**: Configure the repository hook path once per clone with `git config core.hooksPath .githooks` so `.githooks/pre-push` automatically enforces secret/forbidden-file checks, `.gemini` == `.claude` parity, and `./scripts/ci/run-ci-docker.sh` before any push.
- **Pre-Commit Staging & Secret Scan**: Always inspect `git diff --cached --name-only` and run a secret-pattern scan on staged/tracked files before committing; never commit `.env`, `*.pem`, `*.key`, or `Server/`.
