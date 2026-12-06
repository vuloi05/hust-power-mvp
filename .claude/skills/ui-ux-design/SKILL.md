---
name: ui-ux-design
description: Use when designing HUST 3D campus/room spatial views, choreographed motion, design tokens, trilingual typography, light/dark themes, 4-device responsive layouts, or color-blind-safe map legends so PowerLink avoids AI-template looks and meets WCAG 2.2 AA.
---

# PowerLink UI/UX Design Workflow

## When to Apply / Skip

- **Apply**: Designing UI layouts, 3D spatial canvases, CSS 3D isometric fallbacks, choreographed motion, `docs/DESIGN_DIRECTION.md`, CSS tokens, map legends, or reviewing visual components.
- **Skip**: Pure backend/database/Docker work with no UI impact.

## Step-by-Step Execution

### 1. Ground in HUST Real Campus Spatial Identity & Anti-Slop Parameters

- Inspect `docs/DESIGN_DIRECTION.md` and `.gemini/rules/06-ui-ux-and-design-system.md`.
- **3-Level HUST Spatial Grounding**:
  - **Level 1 (Campus 3D)**: Render the verified HUST layout with 5 street axes (`Đại Cồ Việt`, `Giải Phóng`, `Trần Đại Nghĩa`, `Tạ Quang Bửu`, `Lê Thanh Nghị`), 3 gates including `Cổng Parabol` (inset ~20m from Giải Phóng), `Quảng trường C1`, `Hồ Tiền`, `SVĐ Bách Khoa`, and 14 real buildings (`C1`, `C2`, `C7` E-shaped 9-story, `D3`, `D3-5`, `D5`, `D4`, `D6`, `D7`, `D8` 11-story, `D9`, `TQB` 10-story, `B1`, `TC`). Clearly distinguish the **4 active PowerLink buildings** (`D9`, `TC`, `D4`, `TQB` with live beacons) from the **10 contextual HUST landmarks** (subtle blueprint tone + 1-tap navigation to the nearest PowerLink building).
  - **Level 2 (Building Cutaway)**: Interactive floor stack highlighting T1 / T3–T4 lending counters (`D9-T1`, `TC-T1`, `D4-T1`, `TQB-T3`, `TQB-T4`) and T2–T5 classrooms/study halls (`D9-306`, `D9-401`, `D9-501`, `D4-302`, `TC-204`, `TQB-301..501`, `D3,5-201`).
  - **Level 3 (Room 3D Desk & Outlet Blueprint)**: Adapt layout geometry via `roomProfile` (`LECTURE_TIERED`, `CLASSROOM_COMPACT`, `LIBRARY_STUDY`, `LIBRARY_GROUP`) and spatial fields (`mapX`, `mapZ`, `footprintW`, `footprintD`, `floorCount`, `silhouetteType`, `powerLinkEnabled`, `elevationLevel`), contrasting powered wall/window rows (`WALL_OUTLET`, `WINDOW_OUTLET`) against unpowered center desks (`CENTER_NO_OUTLET`) and active HUST 12-period shifts (`CA_1` 06:45–09:15, `CA_2` 09:20–11:50, `CA_3` 12:30–15:00, `CA_4` 15:05–17:35, `SELF_STUDY` 17:45–21:30 & midday `11:50–12:30`).
- **Reinforced Anti-AI-Slop Bans**: Zero generic purple/blue SaaS gradients, zero decorative blobs, zero pervasive `backdrop-blur` glassmorphism on every card, zero uniform 3-card hero grids, zero centered-everything stacks, zero stock illustrations or lorem copy, and **zero emoji**.
- **Mandatory Ban on Caro / Grid / Checkerboard / Graph-Paper Backgrounds**: Strictly forbid caro, graph-paper, checkerboard, or dot-grid backgrounds across ALL pages, brand intro splashes (`BrandIntroSplash` / `brandIntroSplash.css`), cards, modals, Tier 2 schematics (`ComplexSvg.tsx`), and 3D scenes — specifically banning dual-axis `linear-gradient` or `repeating-linear-gradient` square grids, `radial-gradient` dot-grids, SVG `<pattern>` square/graph grids, and Three.js `<gridHelper>`. **Valid non-caro domain patterns to preserve**: (1) single-axis 45-degree diagonal hatch stripes for the color-blind `'outlet-in-use'` channel (`StatusMarker.tsx` `pl-pattern-in-use-*` with `patternTransform="rotate(45)"`, `spatialStage.css` `.pl-desk-tile--in-use`), (2) architectural 3D building facade window mullions (`spatialTextures.ts` `glassCurtainFacadeTex`), (3) SVG chart dashed reference lines (`adminAi.css` `.pl-admin-ai-chart-grid`), and (4) CSS Grid layout containers (`display: grid`).

