# Hust Power — Frontend Design Direction, Dual 2D/3D Architecture, Tokens & 2-Tier SVG System

- **Product**: **Hust Power** (HUST Campus Utility — Dual 2D/3D Outlet Map, 100W Laptop Power-Bank Lending & Role-Scoped Workspace; repository/Compose identifiers are `hust-power` in `D:\GitHub\hust-power-mvp`, while CSS custom properties retain `--pl-*`, Java package stays `vn.edu.hust.powerlink`, API field stays `powerLinkEnabled`, and `localStorage` key stays `'powerlink.spatial.viewMode'`)
- **Primary Users**: HUST IT and engineering students (`STUDENT`), lending counter staff (`STAFF`), and system administrators (`ADMIN`) across `D9`, `TC`, `D4`, and `Tạ Quang Bửu Library` (`TQB`) on `375px` mobile, `768px` tablet, `1024–1366px` laptop, and `1440–1920px+` external desktop displays.
- **Languages**: Trilingual live UI (`vi` default with full Vietnamese diacritics, `en`, `ja`).
- **Governing Rules & Skills**: `.gemini/rules/06-ui-ux-and-design-system.md`, `.gemini/skills/ui-ux-design/SKILL.md`, `.gemini/skills/custom-icon-design/SKILL.md`.
- **Scope Note (Round 3–24 Overhaul)**: Rebranded **Hust Power** design specification — clean minimalist surfaces with **mandatory global ban on caro/grid/checkerboard/graph-paper backgrounds** (`antiCaroGuard.test.ts`), calibrated W3C DTCG `v2.0.0` tokens (`--pl-brand-accent`, `--pl-max-workspace: 1840px`), Round 11 compact desktop density (`--pl-control-h: 38px`, `--pl-control-compact-h: 34px` on `pointer: fine` `>= 768px` with `>= 44px` preserved on mobile/coarse pointers and `/login` isolated), TopCV-inspired pill/card/stepper polish (`--pl-radius-card: 12px`, `--pl-radius-pill: 999px`, `--pl-duration-hover: 160ms`, `--pl-shadow-hover`), recalculated 26-pair Light/Dark WCAG 2.2 AA contrast, self-hosted `@fontsource/*` static emission (`build.assetsInlineLimit: 0`), Dual **2D Architectural Blueprint** + **Realistic HUST 3D** 4-level spatial drill-down (`HUST_CAMPUS_3D`: `Campus -> Building -> Floor -> Room` with `dvh` stage sizing & `computeBoundingBoxCameraFit`) with direct `'2d'` WebGL fallback, `1920x1080` + compact `375x812` layouts, shared WAI-ARIA APG Select-Only `<Select>` control, `motion/react` choreography (including non-blocking `BrandIntroSplash` hidden under `prefers-reduced-motion: reduce`), 4-channel color-blind legend, bespoke Tier-2 **`HustPowerLogo`** (`mark`, `lockup`, `splash`) + `favicon.svg`, Round 4–24 Local Auth & Email Verification Polish (`/login`, `/verify-email`, `/forgot-password`), and authenticated-only Big-Tech AI popup & sculpted 3D robot launcher.

---

## 1. Visual Identity Concept & Anti-AI-Look Charter

### 1.1 Domain-Grounded Identity: "HUST Technical Blueprint"

Hust Power solves an acute, practical campus problem: laptop battery anxiety in crowded HUST lecture halls (`D9`, `TC`, `D4`) and `Tạ Quang Bửu Library` (`TQB`), and the counter friction of borrowing a 100W power bank or extension cord. Rather than looking like a generic consumer startup, neon SaaS template, or busy caro/graph-paper background, Hust Power adopts the clean visual grammar of an **architectural drafting studio and technical schematic**:

- **Clean Minimalist Drafting Surfaces (Global Ban on Caro/Grid/Checkerboard/Graph-Paper)**: High-luminance neutral warm-paper surfaces (`#F6F6F3` / `#FFFFFF` / `#EFEFE9`) with **zero** dual-axis `linear-gradient` / `repeating-linear-gradient` square grids, `radial-gradient` dot-grids, CSS checkerboards, SVG `<pattern>` graph-paper grids, or Three.js `<gridHelper>` across all pages, `BrandIntroSplash`, cards, modals, Tier 2 schematics (`ComplexSvg.tsx`), and 3D scenes — automatically enforced by `frontend/src/styles/antiCaroGuard.test.ts` (strictly preserving the 45-degree color-blind hatch in `StatusMarker.tsx`/`.pl-desk-tile--in-use`, 3D glass mullions in `spatialTextures.ts`, SVG chart reference lines in `adminAi.css`, and CSS `display: grid` layout containers).
- **Institutional Anchor + Electrical Status Discipline**: HUST Technical Crimson (`#A6192E` light / `#F27484` dark) paired with warm brass/amber accent (`--pl-brand-accent`: `#B45309` light / `#FBBF24` dark) anchors campus identity and bespoke vector branding, strictly separated from electrical state semantics (emerald-teal for available power, burnt amber for occupied, neutral slate for unpowered desks, high-contrast fault vermilion with warning triangle/cross for maintenance, and blueprint blue for 100W lending stock).
- **Operational Density (`1920x1080` + `375x812`)**: Asymmetric multi-pane layouts, real HUST campus landmarks, and `tabular-nums` monospace telemetry (`D9-306`, `100W`, `4/12 ổ trống`) built for 5-second scanning between classes.

### 1.2 Anti-AI-Look Charter (Mandatory Bans)

Every UI screen and component in Hust Power MUST pass these falsifiable bans:

| # | Banned AI-Template Pattern | Hust Power Replacement Standard |
| --- | --- | --- |
| 1 | Generic purple/blue/cyan SaaS gradients or caro/grid/checkerboard/dot-grid/graph-paper backgrounds | Flat architectural surfaces (`bg-canvas`, `bg-surface`, `bg-subtle`) with `1px` crisp borders and zero caro/grid patterns (`antiCaroGuard.test.ts` verified; preserving 45-deg color-blind hatch, 3D glass mullions, chart lines, and CSS `display: grid`) |
| 2 | Default unstyled shadcn / Tailwind-demo cards | Custom architectural containers, `4px`/`6px`/`8px` technical radii, explicit `4px` spacing rhythm |
| 3 | Pervasive glassmorphism (`backdrop-blur` on every card) | Solid opaque surfaces guaranteeing text contrast over 3D/2D map markers and floorplans |
| 4 | Uniform 3-column centered card grids & hero blobs | Asymmetric task-first workspace (topology/filter rail + Dual 2D/3D spatial stage + desk/lending inspector) |
| 5 | Centered-everything landing-page typography | Left-aligned scan hierarchy (`vi`/`en`/`ja`) with tabular numerical counters |
| 6 | External icon packs, stock illustrations, or emoji icons | Hand-authored Tier 1 (`24x24`) & Tier 2 (`>= 32px` multi-layer, including `HustPowerLogo`) custom SVGs (`pl-*`) only; zero emoji anywhere |
| 7 | Lorem ipsum or vague marketing copy | Concrete HUST domain copy (`Tòa D9 — Tầng 3`, `Pin dự phòng 100W còn 6/10`) |
| 8 | Ad-hoc spacing or raw hex literals in components | Strict `--pl-*` CSS custom properties mapped 1:1 from W3C DTCG tokens |

---

## 2. Evaluated Visual Directions & Chosen Rationale

| Criterion | Direction A: HUST Technical Blueprint (CHOSEN) | Direction B: Warm Study-Hall Editorial (REJECTED) | Direction C: Dark-First Telemetry Console (REJECTED) |
| --- | --- | --- | --- |
| **Core Palette & Surface** | Warm neutral drafting paper (`#F6F6F3`), crisp `#FFFFFF` panels, HUST crimson (`#A6192E`), brass accent (`#B45309`), slate ink (`#111827`), calibrated dark slate (`#0B0F17` / `#111827`) | Warm cream parchment (`#FAF6EE`), espresso ink (`#2B2118`), terracotta & sage accents | Permanent obsidian (`#0A0D12`), neon cyan/lime LEDs, glowing dark cards |
| **Sunlit Lecture Hall Legibility (`D9`/`TC`/`D4`)** | High luminance contrast (`16.38:1` primary text) stays sharp under window glare and dimmed laptop screens | Good contrast for text, but warm cream compresses separation against amber occupied badges | Fails outdoors and near sunlit windows on reflective Windows laptop screens |
| **Color-Blind & 3D Map Clarity** | Neutral cool background maximizes hue + luminance delta across Teal, Amber, Slate, Crimson, and Blue 3D/2D markers | Yellowish background interferes with amber/warning indicators | Neon glows bleed visually and complicate pattern/hatch legibility |
| **Phone-First Scanning (`375px`)** | Crisp `1px` borders, compact `tabular-nums` chips, clear `44px` tap targets without decorative bloat | Editorial serif headings consume vertical mobile viewport height needed for the seat map | High visual fatigue when reading dense status lists on mobile |
| **Light / Dark Parity** | Designed symmetrically from day one with independently verified WCAG 2.2 AA contrast in both modes | Dark mode shifts feel muddy (brownish grays) | Light mode treated as an afterthought or unsupported |

**Selection Rationale**: **Direction A ("HUST Technical Blueprint")** wins across every operational constraint. Cool neutral drafting surfaces give zero hue interference with electrical status indicators, elevate interactive 3D campus geometry cleanly without neon gimmickry, maximize daylight legibility on student laptops and phones, and preserve verified WCAG 2.2 AA contrast in both Light and Dark themes.

---

## 3. Machine-Readable Design Tokens & Verified Contrast

### 3.1 W3C DTCG JSON Specification (`v2.0.0`, Round 3 Synchronized)

All Hust Power design tokens follow the W3C Design Tokens Community Group (`$type`, `$value`, `$description`) schema and map 1:1 to `frontend/src/styles/tokens.css`:

