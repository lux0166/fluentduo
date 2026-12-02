-- Dynamic platform policy settings, admin broadcasts, rubric CRUD grants, and settings.manage / notifications.broadcast RBAC permissions.

CREATE TABLE IF NOT EXISTS platform_settings (
    key TEXT PRIMARY KEY CHECK (char_length(btrim(key)) BETWEEN 1 AND 80),
    value_json JSONB NOT NULL,
    description TEXT NULL,
    updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO platform_settings (key, value_json, description) VALUES
    ('min_advance_booking_hours', '2'::jsonb, 'Số giờ tối thiểu học viên phải đặt lịch trước giờ học bắt đầu.'),
    ('max_booking_days', '30'::jsonb, 'Số ngày tối đa cho phép đặt lịch trước tính từ thời điểm hiện tại.'),
    ('refund_notice_hours', '12'::jsonb, 'Số giờ tối thiểu trước buổi học để học viên hủy miễn phí hoàn buổi.'),
    ('reschedule_notice_hours', '12'::jsonb, 'Số giờ tối thiểu trước buổi học để học viên được phép đổi lịch.'),
    ('max_student_reschedules', '2'::jsonb, 'Số lần đổi lịch tối đa học viên được phép thực hiện cho một chuỗi buổi học.'),
    ('noshow_grace_minutes', '15'::jsonb, 'Số phút ân hạn sau giờ bắt đầu trước khi ghi nhận vắng mặt.'),
    ('overdue_reminder_hours', '2'::jsonb, 'Số giờ sau khi kết thúc buổi học để tự động nhắc giáo viên chốt điểm danh.'),
    ('overdue_escalation_hours', '24'::jsonb, 'Số giờ sau khi kết thúc buổi học để cảnh báo quản trị viên khi chưa chốt điểm danh.'),
    ('allowed_meeting_hosts', '["meet.google.com","zoom.us"]'::jsonb, 'Danh sách tên miền phòng học trực tuyến hợp lệ.'),
    ('vietqr_bank_config', '{}'::jsonb, 'Cấu hình tài khoản ngân hàng VietQR (bank_bin, bank_account, bank_account_name).')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS admin_broadcasts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    target_audience TEXT NOT NULL CHECK (target_audience IN ('all', 'students', 'teachers')),
    title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
    body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
    send_email BOOLEAN NOT NULL DEFAULT FALSE,
    recipient_count INTEGER NOT NULL DEFAULT 0 CHECK (recipient_count >= 0),
    created_by UUID NOT NULL REFERENCES users(id),
    sent_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS admin_broadcasts_sent_at_idx
    ON admin_broadcasts (sent_at DESC, id DESC);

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
            'notifications.broadcast',
            'users.view',
            'users.manage',
            'rbac.manage',
            'ai.view',
            'ai.manage',
            'ai.settings.manage',
            'settings.manage',
            'audit.view'
        )
    );

INSERT INTO admin_role_permissions (role_id, permission) VALUES
    ('00000000-0000-4000-a000-000000000001', 'settings.manage'),
    ('00000000-0000-4000-a000-000000000001', 'notifications.broadcast'),
    ('00000000-0000-4000-a000-000000000004', 'notifications.broadcast')
ON CONFLICT DO NOTHING;

GRANT SELECT ON platform_settings, admin_broadcasts TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON platform_settings, admin_broadcasts TO app_writer;
GRANT SELECT, INSERT, UPDATE, DELETE ON rubric_definitions, rubric_criteria TO app_writer;
