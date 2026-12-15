<!-- cspell:ignore SOFL SAHEP SEEE SME SMSE SoICT VietQR NAPAS checkpointer PGDMP BIGSERIAL rasterizer -->
# Hust Power (`hust-power-mvp`) — Round 27 Phase 0 Design Specification

- **Date**: `2026-12-10`
- **Target Repo**: `D:\GitHub\hust-power-mvp` (`feat/r27-full-campus`, `HEAD = 03f25e2`)
- **Governance**: Rules `00`–`09`, Decisions `D1`–`D3`, `D-R27-00`..`D-R27-03`, Research `docs/research/ROUND27_BUILDINGS_SOURCES.md`
- **Pre-R27 DB Dump**: `backups/hust_power_before_r27_20261210T171139Z.dump` (`159242` bytes, `PGDMP`, `pg_restore -l` exit `0`, `187` TOC entries)

---

## 1. Floor-First Spatial Drill-Down State Machine (`T1`)

### 1.1 Canonical Routes & State Transitions

| Route Pattern | `SpatialLevel` | Rendered Layer & Behavior | Error / Edge Handling |
| --- | --- | --- | --- |
| `/map` | `'campus'` | Full 14-building campus 3D/2D scene; zero room/desk detail | Default root for outlet map workspace |
| `/map/:buildingCode` | `'building'` | Cutaway floor stack `1..N` for any of 14 buildings; floor function badges + room/counter chips; zero desks | Unknown code shows localized alert + Return to Campus action |
| `/map/:buildingCode/floor/:n` | `'floor'` | Isolated floor `n` plate + floor function banner + room footprints (4-channel status, zero desks) + floor counters + synchronized room list panel | Out-of-range `n` shows inline alert + valid floor selector; `hasVerifiedRooms = false` shows architectural floor plate + `"no verified room data yet"` + nearest PowerLink hall CTA |
| `/map/:buildingCode/:roomCode` | `'room'` | Room 3D/2D interior with individual desks, outlets, laptops, chairs & `DeskInspectorDrawer`; view-only rooms (`desks = []`) show read-only info card + nearest powered alternatives | Decodes `D3%2C5-201`, `B1-301a`, `C7-E605`, `C7-614M`, `B1-HOI-TRUONG`; unknown/invalid `:roomCode` shows localized in-stage Room Not-Found view with Return to Floor / Building / Campus actions |

### 1.2 Transition Choreography & Floor Purity Rules

1. **Level Separation**:
   - **Campus (`/map`)**: Campus grounds, 5 street axes, 3 gates, landmarks, and 14 building masses only.
   - **Building (`/map/:buildingCode`)**: Stacked floor cutaway `1..N` showing each floor's function label and room/counter counts; zero desks.
   - **Floor (`/map/:buildingCode/floor/:n`)**: Entering floor focus animates non-selected floor plates fading/lifting out of frame (`<= 450ms`, GPU `transform` and `opacity` only; instant snap under `prefers-reduced-motion: reduce`), framing only the isolated floor plate. All desk, chair, laptop, book, and desk-marker instancing is removed from `FloorPlan3DScene.tsx`, and `.pl-bp-floor-desk-strip` is removed from `FloorBlueprint2D.tsx`.
   - **Synchronized Room List Panel & `aria-live`**: Side rail at `>= 1024px` (collapsible sheet at `375px` / `768px`) with bidirectional hover and keyboard focus highlight between list items and 3D/2D room bays, plus a dedicated `aria-live="polite"` announcement region in `SpatialStage.tsx` announcing focused building, floor + floor function, and selected room state. Every status uses 4 channels: semantic `--pl-*` color token, distinct geometric shape/icon, 45-degree hatch for in-use, and localized `vi`/`en`/`ja` text (plus `view-only` badge for contextual rooms).
   - **Room (`/map/:buildingCode/:roomCode`)**: Renders individual desks, outlets, 4-channel markers, and `DeskInspectorDrawer`.
