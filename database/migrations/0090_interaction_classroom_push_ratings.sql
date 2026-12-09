-- Sprint 2 (Interaction): Native WebRTC P2P classroom, shared live scratchpads,
-- notification deep-links, chat attachment FK + email debounce + activity sorting,
-- and opt-in public reviews + teacher_profiles rating sync/backfill.

-- 1. Classroom: allow webrtc_p2p provider and heartbeat participant events + shared live scratchpads
DO $$
DECLARE c RECORD;
BEGIN
    FOR c IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'lesson_classroom_sessions'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%provider%'
    LOOP
        EXECUTE format('ALTER TABLE lesson_classroom_sessions DROP CONSTRAINT %I', c.conname);
    END LOOP;
END $$;

ALTER TABLE lesson_classroom_sessions
    ADD CONSTRAINT lesson_classroom_sessions_provider_check
        CHECK (provider IN ('webrtc_p2p', 'livekit', 'daily'));

DO $$
DECLARE c RECORD;
BEGIN
    FOR c IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'lesson_participant_events'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%event_type%'
    LOOP
        EXECUTE format('ALTER TABLE lesson_participant_events DROP CONSTRAINT %I', c.conname);
    END LOOP;
END $$;

ALTER TABLE lesson_participant_events
    ADD COLUMN IF NOT EXISTS media_state_json JSONB NULL,
    ADD CONSTRAINT lesson_participant_events_event_type_check
        CHECK (event_type IN ('joined', 'left', 'heartbeat'));

CREATE TABLE IF NOT EXISTS lesson_classroom_scratchpads (
    lesson_id UUID PRIMARY KEY REFERENCES lessons(id) ON DELETE CASCADE,
    shared_notes TEXT NOT NULL DEFAULT '' CHECK (char_length(shared_notes) <= 20000),
    vocab_items_json JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(vocab_items_json) = 'array'),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

GRANT SELECT ON lesson_classroom_scratchpads TO app_reader;
GRANT SELECT, INSERT, UPDATE ON lesson_classroom_scratchpads TO app_writer;

-- 2. Notifications: deep-link action_url, entity_type, entity_id
ALTER TABLE notifications
    ADD COLUMN IF NOT EXISTS action_url TEXT NULL,
    ADD COLUMN IF NOT EXISTS entity_type TEXT NULL,
    ADD COLUMN IF NOT EXISTS entity_id UUID NULL;

ALTER TABLE notifications
    DROP CONSTRAINT IF EXISTS notifications_action_url_check,
    DROP CONSTRAINT IF EXISTS notifications_entity_type_check,
    ADD CONSTRAINT notifications_action_url_check
        CHECK (
            action_url IS NULL
            OR (char_length(btrim(action_url)) BETWEEN 1 AND 512 AND action_url LIKE '/%')
        ),
    ADD CONSTRAINT notifications_entity_type_check
        CHECK (
            entity_type IS NULL
            OR entity_type IN (
                'lesson',
                'chat_thread',
                'assignment',
                'exam_attempt',
                'dispute',
                'ticket',
                'enrollment',
                'broadcast'
            )
        );

UPDATE notifications
SET entity_type = 'lesson',
    entity_id = lesson_id
WHERE lesson_id IS NOT NULL
  AND entity_type IS NULL;

-- 3. Chat attachments in learning_attachments + chat_messages FK + email debounce + activity sort indexes
ALTER TABLE learning_attachments
    ADD COLUMN IF NOT EXISTS chat_thread_id UUID NULL REFERENCES chat_threads(id) ON DELETE CASCADE;

DO $$
DECLARE c RECORD;
BEGIN
    FOR c IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'learning_attachments'::regclass
          AND contype = 'c'
          AND (
              pg_get_constraintdef(oid) LIKE '%owner_kind%'
              OR conname IN ('learning_attachments_owner_kind_check', 'learning_attachments_owner_scope_check')
          )
    LOOP
        EXECUTE format('ALTER TABLE learning_attachments DROP CONSTRAINT %I', c.conname);
    END LOOP;
