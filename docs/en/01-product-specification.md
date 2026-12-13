<!-- cspell:words onnx PDPL -->
# 01 — Product Specification (`docs/en/01-product-specification.md`)

**Navigation**: [README](../../README.md) | **01. Product Spec** | [02. Architecture & Backend](02-architecture-and-backend.md) | [03. API & Database](03-api-and-database.md) | [04. Frontend 3D & Design](04-frontend-3d-and-design.md) | [05. Docker & Demo Runbook](05-docker-demo-runbook.md)

---

## 1. Product Vision & Scope (`[EXISTS]` vs `[TARGET]`)

**Hust Power** (repository: `D:\GitHub\hust-power-mvp`, Compose project name: `hust-power`) is a campus utility web application purpose-built for students, counter staff, and administrators at Hanoi University of Science and Technology (HUST / Đại học Bách khoa Hà Nội). It resolves two coupled campus bottlenecks validated through structured field interviews with 18 HUST students and iterative MVP Phase 2 solution validation:

1. **Shift-Aware Power Outlet Scarcity**: Students enter lecture halls and library floors that still have open seats, only to discover every seat within reach of a wall or window outlet is occupied.
2. **100W Laptop Power-Bank & Extension-Cord Lending Friction**: Students running heavy IDEs, Docker, or simulation suites run out of battery mid-shift and struggle to locate or reserve 100W PD power banks, round-pin adapters, or extension cords across campus counters.

### Delivery Boundary