2. **Fallbacks & History**: Browser `popstate` and toolbar breadcrumbs step cleanly `room -> floor -> building -> campus` with zero duplicate history entries, parity across `3d`, `2d` (`BuildingBlueprint2D` / `FloorBlueprint2D`), and `isometric` (`SpatialFallback2D3D`) modes.

---

## 2. Database Schema (`V23`/`V24`) & 14-Building API Contract (`T2`)

### 2.1 Flyway Odd/Even Migration Design

- **Immunity Preserved**: `V1`–`V22` and `prod/V8` stay byte-for-byte untouched.
- **DDL Migration (`schema/V23__r27_building_floors_and_ai_cards.sql`, odd = DDL only)**:
  1. Create `building_floors`:
     - `id BIGSERIAL PRIMARY KEY`
     - `building_id BIGINT NOT NULL REFERENCES buildings(id) ON DELETE CASCADE`
     - `floor_number INTEGER NOT NULL CHECK (floor_number >= 1 AND floor_number <= 30)`
     - `function_code VARCHAR(40) NOT NULL CHECK (function_code IN ('LECTURE', 'LENDING_COUNTER', 'LIBRARY_STUDY', 'LAB_RESEARCH', 'ADMIN_OFFICE', 'AUDITORIUM', 'MIXED_ACADEMIC', 'UNVERIFIED'))`
     - `label_vi VARCHAR(160) NOT NULL`, `label_en VARCHAR(160) NOT NULL`, `label_ja VARCHAR(160) NOT NULL`
     - `has_verified_rooms BOOLEAN NOT NULL DEFAULT FALSE`
     - `verification_note_vi VARCHAR(240)`, `verification_note_en VARCHAR(240)`, `verification_note_ja VARCHAR(240)`
     - `CONSTRAINT uq_building_floors_building_floor UNIQUE (building_id, floor_number)`
     - `CREATE INDEX IF NOT EXISTS idx_building_floors_building_floor ON building_floors (building_id, floor_number);`
  2. Extend `rooms`:
     - `ADD COLUMN IF NOT EXISTS view_only BOOLEAN NOT NULL DEFAULT FALSE`
     - `ADD COLUMN IF NOT EXISTS source_ref VARCHAR(120)`
     - `ALTER COLUMN capacity_seats DROP NOT NULL` (nullable for offices/labs/break rooms lacking public capacity in `S1`, preserving `CHECK (capacity_seats > 0)` when non-null)
     - Drop prior auto-named `room_profile` check constraint via `pg_constraint` loop and add `chk_rooms_room_profile` allowing `'LECTURE_TIERED', 'CLASSROOM_COMPACT', 'LIBRARY_STUDY', 'LIBRARY_GROUP', 'OFFICE_LAB', 'AUDITORIUM'`.
  3. Extend `ai_messages` (for `T6` card history persistence):
     - `ADD COLUMN IF NOT EXISTS cards JSONB NOT NULL DEFAULT '[]'::jsonb`
