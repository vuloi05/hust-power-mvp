UPDATE lending_settings
SET loan_reminder_minutes = 10,
    extension_window_minutes = 120
WHERE id = 1;
