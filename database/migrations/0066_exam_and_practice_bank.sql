-- Exam & Practice Bank tables: exam_papers, exam_questions, exam_assignments, exam_attempts,
-- role grants for app_reader / app_writer, and 3 curated idempotent practice bank seed papers.

CREATE TABLE IF NOT EXISTS exam_papers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_type TEXT NOT NULL CHECK (source_type IN ('teacher', 'ai', 'bank')),
    status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
    visibility TEXT NOT NULL DEFAULT 'library' CHECK (visibility IN ('library', 'assigned', 'private')),
    title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 160),
    summary TEXT NOT NULL DEFAULT '' CHECK (char_length(summary) <= 600),
    exam_track TEXT NOT NULL DEFAULT 'general' CHECK (exam_track IN ('ielts', 'toeic', 'cefr', 'general')),
    cefr_level TEXT NOT NULL DEFAULT 'B1' CHECK (cefr_level IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
    focus_skills TEXT[] NOT NULL DEFAULT '{}'::TEXT[]
        CHECK (focus_skills <@ ARRAY['speaking', 'listening', 'reading', 'writing']::TEXT[]),
    duration_minutes INTEGER NOT NULL DEFAULT 20 CHECK (duration_minutes BETWEEN 5 AND 180),
    pass_percent INTEGER NOT NULL DEFAULT 70 CHECK (pass_percent BETWEEN 1 AND 100),
    is_timed BOOLEAN NOT NULL DEFAULT TRUE,
    author_id UUID NULL REFERENCES users(id),
    enrollment_id UUID NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    ai_metadata JSONB NULL,
    total_points INTEGER NOT NULL DEFAULT 0 CHECK (total_points >= 0),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS exam_papers_source_visibility_idx
    ON exam_papers (source_type, visibility, status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS exam_papers_author_idx
    ON exam_papers (author_id, created_at DESC, id DESC)
    WHERE author_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS exam_papers_enrollment_idx
    ON exam_papers (enrollment_id, created_at DESC, id DESC)
    WHERE enrollment_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS exam_questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    paper_id UUID NOT NULL REFERENCES exam_papers(id) ON DELETE CASCADE,
    order_index INTEGER NOT NULL CHECK (order_index >= 1),
    skill TEXT NOT NULL CHECK (skill IN ('speaking', 'listening', 'reading', 'writing')),
    question_type TEXT NOT NULL CHECK (question_type IN ('mcq', 'true_false', 'short_answer', 'essay')),
    passage TEXT NULL CHECK (passage IS NULL OR char_length(passage) <= 6000),
    prompt TEXT NOT NULL CHECK (char_length(btrim(prompt)) BETWEEN 2 AND 2000),
    options JSONB NOT NULL DEFAULT '[]'::JSONB,
    correct_answer TEXT NULL CHECK (correct_answer IS NULL OR char_length(correct_answer) <= 500),
    explanation TEXT NOT NULL DEFAULT '' CHECK (char_length(explanation) <= 2000),
    points INTEGER NOT NULL DEFAULT 1 CHECK (points BETWEEN 1 AND 100),
    UNIQUE (paper_id, order_index)
);

CREATE INDEX IF NOT EXISTS exam_questions_paper_idx
    ON exam_questions (paper_id, order_index ASC);

CREATE TABLE IF NOT EXISTS exam_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    paper_id UUID NOT NULL REFERENCES exam_papers(id) ON DELETE CASCADE,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    assigned_by UUID NOT NULL REFERENCES users(id),
    due_at TIMESTAMPTZ NULL,
    max_attempts INTEGER NOT NULL DEFAULT 1 CHECK (max_attempts BETWEEN 1 AND 20),
    note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (paper_id, enrollment_id)
);