| Scope Tier | Status | Contents |
| --- | --- | --- |
| **Round 1 Foundation** | `[EXISTS]` | Docker Compose (`name: hust-power` after R4 migration), PostgreSQL `18.7`, Spring Boot `4.2.0` (`GET /api/health`, `GET /actuator/health`), React `19.3.1` + TypeScript `6.0.3` + Vite `8.4.0`, initial `tokens.css`, 6 Tier 1 custom `24x24` SVG icons, static `vi.ts`. |
| **Round 2 Full MVP Phase 2** | `[EXISTS]` | Dynamic `Campus -> Building -> Room -> Desk -> Outlet` topology (`D9`, `TC`, `D4`, `TQB` active + 10 contextual HUST landmarks), 12-period HUST shift machine, anti-phantom-occupancy check-in / **"Rời chỗ"** / crowd reporting / auto-reset, 5-counter 100W lending (`Quick Hold 5m`, 10s QR/MSSV terminal, 2h countdown, `+30m/+60m` extend), trilingual UI (`vi`/`en`/`ja`), security/rate-limiting, and zero-warning lint gates. |
| **Round 3 Full-Stack Overhaul (`M1`–`M5`)** | `[EXISTS]` | Rebrand to **Hust Power**, bespoke Tier-2 `HustPowerLogo` + `favicon.svg`, unified Cookie/Bearer Auth & 3-role RBAC (`STUDENT`, `STAFF`, `ADMIN`), explicit native History API SPA Router (`17` explicit path routes + `*` wildcard including `/403`/`/404`), Admin Console (`/admin/*`), clean minimalist surfaces (mandatory global ban on caro/grid/checkerboard backgrounds verified by `antiCaroGuard.test.ts`), `assetsInlineLimit: 0` CSP font fix, Dual **2D Architectural Blueprint** + **Realistic HUST 3D** with `'2d'` WebGL fallback, `1920x1080` + compact `375x812` layouts, and 4-channel color-blind-safe legend. |
| **Round 4 Production VPS, Auth/JWT & Minimalist UX (`F2`–`F12`)** | `[EXISTS]` | Migration to `D:\GitHub\hust-power-mvp` (`hust-power`, `HUST_POWER_*`, standard ports `3000`/`8080`/`5432` internal `expose`), RFC 7519 3-part HS256 JWT (`HUST_POWER_SESSION` + `HUST_POWER_REFRESH`) with `user_refresh_tokens` rotation & `token_version` revocation, Quick Student Registration (`/register`), `17` rooms + `5` counter staff + `6` students, Minimalist Header (Language Dropdown, Theme Icon Switch, Account/Utility Menu) + centered single-card `/login`, `compose.prod.yaml` + `infra/nginx/vps-tls.conf` + `scripts/backup-db.sh`/`restore-db.sh`. |
| **Round 5 Auth Polish & Forgot/Reset Password (`M1`–`M3`)** | `[EXISTS]` | Password reset token schema (`password_reset_tokens`), zero-dependency JDK 25 SMTP + Sandbox mail (`JdkSmtpMailSender`, `HUST_POWER_MAIL_MODE=sandbox\|smtp\|disabled`, strict `prod` sandbox suppression), `POST /api/v1/auth/forgot-password` & `/reset-password` (anti-enumeration, `REQUIRES_NEW` lockout, `token_version` & `user_refresh_tokens` revocation), removal of legacy quick-demo autofill UI & student-only placeholders (`vi`/`en`/`ja`), `"Forgot password?"` link -> 2-step `/forgot-password` flow, and `.env.example`. |
| **Microservice, HustPower AI, Kinetic Splash & Consolidated Flyway** | `[EXISTS]` | Two-folder Odd/Even Flyway (`spring.flyway.locations: classpath:db/migration/schema,classpath:db/migration/seed`; `schema/V1__init_schema.sql` + `schema/V3__hardening_constraints.sql` with `20` tables, `28` explicit indexes, `5` time-order `CHECK` constraints, `ai_config.guest_chat_enabled=FALSE`; `seed/V2__seed_initial_data.sql` with `14` buildings, `5` shifts, `17` rooms, `287` desks w/ `CENTER_NO_OUTLET` extension cord rule, `288` ports, `5` counters w/ `TQB-T4=0/10`, `46` batteries, `1` `staff_users` + `13` `app_users` `!BOOTSTRAP_PENDING!`), Python 3.12 + FastAPI `ai-service` (`8000` / dev `8001`) with 6-tier Groq/OrcaRouter/OpenRouter dynamic multi-key pool (`GROQ_API_KEY*`, `ORCAROUTER_API_KEY*`, `OPENROUTER_API_KEY*`), `RtkCompressor`, strict 3-role authenticated AI RBAC (`401 UNAUTHORIZED_STAFF` on unauthenticated `/chat`, `/history`, `/actions/confirm`), 3-phase kinetic `BrandIntroSplash` (`HustPowerLogo variant="splash"` `128x128`, zero caro/progress bar/corner brackets/badge) + `antiCaroGuard`, sculpted 3D `AiRobotTrigger` + compact Big-Tech `AiAssistantDrawer` popup (`52–56px` header, `>=72%` chat viewport, 3 quick chips, `pl-ai-history-popover`, Grammarly-disabled `rows=1` pill composer; hidden on `/login`, `/forgot-password`, `/`, `/403`, `/404`, and unauthenticated), `/admin/ai` config + pure-SVG token analytics, responsive Icon+Text/Icon-Only buttons (`43` Tier-1 icons), `113` Backend UT + `66` Testcontainers IT, `76` `ai-service` pytest (`5` files), `253` Vitest (`35` files), and **`288`-test** E2E suite (`39` files). |
| **Round 10 QR Workspace, Camera/Upload Scanner & Counter Navigation** | `[EXISTS]` | Root npm workspaces (`packages/*`, `frontend`) shipping zero-runtime-dep ISO/IEC 18004 `@hust-power/qr-encoder@1.0.0` & `@hust-power/qr-decoder@1.0.0` (`BarcodeDetector` + pure-TS GF(256) RS decoder, `qrcode` + `jsqr` `devDependencies` cross-validated), `QrMatrixSvg` (`quietZone >= 4`, light-bg `--pl-qr-bg`/`--pl-qr-fg` polarity in Light & Dark themes), `Permissions-Policy: camera=(self)`, `QrScannerModal` (live `getUserMedia` camera + image upload + HID wedge), backend `normalizeCheckoutLookup` (`powerlink://hold/<pickupCode>/<studentCode>`, legacy `POWERLINK:HOLD:<id>:<pickupCode>`, strict `^PL-\d+$` hold-only guard, 8-digit MSSV walk-in checkout), cross-counter return lookup, and interactive Level-2 building counter click-to-lending navigation. |
| **Round 19–20 Profile, Public Map & Runtime Optimization** | `[EXISTS]` | Guest read-only access on `/map*` & `/lending` with sign-in CTA for mutations, `ProfileModal` + `AvatarCropper` & `ChangePasswordModal` (`GET/PATCH /api/v1/auth/me`, non-401 `GET /api/v1/auth/session` probe, Cloudinary signed avatar upload/delete `POST/DELETE /api/v1/auth/me/avatar` with magic-byte + ImageIO validation, `POST /api/v1/auth/change-password`), `GET /api/v1/rooms/floor-map`, `QuickHoldModal` user-selectable loan duration (`30m`/`60m`/`90m`/`120m`, default `120m`, admin-configurable cap `60..480m`) & `5-minute` extension/reminder window (`V11`), build-time AppCDS (`app.jsa`), PostgreSQL 18 container tuning, Nginx `keepalive` + `4m` upload cap + `res.cloudinary.com` CSP, `Cache-Control: no-cache, private` + `ETag`, and cached `ai-service` `/health` DB ping. |
| **Round 21–24 Floor-Focus Stage, APG Select, Verified HUST Email & Local-Only Auth (`U1`–`U8`, `M1`–`M2`)** | `[EXISTS]` | In-stage **3-level spatial drill-down with Level 2 Floor Focus sub-state** (`Campus -> Building Cutaway -> Floor Focus -> Room`, `/map/:buildingCode/floor/:floorNumber` with `FloorPlanWorld3D` & `FloorBlueprint2D`, removing `RoomFloorSheet`), `dvh`-calibrated stage heights + `computeBoundingBoxCameraFit` auto-framing, balanced filter/search grid, shared WAI-ARIA APG Select-Only Combobox (`<Select>` replacing every native `<select>`), strict self-registration HUST MSSV (`^20[1-3][0-9]{5}$`) + allow-listed school email (`@sis.hust.edu.vn`) + `/verify-email` (`POST /api/v1/auth/verify-email` & `/resend-verification`), local-only `LOCAL` account authentication (`studentCode \| username \| email` + password), non-blocking `BrandIntroSplash` (no skip button; `return null` under `prefers-reduced-motion: reduce`), `corridorSign` fix in `FloorPlan3DScene`, and `V13`–`V19` (`21` tables). |
| **Round 27 Full 14-Building Campus, Floor-First Drill-Down, Complete 3D Grounds, AI Reply Fix & QR Preview Cards (`T1`–`T6`)** | `[EXISTS]` | Navigable floors and rooms across all **14 HUST buildings** (`4` live PowerLink buildings `D9, D4, TC, TQB` with `127` full desk/outlet rooms + `10` contextual view-only buildings `C1, C2, C7, D3, D3-5, D5, D6, D7, D8, B1` with `183` sourced rooms = **`310` total rooms** across `86` `building_floors` via `schema/V23` + `seed/V24`, fixing `D6 = 4` floors, honest `"no verified room data yet"` state across `26` unverified floors, and excluding view-only rooms from outlet availability filters with `excludedViewOnlyCount`), **Floor-First** UX at `/map/:buildingCode/floor/:n` (isolated floor plate with footprints only and zero desks, localized floor function label, 4-channel status legend, bidirectional side room list before entering `/map/:buildingCode/:roomCode` or the view-only room drawer), complete procedural 3D/2D campus upgrades (4-polygon OSM perimeter fence with exact gate openings, 3 gate structures including Parabol guard booth/barriers/totems, sidewalks/curbs/kerb ramps/bollards, 3 parking sheds, sports court enclosures/hoops/nets, stadium goalposts, Hồ Tiền shoreline, non-grid running-bond C1 plaza paving, instanced urban context blocks), zero-suppression IDE JDT null-warning cleanup, AI assistant reply hygiene (no leaked tool names or `G_*` IDs, real session display name, collapsed human-readable source disclosure), and zero-secret `ROLE_STUDENT` **`HOLD_QR` / `LOAN_TIMER`** preview cards reusing `HoldQrModal` with GPU countdown and SSE/`visibilitychange` sync. |
| **Round 28 Vision Desk Occupancy (`vision-service`, `T0`–`T5`)** | `[TARGET]` | Restored `T0` 3D plaque legibility (`>= 12 / >= 11 CSS px`), optional `vision-service` microservice (Python `3.12` + FastAPI + ONNX Runtime `D-FINE-N` COCO-only on port `8002`/dev `8003`, OFF by default in prod via `profiles: ["vision"]`), cookie-only authenticated `D4-201` demo camera preview (`"Video minh họa"` / `"Demo footage"` with zero URL stream tokens), server-owned loop clock `(loopEpochAt, loopDurationMs)` (`> 0.5s` resync), dedicated room-scoped SSE (`RoomVisionEventBroker`), single-source-of-truth fusion (`MAINTENANCE`/`NO_OUTLET` > `CHECK_IN` > `CAMERA` > `DEFAULT`), `ADMIN` toggle, fail-closed non-demo pixel refusal (`503` + `UNKNOWN`), and Vietnam PDPL `91/2025/QH15` Article 32 compliance (transparent notice, zero frame persistence, zero facial recognition). |