```json
{
  "powerlink": {
    "meta": {
      "schema": "https://tr.designtokens.org/format/",
      "product": "Hust Power",
      "direction": "HUST Technical Blueprint",
      "version": "2.0.0"
    },
    "color": {
      "light": {
        "bg": {
          "canvas": { "$type": "color", "$value": "#F6F6F3", "$description": "Primary warm neutral drafting-paper viewport background" },
          "surface": { "$type": "color", "$value": "#FFFFFF", "$description": "Elevated panel, drawer, and desk map container" },
          "subtle": { "$type": "color", "$value": "#EFEFE9", "$description": "Toolbar, table header, and muted container fill" },
          "grid": { "$type": "color", "$value": "#E3E3DC", "$description": "Subtle architectural divider/blueprint line token (no checkered page bg)" }
        },
        "text": {
          "primary": { "$type": "color", "$value": "#111827", "$description": "Primary body and heading ink" },
          "secondary": { "$type": "color", "$value": "#475569", "$description": "Room metadata, secondary labels, timestamps" },
          "muted": { "$type": "color", "$value": "#556275", "$description": "Helper captions and inactive tab text" },
          "inverse": { "$type": "color", "$value": "#FFFFFF", "$description": "Text/icon ink on solid brand and status fills" }
        },
        "border": {
          "subtle": { "$type": "color", "$value": "#E2E2DA", "$description": "Non-interactive structural hairlines" },
          "control": { "$type": "color", "$value": "#6B7280", "$description": "Interactive input, button, and map tile boundaries (>= 3:1)" },
          "strong": { "$type": "color", "$value": "#475569", "$description": "Active selection and divider emphasis" }
        },
        "brand": {
          "primary": { "$type": "color", "$value": "#A6192E", "$description": "HUST technical crimson primary action & anchor" },
          "primaryHover": { "$type": "color", "$value": "#871324", "$description": "Hovered/pressed primary action crimson" },
          "accent": { "$type": "color", "$value": "#B45309", "$description": "Warm brass/amber accent used in HustPowerLogo conduit & badges" },
          "subtle": { "$type": "color", "$value": "#FCEEEF", "$description": "Tinted brand badge background" },
          "subtleFg": { "$type": "color", "$value": "#871324", "$description": "Brand text inside tinted light-mode badge" }
        },
        "focus": {
          "ring": { "$type": "color", "$value": "#005FCC", "$description": "High-visibility keyboard focus indicator (>= 3:1)" }
        },
        "status": {
          "outletAvailable": {
            "fg": { "$type": "color", "$value": "#046C4E", "$description": "Available outlet text & icon ink" },
            "bg": { "$type": "color", "$value": "#E3F7F0", "$description": "Available outlet tinted chip background" },
            "solid": { "$type": "color", "$value": "#046C4E", "$description": "Available outlet solid map marker fill" },
            "solidInk": { "$type": "color", "$value": "#FFFFFF", "$description": "Ink on available solid fill" },
            "border": { "$type": "color", "$value": "#046C4E", "$description": "Available outlet marker border" }
          },
          "outletInUse": {
            "fg": { "$type": "color", "$value": "#8A4B00", "$description": "In-use outlet text & icon ink" },
            "bg": { "$type": "color", "$value": "#FEF3DC", "$description": "In-use outlet tinted chip background" },
            "solid": { "$type": "color", "$value": "#9A4700", "$description": "In-use outlet solid map marker fill" },
            "solidInk": { "$type": "color", "$value": "#FFFFFF", "$description": "Ink on in-use solid fill" },
            "border": { "$type": "color", "$value": "#9A4700", "$description": "In-use outlet marker border" }
          },
          "noOutlet": {
            "fg": { "$type": "color", "$value": "#475569", "$description": "No-outlet desk text & icon ink" },
            "bg": { "$type": "color", "$value": "#EBEEF2", "$description": "No-outlet desk tinted chip background" },
            "solid": { "$type": "color", "$value": "#526071", "$description": "No-outlet desk solid badge fill" },
            "solidInk": { "$type": "color", "$value": "#FFFFFF", "$description": "Ink on no-outlet solid fill" },
            "border": { "$type": "color", "$value": "#647284", "$description": "No-outlet dashed boundary stroke" }
          },
          "maintenance": {
            "fg": { "$type": "color", "$value": "#B82914", "$description": "Maintenance / fault vermilion text & icon ink" },
            "bg": { "$type": "color", "$value": "#FDECE8", "$description": "Maintenance / fault tinted chip background" },
            "solid": { "$type": "color", "$value": "#C23616", "$description": "Maintenance / fault vermilion solid marker fill" },
            "solidInk": { "$type": "color", "$value": "#FFFFFF", "$description": "Ink on maintenance solid fill" },
            "border": { "$type": "color", "$value": "#B82914", "$description": "Maintenance / fault marker border" }
          },
          "powerbankReady": {
            "fg": { "$type": "color", "$value": "#0B5394", "$description": "100W power bank ready text & icon ink" },
            "bg": { "$type": "color", "$value": "#E6F1FC", "$description": "100W power bank tinted chip background" },
            "solid": { "$type": "color", "$value": "#0D5DA3", "$description": "100W power bank solid badge fill" },
            "solidInk": { "$type": "color", "$value": "#FFFFFF", "$description": "Ink on power bank solid fill" },
            "border": { "$type": "color", "$value": "#0B5394", "$description": "100W power bank badge border" }
          },
          "success": { "$type": "color", "$value": "#046C4E", "$description": "Semantic success alias" },
          "warning": { "$type": "color", "$value": "#8A4B00", "$description": "Semantic warning alias" },
          "error": { "$type": "color", "$value": "#B82914", "$description": "Semantic error alias" }
        }
      },
      "dark": {
        "bg": {
          "canvas": { "$type": "color", "$value": "#0B0F17", "$description": "Deep calibrated slate viewport background" },
          "surface": { "$type": "color", "$value": "#111827", "$description": "Elevated panel, drawer, and desk map container" },
          "subtle": { "$type": "color", "$value": "#1A2232", "$description": "Toolbar, table header, and muted container fill" },
          "grid": { "$type": "color", "$value": "#243044", "$description": "Subtle architectural divider token" }
        },
        "text": {
          "primary": { "$type": "color", "$value": "#F1F5F9", "$description": "Primary body and heading ink" },
          "secondary": { "$type": "color", "$value": "#CBD5E1", "$description": "Room metadata, secondary labels, timestamps" },
          "muted": { "$type": "color", "$value": "#9BA9BD", "$description": "Helper captions and inactive tab text" },
          "inverse": { "$type": "color", "$value": "#0B0F17", "$description": "High-contrast dark ink on bright dark-mode solid pills" }
        },
        "border": {
          "subtle": { "$type": "color", "$value": "#243044", "$description": "Non-interactive structural hairlines" },
          "control": { "$type": "color", "$value": "#7E8FA6", "$description": "Interactive input, button, and map tile boundaries (>= 3:1)" },
          "strong": { "$type": "color", "$value": "#9BA9BD", "$description": "Active selection and divider emphasis" }
        },
        "brand": {
          "primary": { "$type": "color", "$value": "#F27484", "$description": "Accessible luminous HUST crimson on dark surfaces" },
          "primaryHover": { "$type": "color", "$value": "#F68B99", "$description": "Hovered/pressed primary action in dark mode" },
          "accent": { "$type": "color", "$value": "#FBBF24", "$description": "Warm amber/gold accent in dark mode" },
          "subtle": { "$type": "color", "$value": "#3A161E", "$description": "Tinted brand badge background in dark mode" },
          "subtleFg": { "$type": "color", "$value": "#FCA5B0", "$description": "Brand text inside tinted dark-mode badge" }
        },
        "focus": {
          "ring": { "$type": "color", "$value": "#60A5FA", "$description": "High-visibility keyboard focus indicator (>= 3:1)" }
        },
        "status": {
          "outletAvailable": {
            "fg": { "$type": "color", "$value": "#34D399", "$description": "Available outlet text & icon ink" },
            "bg": { "$type": "color", "$value": "#0C2E24", "$description": "Available outlet tinted chip background" },
            "solid": { "$type": "color", "$value": "#34D399", "$description": "Available outlet solid map marker fill" },
            "solidInk": { "$type": "color", "$value": "#062118", "$description": "Ink on available solid fill" },
            "border": { "$type": "color", "$value": "#34D399", "$description": "Available outlet marker border" }
          },
          "outletInUse": {
            "fg": { "$type": "color", "$value": "#FBBF24", "$description": "In-use outlet text & icon ink" },
            "bg": { "$type": "color", "$value": "#332208", "$description": "In-use outlet tinted chip background" },
            "solid": { "$type": "color", "$value": "#FBBF24", "$description": "In-use outlet solid map marker fill" },
            "solidInk": { "$type": "color", "$value": "#1A1102", "$description": "Ink on in-use solid fill" },
            "border": { "$type": "color", "$value": "#FBBF24", "$description": "In-use outlet marker border" }
          },
          "noOutlet": {
            "fg": { "$type": "color", "$value": "#CBD5E1", "$description": "No-outlet desk text & icon ink" },
            "bg": { "$type": "color", "$value": "#1E293B", "$description": "No-outlet desk tinted chip background" },
            "solid": { "$type": "color", "$value": "#94A3B8", "$description": "No-outlet desk solid badge fill" },
            "solidInk": { "$type": "color", "$value": "#0D131A", "$description": "Ink on no-outlet solid fill" },
            "border": { "$type": "color", "$value": "#7E8FA6", "$description": "No-outlet dashed boundary stroke" }
          },
          "maintenance": {
            "fg": { "$type": "color", "$value": "#FF8E72", "$description": "Maintenance / fault vermilion text & icon ink" },
            "bg": { "$type": "color", "$value": "#3B150D", "$description": "Maintenance / fault tinted chip background" },
            "solid": { "$type": "color", "$value": "#FF6B4A", "$description": "Maintenance / fault vermilion solid marker fill" },
            "solidInk": { "$type": "color", "$value": "#0D131A", "$description": "Ink on maintenance solid fill" },
            "border": { "$type": "color", "$value": "#FF6B4A", "$description": "Maintenance / fault marker border" }
          },
          "powerbankReady": {
            "fg": { "$type": "color", "$value": "#7DD3FC", "$description": "100W power bank ready text & icon ink" },
            "bg": { "$type": "color", "$value": "#0C283B", "$description": "100W power bank tinted chip background" },
            "solid": { "$type": "color", "$value": "#38BDF8", "$description": "100W power bank solid badge fill" },
            "solidInk": { "$type": "color", "$value": "#071D2B", "$description": "Ink on power bank solid fill" },
            "border": { "$type": "color", "$value": "#38BDF8", "$description": "100W power bank badge border" }
          },
          "success": { "$type": "color", "$value": "#34D399", "$description": "Semantic success alias" },
          "warning": { "$type": "color", "$value": "#FBBF24", "$description": "Semantic warning alias" },
          "error": { "$type": "color", "$value": "#FF8E72", "$description": "Semantic error alias" }
        }
      }
    },
    "typography": {
      "fontFamily": {
        "display": {
          "$type": "fontFamily",
          "$value": ["Be Vietnam Pro", "Noto Sans JP Variable", "Hiragino Sans", "Yu Gothic UI", "Meiryo", "Segoe UI", "system-ui", "sans-serif"],
          "$description": "Self-hosted Vietnamese stacked-diacritic display font + Japanese CJK fallback"
        },
        "body": {
          "$type": "fontFamily",
          "$value": ["Inter", "Be Vietnam Pro", "Noto Sans JP Variable", "Hiragino Sans", "Yu Gothic UI", "Meiryo", "Segoe UI", "system-ui", "sans-serif"],
          "$description": "Dense trilingual UI copy and tables with tabular-nums support"
        },
        "mono": {
          "$type": "fontFamily",
          "$value": ["JetBrains Mono", "Cascadia Mono", "Consolas", "monospace"],
          "$description": "Room codes (D9-306), wattage (100W), port counts, countdown timers"
        }
      },
      "scale": {
        "xs": { "size": { "$type": "dimension", "$value": "12px" }, "lineHeight": { "$type": "number", "$value": 1.5 } },
        "sm": { "size": { "$type": "dimension", "$value": "14px" }, "lineHeight": { "$type": "number", "$value": 1.5 } },
        "base": { "size": { "$type": "dimension", "$value": "16px" }, "lineHeight": { "$type": "number", "$value": 1.5 } },
        "lg": { "size": { "$type": "dimension", "$value": "18px" }, "lineHeight": { "$type": "number", "$value": 1.4 } },
        "xl": { "size": { "$type": "dimension", "$value": "22px" }, "lineHeight": { "$type": "number", "$value": 1.3 } },
        "2xl": { "size": { "$type": "dimension", "$value": "28px" }, "lineHeight": { "$type": "number", "$value": 1.25 } }
      }
    },
    "spacing": {
      "1": { "$type": "dimension", "$value": "4px" },
      "2": { "$type": "dimension", "$value": "8px" },
      "3": { "$type": "dimension", "$value": "12px" },
      "4": { "$type": "dimension", "$value": "16px" },
      "5": { "$type": "dimension", "$value": "20px" },
      "6": { "$type": "dimension", "$value": "24px" },
      "8": { "$type": "dimension", "$value": "32px" },
      "10": { "$type": "dimension", "$value": "40px" },
      "12": { "$type": "dimension", "$value": "48px" }
    },
    "radius": {
      "none": { "$type": "dimension", "$value": "0px" },
      "xs": { "$type": "dimension", "$value": "2px" },
      "sm": { "$type": "dimension", "$value": "4px" },
      "md": { "$type": "dimension", "$value": "6px" },
      "lg": { "$type": "dimension", "$value": "8px" },
      "card": { "$type": "dimension", "$value": "12px", "$description": "Rounded architectural panels and room/counter cards (Round 11)" },
      "pill": { "$type": "dimension", "$value": "999px", "$description": "Soft pill buttons, filter chips, segmented switches, and circular steppers (Round 11)" }
    },
    "elevation": {
      "light": {
        "none": { "$type": "shadow", "$value": "none" },
        "sm": { "$type": "shadow", "$value": "0 1px 2px rgba(17, 24, 39, 0.06)" },
        "md": { "$type": "shadow", "$value": "0 4px 12px rgba(17, 24, 39, 0.10)" },
        "hover": { "$type": "shadow", "$value": "0 8px 24px rgba(17, 24, 39, 0.10)" }
      },
      "dark": {
        "none": { "$type": "shadow", "$value": "none" },
        "sm": { "$type": "shadow", "$value": "0 1px 2px rgba(0, 0, 0, 0.32)" },
        "md": { "$type": "shadow", "$value": "0 4px 12px rgba(0, 0, 0, 0.48)" },
        "hover": { "$type": "shadow", "$value": "0 10px 28px rgba(0, 0, 0, 0.55)" }
      }
    },
    "motion": {
      "durationFast": { "$type": "duration", "$value": "120ms", "$description": "Focus ring and button press feedback" },
      "durationHover": { "$type": "duration", "$value": "160ms", "$description": "TopCV-inspired smooth hover lift and color/shadow transition (Round 11)" },
      "durationBase": { "$type": "duration", "$value": "220ms", "$description": "Tab switch, filter update, popover & floor toggle" },
      "durationScene": { "$type": "duration", "$value": "420ms", "$description": "3D Campus -> Building -> Room camera & cutaway layer choreography" },
      "easeStandard": { "$type": "cubicBezier", "$value": [0.2, 0, 0, 1], "$description": "Crisp decelerated technical easing" },
      "springDrawer": { "$type": "object", "$value": { "stiffness": 320, "damping": 28, "mass": 0.9 }, "$description": "motion/react spring physics for drawers and bottom sheets" }
    },
    "layout": {
      "breakpoints": {
        "mobile": { "$type": "dimension", "$value": "375px", "$description": "375px-430px single-column thumb-zone layout" },
        "tablet": { "$type": "dimension", "$value": "768px", "$description": "768px-1023px 2-pane split layout" },
        "laptop": { "$type": "dimension", "$value": "1024px", "$description": "1024px-1366px (height 720-768px) above-the-fold layout" },
        "desktop": { "$type": "dimension", "$value": "1440px", "$description": "1440px-1920px+ 3-pane command workspace" }
      },
      "maxWorkspaceWidth": { "$type": "dimension", "$value": "1840px", "$description": "Centered command workspace cap optimized for 1920x1080 displays" },
      "touchTargetMin": { "$type": "dimension", "$value": "44px", "$description": "WCAG 2.2 AA minimum interactive box for mobile, coarse pointers, and .pl-auth-shell" },
      "desktopControlHeight": { "$type": "dimension", "$value": "38px", "$description": "Compact fine-pointer desktop control height (36-40px range on >= 768px)" },
      "desktopControlCompactHeight": { "$type": "dimension", "$value": "34px", "$description": "Compact fine-pointer desktop segmented/tab height on >= 768px" }
    }
  }
}
```

