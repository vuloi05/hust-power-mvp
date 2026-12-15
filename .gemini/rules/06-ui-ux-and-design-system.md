# Rule 06 — UI/UX and Design System

## Anti-AI-Look Constraints (Mandatory Bans)

- Never use generic purple/blue/cyan SaaS gradients, default unstyled shadcn/Tailwind-demo appearances, pervasive glassmorphism (`backdrop-blur` on every card), uniform identical rounded 3-card grids, meaningless decorative background blobs, stock illustrations, or lorem/placeholder marketing copy.
- **Ban Caro, Grid, Checkerboard & Graph-Paper Backgrounds (Mandatory)**: Never use `repeating-linear-gradient` orthogonal grids, dual-axis intersecting `linear-gradient` square grids, `radial-gradient` dot-grids, SVG `<pattern>` square/graph-paper grids, CSS checkerboards, or Three.js `<gridHelper>` on any page, splash screen (`BrandIntroSplash`), card, modal, schematic (`ComplexSvg.tsx`), or 3D scene.
- **Explicitly Preserved Non-Caro Patterns**: This ban strictly preserves (a) the **45-degree diagonal hatch** color-blind status channel (`StatusMarker.tsx` single-axis rotated `<pattern>` and `spatialStage.css` `.pl-desk-tile--in-use` `repeating-linear-gradient(45deg, ...)`), (b) **architectural 3D glass curtain-wall facade mullions** (`spatialTextures.ts` `glassCurtainFacadeTex`), (c) **SVG chart axis reference lines** (`adminAi.css` `.pl-admin-ai-chart-grid`), and (d) CSS Grid layout containers (`display: grid`).
- Never use centered-everything page layouts or inconsistent ad-hoc spacing.
- Never use emoji anywhere in UI, SVG, docs, rules, or placeholder states.

## Real HUST Campus Spatial Grounding (`[TARGET]`)

- Ground the interactive 3D campus and room maps in verified HUST layout documented in `docs/DESIGN_DIRECTION.md` and `docs/research/ROUND2_SOURCES.md`:
  - **14 Real Buildings & Axes**: 5 street axes (`Đại Cồ Việt`, `Giải Phóng`, `Trần Đại Nghĩa`, `Tạ Quang Bửu`, `Lê Thanh Nghị`), 3 gates including `Cổng Parabol` (inset ~20m from Giải Phóng), `Quảng trường C1`, `Hồ Tiền`, `Sân vận động Bách Khoa`, **4 PowerLink-active buildings** (`D9`, `TC`, `D4`, `TQB`), and **10 contextual HUST landmarks** (`C1`, `C2`, `C7` E-shaped 9-story, `D3`, `D3-5`, `D5`, `D6`, `D7`, `D8` 11-story, `B1`).
  - **3-Level 3D Drill-Down**: Level 1 Campus 3D -> Level 2 Building Cutaway (floors + T1/T3/T4 counters) -> Level 2 Floor Focus Sub-State (`/map/:buildingCode/floor/:n`, shown before choosing a room) -> Level 3 Room Blueprint / View-Only Drawer (`roomProfile`: `LECTURE_TIERED`, `CLASSROOM_COMPACT`, `LIBRARY_STUDY`, `LIBRARY_GROUP`).

## Self-Hosted Typography, Tokens & Theme Parity (`[TARGET]`)

- Bundle `@fontsource/*` (`Be Vietnam Pro`, `Inter`, `JetBrains Mono` + clean CJK fallback for `ja`) locally with zero runtime CDN font requests; verify stacked Vietnamese diacritics (`ệ`, `ộ`, `ằ`, `ữ`, `ậ`, `ễ`) plus `en` and `ja` string lengths at `12px`–`16px` without clipping or overflow.
- Reference colors, typography, spacing, radii, elevation, and motion tokens exclusively via `--pl-*` CSS custom properties in `tokens.css` (mapped from `docs/DESIGN_DIRECTION.md`); support balanced Light and Dark modes.

## Interactive 3D & Choreographed Smooth Motion (`[TARGET]`)

