import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { requirePermission } from '../../shared/authorization/actor';
import { Database } from '../../shared/database/database';
import { Clock } from '../../shared/clock/clock';
import { AppError } from '../../shared/errors/app-error';
import { dashboardOutput, dashboardWindow, previousDashboardWindow } from './dashboard.contract';
import type { Dashboard, DashboardQuery } from './dashboard.contract';

@Injectable()
export class DashboardService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
  ) {}
  async overview(actor: Actor, input: DashboardQuery) {
    requirePermission(actor, 'dashboard.view');
    return this.db.transaction(async (tx) => {
      // Hold permission rows through the read. A blocked account or removed role
      // observed after the session guard must not expose a center-wide report.
      const permission = await tx.query<{
        id: string;
        can_view_billing?: boolean;
        can_view_scheduling?: boolean;
        can_view_admissions?: boolean;
      }>(
        `SELECT u.id,
          EXISTS(SELECT 1 FROM user_admin_roles uar JOIN admin_role_permissions arp ON arp.role_id=uar.role_id WHERE uar.user_id=u.id AND arp.permission='billing.view') AS can_view_billing,
          EXISTS(SELECT 1 FROM user_admin_roles uar JOIN admin_role_permissions arp ON arp.role_id=uar.role_id WHERE uar.user_id=u.id AND arp.permission='scheduling.view') AS can_view_scheduling,
          EXISTS(SELECT 1 FROM user_admin_roles uar JOIN admin_role_permissions arp ON arp.role_id=uar.role_id WHERE uar.user_id=u.id AND arp.permission='admissions.view') AS can_view_admissions
        FROM users u JOIN user_roles r ON r.user_id=u.id
        WHERE u.id=$1 AND u.status='active' AND NOT u.must_change_password AND r.role='admin'
          AND EXISTS(SELECT 1 FROM user_admin_roles uar JOIN admin_role_permissions arp ON arp.role_id=uar.role_id WHERE uar.user_id=u.id AND arp.permission='dashboard.view')
        FOR SHARE OF u, r`,
        [actor.id],
      );
      const granted = permission.rows[0];
      if (!granted) throw new AppError(403, 'FORBIDDEN');
      const canViewBilling = granted.can_view_billing ?? actor.permissions.includes('billing.view');
      const canViewScheduling =
        granted.can_view_scheduling ?? actor.permissions.includes('scheduling.view');
      const canViewAdmissions =
        granted.can_view_admissions ?? actor.permissions.includes('admissions.view');
      const now = this.clock.now(),
        window = dashboardWindow(input, now),
        prev = previousDashboardWindow(input);
      // Every total, time-series point, and preview shares this one statement's MVCC snapshot.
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
          SELECT ce.enrollment_id,SUM(ce.available_delta)::bigint AS available,SUM(ce.reserved_delta)::bigint AS reserved,SUM(ce.consumed_delta)::bigint AS consumed
          FROM credit_entries ce JOIN enrollments e ON e.id=ce.enrollment_id
          WHERE e.status='active'
          GROUP BY ce.enrollment_id
        ), low AS MATERIALIZED (
          SELECT e.id AS enrollment_id,s.display_name AS student_name,e.course_title_snapshot AS course_title,
            COALESCE(c.available,0) AS available,COALESCE(c.reserved,0) AS reserved
          FROM enrollments e JOIN users s ON s.id=e.student_id LEFT JOIN credit_totals c ON c.enrollment_id=e.id
          WHERE e.status='active'
            AND COALESCE(c.available,0)<=2
            AND NOT (e.agreed_price_vnd = 0 AND e.package_units_snapshot <= 1 AND COALESCE(c.consumed,0) < 1)
        ), days AS (
          SELECT to_char((gs AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,'YYYY-MM-DD') AS day
          FROM generate_series($1::timestamptz, $2::timestamptz - interval '1 day', interval '1 day') AS gs
        ), daily_receipts AS (
          SELECT to_char((confirmed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,'YYYY-MM-DD') AS day, COALESCE(SUM(amount_vnd),0)::bigint AS amount_vnd
          FROM payment_records WHERE status='confirmed' AND method <> 'complimentary' AND amount_vnd > 0 AND confirmed_at >= $1 AND confirmed_at < $2
          GROUP BY 1
        ), daily_refunds AS (
          SELECT to_char((paid_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,'YYYY-MM-DD') AS day, COALESCE(SUM(amount_vnd),0)::bigint AS amount_vnd
          FROM refund_requests WHERE status='paid' AND paid_at >= $1 AND paid_at < $2
          GROUP BY 1
        ), daily_lessons AS (
          SELECT to_char((starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,'YYYY-MM-DD') AS day,
            COUNT(*) FILTER (WHERE status='completed')::int AS completed,
            COUNT(*) FILTER (WHERE status='scheduled')::int AS scheduled,
            COUNT(*) FILTER (WHERE status='no_show')::int AS no_show
          FROM lessons WHERE starts_at >= $1 AND starts_at < $2
          GROUP BY 1
        ), period_series AS (
          SELECT d.day AS date,
            COALESCE(dr.amount_vnd,0) AS receipts_vnd,
            COALESCE(df.amount_vnd,0) AS refunds_vnd,
            COALESCE(dl.completed,0) AS lessons_completed,
            COALESCE(dl.scheduled,0) AS lessons_scheduled,
            COALESCE(dl.no_show,0) AS lessons_no_show
          FROM days d
          LEFT JOIN daily_receipts dr ON dr.day=d.day
          LEFT JOIN daily_refunds df ON df.day=d.day
          LEFT JOIN daily_lessons dl ON dl.day=d.day
          ORDER BY d.day
        )
        SELECT jsonb_build_object(
          'counts',jsonb_build_object(
            'active_students',(SELECT COUNT(*) FROM users u JOIN user_roles r ON r.user_id=u.id WHERE u.status='active' AND r.role='student'),
            'active_teachers',(SELECT COUNT(*) FROM users u JOIN user_roles r ON r.user_id=u.id WHERE u.status='active' AND r.role='teacher'),
            'active_enrollments',(SELECT COUNT(*) FROM enrollments WHERE status='active'),
            'active_courses',(SELECT COUNT(*) FROM courses WHERE active)),
          'receipts',(SELECT jsonb_build_object('amount_vnd',COALESCE(SUM(amount_vnd),0),'count',COUNT(*))
            FROM payment_records WHERE status='confirmed' AND method <> 'complimentary' AND amount_vnd > 0 AND confirmed_at >= $1 AND confirmed_at < $2),
          'refunds',(SELECT jsonb_build_object('amount_vnd',COALESCE(SUM(amount_vnd),0),'count',COUNT(*))
            FROM refund_requests WHERE status='paid' AND paid_at >= $1 AND paid_at < $2),
          'previous_period',jsonb_build_object(
            'from',$8::text,
            'to',$9::text,
            'receipts',(SELECT jsonb_build_object('amount_vnd',COALESCE(SUM(amount_vnd),0),'count',COUNT(*))
              FROM payment_records WHERE status='confirmed' AND method <> 'complimentary' AND amount_vnd > 0 AND confirmed_at >= $6 AND confirmed_at < $7),
            'refunds',(SELECT jsonb_build_object('amount_vnd',COALESCE(SUM(amount_vnd),0),'count',COUNT(*))
              FROM refund_requests WHERE status='paid' AND paid_at >= $6 AND paid_at < $7)
          ),
          'lessons_summary',(SELECT jsonb_build_object(
            'completed',COUNT(*) FILTER (WHERE status='completed'),
            'scheduled',COUNT(*) FILTER (WHERE status='scheduled'),
            'no_show',COUNT(*) FILTER (WHERE status='no_show'),
            'cancelled',COUNT(*) FILTER (WHERE status='cancelled')
          ) FROM lessons WHERE starts_at >= $1 AND starts_at < $2),
          'series',COALESCE((SELECT jsonb_agg(row_to_json(ps) ORDER BY date) FROM period_series ps),'[]'),
          'bank_exceptions',(SELECT COUNT(*) FROM payment_webhook_events WHERE status='needs_review'),
          'pending_refunds',jsonb_build_object('count',(SELECT COUNT(*) FROM refund_queue),'items',COALESCE((SELECT jsonb_agg(row_to_json(q) ORDER BY created_at,id) FROM (SELECT * FROM refund_queue ORDER BY created_at,id LIMIT 6) q),'[]')),
          'lessons_today',jsonb_build_object('count',(SELECT COUNT(*) FROM today),'items',COALESCE((SELECT jsonb_agg(row_to_json(q) ORDER BY starts_at,id) FROM (SELECT * FROM today ORDER BY starts_at,id LIMIT 12) q),'[]')),
          'overdue_lessons',jsonb_build_object('count',(SELECT COUNT(*) FROM overdue),'items',COALESCE((SELECT jsonb_agg(row_to_json(q) ORDER BY ends_at,id) FROM (SELECT * FROM overdue ORDER BY ends_at,id LIMIT 6) q),'[]')),
          'pending_payments',jsonb_build_object('count',(SELECT COUNT(*) FROM payments),'items',COALESCE((SELECT jsonb_agg(row_to_json(q) ORDER BY created_at,id) FROM (SELECT * FROM payments ORDER BY created_at,id LIMIT 6) q),'[]')),
          'admissions',jsonb_build_object('pending',(SELECT COUNT(*) FROM admission_requests WHERE status='pending' AND email_verification_expires_at IS NULL),'needs_information',(SELECT COUNT(*) FROM admission_requests WHERE status='needs_information')),
          'low_credits',jsonb_build_object('count',(SELECT COUNT(*) FROM low),'items',COALESCE((SELECT jsonb_agg(row_to_json(q) ORDER BY available,enrollment_id) FROM (SELECT * FROM low ORDER BY available,enrollment_id LIMIT 6) q),'[]'))
        ) AS data`,
        [
          window.from_instant,
          window.to_exclusive,
          window.today_start,
          window.today_end,
          now,
          prev.from_instant,
          prev.to_exclusive,
          prev.from,
          prev.to,
        ],
      );
      const parsed = dashboardOutput.parse({
        ...result.rows[0]?.data,
        as_of: now.toISOString(),
        today: window.today,
        from: input.from,
        to: input.to,
        from_instant: window.from_instant,
        to_exclusive: window.to_exclusive,
        visible_sections: {
          billing: canViewBilling,
          scheduling: canViewScheduling,
          admissions: canViewAdmissions,
        },
      });
      return {
        ...parsed,
        receipts: canViewBilling ? parsed.receipts : { amount_vnd: 0, count: 0 },
        refunds: canViewBilling ? parsed.refunds : { amount_vnd: 0, count: 0 },
        previous_period: canViewBilling
          ? parsed.previous_period
          : {
              from: parsed.previous_period.from,
              to: parsed.previous_period.to,
              receipts: { amount_vnd: 0, count: 0 },
              refunds: { amount_vnd: 0, count: 0 },
            },
        bank_exceptions: canViewBilling ? parsed.bank_exceptions : 0,
        pending_refunds: canViewBilling ? parsed.pending_refunds : { count: 0, items: [] },
        pending_payments: canViewBilling ? parsed.pending_payments : { count: 0, items: [] },
        low_credits: canViewBilling ? parsed.low_credits : { count: 0, items: [] },
        lessons_today: canViewScheduling ? parsed.lessons_today : { count: 0, items: [] },
        overdue_lessons: canViewScheduling ? parsed.overdue_lessons : { count: 0, items: [] },
        lessons_summary: canViewScheduling
          ? parsed.lessons_summary
          : { completed: 0, scheduled: 0, no_show: 0, cancelled: 0 },
        admissions: canViewAdmissions ? parsed.admissions : { pending: 0, needs_information: 0 },
        series: parsed.series.map((point) => ({
          ...point,
          receipts_vnd: canViewBilling ? point.receipts_vnd : 0,
          refunds_vnd: canViewBilling ? point.refunds_vnd : 0,
          lessons_completed: canViewScheduling ? point.lessons_completed : 0,
          lessons_scheduled: canViewScheduling ? point.lessons_scheduled : 0,
          lessons_no_show: canViewScheduling ? point.lessons_no_show : 0,
        })),
      };
    });
  }
}