### 3.2 CSS Custom Properties Mapping (`tokens.css` Contract)

```css
:root,
[data-theme="light"] {
  color-scheme: light;

  /* Surfaces */
  --pl-bg-canvas: #f6f6f3;
  --pl-bg-surface: #ffffff;
  --pl-bg-subtle: #efefe9;
  --pl-bg-grid: #e3e3dc;

  /* Ink */
  --pl-text-primary: #111827;
  --pl-text-secondary: #475569;
  --pl-text-muted: #556275;
  --pl-text-inverse: #ffffff;

  /* Borders */
  --pl-border-subtle: #e2e2da;
  --pl-border-control: #6b7280;
  --pl-border-strong: #475569;

  /* Brand & Focus */
  --pl-brand-primary: #a6192e;
  --pl-brand-primary-hover: #871324;
  --pl-brand-accent: #b45309;
  --pl-brand-subtle: #fceeef;
  --pl-brand-subtle-fg: #871324;
  --pl-focus-ring: #005fcc;

  /* Status: Outlet Available */
  --pl-status-outlet-available-fg: #046c4e;
  --pl-status-outlet-available-bg: #e3f7f0;
  --pl-status-outlet-available-solid: #046c4e;
  --pl-status-outlet-available-solid-ink: #ffffff;
  --pl-status-outlet-available-border: #046c4e;

  /* Status: Outlet In Use */
  --pl-status-outlet-in-use-fg: #8a4b00;
  --pl-status-outlet-in-use-bg: #fef3dc;
  --pl-status-outlet-in-use-solid: #9a4700;
  --pl-status-outlet-in-use-solid-ink: #ffffff;
  --pl-status-outlet-in-use-border: #9a4700;

  /* Status: No Outlet */
  --pl-status-no-outlet-fg: #475569;
  --pl-status-no-outlet-bg: #ebeef2;
  --pl-status-no-outlet-solid: #526071;
  --pl-status-no-outlet-solid-ink: #ffffff;
  --pl-status-no-outlet-border: #647284;

  /* Status: Maintenance / Fault */
  --pl-status-maintenance-fg: #b82914;
  --pl-status-maintenance-bg: #fdece8;
  --pl-status-maintenance-solid: #c23616;
  --pl-status-maintenance-solid-ink: #ffffff;
  --pl-status-maintenance-border: #b82914;

  /* Status: 100W Power Bank Ready */
  --pl-status-powerbank-ready-fg: #0b5394;
  --pl-status-powerbank-ready-bg: #e6f1fc;
  --pl-status-powerbank-ready-solid: #0d5da3;
  --pl-status-powerbank-ready-solid-ink: #ffffff;
  --pl-status-powerbank-ready-border: #0b5394;

  /* Semantic Aliases */
  --pl-status-success: #046c4e;
  --pl-status-warning: #8a4b00;
  --pl-status-error: #b82914;

  /* Self-Hosted Trilingual Typography */
  --pl-font-display: "Be Vietnam Pro", "Noto Sans JP Variable", "Hiragino Sans", "Yu Gothic UI", "Meiryo", "Segoe UI", system-ui, sans-serif;
  --pl-font-body: "Inter", "Be Vietnam Pro", "Noto Sans JP Variable", "Hiragino Sans", "Yu Gothic UI", "Meiryo", "Segoe UI", system-ui, sans-serif;
  --pl-font-mono: "JetBrains Mono", "Cascadia Mono", Consolas, monospace;

  --pl-text-xs: 12px;
  --pl-text-sm: 14px;
  --pl-text-base: 16px;
  --pl-text-lg: 18px;
  --pl-text-xl: 22px;
  --pl-text-2xl: 28px;

  --pl-leading-xs: 1.5;
  --pl-leading-sm: 1.5;
  --pl-leading-base: 1.5;
  --pl-leading-lg: 1.4;
  --pl-leading-xl: 1.3;
  --pl-leading-2xl: 1.25;

  /* Spacing (4px base grid) */
  --pl-space-1: 4px;
  --pl-space-2: 8px;
  --pl-space-3: 12px;
  --pl-space-4: 16px;
  --pl-space-5: 20px;
  --pl-space-6: 24px;
  --pl-space-8: 32px;
  --pl-space-10: 40px;
  --pl-space-12: 48px;

  /* Radii & Elevation */
  --pl-radius-none: 0px;
  --pl-radius-xs: 2px;
  --pl-radius-sm: 4px;
  --pl-radius-md: 6px;
  --pl-radius-lg: 8px;
  --pl-radius-card: 12px;
  --pl-radius-pill: 999px;
  --pl-shadow-none: none;
  --pl-shadow-sm: 0 1px 2px rgba(17, 24, 39, 0.04);
  --pl-shadow-md: 0 6px 20px rgba(17, 24, 39, 0.08);
  --pl-shadow-hover: 0 8px 24px rgba(17, 24, 39, 0.10);

  /* Tiered Motion, Breakpoints & Density */
  --pl-duration-fast: 120ms;
  --pl-duration-hover: 160ms;
  --pl-duration-base: 220ms;
  --pl-duration-scene: 420ms;
  --pl-ease-standard: cubic-bezier(0.2, 0, 0, 1);
  --pl-bp-mobile: 375px;
  --pl-bp-tablet: 768px;
  --pl-bp-laptop: 1024px;
  --pl-bp-desktop: 1440px;
  --pl-max-workspace: 1840px;
  --pl-touch-min: 44px;
  --pl-control-h: 44px;
  --pl-control-compact-h: 40px;
}

@media (pointer: fine) and (min-width: 768px) {
  :root {
    --pl-control-h: 38px;
    --pl-control-compact-h: 34px;
  }
}

[data-theme="dark"] {
  color-scheme: dark;

  --pl-bg-canvas: #0b0f17;
  --pl-bg-surface: #111827;
  --pl-bg-subtle: #1a2232;
  --pl-bg-grid: #243044;

  --pl-text-primary: #f1f5f9;
  --pl-text-secondary: #cbd5e1;
  --pl-text-muted: #9ba9bd;
  --pl-text-inverse: #0b0f17;

  --pl-border-subtle: #243044;
  --pl-border-control: #7e8fa6;
  --pl-border-strong: #9ba9bd;

  --pl-brand-primary: #f27484;
  --pl-brand-primary-hover: #f68b99;
  --pl-brand-accent: #fbbf24;
  --pl-brand-subtle: #3a161e;
  --pl-brand-subtle-fg: #fca5b0;
  --pl-focus-ring: #60a5fa;

  --pl-status-outlet-available-fg: #34d399;
  --pl-status-outlet-available-bg: #0c2e24;
  --pl-status-outlet-available-solid: #34d399;
  --pl-status-outlet-available-solid-ink: #062118;
  --pl-status-outlet-available-border: #34d399;

  --pl-status-outlet-in-use-fg: #fbbf24;
  --pl-status-outlet-in-use-bg: #332208;
  --pl-status-outlet-in-use-solid: #fbbf24;
  --pl-status-outlet-in-use-solid-ink: #1a1102;
  --pl-status-outlet-in-use-border: #fbbf24;

  --pl-status-no-outlet-fg: #cbd5e1;
  --pl-status-no-outlet-bg: #1e293b;
  --pl-status-no-outlet-solid: #94a3b8;
  --pl-status-no-outlet-solid-ink: #0d131a;
  --pl-status-no-outlet-border: #7e8fa6;

  --pl-status-maintenance-fg: #ff8e72;
  --pl-status-maintenance-bg: #3b150d;
  --pl-status-maintenance-solid: #ff6b4a;
  --pl-status-maintenance-solid-ink: #0d131a;
  --pl-status-maintenance-border: #ff6b4a;

  --pl-status-powerbank-ready-fg: #7dd3fc;
  --pl-status-powerbank-ready-bg: #0c283b;
  --pl-status-powerbank-ready-solid: #38bdf8;
  --pl-status-powerbank-ready-solid-ink: #071d2b;
  --pl-status-powerbank-ready-border: #38bdf8;

  --pl-status-success: #34d399;
  --pl-status-warning: #fbbf24;
  --pl-status-error: #ff8e72;

  --pl-shadow-none: none;
  --pl-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.35);
  --pl-shadow-md: 0 8px 24px rgba(0, 0, 0, 0.50);
  --pl-shadow-hover: 0 10px 28px rgba(0, 0, 0, 0.55);
}

@media (prefers-reduced-motion: reduce) {
  :root {
    --pl-duration-fast: 0ms;
    --pl-duration-hover: 0ms;
    --pl-duration-base: 0ms;
    --pl-duration-scene: 0ms;
  }
}
```