END $$;

ALTER TABLE learning_attachments
    ADD CONSTRAINT learning_attachments_owner_kind_check
        CHECK (owner_kind IN ('assignment', 'submission', 'lesson', 'lesson_note', 'library_resource', 'chat_thread')),
    ADD CONSTRAINT learning_attachments_owner_scope_check
        CHECK (
            (owner_kind IN ('assignment', 'submission') AND assignment_id IS NOT NULL AND enrollment_id IS NOT NULL AND lesson_id IS NULL AND resource_id IS NULL AND chat_thread_id IS NULL)
            OR (owner_kind IN ('lesson', 'lesson_note') AND lesson_id IS NOT NULL AND enrollment_id IS NOT NULL AND assignment_id IS NULL AND resource_id IS NULL AND chat_thread_id IS NULL)
            OR (owner_kind = 'library_resource' AND resource_id IS NOT NULL AND assignment_id IS NULL AND lesson_id IS NULL AND enrollment_id IS NULL AND chat_thread_id IS NULL)
            OR (owner_kind = 'chat_thread' AND chat_thread_id IS NOT NULL AND enrollment_id IS NOT NULL AND assignment_id IS NULL AND lesson_id IS NULL AND resource_id IS NULL)
        );

CREATE INDEX IF NOT EXISTS learning_attachments_chat_thread_active_idx
    ON learning_attachments (chat_thread_id, created_at, id)
    WHERE deleted_at IS NULL AND chat_thread_id IS NOT NULL;

-- Null out any dangling attachment_id values written before FK validation existed
UPDATE chat_messages cm
SET attachment_id = NULL
WHERE cm.attachment_id IS NOT NULL
  AND NOT EXISTS (
      SELECT 1
      FROM learning_attachments la
      WHERE la.id = cm.attachment_id
  );

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'chat_messages'::regclass
          AND conname = 'chat_messages_attachment_id_fkey'
    ) THEN
        ALTER TABLE chat_messages
            ADD CONSTRAINT chat_messages_attachment_id_fkey
            FOREIGN KEY (attachment_id) REFERENCES learning_attachments(id) ON DELETE SET NULL;
    END IF;
END $$;

ALTER TABLE chat_threads
    ADD COLUMN IF NOT EXISTS last_student_email_notified_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS last_teacher_email_notified_at TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS chat_threads_student_activity_idx
    ON chat_threads (student_id, COALESCE(last_message_at, created_at) DESC, id DESC);

CREATE INDEX IF NOT EXISTS chat_threads_teacher_activity_idx
    ON chat_threads (teacher_id, COALESCE(last_message_at, created_at) DESC, id DESC);

-- 4. Opt-in public student reviews & teacher_profiles avg_rating / review_count backfill
ALTER TABLE lesson_feedback
    ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS moderation_status TEXT NOT NULL DEFAULT 'published';

ALTER TABLE lesson_feedback
    DROP CONSTRAINT IF EXISTS lesson_feedback_moderation_status_check,
    ADD CONSTRAINT lesson_feedback_moderation_status_check
        CHECK (moderation_status IN ('published', 'hidden'));

CREATE INDEX IF NOT EXISTS lesson_feedback_public_idx
    ON lesson_feedback (created_at DESC, lesson_id DESC)
    WHERE is_public = TRUE AND moderation_status = 'published';

GRANT UPDATE ON lesson_feedback TO app_writer;

WITH teacher_stats AS (
    SELECT ld.teacher_id,
           ROUND(AVG(f.satisfaction)::numeric, 2) AS avg_rating,
           COUNT(*)::int AS review_count
    FROM lesson_feedback f
    JOIN lesson_details ld ON ld.id = f.lesson_id
    WHERE ld.status = 'completed'
      AND ld.student_id <> ld.teacher_id
    GROUP BY ld.teacher_id
)
UPDATE teacher_profiles tp
SET avg_rating = ts.avg_rating,
    review_count = ts.review_count
FROM teacher_stats ts
WHERE tp.user_id = ts.teacher_id;
