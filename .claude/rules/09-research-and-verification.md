# Rule 09 — Research and Verification

## Mandatory Research-First Workflow

- Before choosing a design, dependency, campus layout, or fix, investigate thoroughly step-by-step and search multiple reputable sources in parallel (official vendor docs, high-star actively maintained GitHub repositories, standards bodies, and verified HUST campus sources) rather than guessing from memory.
- Record all Round 2 external sources, authority/star counts, release/commit dates, synthesized takeaways, and rejected alternatives in `docs/research/ROUND2_SOURCES.md` (never copy third-party text verbatim).

## Honest Gates & Mandatory Raw Lint Outputs

- After every implementation or fix, test the real running artifact immediately and report raw, unedited command outputs and exit codes—never infer success from theory or partial checks.
- **Zero-Warning Lint Proof (`[TARGET]`)**: Completion reports for backend, frontend, Docker, and final verification MUST include raw command outputs and exit code `0` for frontend lint (`npm run lint -- --max-warnings=0`, `npx tsc --noEmit`, SVGO checks) and backend static lint (`mvn -B clean verify` with `-Xlint:all` and Checkstyle/SpotBugs/PMD) confirming `0 errors, 0 warnings`.
- If any check fails, return to root-cause research, fix the underlying code/configuration cleanly (never weaken or fake tests to pass), and re-run full verification.
- Never fake tests, suppress checks, or use `sleep` synchronization in tests.

## Concurrency, Database & Expanded `/browser` Verification (`[TARGET]`)

- **Concurrency & Query Plan Gate**: Verify contended endpoints with multi-threaded race tests against real PostgreSQL (e.g. 50 concurrent hold/check-in threads -> 1 success `201`, 49 `409 Conflict`, inventory `>= 0`) and inspect `EXPLAIN (ANALYZE, BUFFERS)` for hot queries and sweepers.
- **Expanded Antigravity `/browser` Matrix (Rule `00` R2)**: Test live on `localhost` across all **4 device classes** (`375x812` Mobile, `768x1024` Tablet, `1280x720`/`1366x768` low-height Laptop, `1920x1080` Desktop), **Light + Dark** themes, **trilingual (`vi`, `en`, `ja`)** switching, interactive 3D campus/building/room navigation, **WebGL fallback** mode, **`prefers-reduced-motion: reduce`**, keyboard/mouse flows, and error states (`503`/`409`/`429`). When a subagent cannot invoke `/browser` directly, dispatch the exact URL, scenarios, and viewports to the parent/Sentinel session and incorporate the host-verified raw results.
- **Zero Live LLM Spam in Verification & Benchmarks**: Automated `/browser` verification, `tier4` CDP UI audits, E2E suites, and load/performance benchmarks MUST NOT dispatch automated prompts to live LLM upstreams (`Groq`, `OpenRouter`, `OrcaRouter` via 9Router). Use mock providers (`e2e npm run test:mock`, `ai-service pytest` fakes) for AI flow assertions and strictly exclude `/api/v1/ai/chat` from load tests against a live stack.
- Keep temporary test scripts and browser screenshots strictly inside the OS temp directory (or designated git-ignored scratch folder) and clean up once verified.
