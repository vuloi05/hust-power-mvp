-- Round 24: Remove Microsoft OIDC/Sandbox schema artifacts (DDL only).
DROP TABLE IF EXISTS microsoft_pending_challenges CASCADE;

DROP INDEX IF EXISTS ux_app_users_microsoft_identity;

ALTER TABLE app_users
    DROP CONSTRAINT IF EXISTS chk_app_users_microsoft_pair,
    DROP CONSTRAINT IF EXISTS chk_app_users_auth_provider;

ALTER TABLE app_users
    DROP COLUMN IF EXISTS microsoft_tid,
    DROP COLUMN IF EXISTS microsoft_oid;

ALTER TABLE app_users
    ADD CONSTRAINT chk_app_users_auth_provider
        CHECK (auth_provider IN ('LOCAL')) NOT VALID;

ALTER TABLE app_users
    VALIDATE CONSTRAINT chk_app_users_auth_provider;
