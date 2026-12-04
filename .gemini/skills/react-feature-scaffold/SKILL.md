---
name: react-feature-scaffold
description: Use when creating or modifying React 19.3, TypeScript 6.0, and Vite 8.4 frontend modules; enforces lazy 3D/Motion boundaries, trilingual vi/en/ja i18n, self-hosted fonts, resource cleanup, and zero-warning ESLint/TSC.
---

# React + TypeScript Feature Scaffold Workflow

## 1. Toolchain & Scope

- Target **React `19.3.1`**, **TypeScript `6.0.3`** (`strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`, `moduleResolution: "bundler"`, JSX `react-jsx`), **Vite `8.4.0`**, and **Node `26.13.1` LTS**.
- Confirm all edits stay within the active milestone scope and use dependency versions pinned in `docs/TECH_STACK_DECISIONS.md`.

## 2. Directory & Lazy 3D / Motion Architecture

- Keep `src/styles/` for DTCG-derived `--pl-*` CSS tokens (`tokens.css`), global styles, and CSS 3D fallback rules (`spatial3d.css`).
- Keep `src/components/Icon/` for Tier 1 `<Icon />`, `<StatusMarker />`, and Tier 2 multi-layer custom SVGs.
- Keep `src/i18n/` for trilingual copy (`index.tsx`, `vi.ts`, `en.ts`, `ja.ts`) and `src/api/` for typed fetch clients + RFC 9457 `ProblemDetail` parsing.
- Place domain slices under `src/features/<feature-name>/` (`outlet-map`, `lending`, `onboarding`) with acyclic imports.
- **Lazy 3D & Motion Boundaries**:
  - Wrap the application root in `<MotionConfig reducedMotion="user">` and `<LazyMotion>` (`m` from `motion/react-m`).
  - Lazy-load `@react-three/fiber` and `three` scenes via `React.lazy(...)` + `<Suspense>` + `<ErrorBoundary>` + `webglcontextlost` listener falling back seamlessly to CSS 3D isometric / 2D views. Configure Vite `manualChunks` to isolate 3D and motion vendor chunks cleanly.

## 3. Trilingual i18n (`vi` / `en` / `ja`) & Self-Hosted Fonts

- Enforce a single strict TypeScript `TranslationDictionary` interface across `vi.ts` (default, full Vietnamese diacritics), `en.ts`, and `ja.ts` so missing keys fail `tsc --noEmit`.
- Switch languages live without reloading, update `<html lang>`, persist selection safely (`localStorage` with `vi` fallback), format telemetry (`D9-306`, `100W`, countdowns) with `tabular-nums`, and map backend `ProblemDetail.code` errors to localized copy.
- Import `@fontsource/*` font packages locally in bundle entry; remove external Google Fonts `<link>` CDN tags from `frontend/index.html` so offline Docker demos and strict `CSP font-src 'self'` work seamlessly.

## 4. Environment, Timers & Resource Cleanup

- Validate required `import.meta.env` keys at startup; never put secrets in `VITE_*`; route API calls through relative same-origin `/api/*`.
- Compute countdowns (Quick Hold 5m, Loan 2h, 10m warning, shift end) from server timestamps using an injectable time source (`nowMs: () => number`, never raw scattered `Date.now()` in test-sensitive logic) and re-sync on `visibilitychange`.
- Deterministically clean up every `setInterval`, `setTimeout`, `requestAnimationFrame`, window/DOM listener, `AbortController.abort()`, and Three.js `dispose()` in `useEffect` teardowns (React 19 StrictMode safe).

## 5. Lint, Typecheck, Test & Build Gate (`0 errors, 0 warnings`)

- Run and capture raw outputs after the final edit:
  - `npm run lint` (`eslint . --max-warnings=0` configured with `eslint`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-jsx-a11y` pinned in `docs/TECH_STACK_DECISIONS.md`)
  - `npx tsc --noEmit`
  - `npm test` (Vitest + Testing Library behavior/edge tests)
  - `npm run build`
- Enforce DRY, SRP, custom hooks, no `any`, no unused vars, no magic numbers, and no raw hex colors outside `tokens.css`.
- Verify live on `localhost` via `/browser` using `real-world-verification`.
