-- PowerLink V3 Hardening Constraints (PostgreSQL 18.7)
-- Odd version folder (schema/): DDL ONLY, zero DML.

CREATE UNIQUE INDEX ux_power_loans_active_battery
    ON power_loans (battery_unit_id)
    WHERE status IN ('ACTIVE', 'OVERDUE');

ALTER TABLE class_shifts
    ADD CONSTRAINT chk_class_shifts_time_order
        CHECK (end_time > start_time);

ALTER TABLE desk_sessions
    ADD CONSTRAINT chk_desk_sessions_time_order
        CHECK (auto_reset_at > checked_in_at AND (ended_at IS NULL OR ended_at >= checked_in_at));

ALTER TABLE power_holds
    ADD CONSTRAINT chk_power_holds_time_order
        CHECK (expires_at > held_at);

ALTER TABLE power_loans
    ADD CONSTRAINT chk_power_loans_time_order
        CHECK (due_at > checked_out_at AND (returned_at IS NULL OR returned_at >= checked_out_at));

ALTER TABLE user_refresh_tokens
    ADD CONSTRAINT chk_user_refresh_tokens_time_order
        CHECK (expires_at > issued_at);
