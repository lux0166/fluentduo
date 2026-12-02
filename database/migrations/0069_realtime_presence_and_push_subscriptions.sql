-- F15: Web Push subscriptions for optional PWA push notifications.

CREATE TABLE IF NOT EXISTS web_push_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT UNIQUE NOT NULL CHECK (length(btrim(endpoint)) BETWEEN 1 AND 2048),
    p256dh TEXT NOT NULL CHECK (length(btrim(p256dh)) BETWEEN 1 AND 512),
    auth TEXT NOT NULL CHECK (length(btrim(auth)) BETWEEN 1 AND 256),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS web_push_subscriptions_user_idx
    ON web_push_subscriptions (user_id, created_at DESC, id DESC);

GRANT SELECT ON web_push_subscriptions TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON web_push_subscriptions TO app_writer;
