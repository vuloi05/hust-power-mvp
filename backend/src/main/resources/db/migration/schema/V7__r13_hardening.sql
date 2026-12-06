-- Round 13 hardening schema migration.
-- 1) Singleton lending_settings controlling whether unregistered walk-in checkout is allowed.
CREATE TABLE lending_settings (
    id BIGINT PRIMARY KEY CHECK (id = 1),
    allow_walk_in_unregistered_checkout BOOLEAN NOT NULL DEFAULT FALSE,
    updated_by VARCHAR(80),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO lending_settings (id, allow_walk_in_unregistered_checkout)
VALUES (1, FALSE);

-- 2) Temporary crowd override metadata on desks so student consensus never alters permanent MAINTENANCE.
ALTER TABLE desks
    ADD COLUMN crowd_override_status VARCHAR(20) NULL,
    ADD COLUMN crowd_override_expires_at TIMESTAMPTZ NULL,
    ADD CONSTRAINT chk_desks_crowd_override_status
        CHECK (crowd_override_status IS NULL OR crowd_override_status IN ('IN_USE', 'MAINTENANCE'));

CREATE INDEX idx_desks_crowd_override_expires
    ON desks (crowd_override_expires_at)
    WHERE crowd_override_expires_at IS NOT NULL;

-- 3) Deduplicate any legacy OPEN desk reports per (desk_id, student_code) before adding unique index.
WITH ranked_open_reports AS (
    SELECT id,
           ROW_NUMBER() OVER (PARTITION BY desk_id, student_code ORDER BY id DESC) AS rn
    FROM desk_reports
    WHERE status = 'OPEN'
)
UPDATE desk_reports dr
SET status = 'DISMISSED',
    resolved_at = NOW(),
    resolved_by = 'flyway_v7_dedup',
    resolution_note = 'Superseded duplicate OPEN report during schema hardening'
FROM ranked_open_reports ror
WHERE dr.id = ror.id
  AND ror.rn > 1;

CREATE UNIQUE INDEX ux_desk_reports_open_desk_student
    ON desk_reports (desk_id, student_code)
    WHERE status = 'OPEN';

-- 4) Allow DAMAGED status on battery_units by safely replacing prior status CHECK constraints.
DO $$
DECLARE
    v_constraint_name TEXT;
BEGIN
    FOR v_constraint_name IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = current_schema()
          AND t.relname = 'battery_units'
          AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) ILIKE '%status%'
    LOOP
        EXECUTE format('ALTER TABLE battery_units DROP CONSTRAINT %I', v_constraint_name);
    END LOOP;
END $$;

ALTER TABLE battery_units
    ADD CONSTRAINT chk_battery_units_status
        CHECK (status IN ('AVAILABLE', 'LOANED', 'CHARGING', 'MAINTENANCE', 'DAMAGED'));