- **DML Migration (`seed/V24__r27_contextual_building_floors.sql`, even = DML only)**:
  1. Correct `D6` (`OSM way 158465678`, `S1`, `hustCampusLayout.ts` = `4` floors): `UPDATE buildings SET floor_count = 4, height = 4.0 WHERE code = 'D6';`.
  2. Keep ONLY `D9`, `D4`, `TC`, and `TQB` as `powerlink_enabled = TRUE` (`127` seeded rooms). Keep all 10 contextual buildings (`C1, C2, C7, D3, D3-5, D5, D6, D7, D8, B1`) as `powerlink_enabled = FALSE`.
  3. Seed `86` `building_floors` rows covering every floor `1..floor_count` of all 14 buildings. Set `has_verified_rooms = FALSE` and honest localized `"No verified room data yet"` notes on unverified floors (`C1` F4, `C2` F1/F3, `C7` F1/F4–5/F7–9, `D5` F3, `D8` F1/F6/F8–11, `B1` F1/F10, `TQB` F1–2/F10).
  4. Seed **`183` verified view-only rooms** (`view_only = TRUE`, `is_estimated = TRUE`, `0` desks, `0` outlet ports): `C1` (`32`), `C2` (`5`), `C7` (`6`), `D3` (`14`), `D3-5` (`8`), `D5` (`18`), `D6` (`20`), `D7` (`26`), `D8` (`32`), `B1` (`22`) -> **`310` total campus rooms** (`17` `is_estimated = FALSE`, `293` `is_estimated = TRUE`, `0` invented codes, `C7-E301` excluded). Store canonical `D3-5-xxx` codes in `rooms.code` (matching `RoomCodeNormalizer`), `B1-HOI-TRUONG` for `B1` auditorium (`name_vi = 'Hội trường B1'`, `capacity_seats = 350`), and `capacity_seats = NULL` with `room_profile = 'OFFICE_LAB'` where `S1` lists no public seat count.

### 2.2 Backward-Compatible API, Cache & RoomCode Normalization Contracts

- **DTO Additions & Consumer Updates** (keeping overloaded constructors for existing callers/tests):
  - `RoomProfile` adds `OFFICE_LAB`, `AUDITORIUM`; `RoomEntity.capacitySeats`, DTO `capacitySeats`, and `e2e/src/types.ts` become nullable `Integer` / `number | null` (JDBC `rs.getObject("capacity_seats", Integer.class)`), with UI displaying `"—"` or omitting the capacity chip when null.
  - New `BuildingFloorSummaryDto` (`floorNumber`, `functionCode`, `labelVi`, `labelEn`, `labelJa`, `hasVerifiedRooms`, `verificationNoteVi`, `verificationNoteEn`, `verificationNoteJa`).
  - `BuildingSummaryResponse`: appends `boolean viewOnly` (`!powerLinkEnabled`) and `List<BuildingFloorSummaryDto> floorFunctions`.
  - `RoomSummaryResponse`, `RoomDetailDto`: append `boolean viewOnly` (`viewOnly || !building.powerLinkEnabled`) and optional `String sourceRef`.
  - `RoomsResponse`: appends `int excludedViewOnlyCount` so UI explains filtered exclusion transparently without calling view-only rooms `"no free ports"`.
  - `FloorMapResponse`: appends `boolean viewOnly`, `BuildingFloorSummaryDto floorMeta`, and `ContextualRoomGuidanceResponse contextualGuidance`.
  - `RoomMapDetailResponse`: appends `boolean viewOnly` and `ContextualRoomGuidanceResponse contextualGuidance` (populating `nearbyAvailableRooms` from nearest active PowerLink hall for view-only rooms).
- **Query, Normalization & Validation Rules**:
  - `TopologyQueryRepository.findRoomSummaries`: remove blanket `WHERE b.powerlink_enabled = TRUE` restriction when browsing rooms; strictly enforce `b.powerlink_enabled = TRUE AND r.view_only = FALSE` whenever `onlyAvailable`, `minFreePorts >= 1`, or `outletType` availability filters are set.
  - `RoomQueryService.findRooms`: for contextual buildings, return both `contextualGuidance` (nearest PowerLink hall) and the queried building's own verified `viewOnly: true` rooms (never substituting `D9` rooms into `C7`'s list).
  - `RoomMapService.getFloorMap` & `getRoomMap`: open to all 14 buildings (`404` only for unknown building/room or `floorNumber > floorCount`; `400` for `floorNumber < 1`).
  - `RoomCodeNormalizer`, `DeskMutationRepository`, `ai-service`, & `normalizeRoomSearchQuery`: canonical `D3-5-xxx` with case-insensitive lookup (`UPPER(r.code) = UPPER(:roomCode)`) keeping `B1-301a` and `C7-614M`, `_SAFE_CODE_RE` allowing `,`, `D3-5` prefix-aware splitting in `ai-service/app/agent/tools.py`, and `B1-HOI-TRUONG` support in `hustCampusLayout.ts`.
  - Cache & Headers: preserve `Cache-Control: no-cache, private` + ETag 304; evict `CacheNames.BUILDINGS` and `CacheNames.ROOMS` on admin updates; verify indexed scans via PostgreSQL `EXPLAIN (ANALYZE, BUFFERS)`.

