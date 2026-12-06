-- Round 14 bootstrap & report hygiene DML migration (seed/ even version: DML ONLY, zero DDL).

-- 1) A3 upgrade compatibility (V7 -> V9/V10): mark accounts auto-disabled by Round 13 bootstrap.
UPDATE app_users
SET bootstrap_disabled = TRUE,
    updated_at = NOW()
WHERE password_hash = '!BOOTSTRAP_PENDING!'
  AND enabled = FALSE
  AND bootstrap_disabled = FALSE;

UPDATE staff_users
SET bootstrap_disabled = TRUE
WHERE password_hash = '!BOOTSTRAP_PENDING!'
  AND active = FALSE
  AND bootstrap_disabled = FALSE;

-- 2) A2/Item 3 backfill & report hygiene: NEVER dismiss any OPEN reports in migration.
UPDATE desk_reports
SET expires_at = created_at + INTERVAL '60 minutes'
WHERE status <> 'OPEN'
  AND expires_at IS NULL;

UPDATE desk_reports
SET consensus_active = FALSE
WHERE status = 'OPEN'
  AND expires_at IS NULL
  AND created_at + INTERVAL '60 minutes' <= NOW();

-- 3) A1/Item 2 surgical phantom IN_USE desk repair (NEVER auto-flip MAINTENANCE desks).
WITH repaired_desks AS (
    UPDATE desks d
    SET status = 'AVAILABLE',
        free_ports = d.total_ports,
        crowd_override_status = NULL,
        crowd_override_expires_at = NULL,
        last_verified_at = NOW()
    WHERE d.has_outlet = TRUE
      AND d.status = 'IN_USE'
      AND d.crowd_override_status IS NULL
      AND EXISTS (
          SELECT 1
          FROM desk_reports dr
          WHERE dr.desk_id = d.id
            AND dr.status = 'RESOLVED'
            AND dr.reported_status = 'IN_USE'
      )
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
FROM repaired_desks rd
WHERE op.desk_id = rd.id;

-- Log any ambiguous MAINTENANCE desks (no override, RESOLVED MAINTENANCE report, no active session) without mutating.
DO $$
DECLARE
    v_ambiguous_count INTEGER;
    v_ambiguous_desks TEXT;
BEGIN
    SELECT COUNT(*),
           STRING_AGG(r.code || ' ' || d.desk_code, ', ' ORDER BY r.code, d.desk_code)
    INTO v_ambiguous_count, v_ambiguous_desks
    FROM desks d
    JOIN rooms r ON r.id = d.room_id
    WHERE d.has_outlet = TRUE
      AND d.status = 'MAINTENANCE'
      AND d.crowd_override_status IS NULL
      AND EXISTS (
          SELECT 1
          FROM desk_reports dr
          WHERE dr.desk_id = d.id
            AND dr.status = 'RESOLVED'
            AND dr.reported_status = 'MAINTENANCE'
      )
      AND NOT EXISTS (
          SELECT 1
          FROM desk_sessions ds
          WHERE ds.desk_id = d.id
            AND ds.status = 'ACTIVE'
      );

    IF v_ambiguous_count > 0 THEN
        RAISE NOTICE 'V10 preserved % ambiguous MAINTENANCE desk(s) for manual admin review: %',
            v_ambiguous_count, v_ambiguous_desks;
    END IF;
END $$;
