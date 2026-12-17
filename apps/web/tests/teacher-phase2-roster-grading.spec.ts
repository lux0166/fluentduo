import { expect, test } from '@playwright/test';
import type { Output, User } from '../src/api';

type TeacherRoster = Output<'/api/v1/teacher/roster'>;
type GradingQueueOutput = Output<'/api/v1/teacher/grading-queue'>;
type FeedbackSnippet = Output<'/api/v1/teacher/feedback-snippets'>['items'][number];

test('phase 2 teacher roster radar, zero N+1 profile calls, FIFO grading queue, snippets, 320px overflow and dark mode', async ({
  page,
}) => {
  const teacherId = '00000000-0000-4000-8000-000000000410';
  const studentAId = '00000000-0000-4000-8000-000000000421';
  const studentBId = '00000000-0000-4000-8000-000000000422';
  const studentCId = '00000000-0000-4000-8000-000000000423';
  const studentDId = '00000000-0000-4000-8000-000000000424';
  const enrollmentAId = '00000000-0000-4000-8000-000000000431';
  const enrollmentBId = '00000000-0000-4000-8000-000000000432';
  const enrollmentCId = '00000000-0000-4000-8000-000000000433';
  const enrollmentDId = '00000000-0000-4000-8000-000000000434';
  const courseId = '00000000-0000-4000-8000-000000000451';

  const assignment1Id = '00000000-0000-4000-8000-000000000461';
  const assignment2Id = '00000000-0000-4000-8000-000000000462';
  const submission1Id = '00000000-0000-4000-8000-000000000471';
  const submission2Id = '00000000-0000-4000-8000-000000000472';

  const teacher: User = {
    id: teacherId,
    display_name: 'Trần Lan',
    email: 'teacher-phase2@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  const rosterData: TeacherRoster = {
    as_of: '2026-11-26T09:00:00Z',
    counts: {
      total: 4,
      active: 3,
      at_risk: 2,
      low_credits: 1,
      unbooked_over_7d: 1,
      overdue_assignments: 1,
      due_reassessments: 1,
      awaiting_onboarding: 0,
      closed: 1,
    },
    items: [
      {
        enrollment_id: enrollmentAId,
        student_id: studentAId,
        student_name: 'Nguyễn Minh Hà',
        mentor_id: teacherId,
        course_id: courseId,
        course_title: 'IELTS Writing',
        package_units: 12,
        onboarding_policy: 'flexible',
        onboarding_status: 'ready',
        status: 'active',
        version: 1,
        available_lesson_units: 1,
        booked_lesson_units: 0,
        completed_lessons_count: 11,
        last_completed_lesson_at: '2026-11-16T08:00:00Z',
        next_scheduled_lesson_at: null,
        days_since_last_lesson: 10,
        overdue_assignments_count: 0,
        pending_grading_count: 1,
        reassessment_due: false,
        risk_flags: ['low_credits', 'unbooked_over_7d'],
        created_at: '2026-01-01T00:00:00Z',
      },
      {
        enrollment_id: enrollmentBId,
        student_id: studentBId,
        student_name: 'Phạm Quốc Bảo',
        mentor_id: teacherId,
        course_id: courseId,
        course_title: 'IELTS Speaking',
        package_units: 12,
        onboarding_policy: 'flexible',
        onboarding_status: 'ready',
        status: 'active',
        version: 1,
        available_lesson_units: 6,
        booked_lesson_units: 1,
        completed_lessons_count: 5,
        last_completed_lesson_at: '2026-11-24T08:00:00Z',
        next_scheduled_lesson_at: '2026-11-28T08:00:00Z',
        days_since_last_lesson: 2,
        overdue_assignments_count: 2,
        pending_grading_count: 1,
        reassessment_due: true,
        risk_flags: ['overdue_assignments', 'reassessment_due'],
        created_at: '2026-01-02T00:00:00Z',
      },
      {
        enrollment_id: enrollmentCId,
        student_id: studentCId,
        student_name: 'Lê Thảo Vy',
        mentor_id: teacherId,
        course_id: courseId,
        course_title: 'Giao tiếp 1-1',
        package_units: 10,
        onboarding_policy: 'flexible',
        onboarding_status: 'ready',
        status: 'active',
        version: 1,
        available_lesson_units: 8,
        booked_lesson_units: 1,
        completed_lessons_count: 1,
        last_completed_lesson_at: '2026-11-25T08:00:00Z',
        next_scheduled_lesson_at: '2026-11-29T08:00:00Z',
        days_since_last_lesson: 1,
        overdue_assignments_count: 0,
        pending_grading_count: 0,
        reassessment_due: false,
        risk_flags: [],
        created_at: '2026-01-03T00:00:00Z',
      },
      {
        enrollment_id: enrollmentDId,
        student_id: studentDId,
        student_name: 'Đỗ Hoàng Nam',
        mentor_id: teacherId,
        course_id: courseId,
        course_title: 'Foundation',
        package_units: 8,
        onboarding_policy: 'flexible',
        onboarding_status: 'ready',
        status: 'closed',
        version: 1,
        available_lesson_units: 0,
        booked_lesson_units: 0,
        completed_lessons_count: 8,
        last_completed_lesson_at: '2026-09-01T08:00:00Z',
        next_scheduled_lesson_at: null,
        days_since_last_lesson: 86,
        overdue_assignments_count: 0,
        pending_grading_count: 0,
        reassessment_due: false,
        risk_flags: [],
        created_at: '2026-01-04T00:00:00Z',
      },
    ],
  };

  let queueItems: GradingQueueOutput['items'] = [
    {
      assignment_id: assignment1Id,
      submission_id: submission1Id,
      submission_version: 1,
      attempt_no: 1,
      enrollment_id: enrollmentAId,
      student_id: studentAId,
      student_name: 'Nguyễn Minh Hà',
      course_title: 'IELTS Writing',
      title: 'Essay Task 2: Remote Work',
      instructions: 'Write at least 250 words discussing pros and cons of remote work.',
      focus_skill: 'writing',
      submitted_at: '2026-11-25T03:00:00Z',
      due_at: '2026-11-27T12:00:00Z',
      action_due_at: '2026-11-27T12:00:00Z',
      answer_text: 'Remote work offers flexibility and reduces commuting time significantly.',
      answer_url: 'https://docs.google.com/document/d/example-essay',
      can_review: true,
    },
    {
      assignment_id: assignment2Id,
      submission_id: submission2Id,
      submission_version: 2,
      attempt_no: 1,
      enrollment_id: enrollmentBId,
      student_id: studentBId,
      student_name: 'Phạm Quốc Bảo',
      course_title: 'IELTS Speaking',
      title: 'Speaking Part 2: Memorable Trip',
      instructions: 'Record a 2-minute talk describing a memorable trip.',
      focus_skill: 'speaking',
      submitted_at: '2026-11-25T05:00:00Z',
      due_at: '2026-11-28T12:00:00Z',
      action_due_at: '2026-11-28T12:00:00Z',
      answer_text: 'Last summer I visited Da Nang with my family and stayed near the beach.',
      answer_url: null,
      can_review: true,
    },
  ];

  const customSnippets: FeedbackSnippet[] = [];
  let rosterRequests = 0;
  let studentProfileRequests = 0;
  const submittedReviews: Array<{
    submissionId: string;
    score: number;
    feedback: string;
    version: number;
  }> = [];

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: teacher });
    if (path === '/api/v1/auth/csrf') return route.fulfill({ json: { csrf_token: 'csrf-p2' } });
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/api/v1/teacher/roster') {
      rosterRequests += 1;
      return route.fulfill({ json: rosterData });
    }
    if (path.startsWith('/api/v1/students/')) {
      studentProfileRequests += 1;
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === '/api/v1/assignments') {
      return route.fulfill({
        json: {
          items: [
            {
              id: assignment1Id,
              enrollment_id: enrollmentAId,
              teacher_id: teacherId,
              lesson_id: null,
              focus_skill: 'writing',
              title: 'Essay Task 2: Remote Work',
              instructions: 'Write at least 250 words.',
              due_at: '2026-11-27T12:00:00Z',
              action_due_at: '2026-11-27T12:00:00Z',
              submission_state: 'submitted',
              version: 1,
              created_at: '2026-11-24T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/teacher/grading-queue') {
      return route.fulfill({
        json: {
          total_pending: queueItems.length,
          items: queueItems,
        },
      });
    }
    if (path === '/api/v1/teacher/feedback-snippets' && req.method() === 'GET') {
      return route.fulfill({ json: { items: customSnippets } });
    }
    if (path === '/api/v1/teacher/feedback-snippets' && req.method() === 'POST') {
      const body = req.postDataJSON() as {
        title: string;
        body: string;
        skill?: 'listening' | 'speaking' | 'reading' | 'writing' | null;
        category?: string | null;
      };
      const created: FeedbackSnippet = {
        id: `00000000-0000-4000-8000-00000000090${customSnippets.length + 1}`,
        teacher_id: teacherId,
        title: body.title,
        body: body.body,
        skill: body.skill ?? null,
        category: body.category ?? null,
        version: 1,
        created_at: '2026-11-26T09:00:00Z',
        updated_at: '2026-11-26T09:00:00Z',
      };
      customSnippets.unshift(created);
      return route.fulfill({ status: 201, json: created });
    }
    if (path.startsWith('/api/v1/teacher/feedback-snippets/') && req.method() === 'DELETE') {
      const id = path.split('/').pop();
      const idx = customSnippets.findIndex((s) => s.id === id);
      if (idx >= 0) customSnippets.splice(idx, 1);
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/teaching-context')) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentAId,
          target_description: 'IELTS 7.0',
          mentor_name: 'Trần Lan',
          current_plan: null,
          latest_assessment: null,
          recent_lessons: [],
          recent_practice_summary: {
            total_sessions: 0,
            completed_sessions: 0,
            due_review_count: 0,
            mastered_review_count: 0,
            skill_breakdown: [],
            recurring_error_categories: [],
            recent_sessions: [],
          },
        },
      });
    }
    if (path.endsWith('/ai-consent')) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentAId,
          allowed: false,
          explicitly_set: false,
          can_update: false,
          version: 0,
          default_policy: 'required',
          ai_enabled: false,
          updated_at: null,
        },
      });
    }
    if (path === '/api/v1/ai-jobs') {
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          ai_enabled: false,
          execution_mode: 'disabled',
          provider: 'none',
          model: 'none',
          daily_limit: 0,
          used_today: 0,
        },
      });
    }
    if (path === `/api/v1/submissions/${submission1Id}/reviews` && req.method() === 'POST') {
      const body = req.postDataJSON() as { score: number; feedback: string; version: number };
      submittedReviews.push({ submissionId: submission1Id, ...body });
      queueItems = queueItems.filter((item) => item.submission_id !== submission1Id);
      return route.fulfill({
        status: 201,
        json: {
          id: submission1Id,
          assignment_id: assignment1Id,
          student_id: studentAId,
          answer_text: 'Remote work offers flexibility and reduces commuting time significantly.',
          answer_url: 'https://docs.google.com/document/d/example-essay',
          score: body.score,
          feedback: body.feedback,
          reviewed_at: '2026-11-26T09:05:00Z',
          version: 2,
        },
      });
    }
    if (path === `/api/v1/submissions/${submission2Id}/reviews` && req.method() === 'POST') {
      const body = req.postDataJSON() as { score: number; feedback: string; version: number };
      submittedReviews.push({ submissionId: submission2Id, ...body });
      queueItems = queueItems.filter((item) => item.submission_id !== submission2Id);
      return route.fulfill({
        status: 201,
        json: {
          id: submission2Id,
          assignment_id: assignment2Id,
          student_id: studentBId,
          answer_text: 'Last summer I visited Da Nang with my family and stayed near the beach.',
          answer_url: null,
          score: body.score,
          feedback: body.feedback,
          reviewed_at: '2026-11-26T09:06:00Z',
          version: 3,
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. At-Risk Student Radar on /teacher/hoc-vien + ZERO N+1 /students/:id calls
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/teacher/hoc-vien');
  await expect(page.getByRole('heading', { name: 'Học viên', exact: true })).toBeVisible();

  const summaryRegion = page.getByRole('region', { name: 'Thống kê học viên', exact: true });
  await expect(summaryRegion).toBeVisible();
  await expect(summaryRegion.getByTestId('roster-at-risk-count')).toHaveText('2');

  const categoryTabs = page.getByRole('tablist', { name: 'Phân loại học viên', exact: true });
  await expect(categoryTabs).toBeVisible();
  for (const tabName of [/^Đang dạy/, /^Đã kết thúc/, /^Tất cả/]) {
    const tab = categoryTabs.getByRole('tab', { name: tabName });
    await expect(tab).toBeVisible();
    const box = await tab.boundingBox();
    expect(box && box.height >= 44, `Roster tab >= 44px for ${tabName}`).toBe(true);
  }

  const signalSelect = page.getByLabel('Lọc tín hiệu cần chú ý', { exact: true });
  await expect(signalSelect).toBeVisible();
  const selectBox = await signalSelect.boundingBox();
  expect(selectBox && selectBox.height >= 44, 'Signal select >= 44px').toBe(true);

  const rosterSection = page.getByRole('region', { name: 'Danh sách học viên', exact: true });
  // Default "Đang dạy" tab shows 3 active students (hides closed student Đỗ Hoàng Nam)
  await expect(rosterSection.locator('.teacher-roster-row')).toHaveCount(3);
  await expect(rosterSection.locator('[data-risk-level]')).toHaveCount(2);
  await expect(rosterSection.getByText('Còn 1 buổi', { exact: true })).toBeVisible();
  await expect(rosterSection.getByText('10 ngày chưa đặt lịch', { exact: true })).toBeVisible();
  await expect(rosterSection.getByText('1 bài chờ chấm', { exact: true })).toHaveCount(2);
  await expect(rosterSection.getByText('2 bài quá hạn', { exact: true })).toBeVisible();
  await expect(rosterSection.getByText('Đến hạn đánh giá lại', { exact: true })).toBeVisible();

  // "Đã kết thúc" tab isolates archived/closed students
  await categoryTabs.getByRole('tab', { name: /^Đã kết thúc/ }).click();
  await expect(rosterSection.locator('.teacher-roster-row')).toHaveCount(1);
  await expect(rosterSection.getByText('Đỗ Hoàng Nam', { exact: true })).toBeVisible();

  // "Tất cả" tab displays all 4 students and supports signal filtering
  await categoryTabs.getByRole('tab', { name: /^Tất cả/ }).click();
  await expect(rosterSection.locator('.teacher-roster-row')).toHaveCount(4);

  await signalSelect.selectOption('low_credits');
  await expect(rosterSection.getByText('Nguyễn Minh Hà', { exact: true })).toBeVisible();
  await expect(rosterSection.getByText('Phạm Quốc Bảo', { exact: true })).toHaveCount(0);

  await signalSelect.selectOption('unbooked_over_7d');
  await expect(rosterSection.getByText('Nguyễn Minh Hà', { exact: true })).toBeVisible();
  await expect(rosterSection.getByText('Lê Thảo Vy', { exact: true })).toHaveCount(0);

  await signalSelect.selectOption('overdue_assignments');
  await expect(rosterSection.getByText('Phạm Quốc Bảo', { exact: true })).toBeVisible();
  await expect(rosterSection.getByText('Nguyễn Minh Hà', { exact: true })).toHaveCount(0);

  await signalSelect.selectOption('reassessment_due');
  await expect(rosterSection.getByText('Phạm Quốc Bảo', { exact: true })).toBeVisible();

  await signalSelect.selectOption('all');
  await expect(rosterSection.locator('.teacher-roster-row')).toHaveCount(4);

  expect(rosterRequests).toBe(1);
  expect(studentProfileRequests).toBe(0);

  // 2. Navigate from /teacher/bai-tap via "Chấm liên tiếp" CTA
  await page.goto('/teacher/bai-tap');
  const queueCta = page.getByRole('link', { name: /Chấm liên tiếp/ });
  await expect(queueCta).toBeVisible();
  await queueCta.click();
  await expect(page).toHaveURL(/\/teacher\/bai-tap\/cham-lien-tiep/);
  await expect(
    page.getByRole('heading', { name: 'Hàng đợi chấm liên tiếp', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Bài 1 / 2', { exact: true })).toBeVisible();
  await expect(page.getByText('Essay Task 2: Remote Work', { exact: true })).toBeVisible();

  // External link security attribute
  const extLink = page.getByRole('link', { name: 'Mở liên kết bài làm' });
  await expect(extLink).toHaveAttribute('rel', 'noopener noreferrer');

  // 3. Built-in snippet click appends English feedback text
  await page.getByRole('button', { name: /Paragraph cohesion/ }).click();
  const feedbackBox = page.getByLabel('Nhận xét', { exact: true });
  await expect(feedbackBox).toHaveValue(/topic sentences|cohesion|linking/i);

  // 4. Create custom snippet and verify persistence across reload
  await page.getByRole('button', { name: 'Tạo mẫu mới', exact: true }).click();
  const snippetModal = page.getByRole('dialog', { name: 'Tạo mẫu nhận xét mới', exact: true });
  await expect(snippetModal).toBeVisible();
  await snippetModal.getByLabel('Tiêu đề mẫu', { exact: true }).fill('Clear thesis statement');
  await snippetModal
    .getByLabel('Nội dung nhận xét (tiếng Anh)', { exact: true })
    .fill('Your thesis statement clearly states your position in the introduction.');
  await snippetModal.getByRole('button', { name: 'Lưu mẫu nhận xét', exact: true }).click();
  await expect(snippetModal).toHaveCount(0);
  const customSnippetBtn = page.locator('.snippet-apply-btn', {
    hasText: 'Clear thesis statement',
  });
  await expect(customSnippetBtn).toBeVisible();

  await page.reload();
  await expect(customSnippetBtn).toBeVisible();

  // Check active queue item with AiWritingReviewPanel mounted across [1440, 1024, 768, 390, 320] in Light & Dark mode
  await expect(page.locator('.ai-assistant-panel .ai-mode-pill')).toBeVisible();
  const assertNoOverflowOr700OrSparkles = async (label: string) => {
    const noOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(noOverflow, `No horizontal overflow (${label})`).toBe(true);
    const has700OrSparkles = await page.evaluate(() => {
      const root = document.querySelector('.teacher-workspace');
      if (!root) return false;
      if (root.querySelector('svg.tabler-icon-sparkles')) return true;
      for (const el of root.querySelectorAll('*')) {
        if (Number(getComputedStyle(el).fontWeight) >= 700) return true;
      }
      return false;
    });
    expect(has700OrSparkles, `No >=700 font-weight or IconSparkles (${label})`).toBe(false);
  };

  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await assertNoOverflowOr700OrSparkles(`active queue light ${width}px`);
  }
  await expect(page.locator('html')).not.toHaveClass(/teacher-theme-transitioning/);
  await page.locator('.teacher-theme-toggle').click();
  await expect(page.locator('.teacher-workspace')).toHaveAttribute('data-theme', 'dark');
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await assertNoOverflowOr700OrSparkles(`active queue dark ${width}px`);
  }
  await page.evaluate(() => localStorage.removeItem('fluentduo:teacher-theme'));
  await page.reload();
  await expect(page.locator('.teacher-workspace')).toHaveAttribute('data-theme', 'light');
  await page.setViewportSize({ width: 1440, height: 900 });

  // 5. Skip temporarily rotates queue item #1 to the end, clears draft, then rotates back
  await page.getByLabel('Điểm (0–100)', { exact: true }).fill('77');
  await page.getByLabel('Nhận xét', { exact: true }).fill('Draft note before skipping.');
  await page.getByRole('button', { name: 'Bỏ qua tạm thời', exact: true }).click();
  await expect(page.getByText('Speaking Part 2: Memorable Trip', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Điểm (0–100)', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Nhận xét', { exact: true })).toHaveValue('');
  await page.getByRole('button', { name: 'Bỏ qua tạm thời', exact: true }).click();
  await expect(page.getByText('Essay Task 2: Remote Work', { exact: true })).toBeVisible();

  // 6. Grade item #1 -> advances cleanly to 1 / 1 (item #2) -> grade item #2 -> empty completion state
  await customSnippetBtn.click();
  await page.getByLabel('Điểm (0–100)', { exact: true }).fill('85');
  await page.getByRole('button', { name: 'Lưu & bài tiếp theo', exact: true }).click();

  await expect(page.getByText('Bài 1 / 1', { exact: true })).toBeVisible();
  await expect(page.getByText('Speaking Part 2: Memorable Trip', { exact: true })).toBeVisible();
  await expect(submittedReviews).toHaveLength(1);
  expect(submittedReviews[0]?.submissionId).toBe(submission1Id);
  expect(submittedReviews[0]?.score).toBe(85);
  expect(submittedReviews[0]?.version).toBe(1);

  await page.getByLabel('Điểm (0–100)', { exact: true }).fill('90');
  await page.getByLabel('Nhận xét', { exact: true }).fill('Great fluency and natural pacing.');
  await page.getByRole('button', { name: 'Lưu & bài tiếp theo', exact: true }).click();

  await expect(submittedReviews).toHaveLength(2);
  await expect(page.getByText(/Đã chấm xong tất cả bài nộp/)).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Về hộp thư bài tập', exact: true }).first(),
  ).toBeVisible();

  // CodeRabbit #1: Snippet management remains available when queue is empty, while insert buttons are disabled
  await expect(
    page.getByRole('heading', { name: 'Mẫu nhận xét nhanh', exact: true }),
  ).toBeVisible();
  await expect(customSnippetBtn).toBeDisabled();
  await expect(page.locator('.snippet-chip-btn').first()).toBeDisabled();
  await page.getByRole('button', { name: 'Tạo mẫu mới', exact: true }).click();
  await page.getByLabel('Tiêu đề mẫu', { exact: true }).fill('Empty Queue Snippet');
  await page
    .getByLabel('Nội dung nhận xét (tiếng Anh)', { exact: true })
    .fill('Saved even with empty queue.');
  await page.getByRole('button', { name: 'Lưu mẫu nhận xét', exact: true }).click();
  await expect(page.getByText(/Đã tạo mẫu nhận xét "Empty Queue Snippet"/)).toBeVisible();
  const emptyQueueSnippetBtn = page.locator('.snippet-apply-btn', {
    hasText: 'Empty Queue Snippet',
  });
  await expect(emptyQueueSnippetBtn).toBeVisible();
  await expect(emptyQueueSnippetBtn).toBeDisabled();

  // 7. Layout check across [1440, 1024, 320] on /teacher/hoc-vien and Dark Mode + no >=700 weight + no IconSparkles
  for (const width of [1440, 1024, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const route of ['/teacher/hoc-vien', '/teacher/bai-tap/cham-lien-tiep']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const noOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      );
      expect(noOverflow, `No horizontal overflow on ${route} at ${width}px`).toBe(true);
    }
  }

  await page.locator('.teacher-theme-toggle').click();
  await expect(page.locator('.teacher-workspace')).toHaveAttribute('data-theme', 'dark');
  const darkNoOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
  expect(darkNoOverflow).toBe(true);

  const has700OrSparkles = await page.evaluate(() => {
    const root = document.querySelector('.teacher-workspace');
    if (!root) return false;
    if (root.querySelector('svg.tabler-icon-sparkles')) return true;
    for (const el of root.querySelectorAll('*')) {
      if (Number(getComputedStyle(el).fontWeight) >= 700) return true;
    }
    return false;
  });
  expect(has700OrSparkles).toBe(false);
});

test('grading queue reloads next batch when local batch empties while total_pending > 0 and loads TeachingContext lazily', async ({
  page,
}) => {
  const teacherId = '00000000-0000-4000-8000-000000000510';
  const studentAId = '00000000-0000-4000-8000-000000000521';
  const studentBId = '00000000-0000-4000-8000-000000000522';
  const enrollmentAId = '00000000-0000-4000-8000-000000000531';
  const enrollmentBId = '00000000-0000-4000-8000-000000000532';
  const assignment1Id = '00000000-0000-4000-8000-000000000561';
  const assignment2Id = '00000000-0000-4000-8000-000000000562';
  const submission1Id = '00000000-0000-4000-8000-000000000571';
  const submission2Id = '00000000-0000-4000-8000-000000000572';

  const teacher: User = {
    id: teacherId,
    display_name: 'Trần Lan',
    email: 'teacher-batch@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  const batch1Item: GradingQueueOutput['items'][number] = {
    assignment_id: assignment1Id,
    submission_id: submission1Id,
    submission_version: 1,
    attempt_no: 1,
    enrollment_id: enrollmentAId,
    student_id: studentAId,
    student_name: 'Nguyễn Minh Hà',
    course_title: 'IELTS Writing',
    title: 'Batch 1 Essay',
    instructions: 'Write 250 words.',
    focus_skill: 'writing',
    submitted_at: '2026-11-25T03:00:00Z',
    due_at: '2026-11-27T12:00:00Z',
    action_due_at: '2026-11-27T12:00:00Z',
    answer_text: 'Batch 1 answer text.',
    answer_url: null,
    can_review: true,
  };

  const batch2Item: GradingQueueOutput['items'][number] = {
    assignment_id: assignment2Id,
    submission_id: submission2Id,
    submission_version: 1,
    attempt_no: 1,
    enrollment_id: enrollmentBId,
    student_id: studentBId,
    student_name: 'Phạm Quốc Bảo',
    course_title: 'IELTS Speaking',
    title: 'Batch 2 Speaking',
    instructions: 'Speak for 2 minutes.',
    focus_skill: 'speaking',
    submitted_at: '2026-11-25T04:00:00Z',
    due_at: '2026-11-28T12:00:00Z',
    action_due_at: '2026-11-28T12:00:00Z',
    answer_text: 'Batch 2 answer text.',
    answer_url: null,
    can_review: true,
  };

  let queueCalls = 0;
  let contextCalls = 0;
  let batch1Graded = false;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: teacher });
    if (path === '/api/v1/auth/csrf') return route.fulfill({ json: { csrf_token: 'csrf-batch' } });
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/api/v1/teacher/feedback-snippets') {
      return route.fulfill({ json: { items: [] } });
    }
    if (path === '/api/v1/teacher/grading-queue') {
      queueCalls += 1;
      if (!batch1Graded) {
        return route.fulfill({ json: { total_pending: 2, items: [batch1Item] } });
      }
      return route.fulfill({ json: { total_pending: 1, items: [batch2Item] } });
    }
    if (path.endsWith('/teaching-context')) {
      contextCalls += 1;
      return route.fulfill({
        json: {
          enrollment_id: enrollmentAId,
          target_description: 'IELTS 7.0',
          mentor_name: 'Trần Lan',
          current_plan: null,
          latest_assessment: null,
          recent_lessons: [],
          recent_practice_summary: {
            total_sessions: 0,
            completed_sessions: 0,
            due_review_count: 0,
            mastered_review_count: 0,
            skill_breakdown: [],
            recurring_error_categories: [],
            recent_sessions: [],
          },
        },
      });
    }
    if (path.endsWith('/ai-consent')) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentAId,
          allowed: false,
          explicitly_set: false,
          can_update: false,
          version: 0,
          default_policy: 'required',
          ai_enabled: false,
          updated_at: null,
        },
      });
    }
    if (path === '/api/v1/ai-jobs') {
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          ai_enabled: false,
          execution_mode: 'disabled',
          provider: 'none',
          model: 'none',
          daily_limit: 0,
          used_today: 0,
        },
      });
    }
    if (path === `/api/v1/submissions/${submission1Id}/reviews` && req.method() === 'POST') {
      batch1Graded = true;
      return route.fulfill({
        status: 201,
        json: {
          id: submission1Id,
          assignment_id: assignment1Id,
          student_id: studentAId,
          answer_text: 'Batch 1 answer text.',
          answer_url: null,
          score: 88,
          feedback: 'Well structured essay.',
          reviewed_at: '2026-11-26T09:10:00Z',
          version: 2,
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/teacher/bai-tap/cham-lien-tiep');

  await expect(page.getByText('Batch 1 Essay', { exact: true })).toBeVisible();
  await expect(page.getByText('Còn 2 bài chờ chấm', { exact: true })).toBeVisible();
  expect(contextCalls).toBe(0);

  await page.getByText('Ngữ cảnh học tập của học viên', { exact: true }).click();
  await expect.poll(() => contextCalls).toBe(1);

  await page.getByLabel('Điểm (0–100)', { exact: true }).fill('88');
  await page.getByLabel('Nhận xét', { exact: true }).fill('Well structured essay.');
  await page.getByRole('button', { name: 'Lưu & bài tiếp theo', exact: true }).click();

  await expect.poll(() => queueCalls).toBe(2);
  await expect(page.getByText('Batch 2 Speaking', { exact: true })).toBeVisible();
  await expect(page.getByText('Còn 1 bài chờ chấm', { exact: true })).toBeVisible();
  await expect(page.getByText(/Đã chấm xong tất cả bài nộp/)).toHaveCount(0);
});

test('grading queue locks manual controls and snippet insertion while AI approval is in flight and advances cleanly', async ({
  page,
}) => {
  const teacherId = '00000000-0000-4000-8000-000000000610';
  const studentAId = '00000000-0000-4000-8000-000000000621';
  const studentBId = '00000000-0000-4000-8000-000000000622';
  const enrollmentAId = '00000000-0000-4000-8000-000000000631';
  const enrollmentBId = '00000000-0000-4000-8000-000000000632';
  const assignment1Id = '00000000-0000-4000-8000-000000000661';
  const assignment2Id = '00000000-0000-4000-8000-000000000662';
  const submission1Id = '00000000-0000-4000-8000-000000000671';
  const submission2Id = '00000000-0000-4000-8000-000000000672';
  const aiJobId = '00000000-0000-4000-8000-000000000681';

  const teacher: User = {
    id: teacherId,
    display_name: 'Trần Lan',
    email: 'teacher-ai-lock@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-11-01T00:00:00Z',
  };

  const itemA: GradingQueueOutput['items'][number] = {
    assignment_id: assignment1Id,
    submission_id: submission1Id,
    submission_version: 1,
    attempt_no: 1,
    enrollment_id: enrollmentAId,
    student_id: studentAId,
    student_name: 'Nguyễn Minh Hà',
    course_title: 'IELTS Writing',
    title: 'Essay A (AI Assisted)',
    instructions: 'Write a clear opinion essay.',
    focus_skill: 'writing',
    submitted_at: '2026-11-25T03:00:00Z',
    due_at: '2026-11-27T12:00:00Z',
    action_due_at: '2026-11-27T12:00:00Z',
    answer_text: 'Remote work improves employee autonomy and reduces daily commute time.',
    answer_url: null,
    can_review: true,
  };

  const itemB: GradingQueueOutput['items'][number] = {
    assignment_id: assignment2Id,
    submission_id: submission2Id,
    submission_version: 1,
    attempt_no: 1,
    enrollment_id: enrollmentBId,
    student_id: studentBId,
    student_name: 'Phạm Quốc Bảo',
    course_title: 'IELTS Speaking',
    title: 'Speaking B Next',
    instructions: 'Talk about a recent trip.',
    focus_skill: 'speaking',
    submitted_at: '2026-11-25T04:00:00Z',
    due_at: '2026-11-28T12:00:00Z',
    action_due_at: '2026-11-28T12:00:00Z',
    answer_text: 'I went to Hoi An last month.',
    answer_url: null,
    can_review: true,
  };

  let rosterCalls = 0;
  let releaseDecision!: () => void;
  const decisionGate = new Promise<void>((resolve) => {
    releaseDecision = resolve;
  });

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: teacher });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'csrf-ai-lock' } });
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/api/v1/teacher/roster') {
      rosterCalls += 1;
      return route.fulfill({
        json: {
          items: [],
          counts: {
            total: 0,
            active: 0,
            at_risk: 0,
            low_credits: 0,
            unbooked_over_7d: 0,
            overdue_assignments: 0,
            reassessment_due: 0,
            awaiting_onboarding: 0,
            closed: 0,
          },
        },
      });
    }
    if (path === '/api/v1/teacher/feedback-snippets') {
      return route.fulfill({ json: { items: [] } });
    }
    if (path === '/api/v1/teacher/grading-queue') {
      return route.fulfill({ json: { total_pending: 2, items: [itemA, itemB] } });
    }
    if (path.endsWith('/ai-consent')) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentAId,
          allowed: true,
          explicitly_set: true,
          can_update: false,
          version: 1,
          default_policy: 'required',
          ai_enabled: true,
          updated_at: '2026-11-25T00:00:00Z',
        },
      });
    }
    if (path === '/api/v1/ai-jobs') {
      return route.fulfill({
        json: {
          items: [
            {
              id: aiJobId,
              enrollment_id: enrollmentAId,
              requested_by: teacherId,
              task_kind: 'writing_review',
              context_hash: 'hash-1',
              status: 'succeeded',
              provider: 'fixture',
              model: 'fixture-v1',
              input_payload: {
                schema_version: 1,
                task_kind: 'writing_review',
                enrollment_id: enrollmentAId,
                scope_label: 'IELTS Writing',
                rubric_version: 'general-comm-v1',
                plan_snapshot: null,
                assignment: {
                  id: assignment1Id,
                  title: itemA.title,
                  instructions: itemA.instructions,
                  writing_task_type: 'general_writing',
                  chart_context: null,
                },
                submission: {
                  id: submission1Id,
                  version: 1,
                  attempt_no: 1,
                  answer_text: itemA.answer_text,
                  answer_truncated: false,
                  original_char_count: itemA.answer_text.length,
                  mentor_id: teacherId,
                },
              },
              output_payload: {
                task_kind: 'writing_review',
                rubric_version: 'general-comm-v1',
                writing_task_type: 'general_writing',
                scale_min: 0,
                scale_max: 100,
                step: 1,
                unit_label: 'điểm',
                band_score: null,
                assignment_score_percent: 84,
                suggested_score: 84,
                scale_note: 'General Communication scale',
                criterion_scores: [
                  {
                    criterion_code: 'TR',
                    title: 'Task Response',
                    score: 84,
                    rationale: 'Clear stance.',
                    evidence_quote: 'Remote work improves employee autonomy',
                  },
                ],
                strengths: ['Clear thesis'],
                improvements: ['Add supporting statistics'],
                suggested_feedback: 'Good structure and clear topic sentence.',
                usage: { input_tokens: 10, output_tokens: 10, latency_ms: 5 },
              },
              error_code: null,
              error_message: null,
              attempt_count: 1,
              started_at: '2026-11-26T08:00:00Z',
              finished_at: '2026-11-26T08:00:01Z',
              version: 1,
              created_at: '2026-11-26T08:00:00Z',
              updated_at: '2026-11-26T08:00:01Z',
              decision: null,
            },
          ],
          next_cursor: null,
          ai_enabled: true,
          execution_mode: 'fixture',
          provider: 'fixture',
          model: 'fixture-v1',
          daily_limit: 20,
          used_today: 1,
        },
      });
    }
    if (path === `/api/v1/ai-jobs/${aiJobId}/decisions` && req.method() === 'POST') {
      await decisionGate;
      return route.fulfill({
        status: 201,
        json: {
          job: {
            id: aiJobId,
            enrollment_id: enrollmentAId,
            requested_by: teacherId,
            task_kind: 'writing_review',
            context_hash: 'hash-1',
            status: 'succeeded',
            provider: 'fixture',
            model: 'fixture-v1',
            input_payload: {
              schema_version: 1,
              task_kind: 'writing_review',
              enrollment_id: enrollmentAId,
              scope_label: 'IELTS Writing',
              rubric_version: 'general-comm-v1',
              plan_snapshot: null,
              assignment: null,
              submission: null,
            },
            output_payload: null,
            error_code: null,
            error_message: null,
            attempt_count: 1,
            started_at: '2026-11-26T08:00:00Z',
            finished_at: '2026-11-26T08:00:01Z',
            version: 2,
            created_at: '2026-11-26T08:00:00Z',
            updated_at: '2026-11-26T08:05:00Z',
            decision: {
              id: '00000000-0000-4000-8000-000000000699',
              job_id: aiJobId,
              decided_by: teacherId,
              decision: 'accepted',
              target_entity_type: 'submission',
              target_entity_id: submission1Id,
              reason: '',
              created_at: '2026-11-26T08:05:00Z',
            },
          },
          decision: {
            id: '00000000-0000-4000-8000-000000000699',
            job_id: aiJobId,
            decided_by: teacherId,
            decision: 'accepted',
            target_entity_type: 'submission',
            target_entity_id: submission1Id,
            reason: '',
            created_at: '2026-11-26T08:05:00Z',
          },
          target_entity_type: 'submission',
          target_entity_id: submission1Id,
          created_assignment: null,
          created_plan: null,
          reviewed_submission: {
            id: submission1Id,
            assignment_id: assignment1Id,
            student_id: studentAId,
            answer_text: itemA.answer_text,
            answer_url: null,
            submitted_at: itemA.submitted_at,
            attempt_no: 1,
            revision_request_id: null,
            revision_instructions: null,
            revision_due_at: null,
            reviewer_id: teacherId,
            score: 84,
            feedback: 'Good structure and clear topic sentence.',
            reviewed_at: '2026-11-26T08:05:00Z',
            version: 2,
          },
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/teacher/bai-tap/cham-lien-tiep');

  await expect(page.getByText('Essay A (AI Assisted)', { exact: true })).toBeVisible();
  const approveBtn = page.getByRole('button', { name: 'Phê duyệt & Lưu điểm', exact: true });
  await expect(approveBtn).toBeVisible();

  await page.getByLabel('Điểm (0–100)', { exact: true }).fill('75');
  await page.getByLabel('Nhận xét', { exact: true }).fill('Manual draft before AI approval.');
  const saveBtn = page.getByRole('button', { name: 'Lưu & bài tiếp theo', exact: true });
  await expect(saveBtn).toBeEnabled();

  await approveBtn.click();

  await expect(page.getByRole('button', { name: 'Bỏ qua tạm thời', exact: true })).toBeDisabled();
  await expect(saveBtn).toBeDisabled();
  await expect(page.getByLabel('Điểm (0–100)', { exact: true })).toBeDisabled();
  await expect(page.getByLabel('Nhận xét', { exact: true })).toBeDisabled();
  await expect(page.locator('.snippet-chip-btn').first()).toBeDisabled();

  releaseDecision();

  await expect(page.getByText('Speaking B Next', { exact: true })).toBeVisible();
  await expect(page.getByText('Bài 1 / 1', { exact: true })).toBeVisible();
  await expect(page.getByText('Còn 1 bài chờ chấm', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Điểm (0–100)', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Nhận xét', { exact: true })).toHaveValue('');
  await expect.poll(() => rosterCalls).toBeGreaterThanOrEqual(2);
});

test('AiWritingReviewPanel ignores list-loaded AI job from an older submission version', async ({
  page,
}) => {
  const teacherId = '00000000-0000-4000-8000-000000000710';
  const studentId = '00000000-0000-4000-8000-000000000721';
  const enrollmentId = '00000000-0000-4000-8000-000000000731';
  const assignmentId = '00000000-0000-4000-8000-000000000761';
  const submissionId = '00000000-0000-4000-8000-000000000771';
  const oldAiJobId = '00000000-0000-4000-8000-000000000781';

  const teacher: User = {
    id: teacherId,
    display_name: 'Trần Lan',
    email: 'teacher-version-scope@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-11-01T00:00:00Z',
  };

  const currentQueueItem: GradingQueueOutput['items'][number] = {
    assignment_id: assignmentId,
    submission_id: submissionId,
    submission_version: 2,
    attempt_no: 2,
    enrollment_id: enrollmentId,
    student_id: studentId,
    student_name: 'Nguyễn Minh Hà',
    course_title: 'IELTS Writing',
    title: 'Revised Essay V2',
    instructions: 'Write a clear opinion essay.',
    focus_skill: 'writing',
    submitted_at: '2026-11-26T03:00:00Z',
    due_at: '2026-11-28T12:00:00Z',
    action_due_at: '2026-11-28T12:00:00Z',
    answer_text: 'Updated version 2 essay text.',
    answer_url: null,
    can_review: true,
  };

  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/auth/me') return route.fulfill({ json: teacher });
    if (path === '/api/v1/auth/csrf') return route.fulfill({ json: { csrf_token: 'csrf-v2' } });
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/api/v1/teacher/roster') {
      return route.fulfill({
        json: {
          items: [],
          counts: {
            total: 0,
            active: 0,
            at_risk: 0,
            low_credits: 0,
            unbooked_over_7d: 0,
            overdue_assignments: 0,
            reassessment_due: 0,
            awaiting_onboarding: 0,
            closed: 0,
          },
        },
      });
    }
    if (path === '/api/v1/teacher/feedback-snippets') {
      return route.fulfill({ json: { items: [] } });
    }
    if (path === '/api/v1/teacher/grading-queue') {
      return route.fulfill({ json: { total_pending: 1, items: [currentQueueItem] } });
    }
    if (path.endsWith('/ai-consent')) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          allowed: true,
          explicitly_set: true,
          can_update: false,
          version: 1,
          default_policy: 'required',
          ai_enabled: true,
          updated_at: '2026-11-25T00:00:00Z',
        },
      });
    }
    if (path === '/api/v1/ai-jobs') {
      return route.fulfill({
        json: {
          items: [
            {
              id: oldAiJobId,
              enrollment_id: enrollmentId,
              requested_by: teacherId,
              task_kind: 'writing_review',
              context_hash: 'old-v1',
              status: 'succeeded',
              provider: 'fixture',
              model: 'fixture-v1',
              input_payload: {
                schema_version: 1,
                task_kind: 'writing_review',
                enrollment_id: enrollmentId,
                scope_label: 'IELTS Writing',
                rubric_version: 'general-comm-v1',
                plan_snapshot: null,
                assignment: null,
                submission: {
                  id: submissionId,
                  version: 1,
                  attempt_no: 1,
                  answer_text: 'Old version 1 answer.',
                  answer_truncated: false,
                  original_char_count: 21,
                  mentor_id: teacherId,
                },
              },
              output_payload: {
                task_kind: 'writing_review',
                rubric_version: 'general-comm-v1',
                writing_task_type: 'general_writing',
                scale_min: 0,
                scale_max: 100,
                step: 1,
                unit_label: 'điểm',
                band_score: null,
                assignment_score_percent: 62,
                suggested_score: 62,
                scale_note: 'General scale',
                criterion_scores: [],
                strengths: [],
                improvements: [],
                suggested_feedback: 'Stale V1 AI feedback that must not apply to V2.',
                usage: { input_tokens: 5, output_tokens: 5, latency_ms: 5 },
              },
              error_code: null,
              error_message: null,
              attempt_count: 1,
              started_at: '2026-11-25T08:00:00Z',
              finished_at: '2026-11-25T08:00:01Z',
              version: 1,
              created_at: '2026-11-25T08:00:00Z',
              updated_at: '2026-11-25T08:00:01Z',
              decision: null,
            },
          ],
          next_cursor: null,
          ai_enabled: true,
          execution_mode: 'fixture',
          provider: 'fixture',
          model: 'fixture-v1',
          daily_limit: 20,
          used_today: 1,
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/teacher/bai-tap/cham-lien-tiep');

  await expect(page.getByText('Revised Essay V2', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Tạo gợi ý chấm bài AI', exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/Điểm đề xuất: 62/)).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Đưa vào biểu mẫu chấm bài', exact: true }),
  ).toHaveCount(0);
});

test('admin availability block-day modal links booked lessons to /admin/buoi-hoc/:id', async ({
  page,
}) => {
  const adminId = '00000000-0000-4000-8000-000000000801';
  const teacherId = '00000000-0000-4000-8000-000000000810';
  const bookedLessonId = '00000000-0000-4000-8000-000000000899';

  const admin: User = {
    id: adminId,
    display_name: 'Quản trị Minh',
    email: 'admin-block@example.invalid',
    status: 'active',
    roles: ['admin'],
    permissions: ['scheduling.view', 'scheduling.manage'],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-11-01T00:00:00Z',
  };

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: admin });
    if (path === '/api/v1/auth/csrf') return route.fulfill({ json: { csrf_token: 'csrf-adm' } });
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/api/v1/users') {
      return route.fulfill({
        json: {
          items: [
            {
              id: teacherId,
              display_name: 'Trần Lan',
              email: 'lan@example.invalid',
              status: 'active',
              roles: ['teacher'],
              permissions: [],
              admin_roles: [],
              must_change_password: false,
              version: 1,
              created_at: '2026-11-01T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/teacher-availabilities/block-day' && req.method() === 'POST') {
      return route.fulfill({
        json: {
          date: '2026-11-30',
          deleted_ids: [],
          skipped_with_lessons: [],
          skipped_spanning_midnight: [],
          booked_lessons: [
            {
              id: bookedLessonId,
              student_name: 'Nguyễn Minh Hà',
              starts_at: '2026-11-30T02:00:00Z',
              ends_at: '2026-11-30T03:00:00Z',
              status: 'scheduled',
            },
          ],
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1280, height: 840 });
  await page.goto('/admin/gio-ranh');

  await page.getByRole('button', { name: 'Lặp lại / Sao chép', exact: true }).click();
  await page.getByRole('tab', { name: 'Chặn ngày nghỉ', exact: true }).click();
  await page.getByRole('button', { name: 'Chặn ngày nghỉ', exact: true }).click();

  const lessonLink = page.getByRole('link', { name: 'Xem buổi học', exact: true });
  await expect(lessonLink).toBeVisible();
  await expect(lessonLink).toHaveAttribute('href', `/admin/buoi-hoc/${bookedLessonId}`);
});
