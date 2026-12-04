---
name: custom-icon-design
description: Use when designing, optimizing, or reviewing PowerLink custom SVGs; covers Tier 1 24x24 UI icons and Tier 2 multi-layer animated hardware/campus SVGs with useId()-safe defs, SVGO 4.1.0 rules, and zero emoji.
---

# Custom SVG Icon Design Workflow

Never import or copy icons from Lucide, Heroicons, Font Awesome, Material Icons, Feather, Phosphor, Tabler, or emoji. Every graphic icon and schematic in PowerLink is custom-authored for HUST's campus power domain.

## 1. Concept & Naming

- Tie metaphors directly to PowerLink's campus power domain (`outlet`, `power-bank-100w`, `desk`, `building-d9`, `laptop-low-battery`, `extension-cord`, `adapter-round-pin`, `campus-parabol`).
- Name files and icon registry keys in lowercase `kebab-case` describing the object/meaning, not its color or transient state.

## 2. Tier 1 — Standard UI Icons (`24x24`)

- **Artboard & Safe Zone**: `viewBox="0 0 24 24"`, keep primary geometry inside `2px` padding (`x: 2..22`, `y: 2..22`), balancing optical weight across square (`18x18`), circle (`d=20`), and rectangular (`14x20`, `20x14`) keylines.
- **Stroke & Construction**: Consistent `1.75px` stroke, `stroke-linecap="round"`, `stroke-linejoin="round"`, `fill="none"` (small `currentColor` fills for status dots only), pixel-aligned to `.5` or integer coordinates, minimum `1.5px` clearance between parallel strokes, `currentColor` only (zero hardcoded hex colors).
- **Accessible `<Icon />` Wrapper**:
  - Always set `focusable="false"` and omit `<title>` tags (avoids unwanted OS hover tooltips).
  - Decorative (paired with text): `aria-hidden="true"`.
  - Informative standalone: `role="img"` and `aria-label={label}`.

## 3. Tier 2 — Multi-Layer Complex Custom SVGs (`>= 32px` Hardware & Campus Schematics)

- **Scope**: Detailed 100W PD power-bank cutaway (USB-C ports, internal battery cells, wattage bus), 2-pin/3-pin & round-pin adapter + extension cord schematics, and HUST architectural building silhouettes (`D9`, `TC`, `D4`, `TQB`, `C7` E-shape, `Parabol` gate).
- **Layered Depth Architecture**: Group geometry into semantic `<g>` layers (`base-chassis`, `surface-tint` referencing CSS custom property tokens `--pl-*` or `currentColor` opacity, `technical-lines`, `energy-flow` / `accent-highlight`). Never embed raster bitmaps.
- **`<defs>` ID Collision Prevention**: Whenever a Tier 2 SVG (or patterned `StatusMarker`) defines `<linearGradient>`, `<radialGradient>`, `<pattern>`, `<clipPath>`, or `<mask>`, generate unique IDs via `React.useId()` sanitized for CSS `url(#...)` (`const safeId = reactId.replace(/[^a-zA-Z0-9_-]/g, '');`) so multiple rendered instances never collide in the DOM.
- **Animated Power-Flow Indicators**: Lightweight SVG `stroke-dashoffset` or GPU-composited `transform`/`opacity` pulses may illustrate charging/lending flow, and MUST pause cleanly under `@media (prefers-reduced-motion: reduce)` / `useReducedMotion()`.

## 4. Dual-Mode SVGO `4.1.0` Optimization

- **Tier 1 Config (`frontend/svgo.config.mjs`)**: Strip editor metadata, `style`, `data-name`, `xmlns:xlink`, redundant `id`s, `<title>`, fixed `#000` colors (`convertColors: { currentColor: true }`), and `width`/`height` dimensions while keeping `viewBox`, `role`, and `aria-*`.
- **Tier 2 Rule (`svgo.tier2.config.mjs` or Tier 2 check)**: Preserve `id` attributes and `<defs>` needed by `url(#...)` references (`cleanupIds: false`, `removeUselessDefs: false`, do NOT pass `'id'` to `removeAttrs`, and do NOT force global `currentColor` replacement over token-driven multi-layer fills/gradients), while still stripping `<title>`, editor metadata, and keeping `viewBox` and `aria-*`.

## 5. Review Checklist (Before Accepting Any SVG)

- [ ] Tier 1 icons stay crisp at `16px`, `20px`, `24px`, and `32px` (`>= 1.5px` stroke clearance).
- [ ] Tier 2 complex SVGs render `>= 2` simultaneous instances with unique sanitized `useId()` defs and zero ID collisions.
- [ ] Verified in both Light and Dark themes (`>= 3:1` contrast per WCAG 2.2 AA SC 1.4.11) and under `prefers-reduced-motion: reduce`.
- [ ] Zero external icon libraries, zero embedded raster images, zero `<title>` tags, and zero emoji.