### 2. Token-Only, Self-Hosted Fonts & Trilingual Type Resilience

- Route every color, elevation, spacing, radius, and motion duration through `--pl-*` CSS custom properties (`tokens.css`).
- Bundle self-hosted `@fontsource/*` fonts (`Be Vietnam Pro`, `Inter`, `JetBrains Mono`, plus clean CJK fallback for `ja`, exact versions pinned in `docs/TECH_STACK_DECISIONS.md`) — zero external Google Fonts runtime links.
- Verify Vietnamese stacked diacritics (`Ổ cắm đang trống`, `Trạm sạc dự phòng 100W`, `Tòa D9 — Tầng 3`, `Rời chỗ`, `Quá hạn`, `Bảo trì`, `Sẵn sàng cấp nguồn`) plus `en` and `ja` translations at `12px`, `14px`, and `16px` regular and semibold without clipping or layout overflow, keeping room/wattage telemetry in `tabular-nums`.
- Verify WCAG 2.2 AA contrast in both Light and Dark themes (`>= 4.5:1` body text, `>= 3:1` large headings, UI controls, and map markers).

### 3. 3D Spatial Architecture & Choreographed GPU-Composited Motion

- **Dual-Tier 3D Strategy**:
  - Primary interactive 3D engine: lazy-load `@react-three/fiber` (v9 major line) + `three` (pinned in `docs/TECH_STACK_DECISIONS.md`) with bounded orbit/pan/zoom, North-up orientation, and direct keyboard/button view controls.
  - **Mandatory WebGL Resilience**: Detect WebGL support, wrap `<Canvas>` in a React `ErrorBoundary`, and handle `webglcontextlost` to fall back seamlessly to a **CSS 3D Isometric (`perspective` + `transform-style: preserve-3d`) / 2D Technical Blueprint** mode sharing the exact same single data source (`hustCampusLayout.ts`), with zero crashes or blank screens.
- **Building Realism Checklist (Mandatory for Every 3D Building)**:
  - No building may be a single untextured box. Every building mesh group MUST implement:
    1. **Real Polygon Footprint**: Extruded `THREE.Shape` / `ExtrudeGeometry` (`bevelEnabled: false` or tight low-segment chamfers only on hero portals) derived from documented OSM/campus ground truth (`C1` portico + wings, `C7` E-shape with dual 9F towers, `TQB` 5F podium + 10F central tower, `D9` H-wing slab, `TC` tilted U-wing, `B1` angled atrium podium + 10F tower, `D3`/`D3-5`/`D5` connected U-complex, `D7` diagonal slab, `D8` 11F stepped high-rise).
    2. **Base / Podium & Massing**: Distinct plinth/stepped podium, entrance canopy or colonnade, and subtle vertical vertex-color AO gradient darkening ground contact and under-eave overhangs.
    3. **Facade Rhythm**: Procedural `CanvasTexture` floor slabs, mullions, spandrels, and pilasters that read clearly as stories, plus warm emissive window lighting on active PowerLink buildings (`D9`, `TC`, `D4`, `TQB`) in Dark mode.
    4. **Roofline Detail**: Roof parapets, mechanical/HVAC plant boxes, stair cores, or sloped auditorium roofs (`C2`).
    5. **Material Identity**: Clear visual material differentiation between institutional masonry/stucco (`C1`, `C2`, classic `D`-blocks), library concrete + blue-grey curtain glass (`TQB`), modern high-tech glass/aluminium (`C7`, `D8`, `B1`), and PowerLink active highlight accents.
    6. **Round 18 Architectural 3D Craft Rules**:
       - **Albedo Multiplication Safety**: Keep tintable procedural `CanvasTexture` bases bright neutral-white (`rgb(220..250)`) because `MeshStandardMaterial` multiplies `color * map` in linear space; double-tinting dark colors collapses glass towers into dark blocks.
       - **Scaled Fog & Frustum Matching**: Scale scene fog `near`/`far` proportionally with camera `framingScale` so 100% of campus buildings stay haze-free across mobile/tablet/laptop/desktop aspects while distant urban context blocks (`castShadow={false}` outside the shadow frustum) fade smoothly into the sky dome.
       - **Convex-Only Bevels**: Enable subtle `ExtrudeGeometry` bevels (`bevelSegments: 1`, `bevelSize <= 0.03`) only on simple convex polygons; keep `bevelEnabled: false` on concave short-edge footprints and add overhanging cornice/plinth caps instead to prevent spike artifacts.
       - **Polygon Selection Outlines & Demand Invalidation**: Render selection/hover highlights as footprint-matched polygon perimeter outlines rather than generic rings, and call `onInvalidate()` on pointer hover/leave so `frameloop="demand"` updates instantaneously even when `reducedMotion === true`.
       - **Non-Darkening Water (`Hồ Tiền`)**: Use low metalness (`<= 0.08`), low roughness (`~0.16`), and a procedural depth/ripple texture (or disposed sky `PMREMGenerator` `envMap`) so water stays vivid blue-teal in both Light and Dark themes.
       - **Level 2/3 Stepped Parity & Shared GPU Budgets**: Step Level 2 cutaway floor slabs (`TQB` 5F podium vs 6..10F tower; `D8` 3F podium vs 4..11F tower) to match Level 1 massing, bind Level 2/3 structural palettes to the parent building, and share `useMemo` `BufferGeometry`/`Material` instances across all desks/floors with deterministic `dispose()` on unmount.
       - **R3F Primitive & Polygon-Offset Hygiene**: Never attach HTML `data-*` props onto React Three Fiber `<group>`/`<mesh>` primitives (`userData` or `name` only), and never apply positive `polygonOffsetFactor` to raised ground zones above a base plane.