### 3.3 Verified 26-Pair WCAG 2.2 AA Contrast Matrix (Light & Dark, Round 3 Recalculated)

Every contrast ratio below is recalculated directly from `frontend/src/styles/tokens.css` via the WCAG 2.2 relative luminance formula (`>= 4.5:1` text, `>= 3.0:1` UI/graphics):

| Token Pair | Light Mode Hex | Light Ratio | Dark Mode Hex | Dark Ratio | WCAG 2.2 AA Gate |
| --- | --- | --- | --- | --- | --- |
| `text.primary` / `bg.canvas` | `#111827` / `#F6F6F3` | **16.38:1** | `#F1F5F9` / `#0B0F17` | **17.51:1** | `>= 4.5:1` PASS |
| `text.primary` / `bg.surface` | `#111827` / `#FFFFFF` | **17.74:1** | `#F1F5F9` / `#111827` | **16.19:1** | `>= 4.5:1` PASS |
| `text.secondary` / `bg.surface` | `#475569` / `#FFFFFF` | **7.58:1** | `#CBD5E1` / `#111827` | **11.95:1** | `>= 4.5:1` PASS |
| `text.muted` / `bg.subtle` | `#556275` / `#EFEFE9` | **5.37:1** | `#9BA9BD` / `#1A2232` | **6.68:1** | `>= 4.5:1` PASS |
| `border.control` / `bg.surface` | `#6B7280` / `#FFFFFF` | **4.83:1** | `#7E8FA6` / `#111827` | **5.38:1** | `>= 3.0:1` PASS |
| `border.control` / `bg.subtle` | `#6B7280` / `#EFEFE9` | **4.19:1** | `#7E8FA6` / `#1A2232` | **4.83:1** | `>= 3.0:1` PASS |
| `brand.primary` / `bg.surface` | `#A6192E` / `#FFFFFF` | **7.50:1** | `#F27484` / `#111827` | **6.43:1** | `>= 4.5:1` PASS |
| `brand.accent` / `bg.surface` | `#B45309` / `#FFFFFF` | **5.02:1** | `#FBBF24` / `#111827` | **10.63:1** | `>= 4.5:1` PASS |
| `brand.subtleFg` / `brand.subtle` | `#871324` / `#FCEEEF` | **8.66:1** | `#FCA5B0` / `#3A161E` | **8.49:1** | `>= 4.5:1` PASS |
| `text.inverse` / `brand.primary` | `#FFFFFF` / `#A6192E` | **7.50:1** | `#0B0F17` / `#F27484` | **6.95:1** | `>= 4.5:1` PASS |
| `focus.ring` / `bg.canvas` | `#005FCC` / `#F6F6F3` | **5.53:1** | `#60A5FA` / `#0B0F17` | **7.54:1** | `>= 3.0:1` PASS |
| `outletAvailable.fg` / `bg` chip | `#046C4E` / `#E3F7F0` | **5.78:1** | `#34D399` / `#0C2E24` | **7.63:1** | `>= 4.5:1` PASS |
| `outletAvailable.solid` / `canvas` | `#046C4E` / `#F6F6F3` | **5.95:1** | `#34D399` / `#0B0F17` | **9.98:1** | `>= 3.0:1` PASS |
| `outletAvailable.solidInk` / `solid` | `#FFFFFF` / `#046C4E` | **6.44:1** | `#062118` / `#34D399` | **8.82:1** | `>= 4.5:1` PASS |
| `outletInUse.fg` / `bg` chip | `#8A4B00` / `#FEF3DC` | **6.18:1** | `#FBBF24` / `#332208` | **9.16:1** | `>= 4.5:1` PASS |
| `outletInUse.solid` / `canvas` | `#9A4700` / `#F6F6F3` | **5.92:1** | `#FBBF24` / `#0B0F17` | **11.49:1** | `>= 3.0:1` PASS |
| `outletInUse.solidInk` / `solid` | `#FFFFFF` / `#9A4700` | **6.41:1** | `#1A1102` / `#FBBF24` | **11.18:1** | `>= 4.5:1` PASS |
| `noOutlet.fg` / `bg` chip | `#475569` / `#EBEEF2` | **6.51:1** | `#CBD5E1` / `#1E293B` | **9.85:1** | `>= 4.5:1` PASS |
| `noOutlet.solid` / `canvas` | `#526071` / `#F6F6F3` | **5.93:1** | `#94A3B8` / `#0B0F17` | **7.48:1** | `>= 3.0:1` PASS |
| `noOutlet.solidInk` / `solid` | `#FFFFFF` / `#526071` | **6.42:1** | `#0D131A` / `#94A3B8` | **7.28:1** | `>= 4.5:1` PASS |
| `maintenance.fg` / `bg` chip | `#B82914` / `#FDECE8` | **5.45:1** | `#FF8E72` / `#3B150D` | **7.21:1** | `>= 4.5:1` PASS |
| `maintenance.solid` / `canvas` | `#C23616` / `#F6F6F3` | **5.06:1** | `#FF6B4A` / `#0B0F17` | **6.81:1** | `>= 3.0:1` PASS |
| `maintenance.solidInk` / `solid` | `#FFFFFF` / `#C23616` | **5.48:1** | `#0D131A` / `#FF6B4A` | **6.62:1** | `>= 4.5:1` PASS |
| `powerbankReady.fg` / `bg` chip | `#0B5394` / `#E6F1FC` | **6.85:1** | `#7DD3FC` / `#0C283B` | **9.11:1** | `>= 4.5:1` PASS |
| `powerbankReady.solid` / `canvas` | `#0D5DA3` / `#F6F6F3` | **6.23:1** | `#38BDF8` / `#0B0F17` | **8.95:1** | `>= 3.0:1` PASS |
| `powerbankReady.solidInk` / `solid` | `#FFFFFF` / `#0D5DA3` | **6.75:1** | `#071D2B` / `#38BDF8` | **8.04:1** | `>= 4.5:1` PASS |

