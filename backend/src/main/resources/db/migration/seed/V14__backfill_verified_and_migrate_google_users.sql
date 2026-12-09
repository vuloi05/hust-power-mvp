-- Round 21 data migration (seed/ even version: DML ONLY, zero DDL).

-- Existing accounts created prior to Round 21 email verification are treated as verified,
-- and legacy Google-linked rows are migrated to LOCAL in the same atomic UPDATE so PostgreSQL
-- validates chk_app_users_auth_provider against the updated tuple without intermediate constraint violations.
UPDATE app_users
SET email_verified = TRUE,
    email_verified_at = COALESCE(email_verified_at, created_at, NOW()),
    auth_provider = CASE
        WHEN auth_provider IN ('GOOGLE', 'LOCAL_AND_GOOGLE') THEN 'LOCAL'
        ELSE auth_provider
    END,
    must_set_password = CASE
        WHEN auth_provider IN ('GOOGLE', 'LOCAL_AND_GOOGLE')
            AND (password_hash IS NULL OR password_hash = '!BOOTSTRAP_PENDING!') THEN TRUE
        ELSE must_set_password
    END,
    updated_at = NOW()
WHERE email_verified = FALSE
   OR auth_provider IN ('GOOGLE', 'LOCAL_AND_GOOGLE');
