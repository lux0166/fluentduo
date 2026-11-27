CREATE TABLE admin_roles (
    id UUID PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z][a-z0-9_]{1,63}$'),
    name TEXT NOT NULL CHECK (LENGTH(BTRIM(name)) BETWEEN 1 AND 80),
    description TEXT NOT NULL DEFAULT '' CHECK (LENGTH(description) <= 300),
    is_system BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE admin_role_permissions (
    role_id UUID NOT NULL REFERENCES admin_roles(id) ON DELETE CASCADE,
    permission TEXT NOT NULL CHECK (
        permission IN (
            'dashboard.view',
            'billing.view',
            'billing.manage',
            'billing.refunds.approve',
            'academics.view',
            'academics.manage',
            'admissions.view',
            'admissions.manage',
            'scheduling.view',
            'scheduling.manage',
            'quality.view',
            'users.view',
            'users.manage',
            'rbac.manage',
            'ai.view',
            'ai.manage',
            'ai.settings.manage',
            'audit.view'
        )
    ),
    PRIMARY KEY (role_id, permission)
);

CREATE TABLE user_admin_roles (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id UUID NOT NULL REFERENCES admin_roles(id) ON DELETE RESTRICT,
    assigned_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, role_id)
);

CREATE INDEX user_admin_roles_role_id_idx ON user_admin_roles(role_id);

INSERT INTO admin_roles (id, slug, name, description, is_system) VALUES
    (
        '00000000-0000-4000-a000-000000000001',
        'super_admin',
        'Quản trị tối cao',
        'Toàn quyền quản trị hệ thống, phân quyền và cấu hình bảo mật.',
        TRUE
    ),
    (
        '00000000-0000-4000-a000-000000000002',
        'finance_admin',
        'Kế toán & Tài chính',
        'Quản lý thanh toán, hoàn tiền và tra cứu nhật ký tài chính.',
        TRUE
    ),
    (
        '00000000-0000-4000-a000-000000000003',
        'academic_admin',
        'Quản lý Học vụ',
        'Quản lý khóa học, ghi danh, tuyển sinh và theo dõi chất lượng học tập.',
        TRUE
    ),
    (
        '00000000-0000-4000-a000-000000000004',
        'operations_admin',
        'Điều phối Vận hành',
        'Điều phối lịch học, tuyển sinh và chất lượng giảng dạy hằng ngày.',
        TRUE
    ),
    (
        '00000000-0000-4000-a000-000000000005',
        'auditor',
        'Kiểm toán viên',
        'Quyền chỉ đọc trên toàn bộ phân hệ nghiệp vụ và nhật ký kiểm toán.',
        TRUE
    )
ON CONFLICT DO NOTHING;

