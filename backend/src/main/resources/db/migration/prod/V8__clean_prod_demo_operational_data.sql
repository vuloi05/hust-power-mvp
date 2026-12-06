-- Production-only cleanup of V2 demo operational records (runs exclusively when prod profile enables db/migration/prod).
-- Preserves real users (e.g., Google-registered students), staff/admin accounts, and the TQB-T4 0/10 fixture.

-- 1) Remove V2 demo power_loans first (power_loans.hold_id references PL-SEED-1001) and conditionally restore unreturned stock.
WITH deleted_loans AS (
    DELETE FROM power_loans pl
    USING battery_units bu
    WHERE pl.battery_unit_id = bu.id
      AND pl.student_code IN ('20235768', '20225678', '20215432', '20245123')
      AND bu.serial_code IN ('PL-D9-T1-01', 'PL-TQB-T3-01', 'PL-TC-T1-07', 'PL-D4-T1-07')
    RETURNING pl.counter_id, pl.battery_unit_id, pl.has_extension_cord, pl.status, pl.returned_at
),
unreturned AS (
    SELECT counter_id, battery_unit_id, has_extension_cord
    FROM deleted_loans
    WHERE status IN ('ACTIVE', 'OVERDUE')
      AND returned_at IS NULL
),
restored_units AS (
    UPDATE battery_units
    SET status = 'AVAILABLE',
        charge_percent = 100
    WHERE id IN (SELECT battery_unit_id FROM unreturned)
      AND status = 'LOANED'
    RETURNING counter_id
),
restored_counts AS (
    SELECT counter_id,
           COUNT(*)::INT AS bat_cnt
    FROM restored_units
    GROUP BY counter_id
),
cord_counts AS (
    SELECT counter_id,
           SUM(CASE WHEN has_extension_cord THEN 1 ELSE 0 END)::INT AS cord_cnt
    FROM unreturned
    GROUP BY counter_id
),
agg AS (
    SELECT COALESCE(rc.counter_id, cc.counter_id) AS counter_id,
           COALESCE(rc.bat_cnt, 0) AS bat_cnt,
           COALESCE(cc.cord_cnt, 0) AS cord_cnt
    FROM restored_counts rc
    FULL OUTER JOIN cord_counts cc ON cc.counter_id = rc.counter_id
)
UPDATE lending_counters lc
SET available_batteries = LEAST(lc.total_batteries, lc.available_batteries + agg.bat_cnt),
    available_extension_cords = LEAST(lc.total_extension_cords, lc.available_extension_cords + agg.cord_cnt)
FROM agg
WHERE lc.id = agg.counter_id;

-- 2) Remove V2 demo holds.
DELETE FROM power_holds
WHERE pickup_code IN ('PL-SEED-1001', 'PL-SEED-1002', 'PL-SEED-1003');

-- 3) Remove V2 demo desk reports by exact seeded note/student/desk match.
DELETE FROM desk_reports dr
USING desks d
JOIN rooms r ON r.id = d.room_id
WHERE dr.desk_id = d.id
  AND (
      (r.code = 'D9-501' AND d.desk_code = 'D7' AND dr.student_code = '20235768'
       AND dr.note = 'Right-side 2-pin socket housing loose on desk D7')
      OR (r.code = 'TQB-401' AND d.desk_code = 'A2' AND dr.student_code = '20225678'
          AND dr.note = 'Seat occupied without active check-in session during study period')
      OR (r.code = 'D4-201' AND d.desk_code = 'A1' AND dr.student_code = '20235769'
          AND dr.note = 'Loose socket faceplate on D4-201 A1')
      OR (r.code = 'TC-301' AND d.desk_code = 'B2' AND dr.student_code = '20215432'
          AND dr.note = 'False occupancy alert during break')
  );

-- 4a) Remove V2 demo desk session for 20219999 on D9-501 A2 as a standalone statement before checking active sessions.
DELETE FROM desk_sessions ds
USING desks d, rooms r
WHERE ds.desk_id = d.id
  AND d.room_id = r.id
  AND ds.student_code = '20219999'
  AND r.code = 'D9-501'
  AND d.desk_code = 'A2';

-- 4b) Reset D9-501 A2 (if demo session was ACTIVE) and orphan IN_USE desks in TQB-401 with no active session.
WITH reset_desks AS (
    UPDATE desks d
    SET status = 'AVAILABLE',
        free_ports = d.total_ports,
        crowd_override_status = NULL,
        crowd_override_expires_at = NULL
    FROM rooms r
    WHERE d.room_id = r.id
      AND d.has_outlet = TRUE
      AND d.status = 'IN_USE'
      AND (r.code = 'TQB-401' OR (r.code = 'D9-501' AND d.desk_code = 'A2'))
      AND NOT EXISTS (
          SELECT 1
          FROM desk_sessions ds
          WHERE ds.desk_id = d.id
            AND ds.status = 'ACTIVE'
      )
    RETURNING d.id
)
UPDATE outlet_ports op
SET status = 'AVAILABLE'
FROM reset_desks rd
WHERE op.desk_id = rd.id;
