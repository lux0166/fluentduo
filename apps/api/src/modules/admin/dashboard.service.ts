import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { requireRole } from '../../shared/authorization/actor';
import { Database } from '../../shared/database/database';
import { Clock } from '../../shared/clock/clock';
import { AppError } from '../../shared/errors/app-error';
import { dashboardOutput, dashboardWindow } from './dashboard.contract';
import type { Dashboard, DashboardQuery } from './dashboard.contract';

@Injectable()
export class DashboardService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
  ) {}
  async overview(actor: Actor, input: DashboardQuery) {
    requireRole(actor, 'admin');
    return this.db.transaction(async (tx) => {
      // Hold permission rows through the read. A blocked account or removed role
      // observed after the session guard must not expose a center-wide report.
      const permission = await tx.query(
        `SELECT u.id FROM users u JOIN user_roles r ON r.user_id=u.id
        WHERE u.id=$1 AND u.status='active' AND NOT u.must_change_password AND r.role='admin' FOR SHARE OF u,r`,
        [actor.id],
      );
      if (!permission.rows.length) throw new AppError(403, 'FORBIDDEN');
      const now = this.clock.now(),
        window = dashboardWindow(input, now);
      // Every total and preview shares this one statement's MVCC snapshot.
      // Limits bound transport size; aggregation and filtering stay in PostgreSQL.
      const result = await tx.query<{ data: Dashboard }>(
        `
        WITH today AS MATERIALIZED (
          SELECT l.id,l.enrollment_id,s.display_name AS student_name,t.display_name AS teacher_name,l.starts_at,l.ends_at,l.status
          FROM lesson_details l JOIN users s ON s.id=l.student_id JOIN users t ON t.id=l.teacher_id
          WHERE l.starts_at >= $3 AND l.starts_at < $4 AND l.status <> 'cancelled'
        ), overdue AS MATERIALIZED (
          SELECT l.id,l.enrollment_id,s.display_name AS student_name,t.display_name AS teacher_name,l.starts_at,l.ends_at,l.status
          FROM lesson_details l JOIN users s ON s.id=l.student_id JOIN users t ON t.id=l.teacher_id
          WHERE l.status='scheduled' AND l.ends_at < $5
        ), payments AS MATERIALIZED (
          SELECT p.id,p.enrollment_id,s.display_name AS student_name,p.amount_vnd,p.created_at
          FROM payment_records p JOIN enrollments e ON e.id=p.enrollment_id JOIN users s ON s.id=e.student_id
          WHERE p.status='pending'
        ), refund_queue AS MATERIALIZED (
          SELECT r.id,r.enrollment_id,s.display_name AS student_name,r.amount_vnd,r.status,r.created_at
          FROM refund_requests r JOIN enrollments e ON e.id=r.enrollment_id JOIN users s ON s.id=e.student_id
          WHERE r.status IN ('pending','approved','reconciliation_required')
        ), credit_totals AS (
          SELECT enrollment_id,SUM(available_delta)::bigint AS available,SUM(reserved_delta)::bigint AS reserved
          FROM credit_entries GROUP BY enrollment_id
        ), low AS MATERIALIZED (
          SELECT e.id AS enrollment_id,s.display_name AS student_name,e.course_title_snapshot AS course_title,
            COALESCE(c.available,0) AS available,COALESCE(c.reserved,0) AS reserved
          FROM enrollments e JOIN users s ON s.id=e.student_id LEFT JOIN credit_totals c ON c.enrollment_id=e.id
          WHERE e.status='active' AND COALESCE(c.available,0)<=2
        )
        SELECT jsonb_build_object(
          'counts',jsonb_build_object(
            'active_students',(SELECT COUNT(*) FROM users u JOIN user_roles r ON r.user_id=u.id WHERE u.status='active' AND r.role='student'),
            'active_teachers',(SELECT COUNT(*) FROM users u JOIN user_roles r ON r.user_id=u.id WHERE u.status='active' AND r.role='teacher'),
            'active_enrollments',(SELECT COUNT(*) FROM enrollments WHERE status='active'),
            'active_courses',(SELECT COUNT(*) FROM courses WHERE active)),
          'receipts',(SELECT jsonb_build_object('amount_vnd',COALESCE(SUM(amount_vnd),0),'count',COUNT(*))
            FROM payment_records WHERE status='confirmed' AND confirmed_at >= $1 AND confirmed_at < $2),
          'refunds',(SELECT jsonb_build_object('amount_vnd',COALESCE(SUM(amount_vnd),0),'count',COUNT(*))
            FROM refund_requests WHERE status='paid' AND paid_at >= $1 AND paid_at < $2),
          'bank_exceptions',(SELECT COUNT(*) FROM payment_webhook_events WHERE status='needs_review'),
          'pending_refunds',jsonb_build_object('count',(SELECT COUNT(*) FROM refund_queue),'items',COALESCE((SELECT jsonb_agg(row_to_json(q) ORDER BY created_at,id) FROM (SELECT * FROM refund_queue ORDER BY created_at,id LIMIT 6) q),'[]')),
          'lessons_today',jsonb_build_object('count',(SELECT COUNT(*) FROM today),'items',COALESCE((SELECT jsonb_agg(row_to_json(q) ORDER BY starts_at,id) FROM (SELECT * FROM today ORDER BY starts_at,id LIMIT 12) q),'[]')),
          'overdue_lessons',jsonb_build_object('count',(SELECT COUNT(*) FROM overdue),'items',COALESCE((SELECT jsonb_agg(row_to_json(q) ORDER BY ends_at,id) FROM (SELECT * FROM overdue ORDER BY ends_at,id LIMIT 6) q),'[]')),
          'pending_payments',jsonb_build_object('count',(SELECT COUNT(*) FROM payments),'items',COALESCE((SELECT jsonb_agg(row_to_json(q) ORDER BY created_at,id) FROM (SELECT * FROM payments ORDER BY created_at,id LIMIT 6) q),'[]')),
          'admissions',jsonb_build_object('pending',(SELECT COUNT(*) FROM admission_requests WHERE status='pending'),'needs_information',(SELECT COUNT(*) FROM admission_requests WHERE status='needs_information')),
          'low_credits',jsonb_build_object('count',(SELECT COUNT(*) FROM low),'items',COALESCE((SELECT jsonb_agg(row_to_json(q) ORDER BY available,enrollment_id) FROM (SELECT * FROM low ORDER BY available,enrollment_id LIMIT 6) q),'[]'))
        ) AS data`,
        [window.from_instant, window.to_exclusive, window.today_start, window.today_end, now],
      );
      return dashboardOutput.parse({
        ...result.rows[0]?.data,
        as_of: now.toISOString(),
        today: window.today,
        from: input.from,
        to: input.to,
        from_instant: window.from_instant,
        to_exclusive: window.to_exclusive,
      });
    });
  }
}
