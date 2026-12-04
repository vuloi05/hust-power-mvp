-- PowerLink V2 Consolidated Seed Data (DML ONLY, zero DDL)
-- Even version folder (seed/): Incorporates all final state deltas from legacy V2..V9.

-- 1. 14 Authentic HUST Buildings (4 PowerLink-enabled + 10 contextual landmarks)
INSERT INTO buildings (
    code, name_vi, name_en, name_ja, zone, powerlink_enabled,
    map_x, map_z, footprint_w, footprint_d, floor_count, height,
    silhouette_type, architectural_cues
) VALUES
    ('D9', 'Giảng đường D9', 'Lecture Hall D9', 'D9講義棟', 'SOUTHEAST_LECTURE', TRUE,
     18.0, 10.0, 16.0, 7.5, 5, 5.0, 'LECTURE_SLAB_HIGHLIGHT',
     '5-story lecture slab paired behind TQB with D7; large halls D9-306/401/501'),
    ('TQB', 'Thư viện Tạ Quang Bửu', 'Ta Quang Buu Library', 'タ・クアン・ブー図書館', 'TA_QUANG_BUU_AXIS', TRUE,
     -2.0, 14.0, 20.0, 14.0, 10, 10.2, 'LIBRARY_PODIUM_TOWER',
     '10-story iconic library (37,000 m2); reading and self-study floors T3-T5'),
    ('D4', 'Giảng đường D4', 'Lecture Hall D4', 'D4講義棟', 'WEST_LECTURE', TRUE,
     -36.0, -18.0, 14.0, 7.0, 5, 5.0, 'LECTURE_SLAB_HIGHLIGHT',
     'D4-D6-D8 cluster near Parabol Gate; compact 40-seat classrooms'),
    ('TC', 'Tòa nhà TC', 'TC Lecture Hall', 'TC講義棟', 'SOUTHEAST_CORNER', TRUE,
     38.0, 44.0, 16.0, 9.0, 5, 5.0, 'LECTURE_SLAB_HIGHLIGHT',
     '94A Le Thanh Nghi southeast corner; medium halls like TC-204 (156 seats)'),
    ('C1', 'Tòa nhà C1 (Hành chính Trung tâm)', 'Building C1 (Administration)', 'C1棟（本部管理棟）', 'CENTRAL_NORTH', FALSE,
     -12.0, -43.0, 34.0, 8.0, 4, 4.2, 'C1_WINGED_HALL',
     'Soviet Constructivism 1965 horizontal wings facing C1 Plaza'),
    ('C2', 'Hội trường C2', 'C2 Auditorium', 'C2講堂', 'CENTRAL_NORTH', FALSE,
     12.0, -42.0, 12.0, 10.0, 3, 3.4, 'AUDITORIUM_BLOCK',
     'Sloped auditorium roof adjacent east of C1'),
    ('C7', 'Tòa nhà C7 (SAHEP Thông minh)', 'Building C7 (Smart SAHEP)', 'C7棟（スマートSAHEP棟）', 'NORTHEAST', FALSE,
     36.0, -34.0, 18.0, 16.0, 9, 9.2, 'E_SHAPED_TOWER',
     '9 floors + 1 basement (2023), E-shape footprint near 2 Tran Dai Nghia'),
    ('D3', 'Giảng đường D3', 'Lecture Hall D3', 'D3講義棟', 'EAST_LECTURE', FALSE,
     36.0, -12.0, 15.0, 7.0, 5, 5.0, 'LECTURE_SLAB',
     'East cluster lecture slab near Tran Dai Nghia gate'),
    ('D3-5', 'Giảng đường D3-5', 'Connector Hall D3-5', 'D3-5連絡講義棟', 'EAST_LECTURE', FALSE,
     36.0, -4.0, 11.0, 8.0, 5, 5.0, 'CONNECTOR_BRIDGE',
     'Connector wing linking D3 and D5; rooms D3,5-xxx'),
    ('D5', 'Giảng đường D5', 'Lecture Hall D5', 'D5講義棟', 'EAST_LECTURE', FALSE,
     36.0, 4.0, 15.0, 7.0, 5, 5.0, 'LECTURE_SLAB',
     'Parallel south of D3 along Tran Dai Nghia'),
    ('D6', 'Giảng đường D6', 'Lecture Hall D6', 'D6講義棟', 'WEST_LECTURE', FALSE,
     -36.0, -6.0, 14.0, 7.0, 5, 5.0, 'LECTURE_SLAB',
     'Parallel south of D4 in D4-D6-D8 cluster'),
    ('D7', 'Giảng đường D7', 'Lecture Hall D7', 'D7講義棟', 'SOUTHEAST_LECTURE', FALSE,
     16.0, -2.0, 13.0, 6.5, 5, 5.0, 'LECTURE_SLAB',
     'Paired with D9 behind TQB Library near Ho Tien'),
    ('D8', 'Tòa nhà D8 (Công nghệ cao)', 'Building D8 (High-Tech)', 'D8棟（先端技術棟）', 'WEST_LECTURE', FALSE,
     -36.0, 8.0, 16.0, 9.0, 11, 11.0, 'MODERN_HIGHRISE',
     '11-story lecture and research tower, tallest D-zone building'),
    ('B1', 'Tòa nhà B1 (SoICT)', 'Building B1 (SoICT)', 'B1棟（情報通信技術学部）', 'SOUTHWEST', FALSE,
     -34.0, 34.0, 16.0, 12.0, 10, 10.0, 'PODIUM_TOWER',
     '17 Ta Quang Buu, School of Information and Communication Technology');