### 3.4 Self-Hosted Trilingual Typography (`vi` / `en` / `ja`) & CSP Font Policy

- **Mandatory Self-Hosted Bundling (`@fontsource/*`) + Vite `assetsInlineLimit: 0`**: Import `@fontsource/be-vietnam-pro` (`400, 500, 600, 700`), `@fontsource/inter` (`400, 500, 600, 700`), `@fontsource/jetbrains-mono` (`400, 500, 600`), and `@fontsource-variable/noto-sans-jp` (`5.3.0`) directly in Vite's frontend entry, with `build.assetsInlineLimit: 0` in `vite.config.ts` so Vite emits all `182` static `.woff2` files under `/assets/` rather than base64 `data:` URIs.
- **Explicit CDN Ban**: External `https://fonts.googleapis.com` `<link>` tags in `frontend/index.html` are **prohibited** so offline Docker demos and strict `Content-Security-Policy: font-src 'self'` pass with `0` console errors.
- **Vietnamese Diacritics & CJK Fallbacks**: Keep `line-height >= 1.45` (`1.5` default) for `12px–16px` text so stacked Vietnamese marks (`ệ`, `ộ`, `ằ`, `ữ`, `ậ`, `ễ`) never clip; include system CJK fallback `"Hiragino Sans", "Yu Gothic UI", "Meiryo", sans-serif` after `"Noto Sans JP Variable"`; apply `font-variant-numeric: tabular-nums` on room codes (`D9-306`), wattage (`100W`), stock ratios (`6/10`), and countdowns (`04:59`, `01:58:12`).
- **Mandatory Trilingual `/browser` Rendering Benchmark Strings (`12px`, `14px`, `16px`, weights `400`/`600`)**:
  - `vi`: `Ổ cắm đang trống tại tòa D9 — Tầng 3` | `Trạm sạc dự phòng 100W sẵn sàng cấp nguồn` | `Rời chỗ / Gia hạn +30 phút / Quá hạn bảo trì`
  - `en`: `Available power outlets in Building D9 — Floor 3` | `100W PD power bank counter ready for lending` | `Leave Desk / Extend +30m / Maintenance Fault`
  - `ja`: `D9号館3階 — 空きコンセントあり` | `100Wモバイルバッテリー貸出カウンター待機中` | `離席する / 30分延長 / 点検・故障中`

---

## 4. Color-Blind-Safe 4-Channel Map Legend Specification

To satisfy WCAG 2.2 SC 1.4.1 under **Protanopia**, **Deuteranopia**, **Tritanopia**, and **Grayscale**, every desk marker, 3D indicator, and legend item encodes **4 redundant channels**:

| Status Key | Channel 1: Semantic Color (Light / Dark) | Channel 2: Distinct Geometric Silhouette | Channel 3: Stroke / Fill Pattern | Channel 4: Localized Labels (`vi` / `en` / `ja`) |
| --- | --- | --- | --- | --- |
| `outlet-available` | Teal-Emerald (`#046C4E` / `#34D399`) | Solid circular badge with embedded 2-pin socket well | `2px` solid border + solid high-contrast core fill | **Còn ổ trống** / **Available** / **空きあり** |
| `outlet-in-use` | Burnt Amber (`#9A4700` / `#FBBF24`) | Rounded diamond marker | `2px` solid border + `45deg` diagonal stripe hatch | **Đang dùng** / **In Use** / **使用中** |
| `no-outlet` | Neutral Slate (`#526071` / `#94A3B8`) | Hollow square tile with centered horizontal dash (`—`) | `1.5px` dashed border (`3px 2px`) + hollow fill | **Không có ổ** / **No Outlet** / **電源なし** |
| `maintenance` | Fault Vermilion (`#C23616` / `#FF6B4A`) | Triangle warning marker with `X` cross | `2px` outline border + crisp `X` cross overlay | **Hỏng / Bảo trì** / **Maintenance** / **点検中** |
| `powerbank-ready` | Blueprint Blue (`#0D5DA3` / `#38BDF8`) | Vertical battery capsule with 3-bar charge meter | `2px` solid border + 3-bar stepped charge meter | **Pin 100W sẵn sàng** / **100W Ready** / **100W貸出可** |

```css
.pl-marker-in-use-fill {
  --pl-pattern-in-use: repeating-linear-gradient(
    45deg,
    var(--pl-status-outlet-in-use-bg) 0 4px,
    color-mix(in srgb, var(--pl-status-outlet-in-use-solid) 24%, transparent) 4px 8px
  );
  background: var(--pl-pattern-in-use);
  border: 2px solid var(--pl-status-outlet-in-use-border);
}
```

```html
<!-- 5 monochrome-legible map marker silhouettes (bind pattern id via React.useId() when repeated in DOM) -->
<!-- 1. outlet-available -->
<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="8" fill="currentColor" stroke="none" />
  <path d="M7.75 7.5v5M12.25 7.5v5" stroke="var(--pl-status-outlet-available-solid-ink)" stroke-linecap="round" />
</svg>
<!-- 2. outlet-in-use (use React.useId() sanitized id in StatusMarker.tsx) -->
<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true" focusable="false">
  <defs>
    <pattern id="pl-pattern-in-use" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="5" stroke="currentColor" stroke-width="1.5" />
    </pattern>
  </defs>
  <rect x="4" y="4" width="12" height="12" rx="2" transform="rotate(45 10 10)" fill="url(#pl-pattern-in-use)" />
</svg>
<!-- 3. no-outlet -->
<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true" focusable="false">
  <rect x="3" y="3" width="14" height="14" rx="2" stroke-dasharray="3 2" />
  <path d="M7 10h6" stroke-linecap="round" />
</svg>
<!-- 4. maintenance -->
<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true" focusable="false">
  <path d="M10 2.75L17.75 17H2.25Z" />
  <path d="M8.75 11.5l2.5 2.5M11.25 11.5l-2.5 2.5" stroke-linecap="round" />
</svg>
<!-- 5. powerbank-ready -->
<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true" focusable="false">
  <path d="M8.5 5.5V2.5h3V5.5" stroke-linecap="round" />
  <rect x="4.5" y="5.5" width="11" height="13" rx="1.5" />
  <path d="M7.5 8.75h5M7.5 12h5M7.5 15.25h5" stroke-linecap="round" />
</svg>
```

---

## 5. 4-Level Interactive HUST 3D Spatial Architecture (`HUST_CAMPUS_3D`)

### 5.1 Coordinate System, Streets, Gates & Landmarks

- **Right-Handed 3D Space**: `X` runs West -> East (`-62..+62`), `Z` runs North -> South (`-62..+62`), `1 unit ≈ 4.2m` (~26 ha HUST campus), `Y` elevation `1 floor ≈ 1.0 unit`.
- **5 Street Axes**:
  - `Đại Cồ Việt` (`NORTH`, `[-64, -56] -> [64, -56]`)
  - `Giải Phóng` (`WEST`, `[-56, -64] -> [-56, 64]`)
  - `Trần Đại Nghĩa` (`EAST`, `[56, -64] -> [56, 64]`)
  - `Tạ Quang Bửu` (`INTERNAL_SOUTH`, `[-56, 24] -> [56, 24]`)
  - `Lê Thanh Nghị` (`SOUTH`, `[-64, 57] -> [64, 57]`)
- **3 Gates & 3 Campus Landmarks**:
  - `Cổng Parabol` (`[-50, -34]` on Giải Phóng — recessed `~20m` inside the campus boundary reflecting the Nov 2026 preservation relocation), `Cổng Số 1 Đại Cồ Việt` (`[-12, -53]`), `Cổng Trần Đại Nghĩa` (`[53, -8]`).
  - `Quảng trường C1` (`[-16, -34]`), `Hồ Tiền` (`[-10, -8]`), `Sân vận động Bách Khoa` (`[-8, 40]`).

### 5.2 14 Buildings: 4 Live Hust Power Active (`powerLinkEnabled`) vs 10 Contextual HUST Landmarks

| Code | Status (`powerLinkEnabled`) | Position `[x, z]` | Footprint `[w, d]` & Floors | Silhouette Type | Live Counters & Sample Rooms |
| --- | --- | --- | --- | --- | --- |
| **`D9`** | **`true` (MVP Active)** | `[18, 10]` | `[16, 7.5]`, `5` floors | `LECTURE_SLAB_HIGHLIGHT` | `D9-T1` · `D9-302`, `D9-306`, `D9-401`, `D9-501` |
| **`TQB`** | **`true` (MVP Active)** | `[-2, 14]` | `[20, 14]`, `10` floors (5-floor podium) | `LIBRARY_PODIUM_TOWER` | `TQB-T3`, `TQB-T4` · `TQB-301`, `TQB-303`, `TQB-401`, `TQB-402`, `TQB-501` |
| **`D4`** | **`true` (MVP Active)** | `[-36, -18]` | `[14, 7]`, `5` floors | `LECTURE_SLAB_HIGHLIGHT` | `D4-T1` · `D4-302` |
| **`TC`** | **`true` (MVP Active)** | `[38, 44]` | `[16, 9]`, `5` floors | `LECTURE_SLAB_HIGHLIGHT` | `TC-T1` · `TC-204` |
| `C1` | `false` (Contextual) | `[-12, -43]` | `[34, 8]`, `4` floors | `C1_WINGED_HALL` | Administration landmark facing C1 Plaza |
| `C2` | `false` (Contextual) | `[12, -42]` | `[12, 10]`, `3` floors | `AUDITORIUM_BLOCK` | C2 Auditorium east of C1 |
| `C7` | `false` (Contextual) | `[36, -34]` | `[18, 16]`, `9` floors | `E_SHAPED_TOWER` | Smart SAHEP E-shaped building (2 Trần Đại Nghĩa) |
| `D3` | `false` (Contextual) | `[36, -12]` | `[15, 7]`, `5` floors | `LECTURE_SLAB` | East lecture block along Trần Đại Nghĩa |
| `D3-5` | `false` (Contextual) | `[36, -4]` | `[11, 8]`, `5` floors | `CONNECTOR_BRIDGE` | Connector linking D3 & D5 |
| `D5` | `false` (Contextual) | `[36, 4]` | `[15, 7]`, `5` floors | `LECTURE_SLAB` | East lecture block south of D3-5 |
| `D6` | `false` (Contextual) | `[-36, -6]` | `[14, 7]`, `5` floors | `LECTURE_SLAB` | West lecture block between D4 & D8 |
| `D8` | `false` (Contextual) | `[-36, 8]` | `[16, 9]`, `11` floors | `MODERN_HIGHRISE` | 11-story high-tech tower |
| `D7` | `false` (Contextual) | `[16, -2]` | `[13, 6.5]`, `5` floors | `LECTURE_SLAB` | Paired behind TQB with D9 |
| `B1` | `false` (Contextual) | `[-34, 34]` | `[16, 12]`, `10` floors | `PODIUM_TOWER` | SoICT (17 Tạ Quang Bửu) |

