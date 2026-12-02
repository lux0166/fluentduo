import { randomUUID } from 'node:crypto';
import type { SqlClient } from '../../shared/database/database';
import { formatLessonTimeInTimezone, isValidIanaTimezone } from '../scheduling/scheduling.policy';
import type { Lesson } from '../scheduling/scheduling.public';
import {
  enqueueEmailOutboxRow,
  isEmailCategoryEnabled,
  type OutboxEmailCategory,
} from './infrastructure/email-outbox.repository';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function formatLessonTimeForTimezone(startsAt: Date | string, ianaTz: string): string {
  return formatLessonTimeInTimezone(startsAt, ianaTz);
}

export function formatVietnamLessonTime(startsAt: Date | string): string {
  return formatLessonTimeInTimezone(startsAt, 'Asia/Ho_Chi_Minh');
}

export async function recipientTimezone(
  tx: SqlClient,
  userId: string,
  roleHint?: 'student' | 'teacher',
): Promise<string> {
  const row = (
    await tx.query<{ timezone: string | null }>(
      roleHint === 'teacher'
        ? `SELECT COALESCE(
             (SELECT timezone FROM teacher_profiles WHERE user_id = $1),
             (SELECT timezone FROM student_profiles WHERE user_id = $1)
           ) AS timezone`
        : `SELECT COALESCE(
             (SELECT timezone FROM student_profiles WHERE user_id = $1),
             (SELECT timezone FROM teacher_profiles WHERE user_id = $1)
           ) AS timezone`,
      [userId],
    )
  ).rows[0];
  return row?.timezone && isValidIanaTimezone(row.timezone) ? row.timezone : 'Asia/Ho_Chi_Minh';
}

export async function scheduleLessonReminders(
  tx: SqlClient,
  lesson: Lesson,
  now: Date,
): Promise<void> {
  const startsAtMs = new Date(lesson.starts_at).getTime();
  const due60m = new Date(Math.max(now.getTime(), startsAtMs - HOUR_MS));
  const due24hMs = startsAtMs - DAY_MS;
  const schedule24h = due24hMs > now.getTime();
  const recipients: ReadonlyArray<{ userId: string; role: 'student' | 'teacher' }> = [
    { userId: lesson.student_id, role: 'student' },
    { userId: lesson.teacher_id, role: 'teacher' },
  ];
  for (const { userId, role } of recipients) {
    const tz = await recipientTimezone(tx, userId, role);
    const formattedTime = formatLessonTimeForTimezone(lesson.starts_at, tz);
    if (schedule24h) {
      await tx.query(
        `INSERT INTO notifications(id,user_id,lesson_id,dedupe_key,title,body,due_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(dedupe_key) DO NOTHING`,
        [
          randomUUID(),
          userId,
          lesson.id,
          `lesson:${lesson.id}:reminder:24h:${userId}`,
          'Nhắc lịch học (trước 24 giờ)',
          `Bạn có một buổi học sau 24 giờ nữa, bắt đầu lúc ${formattedTime}.`,
          new Date(due24hMs),
        ],
      );
    }
    await tx.query(
      `INSERT INTO notifications(id,user_id,lesson_id,dedupe_key,title,body,due_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(dedupe_key) DO NOTHING`,
      [
        randomUUID(),
        userId,
        lesson.id,
        `lesson:${lesson.id}:reminder:${userId}`,
        'Nhắc lịch học',
        `Bạn có một buổi học sắp bắt đầu lúc ${formattedTime}.`,
        due60m,
      ],
    );
  }
}
export async function scheduleSpacedReview(tx: SqlClient, lesson: Lesson): Promise<void> {
  if (lesson.status !== 'completed' || !lesson.ended_at) return;
  const due = new Date(new Date(lesson.ended_at).getTime() + DAY_MS);
  await tx.query(
    `INSERT INTO notifications(id,user_id,lesson_id,dedupe_key,title,body,due_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(dedupe_key) DO NOTHING`,
    [
      randomUUID(),
      lesson.student_id,
      lesson.id,
      `lesson:${lesson.id}:spaced_24h:${lesson.student_id}`,
      'Ôn tập sau buổi học',
      'Đã 24 giờ sau buổi học. Hãy xem lại các lỗi cần sửa và cụm từ ghi nhớ trong nhận xét.',
      due,
    ],
  );
}
export async function cancelPendingSpacedReview(tx: SqlClient, lesson: Lesson): Promise<void> {
  await tx.query(
    `UPDATE notifications SET status='cancelled' WHERE dedupe_key=$1 AND status='pending'`,
    [`lesson:${lesson.id}:spaced_24h:${lesson.student_id}`],
  );
}
export interface InstantNotification {
  userId: string;
  lessonId?: string | null | undefined;
  dedupeKey: string;
  title: string;
  body: string;
  now: Date;
}

export async function deliverNotification(
  tx: SqlClient,
  input: InstantNotification,
): Promise<void> {
  await tx.query(
    `INSERT INTO notifications(id,user_id,lesson_id,dedupe_key,title,body,due_at,status,delivered_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,'delivered',$7) ON CONFLICT(dedupe_key) DO NOTHING`,
    [
      randomUUID(),
      input.userId,
      input.lessonId ?? null,
      input.dedupeKey,
      input.title,
      input.body,
      input.now,
    ],
  );
}