- **Primary 3D Engine**: Lazy-load `@react-three/fiber` (v9 major line) + `three` (exact versions pinned in `docs/TECH_STACK_DECISIONS.md`) for interactive 3D campus, cutaway building, and room desk scenes with safe camera bounds and keyboard/button fallback controls.
- **Mandatory WebGL Resilience**: Detect WebGL availability, wrap the 3D scene in a React `ErrorBoundary`, and handle `webglcontextlost` to fall back seamlessly to a **GPU-composited CSS 3D Isometric (`perspective` + `transform-style: preserve-3d`) / 2D Blueprint** view with zero blank screens or crashes.
- **Choreographed Motion (`motion/react`)**: Wrap the app in `<MotionConfig reducedMotion="user">` + `<LazyMotion>` (`m`) for spring-physics drawers/sheets, staggered desk/counter reveals, `layoutId` level transitions, and animated SVG power-flow indicators.
- **60fps & Reduced-Motion Discipline**: Animate exclusively GPU-composited properties (`transform`, `opacity`, lightweight SVG `stroke-dashoffset`); never animate layout geometry (`width`, `height`, `top`, `left`, `margin`, `padding`). Stop R3F `useFrame` ambient motion and heavy spatial transitions when `prefers-reduced-motion: reduce` is active.

## 4-Device Responsive Architecture, WCAG 2.2 AA & Map Legend (`[TARGET]`)

- **Mobile (`375–430px`)**: Single-column thumb-zone layout, pinned active desk/loan status bar, collapsible filters, bottom-sheet detail drawer, minimum `44x44px` tap targets.
- **Tablet (`768–1023px`)**: 2-pane split (compact navigation/filter rail + 3D/isometric stage + slide-over inspector).
- **Laptop (`1024–1366px`, low-height `720–768px`)**: Compact top bar (`<= 64px`) and inline filter strip so the interactive 3D/isometric map and primary actions sit **above-the-fold** without vertical scrolling.
- **External Desktop (`1440–1920px+`)**: Bounded max-width (`--pl-max-workspace: 1840px`) multi-pane command workspace (left filter/topology rail, central 3D stage, right desk/100W counter inspector + persistent legend).
- Enforce `scrollWidth <= innerWidth`, **WCAG 2.2 AA** (`>= 4.5:1` text, `>= 3:1` UI/graphics, full keyboard navigation + `:focus-visible`), **4-channel color-blind-safe map legend** (color + shape + pattern + localized label), and concise 3-step onboarding.

## 2-Tier Custom SVG System (Zero External Libraries / Zero Emoji)

- **Zero external icon packages or icon fonts** (no Lucide, Heroicons, Font Awesome, Material, Feather, Phosphor, Tabler, or emoji).
- **Tier 1 (`24x24` UI Icons)**: `2px` safe padding, `1.75px` stroke, `currentColor`, accessible `<Icon />` wrapper (`focusable="false"`, `aria-hidden="true"` or `role="img"` + `aria-label`, no `<title>`).
- **Tier 2 (`>= 32px` Complex Multi-Layer Custom SVGs)**: Layered hardware cutaways (100W power bank, adapters, extension cords) and HUST architectural schematics using CSS-token fills/strokes, optional `stroke-dashoffset` flow (respecting `reduced-motion`), `React.useId()` sanitized IDs for all `<defs>` (`linearGradient`, `pattern`, `clipPath`, `mask`), and a Tier-2-safe SVGO config that preserves dynamic `id`s and `<defs>` while stripping `<title>`.

## Authenticated-Only AI Assistant & Public Route Isolation (`[TARGET]`)

- Render `AiRobotTrigger` and `AiAssistantDrawer` **ONLY** for authenticated users (`ROLE_STUDENT`, `ROLE_STAFF`, `ROLE_ADMIN`) inside authenticated workspace routes.
- **NEVER** render `AiRobotTrigger` or `AiAssistantDrawer` when unauthenticated (`!user`) or on public, auth, or error routes (`/login`, `/forgot-password`, `/`, `/403`, `/404`).
