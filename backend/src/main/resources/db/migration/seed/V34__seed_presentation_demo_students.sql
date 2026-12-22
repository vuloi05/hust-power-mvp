-- Presentation demo student accounts (seed/ even version: DML ONLY, zero DDL).
-- Seeds 45 ready-to-use, email-verified student accounts (20260001..20260045) for live class testing.
-- Password for all 45 accounts is initialized directly with a BCrypt ($2a$10$) hash of 'Hust@2026'
-- so accounts work identically on prod (HUST_POWER_DEMO_SEED_AUTH_ENABLED=false) without .env changes.
INSERT INTO app_users (
    username,
    password_hash,
    role,
    display_name,
    student_code,
    email,
    assigned_counter_id,
    enabled,
    bootstrap_disabled,
    auth_provider,
    must_set_password,
    token_version,
    email_verified,
    email_verified_at
)
SELECT
    '2026' || LPAD(seq::TEXT, 4, '0'),
    '$2a$10$UcMCp1HycGu/PPnn3z3k8uK/PLb/djQSnszySdiOjkdfHRLdFretK',
    'ROLE_STUDENT',
    'Demo Student ' || LPAD(seq::TEXT, 2, '0'),
    '2026' || LPAD(seq::TEXT, 4, '0'),
    'demo.26' || LPAD(seq::TEXT, 4, '0') || '@sis.hust.edu.vn',
    NULL,
    TRUE,
    FALSE,
    'LOCAL',
    FALSE,
    1,
    TRUE,
    NOW()
FROM generate_series(1, 45) AS seq
WHERE NOT EXISTS (
    SELECT 1
    FROM app_users au
    WHERE au.username = '2026' || LPAD(seq::TEXT, 4, '0')
       OR au.student_code = '2026' || LPAD(seq::TEXT, 4, '0')
       OR LOWER(au.email) = 'demo.26' || LPAD(seq::TEXT, 4, '0') || '@sis.hust.edu.vn'
);
