-- F18: Admin/User TOTP 2FA, Google OAuth identity links, and session MFA verification state.

CREATE TABLE IF NOT EXISTS user_mfa_totp (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    encrypted_secret TEXT NOT NULL CHECK (LENGTH(BTRIM(encrypted_secret)) > 0),
    recovery_codes_hashes JSONB NOT NULL DEFAULT '[]'::JSONB,
    enabled_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_oauth_identities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('google')),
    provider_subject TEXT NOT NULL CHECK (LENGTH(BTRIM(provider_subject)) BETWEEN 1 AND 255),
    email TEXT NOT NULL CHECK (email = LOWER(BTRIM(email)) AND LENGTH(email) > 3),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (provider, provider_subject)
);

CREATE INDEX IF NOT EXISTS user_oauth_identities_user_idx
    ON user_oauth_identities(user_id);

ALTER TABLE sessions
    ADD COLUMN IF NOT EXISTS mfa_verified BOOLEAN NOT NULL DEFAULT TRUE;

GRANT SELECT ON user_mfa_totp, user_oauth_identities TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_mfa_totp, user_oauth_identities TO app_writer;
