import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';

export type OutboxStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'dead_letter';
export type OutboxEmailCategory = 'booking' | 'billing' | 'learning' | 'marketing';

export interface EmailOutboxRow {
  id: string;
  user_id: string | null;
  to_email: string;
  template_key: string;
  subject: string;
  payload_jsonb: Record<string, unknown>;
  status: OutboxStatus;
  attempts: number;
  max_attempts: number;
  next_attempt_at: Date;
  last_error: string | null;
  dedupe_key: string | null;
  provider_message_id: string | null;
  sent_at: Date | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface NotificationPreferencesRow {
  user_id: string;
  email_booking_enabled: boolean;
  email_billing_enabled: boolean;
  email_learning_enabled: boolean;
  email_marketing_enabled: boolean;
  version: number;
  updated_at: Date | null;
}

export interface EnqueueOutboxRowInput {
  userId?: string | null | undefined;
  toEmail: string;
  templateKey: string;
  subject: string;
  payload?: Record<string, unknown> | undefined;
  dedupeKey?: string | null | undefined;
  maxAttempts?: number | undefined;
  now?: Date | undefined;
}

const OUTBOX_COLUMNS = `id, user_id, to_email, template_key, subject, payload_jsonb, status, attempts, max_attempts, next_attempt_at, last_error, dedupe_key, provider_message_id, sent_at, to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at, to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at`;

const OUTBOX_ALIAS_COLUMNS = OUTBOX_COLUMNS.split(', ')
  .map((col) => {
    const trimmed = col.trim();
    if (trimmed.startsWith('to_char(')) {
      return trimmed.replace('created_at', 'o.created_at').replace('updated_at', 'o.updated_at');
    }
    return `o.${trimmed}`;
  })
  .join(', ');

const PREFERENCE_COLUMNS =
  'user_id, email_booking_enabled, email_billing_enabled, email_learning_enabled, email_marketing_enabled, version, updated_at';

export async function isEmailCategoryEnabled(
  sql: SqlClient,
  userId: string,
  category: OutboxEmailCategory,
): Promise<boolean> {
  const { rows } = await sql.query<NotificationPreferencesRow>(
    `SELECT ${PREFERENCE_COLUMNS} FROM notification_preferences WHERE user_id=$1`,
    [userId],
  );
  const row = rows[0];
  if (!row) {
    return category !== 'marketing';
  }
  switch (category) {
    case 'booking':
      return row.email_booking_enabled;
    case 'billing':
      return row.email_billing_enabled;
    case 'learning':
      return row.email_learning_enabled;
    case 'marketing':
      return row.email_marketing_enabled;
  }
}

export async function enqueueEmailOutboxRow(
  sql: SqlClient,
  input: EnqueueOutboxRowInput,
): Promise<{ id: string | null; inserted: boolean }> {
  const id = randomUUID();
  const now = input.now ?? new Date();
  const maxAttempts = input.maxAttempts ?? 5;
  const res = await sql.query<{ id: string }>(
    `INSERT INTO email_outbox (
       id, user_id, to_email, template_key, subject, payload_jsonb,
       status, attempts, max_attempts, next_attempt_at, dedupe_key, created_at, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,'pending',0,$7,$8,$9,$8,$8)
     ON CONFLICT (dedupe_key) DO NOTHING
     RETURNING id`,
    [
      id,
      input.userId ?? null,
      input.toEmail,
      input.templateKey,
      input.subject,
      JSON.stringify(input.payload ?? {}),
      maxAttempts,
      now,
      input.dedupeKey ?? null,
    ],
  );
  const insertedId = res.rows[0]?.id ?? null;
  return { id: insertedId, inserted: insertedId !== null };
}

@Injectable()
export class EmailOutboxRepository {
  isCategoryEnabled(
    sql: SqlClient,
    userId: string,
    category: OutboxEmailCategory,
  ): Promise<boolean> {
    return isEmailCategoryEnabled(sql, userId, category);
  }

  enqueue(
    sql: SqlClient,
    input: EnqueueOutboxRowInput,
  ): Promise<{ id: string | null; inserted: boolean }> {
    return enqueueEmailOutboxRow(sql, input);
  }

  async claimBatch(sql: SqlClient, now: Date, limit: number): Promise<EmailOutboxRow[]> {
    const { rows } = await sql.query<EmailOutboxRow>(
      `WITH claimed AS (
         SELECT id
         FROM email_outbox
         WHERE (status IN ('pending', 'failed') AND next_attempt_at <= $1)
            OR (status = 'sending' AND updated_at <= $1 - INTERVAL '5 minutes')
         ORDER BY next_attempt_at ASC, created_at ASC, id ASC
         LIMIT $2
         FOR UPDATE SKIP LOCKED
       )
       UPDATE email_outbox o
       SET status = 'sending',
           updated_at = $1
       FROM claimed
       WHERE o.id = claimed.id
       RETURNING ${OUTBOX_ALIAS_COLUMNS}`,
      [now, limit],
    );
    return rows;
  }