---

## 2. Quantitative User Research Evidence (18 HUST Student Field Interviews)

All MVP Phase 2 functional priorities trace directly to structured field interviews with **18 HUST students** and follow-up MVP Phase 2 solution validation sessions.

### 2.1 Interview Sample Demographics

| Attribute | Breakdown (`n = 18`) | Share |
| --- | --- | --- |
| **Gender & Primary Hardware** | Male (`18/18`), Windows laptops (`18/18`) | `100%` / `100%` |
| **Major — Vietnam-Japan IT (HEDSPI)** | `15` students | `83.3%` |
| **Major — Computer Engineering** | `1` student | `5.6%` |
| **Major — Automotive Engineering** | `1` student | `5.6%` |
| **Major — Control & Automation Engineering** | `1` student | `5.6%` |
| **Cohort — K67** | `7` students | `38.9%` |
| **Cohort — K68** | `10` students | `55.6%` |
| **Cohort — K69** | `1` student | `5.6%` |

### 2.2 Hardware Power Reality & Session Gap

- **Battery Endurance vs. Academic Window**: Running heavy engineering workloads (IDEs, Docker, VMware, MATLAB/simulation tools) drains Windows student laptops in **`1.5–2 hours`**, while standard lecture blocks run **`3–4 hours`** and Tạ Quang Bửu Library study sessions last **`3–8 hours`**.
- **100W PD vs. 180W Gaming Laptops**: High-draw gaming laptops typically ship with `180W` AC bricks. A `100W` USB-C PD power bank slows battery depletion during heavy compile/simulation runs rather than charging to `100%` under full load—a nuance Hust Power surfaces explicitly on every counter card.
- **Port & Cable Diversity**: Some thin/legacy student laptops still rely on round-pin DC barrel jacks alongside USB-C PD, requiring round-pin adapter stock and built-in Type-C cables at lending counters.

