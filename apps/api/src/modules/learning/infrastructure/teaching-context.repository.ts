import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import { loadNoteAttachments } from './notes.repository';
import type { LessonNote } from './notes.repository';

interface TeachingProfile {
  enrollment_id: string;
  student_name: string;
  target_description: string;
  mentor_id: string;
  mentor_name: string;
}
interface RecentLesson extends Omit<LessonNote, 'error_items' | 'takeaways'> {
  id: string;
  starts_at: Date;
  ends_at: Date;
  teacher_name: string;
}

@Injectable()
export class TeachingContextRepository {
  async authorizedProfile(sql: SqlClient, enrollmentId: string, actorId: string, admin: boolean) {
    return (
      (
        await sql.query<TeachingProfile>(
          `SELECT e.id AS enrollment_id,s.display_name AS student_name,p.target_description,
        e.mentor_id,m.display_name AS mentor_name
       FROM enrollments e JOIN users s ON s.id=e.student_id
       JOIN student_profiles p ON p.user_id=e.student_id JOIN users m ON m.id=e.mentor_id
       WHERE e.id=$1 AND ($3 OR (e.student_id<>$2 AND (e.mentor_id=$2
         OR EXISTS(SELECT 1 FROM lesson_details l WHERE l.enrollment_id=e.id AND l.teacher_id=$2 AND l.status='scheduled')
         OR EXISTS(SELECT 1 FROM assignments a JOIN submissions b ON b.assignment_id=a.id
           WHERE a.enrollment_id=e.id AND a.teacher_id=$2 AND b.reviewed_at IS NULL))))`,
          [enrollmentId, actorId, admin],
        )
      ).rows[0] ?? null
    );
  }
  async latestAssessmentId(sql: SqlClient, enrollmentId: string) {
    return (
      await sql.query<{ id: string }>(
        `SELECT a.id FROM assessment_details a WHERE a.enrollment_id=$1 AND a.status='published'
        AND NOT EXISTS(SELECT 1 FROM assessment_details replacement WHERE replacement.supersedes_id=a.id AND replacement.status='published')
       ORDER BY a.assessed_at DESC,a.id DESC LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0]?.id;
  }
  async recentLessons(sql: SqlClient, enrollmentId: string) {
    const rows = (
      await sql.query<RecentLesson>(
        `SELECT l.id,l.starts_at,l.ends_at,u.display_name AS teacher_name,
        n.lesson_id,n.teacher_id,n.summary,n.strengths,n.improvements,n.version,n.updated_at
       FROM lesson_details l JOIN lesson_note_details n ON n.lesson_id=l.id
       JOIN users u ON u.id=l.teacher_id
       WHERE l.enrollment_id=$1 AND l.status='completed'
       ORDER BY l.starts_at DESC,l.id DESC LIMIT 5`,
        [enrollmentId],
      )
    ).rows;
    const { errors, takeaways } = await loadNoteAttachments(
      sql,
      rows.map((row) => row.id),
    );
    return rows.map(({ id, starts_at, ends_at, teacher_name, ...note }) => ({
      id,
      starts_at,
      ends_at,
      teacher_name,
      note: {
        ...note,
        error_items: errors.get(id) ?? [],
        takeaways: takeaways.get(id) ?? [],
      },
    }));
  }
}
