-- Update seeded staff and admin emails from legacy hustpower.edu.vn domain to hustpower.id.vn.
-- Preserves any operator-customized email that no longer ends with @hustpower.edu.vn.
UPDATE app_users
SET email = regexp_replace(email, '@hustpower\.edu\.vn$', '@hustpower.id.vn'),
    updated_at = NOW()
WHERE username IN (
    'counter_staff',
    'staff_d9',
    'staff_tc',
    'staff_d4',
    'staff_tqb3',
    'staff_tqb4',
    'admin_hust'
)
  AND email LIKE '%@hustpower.edu.vn';
