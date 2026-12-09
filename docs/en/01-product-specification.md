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
| **Round 21–24 4-Level Stage, APG Select, Verified HUST Email & Local-Only Auth (`U1`–`U8`, `M1`–`M2`)** | `[EXISTS]` | In-stage **4-level spatial drill-down** (`Campus -> Building -> Floor -> Room`, `/map/:buildingCode/floor/:floorNumber` with `FloorPlanWorld3D` & `FloorBlueprint2D`, removing `RoomFloorSheet`), `dvh`-calibrated stage heights + `computeBoundingBoxCameraFit` auto-framing, balanced filter/search grid, shared WAI-ARIA APG Select-Only Combobox (`<Select>` replacing every native `<select>`), strict self-registration HUST MSSV (`^20[1-3][0-9]{5}$`) + allow-listed school email (`@sis.hust.edu.vn`) + `/verify-email` (`POST /api/v1/auth/verify-email` & `/resend-verification`), local-only `LOCAL` account authentication (`studentCode \| username \| email` + password), non-blocking `BrandIntroSplash` (no skip button; `return null` under `prefers-reduced-motion: reduce`), `corridorSign` fix in `FloorPlan3DScene`, and `V13`–`V19` (`21` tables). |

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

### 3.1 Dynamic Data Hierarchy

Hust Power models campus infrastructure as a database-driven hierarchy rather than hardcoded screens:

`Campus -> Building -> Floor -> Room -> Desk -> Outlet / Power Strip`

### 3.2 Active Buildings (`4`) vs. Contextual Landmarks (`10`)

| Group | Buildings | API Flag (`powerLinkEnabled`) | Details & Consolidated Seed Assets (`seed/V2`) |
| --- | --- | --- | --- |
| **Active Hust Power Buildings (`4`)** | `D9`, `TC`, `D4`, `TQB` | `true` (Live desk, outlet & counter telemetry) | **17 seeded rooms** across 4 active buildings + **5 dedicated staff counters**: `D9` (`D9-T1` / `staff_d9`; `D9-201`, `D9-302` 84 seats, `D9-306` 144 seats, `D9-401`/`D9-501` 224 seats), `TC` (`TC-T1` / `staff_tc`; `TC-204` 156 seats, `TC-301`, `TC-402`), `D4` (`D4-T1` / `staff_d4`; `D4-201`, `D4-302` 40 seats, `D4-402`), `TQB` (`TQB-T3` / `staff_tqb3` & `TQB-T4` / `staff_tqb4`; `TQB-301`, `TQB-302`, `TQB-303`, `TQB-401`, `TQB-402`, `TQB-501`). Toggleable dynamically by `ADMIN`. |
| **Contextual HUST Landmarks (`10`)** | `C1`, `C2`, `C7`, `D3`, `D3-5`, `D5`, `D6`, `D7`, `D8`, `B1` | `false` (Architectural context only) | Rendered in both Dual **2D Architectural Blueprint** and **Realistic HUST 3D** alongside 5 streets (`Đại Cồ Việt`, `Giải Phóng`, `Trần Đại Nghĩa`, `Tạ Quang Bửu`, `Lê Thanh Nghị`), 3 gates (including `Cổng Parabol` inset ~20m), `Quảng trường C1`, `Hồ Tiền`, and `Sân vận động Bách Khoa`. Clicking any contextual building opens an architectural card stating Hust Power sensors are scheduled for expansion, with a **1-tap jump** to the nearest active building. |

> **Clarification on HUST Room-Code Examples (`D3,5-201`, `C7-E301`, `B1-301a`)**: Only **`D9`, `TC`, `D4`, and `TQB`** have live desk, outlet, and counter data by default. Room codes such as `D3,5-201` (151.98 m², 192 seats), `C7-E301` (wing `E`), and `B1-301a` (split hall `a/b`) are real HUST room-numbering conventions supported by the room-code parser and search normalizer (`D3,5` <-> `D3-5`, wing prefixes, split suffixes) and represent Phase 3 expansion targets. Searching them returns a clear contextual guidance message and 1-tap navigation to the nearest active Hust Power building instead of an opaque 404.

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
   - **`GUEST` (Public) & `STUDENT`** (`/map`, `/map/:buildingCode`, `/map/:buildingCode/floor/:floorNumber`, `/map/:buildingCode/:roomCode`, `/lending`, `/verify-email`): Guests browse real-time 2D/3D outlet availability across all 4 spatial levels (`Campus -> Building -> Floor -> Room` via `FloorPlanWorld3D` / `FloorBlueprint2D`) and counter stock on `/map*` and `/lending` with a clear Sign-In CTA for interactive actions; email-verified `STUDENT` users execute desk check-in/leave/report, 100W Quick Hold & loan lifecycle, and self-service profile/password management.
   - **`STAFF`** (`/staff`, `/staff/terminal`): Dedicated counter terminal across all 5 counters (`staff_d9`, `staff_tc`, `staff_d4`, `staff_tqb3`, `staff_tqb4`) for 10s checkout/return/swap/restock; blocked (`403`) from `/admin/*`.
   - **`ADMIN`** (`/admin`, `/admin/overview`, `/admin/buildings`, `/admin/users`, `/admin/reports`, `/admin/ai` + full cross-role access): System KPIs, building `powerLinkEnabled` & localization management, user CRUD/role/counter assignment (with last-admin protection), desk maintenance report triage, and AI configuration / 9Router status / token usage analytics.

### 5.1 End-to-End Business Flows by Role

```mermaid
flowchart TD
  Unauth["Unauthenticated Visitor"] -->|"No AI Widget / 401 API"| AuthGate["/login /verify-email /forgot-password -> HS256 JWT (LOCAL)"]
  AuthGate -->|"ROLE_STUDENT"| Student["Student - ROLE_STUDENT"]
  AuthGate -->|"ROLE_STAFF"| Staff["Counter Staff - ROLE_STAFF"]
  AuthGate -->|"ROLE_ADMIN"| Admin["System Admin - ROLE_ADMIN"]
  Student -->|"/map 2D/3D 4-Level Drill-Down"| DeskFlow["Check-in -> Pinned Bar -> Leave / Report"]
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
