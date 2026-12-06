-- Round 14 hardening DDL migration (schema/ odd version: DDL ONLY, zero DML).

-- A3: Track bootstrap-auto-disabled accounts separately from admin-disabled accounts.
ALTER TABLE app_users
    ADD COLUMN IF NOT EXISTS bootstrap_disabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE staff_users
    ADD COLUMN IF NOT EXISTS bootstrap_disabled BOOLEAN NOT NULL DEFAULT FALSE;

-- A2/Item 3: Bounded TTL + active-consensus flag on OPEN desk reports + sweeper/uniqueness indexes.
ALTER TABLE desk_reports
    ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS consensus_active BOOLEAN NOT NULL DEFAULT TRUE;

DROP INDEX IF EXISTS ux_desk_reports_open_desk_student;
CREATE UNIQUE INDEX ux_desk_reports_open_desk_student
    ON desk_reports (desk_id, student_code)
    WHERE status = 'OPEN' AND consensus_active = TRUE;

DROP INDEX IF EXISTS idx_desk_reports_open_expires;
CREATE INDEX idx_desk_reports_open_expires
    ON desk_reports (expires_at, id)
    WHERE status = 'OPEN' AND consensus_active = TRUE AND expires_at IS NOT NULL;
