# 04 — Frontend Dual 2D/3D Architecture, Router, Tokens & 2-Tier SVG System (`docs/en/04-frontend-3d-and-design.md`)

**Navigation**: [README](../../README.md) | [01. Product Spec](01-product-specification.md) | [02. Architecture & Backend](02-architecture-and-backend.md) | [03. API & Database](03-api-and-database.md) | **04. Frontend 3D & Design** | [05. Docker & Demo Runbook](05-docker-demo-runbook.md)

---

## 1. "HUST Technical Blueprint" & Anti-AI-Slop Charter

**Hust Power** rejects generic SaaS/AI templates and caro/grid/checkerboard/graph-paper backgrounds in favor of **Direction A ("HUST Technical Blueprint")** (`docs/DESIGN_DIRECTION.md`), chosen over Warm Editorial (Direction B) and Dark-First Neon Console (Direction C) for sunlit lecture-hall legibility (`D9`/`TC`/`D4`) and clean status separation.

### Mandatory Anti-AI-Slop & Anti-Caro Rules

1. **No generic purple/blue/cyan SaaS gradients and ZERO caro/grid/checkerboard/dot-grid/graph-paper backgrounds globally** — across all pages, `BrandIntroSplash`, cards, modals, `ComplexSvg.tsx` schematics, and 3D scenes (`antiCaroGuard.test.ts` verified across all stylesheets and templates; preserving semantic 45-degree color-blind diagonal hatches, 3D window mullions, SVG chart dashed gridlines, and CSS `display: grid`). Surfaces stay crisp warm-paper/slate (`--pl-bg-canvas`, `--pl-bg-surface`, `--pl-bg-subtle`) with `1px` structural borders.
2. **No default shadcn/Tailwind-demo cards or pervasive `backdrop-blur`** — use opaque blueprint panels that preserve contrast over 2D/3D map layers.
3. **No uniform 3-card hero grids, decorative blobs, or centered-everything layouts** — use asymmetric operational workspaces built for 5-second scanning between classes.
4. **Zero emojis and zero external icon packs** — never import Lucide, Heroicons, Font Awesome, Material, Feather, Phosphor, or Tabler.
5. **No raw hex literals or magic spacing** — route every visual value through `--pl-*` CSS custom properties derived from W3C DTCG `v2.0.0`.

---

## 2. Design Tokens (`v2.0.0`, Round 3) & 26-Pair WCAG 2.2 AA Contrast Matrix

### 2.1 Round 3 & Round 11 Token Synchronization (`frontend/src/styles/tokens.css`)

| Metric / Token | Round 1–2 Baseline | Round 3–11 Synchronized (`tokens.css` & `DESIGN_DIRECTION.md`) |
| --- | --- | --- |
| **Light Surfaces & Borders** | `#F6F7F9` / `#EAEEF3` / `#D0D7E2` / `#647284` | `--pl-bg-canvas: #F6F6F3`, `--pl-bg-subtle: #EFEFE9`, `--pl-bg-grid: #E3E3DC`, `--pl-border-subtle: #E2E2DA`, `--pl-border-control: #6B7280` |
| **Dark Surfaces & Borders** | `#0D131A` / `#151E29` / `#1E2938` / `#2A374A` | `--pl-bg-canvas: #0B0F17`, `--pl-bg-surface: #111827`, `--pl-bg-subtle: #1A2232`, `--pl-bg-grid: #243044`, `--pl-border-subtle: #243044` |
| **Brand Accent & Workspace Cap** | `--pl-max-workspace: 1680px` | Added `--pl-brand-accent` (`#B45309` Light / `#FBBF24` Dark) for `HustPowerLogo` and `--pl-qr-bg: #FFFFFF` / `--pl-qr-fg: #111827` preserving light-background dark-module QR polarity in both themes; expanded `--pl-max-workspace: 1840px` for `1920x1080` displays |
| **Round 11 Density & TopCV Motion Tokens (`[TARGET]`)** | Fixed `44px` controls, `4–8px` radii | `--pl-control-h: 38px` (`36–40px` band) and `--pl-control-compact-h: 34px` on `@media (pointer: fine) and (min-width: 768px)` (`--pl-touch-min: 44px` preserved on `< 768px`, `pointer: coarse`, and `.pl-auth-shell`); `--pl-radius-card: 12px`, `--pl-radius-pill: 999px`, `--pl-duration-hover: 160ms` (`0ms` under `prefers-reduced-motion: reduce`), `--pl-shadow-hover` (`0 8px 24px rgba(17,24,39,0.10)` light / `0 10px 28px rgba(0,0,0,0.55)` dark) |
| **Font Stack** | Self-hosted `@fontsource/*` | `@fontsource/be-vietnam-pro`, `@fontsource/inter`, `@fontsource/jetbrains-mono`, `@fontsource-variable/noto-sans-jp` (`build.assetsInlineLimit: 0`) |