export interface NotificationAndEmailInput extends InstantNotification {
  templateKey: string;
  category: OutboxEmailCategory;
  subject?: string | undefined;
  payload?: Record<string, unknown> | undefined;
  toEmail?: string | undefined;
  bypassPrefs?: boolean | undefined;
}

export async function deliverNotificationAndEmail(
  tx: SqlClient,
  input: NotificationAndEmailInput,
): Promise<void> {
  await deliverNotification(tx, {
    userId: input.userId,
    lessonId: input.lessonId,
    dedupeKey: input.dedupeKey,
    title: input.title,
    body: input.body,
    now: input.now,
  });
  let toEmail = input.toEmail;
  if (!toEmail) {
    const userRow = (
      await tx.query<{ email: string }>('SELECT email FROM users WHERE id=$1', [input.userId])
    ).rows[0];
    toEmail = userRow?.email;
  }
  if (!toEmail) return;
  if (!input.bypassPrefs) {
    const enabled = await isEmailCategoryEnabled(tx, input.userId, input.category);
    if (!enabled) return;
  }
  await enqueueEmailOutboxRow(tx, {
    userId: input.userId,
    toEmail,
    templateKey: input.templateKey,
    subject: input.subject ?? input.title,
    payload: {
      title: input.title,
      body: input.body,
      ...(input.lessonId ? { lesson_id: input.lessonId } : {}),
      ...input.payload,
    },
    dedupeKey: `email:${input.dedupeKey}`,
    now: input.now,
  });
}

export async function deliverAdminNotification(
  tx: SqlClient,
  input: {
    lessonId?: string | null | undefined;
    dedupePrefix: string;
    title: string;
    body: string;
    now: Date;
    permissions?: readonly string[] | undefined;
  },
): Promise<void> {
  const admins = (
    input.permissions && input.permissions.length > 0
      ? await tx.query<{ id: string }>(
          `SELECT DISTINCT u.id
           FROM users u
           JOIN user_roles r ON r.user_id=u.id
           JOIN user_admin_roles uar ON uar.user_id=u.id
           JOIN admin_role_permissions arp ON arp.role_id=uar.role_id
           WHERE r.role='admin' AND u.status='active' AND arp.permission = ANY($1::text[])
           ORDER BY u.id`,
          [input.permissions],
        )
      : await tx.query<{ id: string }>(
          `SELECT u.id FROM users u JOIN user_roles r ON r.user_id=u.id WHERE r.role='admin' AND u.status='active' ORDER BY u.id`,
        )
  ).rows;
  for (const admin of admins) {
    await deliverNotification(tx, {
      userId: admin.id,
      lessonId: input.lessonId ?? null,
      dedupeKey: `${input.dedupePrefix}:${admin.id}`,
      title: input.title,
      body: input.body,
      now: input.now,
    });
  }
}

export async function sendLowFitAlerts(
  tx: SqlClient,
  lesson: Lesson,
  contentFit: number,
  now: Date,
): Promise<void> {
  await deliverAdminNotification(tx, {
    lessonId: lesson.id,
    dedupePrefix: `lesson:${lesson.id}:low_fit_alert`,
    title: 'Cảnh báo mức độ phù hợp nội dung thấp',
    body: `Một buổi học vừa nhận đánh giá mức độ phù hợp nội dung ${contentFit}/5. Vui lòng kiểm tra chất lượng buổi học.`,
    now,
  });
}

export async function sendLowQualityAlerts(
  tx: SqlClient,
  lesson: Lesson,
  scores: { satisfaction: number; contentFit: number },
  now: Date,
): Promise<void> {
  const lowFit = scores.contentFit <= 2;
  const lowSatisfaction = scores.satisfaction <= 2;
  if (!lowFit && !lowSatisfaction) return;
  const title =
    lowFit && lowSatisfaction
      ? 'Cảnh báo chất lượng buổi học thấp'
      : lowFit
        ? 'Cảnh báo mức độ phù hợp nội dung thấp'
        : 'Cảnh báo mức độ hài lòng buổi học thấp';
  const details: string[] = [];
  if (lowSatisfaction) details.push(`mức độ hài lòng ${scores.satisfaction}/5`);
  if (lowFit) details.push(`mức độ phù hợp nội dung ${scores.contentFit}/5`);
  await deliverAdminNotification(tx, {
    lessonId: lesson.id,
    dedupePrefix: `lesson:${lesson.id}:low_quality_alert`,
    title,
    body: `Một buổi học vừa nhận đánh giá ${details.join(' và ')}. Vui lòng kiểm tra chất lượng buổi học.`,
    now,
  });
}
export async function cancelLessonReminders(
  tx: SqlClient,
  lessonId: string,
  scope: 'all' | 'reminder' = 'all',
): Promise<void> {
  if (scope === 'reminder') {
    await tx.query(
      `UPDATE notifications SET status='cancelled' WHERE lesson_id=$1 AND status='pending' AND dedupe_key LIKE $2`,
      [lessonId, `lesson:${lessonId}:reminder:%`],
    );
    return;
  }
  await tx.query(
    `UPDATE notifications SET status='cancelled' WHERE lesson_id=$1 AND status='pending'`,
    [lessonId],
  );
}