> **Scope & Room-Naming Clarification**: Only the **4 active buildings (`D9`, `TC`, `D4`, `TQB`)** carry live desk, outlet, and 100W power-bank counter telemetry (`powerLinkEnabled: true` in API/DB, togglable dynamically by `ADMIN` via `PATCH /api/v1/admin/buildings/{buildingCode}`). Clicking any of the **10 contextual HUST landmarks** opens an architectural context card stating *"Chưa lắp cảm biến Hust Power (Giai đoạn mở rộng)"* (*"Hust Power sensors not yet installed (Expansion phase)"*) with a **1-tap jump button to the nearest active Hust Power building**. Real HUST room codes such as `D3,5-201`, `C7-E301`, and `B1-301a` are supported by the frontend/backend search parser (`D3,5` <-> `D3-5`, wing `E`, split `a/b`) to guide students cleanly rather than returning opaque 404 errors.

### 5.3 4-Level Drill-Down Interaction Model (`Campus -> Building -> Floor -> Room`)

1. **Level 1 — Campus 3D (`/map`)**: Renders the full 26-ha HUST layout. Active buildings (`D9`, `TC`, `D4`, `TQB`) display live port-availability beacons and clickable cards; contextual buildings render in subtle architectural blueprint tone.
2. **Level 2 — Building Cutaway / Floor Stack (`/map/:buildingCode`)**: Selecting an active building animates the camera smoothly (`--pl-duration-scene: 420ms`) and renders the floor stack (`T1` / `T3–T4` highlighting 100W lending counters `D9-T1`, `TC-T1`, `D4-T1`, `TQB-T3`, `TQB-T4`; `T2–T5` displaying selectable floors with live free-port summaries for the active shift).
3. **Level 3 — Floor Plan Stage (`/map/:buildingCode/floor/:floorNumber`)**: Opens directly inside the main spatial stage (`FloorPlanWorld3D` + `FloorBlueprint2D`, removing `RoomFloorSheet`), displaying the corridor axis, north/south room rows with `corridorSign`-aligned room plaques (`plaqueY = 1.46`) and desks/doors, and interactive floor lending counters (`onSelectCounter` jumps straight to `/lending` with the counter pre-selected).
4. **Level 4 — Room 3D Desk & Outlet Blueprint (`/map/:buildingCode/:roomCode`)**: Generates authentic room geometry from `roomProfile`:
   - `LECTURE_TIERED` (`D9-401`, `D9-501`, `D9-306`, `TC-204`): Podium/board at front, tiered elevation (`y += 0.08 * row` on `D9-401`/`D9-501`), powered `WALL_OUTLET` / `WINDOW_OUTLET` outer rows vs unpowered `CENTER_NO_OUTLET` center rows.
   - `CLASSROOM_COMPACT` (`D4-302`): 5x2 compact cluster (`40` seats) highlighting scarce perimeter sockets and prompting `D4-T1` 100W lending.
   - `LIBRARY_STUDY` (`TQB-301`, `TQB-303`, `TQB-401`, `TQB-402`): Long reading islands + window counters (`USB_C` / `THREE_PIN`), no lecture podium.
   - `LIBRARY_GROUP` (`TQB-501`): 4–6 seat group clusters equipped with 3–4 port multi-socket hubs supporting `minFreePorts >= 2` / `>= 3` group filters.

---

## 6. Dual 2D/3D Spatial Engine, Realistic Architecture & WebGL Fallback

- **Dual `'2d'` / `'3d'` View Modes (`SpatialStage.tsx`)**:
  - Persisted via `localStorage` key `'powerlink.spatial.viewMode'` (defaulting to `'3d'`, writing only on explicit user toggle).
  - **Realistic HUST 3D (`CampusScene3D`, `BuildingCutaway3D`, `FloorPlanWorld3D`, `RoomBlueprint3D`)**: Zero `<gridHelper>`; renders authentic HUST terrain (`Cổng Parabol`, `Quảng trường C1`, `Hồ Tiền`, `Sân vận động Bách Khoa`, trees, walkways, 5 street axes with road signs), multi-material windowed/roofed 14-building facades (`C1`, `C7` E-shape, `TQB`, `D8` 11F, `D9`, `D4`, `TC`, etc.), corridor-oriented Level-3 floor worlds (`FloorPlanWorld3D` with `includeLighting={false}` inside `SpatialCanvas3D`, `corridorSign` symmetry, `data-draw-calls <= 120`), and detailed 3D classroom interiors (podium/board, windows, perimeter conduit, desks/chairs). `computeBoundingBoxCameraFit` automatically frames the active 3D scene bounding box across all 4 levels on mount, level changes, `ResizeObserver` events, and `Reset View`.
  - **2D Architectural Blueprint (`CampusBlueprint2D`, `BuildingBlueprint2D`, `FloorBlueprint2D`, `RoomBlueprint2D`)**: Derived from the Phase 1 schematic prototype (commit `0fe2f51`, superseded by `frontend/index.html` + `frontend/src/features/spatial/`) — `800x800` campus schematic with 5 roads, 3 gates, compass, and 14 buildings; building floor stack differentiating counter floors (`T1`/`T3`/`T4`) and selectable floors; keyboard-focusable Level-3 floor layout (`FloorBlueprint2D`) with localized `aria-label` attributes; and Level-4 room floorplans featuring `wall-top` (podium/board or librarian zone + door), `wall-left` (corridor power strip), `wall-right` (windows), and color-coded desk grid with `.pl-plug-strip` port cells + 4-channel color-blind legend.
- **Lazy Code Splitting**: `@react-three/fiber@9.8.2` and `three@0.187.0` load exclusively via `React.lazy` + `<Suspense>` + Vite `rolldownOptions.output.codeSplitting.groups`, keeping initial route paint light. Orbit/pan/zoom controls stay strictly clamped within campus/room bounds and are paired with accessible keyboard/button camera controls (`Reset View`, distinct `Zoom In (+)` / `Zoom Out (-)`, `Switch Floor`).
- **Mandatory WebGL Resilience (`ErrorBoundary` + `webglcontextlost` -> `'2d'`)**:
  - Probe WebGL support on mount; wrap `<Canvas>` in a React `ErrorBoundary`; attach a `webglcontextlost` listener calling `event.preventDefault()`.
  - Any WebGL absence, error, or context loss falls back instantaneously—with zero blank screen or crash—directly to the **`'2d'` Architectural Blueprint** mode (`effectiveViewMode = forcedFallbackReason ? '2d' : viewMode`) alongside a `.pl-spatial-notice` banner and a `Retry 3D` button. (`SpatialFallback2D3D.tsx` preserves its internal `'isometric'` CSS `preserve-3d` helper for unit-test compatibility.)
- **Choreographed Motion (`motion/react`)**:
  - Wrap the app root in `<MotionConfig reducedMotion="user">` and `<LazyMotion features={domAnimation}>` (`m` components).
  - Animate exclusively GPU-composited properties (`transform`, `opacity`, lightweight SVG `stroke-dashoffset`) targeting `60fps` and `CLS <= 0.05`. Never animate `width`, `height`, `top`, `left`, `margin`, or `padding`.
  - When `useReducedMotion()` is `true`, halt R3F `useFrame` ambient animations and snap transitions to `0ms`. Clean up all `requestAnimationFrame`, timers, `AbortController`, and Three.js `geometry`/`material`/`renderer` instances on unmount (React 19 StrictMode safe).

### 6.1 2D/3D Spatial Drill-Down & 4-Layer WebGL Fallback Flow

```mermaid
flowchart TD
  Mount["SpatialStage Mount - viewMode default 3d"] --> Probe["Layer 1: probeWebGLSupport()"]
  Probe -->|"Unsupported"| Fallback["Switch to 2D Blueprint Mode - CampusBlueprint2D"]
  Probe -->|"Supported"| Boundary["Layer 2: React ErrorBoundary"]
  Boundary -->|"Render Error"| Fallback
  Boundary -->|"OK"| Lazy["Layer 3: React.lazy + Suspense SpatialCanvas3D"]
  Lazy --> Watchdog["Layer 4: 4000ms First-Frame Watchdog & webglcontextlost"]
  Watchdog -->|"Timeout or Context Lost"| Fallback
  Watchdog -->|"First Frame OK"| Campus["Level 1: CampusScene3D - 14 Buildings & 5 Streets"]
  Campus -->|"Click Active D9 / TC / D4 / TQB"| Building["Level 2: BuildingCutaway3D - Floors & Counters"]
  Campus -->|"Click Contextual C1..B1"| CueCard["Architecture Context Card + 1-Tap Jump"]
  Building -->|"Select Floor"| Floor["Level 3: FloorPlanWorld3D - Corridor, Plaques & Counters"]
  Floor -->|"Select Room"| Room["Level 4: RoomBlueprint3D - 4 Room Profiles & Ports"]
  Fallback -->|"User Clicks Retry 3D"| Probe
```

---

## 7. 4-Device Responsive Workspace Architecture (`1920x1080` + Compact `375x812`)