---

## 3. Campus 3D Assets, BEFORE Baselines & AFTER Budgets (`T3`)

### 3.1 Measured BEFORE Baseline (`tmp/rounds/r27/baseline_frontend_3d.log`)

- **WebGL `1366x768` (SwiftShader headless Chrome)**: `98` initial / `91` post-orbit draw calls (`data-draw-calls`), `CLS = 0.022135`, JS heap `14.29 MiB` (`23.55 MiB` total), `44`-frame orbit mean `80.68 ms` (`12.4 FPS` CPU rasterizer), `0` console errors, `0` horizontal overflow.
- **WebGL `1920x1080`**: `98` initial / `90` post-orbit draw calls, `CLS = 0.005359`, JS heap `12.67 MiB`.
- **Vite Bundle Isolation**: `SpatialCanvas3D` (`106.42 kB` raw / `32.53 kB` gzip) and `vendor-three-core` (`766.84 kB` raw / `192.55 kB` gzip) load lazily only when 3D mounts.
- **Telemetry Gap**: `DrawCallReporter` does not yet report triangle counts; `T3` adds `data-triangles` on `.pl-spatial-canvas-host`.

### 3.2 Procedural 3D Asset Plan (Zero External Assets, Zero `gridHelper` / Caro)

Grounded in OSM 4-polygon campus boundary (`way 1189683385`, `1189683387`, `1189683393`, `210721031`) and gate coordinates (`ROUND27_BUILDINGS_SOURCES.md` Section 3):

1. **Campus Perimeter Fence & Openings**: `InstancedMesh` fence posts/rails and wall plinths along `Đại Cồ Việt`, `Giải Phóng`, `Trần Đại Nghĩa`, `Tạ Quang Bửu`, and `Lê Thanh Nghị`, leaving clean openings at `Cổng Parabol` (`z in [-10.0, -4.5]`, `[-53.5, -6.8]` setback), `Main Gate 1` (`x in [-35.5, -25.5]`), and `Cổng Trần Đại Nghĩa` (`z in [-9.0, -4.9]`).
2. **Gate Guard Booths, Barrier Arms & Signage**: Add Parabol guard booth + barrier arm and Main Gate 1 / TDN barrier arms, bollards, and `CanvasTexture` directional totems.
3. **Parking Sheds (`3` zones in `HUST_PARKING_ZONES`)**: Support columns + canopy roofs + instanced bike/motorbike rack silhouettes.
4. **Sports Court & Stadium Details**: Court perimeter fences + basketball hoops/volleyball net poles (`HUST_SPORTS_COURTS`); stadium football goalposts + track perimeter rail.
5. **Pedestrian Details & Subordinate City Context**: Crosswalk kerb ramps + sidewalk bollards (`InstancedMesh`), plus `InstancedMesh` varied-height city blocks with stepped/sloped roofs and muted street ribbons (`castShadow={false}` outside shadow frustum).
6. **2D Parity & Building Floor Sync**: Mirror perimeter fence, gate openings, parking sheds, and sports enclosures in `CampusBlueprint2D.tsx`; preserve `D6.floors = 4` in `hustCampusLayout.ts`.

### 3.3 Hard AFTER Performance & Lifecycle Budgets

