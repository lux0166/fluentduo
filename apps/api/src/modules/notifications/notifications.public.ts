import { randomUUID } from 'node:crypto';
import type { SqlClient } from '../../shared/database/database';
import type { Lesson } from '../scheduling/scheduling.public';

const DAY_MS = 24 * 60 * 60 * 1000;

export async function scheduleLessonReminders(
  tx: SqlClient,
  lesson: Lesson,
  now: Date,
): Promise<void> {
  const due = new Date(
    Math.max(now.getTime(), new Date(lesson.starts_at).getTime() - 60 * 60 * 1000),
  );
  for (const userId of [lesson.student_id, lesson.teacher_id])
    await tx.query(
      `INSERT INTO notifications(id,user_id,lesson_id,dedupe_key,title,body,due_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(dedupe_key) DO NOTHING`,
      [
        randomUUID(),
        userId,
        lesson.id,
        `lesson:${lesson.id}:reminder:${userId}`,
        'Nhắc lịch học',
        'Bạn có một buổi học sắp bắt đầu.',
        due,
      ],
    );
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

export async function deliverAdminNotification(
  tx: SqlClient,
  input: {
    lessonId?: string | null | undefined;
    dedupePrefix: string;
    title: string;
    body: string;
    now: Date;
  },
): Promise<void> {
  const admins = (
    await tx.query<{ id: string }>(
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
