-- Transactional email outbox (retry + dead-letter queue) and per-user notification preferences.

CREATE TABLE IF NOT EXISTS email_outbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    to_email TEXT NOT NULL CHECK (length(btrim(to_email)) BETWEEN 3 AND 254),
    template_key TEXT NOT NULL CHECK (length(btrim(template_key)) BETWEEN 1 AND 120),
    subject TEXT NOT NULL CHECK (length(btrim(subject)) BETWEEN 1 AND 300),
    payload_jsonb JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'dead_letter')),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 20),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_error TEXT,
    dedupe_key TEXT UNIQUE,
    provider_message_id TEXT,
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS email_outbox_due_idx
    ON email_outbox (next_attempt_at, created_at, id)
    WHERE status IN ('pending', 'failed');

CREATE INDEX IF NOT EXISTS email_outbox_status_created_idx
    ON email_outbox (status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS email_outbox_user_created_idx
    ON email_outbox (user_id, created_at DESC, id DESC)
    WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS notification_preferences (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    email_booking_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    email_billing_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    email_learning_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    email_marketing_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

GRANT SELECT ON email_outbox, notification_preferences TO app_reader;
GRANT SELECT, INSERT, UPDATE ON email_outbox, notification_preferences TO app_writer;