- **Campus Environment & Atmosphere**:
  - Render real curved street polylines (`Đại Cồ Việt`, `Giải Phóng`, `Trần Đại Nghĩa`, `Tạ Quang Bửu`, `Lê Thanh Nghị`) with kerbs/pavements and dashed lane markings, `Hồ Tiền` water surface + stone embankment, `Sân vận động Bách Khoa` rotated running track + pitch markings, `Quảng trường C1` + fountain, `Cổng Parabol` inset parabolic arch, varied multi-tier `InstancedMesh` trees and lamp posts, hemisphere + shadow-casting directional sun (`PCFSoftShadowMap`, `ACESFilmicToneMapping`), and a calibrated sky/horizon gradient in both Light and Dark themes.
  - **Anti-Grid Ban**: Zero `gridHelper`, zero caro/square/graph-paper/checkerboard/dot-grid textures or backgrounds anywhere in 3D terrain, plazas, splash screens, cards, or 2D views.
- **3D Label & Pin Rules**:
  - NEVER float giant flat rectangular plates over building roofs. Use compact leader-line pins or roof-anchored screen-space pills projected via `Vector3.project(camera)`.
  - Run deterministic 2D AABB screen-space collision avoidance (prioritizing active PowerLink buildings -> selected building -> contextual landmarks) guaranteeing **`0` overlapping label boxes** and ensuring no label covers its own building across `375x812`, `1366x768`, and `1920x1080` in Light & Dark modes, while preserving keyboard `Tab`/click/focus parity and the 4-channel color-blind legend.
- **3D Performance & Lifecycle Budget**:
  - Target `60 fps` (`<= 16.6 ms` GPU budget on hardware WebGL) and `CLS <= 0.05`.
  - Batch repeated trees, canopies, and lamp posts into `THREE.InstancedMesh`, merge static architectural trims with `BufferGeometryUtils.mergeGeometries`, keep campus draw calls compact (`<= 160` calls on `1366x768`), lazy-load the 3D chunk, and deterministically `dispose()` every `BufferGeometry`, `Material`, and `CanvasTexture` on unmount (React 19 StrictMode safe).
- **Choreographed Smooth Motion (`motion/react`) & TopCV-Inspired Surface Polish**:
  - Wrap the app root in `<MotionConfig reducedMotion="user">` + `<LazyMotion>` (`m`) for spring-physics drawers/sheets, staggered desk/counter reveals, `layoutId` drill-down transitions (Campus -> Building -> Room), and animated SVG power-flow strokes.
  - **TopCV-Inspired Surfaces & Micro-Interactions (Preserving HUST Crimson Identity & Zero-Caro Rule)**:
    - Apply soft pill CTAs, segmented switches, and filter chips (`--pl-radius-pill: 999px`), circular stepper/carousel/icon buttons (`999px`), and rounded architectural cards (`--pl-radius-card: 12px`) with subtle resting border + `--pl-shadow-sm`.
    - Under `@media (hover: hover)`, elevate interactive buttons/pills gently (`transform: translateY(-1px)` + `--pl-shadow-hover` / `--pl-shadow-sm`) and interactive room/counter cards (`transform: translateY(-2px)` + `--pl-shadow-hover`) over `--pl-duration-hover: 160ms` using `--pl-ease-standard: cubic-bezier(0.2, 0, 0, 1)`. Provide crisp `:active:not(:disabled)` tactile press (`transform: translateY(0) scale(0.985)`) and high-contrast `:focus-visible` outlines (`--pl-focus-ring`).
    - Strictly preserve Hust Power crimson (`--pl-brand-primary: #a6192e` light / `#f27484` dark), brass accent (`--pl-brand-accent`), WCAG 2.2 AA contrast, and zero caro/grid/checkerboard backgrounds (never adopt TopCV green or external assets).
  - **GPU-Composited & Color/Shadow Only (`60fps` target)**: Animate exclusively `transform`, `opacity`, color/shadow (`background-color`, `border-color`, `color`, `box-shadow`), and lightweight SVG `stroke-dashoffset`. Never animate `width`, `height`, `top`, `left`, `margin`, or `padding`.
  - **Reduced Motion Gate**: Under `@media (prefers-reduced-motion: reduce)` and `useReducedMotion()`, set `--pl-duration-hover: 0ms`, `--pl-duration-fast: 0ms`, `--pl-duration-base: 0ms`, disable hover `transform` lift (`transform: none`), and halt R3F `useFrame` ambient camera/beacon motion.
  - **Kinetic Brand Intro (`BrandIntroSplash`)**: Present a clean architectural canvas with choreographed `motion/react` + SVG `pathLength` emblem ignition and kinetic `"Hust Power"` wordmark reveal (`transform`/`opacity`/`stroke-dashoffset` only, honoring `prefers-reduced-motion`). Zero loading progress bars, zero corner viewfinder brackets, and zero caro/grid backdrops.

