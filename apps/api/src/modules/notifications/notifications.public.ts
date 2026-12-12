import { randomUUID } from 'node:crypto';
import type { SqlClient } from '../../shared/database/database';
import {
  buildCompactPayload,
  REALTIME_NOTIFY_CHANNEL,
} from '../../shared/realtime/realtime-bus.service';
import { formatLessonTimeInTimezone, isValidIanaTimezone } from '../scheduling/scheduling.policy';
import type { Lesson } from '../scheduling/scheduling.public';
import {
  enqueueEmailOutboxRow,
  isEmailCategoryEnabled,
  type OutboxEmailCategory,
} from './infrastructure/email-outbox.repository';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const NOTIFICATION_ENTITY_TYPES = [
  'lesson',
  'chat_thread',
  'assignment',
  'exam_attempt',
  'dispute',
  'ticket',
  'enrollment',
  'broadcast',
] as const;

export type NotificationEntityType = (typeof NOTIFICATION_ENTITY_TYPES)[number];

const UUID_REGEX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function sanitizeActionUrl(candidate: string | null | undefined): string | null {
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.length > 512) return null;
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null;
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return null;
  return trimmed;
}

function readUuid(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = UUID_REGEX.exec(value);
  return match ? match[0] : null;
}

export function inferNotificationDeepLink(input: {
  dedupeKey: string;
  lessonId?: string | null | undefined;
  actionUrl?: string | null | undefined;
  entityType?: NotificationEntityType | null | undefined;
  entityId?: string | null | undefined;
  payload?: Record<string, unknown> | undefined;
}): {
  actionUrl: string | null;
  entityType: NotificationEntityType | null;
  entityId: string | null;
} {
  const explicitUrl = sanitizeActionUrl(input.actionUrl);
  if (input.actionUrl !== undefined && explicitUrl === null) {
    // Caller supplied an unsafe/invalid URL -> strip it strictly
    return {
      actionUrl: null,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
    };
  }

  let entityType: NotificationEntityType | null = input.entityType ?? null;
  let entityId: string | null = input.entityId ?? null;
  let actionUrl: string | null = explicitUrl;

  const key = input.dedupeKey;
  const keyLower = key.toLowerCase();

  if (!entityType) {
    if (keyLower.startsWith('chat_message:') || keyLower.includes(':chat:')) {
      entityType = 'chat_thread';
      entityId ??= readUuid(input.payload?.thread_id) ?? readUuid(key);
    } else if (keyLower.startsWith('support_ticket:') || keyLower.includes('ticket:')) {
      entityType = 'ticket';
      entityId ??= readUuid(input.payload?.ticket_id) ?? readUuid(key);
    } else if (
      keyLower.startsWith('assignment:') ||
      keyLower.startsWith('submission:') ||
      keyLower.startsWith('revision:')
    ) {
      entityType = 'assignment';
      entityId ??= readUuid(input.payload?.assignment_id) ?? readUuid(key);
    } else if (keyLower.startsWith('exam') || keyLower.includes(':exam')) {
      entityType = 'exam_attempt';
      entityId ??= readUuid(input.payload?.attempt_id) ?? readUuid(key);
    } else if (keyLower.includes('dispute') || keyLower.includes('teacher_no_show')) {
      entityType = 'dispute';
      entityId ??= readUuid(input.payload?.dispute_id) ?? readUuid(key) ?? input.lessonId ?? null;
    } else if (keyLower.startsWith('broadcast:')) {
      entityType = 'broadcast';
      entityId ??= readUuid(key);
    } else if (input.lessonId) {
      entityType = 'lesson';
      entityId ??= input.lessonId;
    } else if (keyLower.startsWith('enrollment')) {
      entityType = 'enrollment';
      entityId ??= readUuid(key);
    }
  }

  if (!actionUrl) {
    if (entityType === 'chat_thread') {
      actionUrl = entityId ? `/tin-nhan?thread=${entityId}` : '/tin-nhan';
    } else if (entityType === 'assignment') {
      actionUrl = entityId ? `/bai-tap/${entityId}` : '/bai-tap';
    } else if (entityType === 'exam_attempt') {
      actionUrl =
        keyLower.includes('needs_grading') ||
        keyLower.includes('grading') ||
        keyLower.includes(':submitted') ||
        keyLower.includes('teacher')
          ? '/teacher/de-thi'
          : '/student/de-thi';
    } else if (entityType === 'dispute') {
      actionUrl = input.lessonId ? `/lich-hoc/${input.lessonId}` : '/admin/lich-hoc';
    } else if (entityType === 'ticket') {
      actionUrl = '/ho-tro';
    } else if (entityType === 'lesson' && (entityId ?? input.lessonId)) {
      actionUrl = `/lich-hoc/${entityId ?? input.lessonId}`;
    } else if (entityType === 'broadcast') {
      actionUrl = '/thong-bao';
    }
  }

  return {
    actionUrl: sanitizeActionUrl(actionUrl),
    entityType,
    entityId,
  };
}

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
  const due15mMs = startsAtMs - 15 * MINUTE_MS;
  const due15m = new Date(Math.max(now.getTime(), due15mMs));
  const due24hMs = startsAtMs - DAY_MS;
  const schedule24h = due24hMs > now.getTime();
  const schedule15m = startsAtMs > now.getTime();
  const recipients: ReadonlyArray<{ userId: string; role: 'student' | 'teacher' }> = [
    { userId: lesson.student_id, role: 'student' },
    { userId: lesson.teacher_id, role: 'teacher' },
  ];
  for (const { userId, role } of recipients) {
    const tz = await recipientTimezone(tx, userId, role);
    const formattedTime = formatLessonTimeForTimezone(lesson.starts_at, tz);
    const detailUrl =
      role === 'student' ? `/student/lich-hoc/${lesson.id}` : `/teacher/buoi-hoc/${lesson.id}`;
    const classroomUrl =
      role === 'student' ? `/student/lop-hoc/${lesson.id}` : `/teacher/lop-hoc/${lesson.id}`;
    if (schedule24h) {
      await tx.query(
        `INSERT INTO notifications(id,user_id,lesson_id,dedupe_key,title,body,due_at,action_url,entity_type,entity_id)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,'lesson',$3) ON CONFLICT(dedupe_key) DO NOTHING`,
        [
          randomUUID(),
          userId,
          lesson.id,
          `lesson:${lesson.id}:reminder:24h:${userId}`,
          'Nhắc lịch học (trước 24 giờ)',
          `Bạn có một buổi học sau 24 giờ nữa, bắt đầu lúc ${formattedTime}.`,
          new Date(due24hMs),
          detailUrl,
        ],
      );
    }
    await tx.query(
      `INSERT INTO notifications(id,user_id,lesson_id,dedupe_key,title,body,due_at,action_url,entity_type,entity_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,'lesson',$3) ON CONFLICT(dedupe_key) DO NOTHING`,
      [
        randomUUID(),
        userId,
        lesson.id,
        `lesson:${lesson.id}:reminder:${userId}`,
        'Nhắc lịch học',
        `Bạn có một buổi học sắp bắt đầu lúc ${formattedTime}.`,
        due60m,
        detailUrl,
      ],
    );
    if (schedule15m) {
      await tx.query(
        `INSERT INTO notifications(id,user_id,lesson_id,dedupe_key,title,body,due_at,action_url,entity_type,entity_id)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,'lesson',$3) ON CONFLICT(dedupe_key) DO NOTHING`,
        [
          randomUUID(),
          userId,
          lesson.id,
          `lesson:${lesson.id}:preclass_15m:${userId}`,
          'Phòng học sắp mở (còn 15 phút)',
          `Buổi học bắt đầu lúc ${formattedTime}. Phòng học trực tuyến 1-1 đã sẵn sàng để bạn vào lớp.`,
          due15m,
          classroomUrl,
        ],
      );
    }
  }
}
export async function scheduleSpacedReview(tx: SqlClient, lesson: Lesson): Promise<void> {
  if (lesson.status !== 'completed' || !lesson.ended_at) return;
  const due = new Date(new Date(lesson.ended_at).getTime() + DAY_MS);
  await tx.query(
    `INSERT INTO notifications(id,user_id,lesson_id,dedupe_key,title,body,due_at,action_url,entity_type,entity_id)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,'lesson',$3) ON CONFLICT(dedupe_key) DO NOTHING`,
    [
      randomUUID(),
      lesson.student_id,
      lesson.id,
      `lesson:${lesson.id}:spaced_24h:${lesson.student_id}`,
      'Ôn tập sau buổi học',
      'Đã 24 giờ sau buổi học. Hãy xem lại các lỗi cần sửa và cụm từ ghi nhớ trong nhận xét.',
      due,
      `/student/lich-hoc/${lesson.id}`,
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
  actionUrl?: string | null | undefined;
  entityType?: NotificationEntityType | null | undefined;
  entityId?: string | null | undefined;
  payload?: Record<string, unknown> | undefined;
}

export async function deliverNotification(
  tx: SqlClient,
  input: InstantNotification,
): Promise<string | null> {
  const link = inferNotificationDeepLink({
    dedupeKey: input.dedupeKey,
    lessonId: input.lessonId,
    actionUrl: input.actionUrl,
    entityType: input.entityType,
    entityId: input.entityId,
    payload: input.payload,
  });
  const res = await tx.query<{ id: string }>(
    `INSERT INTO notifications(id,user_id,lesson_id,dedupe_key,title,body,due_at,status,delivered_at,action_url,entity_type,entity_id)
     VALUES($1,$2,$3,$4,$5,$6,$7,'delivered',$7,$8,$9,$10) ON CONFLICT(dedupe_key) DO NOTHING RETURNING id`,
    [
      randomUUID(),
      input.userId,
      input.lessonId ?? null,
      input.dedupeKey,
      input.title,
      input.body,
      input.now,
      link.actionUrl,
      link.entityType,
      link.entityId,
    ],
  );
  const insertedId = res.rows[0]?.id ?? null;
  if (insertedId) {
    // PostgreSQL delivers pg_notify strictly after transaction COMMIT (and drops it on ROLLBACK).
    const payload = buildCompactPayload({
      id: randomUUID(),
      user_id: input.userId,
      event: 'notification.created',
      data: {
        notification_id: insertedId,
        lesson_id: input.lessonId ?? null,
        title: input.title,
        body: input.body.slice(0, 240),
        action_url: link.actionUrl,
        entity_type: link.entityType,
        entity_id: link.entityId,
      },
      emitted_at: input.now.toISOString(),
    });
    await tx.query('SELECT pg_notify($1, $2)', [REALTIME_NOTIFY_CHANNEL, payload]);
  }
  return insertedId;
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
  const link = inferNotificationDeepLink({
    dedupeKey: input.dedupeKey,
    lessonId: input.lessonId,
    actionUrl: input.actionUrl,
    entityType: input.entityType,
    entityId: input.entityId,
    payload: input.payload,
  });
  await deliverNotification(tx, {
    userId: input.userId,
    lessonId: input.lessonId,
    dedupeKey: input.dedupeKey,
    title: input.title,
    body: input.body,
    now: input.now,
    actionUrl: input.actionUrl,
    entityType: input.entityType,
    entityId: input.entityId,
    payload: input.payload,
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
      ...(link.actionUrl ? { action_url: link.actionUrl } : {}),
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
    actionUrl?: string | null | undefined;
    entityType?: NotificationEntityType | null | undefined;
    entityId?: string | null | undefined;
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
      actionUrl: input.actionUrl,
      entityType: input.entityType,
      entityId: input.entityId,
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
    permissions: ['quality.view', 'scheduling.view', 'scheduling.manage'],
    actionUrl: `/admin/buoi-hoc/${lesson.id}`,
    entityType: 'lesson',
    entityId: lesson.id,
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
    permissions: ['quality.view', 'scheduling.view', 'scheduling.manage'],
    actionUrl: `/admin/buoi-hoc/${lesson.id}`,
    entityType: 'lesson',
    entityId: lesson.id,
  });
}
export async function cancelLessonReminders(
  tx: SqlClient,
  lessonId: string,
  scope: 'all' | 'reminder' = 'all',
): Promise<void> {
  if (scope === 'reminder') {
    await tx.query(
      `UPDATE notifications SET status='cancelled' WHERE lesson_id=$1 AND status='pending' AND (dedupe_key LIKE $2 OR dedupe_key LIKE $3)`,
      [lessonId, `lesson:${lessonId}:reminder:%`, `lesson:${lessonId}:preclass_15m:%`],
    );
    return;
  }
  await tx.query(
    `UPDATE notifications SET status='cancelled' WHERE lesson_id=$1 AND status='pending'`,
    [lessonId],
  );
}
