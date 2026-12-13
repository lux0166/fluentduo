import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../../shared/database/database';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Pagination } from '../../shared/database/pagination';
import type { Actor } from '../../shared/authorization/actor';
import {
  isAdminWithAnyPermission,
  isAdminWithPermission,
  requireRole,
} from '../../shared/authorization/actor';
import { AppError, required } from '../../shared/errors/app-error';
import { PlatformSettingsService } from '../admin/platform-settings.service';
import { decryptSecret, deriveAiSettingsKey, encryptSecret } from '../ai/domain/secret-box';
import { appendAudit } from '../audit/audit.public';
import { firstPurchaseBooking } from '../academics/first-purchase.policy';
import type { LessonDisputeSummaryRow } from './disputes.service';
import { formatStudentScheduleIcs, formatTeacherScheduleIcs } from './ics.formatter';
import type { IcsLessonEvent, IcsStudentLessonEvent } from './ics.formatter';
import { LessonRepository } from './lesson.repository';
import { canManageLesson, LESSON_COLUMNS, lessonFor } from './scheduling.public';
import type { Lesson } from './scheduling.public';
import type { lessonQuery, teacherIcsQuery } from './scheduling.dto';
import {
  bookingWindow,
  cancellationKind,
  checkRescheduleAllowed,
  DISPUTE_WINDOW_MS,
  HOUR_MS,
  LESSON_REASON_MAX_LENGTH,
  MINUTE_MS,
  resolveSchedulingPolicyMs,
  TEACHER_NOSHOW_REPORT_WINDOW_MS,
} from './scheduling.policy';

export const MAX_ICS_EXPORT_LESSONS = 2500;

