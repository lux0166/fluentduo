-- F06: Admissions resubmission tokens, refund bank payout account fields, and overdue lesson escalation tracking.

ALTER TABLE admission_requests
    ADD COLUMN IF NOT EXISTS resubmit_token_hash TEXT,
    ADD COLUMN IF NOT EXISTS resubmit_expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS admission_requests_resubmit_token_idx
    ON admission_requests (resubmit_token_hash)
    WHERE resubmit_token_hash IS NOT NULL;

ALTER TABLE refund_requests
    ADD COLUMN IF NOT EXISTS bank_bin TEXT,
    ADD COLUMN IF NOT EXISTS bank_name TEXT,
    ADD COLUMN IF NOT EXISTS bank_account_number TEXT,
    ADD COLUMN IF NOT EXISTS bank_account_holder TEXT;

ALTER TABLE lessons
    ADD COLUMN IF NOT EXISTS overdue_reminded_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS overdue_escalated_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS lessons_overdue_scheduled_idx
    ON lessons (status, starts_at, id)
    WHERE status = 'scheduled';

GRANT SELECT ON admission_requests, refund_requests, lessons TO app_reader;
GRANT SELECT, INSERT, UPDATE ON admission_requests, refund_requests, lessons TO app_writer;