### 2.3 Pain Frequency, Locations & Coping Failures

| Metric | Quantitative Finding | Operational Detail |
| --- | --- | --- |
| **Incident Rate** | **`100%` (`18/18`)** | `55.6%` (`10/18`) face outlet shortages `4–6` sessions/week; `44.4%` (`8/18`) face them `1–3` times/week. |
| **Old Lecture Halls (`D9`, `TC`, `D4`)** | **`61.1%` (`11/18`)** | Rooms such as `D9-306`, `D9-401`, and `D9-501` seat `50–60+` students per class with only `1–2` outlets near the podium or perimeter walls; center rows have zero power. |
| **Tạ Quang Bửu Library (`TQB` T4–T5)** | **`38.9%` (`7/18`)** | Open seats remain available, yet every seat adjacent to a functioning outlet is already occupied. |
| **Critical Academic Moments** | **`> 55%`** | Depletion strikes during Lab practicals, urgent assignment submissions (e.g., Web Technology), or live attendance checks. |
| **Negative Emotional Impact** | **`94.4%` (`17/18`)** | `44.4%` frustration from broken study flow; `22.2%` embarrassment/awkwardness asking strangers to share sockets or borrow laptops; `11.1%` facility disappointment. |
| **Unsatisfactory Coping Workarounds** | **`88.9%` (`16/18`)** | Returning to dorm/rental (`20–30 min` round trip), moving to cafes (`30,000–50,000 VND`/visit), closing laptop, or falling back to a phone. |

### 2.4 Core Challenges & MVP Phase 1 Validation

- **Challenge 1**: Eliminate the anxiety of academic penalties, missed submission deadlines, and lost work caused by sudden battery depletion.
- **Challenge 2**: Remove the social awkwardness and hesitation of asking strangers to share sockets or laptops, letting students study at their own pace.

**Unprompted Phase 1 Validation (`18/18` students tested without prior explanation):**

- **`100%` (`18/18`)** understood the core concept immediately.
- **`83.3%` (`15/18`)** independently understood both product branches (Outlet Map + 100W Power Bank Lending).
- **`83.3%` (`15/18`)** rated product attractiveness `>= 65%` (**`61.1%`** rated `80%–95%`).
- **Feature Priority**: **`61.1%` (`11/18`)** selected Solution 2 as primary (`44.4%` Outlet Map & Filters + `16.7%` Leave Desk button), while **`38.9%` (`7/18`)** prioritized Solution 1 (100W inventory, 5-min Quick Hold, 10-sec QR/Student ID checkout).
- **Primary Trigger Scenarios**: `55.6%` check before class starts, `27.8%` use it for multi-hour group study / exam prep, and `16.7%` trigger emergency lending when battery drops below `15%`.

---

## 3. HUST Spatial Scope, Room Conventions & 12-Period Schedule

### 3.1 Dynamic Data Hierarchy & Floor-First Drill-Down Flow

Hust Power models campus infrastructure as a database-driven hierarchy (`Campus -> Building Cutaway -> Floor Focus -> Room Blueprint / View-Only Drawer -> Desk -> Outlet`), adding a **Floor Focus** sub-state (`/map/:buildingCode/floor/:n`) inside Level 2:

