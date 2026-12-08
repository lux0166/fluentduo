-- Exclude complimentary (0 VND) trial credits from paid learner retention cohorts
-- so first-time paid VietQR buyers are never falsely counted as renewed_students.

CREATE OR REPLACE VIEW learner_retention_cohorts WITH (security_invoker = true) AS
WITH student_payments AS (
    SELECT
        e.student_id,
        to_char(MIN(COALESCE(p.confirmed_at, p.created_at)) AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM') AS cohort_month,
        COUNT(DISTINCT p.id)::integer AS confirmed_payments_count,
        COUNT(DISTINCT e.id)::integer AS confirmed_enrollments_count,
        COALESCE(SUM(p.amount_vnd), 0)::bigint AS total_paid_vnd
    FROM payment_records p
    JOIN enrollments e ON e.id = p.enrollment_id
    WHERE p.status = 'confirmed'
      AND p.method <> 'complimentary'
      AND p.amount_vnd > 0
    GROUP BY e.student_id
)
SELECT
    sp.cohort_month,
    COUNT(*)::integer AS cohort_size,
    COUNT(*) FILTER (WHERE sp.confirmed_payments_count >= 2)::integer AS renewed_students,
    COUNT(*) FILTER (WHERE sp.confirmed_enrollments_count >= 2)::integer AS multi_enrollment_students,
    CASE
        WHEN COUNT(*) > 0 THEN
            ROUND((COUNT(*) FILTER (WHERE sp.confirmed_payments_count >= 2))::numeric / COUNT(*)::numeric, 4)::float8
        ELSE 0::float8
    END AS retention_rate,
    COALESCE(SUM(sp.total_paid_vnd), 0)::bigint AS total_cohort_revenue_vnd
FROM student_payments sp
GROUP BY sp.cohort_month
ORDER BY sp.cohort_month DESC;

GRANT SELECT ON learner_retention_cohorts TO app_reader;
