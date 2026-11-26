-- Singleton table for admin-managed runtime AI settings overrides.
-- Columns are nullable so each setting falls back to environment defaults when NULL.

CREATE TABLE ai_runtime_settings (
    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    ai_enabled BOOLEAN,
    execution_mode TEXT
        CHECK (execution_mode IS NULL OR execution_mode IN ('fixture', 'live', 'disabled')),
    provider TEXT
        CHECK (provider IS NULL OR provider IN ('deterministic_fixture', 'openai_compatible', 'gemini_rest')),
    api_url TEXT
        CHECK (api_url IS NULL OR (LENGTH(api_url) <= 500 AND api_url ~* '^https://')),
    api_key_ciphertext TEXT
        CHECK (api_key_ciphertext IS NULL OR LENGTH(api_key_ciphertext) <= 2048),
    api_key_hint TEXT
        CHECK (api_key_hint IS NULL OR LENGTH(api_key_hint) <= 32),
    model TEXT
        CHECK (model IS NULL OR (LENGTH(BTRIM(model)) BETWEEN 1 AND 120 AND model = BTRIM(model))),
    daily_user_limit INTEGER
        CHECK (daily_user_limit IS NULL OR daily_user_limit BETWEEN 1 AND 1000),
    learner_daily_limit INTEGER
        CHECK (learner_daily_limit IS NULL OR learner_daily_limit BETWEEN 1 AND 500),
    max_input_chars INTEGER
        CHECK (max_input_chars IS NULL OR max_input_chars BETWEEN 500 AND 50000),
    max_audio_bytes INTEGER
        CHECK (max_audio_bytes IS NULL OR max_audio_bytes BETWEEN 102400 AND 20971520),
    audio_mode TEXT
        CHECK (audio_mode IS NULL OR audio_mode IN ('browser_only', 'provider_audio')),
    consent_default TEXT
        CHECK (consent_default IS NULL OR consent_default IN ('allowed', 'required')),
    tts_model TEXT
        CHECK (tts_model IS NULL OR (LENGTH(BTRIM(tts_model)) BETWEEN 1 AND 120 AND tts_model = BTRIM(tts_model))),
    tts_voice TEXT
        CHECK (tts_voice IS NULL OR (LENGTH(BTRIM(tts_voice)) BETWEEN 1 AND 60 AND tts_voice = BTRIM(tts_voice))),
    tts_api_url TEXT
        CHECK (tts_api_url IS NULL OR (LENGTH(tts_api_url) <= 500 AND tts_api_url ~* '^https://')),
    timeout_ms INTEGER
        CHECK (timeout_ms IS NULL OR timeout_ms BETWEEN 1000 AND 60000),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    updated_by UUID REFERENCES users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT ON ai_runtime_settings TO app_reader;
GRANT INSERT, UPDATE ON ai_runtime_settings TO app_writer;
