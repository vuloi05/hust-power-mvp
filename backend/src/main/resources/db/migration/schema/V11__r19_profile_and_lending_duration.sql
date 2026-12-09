ALTER TABLE app_users
    ADD COLUMN IF NOT EXISTS avatar_public_id VARCHAR(255);

ALTER TABLE lending_settings
    ADD COLUMN IF NOT EXISTS max_loan_duration_minutes INTEGER NOT NULL DEFAULT 120,
    ADD COLUMN IF NOT EXISTS loan_reminder_minutes INTEGER NOT NULL DEFAULT 5,
    ADD COLUMN IF NOT EXISTS extension_window_minutes INTEGER NOT NULL DEFAULT 5;

ALTER TABLE lending_settings
    DROP CONSTRAINT IF EXISTS chk_lending_settings_duration_bounds;
ALTER TABLE lending_settings
    ADD CONSTRAINT chk_lending_settings_duration_bounds CHECK (
        max_loan_duration_minutes BETWEEN 60 AND 480
        AND loan_reminder_minutes BETWEEN 1 AND 60
        AND extension_window_minutes BETWEEN 1 AND 30
    );

ALTER TABLE power_holds
    ADD COLUMN IF NOT EXISTS requested_loan_minutes INTEGER NOT NULL DEFAULT 120;

ALTER TABLE power_holds
    DROP CONSTRAINT IF EXISTS chk_power_holds_requested_loan_minutes;
ALTER TABLE power_holds
    ADD CONSTRAINT chk_power_holds_requested_loan_minutes CHECK (
        requested_loan_minutes >= 30
        AND requested_loan_minutes <= 480
        AND requested_loan_minutes % 30 = 0
    );

ALTER TABLE power_loans
    ADD COLUMN IF NOT EXISTS requested_loan_minutes INTEGER NOT NULL DEFAULT 120;

ALTER TABLE power_loans
    DROP CONSTRAINT IF EXISTS chk_power_loans_requested_loan_minutes;
ALTER TABLE power_loans
    ADD CONSTRAINT chk_power_loans_requested_loan_minutes CHECK (
        requested_loan_minutes >= 30
        AND requested_loan_minutes <= 480
        AND requested_loan_minutes % 30 = 0
    );