CREATE INDEX IF NOT EXISTS exam_assignments_enrollment_idx
    ON exam_assignments (enrollment_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS exam_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    paper_id UUID NOT NULL REFERENCES exam_papers(id) ON DELETE CASCADE,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES users(id),
    assignment_id UUID NULL REFERENCES exam_assignments(id) ON DELETE SET NULL,
    attempt_mode TEXT NOT NULL CHECK (attempt_mode IN ('exam', 'practice', 'retry_wrong')),
    status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'graded', 'expired')),
    question_ids UUID[] NOT NULL DEFAULT '{}'::UUID[],
    answers JSONB NOT NULL DEFAULT '{}'::JSONB,
    grading_details JSONB NOT NULL DEFAULT '{}'::JSONB,
    auto_score NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (auto_score >= 0),
    manual_score NUMERIC(6, 2) NULL CHECK (manual_score IS NULL OR manual_score >= 0),
    total_score NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (total_score >= 0),
    max_score NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (max_score >= 0),
    percent_score NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (percent_score >= 0 AND percent_score <= 100),
    needs_teacher_review BOOLEAN NOT NULL DEFAULT FALSE,
    teacher_feedback TEXT NOT NULL DEFAULT '' CHECK (char_length(teacher_feedback) <= 2000),
    reviewed_by UUID NULL REFERENCES users(id),
    reviewed_at TIMESTAMPTZ NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ NULL,
    submitted_at TIMESTAMPTZ NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)
);