  async claimById(sql: SqlClient, id: string, now: Date): Promise<EmailOutboxRow | null> {
    const { rows } = await sql.query<EmailOutboxRow>(
      `UPDATE email_outbox o
       SET status = 'sending',
           updated_at = $2
       WHERE o.id = $1
         AND (
           (o.status IN ('pending', 'failed') AND o.next_attempt_at <= $2)
           OR (o.status = 'sending' AND o.updated_at <= $2 - INTERVAL '5 minutes')
         )
       RETURNING ${OUTBOX_ALIAS_COLUMNS}`,
      [id, now],
    );
    return rows[0] ?? null;
  }

  async markSent(
    sql: SqlClient,
    id: string,
    providerMessageId: string | null,
    now: Date,
  ): Promise<void> {
    await sql.query(
      `UPDATE email_outbox
       SET status = 'sent',
           attempts = attempts + 1,
           provider_message_id = $2,
           sent_at = $3,
           last_error = NULL,
           updated_at = $3
       WHERE id = $1`,
      [id, providerMessageId, now],
    );
  }

  async markFailed(
    sql: SqlClient,
    id: string,
    input: {
      attempts: number;
      status: 'failed' | 'dead_letter';
      nextAttemptAt: Date;
      lastError: string;
      now: Date;
    },
  ): Promise<void> {
    await sql.query(
      `UPDATE email_outbox
       SET status = $2,
           attempts = $3,
           next_attempt_at = $4,
           last_error = $5,
           updated_at = $6
       WHERE id = $1`,
      [id, input.status, input.attempts, input.nextAttemptAt, input.lastError, input.now],
    );
  }

  async list(
    sql: SqlClient,
    filter: {
      status?: OutboxStatus | undefined;
      limit: number;
      cursorCreatedAt: string | null;
      cursorId: string | null;
    },
  ): Promise<EmailOutboxRow[]> {
    const { rows } = await sql.query<EmailOutboxRow>(
      `SELECT ${OUTBOX_COLUMNS}
       FROM email_outbox
       WHERE ($1::text IS NULL OR status = $1)
         AND ($2::timestamptz IS NULL OR (created_at, id) < ($2, $3::uuid))
       ORDER BY created_at DESC, id DESC
       LIMIT $4`,
      [filter.status ?? null, filter.cursorCreatedAt, filter.cursorId, filter.limit],
    );
    return rows;
  }

  async findById(sql: SqlClient, id: string, forUpdate = false): Promise<EmailOutboxRow | null> {
    const { rows } = await sql.query<EmailOutboxRow>(
      `SELECT ${OUTBOX_COLUMNS} FROM email_outbox WHERE id = $1 ${forUpdate ? 'FOR UPDATE' : ''}`,
      [id],
    );
    return rows[0] ?? null;
  }

  async retry(sql: SqlClient, id: string, now: Date): Promise<EmailOutboxRow | null> {
    const { rows } = await sql.query<EmailOutboxRow>(
      `UPDATE email_outbox
       SET status = 'pending',
           attempts = 0,
           next_attempt_at = $2,
           last_error = NULL,
           updated_at = $2
       WHERE id = $1
       RETURNING ${OUTBOX_COLUMNS}`,
      [id, now],
    );
    return rows[0] ?? null;
  }

  async getPreferences(sql: SqlClient, userId: string): Promise<NotificationPreferencesRow | null> {
    const { rows } = await sql.query<NotificationPreferencesRow>(
      `SELECT ${PREFERENCE_COLUMNS} FROM notification_preferences WHERE user_id = $1`,
      [userId],
    );
    return rows[0] ?? null;
  }

  async ensureAndLockPreferences(
    sql: SqlClient,
    userId: string,
    now: Date,
  ): Promise<NotificationPreferencesRow> {
    await sql.query(
      `INSERT INTO notification_preferences (user_id, updated_at) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING`,
      [userId, now],
    );
    const { rows } = await sql.query<NotificationPreferencesRow>(
      `SELECT ${PREFERENCE_COLUMNS} FROM notification_preferences WHERE user_id = $1 FOR UPDATE`,
      [userId],
    );
    if (!rows[0]) throw new Error('Failed to lock notification_preferences row');
    return rows[0];
  }

  async updatePreferences(
    sql: SqlClient,
    userId: string,
    patch: {
      email_booking_enabled: boolean;
      email_billing_enabled: boolean;
      email_learning_enabled: boolean;
      email_marketing_enabled: boolean;
    },
    now: Date,
  ): Promise<NotificationPreferencesRow> {
    const { rows } = await sql.query<NotificationPreferencesRow>(
      `UPDATE notification_preferences
       SET email_booking_enabled = $2,
           email_billing_enabled = $3,
           email_learning_enabled = $4,
           email_marketing_enabled = $5,
           version = version + 1,
           updated_at = $6
       WHERE user_id = $1
       RETURNING ${PREFERENCE_COLUMNS}`,
      [
        userId,
        patch.email_booking_enabled,
        patch.email_billing_enabled,
        patch.email_learning_enabled,
        patch.email_marketing_enabled,
        now,
      ],
    );
    if (!rows[0]) throw new Error('Failed to update notification_preferences row');
    return rows[0];
  }
}
