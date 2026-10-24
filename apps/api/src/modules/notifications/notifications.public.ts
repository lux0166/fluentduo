import { randomUUID } from 'node:crypto';
import type { SqlClient } from '../../shared/database/database';
import type { Lesson } from '../scheduling/scheduling.public';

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
export async function cancelLessonReminders(tx: SqlClient, lessonId: string): Promise<void> {
  await tx.query(
    `UPDATE notifications SET status='cancelled' WHERE lesson_id=$1 AND status='pending'`,
    [lessonId],
  );
}