### 2.2 Verified 26-Pair WCAG 2.2 AA Contrast Matrix (`>= 4.5:1` Text, `>= 3.0:1` UI)

| Token Pair | Light Mode Hex | Light Ratio | Dark Mode Hex | Dark Ratio |
| --- | --- | --- | --- | --- |
| `text.primary` / `bg.canvas` | `#111827` / `#F6F6F3` | `16.38:1` | `#F1F5F9` / `#0B0F17` | `17.51:1` |
| `text.primary` / `bg.surface` | `#111827` / `#FFFFFF` | `17.74:1` | `#F1F5F9` / `#111827` | `16.19:1` |
| `text.secondary` / `bg.surface` | `#475569` / `#FFFFFF` | `7.58:1` | `#CBD5E1` / `#111827` | `11.95:1` |
| `text.muted` / `bg.subtle` | `#556275` / `#EFEFE9` | `5.37:1` | `#9BA9BD` / `#1A2232` | `6.68:1` |
| `border.control` / `bg.surface` | `#6B7280` / `#FFFFFF` | `4.83:1` | `#7E8FA6` / `#111827` | `5.38:1` |
| `border.control` / `bg.subtle` | `#6B7280` / `#EFEFE9` | `4.19:1` | `#7E8FA6` / `#1A2232` | `4.83:1` |
| `brand.primary` / `bg.surface` | `#A6192E` / `#FFFFFF` | `7.50:1` | `#F27484` / `#111827` | `6.43:1` |
| `brand.accent` / `bg.surface` | `#B45309` / `#FFFFFF` | `5.02:1` | `#FBBF24` / `#111827` | `10.63:1` |
| `brand.subtleFg` / `brand.subtle` | `#871324` / `#FCEEEF` | `8.66:1` | `#FCA5B0` / `#3A161E` | `8.49:1` |
| `text.inverse` / `brand.primary` | `#FFFFFF` / `#A6192E` | `7.50:1` | `#0B0F17` / `#F27484` | `6.95:1` |
| `focus.ring` / `bg.canvas` | `#005FCC` / `#F6F6F3` | `5.53:1` | `#60A5FA` / `#0B0F17` | `7.54:1` |
| `outletAvailable.fg` / `bg` chip | `#046C4E` / `#E3F7F0` | `5.78:1` | `#34D399` / `#0C2E24` | `7.63:1` |
| `outletAvailable.solid` / `canvas` | `#046C4E` / `#F6F6F3` | `5.95:1` | `#34D399` / `#0B0F17` | `9.98:1` |
| `outletAvailable.solidInk` / `solid` | `#FFFFFF` / `#046C4E` | `6.44:1` | `#062118` / `#34D399` | `8.82:1` |
| `outletInUse.fg` / `bg` chip | `#8A4B00` / `#FEF3DC` | `6.18:1` | `#FBBF24` / `#332208` | `9.16:1` |
| `outletInUse.solid` / `canvas` | `#9A4700` / `#F6F6F3` | `5.92:1` | `#FBBF24` / `#0B0F17` | `11.49:1` |
| `outletInUse.solidInk` / `solid` | `#FFFFFF` / `#9A4700` | `6.41:1` | `#1A1102` / `#FBBF24` | `11.18:1` |
| `noOutlet.fg` / `bg` chip | `#475569` / `#EBEEF2` | `6.51:1` | `#CBD5E1` / `#1E293B` | `9.85:1` |
| `noOutlet.solid` / `canvas` | `#526071` / `#F6F6F3` | `5.93:1` | `#94A3B8` / `#0B0F17` | `7.48:1` |
| `noOutlet.solidInk` / `solid` | `#FFFFFF` / `#526071` | `6.42:1` | `#0D131A` / `#94A3B8` | `7.28:1` |
| `maintenance.fg` / `bg` chip | `#B82914` / `#FDECE8` | `5.45:1` | `#FF8E72` / `#3B150D` | `7.21:1` |
| `maintenance.solid` / `canvas` | `#C23616` / `#F6F6F3` | `5.06:1` | `#FF6B4A` / `#0B0F17` | `6.81:1` |
| `maintenance.solidInk` / `solid` | `#FFFFFF` / `#C23616` | `5.48:1` | `#0D131A` / `#FF6B4A` | `6.62:1` |
| `powerbankReady.fg` / `bg` chip | `#0B5394` / `#E6F1FC` | `6.85:1` | `#7DD3FC` / `#0C283B` | `9.11:1` |
| `powerbankReady.solid` / `canvas` | `#0D5DA3` / `#F6F6F3` | `6.23:1` | `#38BDF8` / `#0B0F17` | `8.95:1` |
| `powerbankReady.solidInk` / `solid` | `#FFFFFF` / `#0D5DA3` | `6.75:1` | `#071D2B` / `#38BDF8` | `8.04:1` |

