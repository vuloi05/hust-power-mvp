# Round 1 External Research Sources

- **Evaluated Date**: `2026-12-01`
- **Repository**: PowerLink (Round 1 historical record; migrated to `D:\GitHub\hust-power-mvp` and Compose `name: hust-power` in Round 4)
- **Selection Criteria**: High adoption (star count / official vendor authority), active maintenance (recent commits/releases), reputable maintainers or standards bodies, and direct applicability to Round 1 (Rules/Skills, Java 25 + Spring Boot 4, React 19 + TypeScript 6 + Vite 8, PostgreSQL, Docker Compose Specification, WCAG 2.2 AA / W3C DTCG, and custom SVG icon engineering). All takeaways below are synthesized and adapted to PowerLink without verbatim copying.

---

## 1. Mandatory Studied Repositories (3 Required)

### 1.1 `nextlevelbuilder/ui-ux-pro-max-skill`

- **URL**: `https://github.com/nextlevelbuilder/ui-ux-pro-max-skill`
- **Stars (`2026-12-01`)**: `156,760`
- **Last Push (`pushed_at`)**: `2026-12-01T13:09:24Z`
- **Synthesized Takeaways for PowerLink**:
  - **Selective Activation & Progressive Disclosure**: Keeps the primary `SKILL.md` compact as a routing index with explicit "When to Apply" vs "Skip" boundaries, offloading large lookup tables to external references/data scripts so backend or DevOps turns do not pay unnecessary token overhead.
  - **Structured Token Output**: Separates raw palette/scale primitives from semantic UI tokens and exports machine-readable definitions (compatible with W3C Design Tokens and CSS custom properties) plus a clear override model between global system rules and page-level layouts.
- **Trustworthiness Rationale**: Very high community adoption (156.7k+ stars), MIT-licensed, actively updated on `2026-12-01`, and cleanly separates routing instructions from domain reference data.

### 1.2 `Leonxlnx/taste-skill`

- **URL**: `https://github.com/Leonxlnx/taste-skill`
- **Stars (`2026-12-01`)**: `123,953`
- **Last Push (`pushed_at`)**: `2026-11-26T23:58:12Z`
- **Synthesized Takeaways for PowerLink**:
  - **Quantified Anti-Slop Bans**: Replaces vague "make it look good" advice with concrete, falsifiable bans against template defaults (purple/blue SaaS gradients, uniform 3-card grids, meaningless glow blobs, centered-everything layouts, generic copy filler).
  - **Parameterized Visual Controls**: Defines explicit numeric/structural dials (density, motion restraint, layout variance) and pairs design guidance with browser/DOM verification gates (checking real layout geometry, copy quality, and icon consistency rather than trusting source code alone).
- **Trustworthiness Rationale**: Widely adopted frontend design skill (123.9k+ stars), recently maintained (`2026-11-26`), combining aesthetic discipline with deterministic verification scripts.

### 1.3 `obra/superpowers`

- **URL**: `https://github.com/obra/superpowers`
- **Stars (`2026-12-01`)**: `331,348`
- **Last Push (`pushed_at`)**: `2026-11-28T05:13:56Z`
- **Synthesized Takeaways for PowerLink**:
  - **Minimal Trigger Frontmatter**: Uses `name` and situation-focused `description` ("Use when [trigger condition]...") in `SKILL.md` so agents trigger skills deterministically with minimal startup context cost.
  - **Iron Law Verification & Discipline**: Enforces strict evidence gates before claiming completion (run fresh verification commands and read raw exit codes/output) and closes common agent shortcuts/rationalizations explicitly.
  - **Cross-Platform Layout**: Supports Claude Code, Gemini CLI, and Antigravity conventions simultaneously via clean directory separation and self-contained tests.
- **Trustworthiness Rationale**: 331.3k+ stars, maintained by Jesse Vincent (`obra`) with dedicated skill test suites (`tests/`) and active commits through `2026-11-28`.

---

## 2. Additional High-Quality GitHub Sources (11 Reputable Sources)