1. **Level 1 — Campus (`/map`)**: Renders all `14` HUST buildings, `5` arterial streets, `3` gates, continuous perimeter fence, `3` parking sheds, sports courts, `Quảng trường C1`, `Hồ Tiền`, `Sân vận động Bách Khoa`, and instanced urban context blocks (zero room/desk detail).
2. **Level 2 — Building Cutaway (`/map/:buildingCode`)**: Displays the stacked floor plates `1..N` for any of the `14` buildings with floor function labels (`building_floors`) and room/counter counts; zero desks.
3. **Level 2 (Floor Focus Sub-State) — Isolated Floor Plate (`/map/:buildingCode/floor/:n`)**: Selecting any floor (button, 3D slab, or keyboard) fades/lifts non-selected floors away (`transform`/`opacity`, instant under `prefers-reduced-motion: reduce`) and frames only the chosen floor plate showing **room footprints only (zero desks)**, floor function label, stair/corridor core, 4-channel status indicators, free-port counts (or view-only badge), and a **bidirectionally synchronized side room list panel**. Unverified floors show an architectural floor plate with an honest localized `"no verified room data yet"` state and a 1-tap jump to the nearest active PowerLink building.
4. **Level 3 — Room Blueprint / View-Only Drawer (`/map/:buildingCode/:roomCode`)**: For the `4` PowerLink buildings, renders individual desks, outlet ports, 4-channel markers, and `DeskInspectorDrawer`; for the `10` contextual view-only buildings (`view_only = TRUE`, `0` desks, `0` ports), displays an honest read-only room card/drawer with room name, sourced capacity (when available), source reference (`sourceRef`), *"This building does not have PowerLink outlets yet"* notice, and 1-tap navigation to nearby active PowerLink rooms.

### 3.2 Live PowerLink Buildings (`4`) vs. Contextual View-Only Buildings (`10`)

| Group | Buildings | API Flag (`powerLinkEnabled` / `viewOnly`) | Details & Consolidated Seed Assets (`seed/V2` + `V22` + `V24`) |
| --- | --- | --- | --- |
| **Active PowerLink Buildings (`4`)** | `D9` (`5F`), `D4` (`5F`), `TC` (`5F`), `TQB` (`10F`) | `powerLinkEnabled: true` / `viewOnly: false` (Live desk, outlet & counter telemetry) | **`127` full desk/outlet rooms** across `4` active buildings (`D9`: `37`, `D4`: `28`, `TC`: `43`, `TQB`: `19`; `17` field-verified + `110` source-estimated rooms from R25) + **`5` 100W staff counters** (`D9-T1`, `D4-T1`, `TC-T1`, `TQB-T3`, `TQB-T4`). Toggleable dynamically by `ADMIN`. |
| **Contextual View-Only Buildings (`10`)** | `C1` (`4F`), `C2` (`3F`), `C7` (`9F`), `D3` (`5F`), `D3-5` (`5F`), `D5` (`5F`), `D6` (`4F`), `D7` (`5F`), `D8` (`11F`), `B1` (`10F`) | `powerLinkEnabled: false` / `viewOnly: true` (Sourced floors & rooms only, `0` desks, `0` ports) | **`183` sourced view-only rooms** (`C1`: `32`, `C2`: `5`, `C7`: `6`, `D3`: `14`, `D3-5`: `8`, `D5`: `18`, `D6`: `20`, `D7`: `26`, `D8`: `32`, `B1`: `22`; **`310` total campus rooms** across `86` floors, with `D6` corrected to `4` floors). Zero fabricated desks or outlets; unverified floors (`26/86`) honestly show `"no verified room data yet"`. Map availability filters (`onlyAvailable`, `minFreePorts`, `outletType`) exclude view-only rooms and report `excludedViewOnlyCount` transparently instead of mislabeling them `"no free ports"`. |

> **HUST Room-Code Integrity (`D3,5-201`, `B1-301a`, format example `C7-E301`)**: Zero room codes are ever invented; every one of the `183` view-only rooms cites a verifiable HUST source in `docs/research/ROUND27_BUILDINGS_SOURCES.md`. `D3,5-201` (canonical `D3-5-201`, `192` seats) and `B1-301a` (`48` seats) are verified and seeded in `seed/V24`, alongside case-insensitive search resolution for `D3-5-xxx`, `C7-614M`, and `B1-HOI-TRUONG` (`350` seats). Because `C7-E301` lacks direct public source verification, it remains strictly a format example in documentation and is excluded from database seed data (`C7` contains its `6` verified rooms such as `C7-223`, `C7-M312`, `C7-E605`, and `C7-614M`). Searching contextual rooms surfaces both the verified view-only room and `contextualGuidance` with a 1-tap jump to the nearest active PowerLink hall.

### 3.3 Real-Time 12-Period Shift Mapping (`Clock`, `Asia/Ho_Chi_Minh`)

HUST operates on 12 daily teaching periods (`06:45–17:35`) plus midday and evening self-study windows. Hust Power resolves the active shift from an injectable `java.time.Clock` (`UTC+7`):