### 4. 4-Device Responsive Layout & Desktop vs. Touch Density Scaling

- **Desktop vs. Touch Density Scaling (`tokens.css` & `.pl-ws-shell`)**:
  - **Desktop Fine Pointer (`@media (pointer: fine) and (min-width: 768px)`)**: Target compact, balanced `36px–40px` interactive control heights (`--pl-control-h: 38px`, `--pl-control-compact-h: 34px`), compact `.pl-ws-shell` workspace scale (`14px` body, `12px` labels, `12px–14px` panel padding/gaps), and a single-row header (`48–54px`, `<= 56px`) so map, filters, and lending cards fit comfortably above the fold without over-zoomed controls or diacritic clipping (`vi`/`en`/`ja`).
  - **Mobile & Coarse Pointer (`< 768px` or `@media (pointer: coarse)`)**: Strictly retain `--pl-touch-min: 44px` (`>= 44x44px` tap targets) for every button, chip, segmented control, and icon action.
  - **Strict Auth Shell Isolation (`.pl-auth-shell`)**: Explicitly lock `--pl-control-h: var(--pl-touch-min)` and `--pl-control-compact-h: var(--pl-touch-min)` on `.pl-auth-shell` (`/login` and `/forgot-password`) so the login card, tabs, `GoogleBrandMark` button, and inputs preserve 100% visual parity.
- **Mobile (`375px–430px`)**: Single-column thumb-zone UX, compact collapsible filters, pinned active-desk / active-loan bar with 1-tap `Rời chỗ`, bottom-sheet drawer, `>= 44x44px` tap targets, `scrollWidth <= innerWidth`.
- **Tablet (`768px–1023px`)**: 2-pane split keeping the 3D/isometric map prominent alongside a collapsible filter/inspector drawer.
- **Laptop (`1024px–1366px`, low-height `720px–768px`)**: Compact top bar (`48–54px`, `<= 56px`) and inline filter strip so the interactive 3D map and primary actions fit **above-the-fold** without vertical scrolling.
- **External Desktop (`1440px–1920px+`)**: Bounded max-width (`--pl-max-workspace: 1840px`) multi-pane command workspace (left topology/filter rail, central 3D stage, right desk/100W lending inspector + persistent legend).
- **Authenticated-Only AI Assistant UX (`AiRobotTrigger` + `AiAssistantDrawer`)**: Render the 3D AI launcher and chat popup **exclusively** for authenticated sessions (`ROLE_STUDENT`, `ROLE_STAFF`, `ROLE_ADMIN`) on workspace routes — NEVER on `/login`, `/forgot-password`, `/`, `/403`, `/404`, or unauthenticated states. Keep the popup header single-row compact (`<= 56px`), allocate `>= 72%` of popup height to the scrollable chat viewport with role-tailored quick-action chips, and use a unified pill composer (`rows={1}` auto-resize, Grammarly extension overlays disabled).

### 5. Color-Blind-Safe 4-Channel Map Legend & Accessibility Gate

- Encode every outlet, desk, and power-bank status across **four channels (color token, distinct geometric silhouette, stroke/SVG pattern, explicit localized text label + `aria-label`)**, distinguishable under protanopia, deuteranopia, tritanopia, and grayscale.
- Pair the legend with a concise 3-step onboarding guide, full keyboard navigation (`Tab`, `Enter`, `Space`, `Escape`, `:focus-visible`), and zero external icon libraries.