@Injectable()
export class LessonQueryService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(LessonRepository) private readonly lessons: LessonRepository,
    @Optional()
    @Inject(PlatformSettingsService)
    private readonly platformSettings?: PlatformSettingsService,
    @Optional() @Inject(AppConfig) private readonly config?: AppConfig,
  ) {}
  async detail(actor: Actor, id: string) {
    const policyConfig = await this.platformSettings?.getSchedulingPolicy();
    const policyMs = resolveSchedulingPolicyMs(policyConfig);
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const lesson = await lessonFor(tx, actor, id);
      const now = this.clock.now();
      const staff = canManageLesson(actor, lesson);
      const student = actor.roles.includes('student') && actor.id === lesson.student_id;
      const canReadFeedback =
        isAdminWithAnyPermission(actor, 'scheduling.view', 'scheduling.manage', 'quality.view') ||
        student;
      const flags = (
        await tx.query<{ has_notes: boolean; has_feedback: boolean }>(
          `SELECT
            EXISTS(SELECT 1 FROM lesson_notes WHERE lesson_id=$1) AS has_notes,
            CASE WHEN $2 THEN EXISTS(SELECT 1 FROM lesson_feedback WHERE lesson_id=$1) ELSE false END AS has_feedback`,
          [lesson.id, canReadFeedback],
        )
      ).rows[0];
      const scheduled = lesson.status === 'scheduled';
      const enrollment = (
        await tx.query<{ status: string; mentor_id: string; course_title_snapshot: string }>(
          'SELECT status,mentor_id,course_title_snapshot FROM enrollments WHERE id=$1',
          [lesson.enrollment_id],
        )
      ).rows[0];
      const teacherRow = (
        await tx.query<{ display_name: string }>('SELECT display_name FROM users WHERE id=$1', [
          lesson.teacher_id,
        ])
      ).rows[0];
      const studentRow =
        lesson.student_id === lesson.teacher_id
          ? teacherRow
          : (
              await tx.query<{ display_name: string }>(
                'SELECT display_name FROM users WHERE id=$1',
                [lesson.student_id],
              )
            ).rows[0];
      const disputeRow = (
        await tx.query<LessonDisputeSummaryRow>(
          `SELECT d.id, d.lesson_id, d.raised_by, d.reason_code, d.description, d.evidence_urls,
                  d.status, d.resolution_note, d.resolved_by, d.resolved_at,
                  cm.dispute_action AS credit_action, d.version, d.created_at
           FROM lesson_disputes d
           LEFT JOIN credit_movements cm ON cm.dispute_id = d.id
           WHERE d.lesson_id = $1`,
          [lesson.id],
        )
      ).rows[0];
      const isSchedulingAdmin = isAdminWithPermission(actor, 'scheduling.manage');
      const nowMs = now.getTime();
      const startsAtMs = new Date(lesson.starts_at).getTime();
      const endsAtMs = new Date(lesson.ends_at).getTime();
      const noShowWindowStart = startsAtMs + policyMs.noshowGraceMs;
      const noShowWindowEnd = noShowWindowStart + TEACHER_NOSHOW_REPORT_WINDOW_MS;
      const disputeWindowEnd = endsAtMs + DISPUTE_WINDOW_MS;
      const canReportTeacherNoShow =
        !disputeRow &&
        scheduled &&
        (isSchedulingAdmin || (student && nowMs >= noShowWindowStart && nowMs <= noShowWindowEnd));
      const isPastScheduled = scheduled && nowMs > endsAtMs;
      const canOpenDispute =
        !disputeRow &&
        student &&
        (lesson.status === 'completed' || lesson.status === 'no_show' || isPastScheduled) &&
        nowMs <= disputeWindowEnd;
      const disputeWindowEndsAt = isPastScheduled
        ? new Date(disputeWindowEnd).toISOString()
        : scheduled
          ? new Date(noShowWindowEnd).toISOString()
          : lesson.status === 'completed' || lesson.status === 'no_show'
            ? new Date(disputeWindowEnd).toISOString()
            : null;
      let cancelMode: 'release' | 'consume' | null = null;
      let rescheduleBlock: string | null = null;
      const mentorRequired =
        lesson.lesson_kind === 'diagnostic' ||
        (scheduled &&
          (staff || student) &&
          (await firstPurchaseBooking(tx, lesson.enrollment_id))?.mentor_required);
      if (scheduled && (staff || student)) {
        try {
          cancelMode = cancellationKind(
            !staff,
            new Date(lesson.starts_at),
            now,
            true,
            policyConfig,
          );
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
        }
        if (
          enrollment?.status !== 'active' ||
          !(await this.lessons.activeUserWithRole(tx, lesson.student_id, 'student'))
        )
          rescheduleBlock = 'INVALID_STATE';
        else {
          try {
            checkRescheduleAllowed(
              {
                isStaff: staff,
                oldStartsAt: new Date(lesson.starts_at),
                now,
                rescheduleCount: lesson.reschedule_count,
              },
              policyConfig,
            );
          } catch (error) {
            if (!(error instanceof AppError)) throw error;
            rescheduleBlock =
              error.code === 'RESCHEDULE_WINDOW_CLOSED' &&
              now.getTime() >= new Date(lesson.starts_at).getTime()
                ? 'INVALID_STATE'
                : error.code;
          }
        }
      }
      const window = bookingWindow(now, policyConfig);
      return {
        ...lesson,
        has_notes: flags?.has_notes ?? false,
        ...(canReadFeedback && { has_feedback: flags?.has_feedback ?? false }),
        ...(enrollment?.course_title_snapshot && {
          course_title_snapshot: enrollment.course_title_snapshot,
        }),
        ...(studentRow?.display_name && {
          student_display_name: studentRow.display_name,
        }),
        ...(teacherRow?.display_name && {
          teacher_display_name: teacherRow.display_name,
        }),
        dispute: disputeRow ?? null,
        actions: {
          cancellation: cancelMode,
          can_reschedule: scheduled && (staff || student) && rescheduleBlock === null,
          reschedule_block: rescheduleBlock,
          reschedule_limit: staff ? null : policyMs.maxStudentReschedules,
          reschedule_notice_hours: staff ? null : policyMs.rescheduleNoticeMs / HOUR_MS,
          refund_notice_hours: staff ? null : policyMs.refundNoticeMs / HOUR_MS,
          noshow_grace_minutes: Math.round(policyMs.noshowGraceMs / MINUTE_MS),
          reschedule_teacher_id:
            staff && !isSchedulingAdmin
              ? lesson.teacher_id
              : mentorRequired
                ? (enrollment?.mentor_id ?? null)
                : null,
          can_edit_meeting: staff && scheduled,
          can_report_teacher_no_show: canReportTeacherNoShow,
          can_open_dispute: canOpenDispute,
          dispute_window_ends_at: disputeWindowEndsAt,
          reason_max_length: LESSON_REASON_MAX_LENGTH,
          earliest_slot: window.earliest.toISOString(),
          latest_slot: window.latest.toISOString(),
        },
      };
    });
  }
  async list(actor: Actor, input: z.infer<typeof lessonQuery>) {
    const policy = resolveSchedulingPolicyMs(await this.platformSettings?.getSchedulingPolicy());
    const start = new Date(input.from),
      end = new Date(input.to);
    if (end <= start || end.getTime() - start.getTime() > policy.maxAdvanceMs)
      throw new AppError(422, 'INVALID_TIME_RANGE');
    const scope = `lessons:${actor.id}:${input.from}:${input.to}:${input.status ?? ''}${input.teacher_id ? ':' + input.teacher_id : ''}${input.enrollment_id ? ':e:' + input.enrollment_id : ''}`;
    const c = this.pages.read(input.cursor, scope);
    const columns = LESSON_COLUMNS.split(',')
      .map((column) =>
        column === 'created_at'
          ? `to_char(l.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`
          : `l.${column}`,
      )
      .join(',');
    const admin = isAdminWithAnyPermission(actor, 'scheduling.view', 'scheduling.manage');
    const rows = (
      await this.db.query<
        Lesson & {
          has_notes: boolean;
          course_title_snapshot: string;
          student_display_name?: string;
          teacher_display_name?: string;
        }
      >(
        `SELECT ${columns}, e.course_title_snapshot,
           CASE WHEN $1 THEN s.display_name ELSE NULL END AS student_display_name,
           CASE WHEN $1 THEN t.display_name ELSE NULL END AS teacher_display_name,
           EXISTS(SELECT 1 FROM lesson_notes n WHERE n.lesson_id=l.id) AS has_notes
         FROM lesson_details l
         JOIN enrollments e ON e.id=l.enrollment_id
         JOIN users s ON s.id=l.student_id
         JOIN users t ON t.id=l.teacher_id
         WHERE ($1 OR (l.teacher_id=$2 AND $3) OR (l.student_id=$2 AND $4)) AND l.starts_at<$6 AND l.ends_at>$5 AND ($7::text IS NULL OR l.status=$7) AND ($8::timestamptz IS NULL OR (l.created_at,l.id)<($8::timestamptz,$9::uuid)) AND ($10::uuid IS NULL OR l.teacher_id=$10) AND ($11::uuid IS NULL OR l.enrollment_id=$11)
         ORDER BY l.created_at DESC,l.id DESC LIMIT $12`,
        [
          admin,
          actor.id,
          actor.roles.includes('teacher'),
          actor.roles.includes('student'),
          start,
          end,
          input.status ?? null,
          c?.created_at ?? null,
          c?.id ?? null,
          input.teacher_id ?? null,
          input.enrollment_id ?? null,
          input.limit + 1,
        ],
      )
    ).rows.map(({ student_display_name, teacher_display_name, ...row }) => ({
      ...row,
      ...(admin && student_display_name && { student_display_name }),
      ...(admin && teacher_display_name && { teacher_display_name }),
    }));
    return this.pages.page(rows, input.limit, scope);
  }
  async exportTeacherIcs(actor: Actor, input: z.infer<typeof teacherIcsQuery>) {
    requireRole(actor, 'teacher');
    const start = new Date(input.from);
    const end = new Date(input.to);
    if (end <= start || end.getTime() - start.getTime() > 90 * 24 * HOUR_MS) {
      throw new AppError(422, 'INVALID_TIME_RANGE');
    }
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const permission = await tx.query(
        `SELECT u.id FROM users u JOIN user_roles r ON r.user_id=u.id
         WHERE u.id=$1 AND u.status='active' AND NOT u.must_change_password AND r.role='teacher'`,
        [actor.id],
      );
      if (!permission.rows.length) throw new AppError(403, 'FORBIDDEN');
      const rows = (
        await tx.query<IcsLessonEvent>(
          `SELECT l.id, l.starts_at, l.ends_at, s.display_name AS student_name,
                  e.course_title_snapshot AS course_title, l.lesson_kind, l.status,
                  NULLIF(l.meeting_url, '') AS meeting_url
           FROM lesson_details l
           JOIN enrollments e ON e.id = l.enrollment_id
           JOIN users s ON s.id = l.student_id
           WHERE l.teacher_id = $1
             AND l.student_id <> $1
             AND l.status NOT IN ('cancelled', 'teacher_no_show')
             AND l.ends_at > $2
             AND l.starts_at < $3
           ORDER BY l.starts_at ASC, l.id ASC
           LIMIT $4`,
          [actor.id, start, end, MAX_ICS_EXPORT_LESSONS + 1],
        )
      ).rows;
      if (rows.length > MAX_ICS_EXPORT_LESSONS) {
        throw new AppError(422, 'INVALID_TIME_RANGE');
      }
      return {
        filename: `fluentduo-schedule-${start.toISOString().slice(0, 10)}.ics`,
        body: formatTeacherScheduleIcs(rows, this.clock.now()),
      };
    });
  }
  async exportStudentIcs(actor: Actor, input: z.infer<typeof teacherIcsQuery>) {
    requireRole(actor, 'student');
    const start = new Date(input.from);
    const end = new Date(input.to);
    if (end <= start || end.getTime() - start.getTime() > 90 * 24 * HOUR_MS) {
      throw new AppError(422, 'INVALID_TIME_RANGE');
    }
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const permission = await tx.query(
        `SELECT u.id FROM users u JOIN user_roles r ON r.user_id=u.id
         WHERE u.id=$1 AND u.status='active' AND NOT u.must_change_password AND r.role='student'`,
        [actor.id],
      );
      if (!permission.rows.length) throw new AppError(403, 'FORBIDDEN');
      const rows = (
        await tx.query<IcsStudentLessonEvent>(
          `SELECT l.id, l.starts_at, l.ends_at, t.display_name AS teacher_name,
                  e.course_title_snapshot AS course_title, l.lesson_kind, l.status,
                  NULLIF(l.meeting_url, '') AS meeting_url
           FROM lesson_details l
           JOIN enrollments e ON e.id = l.enrollment_id
           JOIN users t ON t.id = l.teacher_id
           WHERE l.student_id = $1
             AND l.status NOT IN ('cancelled', 'teacher_no_show')
             AND l.ends_at > $2
             AND l.starts_at < $3
           ORDER BY l.starts_at ASC, l.id ASC
           LIMIT $4`,
          [actor.id, start, end, MAX_ICS_EXPORT_LESSONS + 1],
        )
      ).rows;
      if (rows.length > MAX_ICS_EXPORT_LESSONS) {
        throw new AppError(422, 'INVALID_TIME_RANGE');
      }
      return {
        filename: `fluentduo-student-schedule-${start.toISOString().slice(0, 10)}.ics`,
        body: formatStudentScheduleIcs(rows, this.clock.now()),
      };
    });
  }

  private calendarTokenEncryptionKey(): Buffer {
    if (!this.config) {
      throw new AppError(500, 'CONFIGURATION_ERROR');
    }
    return deriveAiSettingsKey(this.config.env);
  }

  private buildCalendarFeedUrls(token: string): { feed_url: string; webcal_url: string } {
    const origin = (this.config?.env.APP_ORIGIN ?? 'https://localhost:8443').replace(/\/$/, '');
    const feedUrl = `${origin}/api/v1/public/calendar-feed/${token}.ics`;
    const webcalUrl = feedUrl.replace(/^https?:\/\//i, 'webcal://');
    return { feed_url: feedUrl, webcal_url: webcalUrl };
  }

  private async assertActiveStudent(studentId: string): Promise<void> {
    const ok = await this.db.query(
      `SELECT u.id
       FROM users u
       JOIN student_profiles sp ON sp.user_id = u.id
       JOIN user_roles r ON r.user_id = u.id AND r.role = 'student'
       WHERE u.id = $1 AND u.status = 'active' AND NOT u.must_change_password`,
      [studentId],
    );
    if (!ok.rowCount) throw new AppError(403, 'FORBIDDEN');
  }

  async getOrCreateStudentCalendarFeedToken(actor: Actor) {
    requireRole(actor, 'student');
    await this.assertActiveStudent(actor.id);
    const key = this.calendarTokenEncryptionKey();
    const now = this.clock.now();

    const readRow = async () =>
      (
        await this.db.query<{
          encrypted_token: string;
          created_at: Date;
          rotated_at: Date;
        }>(
          `SELECT encrypted_token, created_at, rotated_at
           FROM student_calendar_tokens
           WHERE student_id = $1`,
          [actor.id],
        )
      ).rows[0];

    let existing = await readRow();
    if (!existing) {
      const rawToken = randomBytes(32).toString('base64url');
      const tokenHash = createHash('sha256').update(rawToken).digest('hex');
      const encrypted = encryptSecret(rawToken, key);
      await this.db.query(
        `INSERT INTO student_calendar_tokens(student_id, token_hash, encrypted_token, created_at, rotated_at)
         VALUES($1, $2, $3, $4, $4)
         ON CONFLICT (student_id) DO NOTHING`,
        [actor.id, tokenHash, encrypted, now],
      );
      existing = required(await readRow());
    }

    const token = decryptSecret(existing.encrypted_token, key);
    return {
      token,
      ...this.buildCalendarFeedUrls(token),
      created_at: new Date(existing.created_at).toISOString(),
      rotated_at: new Date(existing.rotated_at).toISOString(),
    };
  }

  async rotateStudentCalendarFeedToken(actor: Actor) {
    requireRole(actor, 'student');
    await this.assertActiveStudent(actor.id);
    const key = this.calendarTokenEncryptionKey();
    const now = this.clock.now();
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const encrypted = encryptSecret(rawToken, key);

    const saved = await this.db.transaction(async (tx) => {
      const row = required(
        (
          await tx.query<{ created_at: Date; rotated_at: Date }>(
            `INSERT INTO student_calendar_tokens(student_id, token_hash, encrypted_token, created_at, rotated_at)
             VALUES($1, $2, $3, $4, $4)
             ON CONFLICT (student_id) DO UPDATE SET
               token_hash = EXCLUDED.token_hash,
               encrypted_token = EXCLUDED.encrypted_token,
               rotated_at = EXCLUDED.rotated_at
             RETURNING created_at, rotated_at`,
            [actor.id, tokenHash, encrypted, now],
          )
        ).rows[0],
      );
      await appendAudit(
        tx,
        actor,
        'student_calendar_feed.rotated',
        'student_calendar_token',
        actor.id,
      );
      return row;
    });

    return {
      token: rawToken,
      ...this.buildCalendarFeedUrls(rawToken),
      created_at: new Date(saved.created_at).toISOString(),
      rotated_at: new Date(saved.rotated_at).toISOString(),
    };
  }

  async publicStudentCalendarFeedIcs(tokenFile: string) {
    if (!tokenFile.endsWith('.ics')) {
      throw new AppError(404, 'NOT_FOUND');
    }
    const rawToken = tokenFile.slice(0, -4);
    if (rawToken.length < 16 || rawToken.length > 200 || !/^[A-Za-z0-9_-]+$/.test(rawToken)) {
      throw new AppError(404, 'NOT_FOUND');
    }
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const now = this.clock.now();
    const from = new Date(now.getTime() - 24 * HOUR_MS);
    const to = new Date(now.getTime() + 180 * 24 * HOUR_MS);

    const owner = (
      await this.db.query<{ student_id: string }>(
        `SELECT t.student_id
         FROM student_calendar_tokens t
         JOIN users u ON u.id = t.student_id
         JOIN user_roles r ON r.user_id = u.id AND r.role = 'student'
         WHERE t.token_hash = $1 AND u.status = 'active'`,
        [tokenHash],
      )
    ).rows[0];
    if (!owner) {
      throw new AppError(404, 'NOT_FOUND');
    }

    await this.db
      .query('UPDATE student_calendar_tokens SET last_accessed_at = $2 WHERE student_id = $1', [
        owner.student_id,
        now,
      ])
      .catch(() => undefined);

    const rows = (
      await this.db.query<IcsStudentLessonEvent>(
        `SELECT l.id, l.starts_at, l.ends_at, t.display_name AS teacher_name,
                e.course_title_snapshot AS course_title, l.lesson_kind, l.status,
                NULLIF(l.meeting_url, '') AS meeting_url
         FROM lesson_details l
         JOIN enrollments e ON e.id = l.enrollment_id
         JOIN users t ON t.id = l.teacher_id
         WHERE l.student_id = $1
           AND l.status NOT IN ('cancelled', 'teacher_no_show')
           AND l.ends_at > $2
           AND l.starts_at < $3
         ORDER BY l.starts_at ASC, l.id ASC
         LIMIT $4`,
        [owner.student_id, from, to, MAX_ICS_EXPORT_LESSONS],
      )
    ).rows;

    return {
      filename: 'fluentduo-student-schedule.ics',
      body: formatStudentScheduleIcs(rows, now),
    };
  }
}
