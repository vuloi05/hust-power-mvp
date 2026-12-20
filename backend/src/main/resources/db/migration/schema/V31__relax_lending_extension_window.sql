ALTER TABLE lending_settings
    ALTER COLUMN loan_reminder_minutes SET DEFAULT 10,
    ALTER COLUMN extension_window_minutes SET DEFAULT 120;

ALTER TABLE lending_settings
    DROP CONSTRAINT IF EXISTS chk_lending_settings_duration_bounds;
ALTER TABLE lending_settings
    ADD CONSTRAINT chk_lending_settings_duration_bounds CHECK (
        max_loan_duration_minutes BETWEEN 60 AND 480
        AND loan_reminder_minutes BETWEEN 1 AND 60
        AND extension_window_minutes BETWEEN 1 AND 480
    );