| # | Repository & URL | Stars (`2026-12-01`) | Last Push | Synthesized Takeaways for PowerLink | Trustworthiness Rationale |
| --- | --- | --- | --- | --- | --- |
| 1 | **`anthropics/skills`** (`https://github.com/anthropics/skills`) | `203,062` | `2026-11-16T14:22:50Z` | Standardizes the `SKILL.md` + optional `scripts/` / `references/` / `assets/` package anatomy and demonstrates concise task-focused skill authoring (`skill-creator`, `frontend-design`, `webapp-testing`). | Official Anthropic skills repository defining Claude Code skill conventions. |
| 2 | **`agentskills/agentskills`** (`https://github.com/agentskills/agentskills`) | `27,799` | `2026-11-04T19:47:27Z` | Defines the portable cross-agent `SKILL.md` specification: lowercase-hyphen `name` matching the parent directory (<=64 chars), concise trigger `description`, and progressive loading across tools. | Open cross-platform specification backed by major agent tooling maintainers. |
| 3 | **`agentsmd/agents.md`** (`https://github.com/agentsmd/agents.md`) | `25,790` | `2026-09-10T18:46:16Z` | Establishes `AGENTS.md` as a brief root navigation index (commands, repo layout, rule pointers) rather than a monolithic prompt dump. | Industry-standard open specification adopted across coding agents and IDEs. |
| 4 | **`anthropics/claude-code`** (`https://github.com/anthropics/claude-code`) | `157,727` | `2026-12-01T07:23:19Z` | Confirms `.claude/rules/*.md` auto-loading (`paths` frontmatter optional), `.claude/skills/`, and `.claude/settings.json` `permissions.deny` + `hooks.PreToolUse` patterns for blocking git writes and secret reads. | Official Claude Code CLI source repository, updated `2026-12-01`. |
| 5 | **`google-gemini/gemini-cli`** (`https://github.com/google-gemini/gemini-cli`) | `109,488` | `2026-12-01T01:36:53Z` | Confirms `GEMINI.md` `@./path` imports, `.gemini/commands/*.toml` (`description`, `prompt`, `@{...}`, `{{args}}`), `.gemini/skills/`, and `settings.json` (`hooks.BeforeTool`, deprecation of `tools.exclude`). | Official Google Gemini CLI repository, updated `2026-12-01`. |
| 6 | **`spring-projects/spring-boot`** (`https://github.com/spring-projects/spring-boot`) | `81,939` | `2026-11-30T13:20:09Z` | Guides Spring Boot 4.2.0 modular starters (`spring-boot-starter-webmvc`, `data-jpa`, `actuator`), constructor injection, `ProblemDetail` (RFC 9457), `RestClient`, and Actuator DB health probes. | Official Spring Boot framework repository maintained by the Spring team. |
| 7 | **`spring-projects/spring-petclinic`** (`https://github.com/spring-projects/spring-petclinic`) | `9,689` | `2026-11-28T17:35:40Z` | Reference Maven structure, domain-oriented package organization, clean Spring Boot configuration, and PostgreSQL integration test patterns. | Official Spring reference application continuously updated for current Boot releases. |
| 8 | **`alan2207/bulletproof-react`** (`https://github.com/alan2207/bulletproof-react`) | `36,096` | `2026-05-14T13:53:04Z` | Feature-sliced React + TypeScript organization (`src/features/<feature>`), clear separation of server state vs UI state, startup env validation, and Vite + Vitest conventions. | Leading production React architecture guide (36k+ stars). |
| 9 | **`docker/awesome-compose`** (`https://github.com/docker/awesome-compose`) & **`compose-spec/compose-spec`** (`https://github.com/compose-spec/compose-spec`) | `46,796` / `2,744` | `2026-11-30T11:25:12Z` / `2026-11-17T13:01:28Z` | Current Compose Specification patterns: `compose.yaml` without deprecated `version:`, project `name` (`powerlink` in Round 1, standardized to `name: hust-power` in Round 4), per-service `healthcheck` + `depends_on: condition: service_healthy`, named volumes, custom networks, `profiles`, and `develop.watch`. | Official Docker samples and the canonical Compose Specification repository. |
| 10 | **`w3c/wcag`** (`https://github.com/w3c/wcag`) & **`design-tokens/community-group`** (`https://github.com/design-tokens/community-group`) | `1,537` / `2,193` | `2026-12-01T01:52:56Z` / `2026-11-01T16:13:47Z` | WCAG 2.2 AA contrast (`>= 4.5:1` text, `>= 3:1` UI/graphics), non-color-only cues (SC 1.4.1) requiring shape/pattern + text labels on outlet map legends, and W3C DTCG `$type`/`$value`/`$description` token JSON format. | Official W3C standards and Design Tokens Community Group specifications. |
| 11 | **`carbon-design-system/carbon`** (`https://github.com/carbon-design-system/carbon`), **`primer/octicons`** (`https://github.com/primer/octicons`), **`svg/svgo`** (`https://github.com/svg/svgo`) | `9,664` / `8,789` / `22,851` | `2026-12-01T13:40:37Z` / `2026-11-24T16:18:12Z` / `2026-11-08T01:35:24Z` | Professional SVG icon engineering: 24x24px artboard with 2px safe padding, geometric keylines for optical weight balance, pixel-aligned coordinates, consistent stroke/corner geometry, `currentColor`, and SVGO optimization retaining `viewBox` and `aria-*` attributes. | Production design systems from IBM and GitHub plus the industry-standard SVG optimizer. |

