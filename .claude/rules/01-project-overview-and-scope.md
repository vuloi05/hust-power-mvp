# Rule 01 — Project Overview and Scope

## Product Context (`[EXISTS]`)

- **Product**: PowerLink — a campus utility web application for Hanoi University of Science and Technology (HUST) students solving laptop power anxiety and 100W power-bank counter friction.
- **Primary Users**: HUST IT/engineering students on Windows laptops and phones moving between classes across `D9`, `TC`, `D4`, and `Tạ Quang Bửu Library` (`TQB`).

## Round 1 Foundation (`[EXISTS]`)

- Containerized Docker Compose bootstrap (`name: hust-power`) with PostgreSQL `18.7`, Spring Boot `4.2.0` (`/api/health`, `/actuator/health`), React `19.3.1` + TypeScript `6.0.3` + Vite `8.4.0`, `tokens.css`, 6 custom `24x24` SVG icon proofs, and static `vi.ts` dictionary.

## Round 2 Full MVP Phase 2 Capabilities (`[TARGET]`)

1. **Dynamic Campus Topology & Real HUST 3D Spatial Grounding**:
   - Data-driven hierarchy: `Campus -> Building -> Floor/Room -> Desk -> Outlet/Port`, preserving full configurability so additional HUST buildings or universities can be enabled via DB configuration (`mapX`, `mapZ`, `footprintW`, `footprintD`, `floorCount`, `silhouetteType`, `powerLinkEnabled`, `roomProfile`, `elevationLevel`).
   - **3-Level Interactive 3D Drill-Down**:
     - **Level 1 (Campus 3D)**: 14 authentic HUST buildings (`C1`, `C2`, `C7`, `D3`, `D3-5`, `D5`, `D4`, `D6`, `D7`, `D8`, `D9`, `TQB`, `B1`, `TC`), 5 surrounding/internal streets (`Đại Cồ Việt`, `Giải Phóng`, `Trần Đại Nghĩa`, `Tạ Quang Bửu`, `Lê Thanh Nghị`), 3 gates including `Cổng Parabol` (inset ~20m along Giải Phóng), `Quảng trường C1`, `Hồ Tiền`, and `Sân vận động Bách Khoa`. Clearly distinguish the **4 live PowerLink-enabled buildings** (`D9`, `TC`, `D4`, `TQB`) from the **10 contextual HUST landmarks** (`C1`, `C2`, `C7`, `D3`, `D3-5`, `D5`, `D6`, `D7`, `D8`, `B1`), showing architectural context and a 1-tap jump to the nearest active PowerLink building when a contextual landmark is clicked.
     - **Level 2 (Building Cutaway & Floor Focus)**: Floor selector distinguishing T1 / T3–T4 lending counters and T2–T5 lecture/study rooms with live port counts, opening the **Floor Focus** sub-state (`/map/:buildingCode/floor/:n`) before choosing a room.
     - **Level 3 (Room 3D Desk & Outlet Blueprint)**: Authentic room profiles (`LECTURE_TIERED`, `CLASSROOM_COMPACT`, `LIBRARY_STUDY`, `LIBRARY_GROUP`) and verified HUST room naming conventions (`D9-306`, `D9-401`, `D9-501`, `D4-302`, `TC-204`, `TQB-301..501`, `D3,5-201`, `C7-M312`, `B1-301a`; `C7-E301` is a format example only, not seeded).
   - **Real-Time HUST 12-Period Shift Detection (`Clock`, `Asia/Ho_Chi_Minh`)**: `CA_1` (`06:45–09:15`), `CA_2` (`09:20–11:50`), `CA_3` (`12:30–15:00`), `CA_4` (`15:05–17:35`), `SELF_STUDY` (`17:45–21:30` and midday break `11:50–12:30`).

2. **Shift-Aware Outlet Map & Anti-Phantom-Occupancy**:
   - Desk zones (`WALL_OUTLET`, `WINDOW_OUTLET`, `CENTER_NO_OUTLET`), port types (`TWO_PIN`, `THREE_PIN`, `USB_C`), and metadata (`extensionCordRecommended`, `noiseLevel`, `hasNearWindow`).
   - Group & availability filtering (`buildingCode`, `shiftCode`, `onlyAvailable`, `minFreePorts >= 1/2/3`, `outletType`).
   - 1-tap desk check-in (`IN_USE`), persistent pinned active-desk bar with 1-tap **"Rời chỗ" (Leave Desk)**, crowd-sourced status verification (`AVAILABLE` / `IN_USE` / `MAINTENANCE`), nearest free room suggestions, and automatic end-of-shift / stale session reset.

3. **100W Laptop Power Bank & Extension Cord Lending**:
   - Real-time inventory across 5 HUST counters (`D9-T1`, `TC-T1`, `D4-T1`, `TQB-T3`, `TQB-T4`) tracking both 100W power banks and extension cords.
   - Transparent hardware compatibility specs (`100W PD`, `2x USB-C PD + 1x USB-A`, built-in Type-C cable, round-pin adapters, and explicit `180W` gaming laptop advisory).
   - Atomic 5-minute **Quick Hold** with automatic nearest-available-counter recommendation when stock is `0/10`, 10-second Student ID/QR counter terminal (`checkout`, `return`, `swap`), 2-hour (`120m`) live countdown with 10-minute pre-expiry reminder, and 1-tap `+30m` / `+60m` extension when counter spare stock exists.

4. **Trilingual UX, Documentation & Color-Blind Control**:
   - Live trilingual UI switching (`vi` default with full Vietnamese diacritics, `en`, `ja`) plus complete trilingual documentation (`docs/en/`, `docs/ja/`, `docs/vi/`).
   - Mandatory 4-channel color-blind-safe map legend (color + geometric silhouette + fill/stroke pattern + explicit localized label) paired with a concise 3-step onboarding flow.

## Round 28 Vision Occupancy Scope (`[TARGET]`)

- **Room Camera & Desk Occupancy (`vision-service`, `D4-201` Demo Default)**:
  - Optional Python `3.12` + FastAPI + ONNX Runtime (`D-FINE-N` pure COCO 2017) microservice on port `8002` (dev `8003`), disabled by default in production (`compose.prod.yaml` `profiles: ["vision"]`, `HUST_POWER_VISION_ENABLED=false`).
  - Public authenticated room endpoints (`GET /api/v1/rooms/{roomCode}/camera`, `/camera/stream`, `/events`) and admin toggle (`POST /api/v1/admin/cameras/{roomCode}/toggle`) with cookie-only auth (`HUST_POWER_SESSION`), server-owned loop clock `(loopEpochAt, loopDurationMs)` (`> 0.5s` resync), dedicated room-scoped SSE (`RoomVisionEventBroker`), and single-source-of-truth fusion (`MAINTENANCE`/`NO_OUTLET` > active `CHECK_IN` > `CAMERA` > `DEFAULT`).
  - Fail-closed non-demo `SourceAdapter` pixel refusal (`503` + `UNKNOWN`) and Vietnam PDPL `91/2025/QH15` Article 32 compliance (transparent localized notice, zero saved frames/video, zero facial recognition).

## Round Boundaries

- Never implement unrequested features outside the active milestone or `PROJECT.md` scope; keep all architectural decisions aligned with `docs/TECH_STACK_DECISIONS.md` and `docs/DESIGN_DIRECTION.md`.
