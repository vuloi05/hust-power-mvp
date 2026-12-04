# Rule 00 — Base Rules (R0–R3)

These rules encode the project's permanent operating contract for all agent rounds. Where a round prompt specifies stricter terms, the stricter term wins.

## Marker Convention

- `[EXISTS]`: Established facts, files, or configurations already verified in the repository.
- `[TARGET]`: Conventions, architectures, or gates to implement when building or modifying code.

## R0. State and Scope

- Stay on the trunk-based short-lived branch from `main` prepared by the Team Lead (`[EXISTS]`; Round 1 foundation complete, Round 2+ MVP & production upgrades active). Leave all changes uncommitted unless explicitly authorized.
- Implement only within the active milestone scope defined in `01-project-overview-and-scope.md`.
- `[TARGET]` Once database migrations exist, treat every existing migration file as immutable: never edit, reorder, or rename an existing migration; always create a new numbered migration instead.

## R1. Binding Execution Rules

- Before any edit, read in full the root entry points (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`), all files in `.claude/rules/` (mirrored identically in `.gemini/rules/`), and invoke step-by-step every applicable skill in `.claude/skills/` (mirrored identically in `.gemini/skills/`).
- Re-read applicable rules and skills before every new change group (each logical commit proposal or return from review).
- Git is strictly READ-ONLY during agent rounds (`git status`, `git diff`, `git log`, `git show`, `git branch --show-current`, `git ls-files` only). Never run `add`, `commit`, `push`, `stage`, `amend`, `rebase`, `reset`, `stash`, `tag`, `merge`, `switch`, `restore`, or branch deletion.
- `.agents/` holds Team Lead prompt files `[EXISTS]` and is strictly READ-ONLY. Never create, edit, rename, delete, or depend on `.agents/` from any tracked file or build step.
- Keep `.claude/rules/` == `.gemini/rules/` and `.claude/skills/` == `.gemini/skills/` byte-for-byte identical.
- Write only inside the repository root (`D:\GitHub\hust-power-mvp`), except temporary or screenshot files placed in the OS temp folder (or round-designated git-ignored scratch folder) and cleaned up afterwards. Never install global packages on the host (Docker containers are fine).
- Never open, read, print, or commit `.env`, `*.pem`, `*.key`, credentials, or secret values.
- **Permanent AI Free-Tier Anti-Spam Policy**: NEVER spam-test live LLM provider API keys (`GROQ_API_KEY*`, `OPENROUTER_API_KEY*`, `ORCAROUTER_API_KEY*`, or 9Router upstreams). Automated unit tests, integration tests, E2E test suites, load/performance benchmarks, and scripted `/browser` UI audits MUST use mocks/fakes (`e2e npm run test:mock`, `ai-service pytest` fake clients/DB fixtures) and MUST exclude `/api/v1/ai/chat`. At most `1` single manual live smoke query per round is permitted, and ONLY when an AI provider change is explicitly requested.
- Docker hygiene: scope every Compose command to project `hust-power`; never run `docker system prune` or touch non-`hust-power` containers/volumes.
- Honest gates: claim PASS only after running real checks and capturing raw output and exit codes. Never fabricate numbers, fake tests, or use `sleep` workarounds; run clean builds after renames or deletions.
- Do not add a new quality gate unless the active round prompt asks for it.
- Require Team Lead approval (or explicit round authorization recorded in `docs/TECH_STACK_DECISIONS.md`) before adding any new third-party dependency; pin exact verified versions, verify permissive licenses, and record metadata in `docs/TECH_STACK_DECISIONS.md`.
- Communicate reports in Vietnamese with full diacritics; write code, comments, and Conventional Commit proposals in English; use zero emoji anywhere.

## R2. Frontend and Browser Verification

- `[TARGET]` Test every UI screen, 3D/motion interaction, WebGL fallback, `prefers-reduced-motion`, responsive breakpoint (`375`, `768`, `1024`–`1366` low-height, `1440`–`1920` px), trilingual switch (`vi`/`en`/`ja`), and light/dark theme exclusively on `localhost` via Antigravity `/browser`. Do not treat external headless scripts as a substitute.
- Exercise real user journeys (left/right/double click, full vertical/horizontal scroll check `scrollWidth <= innerWidth`, keyboard Tab/Enter/Space/Escape with visible focus, hover, forms, reload/back/forward, and error/empty/missing-session states) and report raw measurements per page.

## R3. Waiting for the Team Lead

- Whenever blocked on an approval, ambiguous requirement, dependency request, or stop gate:
  1. Safely park work and stop every sub-agent, background job, or unneeded local stack.
  2. Send ONE message beginning with the literal line `[CAN DUYET - DOI TEAM LEAD]` stating the blocker, evidence, recommended option, and exact reply needed to unblock.
  3. End your turn and wait silently until the Team Lead responds.
- Prefix active in-progress status updates with `[DANG CHAY]` so the Team Lead can always distinguish working vs waiting from the last message alone.