---

## 3. 4-Channel Color-Blind Safety & 2-Tier Custom SVG System

### 3.1 4-Channel Status Encoding (WCAG 2.2 SC 1.4.1)

Every map marker and legend badge encodes 4 independent channels (color + shape + pattern + localized label) so Protanopia, Deuteranopia, Tritanopia, and Grayscale users never confuse **"In Use"** with **"No Outlet"**:

| Status | Channel 1: Color (Light / Dark) | Channel 2: Silhouette | Channel 3: Stroke / Hatch | Channel 4: Labels (`vi` / `en` / `ja`) |
| --- | --- | --- | --- | --- |
| `outlet-available` | `#046C4E` / `#34D399` | Solid circle + 2-pin socket well | `2px` solid border + solid core | `Còn ổ trống` / `Available` / `空きあり` |
| `outlet-in-use` | `#9A4700` / `#FBBF24` | Rotated rounded diamond | `2px` border + `45deg` diagonal stripe hatch | `Đang dùng` / `In Use` / `使用中` |
| `no-outlet` | `#526071` / `#94A3B8` | Hollow square + horizontal dash | `1.5px` dashed border (`3 2`) | `Không có ổ` / `No Outlet` / `電源なし` |
| `maintenance` | `#C23616` / `#FF6B4A` | Warning triangle + `X` cross | `2px` outline + crisp `X` overlay | `Hỏng / Bảo trì` / `Maintenance` / `点検中` |
| `powerbank-ready` | `#0D5DA3` / `#38BDF8` | Vertical battery capsule | `2px` border + 3-bar charge meter | `Pin 100W sẵn sàng` / `100W Ready` / `100W貸出可` |

### 3.2 Tier 1 (`24x24`) & Tier 2 (`>= 32px`) Custom SVG Pipelines & `HustPowerLogo`