| Device Class | Viewport | Layout & Interaction Contract |
| --- | --- | --- |
| **Mobile** | `375px–430px` | Single-row compact header (`<= 56px`), compact `44px` `PinnedActiveBar` with 1-tap `Rời chỗ`, compact `<= 54px` `MobileBottomNav`, collapsible filter chips, bottom-sheet detail drawer, `>= 44x44px` tap targets, `scrollWidth <= innerWidth`. |
| **Tablet** | `768px–1023px` | 2-pane split keeping the Dual 2D/3D stage prominent alongside a collapsible filter rail and slide-over desk/counter inspector. |
| **Laptop** | `1024px–1439px` (`720px–768px` height) | Compact top header (`48–54px`, single-row `<= 56px`), fine-pointer compact controls (`34–38px`), single-row balanced search/filter grid, and `clamp(330px, calc(100dvh - 380px), 500px)` `.pl-spatial-canvas-host` height so the map and primary actions sit **100% above-the-fold** without vertical scrolling. |
| **External Desktop** | `1440px–1920px+` | Bounded `--pl-max-workspace: 1840px` 3-pane command workspace: `300px minmax(0,1fr) 360px` at `>= 1440px`, expanding to **`320px minmax(0,1fr) 380px`** at `>= 1720px` (targeting `1920x1080`) with `.pl-spatial-canvas-host` height `clamp(500px, calc(100dvh - 390px), 680px)`, compact `14px` workspace density, + persistent right-side inspector and 4-channel map legend. |

### 7.0 Round 11 Desktop Density Scaling & TopCV-Inspired Motion/Surface Guidelines

- **Desktop vs. Touch Density Scaling (`@media (pointer: fine) and (min-width: 768px)`)**:
  - Workspace surfaces outside `.pl-auth-shell` use compact desktop controls (`--pl-control-h: 38px` in the `36–40px` band; `--pl-control-compact-h: 34px` for segmented switches and header tabs), compact `.pl-ws-shell` typography/spacing (`14px` body, `12px` labels, `12px–14px` panel padding/gaps), and a single-row `48–54px` header so more campus/lending information fits comfortably above the fold without horizontal overflow or Vietnamese/Japanese clipping.
  - Mobile (`< 768px`) and coarse pointers (`@media (pointer: coarse)`) strictly retain `--pl-touch-min: 44px` (`>= 44x44px` touch targets).
  - **Strict `.pl-auth-shell` Isolation (`/login`, `/verify-email`, `/forgot-password`)**: `.pl-auth-shell` explicitly locks `--pl-control-h: var(--pl-touch-min)` and `--pl-control-compact-h: var(--pl-touch-min)` so the single-provider auth card, `[Sign In | Quick Register]` tabs, `.pl-auth-label-row` `"Quên mật khẩu?"` link, and inputs preserve 100% auth-card visual parity and `>= 44px` touch targets.
  - **Shared WAI-ARIA APG Select-Only Combobox (`frontend/src/components/Select/Select.tsx`)**: Replaces every native `<select>` across map filters, lending quick-hold/staff selectors, and admin forms with a `<button role="combobox">` + `document.body` Portal `role="listbox"` (`aria-activedescendant`, normalized Vietnamese typeahead, Escape capture, `>= 44px` mobile targets).
- **TopCV-Inspired Pill Controls, Cards & Smooth Micro-Interactions (Preserving Hust Power Crimson & Zero-Caro)**:
  - **Soft Pill CTAs, Filter Chips & Segmented Controls**: Workspace buttons (`.pl-btn`, `.pl-ws-compact-btn`, `.pl-ws-lang-trigger`, `.pl-ws-account-trigger`), filter chips (`.pl-ws-checkbox-pill`), and `.pl-spatial-segmented` use `--pl-radius-pill: 999px` with smooth `var(--pl-duration-hover)` (`160ms`) `var(--pl-ease-standard)` transitions.
  - **Circular Steppers & Icon Controls**: `.pl-spatial-icon-btn`, `.pl-btn-icon-mobile`, and modal close controls use circular `999px` geometry with subtle hover lift and `:focus-visible` ring.
  - **Rounded Cards & Hover Elevation**: `.pl-panel`, `.pl-ws-room-card`, `.pl-ws-counter-card`, `.pl-admin-report-card`, and `.pl-ws-modal-card` use `--pl-radius-card: 12px` + `--pl-shadow-sm`; interactive room/counter cards lift gently (`transform: translateY(-2px); box-shadow: var(--pl-shadow-hover)`) under `@media (hover: hover)`, while buttons lift `translateY(-1px)` and press with `transform: translateY(0) scale(0.985)`.
  - **GPU-Composited & Reduced-Motion Discipline**: Transitions animate ONLY `transform`, `opacity`, `background-color`, `border-color`, `color`, and `box-shadow` (never `width`, `height`, `top`, `left`, `margin`, or `padding`), and snap cleanly (`transform: none; transition-duration: 0ms`) under `@media (prefers-reduced-motion: reduce)`. All surfaces keep Hust Power crimson (`#A6192E` / `#F27484`) and zero caro/grid backgrounds.

### 7.1 Round 4–5 Minimalist UX & Auth Flow Architecture (`F9`–`F11`, Round 5 Auth Polish)

- **Minimalist Header (`HeaderBar.tsx`, `LanguageSwitcher.tsx`, `ThemeToggle.tsx`)**:
  - **Language Dropdown (`LanguageSwitcher`)**: Replaces the 3-button `[VI | EN | JA]` segmented pill with a compact listbox dropdown (`aria-haspopup="listbox"`, short code `VI`/`EN`/`JA` + full native names `Tiếng Việt`, `English`, `日本語`, ArrowUp/Down/Home/End/Escape keyboard support).
  - **Theme Icon Switch (`ThemeToggle`)**: Replaces verbose `"Giao diện: Sáng"` text buttons with a compact `role="switch"` track (`aria-checked`, sun/moon `16px` custom SVG icons, zero repetitive label text).
  - **Account/Utility Menu (`HeaderBar`)**: Consolidates user profile (`displayName`, role pill, student/counter code), `HealthBadge` status, Guide trigger, 4-Channel Legend trigger, and Sign Out into one dropdown menu; `HealthBadge` surfaces on the top bar only when `health.kind === 'down'` to keep normal operation clutter-free.
- **Production `/login`, `/verify-email`, `/forgot-password` & Password Setup (`LoginPage.tsx`, `VerifyEmailPage.tsx`, `ForgotPasswordPage.tsx`, `PasswordSetupModal.tsx`)**:
  - **Centered Single-Card, Single-Provider Auth (`pl-auth-main--centered`)**: Eliminates legacy demo autofill disclosures and internal handle leaks in favor of one clean production card using local verified HUST accounts exclusively. Contains `[Sign In | Quick Register]` tabs (validating 8-digit HUST `MSSV` `^20[1-3][0-9]{5}$`, allow-listed `@sis.hust.edu.vn` email, and matching local-part suffix, returning `pendingVerification` and directing students to `/verify-email` with a resend action; Register tab auto-hides if `registrationEnabled === false`), and aligns `"Quên mật khẩu?"` / `"Forgot password?"` cleanly inside `.pl-auth-label-row` flush-right with the Password field (preserving `min-height: var(--pl-touch-min)` without leaving a disconnected vertical gap above the full-width primary button) routing to `/forgot-password`. All auth placeholders across `vi`/`en`/`ja` are concise and student-oriented (`"Ví dụ: 20235768 hoặc email HUST"`), with `staff_d9`/`admin_hust` removed from placeholders and `StaffLoginCard` initialized empty (`''`).
  - **Initial Password Setup (`PasswordSetupModal`)**: Non-dismissible modal (`useLayoutEffect` focus trap + Escape blocked) retained for any `LOCAL` account flagged `auth.user.mustSetPassword === true` (accounts without an initial local password hash), calling `POST /api/v1/auth/setup-password`.
- **Workspace & Console Decluttering (`F11`)**:
  - `DeskInspectorDrawer`: Collapses the crowd-report form behind an `isReportOpen` toggle so desk actions remain primary.
  - `QuickHoldPanel`: Initializes `batteryPercentInput` as empty `''` instead of hardcoding `'12'`.
  - `StaffTerminalPanel`: Keeps a single counter selector and relies on the Header Account Menu for Sign Out when `auth.isProvided`.
  - `AdminUsersPage`: Moves the new-user creation form into an on-demand modal (`isCreateOpen`) rather than occupying permanent vertical space above the user table.

### 7.2 Kinetic Brand Intro Splash, Auth-Gated 3D AI Robot Trigger & Big-Tech Popup State Flow

- **3-Phase Kinetic Brand Intro Splash (`frontend/src/components/BrandSplash/BrandIntroSplash.tsx`, `brandIntroSplash.css`)**: Non-blocking decorative portal overlay (`z-index: 95`, `pointer-events: none`, `aria-hidden="true"`, rendered `null` under `prefers-reduced-motion: reduce`) shown once per session (`sessionStorage['hust_power.intro_splash.seen']`), using a clean `--pl-splash-ambient-aura` radial surface (ZERO caro/grid, ZERO `BrandSplashHaloSvg`, ZERO loading progress bar, ZERO `[100W PD · HUST]` badge, ZERO corner viewfinder brackets, ZERO Skip button). Runs 3 GPU-composited phases: (1) Emblem Ignition (`0.0–1.1s`) via frameless `HustPowerLogo variant="splash"` (`128x128` SVG `pathLength` reveal), (2) Kinetic `"Hust Power"` wordmark (`clamp(2.75rem, 5.5vw, 4.5rem)`, `font-weight: 800`) per-character masked-clip spring reveal + `.pl-splash-energy-sweep` + subtitle (`0.75–2.2s`), and (3) seamless scale/opacity exit (`DEFAULT_SPLASH_HOLD_MS = 2700`, `NATURAL_EXIT_MS = 320`, `disabled={isPasswordSetupActive}` suppression).
- **Authenticated-Only AI Assistant (`App.tsx`)**: `canUseAiAssistant = inAuthorizedWorkspace && !isPasswordSetupActive` ensures `AiRobotTrigger` and `AiAssistantDrawer` mount **ONLY** for authenticated users (`ROLE_STUDENT`, `ROLE_STAFF`, `ROLE_ADMIN`) on valid workspace routes (`/map*`, `/lending`, `/staff*`, `/admin*`) — **NEVER** on `/`, `/login`, `/verify-email`, `/forgot-password`, `/403`, `/404`, or when unauthenticated.
- **Sculpted 3D Robot Mascot & Big-Tech Compact Popup (`AiRobotTrigger.tsx`, `AiRobotCanvas3D.tsx`, `AiRobotSvg2D.tsx`, `AiAssistantDrawer.tsx`)**: Circular `56px` mobile / `64px` desktop sculpted 3D companion robot (`ExtrudeGeometry` curved visor `createCurvedVisorShape`, glowing LED blinking eyes, Parabol torso + 100W core, `FIRST_FRAME_WATCHDOG_MS = 4000`, `webglcontextlost` -> `AiRobotSvg2D` fallback) opening a bottom-right floating popup (`z-index: 55`; `width: min(424px, calc(100vw - 32px))` desktop):
  - **Compact Single-Row Header (`52–56px`, ~53px)**: `32x32px` scoped `.pl-ai-header-avatar` + `"HustPower AI"` + compact `.pl-ai-role-badge` + 3 `44x44px` icon actions (history `pl-clock` opening `.pl-ai-history-popover`, new conversation `pl-plus`, close `pl-close`).
  - **Generous Chat Viewport (`.pl-ai-messages`, `>= 72–78%` height)**: Personalized empty-state greeting (`welcomeGreeting`) + 3 role-tailored `.pl-ai-suggestion-btn` quick chips, crisp chat bubbles, `.pl-ai-thinking-dots`, and inline `AiActionCard`.
  - **Unified Pill Composer (`.pl-ai-composer-pill`)**: Auto-resizing `<textarea rows={1}>` (`max-height: 108px`, `spellCheck={false}`, `data-gramm="false"`, `data-gramm_editor="false"`, `data-enable-grammarly="false"` to block extension overlays) + aligned `>= 44x44px` send button (`.pl-btn-icon-mobile` + `.pl-btn-label-desktop`).
