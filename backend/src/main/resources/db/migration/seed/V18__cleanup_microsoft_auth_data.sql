-- Round 24: Retire Microsoft OIDC/Sandbox sign-in data (DML only).
-- Only touches rows with non-LOCAL provider or Microsoft identity columns so clean LOCAL DBs have zero row changes.
UPDATE app_users
SET
    must_set_password = CASE
        WHEN password_hash IS NULL
             OR BTRIM(password_hash) = ''
             OR password_hash = '!BOOTSTRAP_PENDING!'
        THEN TRUE
        ELSE must_set_password
    END,
    auth_provider = 'LOCAL',
    microsoft_tid = NULL,
    microsoft_oid = NULL,
    updated_at = NOW()
WHERE auth_provider IN ('MICROSOFT', 'LOCAL_AND_MICROSOFT')
   OR microsoft_tid IS NOT NULL
   OR microsoft_oid IS NOT NULL;

DELETE FROM microsoft_pending_challenges;