| HUST Periods | Local Time Window `[start, end)` | Shift Code | `active` | Behavior |
| --- | --- | --- | --- | --- |
| Periods 1–3 | `06:45 – 09:15` | `CA_1` | `true` | Morning shift 1; next shift `CA_2`. |
| Break | `09:15 – 09:20` | `BETWEEN_SHIFTS` | `false` | Resets `CA_1` lecture desks (`SKIP LOCKED`); UI previews `CA_2`. |
| Periods 4–6 | `09:20 – 11:50` | `CA_2` | `true` | Morning shift 2; next shift `SELF_STUDY`. |
| Midday Self-Study | `11:50 – 12:30` | `SELF_STUDY` | `true` | Resets `CA_2` lecture desks while keeping `TQB`/open study desks active; next `CA_3`. |
| Periods 7–9 | `12:30 – 15:00` | `CA_3` | `true` | Afternoon shift 3; next shift `CA_4`. |
| Break | `15:00 – 15:05` | `BETWEEN_SHIFTS` | `false` | Resets `CA_3` desks; UI previews `CA_4`. |
| Periods 10–12 | `15:05 – 17:35` | `CA_4` | `true` | Afternoon shift 4; next shift `SELF_STUDY`. |
| Break | `17:35 – 17:45` | `BETWEEN_SHIFTS` | `false` | Resets `CA_4` lecture desks; UI previews evening `SELF_STUDY`. |
| Evening Self-Study | `17:45 – 21:30` | `SELF_STUDY` | `true` | Evening library & self-study (`TQB` T3–T5); next `CA_1`. |
| Overnight | `21:30 – 06:45` | `BETWEEN_SHIFTS` | `false` | Triggers end-of-day reset at `21:30`; `GET /api/v1/rooms` omits `shiftCode` -> resolves `nextShiftCode` (`CA_1`) with `previewNextShift: true`. |

### 3.4 HUST 12-Period Shift & Auto-Reset Lifecycle

```mermaid
stateDiagram-v2
  [*] --> CA_1: "06:45 ICT (Periods 1-3)"
  CA_1 --> Break_0915: "09:15 Sweeper SKIP LOCKED"
  Break_0915 --> CA_2: "09:20 ICT (Periods 4-6)"
  CA_2 --> Midday_SelfStudy: "11:50 Reset Lecture Desks"
  Midday_SelfStudy --> CA_3: "12:30 ICT (Periods 7-9)"
  CA_3 --> Break_1500: "15:00 Sweeper SKIP LOCKED"
  Break_1500 --> CA_4: "15:05 ICT (Periods 10-12)"
  CA_4 --> Break_1735: "17:35 Sweeper SKIP LOCKED"
  Break_1735 --> Evening_SelfStudy: "17:45 ICT (TQB & Study)"
  Evening_SelfStudy --> Overnight_Between: "21:30 End-of-Day Reset"
  Overnight_Between --> CA_1: "06:45 Next Day (Preview CA_1)"
```

---

## 4. MVP Phase 2 Functional Requirements — Branch 1: Outlet Map

1. **Dual 2D Architectural Blueprint & Realistic 3D Spatial Map**:
   - Toggle seamlessly between **2D Blueprint** (`CampusBlueprint2D`, `BuildingBlueprint2D`, `RoomBlueprint2D` with `wall-top` podium/door, `wall-left` corridor power, `wall-right` windows, and desk `.pl-plug-strip` grid) and **3D Campus** (realistic HUST architecture with zero `<gridHelper>`), with automatic `'2d'` fallback on WebGL absence or `webglcontextlost`.
   - Distinguish `WALL_OUTLET`, `WINDOW_OUTLET`, and `CENTER_NO_OUTLET` rows inside 4 room profiles (`LECTURE_TIERED`, `CLASSROOM_COMPACT`, `LIBRARY_STUDY`, `LIBRARY_GROUP`).
   - Display port hardware types (`TWO_PIN`, `THREE_PIN`, `USB_C`), `totalPorts`, `freePorts`, `noiseLevel`, `hasNearWindow`, and `extensionCordRecommended`.
2. **Group & Availability Filtering**:
   - Filter rooms and desks by `buildingCode`, `shiftCode`, `onlyAvailable`, `minFreePorts >= 1 / 2 / 3` (supporting group study in `TQB-501` and lecture corners), and `outletType`.
3. **4-Channel Color-Blind Safety & 3-Step Onboarding**:
   - Eliminate confusion between **"In Use"** and **"No Outlet"** by encoding every status across **4 redundant channels**: semantic color token + distinct geometric silhouette + stroke/hatch pattern + explicit localized label (`vi`/`en`/`ja`).
   - Provide a persistent 4-channel map legend and a concise 3-step interactive onboarding guide.
