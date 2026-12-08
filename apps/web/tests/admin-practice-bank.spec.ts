import { expect, test } from '@playwright/test';

test('admin selects a JSON file, reviews it, saves a draft and publishes it', async ({ page }) => {
  const id = 'e1460000-0000-4000-8000-000000000001';
  const questionId = 'e1460001-0000-4000-8000-000000000001';
  const paper = {
    id,
    title: 'Reading a train timetable',
    cefr_level: 'A2',
    exam_track: 'cefr',
    duration_minutes: 15,
    question_count: 1,
    is_timed: true,
    status: 'draft',
    stored_in_r2: true,
  };
  let hasDraft = false;
  let published = false;
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith('/auth/me'))
      return route.fulfill({
        json: {
          id,
          display_name: 'Quản trị kiểm thử',
          email: 'question-bank@example.invalid',
          roles: ['admin'],
          permissions: ['academics.manage'],
          admin_roles: [],
          must_change_password: false,
        },
      });
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { csrf_token: 'a'.repeat(64) } });
    if (path.endsWith('/practice-bank'))
      return route.fulfill({
        json: {
          papers: hasDraft ? [{ ...paper, status: published ? 'published' : 'draft' }] : [],
        },
      });
    if (path.endsWith('/practice-bank/preview')) {
      expect(req.postData()).toContain('filename="reading.json"');
      expect(req.postData()).toContain(paper.title);
      return route.fulfill({
        json: { papers: [{ ...paper, publisher: 'Fixture', source_url: null }], issues: [] },
      });
    }
    if (path.endsWith('/practice-bank/imports')) {
      expect(req.postData()).toContain(paper.title);
      hasDraft = true;
      return route.fulfill({ status: 201, json: { inserted: 1, existing: 0 } });
    }
    if (path.endsWith('/publish')) {
      published = true;
      return route.fulfill({ json: { status: 'published' } });
    }
    if (path.endsWith('/exams/papers/' + id))
      return route.fulfill({
        json: {
          ...paper,
          questions: [
            {
              id: questionId,
              order_index: 1,
              prompt: 'When does the train leave?',
              passage: 'The train leaves at ten.',
              options: [],
              correct_answer: 'ten',
              explanation: 'The timetable shows ten.',
            },
          ],
        },
      });
    return route.fulfill({ json: {} });
  });

  await page.goto('/admin/ngan-hang-cau-hoi');
  await expect(page.getByRole('heading', { name: 'Ngân hàng câu hỏi', exact: true })).toBeVisible();
  await page.getByLabel('Tệp JSON', { exact: true }).setInputFiles({
    name: 'reading.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ schema_version: 1, papers: [paper] })),
  });
  await page.getByRole('button', { name: 'Kiểm tra tệp', exact: true }).click();
  await expect(page.getByText(paper.title, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: paper.title });
  await expect(row.getByText('Bản nháp', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Xem đề', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('When does the train leave?')).toBeVisible();
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await row.getByRole('button', { name: 'Phát hành', exact: true }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Phát hành', exact: true })
    .click();
  await expect(row.getByText('Đã phát hành', { exact: true })).toBeVisible();
});

test('admin practice bank displays 4-axis validation badges and previews audio, image, rubric, and transcript', async ({
  page,
}) => {
  const id = 'e1460000-0000-4000-8000-000000000002';
  const qListenId = 'e1460001-0000-4000-8000-000000000011';
  const qWriteId = 'e1460001-0000-4000-8000-000000000012';
  const audioId = 'e1460002-0000-4000-8000-000000000021';
  const imgId = 'e1460002-0000-4000-8000-000000000022';
  const paper = {
    id,
    title: 'TOEIC 4-Skill Verified Bank Paper',
    cefr_level: 'B1',
    exam_track: 'toeic',
    duration_minutes: 20,
    question_count: 2,
    is_timed: true,
    status: 'draft',
    stored_in_r2: true,
  };

  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/me'))
      return route.fulfill({
        json: {
          id,
          display_name: 'Quản trị kiểm thử',
          email: 'question-bank@example.invalid',
          roles: ['admin'],
          permissions: ['academics.manage'],
          admin_roles: [],
          must_change_password: false,
        },
      });
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { csrf_token: 'b'.repeat(64) } });
    if (path.endsWith('/practice-bank'))
      return route.fulfill({ json: { papers: [paper], has_more: false } });
    if (path.endsWith('/practice-bank/preview')) {
      return route.fulfill({
        json: {
          papers: [],
          issues: [
            {
              path: 'papers.0.questions.0.cefr_level',
              reason: 'difficulty_mismatch',
              message: 'Diverges > 1 band',
              axis: 'difficulty',
            },
            {
              path: 'papers.0.questions.0.skill',
              reason: 'missing_audio',
              message: 'Missing audio',
              axis: 'accuracy',
            },
            {
              path: 'papers.0.source.license',
              reason: 'invalid_license',
              message: 'Bad license',
              axis: 'copyright',
            },
            {
              path: 'papers.0.questions.1.rubric',
              reason: 'missing_rubric',
              message: 'Missing rubric',
              axis: 'rubric',
            },
          ],
        },
      });
    }
    if (path.endsWith('/exams/papers/' + id)) {
      return route.fulfill({
        json: {
          ...paper,
          summary: 'Verified audio + photo + rubric',
          focus_skills: ['listening', 'writing'],
          pass_percent: 70,
          source_type: 'bank',
          visibility: 'library',
          author_id: null,
          author_name: null,
          enrollment_id: null,
          total_points: 5,
          attachment_count: 2,
          attempts_count: 0,
          wrong_question_count: 0,
          best_percent: null,
          latest_attempt_id: null,
          latest_attempt_status: null,
          assignment: null,
          created_at: '2026-12-04T00:00:00.000Z',
          updated_at: '2026-12-04T00:00:00.000Z',
          version: 1,
          attachments: [
            {
              id: audioId,
              paper_id: id,
              question_id: null,
              file_name: 'part3-group.wav',
              mime_type: 'audio/wav',
              size_bytes: 12000,
              sha256: 'a'.repeat(64),
              uploaded_by: null,
              created_at: '2026-12-04T00:00:00.000Z',
              content_url: `/api/v1/exams/attachments/${audioId}/content`,
              download_url: `/api/v1/exams/attachments/${audioId}/content?download=1`,
              can_delete: true,
            },
            {
              id: imgId,
              paper_id: id,
              question_id: qListenId,
              file_name: 'part1-photo.jpg',
              mime_type: 'image/jpeg',
              size_bytes: 8000,
              sha256: 'b'.repeat(64),
              uploaded_by: null,
              created_at: '2026-12-04T00:00:00.000Z',
              content_url: `/api/v1/exams/attachments/${imgId}/content`,
              download_url: `/api/v1/exams/attachments/${imgId}/content?download=1`,
              can_delete: true,
            },
          ],
          questions: [
            {
              id: qListenId,
              order_index: 1,
              skill: 'listening',
              question_type: 'mcq',
              passage: null,
              prompt: 'Listen and select the best description.',
              options: [
                { key: 'A', text: 'Nghe audio — Mô tả (A)' },
                { key: 'B', text: 'Nghe audio — Mô tả (B)' },
              ],
              correct_answer: 'A',
              explanation: 'Matches lamp on shelf.',
              points: 1,
              transcript: '(A) A lamp is sitting on a shelf.',
              audio_attachment_id: audioId,
            },
            {
              id: qWriteId,
              order_index: 2,
              skill: 'writing',
              question_type: 'essay',
              passage: null,
              prompt: 'Write a polite business email confirming delivery.',
              options: [],
              correct_answer: null,
              explanation: 'Address all three email points.',
              points: 4,
              rubric: {
                scale: 'points',
                min_words: 70,
                max_words: 130,
                sample_answer: 'Dear Minh, thank you for the update.',
                criteria: [
                  {
                    code: 'task_response',
                    title: 'Task Response',
                    description: 'Answer every part of the prompt clearly.',
                    max_points: 2,
                  },
                  {
                    code: 'lexical_resource',
                    title: 'Lexical Resource',
                    description: 'Use natural workplace vocabulary.',
                    max_points: 2,
                  },
                ],
              },
            },
          ],
        },
      });
    }
    return route.fulfill({ json: {} });
  });

  await page.goto('/admin/ngan-hang-cau-hoi');
  await page.getByLabel('Tệp JSON', { exact: true }).setInputFiles({
    name: 'invalid.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ schema_version: 2, papers: [] })),
  });
  await page.getByRole('button', { name: 'Kiểm tra tệp', exact: true }).click();
  await expect(page.getByText('Cần xem lại 4 mục')).toBeVisible();
  await expect(page.getByText('Độ khó', { exact: true })).toBeVisible();
  await expect(page.getByText('Chính xác', { exact: true })).toBeVisible();
  await expect(page.getByText('Bản quyền', { exact: true })).toBeVisible();
  await expect(page.getByText('Rubric', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Xem đề', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('audio')).toHaveCount(1);
  await expect(dialog.locator('img')).toHaveCount(1);
  await expect(dialog.getByText('(A) A lamp is sitting on a shelf.')).toBeVisible();
  await expect(dialog.getByText('Rubric chấm điểm (points)')).toBeVisible();
  await expect(dialog.getByText('Dear Minh, thank you for the update.')).toBeVisible();
});

