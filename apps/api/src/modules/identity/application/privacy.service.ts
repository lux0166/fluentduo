import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import { AppError, required } from '../../../shared/errors/app-error';
import { R2StorageService } from '../../../shared/storage/r2-storage.service';
import { appendAudit } from '../../audit/audit.public';

const EXPORT_TTL_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface PrivacyRequestRow {
  id: string;
  user_id: string;
  kind: 'export' | 'anonymize_delete';
  status: 'pending' | 'processing' | 'completed' | 'rejected';
  export_r2_key: string | null;
  expires_at: string | null;
  completed_at: string | null;
  created_at: string;
}

const TS = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${alias}`;

const PRIVACY_SELECT = `id, user_id, kind, status, export_r2_key,
  CASE WHEN expires_at IS NULL THEN NULL ELSE to_char(expires_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS expires_at,
  CASE WHEN completed_at IS NULL THEN NULL ELSE to_char(completed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS completed_at,
  ${TS('created_at', 'created_at')}`;

@Injectable()
export class PrivacyService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Optional() @Inject(R2StorageService) private readonly storage?: R2StorageService,
  ) {}

  async listRequests(actor: Actor): Promise<{ items: PrivacyRequestRow[] }> {
    const rows = (
      await this.db.query<PrivacyRequestRow>(
        `SELECT ${PRIVACY_SELECT}
         FROM privacy_requests
         WHERE user_id = $1
         ORDER BY created_at DESC, id DESC
         LIMIT 50`,
        [actor.id],
      )
    ).rows;
    return { items: rows };
  }

  async createExport(actor: Actor): Promise<PrivacyRequestRow> {
    const now = this.clock.now();
    const expiresAt = new Date(now.getTime() + EXPORT_TTL_DAYS * DAY_MS);
    const requestId = randomUUID();

    const exportPayload = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const userRow = required(
        (
          await tx.query<{
            id: string;
            email: string;
            display_name: string;
            status: string;
            created_at: Date;
          }>(`SELECT id, email, display_name, status, created_at FROM users WHERE id = $1`, [
            actor.id,
          ])
        ).rows[0],
      );

      const studentProfile = await tx.query(
        `SELECT user_id, contact, target_description, timezone, weekly_study_goal_days,
                cefr_target, to_char(target_deadline, 'YYYY-MM-DD') AS target_deadline, preferred_skills
         FROM student_profiles WHERE user_id = $1`,
        [actor.id],
      );
      const teacherProfile = await tx.query(
        `SELECT user_id, bio, headline, specialties, experience_years, timezone, languages,
                is_listed_publicly
         FROM teacher_profiles WHERE user_id = $1`,
        [actor.id],
      );
      const enrollments = await tx.query(
        `SELECT id, student_id, mentor_id, course_id, course_title_snapshot,
                package_units_snapshot, agreed_price_vnd, status, created_at
         FROM enrollments
         WHERE student_id = $1 OR mentor_id = $1
         ORDER BY created_at DESC`,
        [actor.id],
      );
      const lessons = await tx.query(
        `SELECT id, enrollment_id, student_id, teacher_id, starts_at, ends_at,
                duration_minutes, status, lesson_kind
         FROM lesson_details
         WHERE student_id = $1 OR teacher_id = $1
         ORDER BY starts_at DESC
         LIMIT 500`,
        [actor.id],
      );
      const submissions = await tx.query(
        `SELECT id, assignment_id, student_id, answer_text, score, feedback, submitted_at, reviewed_at
         FROM submission_details
         WHERE student_id = $1
         ORDER BY submitted_at DESC
         LIMIT 500`,
        [actor.id],
      );
      const certificates = await tx.query(
        `SELECT id, certificate_code, enrollment_id, student_name_snapshot, course_title_snapshot,
                cefr_achieved, issued_at, revoked_at
         FROM course_certificates
         WHERE student_id = $1
         ORDER BY issued_at DESC`,
        [actor.id],
      );
      const paymentRecords = await tx.query(
        `SELECT p.id, p.enrollment_id, p.amount_vnd, p.credit_units, p.method, p.status,
                p.confirmed_at, p.created_at
         FROM payment_records p
         JOIN enrollments e ON e.id = p.enrollment_id
         WHERE e.student_id = $1
         ORDER BY p.created_at DESC`,
        [actor.id],
      );
      const notifications = await tx.query(
        `SELECT id, title, body, read_at, created_at
         FROM notifications
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 500`,
        [actor.id],
      );
      const supportTickets = await tx.query(
        `SELECT id, ticket_code, category, subject, status, priority, created_at
         FROM support_tickets
         WHERE requester_id = $1
         ORDER BY created_at DESC
         LIMIT 200`,
        [actor.id],
      );

      return {
        exported_at: now.toISOString(),
        expires_at: expiresAt.toISOString(),
        user: {
          ...userRow,
          roles: actor.roles,
          created_at: new Date(userRow.created_at).toISOString(),
        },
        student_profile: studentProfile.rows[0] ?? null,
        teacher_profile: teacherProfile.rows[0] ?? null,
        enrollments: enrollments.rows,
        lessons: lessons.rows,
        submissions: submissions.rows,
        certificates: certificates.rows,
        payment_records: paymentRecords.rows,
        notifications: notifications.rows,
        support_tickets: supportTickets.rows,
      };
    });

    const jsonText = JSON.stringify(exportPayload, null, 2);
    let r2Key: string | null = null;
    if (this.storage?.isEnabled()) {
      const stored = await this.storage.putObject({
        relativeKey: `privacy-exports/${actor.id}/${requestId}.json`,
        body: Buffer.from(jsonText, 'utf8'),
        contentType: 'application/json; charset=utf-8',
      });
      r2Key = stored.key;
    }

    return this.db.transaction(async (tx) => {
      const created = required(
        (
          await tx.query<PrivacyRequestRow>(
            `INSERT INTO privacy_requests (
               id, user_id, kind, status, export_r2_key, export_json, expires_at, completed_at, created_at
             ) VALUES ($1, $2, 'export', 'completed', $3, $4::jsonb, $5, $6, $6)
             RETURNING ${PRIVACY_SELECT}`,
            [requestId, actor.id, r2Key, r2Key ? null : jsonText, expiresAt, now],
          )
        ).rows[0],
      );
      await appendAudit(tx, actor, 'privacy.export_created', 'privacy_request', created.id, {
        storage: r2Key ? 'r2' : 'db_fallback',
      });
      return created;
    });
  }

  async downloadExport(
    actor: Actor,
    requestId: string,
  ): Promise<{ filename: string; body: Buffer }> {
    const row = required(
      (
        await this.db.query<{
          id: string;
          export_r2_key: string | null;
          export_json: unknown;
          expires_at: Date | null;
        }>(
          `SELECT id, export_r2_key, export_json, expires_at
           FROM privacy_requests
           WHERE id = $1 AND user_id = $2 AND kind = 'export' AND status = 'completed'`,
          [requestId, actor.id],
        )
      ).rows[0],
    );

    const now = this.clock.now();
    if (row.expires_at && now.getTime() > new Date(row.expires_at).getTime()) {
      throw new AppError(410, 'EXPORT_EXPIRED');
    }

    if (row.export_r2_key && this.storage?.isEnabled()) {
      const stored = await this.storage.getObject(row.export_r2_key);
      return {
        filename: `fluentduo-data-export-${row.id}.json`,
        body: stored.body,
      };
    }

    if (row.export_json !== null && row.export_json !== undefined) {
      return {
        filename: `fluentduo-data-export-${row.id}.json`,
        body: Buffer.from(JSON.stringify(row.export_json, null, 2), 'utf8'),
      };
    }

    throw new AppError(404, 'NOT_FOUND');
  }

  async requestAnonymizeDelete(actor: Actor): Promise<PrivacyRequestRow> {
    if (actor.roles.includes('admin')) {
      throw new AppError(409, 'ADMIN_DELETION_NOT_ALLOWED');
    }
    const now = this.clock.now();
    const requestId = randomUUID();
    const anonymizedEmail = `deleted-${actor.id}@anonymized.local`;

    return this.db.transaction(async (tx) => {
      const userRow = (
        await tx.query<{ id: string }>(
          `SELECT id FROM users WHERE id = $1 AND status = 'active' FOR UPDATE`,
          [actor.id],
        )
      ).rows[0];
      if (!userRow) {
        throw new AppError(409, 'INVALID_STATE');
      }

      const created = required(
        (
          await tx.query<PrivacyRequestRow>(
            `INSERT INTO privacy_requests (
               id, user_id, kind, status, completed_at, created_at
             ) VALUES ($1, $2, 'anonymize_delete', 'completed', $3, $3)
             RETURNING ${PRIVACY_SELECT}`,
            [requestId, actor.id, now],
          )
        ).rows[0],
      );

      // Scrub PII on users while preserving UUID primary key so financial ledgers and audit trails stay intact
      await tx.query(
        `UPDATE users
         SET email = $2,
             display_name = $3,
             status = 'blocked',
             password_hash = '!anonymized!',
             version = version + 1
         WHERE id = $1`,
        [actor.id, anonymizedEmail, 'Người dùng đã ẩn danh'],
      );

      await tx.query(
        `UPDATE student_profiles
         SET contact = NULL,
             target_description = '',
             cefr_target = NULL,
             target_deadline = NULL,
             preferred_skills = '{}'::text[],
             version = version + 1
         WHERE user_id = $1`,
        [actor.id],
      );

      await tx.query(
        `UPDATE teacher_profiles
         SET bio = '',
             headline = NULL,
             specialties = '',
             profile_url = NULL,
             intro_video_url = NULL,
             default_meeting_url = NULL,
             bank_bin = NULL,
             bank_name = NULL,
             bank_account_number = NULL,
             bank_account_holder = NULL,
             pending_profile_json = NULL,
             is_listed_publicly = FALSE,
             version = version + 1
         WHERE user_id = $1`,
        [actor.id],
      );

      await tx.query('DELETE FROM teacher_external_busy_blocks WHERE teacher_id = $1', [actor.id]);
      await tx.query('DELETE FROM teacher_calendar_connections WHERE teacher_id = $1', [actor.id]);
      await tx.query('DELETE FROM web_push_subscriptions WHERE user_id = $1', [actor.id]);
      await tx.query(
        `UPDATE password_reset_tokens SET used_at = $2 WHERE user_id = $1 AND used_at IS NULL`,
        [actor.id, now],
      );
      await tx.query(
        `UPDATE sessions SET revoked_at = $2 WHERE user_id = $1 AND revoked_at IS NULL`,
        [actor.id, now],
      );

      await appendAudit(tx, actor, 'privacy.account_anonymized', 'privacy_request', created.id, {
        preserved_financial_ledgers: true,
      });

      return created;
    });
  }
}
