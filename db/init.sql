-- HUST Power MVP Database Schema & Realistic Seed Data
-- Covers buildings D9, TC, D4, and Ta Quang Buu Library (F3-F5),
-- 5 HUST class slots, 100W battery counters, 5-min reservations, and 2h loans.

CREATE TABLE IF NOT EXISTS buildings (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  short_desc TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  building_id TEXT NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  floor INT NOT NULL,
  rows_count INT NOT NULL DEFAULT 4,
  cols_count INT NOT NULL DEFAULT 4
);

CREATE TABLE IF NOT EXISTS seats (
  id SERIAL PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  row_idx INT NOT NULL,
  col_idx INT NOT NULL,
  outlet_type TEXT NOT NULL CHECK (outlet_type IN ('wall', 'power_strip', 'none')),
  total_ports INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS seat_slot_states (
  seat_id INT NOT NULL REFERENCES seats(id) ON DELETE CASCADE,
  slot_code TEXT NOT NULL,
  free_ports INT NOT NULL DEFAULT 0,
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_updated_by TEXT NOT NULL DEFAULT 'system',
  PRIMARY KEY (seat_id, slot_code)
);

CREATE TABLE IF NOT EXISTS seat_reports (
  id SERIAL PRIMARY KEY,
  seat_id INT NOT NULL REFERENCES seats(id) ON DELETE CASCADE,
  slot_code TEXT NOT NULL,
  action_type TEXT NOT NULL,
  reported_free_ports INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS counters (
  id TEXT PRIMARY KEY,
  building_id TEXT NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  location_note TEXT NOT NULL,
  total_batteries INT NOT NULL,
  available_batteries INT NOT NULL,
  total_strips INT NOT NULL,
  available_strips INT NOT NULL,
  cable_info TEXT NOT NULL,
  power_spec TEXT NOT NULL,
  nearby_counters JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS reservations (
  id SERIAL PRIMARY KEY,
  counter_id TEXT NOT NULL REFERENCES counters(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  include_strip BOOLEAN NOT NULL DEFAULT FALSE,
  battery_percent INT DEFAULT 12,
  status TEXT NOT NULL CHECK (status IN ('active', 'converted', 'expired', 'cancelled')) DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS loans (
  id SERIAL PRIMARY KEY,
  counter_id TEXT NOT NULL REFERENCES counters(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  battery_code TEXT NOT NULL,
  include_strip BOOLEAN NOT NULL DEFAULT FALSE,
  borrowed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  due_at TIMESTAMPTZ NOT NULL,
  returned_at TIMESTAMPTZ,
  extended_minutes INT NOT NULL DEFAULT 0,
  reminder_sent BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL CHECK (status IN ('active', 'returned')) DEFAULT 'active'
);

CREATE INDEX IF NOT EXISTS idx_rooms_building ON rooms(building_id);
CREATE INDEX IF NOT EXISTS idx_seats_room ON seats(room_id);
CREATE INDEX IF NOT EXISTS idx_seat_slot_states_slot ON seat_slot_states(slot_code);
CREATE INDEX IF NOT EXISTS idx_reservations_student_status ON reservations(student_id, status);
CREATE INDEX IF NOT EXISTS idx_loans_student_status ON loans(student_id, status);

-- Seed Buildings
INSERT INTO buildings (id, name, short_desc, sort_order) VALUES
  ('D9', 'Tòa D9', 'Giảng đường D9 (khu phòng học cũ, nhiều tiết thực hành CNTT)', 1),
  ('TC', 'Tòa TC', 'Giảng đường TC (học phần đại cương & chuyên ngành)', 2),
  ('D4', 'Tòa D4', 'Giảng đường D4 (phòng học & hội trường)', 3),
  ('LIB', 'Thư viện Tạ Quang Bửu', 'Khu tự học & làm việc nhóm các tầng F3–F5', 4)
ON CONFLICT (id) DO NOTHING;

-- Seed 10 Rooms
INSERT INTO rooms (id, building_id, name, floor, rows_count, cols_count) VALUES
  ('D9-101', 'D9', 'Phòng D9-101', 1, 4, 4),
  ('D9-201', 'D9', 'Phòng D9-201', 2, 4, 4),
  ('D9-301', 'D9', 'Phòng D9-301', 3, 4, 4),
  ('TC-204', 'TC', 'Phòng TC-204', 2, 4, 4),
  ('TC-302', 'TC', 'Phòng TC-302', 3, 4, 4),
  ('D4-201', 'D4', 'Phòng D4-201', 2, 4, 4),
  ('D4-305', 'D4', 'Phòng D4-305', 3, 4, 4),
  ('LIB-F3', 'LIB', 'Thư viện Tầng 3 - Tự học', 3, 4, 4),
  ('LIB-F4', 'LIB', 'Thư viện Tầng 4 - Nhóm & Đọc', 4, 4, 4),
  ('LIB-F5', 'LIB', 'Thư viện Tầng 5 - Nghiên cứu', 5, 4, 4)
ON CONFLICT (id) DO NOTHING;

-- Seed 16 Desks (4x4) per Room
INSERT INTO seats (room_id, code, label, row_idx, col_idx, outlet_type, total_ports)
SELECT
  r.id AS room_id,
  r.id || '-' || CHR(64 + row_num) || col_num::TEXT AS code,
  CHR(64 + row_num) || col_num::TEXT AS label,
  row_num AS row_idx,
  col_num AS col_idx,
  CASE
    WHEN r.building_id = 'LIB' THEN
      CASE
        WHEN col_num IN (1, 4) AND row_num IN (1, 3) THEN 'wall'
        WHEN col_num IN (2, 3) AND row_num = 4 AND r.id = 'LIB-F3' THEN 'none'
        ELSE 'power_strip'
      END
    ELSE
      CASE
        WHEN col_num IN (1, 4) THEN
          CASE
            WHEN (row_num + col_num) % 2 = 0 THEN 'power_strip'
            ELSE 'wall'
          END
        WHEN (row_num = 2 AND col_num = 2) OR (row_num = 3 AND col_num = 3) THEN 'power_strip'
        ELSE 'none'
      END
  END AS outlet_type,
  CASE
    WHEN r.building_id = 'LIB' THEN
      CASE
        WHEN col_num IN (1, 4) AND row_num IN (1, 3) THEN 2
        WHEN col_num IN (2, 3) AND row_num = 4 AND r.id = 'LIB-F3' THEN 0
        WHEN (row_num + col_num) % 2 = 0 THEN 4
        ELSE 3
      END
    ELSE
      CASE
        WHEN col_num IN (1, 4) THEN
          CASE
            WHEN (row_num + col_num) % 2 = 0 THEN 3
            ELSE 2
          END
        WHEN (row_num = 2 AND col_num = 2) OR (row_num = 3 AND col_num = 3) THEN 3
        ELSE 0
      END
  END AS total_ports
FROM rooms r
CROSS JOIN generate_series(1, 4) AS row_num
CROSS JOIN generate_series(1, 4) AS col_num
ON CONFLICT (code) DO NOTHING;

-- Seed mixed realistic occupancy across all 5 HUST slots
INSERT INTO seat_slot_states (seat_id, slot_code, free_ports, last_verified_at, last_updated_by)
SELECT
  s.id,
  slot.slot_code,
  CASE
    WHEN s.total_ports = 0 THEN 0
    WHEN ((s.id + ASCII(SUBSTRING(slot.slot_code, 1, 1)) + ASCII(SUBSTRING(slot.slot_code, 4, 1))) % 5) = 0 THEN 0
    WHEN ((s.id + ASCII(SUBSTRING(slot.slot_code, 4, 1))) % 3) = 0 THEN 1
    WHEN ((s.id + ASCII(SUBSTRING(slot.slot_code, 1, 1))) % 4) = 0 THEN LEAST(s.total_ports, 2)
    ELSE s.total_ports
  END AS free_ports,
  NOW() - ((s.id % 18) || ' minutes')::INTERVAL AS last_verified_at,
  'system' AS last_updated_by
FROM seats s
CROSS JOIN (
  VALUES ('KIP1'), ('KIP2'), ('KIP3'), ('KIP4'), ('EVENING')
) AS slot(slot_code)
ON CONFLICT (seat_id, slot_code) DO NOTHING;

-- Seed 4 Counters (D4 starts at 0/6 batteries for out-of-stock auto-suggestion demo)
INSERT INTO counters (
  id, building_id, name, location_note,
  total_batteries, available_batteries,
  total_strips, available_strips,
  cable_info, power_spec, nearby_counters
) VALUES
  (
    'COUNTER-D9', 'D9', 'Quầy D9 - Sảnh Tầng 1',
    'Cạnh bàn trực bảo vệ & cầu thang bộ giữa tòa D9',
    8, 5, 4, 3,
    'Cáp USB-C to C 100W + Đầu chuyển DC cho laptop Windows',
    '100W / 65W USB-C PD (Tương thích laptop Windows & MacBook; máy gaming 180W dùng chế độ duy trì)',
    '[{"id":"COUNTER-TC","walkMinutes":3},{"id":"COUNTER-LIB","walkMinutes":4},{"id":"COUNTER-D4","walkMinutes":5}]'::jsonb
  ),
  (
    'COUNTER-TC', 'TC', 'Quầy TC - Sảnh Tầng 1',
    'Khu vực sảnh chính tầng 1 tòa TC, đối diện bảng tin',
    6, 3, 3, 2,
    'Cáp USB-C to C 100W + Đầu chuyển DC cho laptop Windows',
    '100W / 65W USB-C PD (Tương thích laptop Windows & MacBook; máy gaming 180W dùng chế độ duy trì)',
    '[{"id":"COUNTER-D9","walkMinutes":3},{"id":"COUNTER-LIB","walkMinutes":4},{"id":"COUNTER-D4","walkMinutes":6}]'::jsonb
  ),
  (
    'COUNTER-D4', 'D4', 'Quầy D4 - Sảnh Tầng 1',
    'Gần cửa ra vào phía Đông tòa D4',
    6, 0, 3, 1,
    'Cáp USB-C to C 100W + Đầu chuyển DC cho laptop Windows',
    '100W / 65W USB-C PD (Tương thích laptop Windows & MacBook; máy gaming 180W dùng chế độ duy trì)',
    '[{"id":"COUNTER-LIB","walkMinutes":2},{"id":"COUNTER-D9","walkMinutes":5},{"id":"COUNTER-TC","walkMinutes":6}]'::jsonb
  ),
  (
    'COUNTER-LIB', 'LIB', 'Quầy Thư viện - Sảnh Tầng 1',
    'Ngay cạnh quầy thủ thư gửi đồ tầng 1 Thư viện Tạ Quang Bửu',
    10, 7, 5, 4,
    'Cáp USB-C to C 100W + Đầu chuyển DC cho laptop Windows',
    '100W / 65W USB-C PD (Tương thích laptop Windows & MacBook; máy gaming 180W dùng chế độ duy trì)',
    '[{"id":"COUNTER-D4","walkMinutes":2},{"id":"COUNTER-D9","walkMinutes":4},{"id":"COUNTER-TC","walkMinutes":4}]'::jsonb
  )
ON CONFLICT (id) DO NOTHING;
