-- Round 22 schema migration (schema/ odd version: DDL ONLY, zero DML).

ALTER TABLE app_users
    VALIDATE CONSTRAINT chk_app_users_auth_provider;

CREATE TABLE IF NOT EXISTS microsoft_pending_challenges (
    jti VARCHAR(64) PRIMARY KEY,
    microsoft_tid VARCHAR(64) NOT NULL,
    microsoft_oid VARCHAR(64) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ms_pending_expires_active
    ON microsoft_pending_challenges (expires_at ASC)
    WHERE consumed_at IS NULL;