---

## 3. Official Vendor Docs & Schema Authorities Verified (`2026-12-01`)

1. **Claude Code Docs & Settings Schema**: `https://code.claude.com/docs` and `https://json.schemastore.org/claude-code-settings.json` — verified `CLAUDE.md` (<200-line guideline), `.claude/rules/` (`paths` frontmatter optional), `.claude/skills/`, and `permissions.deny` (`Bash(git commit *)` space-before-wildcard syntax, `Read(**/.env*)`) + `hooks.PreToolUse` (`hookMatcher` + `hookCommand` with exit code `2` block).
2. **Gemini CLI Docs & Settings Schema**: `https://geminicli.com/docs/` and `https://raw.githubusercontent.com/google-gemini/gemini-cli/main/schemas/settings.schema.json` — verified `GEMINI.md` `@./path` imports, non-auto-loading of `.gemini/rules/`, `.gemini/commands/*.toml` (`description`, `prompt`, `@{...}`, `{{args}}`), `.gemini/skills/`, deprecation of `tools.exclude`, and `hooks.BeforeTool` (`timeout` in ms).
3. **Antigravity Documentation**: `https://antigravity.google/docs` — verified workspace auto-discovery (`AGENTS.md`, `GEMINI.md`, `.agents/rules/`, `.agents/skills/`), confirming workspace `.claude/` and `.gemini/rules/` + `.gemini/skills/` are NOT auto-loaded unless explicitly directed by root entry points (`AGENTS.md`, `GEMINI.md`).
4. **Vietnamese Typography & Accessibility References**: `Be Vietnam Pro`, `Inter`, `Plus Jakarta Sans`, and `JetBrains Mono` GPOS/mkmk stacked-diacritic support (`ệ`, `ộ`, `ằ`, `ữ`), plus Okabe-Ito color-blind-safe differentiation paired with non-color visual encoding.

---

## 4. Rejected Sources

| # | Repository & URL | Stars (`2026-12-01`) | Last Push | Rejection Rationale |
| --- | --- | --- | --- | --- |
| 1 | **`stunstunstun/awesome-spring-boot`** (`https://github.com/stunstunstun/awesome-spring-boot`) | `440` | `2021-12-10T09:23:52Z` | Unmaintained for ~5 years; targets legacy Spring Boot 2.x / Java 8–11 / `javax.*` rather than Spring Boot 4.2.0 / Java 25 LTS / Jakarta EE 11 / `ProblemDetail`. |
| 2 | **`facebook/create-react-app`** (`https://github.com/facebook/create-react-app`) | `103,214` | `2025-02-15T01:32:11Z` | Officially deprecated and sunsetted from React's recommended toolchains; relies on legacy Webpack rather than Vite 8 + React 19 + TypeScript 6. |
| 3 | **`PatrickJS/awesome-cursorrules`** (`https://github.com/PatrickJS/awesome-cursorrules`) | `41,208` | `2026-05-30T18:01:29Z` | Uncurated crowdsourced dump with uneven quality, generic filler, and vendor-locked legacy `.cursorrules` format rather than portable `.claude/` / `.gemini/` / `SKILL.md` standards. |
| 4 | **`lucide-icons/lucide`** (`26,184` stars, `2026-12-01T13:17:53Z`) & **`FortAwesome/Font-Awesome`** (`77,070` stars, `2026-07-15T18:15:53Z`) | `26,184` / `77,070` | `2026-12-01` / `2026-07-15` | Rejected as runtime dependencies or icon sources because PowerLink prohibits external icon libraries and icon fonts; all icons must be custom hand-authored SVGs designed specifically for PowerLink. |