4. **Anti-Phantom-Occupancy System (addressing `38.9%` student concern)**:
   - **1-Tap Check-In**: Marks desk/port(s) `IN_USE` atomically for the authenticated student (`STUDENT` or `ADMIN`).
   - **Persistent Pinned Bar + 1-Tap "Rời chỗ" (Leave Desk)**: Compact `44px` mobile bar and desktop banner so leaving a seat immediately frees the port.
   - **Crowd-Sourced Status Verification**: Students on-site can report `AVAILABLE`, `IN_USE`, or `MAINTENANCE` (broken socket) with optional note, updating `lastVerifiedAt` and creating an `'OPEN'` triage item in the Admin Console.
   - **Automatic Shift-End Reset**: Scheduled sweeper (`FOR UPDATE SKIP LOCKED`) clears expired shift sessions automatically at shift transitions.
   - **Nearest Available Room Suggestion**: Every room map includes `nearbyAvailableRooms` on the same floor or building when sockets are full.

---

## 5. MVP Phase 2 Functional Requirements — Branch 2: 100W Lending & Role Workspaces

1. **5 Real-Time HUST Lending Counters**:
   - Live battery and 3-socket extension-cord stock at `D9-T1`, `TC-T1`, `D4-T1`, `TQB-T3`, and `TQB-T4`.
   - Transparent hardware compatibility card: `100W PD` (`2x USB-C PD + 1x USB-A`), built-in USB-C cable, round-pin laptop adapter availability, and explicit **`180W` gaming laptop advisory**.
2. **Atomic 5-Minute Quick Hold & Nearest Counter Fallback**:
   - Students (especially at `< 15%` battery) reserve a unit + optional extension cord for `5 minutes`, receiving a `pickupCode` and `qrPayload`.
   - When the selected counter hits `0/10`, the API rejects with RFC 9457 `409 Conflict` (`OUT_OF_STOCK`) and embeds `suggestedAlternatives` pointing to the nearest stocked counter (e.g., `TQB-T4` -> `TQB-T3`), enabling a 1-tap switch.
