import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { requireAnyPermission, requireRole } from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import { ONBOARDING_STATUS_SQL } from '../../academics/academics.public';
import type { OnboardingPolicy, OnboardingStatus } from '../../academics/onboarding.policy';
import { computeStudyStreak } from '../../ai/domain/study-loop-policy';
import { CEFR_LEVELS, type CefrLevel } from '../domain/rubrics';
import {
  adminPayrollSummaryOutput,
  computeEstimatedPayoutVnd,
  gradingQueueOutput,
  teacherDashboardOutput,
  teacherDashboardWindow,
  teacherRosterOutput,
  teachingSummaryOutput,
  vietnamMonthWindow,
} from '../presentation/teacher-dashboard.contract';
import type {
  AdminPayrollSummary,
  GradingQueueItem,
  GradingQueueOutput,
  GradingQueueQuery,
  RosterRiskFlag,
  TeacherDashboard,
  TeacherRoster,
  TeacherRosterItem,
  TeachingSummary,
} from '../presentation/teacher-dashboard.contract';
import { AssignmentContentStore } from './assignment-content.store';

const DAY_MS = 86_400_000;

const TS = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${alias}`;

export async function verifyActiveTeacher(tx: SqlClient, teacherId: string): Promise<void> {
  const permission = await tx.query(
    `SELECT u.id FROM users u JOIN user_roles r ON r.user_id=u.id
     WHERE u.id=$1 AND u.status='active' AND NOT u.must_change_password AND r.role='teacher'`,
    [teacherId],
  );
  if (!permission.rows.length) throw new AppError(403, 'FORBIDDEN');
}

interface RosterQueryRow {
  enrollment_id: string;
  student_id: string;
  student_name: string;
  mentor_id: string;
  course_id: string;
  course_title: string;
  package_units: number;
  agreed_price_vnd: number;
  onboarding_policy: OnboardingPolicy;
  onboarding_status: OnboardingStatus;
  status: 'active' | 'paused' | 'closed';
  version: number;
  available_lesson_units: number;
  booked_lesson_units: number;
  consumed_lesson_units: number;
  completed_lessons_count: number;
  total_study_hours: number;
  last_completed_lesson_at: string | null;
  next_scheduled_lesson_at: string | null;
  overdue_assignments_count: number;
  pending_grading_count: number;
  reassessment_due: boolean;
  cefr_level: string | null;
  placement_score: number | null;
  active_date_keys: string[] | null;
  last_activity_at: string | null;
  created_at: string;
}

const VALID_CEFR_SET = new Set<string>(CEFR_LEVELS);
function normalizeRosterCefr(raw: string | null | undefined): CefrLevel | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return VALID_CEFR_SET.has(trimmed) ? (trimmed as CefrLevel) : null;
}

/** Excludes brand-new 0-VND 1-session free trials from low_credits alerts until the trial session is consumed. */
export function isUnconsumedFreeTrialEnrollment(row: {
  agreed_price_vnd: number;
  package_units: number;
  consumed_lesson_units: number;
}): boolean {
  return row.agreed_price_vnd === 0 && row.package_units <= 1 && row.consumed_lesson_units < 1;
}

@Injectable()
export class TeacherDashboardService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Optional()
    @Inject(AssignmentContentStore)
    private readonly contentStore?: AssignmentContentStore,
  ) {}

  async overview(actor: Actor): Promise<TeacherDashboard> {
    requireRole(actor, 'teacher');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await this.verifyActiveTeacher(tx, actor.id);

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
      await this.verifyActiveTeacher(tx, actor.id);

      const now = this.clock.now();
      const window = vietnamMonthWindow(input.month, now);

      const row = (
        await tx.query<
          Omit<
            TeachingSummary,
            'month' | 'timezone' | 'hourly_rate_vnd' | 'estimated_payout_vnd'
          > & {
            hourly_rate_vnd: string | number | null;
          }
        >(
          `SELECT
            COUNT(*) FILTER (WHERE l.status = 'completed')::int AS completed_lessons,
            ROUND((COUNT(*) FILTER (WHERE l.status = 'completed') * 1.0)::numeric, 1)::float8 AS taught_hours,
            COUNT(*) FILTER (WHERE l.status = 'scheduled' AND l.ends_at >= $4::timestamptz)::int AS upcoming_scheduled_lessons,
            ROUND((COUNT(*) FILTER (WHERE l.status = 'scheduled' AND l.ends_at >= $4::timestamptz) * 1.0)::numeric, 1)::float8 AS upcoming_booked_hours,
            COUNT(*) FILTER (WHERE l.status = 'scheduled' AND l.ends_at < $4::timestamptz)::int AS overdue_unconfirmed_lessons,
            COUNT(*) FILTER (WHERE l.status = 'no_show')::int AS no_show_lessons,
            COUNT(*) FILTER (WHERE l.status = 'cancelled')::int AS cancelled_lessons,
            COUNT(*) FILTER (WHERE l.status = 'completed' AND n.lesson_id IS NULL)::int AS completed_missing_notes,
            (SELECT tp.hourly_rate_vnd::bigint FROM teacher_profiles tp WHERE tp.user_id = $1) AS hourly_rate_vnd
           FROM lesson_details l
           LEFT JOIN lesson_notes n ON n.lesson_id = l.id
           WHERE l.teacher_id = $1
             AND l.student_id <> $1
             AND l.starts_at >= $2::timestamptz
             AND l.starts_at < $3::timestamptz`,
          [actor.id, window.startIso, window.endIso, now],
        )
      ).rows[0];

      const hourlyRateVnd =
        row && row.hourly_rate_vnd !== null && row.hourly_rate_vnd !== undefined
          ? Number(row.hourly_rate_vnd)
          : null;
      const estimatedPayoutVnd = row
        ? computeEstimatedPayoutVnd(row.taught_hours, hourlyRateVnd)
        : null;
      const counts = row
        ? {
            completed_lessons: row.completed_lessons,
            taught_hours: row.taught_hours,
            upcoming_scheduled_lessons: row.upcoming_scheduled_lessons,
            upcoming_booked_hours: row.upcoming_booked_hours,
            overdue_unconfirmed_lessons: row.overdue_unconfirmed_lessons,
            no_show_lessons: row.no_show_lessons,
            cancelled_lessons: row.cancelled_lessons,
            completed_missing_notes: row.completed_missing_notes,
          }
        : {
            completed_lessons: 0,
            taught_hours: 0,
            upcoming_scheduled_lessons: 0,
            upcoming_booked_hours: 0,
            overdue_unconfirmed_lessons: 0,
            no_show_lessons: 0,
            cancelled_lessons: 0,
            completed_missing_notes: 0,
          };

      return teachingSummaryOutput.parse({
        month: window.month,
        timezone: 'Asia/Ho_Chi_Minh',
        ...counts,
        ...(hourlyRateVnd !== null && { hourly_rate_vnd: hourlyRateVnd }),
        ...(estimatedPayoutVnd !== null && { estimated_payout_vnd: estimatedPayoutVnd }),
      });
    });
  }

  async adminPayrollSummary(
    actor: Actor,
    input: { month?: string | undefined },
  ): Promise<AdminPayrollSummary> {
    requireAnyPermission(
      actor,
      'payroll.manage',
      'billing.view',
      'billing.manage',
      'academics.view',
      'academics.manage',
    );
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const now = this.clock.now();
      const window = vietnamMonthWindow(input.month, now);
      const rows = (
        await tx.query<{
          teacher_id: string;
          display_name: string;
          completed_lessons: number;
          taught_hours: number;
          hourly_rate_vnd: string | number | null;
        }>(
          `SELECT
             u.id AS teacher_id,
             u.display_name,
             COUNT(l.id) FILTER (WHERE l.status = 'completed')::int AS completed_lessons,
             ROUND((COALESCE(SUM(EXTRACT(EPOCH FROM (l.ends_at - l.starts_at)) / 3600.0) FILTER (WHERE l.status = 'completed'), 0))::numeric, 1)::float8 AS taught_hours,
             tp.hourly_rate_vnd::bigint AS hourly_rate_vnd
           FROM teacher_profiles tp
           JOIN users u ON u.id = tp.user_id
           LEFT JOIN lesson_details l
             ON l.teacher_id = u.id
            AND l.student_id <> u.id
            AND l.starts_at >= $1::timestamptz
            AND l.starts_at < $2::timestamptz
           WHERE EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'teacher')
           GROUP BY u.id, u.display_name, u.status, tp.hourly_rate_vnd
           HAVING u.status = 'active'
               OR COUNT(l.id) FILTER (
                    WHERE l.status = 'completed'
                       OR l.status = 'no_show'
                       OR (l.status = 'cancelled' AND l.cancellation_policy = 'late')
                  ) > 0
           ORDER BY u.display_name ASC, u.id ASC`,
          [window.startIso, window.endIso],
        )
      ).rows;

      return adminPayrollSummaryOutput.parse({
        month: window.month,
        timezone: 'Asia/Ho_Chi_Minh',
        items: rows.map((row) => {
          const hourlyRateVnd =
            row.hourly_rate_vnd === null || row.hourly_rate_vnd === undefined
              ? null
              : Number(row.hourly_rate_vnd);
          return {
            teacher_id: row.teacher_id,
            display_name: row.display_name,
            completed_lessons: row.completed_lessons,
            taught_hours: row.taught_hours,
            hourly_rate_vnd: hourlyRateVnd,
            estimated_payout_vnd: computeEstimatedPayoutVnd(row.taught_hours, hourlyRateVnd),
          };
        }),
      });
    });
  }

  private verifyActiveTeacher(tx: SqlClient, teacherId: string): Promise<void> {
    return verifyActiveTeacher(tx, teacherId);
  }

  async roster(actor: Actor): Promise<TeacherRoster> {
    requireRole(actor, 'teacher');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await this.verifyActiveTeacher(tx, actor.id);

      const now = this.clock.now();
      const window = teacherDashboardWindow(now);
      const nowMs = now.getTime();

      const rows = (
        await tx.query<RosterQueryRow>(
          `
          WITH mentored AS MATERIALIZED (
            SELECT e.id AS enrollment_id, e.student_id, u.display_name AS student_name,
                   e.mentor_id, e.course_id, e.course_title_snapshot AS course_title,
                   e.package_units_snapshot AS package_units,
                   e.agreed_price_vnd,
                   e.onboarding_policy_snapshot AS onboarding_policy,
                   (${ONBOARDING_STATUS_SQL}) AS onboarding_status,
                   e.status, e.version, ${TS('e.created_at', 'created_at')}
            FROM enrollments e
            JOIN users u ON u.id=e.student_id
            WHERE e.mentor_id=$1 AND e.student_id<>$1
          ),
          lesson_stats AS MATERIALIZED (
            SELECT l.enrollment_id,
                   COUNT(*) FILTER (WHERE l.status='completed')::int AS completed_lessons_count,
                   ROUND(
                     COALESCE(
                       SUM(EXTRACT(EPOCH FROM (l.ends_at - l.starts_at)) / 3600.0) FILTER (WHERE l.status='completed'),
                       0
                     )::numeric,
                     1
                   )::float8 AS total_study_hours,
                   to_char((MAX(l.starts_at) FILTER (WHERE l.status='completed')) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS last_completed_lesson_at,
                   to_char((MIN(l.starts_at) FILTER (WHERE l.status='scheduled' AND l.ends_at >= $2::timestamptz)) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS next_scheduled_lesson_at
            FROM lesson_details l
            JOIN mentored m ON m.enrollment_id=l.enrollment_id
            GROUP BY l.enrollment_id
          ),
          credit_stats AS MATERIALIZED (
            SELECT cl.enrollment_id,
                   COALESCE(SUM(cl.available_delta),0)::int AS available_lesson_units,
                   COALESCE(SUM(CASE WHEN cl.lesson_id IS NOT NULL THEN cl.reserved_delta ELSE 0 END),0)::int AS booked_lesson_units,
                   COALESCE(SUM(cl.consumed_delta),0)::int AS consumed_lesson_units
            FROM credit_ledger_details cl
            JOIN mentored m ON m.enrollment_id=cl.enrollment_id
            GROUP BY cl.enrollment_id
          ),
          assignment_stats AS MATERIALIZED (
            SELECT a.enrollment_id,
                   COUNT(*) FILTER (
                     WHERE (s.id IS NULL AND a.due_at < $2::timestamptz)
                        OR (s.revision_request_id IS NOT NULL AND s.revision_due_at <= $2::timestamptz)
                   )::int AS overdue_assignments_count,
                   COUNT(*) FILTER (
                     WHERE s.id IS NOT NULL AND s.reviewed_at IS NULL AND s.revision_request_id IS NULL
                   )::int AS pending_grading_count
            FROM assignment_details a
            JOIN mentored m ON m.enrollment_id=a.enrollment_id
            LEFT JOIN submission_details s ON s.assignment_id=a.id
            GROUP BY a.enrollment_id
          ),
          due_reassessments AS MATERIALIZED (
            SELECT DISTINCT c.enrollment_id
            FROM reassessment_checkpoints c
            JOIN mentored m ON m.enrollment_id=c.enrollment_id
            LEFT JOIN lesson_stats ls ON ls.enrollment_id=c.enrollment_id
            LEFT JOIN reassessment_checkpoint_outcomes o ON o.checkpoint_id=c.id
            LEFT JOIN reassessment_checkpoint_cancellations x ON x.checkpoint_id=c.id
            WHERE o.assessment_id IS NULL AND x.reason IS NULL
              AND (
                (c.trigger_kind='date' AND to_char(c.due_date,'YYYY-MM-DD') <= $3)
                OR (c.trigger_kind='completed_lessons' AND COALESCE(ls.completed_lessons_count,0) - c.baseline_completed_count >= c.completed_lessons)
              )
          ),
          activity_events AS MATERIALIZED (
            SELECT l.enrollment_id, l.ended_at AS ts
            FROM lessons l
            JOIN mentored m ON m.enrollment_id=l.enrollment_id
            WHERE l.status='completed' AND l.ended_at IS NOT NULL
            UNION ALL
            SELECT a.enrollment_id, sa.created_at AS ts
            FROM submission_attempts sa
            JOIN submissions s ON s.id=sa.submission_id
            JOIN assignments a ON a.id=s.assignment_id
            JOIN mentored m ON m.enrollment_id=a.enrollment_id
            UNION ALL
            SELECT ps.enrollment_id, COALESCE(pa.completed_at, pa.created_at) AS ts
            FROM ai_practice_attempts pa
            JOIN ai_practice_sessions ps ON ps.id=pa.session_id
            JOIN mentored m ON m.enrollment_id=ps.enrollment_id AND m.student_id=ps.student_id
            WHERE pa.status='succeeded'
            UNION ALL
            SELECT rl.enrollment_id, rl.reviewed_at AS ts
            FROM ai_practice_review_logs rl
            JOIN mentored m ON m.enrollment_id=rl.enrollment_id AND m.student_id=rl.student_id
            UNION ALL
            SELECT ea.enrollment_id, COALESCE(ea.submitted_at, ea.started_at) AS ts
            FROM exam_attempts ea
            JOIN mentored m ON m.enrollment_id=ea.enrollment_id AND m.student_id=ea.student_id
            WHERE ea.status IN ('submitted', 'graded')
              AND COALESCE(ea.submitted_at, ea.started_at) IS NOT NULL
            UNION ALL
            SELECT ac.enrollment_id, COALESCE(ac.completed_at, ac.created_at) AS ts
            FROM ai_practice_conversations ac
            JOIN mentored m ON m.enrollment_id=ac.enrollment_id AND m.student_id=ac.student_id
            WHERE ac.status='completed' OR ac.turn_count >= 2
            UNION ALL
            SELECT pe.enrollment_id, COALESCE(pe.submitted_at, pe.graded_at, pe.updated_at) AS ts
            FROM pce_module_evaluations pe
            JOIN mentored m ON m.enrollment_id=pe.enrollment_id AND m.student_id=pe.student_id
            WHERE pe.status IN ('submitted', 'graded')
              AND COALESCE(pe.submitted_at, pe.graded_at, pe.updated_at) IS NOT NULL
          ),
          activity_stats AS MATERIALIZED (
            SELECT enrollment_id,
                   ARRAY_AGG(
                     DISTINCT to_char(ts AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')
                     ORDER BY to_char(ts AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')
                   ) AS active_date_keys,
                   to_char(MAX(ts) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS last_activity_at
            FROM activity_events
            GROUP BY enrollment_id
          ),
          learner_levels AS MATERIALIZED (
            SELECT m.enrollment_id,
                   COALESCE(
                     (
                       SELECT ev.achieved_cefr
                       FROM pce_module_evaluations ev
                       WHERE ev.enrollment_id=m.enrollment_id AND ev.status='graded' AND ev.achieved_cefr IS NOT NULL
                       ORDER BY ev.graded_at DESC NULLS LAST, ev.created_at DESC
                       LIMIT 1
                     ),
                     (
                       SELECT cf.entry_cefr
                       FROM curriculum_frameworks cf
                       WHERE (cf.enrollment_id=m.enrollment_id OR cf.student_id=m.student_id)
                         AND cf.status <> 'superseded'
                       ORDER BY CASE WHEN cf.enrollment_id=m.enrollment_id THEN 0 ELSE 1 END, cf.created_at DESC
                       LIMIT 1
                     ),
                     NULLIF(fca.ai_evaluation->>'overall_cefr', ''),
                     NULLIF(fca.diagnostic_result->>'cefr_level', '')
                   ) AS cefr_level,
                   CASE
                     WHEN fca.ai_evaluation ? 'overall_score'
                       AND (fca.ai_evaluation->>'overall_score') ~ '^[0-9]+(\.[0-9]+)?$'
                       THEN (fca.ai_evaluation->>'overall_score')::float8
                     WHEN fca.diagnostic_result ? 'overall_percent'
                       AND (fca.diagnostic_result->>'overall_percent') ~ '^[0-9]+(\.[0-9]+)?$'
                       THEN (fca.diagnostic_result->>'overall_percent')::float8
                     WHEN fca.listening_result IS NOT NULL
                       THEN (
                         (
                           COALESCE(NULLIF(fca.listening_result->>'gist', '')::float8, 0) +
                           COALESCE(NULLIF(fca.listening_result->>'details', '')::float8, 0)
                         ) / 4.0
                       ) * 100.0
                     ELSE NULL
                   END AS placement_score
            FROM mentored m
            LEFT JOIN first_conversation_assessments fca ON fca.student_id=m.student_id
          )
          SELECT m.enrollment_id, m.student_id, m.student_name, m.mentor_id, m.course_id,
                 m.course_title, m.package_units, m.agreed_price_vnd, m.onboarding_policy, m.onboarding_status,
                 m.status, m.version, m.created_at,
                 COALESCE(cs.available_lesson_units,0)::int AS available_lesson_units,
                 COALESCE(cs.booked_lesson_units,0)::int AS booked_lesson_units,
                 COALESCE(cs.consumed_lesson_units,0)::int AS consumed_lesson_units,
                 COALESCE(ls.completed_lessons_count,0)::int AS completed_lessons_count,
                 COALESCE(ls.total_study_hours,0)::float8 AS total_study_hours,
                 ls.last_completed_lesson_at,
                 ls.next_scheduled_lesson_at,
                 COALESCE(ast.overdue_assignments_count,0)::int AS overdue_assignments_count,
                 COALESCE(ast.pending_grading_count,0)::int AS pending_grading_count,
                 (dr.enrollment_id IS NOT NULL) AS reassessment_due,
                 ll.cefr_level,
                 ll.placement_score,
                 act.active_date_keys,
                 act.last_activity_at
          FROM mentored m
          LEFT JOIN lesson_stats ls ON ls.enrollment_id=m.enrollment_id
          LEFT JOIN credit_stats cs ON cs.enrollment_id=m.enrollment_id
          LEFT JOIN assignment_stats ast ON ast.enrollment_id=m.enrollment_id
          LEFT JOIN due_reassessments dr ON dr.enrollment_id=m.enrollment_id
          LEFT JOIN activity_stats act ON act.enrollment_id=m.enrollment_id
          LEFT JOIN learner_levels ll ON ll.enrollment_id=m.enrollment_id`,
          [actor.id, now, window.today],
        )
      ).rows;

      const items: TeacherRosterItem[] = rows.map((row) => {
        const lastCompletedMs = row.last_completed_lesson_at
          ? Date.parse(row.last_completed_lesson_at)
          : null;
        const daysSinceLastLesson =
          lastCompletedMs !== null
            ? Math.max(0, Math.floor((nowMs - lastCompletedMs) / DAY_MS))
            : null;
        const referenceMs = lastCompletedMs ?? Date.parse(row.created_at);

        const riskFlags: RosterRiskFlag[] = [];
        if (row.status === 'active') {
          if (
            row.available_lesson_units + row.booked_lesson_units <= 2 &&
            !isUnconsumedFreeTrialEnrollment(row)
          ) {
            riskFlags.push('low_credits');
          }
          if (row.next_scheduled_lesson_at === null && nowMs - referenceMs > 7 * DAY_MS) {
            riskFlags.push('unbooked_over_7d');
          }
          if (row.overdue_assignments_count > 0) {
            riskFlags.push('overdue_assignments');
          }
          if (row.reassessment_due) {
            riskFlags.push('reassessment_due');
          }
        }

        const streakDays = computeStudyStreak(row.active_date_keys ?? [], now).current_streak_days;
        const rawPlacementScore =
          typeof row.placement_score === 'number' && Number.isFinite(row.placement_score)
            ? Math.max(0, Math.min(100, Math.round(row.placement_score * 10) / 10))
            : null;
        const totalStudyHours =
          typeof row.total_study_hours === 'number' && Number.isFinite(row.total_study_hours)
            ? Math.max(0, Math.round(row.total_study_hours * 10) / 10)
            : 0;

        return {
          enrollment_id: row.enrollment_id,
          student_id: row.student_id,
          student_name: row.student_name,
          mentor_id: row.mentor_id,
          course_id: row.course_id,
          course_title: row.course_title,
          package_units: row.package_units,
          onboarding_policy: row.onboarding_policy,
          onboarding_status: row.onboarding_status,
          status: row.status,
          version: row.version,
          available_lesson_units: row.available_lesson_units,
          booked_lesson_units: row.booked_lesson_units,
          completed_lessons_count: row.completed_lessons_count,
          last_completed_lesson_at: row.last_completed_lesson_at,
          next_scheduled_lesson_at: row.next_scheduled_lesson_at,
          days_since_last_lesson: daysSinceLastLesson,
          overdue_assignments_count: row.overdue_assignments_count,
          pending_grading_count: row.pending_grading_count,
          reassessment_due: row.reassessment_due,
          risk_flags: riskFlags,
          cefr_level: normalizeRosterCefr(row.cefr_level),
          placement_score: rawPlacementScore,
          streak_days: streakDays,
          total_study_hours: totalStudyHours,
          last_activity_at: row.last_activity_at ?? null,
          created_at: row.created_at,
        };
      });

      items.sort((a, b) => {
        const activeDiff = Number(b.status === 'active') - Number(a.status === 'active');
        if (activeDiff !== 0) return activeDiff;
        const atRiskDiff = Number(b.risk_flags.length > 0) - Number(a.risk_flags.length > 0);
        if (atRiskDiff !== 0) return atRiskDiff;
        const flagCountDiff = b.risk_flags.length - a.risk_flags.length;
        if (flagCountDiff !== 0) return flagCountDiff;
        const nameDiff = a.student_name.localeCompare(b.student_name, 'vi');
        if (nameDiff !== 0) return nameDiff;
        return a.enrollment_id.localeCompare(b.enrollment_id);
      });

      const counts = {
        total: items.length,
        active: items.filter((item) => item.status === 'active').length,
        at_risk: items.filter((item) => item.risk_flags.length > 0).length,
        low_credits: items.filter((item) => item.risk_flags.includes('low_credits')).length,
        unbooked_over_7d: items.filter((item) => item.risk_flags.includes('unbooked_over_7d'))
          .length,
        overdue_assignments: items.filter((item) => item.risk_flags.includes('overdue_assignments'))
          .length,
        due_reassessments: items.filter((item) => item.risk_flags.includes('reassessment_due'))
          .length,
        awaiting_onboarding: items.filter(
          (item) =>
            item.status === 'active' &&
            (item.onboarding_status === 'awaiting_diagnostic' ||
              item.onboarding_status === 'awaiting_plan'),
        ).length,
        closed: items.filter((item) => item.status === 'closed').length,
      };

      return teacherRosterOutput.parse({
        as_of: now.toISOString(),
        counts,
        items,
      });
    });
  }

  async gradingQueue(actor: Actor, input: GradingQueueQuery): Promise<GradingQueueOutput> {
    requireRole(actor, 'teacher');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await verifyActiveTeacher(tx, actor.id);

      const row = (
        await tx.query<{
          total_pending: number;
          items: Array<
            GradingQueueItem & {
              instructions_r2_key?: string | null;
              answer_r2_key?: string | null;
            }
          >;
        }>(
          `
          WITH base AS MATERIALIZED (
            SELECT
              a.id AS assignment_id,
              s.id AS submission_id,
              s.version AS submission_version,
              s.attempt_no,
              a.enrollment_id,
              e.student_id,
              u.display_name AS student_name,
              e.course_title_snapshot AS course_title,
              a.title,
              a.instructions,
              a.content_r2_key AS instructions_r2_key,
              COALESCE(
                a.focus_skill,
                (
                  SELECT CASE WHEN COUNT(DISTINCT i.skill) = 1 THEN MIN(i.skill) ELSE NULL END
                  FROM assignment_learning_goals g
                  JOIN learning_plan_items i ON i.id = g.item_id
                  WHERE g.assignment_id = a.id
                )
              ) AS focus_skill,
              ${TS('s.submitted_at', 'submitted_at')},
              ${TS('a.due_at', 'due_at')},
              ${TS('COALESCE(s.revision_due_at, a.due_at)', 'action_due_at')},
              s.answer_text,
              s.content_r2_key AS answer_r2_key,
              s.answer_url,
              TRUE AS can_review,
              s.submitted_at AS sort_submitted_at
            FROM assignment_details a
            JOIN enrollments e ON e.id = a.enrollment_id
            JOIN users u ON u.id = e.student_id
            JOIN submission_details s ON s.assignment_id = a.id
            WHERE e.student_id <> $1
              AND (a.teacher_id = $1 OR e.mentor_id = $1)
              AND e.status <> 'closed'
              AND s.reviewed_at IS NULL
              AND s.revision_request_id IS NULL
              AND ($2::uuid IS NULL OR e.id = $2)
          ),
          queue AS MATERIALIZED (
            SELECT *
            FROM base
            WHERE ($3::text IS NULL OR focus_skill = $3)
          )
          SELECT
            (SELECT COUNT(*)::int FROM queue) AS total_pending,
            COALESCE(
              (
                SELECT jsonb_agg(
                  to_jsonb(q) - 'sort_submitted_at'
                  ORDER BY q.sort_submitted_at ASC, q.assignment_id ASC
                )
                FROM (
                  SELECT *
                  FROM queue
                  ORDER BY sort_submitted_at ASC, assignment_id ASC
                  LIMIT $4
                ) q
              ),
              '[]'::jsonb
            ) AS items`,
          [actor.id, input.enrollment_id ?? null, input.focus_skill ?? null, input.limit],
        )
      ).rows[0];

      const items = await Promise.all(
        (row?.items ?? []).map(async (item) => {
          const { instructions_r2_key, answer_r2_key, ...rest } = item;
          if (!this.contentStore) return rest;
          const [instructions, answer_text] = await Promise.all([
            this.contentStore.readTextOrFallback(rest.instructions, instructions_r2_key),
            this.contentStore.readTextOrFallback(rest.answer_text, answer_r2_key),
          ]);
          return { ...rest, instructions, answer_text };
        }),
      );

      return gradingQueueOutput.parse({
        total_pending: row?.total_pending ?? 0,
        items,
      });
    });
  }
}