-- 2. 5 HUST Academic Shifts + Self-Study Window
INSERT INTO class_shifts (code, name_vi, name_en, name_ja, start_time, end_time, sort_order) VALUES
    ('CA_1', 'Ca 1 (Tiết 1–3)', 'Shift 1 (Periods 1–3)', '1限シフト（1〜3時限）', '06:45:00', '09:15:00', 1),
    ('CA_2', 'Ca 2 (Tiết 4–6)', 'Shift 2 (Periods 4–6)', '2限シフト（4〜6時限）', '09:20:00', '11:50:00', 2),
    ('CA_3', 'Ca 3 (Tiết 7–9)', 'Shift 3 (Periods 7–9)', '3限シフト（7〜9時限）', '12:30:00', '15:00:00', 3),
    ('CA_4', 'Ca 4 (Tiết 10–12)', 'Shift 4 (Periods 10–12)', '4限シフト（10〜12時限）', '15:05:00', '17:35:00', 4),
    ('SELF_STUDY', 'Giờ tự học', 'Self-Study Window', '自習時間帯', '17:45:00', '21:30:00', 5);

-- 3. 17 Authentic HUST Rooms Covering All 4 Room Profiles
INSERT INTO rooms (
    building_id, code, name_vi, name_en, name_ja, floor_number,
    room_profile, capacity_seats, layout_width, layout_height, noise_level, has_near_window
)
SELECT b.id, r.code, r.name_vi, r.name_en, r.name_ja, r.floor_number,
       r.room_profile, r.capacity_seats, r.layout_width, r.layout_height, r.noise_level, r.has_near_window
