-- Direct 1-1 messaging (Student <-> Teacher) and Support Tickets (<-> Admin).

CREATE TABLE IF NOT EXISTS chat_threads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES users(id),
    teacher_id UUID NOT NULL REFERENCES users(id),
    last_message_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (student_id <> teacher_id),
    UNIQUE (enrollment_id, teacher_id)
);

CREATE INDEX IF NOT EXISTS chat_threads_student_idx
    ON chat_threads (student_id, last_message_at DESC NULLS LAST, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS chat_threads_teacher_idx
    ON chat_threads (teacher_id, last_message_at DESC NULLS LAST, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    thread_id UUID NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES users(id),
    body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000 AND char_length(body) <= 4000),
    attachment_id UUID NULL,
    read_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS chat_messages_thread_created_idx
    ON chat_messages (thread_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS chat_messages_thread_unread_idx
    ON chat_messages (thread_id, sender_id)
    WHERE read_at IS NULL;

CREATE TABLE IF NOT EXISTS support_tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_code TEXT UNIQUE NOT NULL CHECK (char_length(btrim(ticket_code)) BETWEEN 3 AND 40),
    requester_id UUID NOT NULL REFERENCES users(id),
    requester_role TEXT NOT NULL CHECK (requester_role IN ('student', 'teacher')),
    category TEXT NOT NULL
        CHECK (category IN ('billing', 'scheduling', 'technical', 'teacher_change', 'complaint', 'other')),
    enrollment_id UUID NULL REFERENCES enrollments(id) ON DELETE SET NULL,
    lesson_id UUID NULL REFERENCES lessons(id) ON DELETE SET NULL,
    subject TEXT NOT NULL CHECK (char_length(btrim(subject)) BETWEEN 1 AND 200 AND char_length(subject) <= 200),
    status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'in_progress', 'waiting_user', 'resolved', 'closed')),
    priority TEXT NOT NULL DEFAULT 'normal'
        CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
    assigned_to UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    sla_due_at TIMESTAMPTZ NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '24 hours'),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS support_tickets_requester_idx
    ON support_tickets (requester_id, updated_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS support_tickets_admin_queue_idx
    ON support_tickets (status, priority, sla_due_at ASC, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS support_tickets_assigned_idx
    ON support_tickets (assigned_to, status, updated_at DESC)
    WHERE assigned_to IS NOT NULL;

CREATE TABLE IF NOT EXISTS support_ticket_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES users(id),
    is_internal_note BOOLEAN NOT NULL DEFAULT FALSE,
    body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000 AND char_length(body) <= 4000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS support_ticket_messages_ticket_idx
    ON support_ticket_messages (ticket_id, created_at ASC, id ASC);

ALTER TABLE admin_role_permissions
    DROP CONSTRAINT IF EXISTS admin_role_permissions_permission_check;

ALTER TABLE admin_role_permissions
    ADD CONSTRAINT admin_role_permissions_permission_check CHECK (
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
    ('00000000-0000-4000-a000-000000000001', 'support.view'),
    ('00000000-0000-4000-a000-000000000001', 'support.manage'),
    ('00000000-0000-4000-a000-000000000004', 'support.view'),
    ('00000000-0000-4000-a000-000000000004', 'support.manage')
ON CONFLICT DO NOTHING;

GRANT SELECT ON chat_threads, chat_messages, support_tickets, support_ticket_messages TO app_reader;
GRANT SELECT, INSERT, UPDATE ON chat_threads, chat_messages, support_tickets, support_ticket_messages TO app_writer;
