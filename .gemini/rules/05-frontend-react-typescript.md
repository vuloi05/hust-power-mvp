# Rule 05 — Frontend (React & TypeScript)

## Stack Baseline (`[EXISTS]` / `[TARGET]`)

- Target **React 19.3.1**, **TypeScript 6.0.3** (`strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`), **Vite 8.4.0**, and **Node.js 26.13.1 LTS**.
- Set TypeScript `moduleResolution: "bundler"` for Vite 8; never use deprecated `"node"` or `"node10"`, Create React App, or unmaintained bundlers.

## Strict ESLint & Clean Code (`[TARGET]`)

- Configure ESLint flat config (`eslint.config.*`) with `eslint`, `typescript-eslint`, `eslint-plugin-react-hooks`, and `eslint-plugin-jsx-a11y` (exact compatible versions verified with `typescript@6.0.3` and `react@19.3.1` and pinned in `docs/TECH_STACK_DECISIONS.md`), plus `"lint": "eslint . --max-warnings=0"` in `frontend/package.json`.
- Every frontend change MUST pass `npm run lint` (`0 errors, 0 warnings`), `npx tsc --noEmit` (`0 errors`), SVGO validation, and Vitest unit tests cleanly.
- Follow DRY, SRP, clean custom hooks for API/timer/3D orchestration, explicit typing (zero implicit/explicit `any`), no unused imports/variables, and no magic numbers or inline raw color literals.

## Architecture, Code Splitting & Runtime State (`[TARGET]`)

- Organize domain modules under `src/features/<feature-name>/` (`outlet-map`, `lending`, `onboarding`) with shared primitives under `src/components/`, `src/styles/`, `src/i18n/`, and `src/api/`. Keep cross-feature dependencies acyclic and explicit.
- Lazy-load heavy 3D/WebGL modules (`@react-three/fiber`, `three`) via `React.lazy` + `Suspense` + `ErrorBoundary` (including `webglcontextlost` recovery to CSS 3D/2D fallback) and configure Vite `manualChunks` cleanly so initial page load remains fast.
- Validate required `import.meta.env` keys at startup; route all browser API requests through same-origin `/api/*` paths; never place secrets or private keys in `VITE_*` variables.
- Compute real-time countdowns (5-minute Quick Hold, 2-hour loan timer, 10-minute alert, shift end) from server ISO timestamps using an injectable time provider (`nowMs: () => number`), re-sync on `visibilitychange`, and deterministically clean up all `setInterval`, `requestAnimationFrame`, event listeners, `AbortController`, and Three.js/WebGL resources on unmount.

## Trilingual i18n & Self-Hosted Fonts (`[TARGET]`)

- Support full trilingual i18n in `src/i18n/` (`vi` default with complete Vietnamese diacritics, `en`, `ja`) backed by a single strict TypeScript dictionary schema so missing translation keys fail `tsc --noEmit`. Switch languages live without page reload, update `<html lang>`, format technical metrics (`D9-306`, `100W`, countdowns) with `tabular-nums`, and localize backend `ProblemDetail.code` errors cleanly.
- Bundle self-hosted fonts via `@fontsource/*` packages (pinned in `docs/TECH_STACK_DECISIONS.md`) inside Vite; remove external Google Fonts `<link>` CDN tags from `frontend/index.html` so offline Docker demos and `CSP font-src 'self'` work 100%.
- Exercise rendered behavior via Vitest/Testing Library and Antigravity `/browser` (Rule `00` R2).