FROM (
    VALUES
        ('D9', 'D9-201', 'Phòng D9-201', 'Room D9-201', 'D9-201講義室', 2, 'CLASSROOM_COMPACT', 60, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-302', 'Phòng D9-302', 'Room D9-302', 'D9-302講義室', 3, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-306', 'Giảng đường D9-306', 'Hall D9-306', 'D9-306大講義室', 3, 'LECTURE_TIERED', 144, 4.0, 6.0, 'MODERATE', TRUE),
        ('D9', 'D9-401', 'Giảng đường D9-401', 'Hall D9-401', 'D9-401階段講義室', 4, 'LECTURE_TIERED', 224, 4.0, 7.0, 'MODERATE', TRUE),
        ('D9', 'D9-501', 'Giảng đường D9-501', 'Hall D9-501', 'D9-501階段講義室', 5, 'LECTURE_TIERED', 224, 4.0, 7.0, 'MODERATE', TRUE),
        ('D4', 'D4-201', 'Phòng D4-201', 'Room D4-201', 'D4-201教室', 2, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-302', 'Phòng D4-302', 'Room D4-302', 'D4-302教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-402', 'Phòng D4-402', 'Room D4-402', 'D4-402教室', 4, 'CLASSROOM_COMPACT', 48, 3.0, 4.0, 'QUIET', TRUE),
        ('TC', 'TC-204', 'Giảng đường TC-204', 'Hall TC-204', 'TC-204講義室', 2, 'LECTURE_TIERED', 156, 3.0, 6.0, 'MODERATE', TRUE),
        ('TC', 'TC-301', 'Giảng đường TC-301', 'Hall TC-301', 'TC-301講義室', 3, 'LECTURE_TIERED', 120, 4.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-402', 'Phòng TC-402', 'Room TC-402', 'TC-402教室', 4, 'CLASSROOM_COMPACT', 64, 3.0, 5.0, 'MODERATE', TRUE),
        ('TQB', 'TQB-301', 'Phòng tự học TQB P.301', 'TQB Self-Study P.301', 'TQB自習室 P.301', 3, 'LIBRARY_STUDY', 48, 4.0, 4.0, 'QUIET', TRUE),
        ('TQB', 'TQB-302', 'Phòng tự học TQB P.302', 'TQB Self-Study P.302', 'TQB自習室 P.302', 3, 'LIBRARY_STUDY', 48, 4.0, 4.0, 'QUIET', TRUE),
        ('TQB', 'TQB-303', 'Phòng tự học TQB P.303', 'TQB Self-Study P.303', 'TQB自習室 P.303', 3, 'LIBRARY_STUDY', 48, 4.0, 4.0, 'QUIET', TRUE),
        ('TQB', 'TQB-401', 'Phòng tự học TQB P.401', 'TQB Self-Study P.401', 'TQB自習室 P.401', 4, 'LIBRARY_STUDY', 56, 4.0, 4.0, 'QUIET', TRUE),
        ('TQB', 'TQB-402', 'Phòng đọc mở TQB P.402', 'TQB Open Reading P.402', 'TQB閲覧室 P.402', 4, 'LIBRARY_STUDY', 48, 4.0, 4.0, 'QUIET', TRUE),
        ('TQB', 'TQB-501', 'Phòng học nhóm TQB P.501', 'TQB Group Study P.501', 'TQBグループ学習室 P.501', 5, 'LIBRARY_GROUP', 36, 4.0, 3.0, 'COLLABORATIVE', TRUE)
) AS r(building_code, code, name_vi, name_en, name_ja, floor_number, room_profile, capacity_seats, layout_width, layout_height, noise_level, has_near_window)
JOIN buildings b ON b.code = r.building_code;

-- 4. 299 Desks across all 17 rooms (all CENTER_NO_OUTLET desks have extension_cord_recommended = TRUE)
-- D9-306: 4x6 = 24 desks
INSERT INTO desks (room_id, desk_code, grid_x, grid_y, elevation_level, zone, has_outlet, status, total_ports, free_ports, extension_cord_recommended, last_verified_at)
SELECT rm.id,
       CHR(64 + c) || r::TEXT,
       c::DOUBLE PRECISION,
       r::DOUBLE PRECISION,
       0.0,
       CASE WHEN c = 1 THEN 'WALL_OUTLET' ELSE 'CENTER_NO_OUTLET' END,
       (c = 1),
       CASE WHEN c = 1 THEN 'AVAILABLE' ELSE 'NO_OUTLET' END,
       CASE WHEN c = 1 THEN 2 ELSE 0 END,
       CASE WHEN c = 1 THEN 2 ELSE 0 END,
       ((c = 1 AND r >= 4) OR c > 1),
       CASE WHEN c = 1 THEN NOW() ELSE NULL END
FROM rooms rm
CROSS JOIN generate_series(1, 4) AS c
CROSS JOIN generate_series(1, 6) AS r
WHERE rm.code = 'D9-306';

-- D9-401: 4x7 = 28 tiered desks
INSERT INTO desks (room_id, desk_code, grid_x, grid_y, elevation_level, zone, has_outlet, status, total_ports, free_ports, extension_cord_recommended, last_verified_at)
SELECT rm.id,
       CHR(64 + c) || r::TEXT,
       c::DOUBLE PRECISION,
       r::DOUBLE PRECISION,
       (r - 1) * 0.08,
       CASE
           WHEN c = 1 THEN 'WALL_OUTLET'
           WHEN c = 4 THEN 'WINDOW_OUTLET'
           ELSE 'CENTER_NO_OUTLET'
       END,
       (c IN (1, 4)),
       CASE WHEN c IN (1, 4) THEN 'AVAILABLE' ELSE 'NO_OUTLET' END,
       CASE WHEN c IN (1, 4) THEN 2 ELSE 0 END,
       CASE WHEN c IN (1, 4) THEN 2 ELSE 0 END,
       ((c IN (1, 4) AND r >= 5) OR c IN (2, 3)),
       CASE WHEN c IN (1, 4) THEN NOW() ELSE NULL END
FROM rooms rm
CROSS JOIN generate_series(1, 4) AS c
CROSS JOIN generate_series(1, 7) AS r
WHERE rm.code = 'D9-401';

-- D9-501: 4x7 = 28 tiered desks; D7 MAINTENANCE (2 ports, 0 free), A2 IN_USE (1 port, 0 free)
INSERT INTO desks (room_id, desk_code, grid_x, grid_y, elevation_level, zone, has_outlet, status, total_ports, free_ports, extension_cord_recommended, last_verified_at)
SELECT rm.id,
       CHR(64 + c) || r::TEXT,
       c::DOUBLE PRECISION,
       r::DOUBLE PRECISION,
       (r - 1) * 0.08,
       CASE
           WHEN c = 1 THEN 'WALL_OUTLET'
           WHEN c = 4 THEN 'WINDOW_OUTLET'
           ELSE 'CENTER_NO_OUTLET'
       END,
       (c IN (1, 4)),
       CASE
           WHEN c = 4 AND r = 7 THEN 'MAINTENANCE'
           WHEN c = 1 AND r = 2 THEN 'IN_USE'
           WHEN c IN (1, 4) THEN 'AVAILABLE'
           ELSE 'NO_OUTLET'
       END,
       CASE
           WHEN c = 1 AND r = 2 THEN 1
           WHEN c IN (1, 4) THEN 2
           ELSE 0
       END,
       CASE
           WHEN c = 4 AND r = 7 THEN 0
           WHEN c = 1 AND r = 2 THEN 0
           WHEN c IN (1, 4) THEN 2
           ELSE 0
       END,
       ((c IN (1, 4) AND r >= 5) OR c IN (2, 3)),
       CASE WHEN c IN (1, 4) THEN NOW() ELSE NULL END
FROM rooms rm
CROSS JOIN generate_series(1, 4) AS c
CROSS JOIN generate_series(1, 7) AS r
WHERE rm.code = 'D9-501';

-- D9-302: 3x5 = 15 compact desks
INSERT INTO desks (room_id, desk_code, grid_x, grid_y, elevation_level, zone, has_outlet, status, total_ports, free_ports, extension_cord_recommended, last_verified_at)
SELECT rm.id,
       CHR(64 + c) || r::TEXT,
       c::DOUBLE PRECISION,
       r::DOUBLE PRECISION,
       0.0,
       CASE
           WHEN c = 1 AND r = 1 THEN 'WALL_OUTLET'
           WHEN (c = 3 AND r <= 3) OR (c = 2 AND r = 1) THEN 'WINDOW_OUTLET'
           ELSE 'CENTER_NO_OUTLET'
       END,
       ((c = 1 AND r = 1) OR (c = 3 AND r <= 3) OR (c = 2 AND r = 1)),
       CASE
           WHEN (c = 1 AND r = 1) OR (c = 3 AND r <= 3) OR (c = 2 AND r = 1) THEN 'AVAILABLE'
           ELSE 'NO_OUTLET'
       END,
       CASE
           WHEN (c = 1 AND r = 1) OR (c = 3 AND r <= 3) OR (c = 2 AND r = 1) THEN 2
           ELSE 0
       END,
       CASE
           WHEN (c = 1 AND r = 1) OR (c = 3 AND r <= 3) OR (c = 2 AND r = 1) THEN 2
           ELSE 0
       END,
       ((c = 3 AND r = 3) OR NOT ((c = 1 AND r = 1) OR (c = 3 AND r <= 3) OR (c = 2 AND r = 1))),
       CASE WHEN (c = 1 AND r = 1) OR (c = 3 AND r <= 3) OR (c = 2 AND r = 1) THEN NOW() ELSE NULL END
FROM rooms rm
CROSS JOIN generate_series(1, 3) AS c
CROSS JOIN generate_series(1, 5) AS r
WHERE rm.code = 'D9-302';

-- D9-201: 3x5 = 15 compact desks
INSERT INTO desks (room_id, desk_code, grid_x, grid_y, elevation_level, zone, has_outlet, status, total_ports, free_ports, extension_cord_recommended, last_verified_at)
SELECT rm.id,
       CHR(64 + c) || r::TEXT,
       c::DOUBLE PRECISION,
       r::DOUBLE PRECISION,
       0.0,
       CASE
           WHEN c = 1 THEN 'WALL_OUTLET'
           WHEN c = 3 AND r <= 3 THEN 'WINDOW_OUTLET'
           ELSE 'CENTER_NO_OUTLET'
       END,
       (c = 1 OR (c = 3 AND r <= 3)),
       CASE WHEN c = 1 OR (c = 3 AND r <= 3) THEN 'AVAILABLE' ELSE 'NO_OUTLET' END,
       CASE WHEN c = 1 OR (c = 3 AND r <= 3) THEN 2 ELSE 0 END,
       CASE WHEN c = 1 OR (c = 3 AND r <= 3) THEN 2 ELSE 0 END,
       ((c = 1 AND r >= 4) OR NOT (c = 1 OR (c = 3 AND r <= 3))),
       CASE WHEN c = 1 OR (c = 3 AND r <= 3) THEN NOW() ELSE NULL END
FROM rooms rm
CROSS JOIN generate_series(1, 3) AS c
CROSS JOIN generate_series(1, 5) AS r
WHERE rm.code = 'D9-201';

-- D4-201: 2x5 = 10 compact desks
INSERT INTO desks (room_id, desk_code, grid_x, grid_y, elevation_level, zone, has_outlet, status, total_ports, free_ports, extension_cord_recommended, last_verified_at)
SELECT rm.id,
       CHR(64 + c) || r::TEXT,
       c::DOUBLE PRECISION,
       r::DOUBLE PRECISION,
       0.0,
       CASE
           WHEN c = 1 THEN 'WALL_OUTLET'
           WHEN c = 2 AND r IN (1, 2) THEN 'WINDOW_OUTLET'
           ELSE 'CENTER_NO_OUTLET'
       END,
       (c = 1 OR (c = 2 AND r IN (1, 2))),
       CASE WHEN c = 1 OR (c = 2 AND r IN (1, 2)) THEN 'AVAILABLE' ELSE 'NO_OUTLET' END,
       CASE WHEN c = 1 OR (c = 2 AND r IN (1, 2)) THEN 2 ELSE 0 END,
       CASE WHEN c = 1 OR (c = 2 AND r IN (1, 2)) THEN 2 ELSE 0 END,
       ((c = 1 AND r >= 4) OR NOT (c = 1 OR (c = 2 AND r IN (1, 2)))),
       CASE WHEN c = 1 OR (c = 2 AND r IN (1, 2)) THEN NOW() ELSE NULL END
FROM rooms rm
CROSS JOIN generate_series(1, 2) AS c
CROSS JOIN generate_series(1, 5) AS r
WHERE rm.code = 'D4-201';

-- D4-302: 2x5 = 10 compact desks
INSERT INTO desks (room_id, desk_code, grid_x, grid_y, elevation_level, zone, has_outlet, status, total_ports, free_ports, extension_cord_recommended, last_verified_at)
SELECT rm.id,
       CHR(64 + c) || r::TEXT,
       c::DOUBLE PRECISION,
       r::DOUBLE PRECISION,
       0.0,
       CASE
           WHEN c = 1 AND r = 1 THEN 'WALL_OUTLET'
           WHEN c = 2 AND r IN (1, 2) THEN 'WINDOW_OUTLET'
           ELSE 'CENTER_NO_OUTLET'
       END,
       ((c = 1 AND r = 1) OR (c = 2 AND r IN (1, 2))),
       CASE
           WHEN (c = 1 AND r = 1) OR (c = 2 AND r IN (1, 2)) THEN 'AVAILABLE'
           ELSE 'NO_OUTLET'
       END,
       CASE WHEN (c = 1 AND r = 1) OR (c = 2 AND r IN (1, 2)) THEN 2 ELSE 0 END,
       CASE WHEN (c = 1 AND r = 1) OR (c = 2 AND r IN (1, 2)) THEN 2 ELSE 0 END,
       ((c = 2 AND r = 2) OR NOT ((c = 1 AND r = 1) OR (c = 2 AND r IN (1, 2)))),
       CASE WHEN (c = 1 AND r = 1) OR (c = 2 AND r IN (1, 2)) THEN NOW() ELSE NULL END
FROM rooms rm
CROSS JOIN generate_series(1, 2) AS c
CROSS JOIN generate_series(1, 5) AS r
WHERE rm.code = 'D4-302';

-- D4-402: 3x4 = 12 compact desks
INSERT INTO desks (room_id, desk_code, grid_x, grid_y, elevation_level, zone, has_outlet, status, total_ports, free_ports, extension_cord_recommended, last_verified_at)
SELECT rm.id,
       CHR(64 + c) || r::TEXT,
       c::DOUBLE PRECISION,
       r::DOUBLE PRECISION,
       0.0,
       CASE
           WHEN c = 1 THEN 'WALL_OUTLET'
           WHEN c = 3 THEN 'WINDOW_OUTLET'
           ELSE 'CENTER_NO_OUTLET'
       END,
       (c IN (1, 3)),
       CASE WHEN c IN (1, 3) THEN 'AVAILABLE' ELSE 'NO_OUTLET' END,
       CASE WHEN c IN (1, 3) THEN 2 ELSE 0 END,
       CASE WHEN c IN (1, 3) THEN 2 ELSE 0 END,
       ((c IN (1, 3) AND r = 4) OR c = 2),
       CASE WHEN c IN (1, 3) THEN NOW() ELSE NULL END
FROM rooms rm
CROSS JOIN generate_series(1, 3) AS c
CROSS JOIN generate_series(1, 4) AS r
WHERE rm.code = 'D4-402';

-- TC-204: 3x6 = 18 desks
INSERT INTO desks (room_id, desk_code, grid_x, grid_y, elevation_level, zone, has_outlet, status, total_ports, free_ports, extension_cord_recommended, last_verified_at)
SELECT rm.id,
       CHR(64 + c) || r::TEXT,
       c::DOUBLE PRECISION,
       r::DOUBLE PRECISION,
       0.0,
       CASE WHEN c = 3 AND r IN (1, 3, 5) THEN 'WINDOW_OUTLET' ELSE 'CENTER_NO_OUTLET' END,
       (c = 3 AND r IN (1, 3, 5)),
       CASE WHEN c = 3 AND r IN (1, 3, 5) THEN 'AVAILABLE' ELSE 'NO_OUTLET' END,
       CASE WHEN c = 3 AND r IN (1, 3, 5) THEN 2 ELSE 0 END,
       CASE WHEN c = 3 AND r IN (1, 3, 5) THEN 2 ELSE 0 END,
       ((c = 3 AND r = 5) OR NOT (c = 3 AND r IN (1, 3, 5))),
       CASE WHEN c = 3 AND r IN (1, 3, 5) THEN NOW() ELSE NULL END
FROM rooms rm
CROSS JOIN generate_series(1, 3) AS c
CROSS JOIN generate_series(1, 6) AS r
WHERE rm.code = 'TC-204';

-- TC-301: 4x5 = 20 tiered desks
INSERT INTO desks (room_id, desk_code, grid_x, grid_y, elevation_level, zone, has_outlet, status, total_ports, free_ports, extension_cord_recommended, last_verified_at)
SELECT rm.id,
       CHR(64 + c) || r::TEXT,
       c::DOUBLE PRECISION,
       r::DOUBLE PRECISION,
       (r - 1) * 0.08,
       CASE
           WHEN c = 1 THEN 'WALL_OUTLET'
           WHEN c = 4 THEN 'WINDOW_OUTLET'
           ELSE 'CENTER_NO_OUTLET'
       END,
       (c IN (1, 4)),
       CASE WHEN c IN (1, 4) THEN 'AVAILABLE' ELSE 'NO_OUTLET' END,
       CASE WHEN c IN (1, 4) THEN 2 ELSE 0 END,
       CASE WHEN c IN (1, 4) THEN 2 ELSE 0 END,
       ((c IN (1, 4) AND r >= 4) OR c IN (2, 3)),
       CASE WHEN c IN (1, 4) THEN NOW() ELSE NULL END
FROM rooms rm
CROSS JOIN generate_series(1, 4) AS c
CROSS JOIN generate_series(1, 5) AS r
WHERE rm.code = 'TC-301';

-- TC-402: 3x5 = 15 compact desks
INSERT INTO desks (room_id, desk_code, grid_x, grid_y, elevation_level, zone, has_outlet, status, total_ports, free_ports, extension_cord_recommended, last_verified_at)
SELECT rm.id,
       CHR(64 + c) || r::TEXT,
       c::DOUBLE PRECISION,
       r::DOUBLE PRECISION,
       0.0,
       CASE
           WHEN c = 1 THEN 'WALL_OUTLET'
           WHEN c = 3 AND r IN (1, 3, 5) THEN 'WINDOW_OUTLET'
           ELSE 'CENTER_NO_OUTLET'
       END,
       (c = 1 OR (c = 3 AND r IN (1, 3, 5))),
       CASE WHEN c = 1 OR (c = 3 AND r IN (1, 3, 5)) THEN 'AVAILABLE' ELSE 'NO_OUTLET' END,
       CASE WHEN c = 1 OR (c = 3 AND r IN (1, 3, 5)) THEN 2 ELSE 0 END,
       CASE WHEN c = 1 OR (c = 3 AND r IN (1, 3, 5)) THEN 2 ELSE 0 END,
       ((c = 3 AND r = 5) OR NOT (c = 1 OR (c = 3 AND r IN (1, 3, 5)))),
       CASE WHEN c = 1 OR (c = 3 AND r IN (1, 3, 5)) THEN NOW() ELSE NULL END
FROM rooms rm
CROSS JOIN generate_series(1, 3) AS c
CROSS JOIN generate_series(1, 5) AS r
WHERE rm.code = 'TC-402';

-- TQB-301, TQB-302, TQB-303, TQB-402: 4x4 = 16 library study desks each (64 total)
INSERT INTO desks (room_id, desk_code, grid_x, grid_y, elevation_level, zone, has_outlet, status, total_ports, free_ports, extension_cord_recommended, last_verified_at)
SELECT rm.id,
       CHR(64 + c) || r::TEXT,
       c::DOUBLE PRECISION,
       r::DOUBLE PRECISION,
       0.0,
       CASE
           WHEN c = 1 THEN 'WALL_OUTLET'
           WHEN c = 4 THEN 'WINDOW_OUTLET'
           ELSE 'CENTER_NO_OUTLET'
       END,
       (c IN (1, 4)),
       CASE WHEN c IN (1, 4) THEN 'AVAILABLE' ELSE 'NO_OUTLET' END,
       CASE
           WHEN c = 1 THEN 2
           WHEN c = 4 THEN 3
           ELSE 0
       END,
       CASE
           WHEN c = 1 THEN 2
           WHEN c = 4 THEN 3
           ELSE 0
       END,
       (c IN (2, 3)),
       CASE WHEN c IN (1, 4) THEN NOW() ELSE NULL END
FROM rooms rm
CROSS JOIN generate_series(1, 4) AS c
CROSS JOIN generate_series(1, 4) AS r
WHERE rm.code IN ('TQB-301', 'TQB-302', 'TQB-303', 'TQB-402');

-- TQB-401: 4x4 = 16 library study desks; peak occupancy leaving only D4 AVAILABLE
INSERT INTO desks (room_id, desk_code, grid_x, grid_y, elevation_level, zone, has_outlet, status, total_ports, free_ports, extension_cord_recommended, last_verified_at)
SELECT rm.id,
       CHR(64 + c) || r::TEXT,
       c::DOUBLE PRECISION,
       r::DOUBLE PRECISION,
       0.0,
       CASE
           WHEN c = 1 THEN 'WALL_OUTLET'
           WHEN c = 4 THEN 'WINDOW_OUTLET'
           ELSE 'CENTER_NO_OUTLET'
       END,
       (c IN (1, 4)),
       CASE
           WHEN c = 4 AND r = 4 THEN 'AVAILABLE'
           WHEN c IN (1, 4) THEN 'IN_USE'
           ELSE 'NO_OUTLET'
       END,
       CASE WHEN c IN (1, 4) THEN 2 ELSE 0 END,
       CASE WHEN c = 4 AND r = 4 THEN 2 ELSE 0 END,
       (c IN (2, 3)),
       CASE WHEN c IN (1, 4) THEN NOW() ELSE NULL END
FROM rooms rm
CROSS JOIN generate_series(1, 4) AS c
CROSS JOIN generate_series(1, 4) AS r
WHERE rm.code = 'TQB-401';

-- TQB-501: 4x3 = 12 group study clusters; Col 1 (4 ports), Col 4 (3 ports)
INSERT INTO desks (room_id, desk_code, grid_x, grid_y, elevation_level, zone, has_outlet, status, total_ports, free_ports, extension_cord_recommended, last_verified_at)
SELECT rm.id,
       CHR(64 + c) || r::TEXT,
       c::DOUBLE PRECISION,
       r::DOUBLE PRECISION,
       0.0,
       CASE
           WHEN c = 1 THEN 'WALL_OUTLET'
           WHEN c = 4 THEN 'WINDOW_OUTLET'
           ELSE 'CENTER_NO_OUTLET'
       END,
       (c IN (1, 4)),
       CASE WHEN c IN (1, 4) THEN 'AVAILABLE' ELSE 'NO_OUTLET' END,
       CASE
           WHEN c = 1 THEN 4
           WHEN c = 4 THEN 3
           ELSE 0
       END,
       CASE
           WHEN c = 1 THEN 4
           WHEN c = 4 THEN 3
           ELSE 0
       END,
       (c IN (2, 3)),
       CASE WHEN c IN (1, 4) THEN NOW() ELSE NULL END
FROM rooms rm
CROSS JOIN generate_series(1, 4) AS c
CROSS JOIN generate_series(1, 3) AS r
WHERE rm.code = 'TQB-501';

-- 5. Outlet Ports (100% consistent by construction with desks.total_ports & desks.free_ports across all 17 rooms)
INSERT INTO outlet_ports (desk_id, port_index, outlet_type, status)
SELECT d.id,
       idx,
       CASE
           WHEN r.room_profile IN ('LIBRARY_STUDY', 'LIBRARY_GROUP') AND idx >= 2 THEN 'USB_C'
           WHEN d.zone = 'WINDOW_OUTLET' AND idx = 2 THEN 'THREE_PIN'
           WHEN r.room_profile = 'LIBRARY_GROUP' AND idx = 1 THEN 'THREE_PIN'
           ELSE 'TWO_PIN'
       END,
       CASE
           WHEN d.status = 'MAINTENANCE' THEN 'MAINTENANCE'
           WHEN idx <= d.free_ports THEN 'AVAILABLE'
           ELSE 'IN_USE'
       END
FROM desks d
JOIN rooms r ON r.id = d.room_id
CROSS JOIN LATERAL generate_series(1, d.total_ports) AS idx
WHERE d.has_outlet = TRUE AND d.total_ports > 0;

-- 6. Sample active demo desk session on D9-501 A2 (non-colliding demo MSSV 20219999)
INSERT INTO desk_sessions (desk_id, student_code, shift_id, port_count, status, checked_in_at, auto_reset_at)
SELECT d.id, '20219999', s.id, 1, 'ACTIVE', NOW(), NOW() + INTERVAL '150 minutes'
FROM desks d
JOIN rooms r ON r.id = d.room_id
JOIN class_shifts s ON s.code = 'CA_1'
WHERE r.code = 'D9-501' AND d.desk_code = 'A2';

-- 7. 5 100W Power Bank & Extension Cord Lending Counters (TQB-T4 starts at 0/10 available)
INSERT INTO lending_counters (
    code, building_id, floor_number,
    location_note_vi, location_note_en, location_note_ja,
    available_batteries, total_batteries,
    available_extension_cords, total_extension_cords,
    wattage, ports_spec, cables_included, round_pin_adapter_available, gaming_180w_advisory
)
SELECT c.code, b.id, c.floor_number,
       c.loc_vi, c.loc_en, c.loc_ja,
       c.avail_bat, c.total_bat, c.avail_cord, c.total_cord,
       100, '2x USB-C PD + 1x USB-A',
       'Built-in 100W USB-C cable + round-pin DC adapters',
       TRUE,
       '100W PD slows battery drain on 180W gaming laptops under heavy IDE/simulation load rather than charging to 100%.'
FROM (
    VALUES
        ('D9-T1', 'D9', 1, 'Sảnh tầng 1 Tòa D9, gần cầu thang chính', 'D9 1F Lobby near main stairs', 'D9棟1階ロビー主階段付近', 6, 10, 5, 8),
        ('TC-T1', 'TC', 1, 'Sảnh tầng 1 Nhà TC (94A Lê Thanh Nghị)', 'TC 1F Lobby (94A Le Thanh Nghi)', 'TC棟1階ロビー（レタインギ94A）', 5, 8, 4, 6),
        ('D4-T1', 'D4', 1, 'Sảnh tầng 1 Tòa D4, lối vào sân D4-D6-D8', 'D4 1F Lobby facing D4-D6-D8 court', 'D4棟1階ロビー中庭側入口', 4, 8, 4, 6),
        ('TQB-T3', 'TQB', 3, 'Bàn trực tầng 3 Thư viện TQB, trước P.301', 'TQB Library 3F Desk outside P.301', 'TQB図書館3階カウンター（P.301前）', 7, 10, 5, 8),
        ('TQB-T4', 'TQB', 4, 'Bàn trực tầng 4 Thư viện TQB, trước P.401', 'TQB Library 4F Desk outside P.401', 'TQB図書館4階カウンター（P.401前）', 0, 10, 3, 8)
) AS c(code, building_code, floor_number, loc_vi, loc_en, loc_ja, avail_bat, total_bat, avail_cord, total_cord)
JOIN buildings b ON b.code = c.building_code;

-- 8. 46 Battery Units (AVAILABLE units at 100% charge; TQB-T4-01/02 CHARGING 65%; TC-T1-07 & D4-T1-07 LOANED 64%)
INSERT INTO battery_units (counter_id, serial_code, charge_percent, status)
SELECT lc.id,
       'PL-' || lc.code || '-' || LPAD(seq::TEXT, 2, '0'),
       CASE
           WHEN seq <= lc.available_batteries THEN 100
           WHEN lc.code = 'TQB-T4' AND seq IN (1, 2) THEN 65
           WHEN lc.code = 'TQB-T4' AND seq = lc.total_batteries THEN 20
           ELSE 45 + ((seq * 7) % 30)
       END,
       CASE
           WHEN seq <= lc.available_batteries THEN 'AVAILABLE'
           WHEN (lc.code = 'TC-T1' AND seq = 7) OR (lc.code = 'D4-T1' AND seq = 7) THEN 'LOANED'
           WHEN lc.code = 'TQB-T4' AND seq = lc.total_batteries THEN 'MAINTENANCE'
           ELSE 'CHARGING'
       END
FROM lending_counters lc
CROSS JOIN LATERAL generate_series(1, lc.total_batteries) AS seq;

-- 9. Legacy Staff User Compatibility Row (runtime password hashed by StaffBootstrapInitializer)
INSERT INTO staff_users (username, password_hash, role, counter_id, active)
SELECT 'counter_staff',
       '!BOOTSTRAP_PENDING!',
       'ROLE_STAFF',
       lc.id,
       TRUE
FROM lending_counters lc
WHERE lc.code = 'D9-T1';

-- 10. 13 Unified App Users (zero hardcoded BCrypt hashes; StaffBootstrapInitializer sets runtime hashes)
INSERT INTO app_users (
    username, password_hash, role, display_name, student_code, email, assigned_counter_id,
    enabled, auth_provider, must_set_password, token_version
) VALUES
    ('counter_staff', '!BOOTSTRAP_PENDING!', 'ROLE_STAFF', 'Counter Staff D9-T1', NULL,
     'counter.staff@hustpower.edu.vn', (SELECT id FROM lending_counters WHERE code = 'D9-T1'),
     TRUE, 'LOCAL', FALSE, 1),
    ('staff_d9', '!BOOTSTRAP_PENDING!', 'ROLE_STAFF', 'Staff Counter D9-T1', NULL,
     'staff.d9@hustpower.edu.vn', (SELECT id FROM lending_counters WHERE code = 'D9-T1'),
     TRUE, 'LOCAL', FALSE, 1),
    ('staff_tc', '!BOOTSTRAP_PENDING!', 'ROLE_STAFF', 'Staff Counter TC-T1', NULL,
     'staff.tc@hustpower.edu.vn', (SELECT id FROM lending_counters WHERE code = 'TC-T1'),
     TRUE, 'LOCAL', FALSE, 1),
    ('staff_d4', '!BOOTSTRAP_PENDING!', 'ROLE_STAFF', 'Staff Counter D4-T1', NULL,
     'staff.d4@hustpower.edu.vn', (SELECT id FROM lending_counters WHERE code = 'D4-T1'),
     TRUE, 'LOCAL', FALSE, 1),
    ('staff_tqb3', '!BOOTSTRAP_PENDING!', 'ROLE_STAFF', 'Staff Counter TQB-T3', NULL,
     'staff.tqb3@hustpower.edu.vn', (SELECT id FROM lending_counters WHERE code = 'TQB-T3'),
     TRUE, 'LOCAL', FALSE, 1),
    ('staff_tqb4', '!BOOTSTRAP_PENDING!', 'ROLE_STAFF', 'Staff Counter TQB-T4', NULL,
     'staff.tqb4@hustpower.edu.vn', (SELECT id FROM lending_counters WHERE code = 'TQB-T4'),
     TRUE, 'LOCAL', FALSE, 1),
    ('admin_hust', '!BOOTSTRAP_PENDING!', 'ROLE_ADMIN', 'Hust Power Admin', NULL,
     'admin@hustpower.edu.vn', NULL,
     TRUE, 'LOCAL', FALSE, 1),
    ('20235768', '!BOOTSTRAP_PENDING!', 'ROLE_STUDENT', 'Nguyen Minh Anh', '20235768',
     'anh.nm235768@sis.hust.edu.vn', NULL,
     TRUE, 'LOCAL', FALSE, 1),
    ('20225678', '!BOOTSTRAP_PENDING!', 'ROLE_STUDENT', 'Tran Quang Huy', '20225678',
     'huy.tq225678@sis.hust.edu.vn', NULL,
     TRUE, 'LOCAL', FALSE, 1),
    ('20219999', '!BOOTSTRAP_PENDING!', 'ROLE_STUDENT', 'Le Hoang Nam', '20219999',
     'nam.lh219999@sis.hust.edu.vn', NULL,
     TRUE, 'LOCAL', FALSE, 1),
    ('20235769', '!BOOTSTRAP_PENDING!', 'ROLE_STUDENT', 'Pham Thu Trang', '20235769',
     'trang.pt235769@sis.hust.edu.vn', NULL,
     TRUE, 'LOCAL', FALSE, 1),
    ('20215432', '!BOOTSTRAP_PENDING!', 'ROLE_STUDENT', 'Do Duc Minh', '20215432',
     'minh.dd215432@sis.hust.edu.vn', NULL,
     TRUE, 'LOCAL', FALSE, 1),
    ('20245123', '!BOOTSTRAP_PENDING!', 'ROLE_STUDENT', 'Vu Khanh Linh', '20245123',
     'linh.vk245123@sis.hust.edu.vn', NULL,
     TRUE, 'LOCAL', FALSE, 1);

-- 11. 3 Historical Power Holds
INSERT INTO power_holds (
    counter_id, student_code, pickup_code, qr_payload, need_extension_cord,
    laptop_battery_percent, status, held_at, expires_at
)
SELECT lc.id, h.student_code, h.pickup_code, h.qr_payload, h.need_cord,
       h.laptop_pct, h.status, h.held_at, h.expires_at
FROM (
    VALUES
        ('D9-T1', '20235768', 'PL-SEED-1001', 'powerlink://hold/PL-SEED-1001/20235768', TRUE, 18,
         'CONVERTED', NOW() - INTERVAL '26 hours', NOW() - INTERVAL '25 hours 55 minutes'),
        ('TQB-T3', '20225678', 'PL-SEED-1002', 'powerlink://hold/PL-SEED-1002/20225678', FALSE, 24,
         'EXPIRED', NOW() - INTERVAL '3 days', NOW() - INTERVAL '2 days 23 hours 55 minutes'),
        ('D4-T1', '20235769', 'PL-SEED-1003', 'powerlink://hold/PL-SEED-1003/20235769', FALSE, 30,
         'CANCELLED', NOW() - INTERVAL '12 hours', NOW() - INTERVAL '11 hours 55 minutes')
) AS h(counter_code, student_code, pickup_code, qr_payload, need_cord, laptop_pct, status, held_at, expires_at)
JOIN lending_counters lc ON lc.code = h.counter_code;

-- 12. 4 Power Loans (2 RETURNED, 1 ACTIVE, 1 OVERDUE)
INSERT INTO power_loans (
    counter_id, battery_unit_id, hold_id, student_code, has_extension_cord,
    status, checked_out_at, due_at, returned_at, extension_count, max_extensions, condition_note
)
SELECT lc.id,
       bu.id,
       ph.id,
       '20235768',
       TRUE,
       'RETURNED',
       NOW() - INTERVAL '26 hours',
       NOW() - INTERVAL '24 hours',
       NOW() - INTERVAL '24 hours 15 minutes',
       0,
       2,
       'Returned with 100W USB-C cable intact'
FROM lending_counters lc
JOIN battery_units bu ON bu.serial_code = 'PL-D9-T1-01'
LEFT JOIN power_holds ph ON ph.pickup_code = 'PL-SEED-1001'
WHERE lc.code = 'D9-T1';

INSERT INTO power_loans (
    counter_id, battery_unit_id, hold_id, student_code, has_extension_cord,
    status, checked_out_at, due_at, returned_at, extension_count, max_extensions, condition_note
)
SELECT lc.id,
       bu.id,
       NULL,
       '20225678',
       FALSE,
       'RETURNED',
       NOW() - INTERVAL '49 hours',
       NOW() - INTERVAL '47 hours',
       NOW() - INTERVAL '47 hours 20 minutes',
       1,
       2,
       'Normal return at TQB-T3'
FROM lending_counters lc
JOIN battery_units bu ON bu.serial_code = 'PL-TQB-T3-01'
WHERE lc.code = 'TQB-T3';

INSERT INTO power_loans (
    counter_id, battery_unit_id, hold_id, student_code, has_extension_cord,
    status, checked_out_at, due_at, returned_at, extension_count, max_extensions, condition_note
)
SELECT lc.id,
       bu.id,
       NULL,
       '20215432',
       FALSE,
       'ACTIVE',
       NOW() - INTERVAL '20 minutes',
       NOW() + INTERVAL '24 hours',
       NULL,
       0,
       2,
       NULL
FROM lending_counters lc
JOIN battery_units bu ON bu.serial_code = 'PL-TC-T1-07'
WHERE lc.code = 'TC-T1';

INSERT INTO power_loans (
    counter_id, battery_unit_id, hold_id, student_code, has_extension_cord,
    status, checked_out_at, due_at, returned_at, extension_count, max_extensions, condition_note
)
SELECT lc.id,
       bu.id,
       NULL,
       '20245123',
       TRUE,
       'OVERDUE',
       NOW() - INTERVAL '3 hours',
       NOW() - INTERVAL '45 minutes',
       NULL,
       1,
       2,
       NULL
FROM lending_counters lc
JOIN battery_units bu ON bu.serial_code = 'PL-D4-T1-07'
WHERE lc.code = 'D4-T1';

-- 13. 4 Desk Reports (2 OPEN, 1 RESOLVED, 1 DISMISSED)
INSERT INTO desk_reports (desk_id, student_code, reported_status, note, created_at, status)
SELECT d.id,
       '20235768',
       'MAINTENANCE',
       'Right-side 2-pin socket housing loose on desk D7',
       NOW() - INTERVAL '45 minutes',
       'OPEN'
FROM desks d
JOIN rooms r ON r.id = d.room_id
WHERE r.code = 'D9-501' AND d.desk_code = 'D7';

INSERT INTO desk_reports (desk_id, student_code, reported_status, note, created_at, status)
SELECT d.id,
       '20225678',
       'IN_USE',
       'Seat occupied without active check-in session during study period',
       NOW() - INTERVAL '20 minutes',
       'OPEN'
FROM desks d
JOIN rooms r ON r.id = d.room_id
WHERE r.code = 'TQB-401' AND d.desk_code = 'A2';

INSERT INTO desk_reports (
    desk_id, student_code, reported_status, note, created_at,
    status, resolved_at, resolved_by, resolution_note
)
SELECT d.id,
       '20235769',
       'MAINTENANCE',
       'Loose socket faceplate on D4-201 A1',
       NOW() - INTERVAL '18 hours',
       'RESOLVED',
       NOW() - INTERVAL '16 hours',
       'admin_hust',
       'Tightened wall outlet faceplate and verified 2 ports'
FROM desks d
JOIN rooms r ON r.id = d.room_id
WHERE r.code = 'D4-201' AND d.desk_code = 'A1';

INSERT INTO desk_reports (
    desk_id, student_code, reported_status, note, created_at,
    status, resolved_at, resolved_by, resolution_note
)
SELECT d.id,
       '20215432',
       'IN_USE',
       'False occupancy alert during break',
       NOW() - INTERVAL '10 hours',
       'DISMISSED',
       NOW() - INTERVAL '9 hours',
       'admin_hust',
       'Verified desk unoccupied during shift transition'
FROM desks d
JOIN rooms r ON r.id = d.room_id
WHERE r.code = 'TC-301' AND d.desk_code = 'B2';

-- 14. AI Config & RTK Singleton Rows (guest_chat_enabled = FALSE)
INSERT INTO ai_config (id, guest_chat_enabled)
VALUES (1, FALSE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO rtk_stats (id, total_chars_saved, total_compressions)
VALUES (1, 0, 0)
ON CONFLICT (id) DO NOTHING;