test('student exam runner binds shared audio_attachment_id per question, renders rubric, and reveals transcript + sample answer after submit', async ({
  page,
}) => {
  const studentId = 'e1470000-0000-4000-8000-000000000001';
  const enrollmentId = 'e1470000-0000-4000-8000-000000000002';
  const paperId = 'e1470000-0000-4000-8000-000000000003';
  const attemptId = 'e1470000-0000-4000-8000-000000000004';
  const q1Id = 'e1470001-0000-4000-8000-000000000001';
  const q2Id = 'e1470001-0000-4000-8000-000000000002';
  const sharedAudioId = 'e1470002-0000-4000-8000-000000000001';
  const photoId = 'e1470002-0000-4000-8000-000000000002';

  const basePaper = {
    id: paperId,
    source_type: 'ai',
    status: 'published',
    visibility: 'private',
    title: 'Đề IELTS (B2) · Gói Truy xuất R2',
    summary: 'Gói học liệu cá nhân hóa chuẩn 4 trục.',
    exam_track: 'ielts',
    cefr_level: 'B2',
    focus_skills: ['listening', 'writing'],
    duration_minutes: 15,
    pass_percent: 70,
    is_timed: true,
    author_id: null,
    author_name: null,
    enrollment_id: enrollmentId,
    total_points: 5,
    question_count: 2,
    attachment_count: 2,
    stored_in_r2: true,
    attempts_count: 1,
    wrong_question_count: 0,
    best_percent: null,
    latest_attempt_id: attemptId,
    latest_attempt_status: 'in_progress',
    assignment: null,
    learning_package: {
      strategy: 'retrieval_first',
      provenance: 'retrieved',
      retrieved_count: 2,
      generated_count: 0,
      source_paper_ids: [paperId],
      weak_topics_targeted: ['Listening Details'],
      validation: {
        passed: true,
        difficulty_ok: true,
        accuracy_ok: true,
        copyright_ok: true,
        rubric_ok: true,
        summary: 'Đạt kiểm định 4 trục (Độ khó · Chính xác · Bản quyền · Rubric)',
      },
    },
    created_at: '2026-12-04T00:00:00.000Z',
    updated_at: '2026-12-04T00:00:00.000Z',
    version: 1,
  };

  const attachments = [
    {
      id: sharedAudioId,
      paper_id: paperId,
      question_id: null,
      file_name: 'shared-dialogue.wav',
      mime_type: 'audio/wav',
      size_bytes: 16000,
      sha256: 'a'.repeat(64),
      uploaded_by: null,
      created_at: '2026-12-04T00:00:00.000Z',
      content_url: `/api/v1/exams/attachments/${sharedAudioId}/content`,
      download_url: `/api/v1/exams/attachments/${sharedAudioId}/content?download=1`,
      can_delete: false,
    },
    {
      id: photoId,
      paper_id: paperId,
      question_id: q1Id,
      file_name: 'office-scene.jpg',
      mime_type: 'image/jpeg',
      size_bytes: 9000,
      sha256: 'b'.repeat(64),
      uploaded_by: null,
      created_at: '2026-12-04T00:00:00.000Z',
      content_url: `/api/v1/exams/attachments/${photoId}/content`,
      download_url: `/api/v1/exams/attachments/${photoId}/content?download=1`,
      can_delete: false,
    },
  ];

  const activeQuestions = [
    {
      id: q1Id,
      order_index: 1,
      skill: 'listening',
      question_type: 'mcq',
      passage: null,
      prompt: 'What time does the briefing start?',
      options: [
        { key: 'A', text: '9:00 AM' },
        { key: 'B', text: '2:30 PM' },
      ],
      correct_answer: null,
      explanation: null,
      points: 1,
      transcript: null,
      audio_attachment_id: sharedAudioId,
      provenance: 'retrieved',
      source_paper_id: paperId,
    },
    {
      id: q2Id,
      order_index: 2,
      skill: 'writing',
      question_type: 'essay',
      passage: null,
      prompt: 'Discuss remote work productivity in 80 words.',
      options: [],
      correct_answer: null,
      explanation: null,
      points: 4,
      rubric: {
        scale: 'ielts_band_9',
        min_words: 80,
        max_words: 150,
        criteria: [
          {
            code: 'task_response',
            title: 'Task Response',
            description: 'Clear thesis and supporting evidence.',
            max_points: 4,
          },
        ],
      },
      provenance: 'retrieved',
      source_paper_id: paperId,
    },
  ];

  const baseAttempt = {
    id: attemptId,
    paper_id: paperId,
    paper_title: basePaper.title,
    source_type: 'ai',
    exam_track: 'ielts',
    cefr_level: 'B2',
    duration_minutes: 15,
    pass_percent: 70,
    enrollment_id: enrollmentId,
    student_id: studentId,
    student_name: 'Học viên kiểm thử',
    assignment_id: null,
    attempt_mode: 'exam',
    status: 'in_progress',
    question_ids: [q1Id, q2Id],
    answers: {},
    grading_details: {},
    auto_score: 0,
    manual_score: null,
    total_score: 0,
    max_score: 5,
    percent_score: 0,
    passed: false,
    needs_teacher_review: false,
    teacher_feedback: '',
    reviewed_by: null,
    reviewed_at: null,
    started_at: '2026-12-04T00:00:00.000Z',
    expires_at: null,
    submitted_at: null,
    version: 1,
  };

  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/me'))
      return route.fulfill({
        json: {
          id: studentId,
          display_name: 'Học viên kiểm thử',
          email: 'student-exam@example.invalid',
          roles: ['student'],
          permissions: [],
          admin_roles: [],
          must_change_password: false,
        },
      });
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path.endsWith('/enrollments')) {
      return route.fulfill({
        json: {
          items: [
            {
              id: enrollmentId,
              student_id: studentId,
              mentor_id: 'e1470000-0000-4000-8000-000000000099',
              course_id: 'e1470000-0000-4000-8000-000000000098',
              course_title_snapshot: 'IELTS Mastery',
              status: 'active',
              onboarding_stage: 'completed',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path.endsWith(`/exams/attempts/${attemptId}`)) {
      return route.fulfill({
        json: {
          attempt: baseAttempt,
          paper: basePaper,
          questions: activeQuestions,
          attachments,
        },
      });
    }
    if (path.endsWith(`/exams/attempts/${attemptId}/submit`)) {
      return route.fulfill({
        status: 201,
        json: {
          attempt: {
            ...baseAttempt,
            status: 'graded',
            answers: {
              [q1Id]: 'A',
              [q2Id]: 'Remote work saves commuting time and increases focus.',
            },
            grading_details: {
              [q1Id]: {
                awarded_points: 1,
                max_points: 1,
                is_correct: true,
                needs_manual: false,
                comment: null,
              },
              [q2Id]: {
                awarded_points: 3.5,
                max_points: 4,
                is_correct: true,
                needs_manual: false,
                comment: 'Rõ ràng mạch lạc.',
              },
            },
            auto_score: 1,
            manual_score: 3.5,
            total_score: 4.5,
            percent_score: 90,
            passed: true,
            submitted_at: '2026-12-04T00:05:00.000Z',
          },
          paper: basePaper,
          questions: [
            {
              ...activeQuestions[0],
              correct_answer: 'A',
              explanation: 'Speaker explicitly announces 9:00 AM.',
              transcript: 'Speaker: Good morning, our briefing begins at 9:00 AM sharp.',
            },
            {
              ...activeQuestions[1],
              explanation: 'Address both focus and collaboration.',
              rubric: {
                scale: 'ielts_band_9',
                min_words: 80,
                max_words: 150,
                criteria: [
                  {
                    code: 'task_response',
                    title: 'Task Response',
                    description: 'Clear thesis and supporting evidence.',
                    max_points: 4,
                  },
                ],
                sample_answer: 'Model high-band essay sample on remote productivity.',
              },
            },
          ],
          attachments,
        },
      });
    }
    return route.fulfill({ json: {} });
  });

  await page.goto(`/student/de-thi/lam-bai/${attemptId}`);
  // Question 1: bound shared audio + photo render INSIDE the question card, NOT in a global panel!
  await expect(page.getByText('What time does the briefing start?')).toBeVisible();
  await expect(page.getByText('Tài liệu đính kèm')).toHaveCount(0);
  await expect(page.locator('audio')).toHaveCount(1);
  await expect(page.locator('img[alt="office-scene.jpg"]')).toHaveCount(1);
  await expect(page.getByText('Transcript bài nghe')).toHaveCount(0);

  await page.getByRole('radio', { name: /9:00 AM/ }).click();
  await page.getByRole('button', { name: 'Câu tiếp' }).click();

  // Question 2: Writing question shows Rubric criteria & word target, NO listening audio or Q1 photo leaked!
  await expect(page.getByText('Discuss remote work productivity in 80 words.')).toBeVisible();
  await expect(page.locator('audio')).toHaveCount(0);
  await expect(page.locator('img[alt="office-scene.jpg"]')).toHaveCount(0);
  await expect(page.getByText('Tiêu chí chấm điểm (Rubric)')).toBeVisible();
  await expect(page.getByText('Mục tiêu: 80–150 từ')).toBeVisible();
  await expect(page.getByText('Model high-band essay sample')).toHaveCount(0);

  await page
    .getByPlaceholder('Viết câu trả lời của bạn tại đây…')
    .fill('Remote work saves commuting time and increases focus.');
  await page.getByRole('button', { name: 'Nộp bài' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Nộp bài ngay' }).click();

  // Finished view: visible <h1> + provenance badge + 4-axis summary + revealed transcript + revealed rubric sample answer!
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('Kho đề chuẩn hóa')).toBeVisible();
  await expect(page.getByText('Đạt kiểm định 4 trục')).toBeVisible();
  await expect(
    page.getByText('Speaker: Good morning, our briefing begins at 9:00 AM sharp.'),
  ).toBeVisible();
  await expect(
    page.getByText('Model high-band essay sample on remote productivity.'),
  ).toBeVisible();
});