- **Tier 1 (`Icon.tsx` + `svgo.config.mjs`)**: `24x24` `viewBox`, `2px` padding, `1.75px` stroke, `currentColor` only, `focusable="false"`, zero `<title>` tags, covering **`45` icons** (`pl-outlet`, `pl-power-bank`, `pl-desk`, `pl-building`, `pl-laptop-low-battery`, `pl-extension-cord`, `pl-refresh`, `pl-camera`, `pl-upload`, plus distinct `pl-zoom-in` / `pl-zoom-out` and navigation glyphs). `StatusMarker.tsx` uses `React.useId()` sanitization for repeated SVG patterns.
- **Tier 2 & In-House QR (`HustPowerLogo.tsx`, `QrMatrixSvg.tsx`, `public/favicon.svg`, `ComplexSvg.tsx`, `svgo.tier2.config.mjs`)**:
  - **Real ISO/IEC 18004 QR Rendering & Scanning (`@hust-power/qr-encoder`, `@hust-power/qr-decoder`, `QrMatrixSvg.tsx`, `QrScannerModal.tsx`, `qrDecodeWorker.ts`, `qrPayload.ts`)**: `QrMatrixSvg.tsx` encodes live hold payloads (`powerlink://hold/<pickupCode>/<studentCode>`) with `@hust-power/qr-encoder` (`0` runtime deps, compact merged-run `<path>`, dynamic `viewBox` with `quietZone >= 4`, `data-qr-version`, `data-qr-modules`) and renders dark modules on a light background (`--pl-qr-bg`/`--pl-qr-fg`) in both Light and Dark themes. On `/staff/terminal`, `QrScannerModal.tsx` lazy-loads on demand and uses `@hust-power/qr-decoder` (cached `BarcodeDetector` fast path + pure-TS ISO/IEC 18004 GF(256) RS decoder, `0` runtime deps) with `[TARGET]` Round 11 upgrades: reusable `QrScratchBuffers`, integer box-average downscaling, `3x3` unsharp-mask blur recovery, histogram percentile contrast normalization, multi-scale pyramid (`720px`/`1280px` `'fast-video'` and up to `2048px` `'thorough'`), safe clamped ROI tracking with mandatory full-frame fallback, `requestVideoFrameCallback` scheduling, `1280x720` + continuous-focus camera constraints, and off-main-thread module Web Worker (`qrDecodeWorker.ts` with `OffscreenCanvas` + `ImageData` fallback under CSP `worker-src 'self'`), plus `"Upload QR image"` (`decodeImageFile`), `parsePowerLinkQrPayload` HID normalization, and cross-counter lookup.
  - **Bespoke Brand Emblem (`HustPowerLogo.tsx`)**: Supports `'mark'`/`'lockup'` (`viewBox="0 0 64 64"`, fusing HUST's Parabol Gate arch with a 100W electrical conduit across 4 semantic `<g>` layers and `useId()`-sanitized defs `hp-arch-*`, `hp-bolt-*`, `hp-ring-*`, `hp-clip-*`) AND **`'splash'` (`128x128` SVG, zero `<rect>`, `m.path`/`m.circle` + `useId()` `hp-splash-*`)** for the 3-phase kinetic `BrandIntroSplash`, paired with adaptive `frontend/public/favicon.svg` (`@media (prefers-color-scheme: dark)`).
  - **Hardware & Architectural Cutaways (`ComplexSvg.tsx`)**: 100W PD battery internals, round-pin adapters, 3-socket extension cords, and HUST silhouettes (`D9`, `TQB`, `C7` E-shape, `Cổng Parabol`) rendered on clean `--pl-bg-subtle`/`--pl-bg-canvas` fills with zero graph-paper `<pattern>`.
  - **Tier 2 SVGO (`svgo.tier2.config.mjs`)**: Preserves `id` and `<defs>` (`cleanupIds: false`, `removeUselessDefs: false`) while stripping `<title>` and metadata.

---

## 4. Explicit Router, Auth/Admin UI & Dual 2D/3D HUST Spatial Architecture

### 4.1 Native History API Router, Minimalist UX (`F9`–`F11`) & Auth/Admin Flows (`src/router/`, `features/auth/`, `features/workspace/`, `features/admin/`)

- **Zero External Router Dependency**: Native History API router (`RouterContext.tsx`, `Routes.tsx`, `RoleGuard.tsx`, `Link.tsx`, `matchRoute.ts`, `sanitizeNext.ts`) handles `popstate` Back/Forward sync, `?next=` open-redirect sanitization (including `/forgot-password`), and `AuthContext` hydration via `GET /api/v1/auth/session` (falling back to `GET /api/v1/auth/me` only when authenticated or needed) on reload plus single-flight automatic refresh (`POST /api/v1/auth/refresh` in `api/client.ts`, bypassing `NON_REFRESHABLE_AUTH_PATHS` including `/v1/auth/forgot-password` & `/v1/auth/reset-password`) on `401`.
- **Minimalist Header & Workspace Simplification (`F9`, `F11`)**:
  - `LanguageSwitcher`: Compact listbox dropdown (`VI`/`EN`/`JA` + `Tiếng Việt`/`English`/`日本語`, Arrow/Home/End/Escape navigation).
  - Shared WAI-ARIA APG `<Select>` (`src/components/Select/Select.tsx`): Replaces every native `<select>` element across the application (`OutletFilterBar`, `ShiftStatusBar`, `DeskInspectorDrawer`, `QuickHoldModal`, `StaffTerminalPanel`, `AdminAiPage`, `AdminReportsPage`, `AdminUsersPage`), rendering `role="listbox"` in a `document.body` Portal (`data-pl-select-open="true"`), handling capture-phase `Escape` without dismissing parent modals, diacritic-insensitive typeahead (`normalize('NFD')`), edge-aware upward flip / horizontal clamp, and `>= 44px` touch targets.
  - `ThemeToggle`: Compact icon switch (`role="switch"`, `aria-checked`, sun/moon SVGs without verbose text).
  - `HeaderBar` & Responsive Action Buttons: Consolidates profile (`ProfileModal` + `AvatarCropper`), change password (`ChangePasswordModal`), `OnlineStatusBadge`, Guide trigger, 4-Channel Legend trigger, and Sign Out (or Sign In CTA for unauthenticated visitors on `/map*` / `/lending`) into an Account/Utility Menu (`OnlineStatusBadge` surfaces only when degraded/offline). Action/filter buttons render Icon + single-line `white-space: nowrap` text at `>= 768px` and collapse cleanly via `.pl-btn-icon-mobile` (`>= 44x44px`, localized `aria-label` + `title`) on `< 768px`.
  - Workspace decluttering (`F11` & `R21`): `OutletFilterBar` and `ShiftStatusBar` share an aligned grid; `DeskInspectorDrawer` collapses crowd reporting behind `isReportOpen`; `QuickHoldModal` initializes battery input empty (`''`) instead of `'12'` with a `<Select>` duration preset selector (`30m`/`60m`/`90m`/`120m`, default max `120m`, configurable up to `480m`); `StaffTerminalPanel` keeps one counter selector, initializes `StaffLoginCard` empty (`''`), and defers Sign Out to the Header menu; `AdminUsersPage` opens user creation inside `isCreateOpen` modal.
- **Explicit Path Routes (`19` explicit routes + `*` wildcard)**:
  - `/` (`RootRedirect` -> `/map` for public entry or role home: `STUDENT -> /map`, `STAFF -> /staff`, `ADMIN -> /admin`)
  - `/login` (public; clean centered single-provider card `pl-auth-main--centered` with `[Sign In | Quick Register]` tabs, register tab requiring 8-digit HUST MSSV + `"HUST Email"` transitioning to a Verification Pending card with resend & sandbox link, `"Forgot password?"` link aligned inside `.pl-auth-label-row` leading to `/forgot-password`, and `PasswordSetupModal` when `mustSetPassword: true`)
  - `/verify-email` (public; `VerifyEmailPage.tsx` renders an explicit confirmation CTA on `GET` to defend against mail-scanner prefetching and submits `POST /api/v1/auth/verify-email`)
  - `/forgot-password` (public; `ForgotPasswordPage.tsx` 2-step request code -> reset password flow, displaying local `sandboxPreviewCode` only when returned in non-`prod` sandbox mode, `429 Retry-After` countdown with unmount cleanup, untrimmed `newPassword` parity, and localized `INVALID_RESET_CODE` / `MAIL_DELIVERY_FAILED` handling)
  - `/map`, `/map/:buildingCode`, `/map/:buildingCode/floor/:floorNumber`, `/map/:buildingCode/:roomCode` (public read-only for guests across all 4 spatial levels `Campus -> Building -> Floor -> Room` inside `SpatialStage` via `FloorPlanWorld3D` / `FloorBlueprint2D`; full check-in/leave/report for `STUDENT`, `ADMIN`)
  - `/lending` (public read-only counter stock for guests; `QuickHoldModal`, countdown, 5m-window extend & personal loan status for `STUDENT`, `ADMIN`)
  - `/staff`, `/staff/terminal` (`STAFF`, `ADMIN`)
  - `/admin`, `/admin/overview`, `/admin/buildings`, `/admin/users`, `/admin/reports`, `/admin/ai` (`ADMIN` only; `AdminLayout`, `AdminOverviewPage`, `AdminBuildingsPage`, `AdminUsersPage`, `AdminReportsPage`, `AdminAiPage`)
  - `/403` (`ForbiddenPage`), `/404` & `*` (`NotFoundPage`) with 1-click return to the user's authorized home route. Initial entry displays the non-blocking decorative `BrandIntroSplash` (`components/BrandSplash/`, `z-index: 95`, `pointer-events: none`, `aria-hidden="true"`, `HustPowerLogo variant="splash"`, `2.7s`, zero skip button, returns `null` under `prefers-reduced-motion: reduce`). `AiRobotTrigger` (sculpted 3D R3F `createCurvedVisorShape` / `AiRobotSvg2D` fallback) + compact Big-Tech floating `AiAssistantDrawer` popup (`52–56px` single-row header, `>= 72%` chat viewport, 3 quick chips, `pl-ai-history-popover`, Grammarly-disabled pill composer `rows=1`, `z-index: 55`) render **strictly on authenticated workspace routes** (`/map*`, `/lending`, `/staff*`, `/admin*`) and stay completely hidden on `/`, `/login`, `/verify-email`, `/forgot-password`, `/403`, `/404`, or while unauthenticated.

### 4.2 Verified HUST Spatial Layout (`~26 ha`, `1 unit ≈ 4.2m`, `1 floor ≈ 1.0 unit`)

Right-handed coordinate space: `X` West -> East (`-62..+62`), `Z` North -> South (`-62..+62`):

- **5 Street Axes**: `Đại Cồ Việt` (`NORTH`), `Giải Phóng` (`WEST`), `Trần Đại Nghĩa` (`EAST`), `Tạ Quang Bửu` (`INTERNAL_SOUTH`), `Lê Thanh Nghị` (`SOUTH`).
- **3 Gates & 3 Campus Landmarks**: `Cổng Parabol` (`[-50, -34]` inset ~20m), `Cổng Chính Số 1` (`[-12, -53]`), `Cổng Trần Đại Nghĩa` (`[53, -8]`), `Quảng trường C1` (`[-16, -34]`, `y <= 0.02` beneath `C1` plinth to prevent Z-fighting), `Hồ Tiền` (`[-10, -8]`), `Sân vận động Bách Khoa` (`[-8, 40]`).
- **14 Buildings**: **4 Active (`powerLinkEnabled: true`)** (`D9`, `TQB`, `D4`, `TC`) + **10 Contextual (`powerLinkEnabled: false`)** (`C1`, `C2`, `C7` E-shape 9F, `D3`, `D3-5`, `D5`, `D6`, `D8` 11F, `D7`, `B1` 10F SoICT) — clicking contextual landmarks displays localized architectural cues + 1-tap jump to the nearest active building (`C7 -> D9` clears `searchQuery` and refreshes the room list).

### 4.3 Dual 2D Architectural Blueprint + Realistic HUST 3D & `'2d'` WebGL Fallback

- **Dual Mode Switcher (`OutletMapWorkspace.tsx` -> `SpatialStage.tsx`)**: `OutletMapWorkspace.tsx` (`SPATIAL_VIEW_MODE_STORAGE_KEY`) persists `'2d'` / `'3d'` in `localStorage` (`'powerlink.spatial.viewMode'`, default `'3d'`, writing only on explicit user click) and passes `viewMode` / `onViewModeChange` to `SpatialStage.tsx`.
- **2D Architectural Blueprint (`CampusBlueprint2D`, `BuildingBlueprint2D`, `FloorBlueprint2D`, `RoomBlueprint2D`)**: `800x800` campus schematic with compass, roads, gates, and 14 buildings; building floor stack differentiating counter levels (`T1`/`T3`/`T4`) with interactive `<button type="button">` floor & counter pills (`>= 44px`, `onSelectCounter` jumping directly to `/lending` with that counter selected); Level-3 floor corridor schematic (`FloorBlueprint2D`) with focusable north/south room bay buttons and localized `aria-label`s; and room floorplan with `wall-top` (podium/board or librarian zone + door), `wall-left` (corridor power strip), `wall-right` (windows), and desk grid with `.pl-plug-strip` port cells + 4-channel color-blind legend.
- **Realistic HUST 3D (`CampusScene3D`, `BuildingCutaway3D`, `FloorPlanWorld3D`, `RoomBlueprint3D`)**: Zero `<gridHelper>`; realistic campus trees, sidewalks, 5-axis roads with street signs, multi-material windowed/roofed facades, clickable Level-2 counter desk meshes (`onSelectCounter` jumping to `/lending` with that counter selected), Level-3 floor plan (`FloorPlanWorld3D` with `includeLighting={false}` inside `SpatialCanvas3D`, `corridorSign`-aligned row-2 plaques and desk accessories, `data-draw-calls <= 120` via `DrawCallReporter`), and detailed classroom interiors (`LECTURE_TIERED`, `CLASSROOM_COMPACT`, `LIBRARY_STUDY`, `LIBRARY_GROUP`). `computeBoundingBoxCameraFit` auto-fits the active scene bounding box across all 4 levels on mount, level switch, resize, and `Reset`.
- **Lazy Loading, Demand Frame Loop & WebGL Resilience**: `@react-three/fiber@9.8.2` and `three@0.187.0` load via `React.lazy` + `<Suspense>` + Vite `rolldownOptions.output.codeSplitting.groups`, alongside route-level `React.lazy` splitting (`AdminLayout`, `OutletMapWorkspace`, `LendingWorkspace`, `StaffTerminalPanel`, `AiAssistantDrawer`) and dynamic `@hust-power/qr-decoder` import so `/login` stays ultra-light. `SpatialCanvas3D` runs `<Canvas frameloop="demand" shadows ... preserveDrawingBuffer: false>` (`PCFSoftShadowMap`, `dpr={[1, 1.5]}`) with explicit `invalidate()` calls on camera transitions, `OrbitControls` damping, post-mount `CanvasTexture`/`ExtrudeGeometry` effects, and `~20–30fps` pulsing beacons when `!reducedMotion`. WebGL absence, `ErrorBoundary` catch, or `webglcontextlost` (`event.preventDefault()`) falls back directly to **`'2d'`** with a `.pl-spatial-notice` banner and a `Retry 3D` button. Deterministically disposes Three.js geometries, materials, and renderers on unmount (React 19 `StrictMode` safe).

### 4.4 Frontend Component, 2D/3D Drill-Down & 4-Layer WebGL Fallback Flow

```mermaid
flowchart TD
  AppRoot["App Root - MotionConfig + LazyMotion + RouterContext"] --> Guard["RoleGuard + AuthContext /api/v1/auth/session"]
  Guard --> Stage["SpatialStage - localStorage viewMode default 3d"]
  Stage --> Probe["Layer 1: probeWebGLSupport()"]
  Probe -->|"No WebGL"| Blueprint2D["2D Blueprint Fallback - Campus / Building / Floor / Room"]
  Probe -->|"OK"| ErrBound["Layer 2: ErrorBoundary"]
  ErrBound -->|"Error"| Blueprint2D
  ErrBound -->|"OK"| Lazy3D["Layer 3: React.lazy + Suspense SpatialCanvas3D"]
  Lazy3D --> Watchdog["Layer 4: 4000ms Watchdog & webglcontextlost"]
  Watchdog -->|"Lost / Timeout"| Blueprint2D
  Watchdog -->|"Ready"| L1["Level 1: CampusScene3D - 14 Buildings & 5 Axes"]
  L1 -->|"Active D9/TC/D4/TQB"| L2["Level 2: BuildingCutaway3D - Floors & Counters"]
  L1 -->|"Contextual C1..B1"| Jump["Architectural Card + 1-Tap Jump"]
  L2 -->|"Select Floor"| L3["Level 3: FloorPlanWorld3D - All Floor Rooms"]
  L3 -->|"Select Room"| L4["Level 4: RoomBlueprint3D - Desks & Ports"]
  Blueprint2D -->|"Retry 3D"| Probe
```

---

## 5. Choreographed Motion (`motion@14.14.0`) & TopCV-Inspired Surface Polish

- Wrap the application root in `<MotionConfig reducedMotion="user">` and `<LazyMotion features={domAnimation}>` (using `m` components at `~5 KB` vs `~43 KB` full bundle).
- **TopCV-Inspired Controls & Surface Motion (`[TARGET]`, Preserving HUST Crimson & Zero-Caro Rule)**:
  - Soft pill buttons, filter chips, and segmented controls (`--pl-radius-pill: 999px`), circular stepper/icon buttons (`999px`), and rounded cards (`--pl-radius-card: 12px`) with subtle resting border/`--pl-shadow-sm`.
  - Under `@media (hover: hover)`, interactive buttons/pills gently lift (`transform: translateY(-1px)`) and interactive room/counter cards elevate (`transform: translateY(-2px); box-shadow: var(--pl-shadow-hover)`) over `--pl-duration-hover: 160ms` with `var(--pl-ease-standard)`, while `:active:not(:disabled)` applies `transform: translateY(0) scale(0.985)`.
- Animate exclusively GPU-composited and color/shadow properties (`transform`, `opacity`, `background-color`, `border-color`, `color`, `box-shadow`, lightweight SVG `stroke-dashoffset`), targeting `60fps` and `CLS <= 0.05`. Never animate `width`, `height`, `top`, `left`, `margin`, or `padding`.
- Honor `prefers-reduced-motion: reduce` and `useReducedMotion()` by zeroing `--pl-duration-hover`/`--pl-duration-fast`/`--pl-duration-base`, disabling hover `transform` lift, and halting R3F `useFrame` / demand-pulse ambient animations.

### 5.1 3-Phase Kinetic Splash (`2.7s-3.02s`), Auth-Only Sculpted 3D Robot & Compact Popup State Flow

```mermaid
stateDiagram-v2
  [*] --> SplashGate: "Check sessionStorage hust_power.intro_splash.seen"
  SplashGate --> SplashActive: "Unseen, not PasswordSetupModal & not reduced-motion"
  SplashGate --> RouteGate: "Already seen, suppressed or reduced-motion -> null"
  SplashActive --> SplashExit: "2700ms kinetic reveal (pointer-events none)"
  SplashExit --> RouteGate: "320ms natural exit"
  RouteGate --> NoAiWidget: "Unauth or /login /verify-email /forgot-password /403 /404"
  RouteGate --> AuthWorkspace: "Authenticated + /map /lending /staff /admin"
  state AuthWorkspace {
    [*] --> RobotLauncher
    RobotLauncher --> Robot3D: "Lazy sculpted AiRobotCanvas3D <= 4000ms"
    RobotLauncher --> Robot2D: "WebGL missing or lost -> AiRobotSvg2D"
    Robot3D --> FloatingPopup: "Click AiRobotTrigger (z-55 bottom-right)"
    Robot2D --> FloatingPopup: "Click AiRobotTrigger (z-55 bottom-right)"
    FloatingPopup --> HistoryPopover: "Click pl-clock header icon"
    HistoryPopover --> FloatingPopup: "Select thread or start new"
    FloatingPopup --> SSEStream: "POST /api/v1/ai/chat + Action Card"
    SSEStream --> FloatingPopup: "Stream done / confirm action"
    FloatingPopup --> RobotLauncher: "Close / Escape / Outside pointerdown"
  }
```

---

## 6. Self-Hosted Fonts (`assetsInlineLimit: 0`) & Trilingual i18n (`vi` / `en` / `ja`)

- **`vite.config.ts` `build.assetsInlineLimit: 0`**: Forces Vite to emit all `182` static `.woff2` files for `@fontsource/be-vietnam-pro@5.3.0`, `@fontsource/inter@5.3.0`, `@fontsource/jetbrains-mono@5.3.0`, and `@fontsource-variable/noto-sans-jp@5.3.0` under `/assets/` with zero `data:font/` URIs, guaranteeing `0` `CSP font-src 'self'` console errors and zero external Google Fonts `<link>` requests.
- Enforce a strict TypeScript `TranslationDictionary` across `src/i18n/{index.tsx,vi.ts,en.ts,ja.ts}` (`vi` default with full diacritics, localized architectural cues & contextual building facts, Hold `< 60s` vs Loan `<= 5m` urgent threshold, `"sau"`/`"Làm mới"` copy, localized dates), `<html lang>` synchronization, `tabular-nums`, and localized `ProblemDetail.code` mapping.

---

## 7. 4-Device Responsive Architecture & Desktop vs. Touch Density (`1920x1080` & `375x812`)

- **Round 11 Density Scaling (`[TARGET]`)**: On fine-pointer desktop/tablet (`@media (pointer: fine) and (min-width: 768px)`), workspace controls outside `.pl-auth-shell` target `36–40px` (`--pl-control-h: 38px`, `--pl-control-compact-h: 34px`) with compact `14px` `.pl-ws-shell` typography, `12px–14px` panel padding/gaps, and a `48–54px` single-row header. Mobile (`< 768px`), coarse pointers (`@media (pointer: coarse)`), and `.pl-auth-shell` (`/login`, `/forgot-password`) strictly lock `--pl-touch-min: 44px` (`>= 44x44px` targets and `/login` visual parity preserved).

| Device Class | Viewport | Layout Contract |
| --- | --- | --- |
| **Mobile** | `375x812` (`375–430px`) | Single-row compact header (`<= 56px`), compact `44px` `PinnedActiveBar` with 1-tap **"Rời chỗ"**, compact `<= 54px` `MobileBottomNav`, collapsible filters, bottom-sheet drawer, `>= 44x44px` tap targets, `scrollWidth <= innerWidth`. |
| **Tablet** | `768–1023px` | 2-pane split keeping the Dual 2D/3D stage prominent alongside a collapsible filter rail and slide-over inspector (`34–38px` controls on fine pointers; `>= 44px` on coarse pointers). |
| **Laptop** | `1024–1439px` (`720–768px` height) | Compact top header (`48–54px`), aligned filter & search grid (`--pl-space-3`), compact `34–38px` fine-pointer controls, and `clamp(330px, calc(100dvh - 380px), 500px)` `.pl-spatial-canvas-host` height keeping `/map` free of initial vertical scroll on `1366x768`. |
| **External Desktop** | `1440–1920px+` | Bounded `--pl-max-workspace: 1840px` workspace with `.pl-spatial-canvas-host` height `clamp(500px, calc(100dvh - 390px), 680px)` (zero initial vertical scroll on `1920x1080`), compact desktop density, plus inspector drawer & compact 4-channel legend below the stage. |

---

## 8. Frontend Quality, Lint & Testing Gates (`[EXISTS]`)

- **Zero-Warning Lint & Typecheck**: Root workspace scripts `npm run lint:packages && npm run typecheck:packages && npm run build:packages` plus frontend `npm run lint --workspace=frontend` (`eslint@9.39.5` `--max-warnings=0`), `npm --workspace=frontend exec -- tsc --noEmit` (`typescript@6.0.3`, `strict: true`, `moduleResolution: "bundler"`), `npm run svgo:check --workspace=frontend` (`svgo@4.1.0` Tier 1 & Tier 2 validation), `npm run build --workspace=frontend` (`vite@8.4.0`).
- **Vitest Suite**: Workspace QR package unit + cross-validation tests (`npm run test:packages`) plus Frontend Vitest suite (`node:26.13.1`, covering `antiCaroGuard`, `QrMatrixSvg` real ISO/IEC 18004 round-trip decode, `QrScannerModal` camera/upload & stream teardown, `qrPayload`, WAI-ARIA APG `<Select>`, Level-2 counter click-to-lending navigation, 4-level drill-down + `FloorBlueprint2D` + `corridorSign`, Router, non-blocking `BrandIntroSplash`, auth-only `AiRobotTrigger` + `AiAssistantDrawer`, JWT/Verified Register/PasswordSetup/ForgotPassword Auth flows, `AdminAiPage`, Dual 2D/3D scenes, StrictMode disposal, WebGL fallback, Lending, and i18n).

---

**Related**: [Tech Stack Decisions](../TECH_STACK_DECISIONS.md) | [Design Direction](../DESIGN_DIRECTION.md) | [Round 3 Research Sources](../research/ROUND3_SOURCES.md)