CREATE INDEX IF NOT EXISTS exam_attempts_enrollment_idx
    ON exam_attempts (enrollment_id, started_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS exam_attempts_student_status_idx
    ON exam_attempts (student_id, status, started_at DESC);

GRANT SELECT ON exam_papers, exam_questions, exam_assignments, exam_attempts TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON exam_papers, exam_questions, exam_assignments, exam_attempts TO app_writer;

-- Seed 3 curated Practice Bank exam papers idempotently.
INSERT INTO exam_papers (
    id,
    source_type,
    status,
    visibility,
    title,
    summary,
    exam_track,
    cefr_level,
    focus_skills,
    duration_minutes,
    pass_percent,
    is_timed,
    total_points
) VALUES
(
    'e1000000-0000-4000-8000-000000000001',
    'bank',
    'published',
    'library',
    'IELTS Mini Mock Test · Đọc & Viết học thuật (B2)',
    'Luyện đọc hiểu tìm dẫn chứng kết hợp từ vựng học thuật và 1 bài viết ngắn Task 2.',
    'ielts',
    'B2',
    ARRAY['reading', 'writing']::TEXT[],
    20,
    70,
    TRUE,
    10
),
(
    'e1000000-0000-4000-8000-000000000002',
    'bank',
    'published',
    'library',
    'Giao tiếp công sở & Email chuyên nghiệp (B1)',
    'Thực hành đọc hiểu thông báo nội bộ, ngữ pháp giao tiếp công việc và viết phản hồi ngắn.',
    'general',
    'B1',
    ARRAY['reading', 'writing']::TEXT[],
    15,
    70,
    TRUE,
    10
),
(
    'e1000000-0000-4000-8000-000000000003',
    'bank',
    'published',
    'library',
    'TOEIC Reading Part 5 & 6 · Luyện tốc độ (B1–B2)',
    'Rèn phản xạ ngữ pháp câu đơn và hoàn chỉnh đoạn thông báo thương mại.',
    'toeic',
    'B2',
    ARRAY['reading']::TEXT[],
    15,
    70,
    TRUE,
    6
)
ON CONFLICT (id) DO NOTHING;

-- Questions for Paper 1: IELTS Mini Mock Test
INSERT INTO exam_questions (
    id, paper_id, order_index, skill, question_type, passage, prompt, options, correct_answer, explanation, points
) VALUES
(
    'e1000001-0000-4000-8000-000000000001',
    'e1000000-0000-4000-8000-000000000001',
    1,
    'reading',
    'mcq',
    'Urban rooftop farms are gaining momentum in densely populated cities. By transforming underused concrete roofs into productive green spaces, municipalities reduce summer heat-island temperatures by up to 2°C while supplying local cafés with fresh herbs within hours of harvest.',
    'What is highlighted as a direct environmental benefit of urban rooftop farms in the passage?',
    '[{"key":"A","text":"Eliminating all urban traffic emissions"},{"key":"B","text":"Lowering summer heat-island temperatures"},{"key":"C","text":"Replacing rural grain agriculture completely"},{"key":"D","text":"Generating hydroelectric power from rainfall"}]'::JSONB,
    'B',
    'Đoạn văn nêu rõ "reduce summer heat-island temperatures by up to 2°C", khớp với đáp án B.',
    1
),
(
    'e1000001-0000-4000-8000-000000000002',
    'e1000000-0000-4000-8000-000000000001',
    2,
    'reading',
    'true_false',
    'Urban rooftop farms are gaining momentum in densely populated cities. By transforming underused concrete roofs into productive green spaces, municipalities reduce summer heat-island temperatures by up to 2°C while supplying local cafés with fresh herbs within hours of harvest.',
    'True or False: Rooftop farms must transport their herbs over long interstate distances before reaching cafés.',
    '[{"key":"true","text":"Đúng (True)"},{"key":"false","text":"Sai (False)"}]'::JSONB,
    'false',
    'Đoạn văn ghi "supplying local cafés with fresh herbs within hours of harvest", nên thông tin vận chuyển đường dài là Sai.',
    1
),
(
    'e1000001-0000-4000-8000-000000000003',
    'e1000000-0000-4000-8000-000000000001',
    3,
    'reading',
    'mcq',
    NULL,
    'Choose the best academic collocation: "Governments should allocate sufficient funding to ___ rural broadband infrastructure."',
    '[{"key":"A","text":"upgrade"},{"key":"B","text":"shrink"},{"key":"C","text":"postpone"},{"key":"D","text":"neglect"}]'::JSONB,
    'A',
    '"upgrade ... infrastructure" (nâng cấp hạ tầng) là collocation tự nhiên và hợp ngữ cảnh phân bổ ngân sách.',
    1
),
(
    'e1000001-0000-4000-8000-000000000004',
    'e1000000-0000-4000-8000-000000000001',
    4,
    'reading',
    'mcq',
    'Although automation streamlines repetitive assembly-line duties, analysts stress that workers who pair digital fluency with creative problem-solving remain indispensable across service industries.',
    'According to the analysts, which employees stay essential despite automation?',
    '[{"key":"A","text":"Those who avoid learning digital tools"},{"key":"B","text":"Those combining digital skills with creative problem-solving"},{"key":"C","text":"Those working exclusively on manual assembly lines"},{"key":"D","text":"Those who work without collaborating with teams"}]'::JSONB,
    'B',
    'Câu văn nhấn mạnh những người kết hợp "digital fluency" và "creative problem-solving" vẫn không thể thay thế.',
    1
),
(
    'e1000001-0000-4000-8000-000000000005',
    'e1000000-0000-4000-8000-000000000001',
    5,
    'reading',
    'short_answer',
    NULL,
    'Complete the sentence with ONE word (preposition): "Clear public transit signage has a direct impact ___ daily commuter satisfaction."',
    '[]'::JSONB,
    'on',
    'Cụm danh từ học thuật chuẩn là "have an impact on + N".',
    1
),
(
    'e1000001-0000-4000-8000-000000000006',
    'e1000000-0000-4000-8000-000000000001',
    6,
    'writing',
    'essay',
    NULL,
    'Write a short paragraph (70–110 words): Should cities invest more in public parks or wider roads for private cars? Give one clear position and two supporting reasons.',
    '[]'::JSONB,
    NULL,
    'Đoạn viết cần nêu lập trường rõ ở câu mở đầu, triển khai 2 luận điểm có từ nối mạch lạc (First, Moreover/Finally) và giữ ngữ pháp nhất quán.',
    5
),

-- Questions for Paper 2: Business Communication
(
    'e1000002-0000-4000-8000-000000000001',
    'e1000000-0000-4000-8000-000000000002',
    1,
    'reading',
    'mcq',
    'From: Operations Team — Please note that the client onboarding sync originally scheduled for Thursday at 10:00 AM has been moved to Friday at 2:00 PM so the product team can include the updated pricing sheet.',
    'Why was the client onboarding sync rescheduled?',
    '[{"key":"A","text":"The office building is closed on Thursday"},{"key":"B","text":"To wait for the updated pricing sheet from product"},{"key":"C","text":"The client cancelled their contract"},{"key":"D","text":"Operations forgot to book a meeting room"}]'::JSONB,
    'B',
    'Thông báo ghi rõ "so the product team can include the updated pricing sheet".',
    1
),
(
    'e1000002-0000-4000-8000-000000000002',
    'e1000000-0000-4000-8000-000000000002',
    2,
    'reading',
    'mcq',
    NULL,
    'Select the polite closing phrase for an external client email: "Please let me know if you require any ___ clarification."',
    '[{"key":"A","text":"further"},{"key":"B","text":"farther"},{"key":"C","text":"heavier"},{"key":"D","text":"strictest"}]'::JSONB,
    'A',
    '"further clarification" nghĩa là giải thích thêm, còn "farther" dùng cho khoảng cách địa lý.',
    1
),
(
    'e1000002-0000-4000-8000-000000000003',
    'e1000000-0000-4000-8000-000000000002',
    3,
    'reading',
    'true_false',
    'From: Operations Team — Please note that the client onboarding sync originally scheduled for Thursday at 10:00 AM has been moved to Friday at 2:00 PM so the product team can include the updated pricing sheet.',
    'True or False: The rescheduled meeting will now happen on Friday afternoon.',
    '[{"key":"true","text":"Đúng (True)"},{"key":"false","text":"Sai (False)"}]'::JSONB,
    'true',
    '2:00 PM ngày thứ Sáu là buổi chiều thứ Sáu, nên đáp án là Đúng.',
    1
),
(
    'e1000002-0000-4000-8000-000000000004',
    'e1000000-0000-4000-8000-000000000002',
    4,
    'reading',
    'mcq',
    NULL,
    'Choose the grammatically correct sentence for a status update:',
    '[{"key":"A","text":"We have been working on the Q3 report since two weeks."},{"key":"B","text":"We have been working on the Q3 report for two weeks."},{"key":"C","text":"We working on the Q3 report for two weeks."},{"key":"D","text":"We have work on the Q3 report since two weeks ago."}]'::JSONB,
    'B',
    'Với khoảng thời gian "two weeks" ở thì hiện tại hoàn thành tiếp diễn, phải dùng "for", không dùng "since".',
    1
),
(
    'e1000002-0000-4000-8000-000000000005',
    'e1000000-0000-4000-8000-000000000002',
    5,
    'reading',
    'short_answer',
    NULL,
    'Write ONE word to complete the phrasal verb: "Due to an urgent client call, we need to put ___ today''s internal review until Monday."',
    '[]'::JSONB,
    'off',
    '"put off" nghĩa là hoãn lại đến thời điểm sau (= postpone).',
    1
),
(
    'e1000002-0000-4000-8000-000000000006',
    'e1000000-0000-4000-8000-000000000002',
    6,
    'writing',
    'essay',
    NULL,
    'Write a polite reply email (50–90 words) confirming Friday at 2:00 PM works for you and asking the operations team to share the pricing sheet 1 hour beforehand.',
    '[]'::JSONB,
    NULL,
    'Email chuẩn cần có lời chào lịch sự, xác nhận thời gian cụ thể, đề nghị nhận bảng giá trước 1 giờ và lời kết chuyên nghiệp.',
    5
),

-- Questions for Paper 3: TOEIC Part 5 & 6
(
    'e1000003-0000-4000-8000-000000000001',
    'e1000000-0000-4000-8000-000000000003',
    1,
    'reading',
    'mcq',
    NULL,
    'Ms. Sato reviewed the quarterly budget ___ before presenting it to the board of directors.',
    '[{"key":"A","text":"care"},{"key":"B","text":"careful"},{"key":"C","text":"carefully"},{"key":"D","text":"carefulness"}]'::JSONB,
    'C',
    'Vị trí sau tân ngữ bổ nghĩa cho động từ "reviewed" cần trạng từ "carefully".',
    1
),
(
    'e1000003-0000-4000-8000-000000000002',
    'e1000000-0000-4000-8000-000000000003',
    2,
    'reading',
    'mcq',
    NULL,
    'All laboratory visitors must sign in at the reception desk ___ entering the testing wing.',
    '[{"key":"A","text":"prior to"},{"key":"B","text":"because"},{"key":"C","text":"unless"},{"key":"D","text":"except"}]'::JSONB,
    'A',
    '"prior to + V-ing" (= before) diễn tả hành động ký tên trước khi vào khu thử nghiệm.',
    1
),
(
    'e1000003-0000-4000-8000-000000000003',
    'e1000000-0000-4000-8000-000000000003',
    3,
    'reading',
    'mcq',
    NULL,
    'The new warehouse scanner was installed to ___ inventory tracking errors across all regional hubs.',
    '[{"key":"A","text":"minimize"},{"key":"B","text":"minimal"},{"key":"C","text":"minimum"},{"key":"D","text":"minimally"}]'::JSONB,
    'A',
    'Sau "to" chỉ mục đích cần động từ nguyên mẫu "minimize" (giảm thiểu sai sót).',
    1
),
(
    'e1000003-0000-4000-8000-000000000004',
    'e1000000-0000-4000-8000-000000000003',
    4,
    'reading',
    'mcq',
    NULL,
    '___ the heavy rain this morning, the outdoor product launch proceeded on schedule.',
    '[{"key":"A","text":"Although"},{"key":"B","text":"Despite"},{"key":"C","text":"Even though"},{"key":"D","text":"However"}]'::JSONB,
    'B',
    '"the heavy rain this morning" là cụm danh từ nên đi với giới từ "Despite" (không dùng liên từ Although/Even though).',
    1
),
(
    'e1000003-0000-4000-8000-000000000005',
    'e1000000-0000-4000-8000-000000000003',
    5,
    'reading',
    'mcq',
    'Notice to Tenants: Annual fire-alarm maintenance will take place on Wednesday between 1:00 PM and 3:00 PM. Brief bell tests will occur during this window; [1] no evacuation is required unless announced over the intercom.',
    'Choose the best clause/word for [1] to keep the memo concise and accurate:',
    '[{"key":"A","text":"therefore,"},{"key":"B","text":"however,"},{"key":"C","text":"meanwhile,"},{"key":"D","text":"for example,"}]'::JSONB,
    'B',
    '"Brief bell tests will occur..., however, no evacuation is required" thể hiện sự tương phản giúp trấn an người đọc.',
    1
),
(
    'e1000003-0000-4000-8000-000000000006',
    'e1000000-0000-4000-8000-000000000003',
    6,
    'reading',
    'mcq',
    'Notice to Tenants: Annual fire-alarm maintenance will take place on Wednesday between 1:00 PM and 3:00 PM. Brief bell tests will occur during this window; however, no evacuation is required unless announced over the intercom. Facilities appreciate your cooperation.',
    'What should tenants do when they hear the brief bell test between 1:00 PM and 3:00 PM?',
    '[{"key":"A","text":"Leave the building immediately via the stairs"},{"key":"B","text":"Remain inside unless told otherwise on the intercom"},{"key":"C","text":"Turn off all office computers until Thursday"},{"key":"D","text":"Call the fire department to verify the schedule"}]'::JSONB,
    'B',
    'Thông báo khẳng định không cần sơ tán trừ khi có loa thông báo ("unless announced over the intercom").',
    1
)
ON CONFLICT (id) DO NOTHING;