| Metric | Desktop (`1366x768`) | Mobile (`375x812`) |
| --- | --- | --- |
| WebGL Draw Calls (`data-draw-calls`) | `<= 160` target (`<= 180` max) | `<= 140` |
| Rendered Triangles (`data-triangles`) | `<= 180,000` | `<= 130,000` |
| Interactive FPS & Layout Stability | `60 FPS` target, `>= 45 FPS` floor (hardware GPU); `CLS <= 0.05` (SwiftShader CPU reference recorded separately) | `>= 40 FPS` hardware GPU; `CLS <= 0.05` |
| JS Heap & Disposal | `<= 250 MB` (`<= 35 MB` growth / 20 switches); `100%` dispose + `'2d'` WebGL context-loss fallback | `<= 180 MB`; `100%` dispose |

---

## 4. Diagnostics (`T4`), AI Reply Quality (`T5`) & Typed Card / QR Contract (`T6`)

### 4.1 Workspace Diagnostics Baseline & Fixes (`T4`)

- Baseline (`tmp/rounds/r27/baseline_diagnostics.log`): Maven `test-compile`/Checkstyle/PMD/SpotBugs `0` errors; `tsc`/`eslint`/Vitest (`416/416`) `0` errors; `ruff`/`mypy`/pytest (`90/90`) `0` errors; `markdownlint`/`cspell` `0` errors.
- Headless ECJ (`ecj-3.46.100.jar`) reproduced the exact 2 IDE null-analysis warnings (`SpringConfigurationMetadataTest.java:230` `PropertyEntry::merge`, `RaceExecutorGuardTest.java:40` `Path::toString`) plus 34 unused lambda parameter notices. Fix both method references with explicit lambdas (zero `@SuppressWarnings`) and audit all workspace diagnostics cleanly.

### 4.2 AI Reply Quality (`T5`, Repro-First)

- **Root causes (`baseline_t5_repro.log`)**: (1) `prompts.py:135` passes `username={principal.username}` (`G_...`) while omitting `principal.display_name`; (2) `prompts.py` + `orchestrator.py` lack anti-tool-narration rules, 8 staff/admin entries in `_TOOL_LABELS` (plus `f"Running {tool_name}"` fallback), read-tool nudge for status queries, empty hold/loan fallback text, and sliding-window SSE `delta` buffer sanitization; (3) `AiAssistantDrawer.tsx:287,1049-1057` falls back to `G_...` and renders raw `msg.toolsUsed` chips, while `AiActionCard.tsx:157` renders raw `{action.tool}`.
- **Fixes**: Write failing mocked pytest + Vitest repro tests first; expose sanitized `displayName` in prompt and omit greeting name when empty or matching `^G_[0-9a-fA-F]+$`; complete `_TOOL_LABELS` for all tools and drop raw `tool_name` fallback; enforce read-tool lookup on status queries; sanitize leaked tool names/narration via sliding-window SSE `delta` lookahead buffer and final `reply` (preserving `toolsUsed` JSON telemetry for API tests); render a single collapsed localized `"Checked: ..."` source summary pill in UI.

### 4.3 `T6a` Zero-Secret Typed Preview Cards & `HoldQrModal` Contract

- **Typed Union on `done`, `/actions/confirm`, and `ai_messages.cards` (`V23`)**:
  - `HOLD_QR`: `{ type: "HOLD_QR", holdId, pickupCode, counterCode, counterName, status, needExtensionCord, requestedLoanMinutes, heldAt, expiresAt }`
  - `LOAN_TIMER`: `{ type: "LOAN_TIMER", loanId, counterCode, counterName, batterySerial, batteryChargePercent, hasExtensionCord, status, checkedOutAt, dueAt, extensionCount, maxExtensions }`
  - **Zero Secrets**: `qrPayload` (`powerlink://hold/PL-xxxx/studentCode`) and tokens are NEVER included in `done`, `cards`, or `ai_messages`.
