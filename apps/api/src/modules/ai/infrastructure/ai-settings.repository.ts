import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import { required } from '../../../shared/errors/app-error';
import type { AiExecutionMode, AiProviderName } from '../ai.dto';
import type { AudioMode } from '../ai-practice.dto';
import type { AiConsentDefault } from '../ai-settings.dto';

export interface AiRuntimeSettingsRow {
  id: number;
  ai_enabled: boolean | null;
  execution_mode: AiExecutionMode | null;
  provider: AiProviderName | null;
  api_url: string | null;
  api_key_ciphertext: string | null;
  api_key_hint: string | null;
  model: string | null;
  daily_user_limit: number | null;
  learner_daily_limit: number | null;
  max_input_chars: number | null;
  max_audio_bytes: number | null;
  audio_mode: AudioMode | null;
  consent_default: AiConsentDefault | null;
  tts_model: string | null;
  tts_voice: string | null;
  tts_api_url: string | null;
  timeout_ms: number | null;
  version: number;
  updated_by: string | null;
  updated_at: string;
  updated_by_name: string | null;
}

export interface AiRuntimeSettingsUpsertValues {
  ai_enabled: boolean | null;
  execution_mode: AiExecutionMode | null;
  provider: AiProviderName | null;
  api_url: string | null;
  api_key_ciphertext: string | null;
  api_key_hint: string | null;
  model: string | null;
  daily_user_limit: number | null;
  learner_daily_limit: number | null;
  max_input_chars: number | null;
  max_audio_bytes: number | null;
  audio_mode: AudioMode | null;
  consent_default: AiConsentDefault | null;
  tts_model: string | null;
  tts_voice: string | null;
  tts_api_url: string | null;
  timeout_ms: number | null;
  updated_by: string;
  updated_at: Date;
}

const TS = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${alias}`;

const SETTINGS_SELECT_COLUMNS = [
  's.id',
  's.ai_enabled',
  's.execution_mode',
  's.provider',
  's.api_url',
  's.api_key_ciphertext',
  's.api_key_hint',
  's.model',
  's.daily_user_limit',
  's.learner_daily_limit',
  's.max_input_chars',
  's.max_audio_bytes',
  's.audio_mode',
  's.consent_default',
  's.tts_model',
  's.tts_voice',
  's.tts_api_url',
  's.timeout_ms',
  's.version',
  's.updated_by',
  TS('s.updated_at', 'updated_at'),
  'u.display_name AS updated_by_name',
].join(',');

@Injectable()
export class AiSettingsRepository {
  async findRow(
    client: SqlClient,
    lock?: 'share' | 'update',
  ): Promise<AiRuntimeSettingsRow | null> {
    const lockClause =
      lock === 'update' ? ' FOR UPDATE OF s' : lock === 'share' ? ' FOR SHARE OF s' : '';
    const result = await client.query<AiRuntimeSettingsRow>(
      `SELECT ${SETTINGS_SELECT_COLUMNS}
       FROM ai_runtime_settings s
       LEFT JOIN users u ON u.id = s.updated_by
       WHERE s.id = 1${lockClause}`,
    );
    return result.rows[0] ?? null;
  }

  async upsertRow(
    tx: SqlClient,
    values: AiRuntimeSettingsUpsertValues,
  ): Promise<AiRuntimeSettingsRow> {
    await tx.query(
      `INSERT INTO ai_runtime_settings (
         id, ai_enabled, execution_mode, provider, api_url,
         api_key_ciphertext, api_key_hint, model, daily_user_limit,
         learner_daily_limit, max_input_chars, max_audio_bytes, audio_mode,
         consent_default, tts_model, tts_voice, tts_api_url, timeout_ms,
         version, updated_by, updated_at
       )
       VALUES (
         1, $1, $2, $3, $4,
         $5, $6, $7, $8,
         $9, $10, $11, $12,
         $13, $14, $15, $16, $17,
         1, $18, $19
       )
       ON CONFLICT (id) DO UPDATE SET
         ai_enabled = EXCLUDED.ai_enabled,
         execution_mode = EXCLUDED.execution_mode,
         provider = EXCLUDED.provider,
         api_url = EXCLUDED.api_url,
         api_key_ciphertext = EXCLUDED.api_key_ciphertext,
         api_key_hint = EXCLUDED.api_key_hint,
         model = EXCLUDED.model,
         daily_user_limit = EXCLUDED.daily_user_limit,
         learner_daily_limit = EXCLUDED.learner_daily_limit,
         max_input_chars = EXCLUDED.max_input_chars,
         max_audio_bytes = EXCLUDED.max_audio_bytes,
         audio_mode = EXCLUDED.audio_mode,
         consent_default = EXCLUDED.consent_default,
         tts_model = EXCLUDED.tts_model,
         tts_voice = EXCLUDED.tts_voice,
         tts_api_url = EXCLUDED.tts_api_url,
         timeout_ms = EXCLUDED.timeout_ms,
         version = ai_runtime_settings.version + 1,
         updated_by = EXCLUDED.updated_by,
         updated_at = EXCLUDED.updated_at`,
      [
        values.ai_enabled,
        values.execution_mode,
        values.provider,
        values.api_url,
        values.api_key_ciphertext,
        values.api_key_hint,
        values.model,
        values.daily_user_limit,
        values.learner_daily_limit,
        values.max_input_chars,
        values.max_audio_bytes,
        values.audio_mode,
        values.consent_default,
        values.tts_model,
        values.tts_voice,
        values.tts_api_url,
        values.timeout_ms,
        values.updated_by,
        values.updated_at,
      ],
    );
    return required(await this.findRow(tx));
  }

  async resetRow(tx: SqlClient, updatedBy: string, updatedAt: Date): Promise<AiRuntimeSettingsRow> {
    await tx.query(
      `INSERT INTO ai_runtime_settings (
         id, ai_enabled, execution_mode, provider, api_url,
         api_key_ciphertext, api_key_hint, model, daily_user_limit,
         learner_daily_limit, max_input_chars, max_audio_bytes, audio_mode,
         consent_default, tts_model, tts_voice, tts_api_url, timeout_ms,
         version, updated_by, updated_at
       )
       VALUES (
         1, NULL, NULL, NULL, NULL,
         NULL, NULL, NULL, NULL,
         NULL, NULL, NULL, NULL,
         NULL, NULL, NULL, NULL, NULL,
         1, $1, $2
       )
       ON CONFLICT (id) DO UPDATE SET
         ai_enabled = NULL,
         execution_mode = NULL,
         provider = NULL,
         api_url = NULL,
         api_key_ciphertext = NULL,
         api_key_hint = NULL,
         model = NULL,
         daily_user_limit = NULL,
         learner_daily_limit = NULL,
         max_input_chars = NULL,
         max_audio_bytes = NULL,
         audio_mode = NULL,
         consent_default = NULL,
         tts_model = NULL,
         tts_voice = NULL,
         tts_api_url = NULL,
         timeout_ms = NULL,
         version = ai_runtime_settings.version + 1,
         updated_by = EXCLUDED.updated_by,
         updated_at = EXCLUDED.updated_at`,
      [updatedBy, updatedAt],
    );
    return required(await this.findRow(tx));
  }
}
