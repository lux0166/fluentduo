-- F17: Revenue recognition (Deferred vs Recognized), Teacher Utilization, and Learner Retention Cohort views.
-- All revenue calculations strictly use actual paid VND (payment_credit_lots.amount_vnd / payment_records.amount_vnd),
-- never list price (courses.price_vnd), and preserve exact integer VND conservation:
--   recognized_vnd + refunded_vnd + deferred_vnd === total_confirmed_payments_vnd.

CREATE OR REPLACE VIEW recognized_revenue WITH (security_invoker = true) AS
WITH enrollment_consumed AS (
    SELECT
        ce.enrollment_id,
        GREATEST(0, COALESCE(SUM(ce.consumed_delta), 0))::bigint AS total_consumed
    FROM credit_entries ce
    WHERE ce.enrollment_id IS NOT NULL
    GROUP BY ce.enrollment_id
),
credit_buckets AS (
    SELECT
        'lot'::text AS source_kind,
        l.id AS lot_id,
        NULL::uuid AS transfer_id,
        l.payment_id,
        l.enrollment_id,
        l.remaining_units::bigint AS consumable_units,
        l.remaining_units::bigint AS lot_remaining_units,
        l.held_units::bigint AS lot_held_units,
        l.expired_units::bigint AS lot_expired_units,
        l.total_units::bigint AS total_units,
        l.amount_vnd::bigint AS lot_amount_vnd,
        0::bigint AS transfer_amount_vnd,
        l.created_at AS bucket_created_at,
        l.created_at AS source_lot_created_at,
        l.id AS bucket_sort_id
    FROM payment_credit_lots l
    UNION ALL
    SELECT
        'lot'::text AS source_kind,
        p.id AS lot_id,
        NULL::uuid AS transfer_id,
        p.id AS payment_id,
        p.enrollment_id,
        p.credit_units::bigint AS consumable_units,
        p.credit_units::bigint AS lot_remaining_units,
        0::bigint AS lot_held_units,
        0::bigint AS lot_expired_units,
        p.credit_units::bigint AS total_units,
        p.amount_vnd::bigint AS lot_amount_vnd,
        0::bigint AS transfer_amount_vnd,
        COALESCE(p.confirmed_at, p.created_at) AS bucket_created_at,
        COALESCE(p.confirmed_at, p.created_at) AS source_lot_created_at,
        p.id AS bucket_sort_id
    FROM payment_records p
    LEFT JOIN payment_credit_lots l ON l.payment_id = p.id
    WHERE p.status = 'confirmed' AND l.id IS NULL
    UNION ALL
    SELECT
        'transfer'::text AS source_kind,
        cta.lot_id,
        cta.transfer_id,
        pcl.payment_id,
        ct.to_enrollment_id AS enrollment_id,
        cta.units::bigint AS consumable_units,
        0::bigint AS lot_remaining_units,
        0::bigint AS lot_held_units,
        0::bigint AS lot_expired_units,
        cta.units::bigint AS total_units,
        0::bigint AS lot_amount_vnd,
        cta.amount_vnd::bigint AS transfer_amount_vnd,
        ct.created_at AS bucket_created_at,
        pcl.created_at AS source_lot_created_at,
        cta.lot_id AS bucket_sort_id
    FROM credit_transfer_allocations cta
    JOIN credit_transfers ct ON ct.id = cta.transfer_id
    JOIN payment_credit_lots pcl ON pcl.id = cta.lot_id
),
bucket_fifo AS (
    SELECT
        b.*,
        COALESCE(ec.total_consumed, 0::bigint) AS enrollment_consumed_units,
        COALESCE(
            SUM(b.consumable_units) OVER (
                PARTITION BY b.enrollment_id
                ORDER BY b.bucket_created_at ASC, b.source_lot_created_at ASC, b.bucket_sort_id ASC
                ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
            ),
            0::bigint
        ) AS prev_units
    FROM credit_buckets b
    LEFT JOIN enrollment_consumed ec ON ec.enrollment_id = b.enrollment_id
),
bucket_allocated AS (
    SELECT
        bf.*,
        GREATEST(0::bigint, LEAST(bf.consumable_units, bf.enrollment_consumed_units - bf.prev_units)) AS consumed_units,
        CASE
            WHEN bf.source_kind = 'lot' THEN
                bf.lot_amount_vnd
                - COALESCE((
                    SELECT SUM(rra.amount_vnd)::bigint
                    FROM refund_request_allocations rra
                    JOIN refund_requests rr ON rr.id = rra.refund_id
                    WHERE rra.lot_id = bf.lot_id AND rr.status = 'paid'
                ), 0::bigint)
                - COALESCE((
                    SELECT SUM(cta.amount_vnd)::bigint
                    FROM credit_transfer_allocations cta
                    WHERE cta.lot_id = bf.lot_id
                ), 0::bigint)
            ELSE bf.transfer_amount_vnd
        END AS net_bucket_vnd
    FROM bucket_fifo bf
),
bucket_valuation AS (
    SELECT
        ba.*,
        CASE
            WHEN ba.source_kind = 'lot' THEN ba.consumed_units + ba.lot_expired_units
            ELSE ba.consumed_units
        END AS recognized_units,
        CASE
            WHEN ba.source_kind = 'lot' THEN (ba.lot_remaining_units - ba.consumed_units) + ba.lot_held_units
            ELSE ba.consumable_units - ba.consumed_units
        END AS deferred_units,
        CASE
            WHEN ba.source_kind = 'lot' THEN ba.lot_remaining_units + ba.lot_held_units + ba.lot_expired_units
            ELSE ba.consumable_units
        END AS net_bucket_units
    FROM bucket_allocated ba
)
SELECT
    bv.source_kind,
    bv.lot_id,
    bv.transfer_id,
    bv.payment_id,
    bv.enrollment_id,
    e.student_id,
    e.course_id,
    bv.total_units::integer AS total_units,
    bv.consumed_units::integer AS consumed_units,
    bv.lot_expired_units::integer AS expired_units,
    bv.recognized_units::integer AS recognized_units,
    CASE
        WHEN bv.deferred_units <= 0 THEN bv.net_bucket_vnd
        WHEN bv.net_bucket_units <= 0 THEN 0::bigint
        ELSE ((bv.net_bucket_vnd * bv.recognized_units) / bv.net_bucket_units)::bigint
    END AS recognized_vnd,
    bv.bucket_created_at AS recognized_at