3. **10-Second Counter Terminal & Configurable Loan Countdown**:
   - **Staff Counter Terminal (`/staff`, `/staff/terminal`, `STAFF` or `ADMIN`)**: Opens `QrScannerModal` for live `getUserMedia` camera scanning or QR image upload (`decodeImageFile` via `@hust-power/qr-decoder`), or accepts HID keyboard-wedge / manual Student ID (`MSSV`) input to execute `checkout`, `return`, `swap` (hot-swapping a depleted unit for a charged 100W unit), or `restock` in `< 10 seconds`. Supports canonical `powerlink://hold/<pickupCode>/<studentCode>`, legacy `POWERLINK:HOLD:<id>:<pickupCode>`, strict hold-only `PL-xxxx` lookup, 8-digit MSSV walk-in checkout, and cross-counter QR/MSSV return/swap lookup.
   - **Configurable Loan Lifecycle (`30m`–`120m` default, configurable up to `480m`)**: Students select `requestedLoanMinutes` inside `QuickHoldModal` (default presets `30`, `60`, `90`, `120` capped by `maxLoanDurationMinutes`), live countdown driven by server `dueAt`, emitting a **5-minute pre-expiry reminder** (separate from Hold's `< 60s` urgency threshold), allowing **1-tap `+30m` or `+60m` extension** strictly within the final **`5-minute` window** (`extensionWindowMinutes`) when counter spare stock is available and `extensionCount < maxExtensions`, and transitioning past-due loans to `OVERDUE`.
4. **Role-Based Access Control, Public Map/Lending, Profile & Minimalist UX (`Round 3`–`Round 24`)**:
   - **Verified HUST Sign-Up, Local Sign-In, Password Reset & Profile (`/login`, `/verify-email`, `/forgot-password`)**: Clean centered single-provider `/login` card supporting `[Sign In | Quick Register]` (requiring 8-digit HUST student code `^20[1-3][0-9]{5}$` and allow-listed HUST email via `HUST_POWER_ALLOWED_EMAIL_DOMAINS`, default `@sis.hust.edu.vn`; `POST /api/v1/auth/register` returns `201` pending verification without issuing a session and links to `/verify-email` confirmed via `POST /api/v1/auth/verify-email` with resend support), `"Forgot password?"` aligned cleanly inside `.pl-auth-label-row` leading to `/forgot-password`, `PasswordSetupModal` for `LOCAL` accounts flagged `mustSetPassword: true`, and Account-Menu `ProfileModal` + `ChangePasswordModal` supporting `displayName` updates, avatar crop/upload/delete (`<= 2MB`, Cloudinary CDN), and `POST /api/v1/auth/change-password`.
   - **`GUEST` (Public) & `STUDENT`** (`/map`, `/map/:buildingCode`, `/map/:buildingCode/floor/:floorNumber`, `/map/:buildingCode/:roomCode`, `/lending`, `/verify-email`): Guests browse 2D/3D maps across all `14` buildings via the Floor-First flow (`Campus -> Building Cutaway -> Floor Focus -> Room / View-Only Drawer`) and counter stock on `/map*` and `/lending` with a clear Sign-In CTA for interactive actions; email-verified `STUDENT` users execute desk check-in/leave/report, 100W Quick Hold & loan lifecycle, zero-secret **`HOLD_QR` / `LOAN_TIMER`** AI preview cards (opening `HoldQrModal` with GPU countdown and SSE/`visibilitychange` sync, hidden from `STAFF`/`ADMIN`, with clean AI replies free of raw tool names/IDs), and self-service profile/password management.
   - **`STAFF`** (`/staff`, `/staff/terminal`): Dedicated counter terminal across all 5 counters (`staff_d9`, `staff_tc`, `staff_d4`, `staff_tqb3`, `staff_tqb4`) for 10s checkout/return/swap/restock; blocked (`403`) from `/admin/*`.
   - **`ADMIN`** (`/admin`, `/admin/overview`, `/admin/buildings`, `/admin/users`, `/admin/reports`, `/admin/ai` + full cross-role access): System KPIs, building `powerLinkEnabled` & localization management, user CRUD/role/counter assignment (with last-admin protection), desk maintenance report triage, and AI configuration / 9Router status / token usage analytics.

### 5.1 End-to-End Business Flows by Role

```mermaid
flowchart TD
  Unauth["Unauthenticated Visitor"] -->|"No AI Widget / 401 API"| AuthGate["/login /verify-email /forgot-password -> HS256 JWT (LOCAL)"]
  AuthGate -->|"ROLE_STUDENT"| Student["Student - ROLE_STUDENT"]
  AuthGate -->|"ROLE_STAFF"| Staff["Counter Staff - ROLE_STAFF"]
  AuthGate -->|"ROLE_ADMIN"| Admin["System Admin - ROLE_ADMIN"]
  Student -->|"/map 2D/3D 3-Level Drill-Down + Floor Focus"| DeskFlow["Check-in -> Pinned Bar -> Leave / Report"]
  Student -->|"/lending 5 Counters"| HoldFlow["Quick Hold 5m -> 409 Nearest Fallback"]
  Student -->|"Auth-Only AiRobotTrigger"| StudentAI["ReAct Tools -> Confirm pendingAction"]
  Staff -->|"/staff/terminal < 10s"| CounterFlow["QR/MSSV Checkout -> Swap -> Return -> Restock"]
  HoldFlow -->|"Scan pickupCode"| CounterFlow
  Admin -->|"/admin/* 8 Endpoints"| AdminFlow["Toggle powerLinkEnabled / Triage Reports / Users"]
  Admin -->|"/admin/ai"| AiOps["9Router Config & Token Usage Analytics"]
```

---

## 6. Non-Functional & Anti-Abuse Requirements

- **Trilingual Live Switching & Minimalist Header**: Compact Language Dropdown (`VI`/`EN`/`JA`), compact Theme Icon Switch (`role="switch"`), consolidated Account/Utility Menu (with `ProfileModal` & `ChangePasswordModal` triggers when signed in, or Sign-In button when browsing `/map*` or `/lending` as a guest), and `tabular-nums` alignment on all room codes, counts, and timers.
- **4-Device Responsive UX & WCAG 2.2 AA**: Verified across `375x812` Mobile, `768x1024` Tablet, `1024–1439px` Laptop, and `1440–1920px+` Desktop (`1920x1080` optimized command grid) in both Light and Dark themes.
- **Concurrency & Anti-Abuse Invariants**:
  - At most `1` active hold/loan and `1` active desk session per `studentCode` (enforced by PostgreSQL partial unique indexes).
  - Zero oversell under high concurrent contention (atomic `UPDATE ... RETURNING` + `CHECK >= 0`).
  - Token-bucket rate limiting (`Bucket4j` -> HTTP `429` + `Retry-After`) on write and auth endpoints, plus RFC 7519 HS256 JWT cookies (`HUST_POWER_SESSION` + `HUST_POWER_REFRESH`), persistent `user_refresh_tokens` family revocation, `token_version` logout invalidation, and Bearer RBAC across all routes.

---

**Related**: [Tech Stack Decisions](../TECH_STACK_DECISIONS.md) | [Design Direction](../DESIGN_DIRECTION.md) | [Round 3 Research Sources](../research/ROUND3_SOURCES.md)