- **Role Gating, Modal Compatibility & SSE Reconciliation**:
  - Backend emits and frontend renders student `HOLD_QR` / `LOAN_TIMER` cards strictly for `ROLE_STUDENT` (hidden from `STAFF` and `ADMIN`).
  - Clicking "Open QR" reuses `HoldQrModal.tsx` with `showTerminalStates?: boolean` (default `false` preserving `ActiveHoldCard` auto-close on `CONVERTED`; `true` when opened from AI chat card), resolving `qrPayload` live from `GET /api/v1/student/lending-status` (`workspace.lendingStatus.activeHold` or `refreshStudentState()`), displaying GPU-composited (`transform: scaleX`) countdown synced with `tickNowMs`, `useLendingSseSync`, and `visibilitychange`, and handling `EXPIRED`, `CANCELLED`, and `CONVERTED` states cleanly.
  - Persisted `ai_messages.cards` reconcile by `holdId` / `loanId` against live `workspace.lendingStatus` + SSE updates so stale snapshots update to live status (`CONVERTED`, `EXPIRED`, `CANCELLED`, `RETURNED`).
  - UX Polish: localized quick-reply suggestion chips, 10-minute pre-expiry reminder + inline `+30m`/`+60m` extension button on eligible `LOAN_TIMER` cards, draft-preserving stream retry, and non-jumping auto-scroll (`CLS <= 0.05`).

---

## 5. Verification Plan

1. **Automated Unit, Static & DB Gates**:
   - `T4` Gate: headless `ecj`, `mvn -B test-compile checkstyle:check pmd:check spotbugs:check`, `tsc --noEmit`, `eslint --max-warnings=0`, `ruff`, `mypy`, `markdownlint-cli2`, `cspell` all `0` warnings/errors.
   - `T2` DB Gate: Flyway migration passes on both fresh DB and upgrade-from-`V22`, `ProdFlywayCleanupIT` passes, `EXPLAIN (ANALYZE, BUFFERS)` confirms indexed plans, row counts verify `310` rooms (`127` PowerLink + `183` view-only with `0` desks/`0` ports), `86` `building_floors`, `D6.floor_count = 4`.
   - `T1`/`T3` Frontend Gates: spatial/floor-first/layout/anti-caro Vitest suites (`0` fails), `vite build` lazy chunk isolation, CDP runtime budget checks (`data-draw-calls <= 160` target / `180` ceiling, `data-triangles <= 180000`, `CLS <= 0.05`, heap growth `<= 35 MB` across 20 level switches).
   - `T5`/`T6` AI & QR Gates: `pytest -q` (100% mocked, zero live LLM calls), `AiAssistantDrawer.test.tsx`, `HoldQrModal.test.tsx` (zero secret in AI payload, student-only gating, expired/cancelled states, SSE/`visibilitychange` sync).
2. **Stage 1 Verification & Host `/browser` Handshake**:
   - Gate 1 (full unit/static/mocked E2E) + Gate 2 (independent peer review & challenger checks).
   - Rebuild `-p hust-power` (`4/4` healthy on `http://localhost:3000`), capture Stage 1 screenshots in `tmp/rounds/r27/screenshots/`, pause with `[CAN DUYET - DOI TEAM LEAD]` for Host `/browser` approval.
3. **Stage 2 Finalization (Only After Host `"Approved"`)**:
   - Restore `hust_power` from `backups/hust_power_before_r27_20261210T171139Z.dump`, verify `V23`/`V24` re-apply and two-way `EXCEPT ALL` (`0` diff), freeze repo, run `./scripts/ci/run-ci-docker.ps1` to exit `0`, write `tmp/rounds/r27/FINAL_REPORT_R27_VI.md`, and clean up Testcontainers leftovers.

---

## 6. Phase 0 Sign-Off

- **Tech Lead Sign-Off**: `Signed: Tech Lead — 2026-12-10`
- **QA Reviewer Sign-Off**: `Signed: QA Reviewer (teamwork_spec_reviewer) — 2026-12-10 — APPROVED (0 actionable gaps)`