FROM bucket_valuation bv
JOIN enrollments e ON e.id = bv.enrollment_id;

CREATE OR REPLACE VIEW deferred_revenue_liability WITH (security_invoker = true) AS
WITH enrollment_consumed AS (
    SELECT
        ce.enrollment_id,
        GREATEST(0, COALESCE(SUM(ce.consumed_delta), 0))::bigint AS total_consumed
    FROM credit_entries ce
    WHERE ce.enrollment_id IS NOT NULL
    GROUP BY ce.enrollment_id
),
credit_buckets AS (
    SELECT
        'lot'::text AS source_kind,
        l.id AS lot_id,
        NULL::uuid AS transfer_id,
        l.payment_id,
        l.enrollment_id,
        l.remaining_units::bigint AS consumable_units,
        l.remaining_units::bigint AS lot_remaining_units,
        l.held_units::bigint AS lot_held_units,
        l.expired_units::bigint AS lot_expired_units,
        l.amount_vnd::bigint AS lot_amount_vnd,
        0::bigint AS transfer_amount_vnd,
        l.expires_at,
        l.created_at AS bucket_created_at,
        l.created_at AS source_lot_created_at,
        l.id AS bucket_sort_id
    FROM payment_credit_lots l
    UNION ALL
    SELECT
        'lot'::text AS source_kind,
        p.id AS lot_id,
        NULL::uuid AS transfer_id,
        p.id AS payment_id,
        p.enrollment_id,
        p.credit_units::bigint AS consumable_units,
        p.credit_units::bigint AS lot_remaining_units,
        0::bigint AS lot_held_units,
        0::bigint AS lot_expired_units,
        p.amount_vnd::bigint AS lot_amount_vnd,
        0::bigint AS transfer_amount_vnd,
        NULL::timestamptz AS expires_at,
        COALESCE(p.confirmed_at, p.created_at) AS bucket_created_at,
        COALESCE(p.confirmed_at, p.created_at) AS source_lot_created_at,
        p.id AS bucket_sort_id
    FROM payment_records p
    LEFT JOIN payment_credit_lots l ON l.payment_id = p.id
    WHERE p.status = 'confirmed' AND l.id IS NULL
    UNION ALL
    SELECT
        'transfer'::text AS source_kind,
        cta.lot_id,
        cta.transfer_id,
        pcl.payment_id,
        ct.to_enrollment_id AS enrollment_id,
        cta.units::bigint AS consumable_units,
        0::bigint AS lot_remaining_units,
        0::bigint AS lot_held_units,
        0::bigint AS lot_expired_units,
        0::bigint AS lot_amount_vnd,
        cta.amount_vnd::bigint AS transfer_amount_vnd,
        NULL::timestamptz AS expires_at,
        ct.created_at AS bucket_created_at,
        pcl.created_at AS source_lot_created_at,
        cta.lot_id AS bucket_sort_id
    FROM credit_transfer_allocations cta
    JOIN credit_transfers ct ON ct.id = cta.transfer_id
    JOIN payment_credit_lots pcl ON pcl.id = cta.lot_id
),
bucket_fifo AS (
    SELECT
        b.*,
        COALESCE(ec.total_consumed, 0::bigint) AS enrollment_consumed_units,
        COALESCE(
            SUM(b.consumable_units) OVER (
                PARTITION BY b.enrollment_id
                ORDER BY b.bucket_created_at ASC, b.source_lot_created_at ASC, b.bucket_sort_id ASC
                ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
            ),
            0::bigint
        ) AS prev_units
    FROM credit_buckets b
    LEFT JOIN enrollment_consumed ec ON ec.enrollment_id = b.enrollment_id
),
bucket_allocated AS (
    SELECT
        bf.*,
        GREATEST(0::bigint, LEAST(bf.consumable_units, bf.enrollment_consumed_units - bf.prev_units)) AS consumed_units,
        CASE
            WHEN bf.source_kind = 'lot' THEN
                bf.lot_amount_vnd
                - COALESCE((
                    SELECT SUM(rra.amount_vnd)::bigint
                    FROM refund_request_allocations rra
                    JOIN refund_requests rr ON rr.id = rra.refund_id
                    WHERE rra.lot_id = bf.lot_id AND rr.status = 'paid'
                ), 0::bigint)
                - COALESCE((
                    SELECT SUM(cta.amount_vnd)::bigint
                    FROM credit_transfer_allocations cta
                    WHERE cta.lot_id = bf.lot_id
                ), 0::bigint)
            ELSE bf.transfer_amount_vnd
        END AS net_bucket_vnd
    FROM bucket_fifo bf
),
bucket_valuation AS (
    SELECT
        ba.*,
        CASE
            WHEN ba.source_kind = 'lot' THEN ba.consumed_units + ba.lot_expired_units
            ELSE ba.consumed_units
        END AS recognized_units,
        CASE
            WHEN ba.source_kind = 'lot' THEN (ba.lot_remaining_units - ba.consumed_units) + ba.lot_held_units
            ELSE ba.consumable_units - ba.consumed_units
        END AS deferred_units,
        CASE
            WHEN ba.source_kind = 'lot' THEN ba.lot_remaining_units + ba.lot_held_units + ba.lot_expired_units
            ELSE ba.consumable_units
        END AS net_bucket_units
    FROM bucket_allocated ba
),
bucket_final AS (
    SELECT
        bv.*,
        CASE
            WHEN bv.deferred_units <= 0 THEN bv.net_bucket_vnd
            WHEN bv.net_bucket_units <= 0 THEN 0::bigint
            ELSE ((bv.net_bucket_vnd * bv.recognized_units) / bv.net_bucket_units)::bigint
        END AS recognized_vnd
    FROM bucket_valuation bv
)
SELECT
    bf.source_kind,
    bf.lot_id,
    bf.transfer_id,
    bf.payment_id,
    bf.enrollment_id,
    e.student_id,
    e.course_id,
    (bf.consumable_units - bf.consumed_units)::integer AS remaining_unconsumed_units,
    bf.lot_held_units::integer AS held_units,
    bf.deferred_units::integer AS deferred_units,
    (bf.net_bucket_vnd - bf.recognized_vnd)::bigint AS deferred_vnd,
    bf.expires_at,
    bf.bucket_created_at AS created_at
