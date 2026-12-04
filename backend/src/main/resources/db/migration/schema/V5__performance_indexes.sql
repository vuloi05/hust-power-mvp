-- PowerLink V5 Performance Indexes (PostgreSQL 18.7)
-- Odd version folder (schema/): DDL ONLY, zero DML.

CREATE INDEX IF NOT EXISTS idx_outlet_ports_desk_cover
    ON outlet_ports (desk_id, port_index)
    INCLUDE (outlet_type, status, id);

CREATE INDEX IF NOT EXISTS idx_power_loans_active_counter_checkout
    ON power_loans (counter_id, checked_out_at DESC, id DESC)
    WHERE status IN ('ACTIVE', 'OVERDUE');

CREATE INDEX IF NOT EXISTS idx_power_holds_active_qr_lower
    ON power_holds (LOWER(qr_payload))
    WHERE status = 'HELD';