INSERT INTO admin_role_permissions (role_id, permission) VALUES
    ('00000000-0000-4000-a000-000000000001', 'dashboard.view'),
    ('00000000-0000-4000-a000-000000000001', 'billing.view'),
    ('00000000-0000-4000-a000-000000000001', 'billing.manage'),
    ('00000000-0000-4000-a000-000000000001', 'billing.refunds.approve'),
    ('00000000-0000-4000-a000-000000000001', 'academics.view'),
    ('00000000-0000-4000-a000-000000000001', 'academics.manage'),
    ('00000000-0000-4000-a000-000000000001', 'admissions.view'),
    ('00000000-0000-4000-a000-000000000001', 'admissions.manage'),
    ('00000000-0000-4000-a000-000000000001', 'scheduling.view'),
    ('00000000-0000-4000-a000-000000000001', 'scheduling.manage'),
    ('00000000-0000-4000-a000-000000000001', 'quality.view'),
    ('00000000-0000-4000-a000-000000000001', 'users.view'),
    ('00000000-0000-4000-a000-000000000001', 'users.manage'),
    ('00000000-0000-4000-a000-000000000001', 'rbac.manage'),
    ('00000000-0000-4000-a000-000000000001', 'ai.view'),
    ('00000000-0000-4000-a000-000000000001', 'ai.manage'),
    ('00000000-0000-4000-a000-000000000001', 'ai.settings.manage'),
    ('00000000-0000-4000-a000-000000000001', 'audit.view'),

    ('00000000-0000-4000-a000-000000000002', 'dashboard.view'),
    ('00000000-0000-4000-a000-000000000002', 'billing.view'),
    ('00000000-0000-4000-a000-000000000002', 'billing.manage'),
    ('00000000-0000-4000-a000-000000000002', 'billing.refunds.approve'),
    ('00000000-0000-4000-a000-000000000002', 'academics.view'),
    ('00000000-0000-4000-a000-000000000002', 'audit.view'),

    ('00000000-0000-4000-a000-000000000003', 'dashboard.view'),
    ('00000000-0000-4000-a000-000000000003', 'academics.view'),
    ('00000000-0000-4000-a000-000000000003', 'academics.manage'),
    ('00000000-0000-4000-a000-000000000003', 'admissions.view'),
    ('00000000-0000-4000-a000-000000000003', 'admissions.manage'),
    ('00000000-0000-4000-a000-000000000003', 'scheduling.view'),
    ('00000000-0000-4000-a000-000000000003', 'quality.view'),
    ('00000000-0000-4000-a000-000000000003', 'users.view'),

    ('00000000-0000-4000-a000-000000000004', 'dashboard.view'),
    ('00000000-0000-4000-a000-000000000004', 'scheduling.view'),
    ('00000000-0000-4000-a000-000000000004', 'scheduling.manage'),
    ('00000000-0000-4000-a000-000000000004', 'academics.view'),
    ('00000000-0000-4000-a000-000000000004', 'quality.view'),
    ('00000000-0000-4000-a000-000000000004', 'admissions.view'),
    ('00000000-0000-4000-a000-000000000004', 'admissions.manage'),
    ('00000000-0000-4000-a000-000000000004', 'users.view'),

    ('00000000-0000-4000-a000-000000000005', 'dashboard.view'),
    ('00000000-0000-4000-a000-000000000005', 'billing.view'),
    ('00000000-0000-4000-a000-000000000005', 'academics.view'),
    ('00000000-0000-4000-a000-000000000005', 'admissions.view'),
    ('00000000-0000-4000-a000-000000000005', 'scheduling.view'),
    ('00000000-0000-4000-a000-000000000005', 'quality.view'),
    ('00000000-0000-4000-a000-000000000005', 'users.view'),
    ('00000000-0000-4000-a000-000000000005', 'ai.view'),
    ('00000000-0000-4000-a000-000000000005', 'audit.view')
ON CONFLICT DO NOTHING;

LOCK TABLE user_roles IN SHARE ROW EXCLUSIVE MODE;

INSERT INTO user_admin_roles (user_id, role_id)
SELECT ur.user_id, '00000000-0000-4000-a000-000000000001'
FROM user_roles ur
WHERE ur.role = 'admin'
ON CONFLICT DO NOTHING;

CREATE FUNCTION sync_user_admin_roles_on_user_roles() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.role = 'admin' AND NOT EXISTS (
            SELECT 1 FROM user_admin_roles WHERE user_id = NEW.user_id
        ) THEN
            INSERT INTO user_admin_roles (user_id, role_id)
            VALUES (NEW.user_id, '00000000-0000-4000-a000-000000000001')
            ON CONFLICT DO NOTHING;
        END IF;
        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        IF OLD.role = 'admin' THEN
            DELETE FROM user_admin_roles WHERE user_id = OLD.user_id;
        END IF;
        RETURN OLD;
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER user_roles_sync_admin_roles
AFTER INSERT OR DELETE ON user_roles
FOR EACH ROW EXECUTE FUNCTION sync_user_admin_roles_on_user_roles();

GRANT DELETE ON user_roles TO app_writer;
GRANT SELECT ON admin_roles, admin_role_permissions, user_admin_roles TO app_reader;
GRANT INSERT, UPDATE, DELETE ON admin_roles, admin_role_permissions, user_admin_roles TO app_writer;