FROM bucket_final bf
JOIN enrollments e ON e.id = bf.enrollment_id;

CREATE OR REPLACE VIEW teacher_utilization WITH (security_invoker = true) AS
WITH avail_monthly AS (
    SELECT
        ta.teacher_id,
        to_char(ta.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM') AS period_month,
        SUM(EXTRACT(EPOCH FROM (ta.ends_at - ta.starts_at)) / 3600.0) AS available_hours
    FROM teacher_availabilities ta
    GROUP BY ta.teacher_id, to_char(ta.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM')
),
lesson_monthly AS (
    SELECT
        ld.teacher_id,
        to_char(ld.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM') AS period_month,
        SUM(ld.duration_minutes / 60.0) FILTER (WHERE ld.status = 'scheduled') AS scheduled_hours,
        SUM(ld.duration_minutes / 60.0) FILTER (WHERE ld.status IN ('completed', 'no_show')) AS completed_hours
    FROM lesson_details ld
    WHERE ld.status IN ('scheduled', 'completed', 'no_show')
    GROUP BY ld.teacher_id, to_char(ld.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM')
)
SELECT
    COALESCE(am.teacher_id, lm.teacher_id) AS teacher_id,
    u.display_name AS teacher_name,
    COALESCE(am.period_month, lm.period_month) AS period_month,
    ROUND(COALESCE(am.available_hours, 0)::numeric, 2)::float8 AS available_hours,
    ROUND(COALESCE(lm.scheduled_hours, 0)::numeric, 2)::float8 AS booked_hours,
    ROUND(COALESCE(lm.completed_hours, 0)::numeric, 2)::float8 AS completed_hours,
    ROUND((COALESCE(lm.scheduled_hours, 0) + COALESCE(lm.completed_hours, 0))::numeric, 2)::float8 AS utilized_hours,
    CASE
        WHEN COALESCE(am.available_hours, 0) > 0 THEN
            LEAST(1.0, ROUND(((COALESCE(lm.scheduled_hours, 0) + COALESCE(lm.completed_hours, 0)) / am.available_hours)::numeric, 4))::float8
        ELSE 0::float8
    END AS utilization_rate
FROM avail_monthly am
FULL OUTER JOIN lesson_monthly lm
    ON lm.teacher_id = am.teacher_id AND lm.period_month = am.period_month
JOIN users u ON u.id = COALESCE(am.teacher_id, lm.teacher_id);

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

GRANT SELECT ON recognized_revenue, deferred_revenue_liability, teacher_utilization, learner_retention_cohorts TO app_reader;
