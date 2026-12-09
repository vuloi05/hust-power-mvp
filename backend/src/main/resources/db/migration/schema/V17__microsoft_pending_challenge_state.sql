-- Round 23 schema migration (schema/ odd version: DDL ONLY, zero DML).
ALTER TABLE microsoft_pending_challenges
    ADD COLUMN IF NOT EXISTS email VARCHAR(160),
    ADD COLUMN IF NOT EXISTS display_name VARCHAR(120),
    ADD COLUMN IF NOT EXISTS next_path VARCHAR(255),
    ADD COLUMN IF NOT EXISTS existing_user_id BIGINT REFERENCES app_users (id) ON DELETE CASCADE;
