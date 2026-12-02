-- Teacher payroll cycles, payout items, teacher bank payout account fields, and payroll.manage RBAC permission.

ALTER TABLE teacher_profiles
    ADD COLUMN IF NOT EXISTS bank_bin TEXT,
    ADD COLUMN IF NOT EXISTS bank_name TEXT,
    ADD COLUMN IF NOT EXISTS bank_account_number TEXT,
    ADD COLUMN IF NOT EXISTS bank_account_holder TEXT;

CREATE TABLE IF NOT EXISTS payroll_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    period_month TEXT UNIQUE NOT NULL CHECK (period_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'paid')),
    no_show_pay_ratio NUMERIC(4, 2) NOT NULL DEFAULT 0.50 CHECK (no_show_pay_ratio >= 0 AND no_show_pay_ratio <= 1),
    late_cancel_pay_ratio NUMERIC(4, 2) NOT NULL DEFAULT 0.50 CHECK (late_cancel_pay_ratio >= 0 AND late_cancel_pay_ratio <= 1),
    total_payout_vnd BIGINT NOT NULL DEFAULT 0 CHECK (total_payout_vnd >= 0),
    approved_by UUID NULL REFERENCES users(id),
    approved_at TIMESTAMPTZ NULL,
    paid_at TIMESTAMPTZ NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS payroll_runs_period_idx
    ON payroll_runs (period_month DESC, id DESC);

CREATE TABLE IF NOT EXISTS payroll_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id UUID NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
    teacher_id UUID NOT NULL REFERENCES users(id),
    completed_lessons INTEGER NOT NULL CHECK (completed_lessons >= 0),
    student_noshow_lessons INTEGER NOT NULL CHECK (student_noshow_lessons >= 0),
    late_cancel_lessons INTEGER NOT NULL CHECK (late_cancel_lessons >= 0),
    taught_hours NUMERIC(6, 1) NOT NULL CHECK (taught_hours >= 0),
    hourly_rate_snapshot_vnd BIGINT NOT NULL CHECK (hourly_rate_snapshot_vnd >= 0),
    base_payout_vnd BIGINT NOT NULL CHECK (base_payout_vnd >= 0),
    noshow_payout_vnd BIGINT NOT NULL CHECK (noshow_payout_vnd >= 0),
    bonus_vnd BIGINT NOT NULL DEFAULT 0 CHECK (bonus_vnd >= 0),
    deduction_vnd BIGINT NOT NULL DEFAULT 0 CHECK (deduction_vnd >= 0),
    adjustment_note TEXT NULL CHECK (adjustment_note IS NULL OR char_length(adjustment_note) <= 1000),
    final_payout_vnd BIGINT NOT NULL CHECK (final_payout_vnd >= 0),
    payout_status TEXT NOT NULL DEFAULT 'pending' CHECK (payout_status IN ('pending', 'paid')),
    payout_reference TEXT NULL CHECK (payout_reference IS NULL OR char_length(btrim(payout_reference)) BETWEEN 1 AND 128),
    paid_at TIMESTAMPTZ NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    UNIQUE (run_id, teacher_id)
);

CREATE INDEX IF NOT EXISTS payroll_items_run_idx
    ON payroll_items (run_id, teacher_id);

CREATE INDEX IF NOT EXISTS payroll_items_teacher_idx
    ON payroll_items (teacher_id, run_id);

ALTER TABLE admin_role_permissions
    DROP CONSTRAINT IF EXISTS admin_role_permissions_permission_check;

ALTER TABLE admin_role_permissions
    ADD CONSTRAINT admin_role_permissions_permission_check CHECK (
        permission IN (
            'dashboard.view',
            'billing.view',
            'billing.manage',
            'billing.refunds.approve',
            'payroll.manage',
            'academics.view',
            'academics.manage',
            'admissions.view',
            'admissions.manage',
            'scheduling.view',
            'scheduling.manage',
            'quality.view',
            'support.view',
            'support.manage',
            'users.view',
            'users.manage',
            'rbac.manage',
            'ai.view',
            'ai.manage',
            'ai.settings.manage',
            'audit.view'
        )
    );

INSERT INTO admin_role_permissions (role_id, permission) VALUES
    ('00000000-0000-4000-a000-000000000001', 'payroll.manage'),
    ('00000000-0000-4000-a000-000000000002', 'payroll.manage')
ON CONFLICT DO NOTHING;

GRANT SELECT ON payroll_runs, payroll_items TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON payroll_runs, payroll_items TO app_writer;
