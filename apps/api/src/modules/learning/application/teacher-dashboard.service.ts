import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { requireRole } from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import { ONBOARDING_STATUS_SQL } from '../../academics/academics.public';
import {
  teacherDashboardOutput,
  teacherDashboardWindow,
  teachingSummaryOutput,
  vietnamMonthWindow,
} from '../presentation/teacher-dashboard.contract';
import type { TeacherDashboard, TeachingSummary } from '../presentation/teacher-dashboard.contract';

const TS = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${alias}`;

@Injectable()
export class TeacherDashboardService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async overview(actor: Actor): Promise<TeacherDashboard> {
    requireRole(actor, 'teacher');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const permission = await tx.query(
        `SELECT u.id FROM users u JOIN user_roles r ON r.user_id=u.id
         WHERE u.id=$1 AND u.status='active' AND NOT u.must_change_password AND r.role='teacher'`,
        [actor.id],
      );
      if (!permission.rows.length) throw new AppError(403, 'FORBIDDEN');

      const now = this.clock.now();
      const window = teacherDashboardWindow(now);

      const result = await tx.query<{ data: Omit<TeacherDashboard, 'as_of' | 'today'> }>(
        `
        WITH teacher_lessons AS MATERIALIZED (
          SELECT l.id,l.enrollment_id,l.student_id,s.display_name AS student_name,
                 e.course_title_snapshot AS course_title,
                 ${TS('l.starts_at', 'starts_at')},${TS('l.ends_at', 'ends_at')},
                 l.starts_at AS sort_starts_at,l.ends_at AS sort_ends_at,
                 l.status,l.lesson_kind,NULLIF(l.meeting_url,'') AS meeting_url,
                 EXISTS(SELECT 1 FROM lesson_notes n WHERE n.lesson_id=l.id) AS has_notes
          FROM lesson_details l
          JOIN enrollments e ON e.id=l.enrollment_id
          JOIN users s ON s.id=l.student_id
          WHERE l.teacher_id=$1 AND l.student_id<>$1 AND l.status<>'cancelled'
        ),
        today_lessons AS MATERIALIZED (
          SELECT id,enrollment_id,student_id,student_name,course_title,starts_at,ends_at,status,lesson_kind,meeting_url,has_notes,sort_starts_at
          FROM teacher_lessons
          WHERE sort_starts_at >= $2::timestamptz AND sort_starts_at < $3::timestamptz
        ),
        overdue AS MATERIALIZED (
          SELECT id,enrollment_id,student_id,student_name,course_title,starts_at,ends_at,status,lesson_kind,meeting_url,has_notes,sort_ends_at
          FROM teacher_lessons
          WHERE status='scheduled' AND sort_ends_at < $4::timestamptz
        ),
        missing_links AS MATERIALIZED (
          SELECT id,enrollment_id,student_id,student_name,course_title,starts_at,ends_at,status,lesson_kind,meeting_url,has_notes,sort_starts_at
          FROM teacher_lessons
          WHERE status='scheduled' AND sort_ends_at >= $4::timestamptz AND (meeting_url IS NULL OR meeting_url='')
        ),
        pending_grading AS MATERIALIZED (
          SELECT a.id,a.enrollment_id,e.student_id,u.display_name AS student_name,
                 e.course_title_snapshot AS course_title,a.title,
                 COALESCE(a.focus_skill,(SELECT CASE WHEN COUNT(DISTINCT i.skill)=1 THEN MIN(i.skill) ELSE NULL END FROM assignment_learning_goals g JOIN learning_plan_items i ON i.id=g.item_id WHERE g.assignment_id=a.id)) AS focus_skill,
                 ${TS('s.submitted_at', 'submitted_at')},${TS('a.due_at', 'due_at')},
                 ${TS('COALESCE(s.revision_due_at,a.due_at)', 'action_due_at')},
                 s.submitted_at AS sort_submitted_at
          FROM assignment_details a
          JOIN enrollments e ON e.id=a.enrollment_id
          JOIN users u ON u.id=e.student_id
          JOIN submission_details s ON s.assignment_id=a.id
          WHERE e.student_id<>$1 AND (a.teacher_id=$1 OR e.mentor_id=$1)
            AND s.reviewed_at IS NULL
        ),
        mentored_active AS MATERIALIZED (
          SELECT e.id AS enrollment_id,e.student_id,u.display_name AS student_name,
                 e.course_title_snapshot AS course_title,
                 (${ONBOARDING_STATUS_SQL}) AS onboarding_status,
                 ${TS('e.created_at', 'created_at')},
                 e.created_at AS sort_created_at
          FROM enrollments e
          JOIN users u ON u.id=e.student_id
          WHERE e.mentor_id=$1 AND e.student_id<>$1 AND e.status='active'
        ),
        awaiting_onboarding AS MATERIALIZED (
          SELECT enrollment_id,student_id,student_name,course_title,onboarding_status,created_at,sort_created_at
          FROM mentored_active
          WHERE onboarding_status IN ('awaiting_diagnostic','awaiting_plan')
        ),
        checkpoint_lessons AS (
          SELECT l.enrollment_id,count(*)::int AS total_completed
          FROM lessons l
          JOIN enrollments e ON e.id=l.enrollment_id
          WHERE e.mentor_id=$1 AND e.student_id<>$1 AND l.status='completed'
          GROUP BY l.enrollment_id
        ),
        due_reassessments AS MATERIALIZED (
          SELECT c.id,c.enrollment_id,e.student_id,u.display_name AS student_name,
                 e.course_title_snapshot AS course_title,c.reason,c.trigger_kind,
                 to_char(c.due_date,'YYYY-MM-DD') AS due_date,c.completed_lessons,
                 ${TS('c.created_at', 'created_at')},
                 c.created_at AS sort_created_at
          FROM reassessment_checkpoints c
          JOIN enrollments e ON e.id=c.enrollment_id
          JOIN users u ON u.id=e.student_id
          LEFT JOIN checkpoint_lessons lc ON lc.enrollment_id=c.enrollment_id
          LEFT JOIN reassessment_checkpoint_outcomes o ON o.checkpoint_id=c.id
          LEFT JOIN reassessment_checkpoint_cancellations x ON x.checkpoint_id=c.id
          WHERE e.mentor_id=$1 AND e.student_id<>$1
            AND o.assessment_id IS NULL AND x.reason IS NULL
            AND (
              (c.trigger_kind='date' AND to_char(c.due_date,'YYYY-MM-DD') <= $5)
              OR (c.trigger_kind='completed_lessons' AND COALESCE(lc.total_completed,0) - c.baseline_completed_count >= c.completed_lessons)
            )
        ),
        pending_ai_jobs AS MATERIALIZED (
          SELECT j.id,j.enrollment_id,e.student_id,u.display_name AS student_name,
                 e.course_title_snapshot AS course_title,j.task_kind,j.status,
                 ${TS('j.created_at', 'created_at')},
                 j.created_at AS sort_created_at
          FROM ai_jobs j
          JOIN enrollments e ON e.id=j.enrollment_id
          JOIN users u ON u.id=e.student_id
          WHERE e.student_id<>$1
            AND (
              e.mentor_id=$1
              OR (
                j.task_kind='writing_review'
                AND EXISTS (
                  SELECT 1 FROM assignments a
                  WHERE a.id::text=(j.input_payload->'assignment'->>'id') AND a.teacher_id=$1
                )
              )
            )
            AND j.status IN ('queued','running','succeeded')
            AND NOT EXISTS (SELECT 1 FROM ai_proposal_decisions d WHERE d.job_id=j.id)
        )
        SELECT jsonb_build_object(
          'counts',jsonb_build_object(
            'active_students',(SELECT COUNT(DISTINCT student_id)::int FROM mentored_active),
            'active_enrollments',(SELECT COUNT(*)::int FROM mentored_active),
            'lessons_today',(SELECT COUNT(*)::int FROM today_lessons),
            'overdue_lessons',(SELECT COUNT(*)::int FROM overdue),
            'missing_meeting_links',(SELECT COUNT(*)::int FROM missing_links),
            'pending_grading',(SELECT COUNT(*)::int FROM pending_grading),
            'awaiting_onboarding',(SELECT COUNT(*)::int FROM awaiting_onboarding),
            'due_reassessments',(SELECT COUNT(*)::int FROM due_reassessments),
            'pending_ai_jobs',(SELECT COUNT(*)::int FROM pending_ai_jobs)
          ),
          'lessons_today',jsonb_build_object(
            'count',(SELECT COUNT(*)::int FROM today_lessons),
            'items',COALESCE((SELECT jsonb_agg(to_jsonb(q) - 'sort_starts_at' ORDER BY q.sort_starts_at,q.id) FROM (SELECT id,enrollment_id,student_id,student_name,course_title,starts_at,ends_at,status,lesson_kind,meeting_url,has_notes,sort_starts_at FROM today_lessons ORDER BY sort_starts_at,id LIMIT 20) q),'[]')
          ),
          'overdue_lessons',jsonb_build_object(
            'count',(SELECT COUNT(*)::int FROM overdue),
            'items',COALESCE((SELECT jsonb_agg(to_jsonb(q) - 'sort_ends_at' ORDER BY q.sort_ends_at,q.id) FROM (SELECT id,enrollment_id,student_id,student_name,course_title,starts_at,ends_at,status,lesson_kind,meeting_url,has_notes,sort_ends_at FROM overdue ORDER BY sort_ends_at,id LIMIT 12) q),'[]')
          ),
          'missing_meeting_link_lessons',jsonb_build_object(
            'count',(SELECT COUNT(*)::int FROM missing_links),
            'items',COALESCE((SELECT jsonb_agg(to_jsonb(q) - 'sort_starts_at' ORDER BY q.sort_starts_at,q.id) FROM (SELECT id,enrollment_id,student_id,student_name,course_title,starts_at,ends_at,status,lesson_kind,meeting_url,has_notes,sort_starts_at FROM missing_links ORDER BY sort_starts_at,id LIMIT 12) q),'[]')
          ),
          'pending_grading_assignments',jsonb_build_object(
            'count',(SELECT COUNT(*)::int FROM pending_grading),
            'items',COALESCE((SELECT jsonb_agg(to_jsonb(q) - 'sort_submitted_at' ORDER BY q.sort_submitted_at,q.id) FROM (SELECT id,enrollment_id,student_id,student_name,course_title,title,focus_skill,submitted_at,due_at,action_due_at,sort_submitted_at FROM pending_grading ORDER BY sort_submitted_at,id LIMIT 12) q),'[]')
          ),
          'awaiting_onboarding_enrollments',jsonb_build_object(
            'count',(SELECT COUNT(*)::int FROM awaiting_onboarding),
            'items',COALESCE((SELECT jsonb_agg(to_jsonb(q) - 'sort_created_at' ORDER BY q.sort_created_at DESC,q.enrollment_id) FROM (SELECT enrollment_id,student_id,student_name,course_title,onboarding_status,created_at,sort_created_at FROM awaiting_onboarding ORDER BY sort_created_at DESC,enrollment_id LIMIT 12) q),'[]')
          ),
          'due_reassessments',jsonb_build_object(
            'count',(SELECT COUNT(*)::int FROM due_reassessments),
            'items',COALESCE((SELECT jsonb_agg(to_jsonb(q) - 'sort_created_at' ORDER BY q.sort_created_at DESC,q.id) FROM (SELECT id,enrollment_id,student_id,student_name,course_title,reason,trigger_kind,due_date,completed_lessons,created_at,sort_created_at FROM due_reassessments ORDER BY sort_created_at DESC,id LIMIT 12) q),'[]')
          ),
          'pending_ai_jobs',jsonb_build_object(
            'count',(SELECT COUNT(*)::int FROM pending_ai_jobs),
            'items',COALESCE((SELECT jsonb_agg(to_jsonb(q) - 'sort_created_at' ORDER BY q.sort_created_at DESC,q.id) FROM (SELECT id,enrollment_id,student_id,student_name,course_title,task_kind,status,created_at,sort_created_at FROM pending_ai_jobs ORDER BY sort_created_at DESC,id LIMIT 12) q),'[]')
          )
        ) AS data`,
        [actor.id, window.today_start, window.today_end, now, window.today],
      );

      return teacherDashboardOutput.parse({
        ...result.rows[0]?.data,
        as_of: now.toISOString(),
        today: window.today,
      });
    });
  }

  async teachingSummary(
    actor: Actor,
    input: { month?: string | undefined },
  ): Promise<TeachingSummary> {
    requireRole(actor, 'teacher');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const permission = await tx.query(
        `SELECT u.id FROM users u JOIN user_roles r ON r.user_id=u.id
         WHERE u.id=$1 AND u.status='active' AND NOT u.must_change_password AND r.role='teacher'`,
        [actor.id],
      );
      if (!permission.rows.length) throw new AppError(403, 'FORBIDDEN');

      const now = this.clock.now();
      const window = vietnamMonthWindow(input.month, now);

      const row = (
        await tx.query<Omit<TeachingSummary, 'month' | 'timezone'>>(
          `SELECT
            COUNT(*) FILTER (WHERE l.status = 'completed')::int AS completed_lessons,
            ROUND((COUNT(*) FILTER (WHERE l.status = 'completed') * 1.0)::numeric, 1)::float8 AS taught_hours,
            COUNT(*) FILTER (WHERE l.status = 'scheduled' AND l.ends_at >= $4::timestamptz)::int AS upcoming_scheduled_lessons,
            ROUND((COUNT(*) FILTER (WHERE l.status = 'scheduled' AND l.ends_at >= $4::timestamptz) * 1.0)::numeric, 1)::float8 AS upcoming_booked_hours,
            COUNT(*) FILTER (WHERE l.status = 'scheduled' AND l.ends_at < $4::timestamptz)::int AS overdue_unconfirmed_lessons,
            COUNT(*) FILTER (WHERE l.status = 'no_show')::int AS no_show_lessons,
            COUNT(*) FILTER (WHERE l.status = 'cancelled')::int AS cancelled_lessons,
            COUNT(*) FILTER (WHERE l.status = 'completed' AND n.lesson_id IS NULL)::int AS completed_missing_notes
           FROM lesson_details l
           LEFT JOIN lesson_notes n ON n.lesson_id = l.id
           WHERE l.teacher_id = $1
             AND l.student_id <> $1
             AND l.starts_at >= $2::timestamptz
             AND l.starts_at < $3::timestamptz`,
          [actor.id, window.startIso, window.endIso, now],
        )
      ).rows[0];

      return teachingSummaryOutput.parse({
        month: window.month,
        timezone: 'Asia/Ho_Chi_Minh',
        ...row,
      });
    });
  }
}