- **Responsive Icon+Text vs Icon-Only Action Buttons**: `>= 768px` shows Icon + single-line `white-space: nowrap` text; `< 768px` collapses secondary action/filter buttons cleanly via `.pl-btn-icon-mobile` (`>= 44x44px` tap target, localized `aria-label` & `title`), backed by `43` Tier-1 icons (`pl-refresh` added).

```mermaid
stateDiagram-v2
  [*] --> SplashCheck: "App Entry"
  SplashCheck --> SplashActive: "Unseen & not PasswordSetup"
  SplashCheck --> RouteGate: "Seen or disabled"
  SplashActive --> SplashExiting: "Non-Blocking 3-Phase Kinetic Reveal 2700ms"
  SplashExiting --> RouteGate: "Exit 320ms complete"
  RouteGate --> PublicOrAuthRoute: "/login, /verify-email, /forgot-password, /, /403, /404 - No AI Widget"
  RouteGate --> AuthWorkspace: "Authenticated Workspace Route"
  state AuthWorkspace {
    [*] --> RobotIdle
    RobotIdle --> Robot3D: "Lazy Sculpted AiRobotCanvas3D OK <= 4000ms"
    RobotIdle --> Robot2DSvg: "WebGL unavailable or context lost -> AiRobotSvg2D"
    Robot3D --> PopupOpen: "Click AiRobotTrigger"
    Robot2DSvg --> PopupOpen: "Click AiRobotTrigger"
    PopupOpen --> HistoryPopover: "Click History pl-clock"
    HistoryPopover --> PopupOpen: "Select / Escape"
    PopupOpen --> StreamingSSE: "Submit pill composer POST /api/v1/ai/chat"
    StreamingSSE --> PopupOpen: "Done or Action Card rendered"
    PopupOpen --> RobotIdle: "Close / Escape / Outside pointerdown"
  }
```

---

## 8. 2-Tier Custom SVG System, Bespoke `HustPowerLogo` & Dual SVGO `4.1.0` Strategy

Hust Power prohibits external icon packs (`lucide`, `heroicons`, `font-awesome`, `material`, `feather`, `phosphor`, `tabler`) and emoji.

### 8.1 Tier 1 — Standard UI Icons (`24x24`)

- Fixed `viewBox="0 0 24 24"`, `2px` safe padding (`2..22`), `stroke="currentColor"`, `stroke-width="1.75"`, `stroke-linecap="round"`, `stroke-linejoin="round"`, `>= 1.5px` stroke clearance, `focusable="false"`, zero `<title>`, `aria-hidden="true"` when decorative, or `role="img"` + `aria-label` when standalone (including distinct `pl-zoom-in` and `pl-zoom-out` icons).
- **Tier 1 SVGO Config (`frontend/svgo.config.mjs`)**: Runs `convertColors: { currentColor: true }`, `removeTitle`, `removeDimensions`, and strips `['id', 'style', 'data-name', 'xmlns:xlink']` while keeping `viewBox`, `role`, and `aria-*`.

### 8.2 Tier 2 — Bespoke `HustPowerLogo`, `favicon.svg` & Multi-Layer SVGs (`>= 32px`)

- **Bespoke Brand Emblem (`frontend/src/components/Icon/HustPowerLogo.tsx` & `frontend/public/favicon.svg`)**:
  - `viewBox="0 0 64 64"`, fusing HUST's signature **Parabol Gate** arch geometry with a high-voltage **100W** power conduit motif in HUST crimson (`--pl-brand-primary`) and warm brass/amber (`--pl-brand-accent`), organized in 4 semantic `<g>` layers.
  - Supports `variant?: 'mark' | 'lockup' | 'splash'` (`wordmarkText = 'Hust Power'`) across hero scale (`LoginPage` `64–96px`), kinetic splash scale (`BrandIntroSplash` `128x128`), and compact header/favicon scale (`28–36px`), using `React.useId()` sanitized IDs (`hp-arch-*`, `hp-bolt-*`, `hp-ring-*`, `hp-clip-*`, `hp-splash-*`) so multiple DOM instances never collide.
  - Matching adaptive `frontend/public/favicon.svg` (`@media (prefers-color-scheme: dark)`) linked by `frontend/index.html` (`<title>Hust Power — Hạ tầng nguồn điện HUST</title>`).
- **Hardware & Campus Schematics (`ComplexSvg.tsx`)**: 100W PD Power Bank internal cutaway (battery cells, USB-C ports, wattage bus), round-pin adapter + extension cord schematics, and HUST architectural building silhouettes (`D9`, `TC`, `D4`, `TQB`, `C7` E-shape, `Cổng Parabol`) grouped into semantic `<g>` layers (`base-chassis`, `surface-tint`, `technical-lines`, `energy-flow`).
- **`useId()` Defs Safety & Tier 2 SVGO (`frontend/svgo.tier2.config.mjs`)**: Generates unique sanitized IDs for all `<linearGradient>`, `<radialGradient>`, `<pattern>`, `<clipPath>`, and `<mask>` definitions; preserves `id` attributes and `<defs>` (`cleanupIds: false`, `removeUselessDefs: false`, omit `'id'` from `removeAttrs`, do NOT force global `convertColors: { currentColor: true }`), while still stripping `<title>` and `<desc>` and retaining `viewBox` and `aria-*`.

### 8.3 Accessible `<Icon />` Contract & 6 Baseline Proof Icons (`24x24`, `43` Tier-1 Icons Total)

```tsx
export type IconName =
  | 'pl-outlet'
  | 'pl-power-bank'
  | 'pl-desk'
  | 'pl-building'
  | 'pl-laptop-low-battery'
  | 'pl-extension-cord';

export type IconSize = 16 | 20 | 24 | 32;

export interface IconProps {
  name: IconName;
  size?: IconSize;
  label?: string;
  className?: string;
}
```

1. **`pl-outlet`**:

   ```svg
   <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
     <rect x="3" y="3" width="18" height="18" rx="2" />
     <circle cx="12" cy="12" r="5.5" />
     <path d="M10 11v2M14 11v2M12 6.5v1.25M12 16.25v1.25" />
   </svg>
   ```

2. **`pl-power-bank`**:

   ```svg
   <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
     <path d="M5 8.25a2 2 0 0 1 2-2h1.5V3.5a.5.5 0 0 1 .5-.5h6a.5.5 0 0 1 .5.5v2.75H17a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" />
     <path d="M12.75 8.25L9.5 11.5h5l-3.25 3.25" />
     <circle cx="8.5" cy="17.75" r="0.7" fill="currentColor" stroke="none" />
     <circle cx="12" cy="17.75" r="0.7" fill="currentColor" stroke="none" />
     <circle cx="15.5" cy="17.75" r="0.7" fill="currentColor" stroke="none" />
   </svg>
   ```

3. **`pl-desk`**:

   ```svg
   <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
     <path d="M15 7.5V4a.5.5 0 0 1 .5-.5h3a.5.5 0 0 1 .5.5v3.5" />
     <rect x="3" y="7.5" width="18" height="3.5" rx="1" />
     <path d="M5 11v8.5M19 11v8.5M5 14.5h14" />
   </svg>
   ```

4. **`pl-building`**:

   ```svg
   <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
     <path d="M8 6.5V3.5a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 .5.5v3" />
     <path d="M4.5 21V7a.5.5 0 0 1 .5-.5h14a.5.5 0 0 1 .5.5v14M3 21h18" />
     <path d="M7.75 9.75h2M14.25 9.75h2M7.75 13.25h2M14.25 13.25h2" />
     <path d="M10.25 21v-3.5a.5.5 0 0 1 .5-.5h2.5a.5.5 0 0 1 .5.5V21" />
   </svg>
   ```

5. **`pl-laptop-low-battery`**:

   ```svg
   <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
     <rect x="3.25" y="3" width="17.5" height="13.5" rx="1.5" />
     <path d="M3 20h18l-0.75-3.5H3.75L3 20z" />
     <rect x="6.5" y="6.25" width="7.75" height="6.75" rx="0.75" />
     <path d="M17.5 8.625v2" />
     <rect x="9" y="8.625" width="1.5" height="2" rx="0.5" fill="currentColor" stroke="none" />
   </svg>
   ```

6. **`pl-extension-cord`**:

   ```svg
   <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
     <path d="M3 5.5h2M3 9h2" />
     <rect x="5" y="4" width="4" height="6.5" rx="1" />
     <path d="M9 7.25h5.5a2 2 0 0 1 2 2V14" />
     <rect x="3.5" y="14" width="17" height="7" rx="1.5" />
     <circle cx="7.5" cy="17.5" r="0.85" fill="currentColor" stroke="none" />
     <circle cx="12" cy="17.5" r="0.85" fill="currentColor" stroke="none" />
     <circle cx="16.5" cy="17.5" r="0.85" fill="currentColor" stroke="none" />
   </svg>
   ```
